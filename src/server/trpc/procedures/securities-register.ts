import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { db } from "~/server/db";
import { baseProcedure } from "~/server/trpc/main";
import { getAuthenticatedUser, requireRole } from "~/server/trpc/auth-helpers";
import { createAuditLog } from "~/server/trpc/procedures/audit-log";
import { checkSupplyConservation, reconcileHoldingsAgainstLedger } from "~/share-conservation";

// The live securities register for one SPV / property, laid out as Companies Act s50
// requires: every holder, class, number, certificate, date entered and date ceased,
// every issue and transfer, plus checks that the register agrees with certificates.

const REGISTER_ROLES = ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "COMPLIANCE_OFFICER"] as const;

const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

export const getSecuritiesRegister = baseProcedure
  .input(z.object({ authToken: z.string(), propertyId: z.number().int().positive(), movementLimit: z.number().int().min(1).max(2000).default(500) }))
  .query(async ({ input }) => {
    const user = await getAuthenticatedUser(input.authToken);
    requireRole(user, [...REGISTER_ROLES], "Only managers and compliance can view the securities register");

    const property = await db.property.findUnique({
      where: { id: input.propertyId },
      select: {
        id: true,
        title: true,
        address: true,
        city: true,
        platformCarryPct: true,
        spv: { select: { id: true, name: true, registrationNumber: true, status: true, registeredDate: true } },
      },
    });
    if (!property) throw new TRPCError({ code: "NOT_FOUND", message: "Property not found" });

    const classes = await db.shareClass.findMany({ where: { propertyId: property.id }, orderBy: { id: "asc" } });
    const carryPct = Math.min(99, Math.max(0, property.platformCarryPct ?? 0));

    const [holdings, ledger, certs, pending] = await Promise.all([
      db.shareHolding.findMany({
        where: { propertyId: property.id },
        include: {
          investor: { select: { id: true, name: true, email: true, investorCode: true, idNumber: true, residentialAddress: true, ficaVerified: true } },
        },
      }),
      db.shareLedgerEntry.findMany({
        where: { propertyId: property.id },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        include: { investor: { select: { id: true, name: true, investorCode: true } } },
      }),
      db.shareCertificate.findMany({
        where: { propertyId: property.id },
        select: { id: true, certificateNumber: true, investorId: true, numberOfShares: true, issueDate: true, isValid: true, shareClassName: true },
      }),
      db.shareTradeSettlement.findMany({
        where: { shareClass: { propertyId: property.id }, status: { in: ["PENDING_PAYMENT", "POP_SUBMITTED"] } },
        select: { id: true, shareClassId: true, sellerId: true, buyerId: true, quantity: true, status: true },
      }),
    ]);

    const classResults = classes.map((sc) => {
      const classHoldings = holdings.filter((h) => h.shareClassId === sc.id);
      const classLedger = ledger.filter((l) => l.shareClassId === sc.id);
      const supply = checkSupplyConservation(sc.totalShares, classHoldings);
      const recon = reconcileHoldingsAgainstLedger(classLedger, classHoldings);
      const carryShares = Math.round((sc.totalShares * carryPct) / 100);
      const issuedToInvestors = supply.issued;
      const totalIssued = issuedToInvestors + carryShares;

      const firstSeen = new Map<number, Date>();
      const lastMove = new Map<number, Date>();
      for (const l of classLedger) {
        if (!firstSeen.has(l.investorId)) firstSeen.set(l.investorId, l.createdAt);
        lastMove.set(l.investorId, l.createdAt);
      }

      const current = classHoldings
        .filter((h) => h.sharesOwned > 0)
        .map((h) => {
          const myCerts = certs.filter((c) => c.investorId === h.investorId && c.shareClassName === sc.name);
          const certShares = myCerts.filter((c) => c.isValid).reduce((s, c) => s + c.numberOfShares, 0);
          return {
            investorId: h.investorId,
            name: h.investor.name,
            investorCode: h.investor.investorCode,
            idNumber: h.investor.idNumber ?? null,
            address: h.investor.residentialAddress ?? null,
            email: h.investor.email,
            ficaVerified: !!h.investor.ficaVerified,
            shares: h.sharesOwned,
            percentOfIssued: totalIssued > 0 ? round4((h.sharesOwned / totalIssued) * 100) : 0,
            averageCostPerShare: h.averageCostPerShare,
            dateEntered: firstSeen.get(h.investorId) ?? h.createdAt,
            certificates: myCerts.map((c) => ({ number: c.certificateNumber, shares: c.numberOfShares, issued: c.issueDate, valid: c.isValid })),
            certificateShares: certShares,
            certificateMismatch: myCerts.length > 0 && Math.round(certShares) !== h.sharesOwned,
            noCertificate: myCerts.filter((c) => c.isValid).length === 0,
          };
        })
        .sort((a, b) => b.shares - a.shares);

      const currentIds = new Set(current.map((c) => c.investorId));
      const former = [...lastMove.keys()]
        .filter((id) => !currentIds.has(id))
        .map((id) => {
          const l = classLedger.filter((x) => x.investorId === id).at(-1)!;
          return { investorId: id, name: l.investor.name, investorCode: l.investor.investorCode, dateEntered: firstSeen.get(id)!, dateCeased: lastMove.get(id)! };
        });

      const reserved = pending.filter((p) => p.shareClassId === sc.id).reduce((s, p) => s + p.quantity, 0);

      return {
        shareClassId: sc.id,
        name: sc.name,
        pricePerShare: sc.pricePerShare,
        authorised: sc.totalShares,
        issuedToInvestors,
        carryShares: carryPct > 0 ? { holder: "Investprop (Manager) - carry", shares: carryShares, percentOfIssued: totalIssued > 0 ? round4((carryShares / totalIssued) * 100) : 0 } : null,
        unissued: Math.max(0, sc.totalShares - carryShares - issuedToInvestors),
        totalIssued,
        reservedInSettlements: reserved,
        holders: current,
        formerHolders: former,
        checks: {
          overIssued: supply.overIssued,
          ledgerBalanced: recon.balanced,
          ledgerDiscrepancies: recon.discrepancies,
          holdersWithoutCertificate: current.filter((c) => c.noCertificate).length,
          certificateMismatches: current.filter((c) => c.certificateMismatch).length,
          holdersNotFicaVerified: current.filter((c) => !c.ficaVerified).length,
        },
      };
    });

    const movements = ledger
      .slice(-input.movementLimit)
      .reverse()
      .map((l) => ({
        id: l.id,
        date: l.createdAt,
        shareClassId: l.shareClassId,
        type: l.transactionType,
        holder: l.investor.name,
        investorCode: l.investor.investorCode,
        shares: l.shares,
        pricePerShare: l.pricePerShare,
        amount: l.totalAmount,
        reference: l.reference,
        balanceAfter: l.balanceAfter,
      }));

    await createAuditLog(user.id, "VIEW_SECURITIES_REGISTER", "Property", property.id, {});

    return {
      generatedAt: new Date(),
      property: { id: property.id, title: property.title, address: `${property.address}, ${property.city}`, platformCarryPct: carryPct },
      spv: property.spv,
      classes: classResults,
      movements,
      movementsShown: movements.length,
      movementsTotal: ledger.length,
      balanced: classResults.every((c) => !c.checks.overIssued && c.checks.ledgerBalanced && c.checks.certificateMismatches === 0),
    };
  });

/** Properties that have a share register, for the selector. */
export const getRegisterProperties = baseProcedure
  .input(z.object({ authToken: z.string() }))
  .query(async ({ input }) => {
    const user = await getAuthenticatedUser(input.authToken);
    requireRole(user, [...REGISTER_ROLES], "Only managers and compliance can view the securities register");
    const props = await db.property.findMany({
      where: { shareClasses: { some: {} } },
      select: { id: true, title: true, spv: { select: { name: true, registrationNumber: true } } },
      orderBy: { id: "asc" },
    });
    return { properties: props };
  });
