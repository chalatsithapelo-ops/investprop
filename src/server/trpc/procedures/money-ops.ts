import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { db } from "~/server/db";
import { baseProcedure } from "~/server/trpc/main";
import { getAuthenticatedUser, requireRole } from "~/server/trpc/auth-helpers";
import { createAuditLog } from "./audit-log";
import { createNotification } from "./notifications";
import { centsToRands } from "~/wallet-calculations";
import { paystackConfigured } from "~/server/paystack/transfers";
import { finaliseWithdrawalPaid } from "~/server/wallet/withdrawals";
import { recordUnitSaleProceeds } from "~/server/money/unit-sales";
import { postAgentRemittance, postFeeCollection, postRentReceived } from "~/server/accounting/auto-post-ops";
import {
  agentRemittanceMath,
  amountsMatch,
  buildBankPaymentCsv,
  leasePeriods,
  rentChargeStatus,
  round2,
  universalBranchCode,
  type BankPaymentRow,
} from "~/money-controls";

const MANAGERS = ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER"] as const;

async function manager(authToken: string) {
  const user = await getAuthenticatedUser(authToken);
  requireRole(user, [...MANAGERS, "COMPLIANCE_OFFICER"], "Only managers can use Money Operations");
  return user;
}

async function managerOnly(authToken: string) {
  const user = await getAuthenticatedUser(authToken);
  requireRole(user, [...MANAGERS], "Only managers can do this");
  return user;
}

async function adminOnly(authToken: string) {
  const user = await getAuthenticatedUser(authToken);
  if (user.role !== "ADMIN") throw new TRPCError({ code: "FORBIDDEN", message: "Admin only" });
  return user;
}

const periodOfDate = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

// ═══════════════════════════════════════════════════════════════
//  Overview
// ═══════════════════════════════════════════════════════════════

export const getMoneyOverview = baseProcedure
  .input(z.object({ authToken: z.string() }))
  .query(async ({ input }) => {
    await manager(input.authToken);
    const [dists, wds, invoices, overdue, accrued, unreconciledPayouts] = await Promise.all([
      db.distribution.count({ where: { status: "APPROVED", deletedAt: null } }),
      db.walletWithdrawal.count({ where: { status: { in: ["REQUESTED", "APPROVED", "PROCESSING"] } } }),
      db.contractorInvoice.count({ where: { status: "APPROVED" } }),
      db.rentCharge.aggregate({ where: { status: { in: ["OVERDUE", "PARTIAL"] }, dueDate: { lt: new Date() } }, _sum: { amountDue: true, amountReceived: true }, _count: true }),
      db.platformRevenue.aggregate({ where: { collectionStatus: "ACCRUED" }, _sum: { feeAmount: true }, _count: true }),
      db.walletWithdrawal.count({ where: { status: "PAID", reconciledAt: null } }),
    ]);
    return {
      paystackConfigured: paystackConfigured(),
      distributionsAwaitingRelease: dists,
      withdrawalsToProcess: wds,
      invoicesAwaitingPayment: invoices,
      overdueRentCount: overdue._count,
      overdueRentAmount: round2((overdue._sum.amountDue ?? 0) - (overdue._sum.amountReceived ?? 0)),
      feesAccruedCount: accrued._count,
      feesAccruedAmount: round2(accrued._sum.feeAmount ?? 0),
      withdrawalsUnreconciled: unreconciledPayouts,
    };
  });

// ═══════════════════════════════════════════════════════════════
//  Investor funds (wallet) solvency: what we owe vs what the bank holds
// ═══════════════════════════════════════════════════════════════

export const getWalletSolvency = baseProcedure
  .input(z.object({ authToken: z.string(), bankBalanceRands: z.number().optional() }))
  .query(async ({ input }) => {
    await manager(input.authToken);
    const [wallets, inFlight] = await Promise.all([
      db.wallet.aggregate({ _sum: { balanceCents: true }, _count: true }),
      db.walletWithdrawal.aggregate({
        where: { status: { in: ["REQUESTED", "APPROVED", "PROCESSING"] } },
        _sum: { amountCents: true },
      }),
    ]);
    // Withdrawals are debited from wallets on request, but the cash only leaves the bank when paid.
    const walletRands = centsToRands(wallets._sum.balanceCents ?? 0);
    const inFlightRands = centsToRands(inFlight._sum.amountCents ?? 0);
    const owed = round2(walletRands + inFlightRands);
    return {
      walletsCount: wallets._count,
      walletBalancesRands: walletRands,
      withdrawalsInFlightRands: inFlightRands,
      totalOwedToInvestorsRands: owed,
      bankBalanceRands: input.bankBalanceRands ?? null,
      differenceRands: input.bankBalanceRands === undefined ? null : round2(input.bankBalanceRands - owed),
      solvent: input.bankBalanceRands === undefined ? null : input.bankBalanceRands + 0.009 >= owed,
    };
  });

// ═══════════════════════════════════════════════════════════════
//  Managing agents + leases + rent charges (rent roll)
// ═══════════════════════════════════════════════════════════════

export const listManagingAgents = baseProcedure
  .input(z.object({ authToken: z.string() }))
  .query(async ({ input }) => {
    await manager(input.authToken);
    return db.managingAgent.findMany({ orderBy: { name: "asc" } });
  });

export const upsertManagingAgent = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      id: z.number().optional(),
      name: z.string().min(2),
      contactEmail: z.string().email().optional().or(z.literal("")),
      contactPhone: z.string().optional(),
      feePercent: z.number().min(0).max(30),
      bankName: z.string().optional(),
      bankAccountNumber: z.string().optional(),
      bankBranchCode: z.string().optional(),
      active: z.boolean().default(true),
    }),
  )
  .mutation(async ({ input }) => {
    const user = await managerOnly(input.authToken);
    const { authToken, id, ...data } = input;
    const row = id
      ? await db.managingAgent.update({ where: { id }, data })
      : await db.managingAgent.create({ data });
    await createAuditLog(user.id, id ? "UPDATE_MANAGING_AGENT" : "CREATE_MANAGING_AGENT", "ManagingAgent", row.id, { name: row.name, feePercent: row.feePercent });
    return row;
  });

export const getRentRoll = baseProcedure
  .input(z.object({ authToken: z.string(), propertyId: z.number().optional() }))
  .query(async ({ input }) => {
    await manager(input.authToken);
    const leases = await db.lease.findMany({
      where: input.propertyId ? { propertyId: input.propertyId } : {},
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      include: { charges: { orderBy: { period: "desc" }, take: 18 } },
    });
    const propertyIds = [...new Set(leases.map((l) => l.propertyId))];
    const props = propertyIds.length
      ? await db.property.findMany({ where: { id: { in: propertyIds } }, select: { id: true, title: true } })
      : [];
    const agents = await db.managingAgent.findMany({ select: { id: true, name: true } });
    const titleOf = new Map(props.map((p) => [p.id, p.title]));
    const agentOf = new Map(agents.map((a) => [a.id, a.name]));
    return leases.map((l) => {
      const outstanding = round2(l.charges.reduce((s, c) => s + Math.max(0, c.amountDue - c.amountReceived), 0));
      const overdue = round2(
        l.charges.filter((c) => c.status === "OVERDUE" || (c.status === "PARTIAL" && c.dueDate < new Date())).reduce((s, c) => s + (c.amountDue - c.amountReceived), 0),
      );
      return { ...l, propertyTitle: titleOf.get(l.propertyId) ?? `Property #${l.propertyId}`, agentName: l.managingAgentId ? agentOf.get(l.managingAgentId) ?? null : null, outstanding, overdue };
    });
  });

export const createLease = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      propertyId: z.number(),
      managingAgentId: z.number().optional(),
      tenantName: z.string().min(2),
      tenantEmail: z.string().optional(),
      tenantPhone: z.string().optional(),
      monthlyRent: z.number().positive(),
      depositHeld: z.number().min(0).default(0),
      dueDay: z.number().min(1).max(28).default(1),
      startDate: z.string(),
      endDate: z.string().optional(),
      notes: z.string().optional(),
    }),
  )
  .mutation(async ({ input }) => {
    const user = await managerOnly(input.authToken);
    const property = await db.property.findUnique({ where: { id: input.propertyId }, select: { id: true } });
    if (!property) throw new TRPCError({ code: "NOT_FOUND", message: "Property not found" });
    const lease = await db.lease.create({
      data: {
        propertyId: input.propertyId,
        managingAgentId: input.managingAgentId ?? null,
        tenantName: input.tenantName.trim(),
        tenantEmail: input.tenantEmail || null,
        tenantPhone: input.tenantPhone || null,
        monthlyRent: input.monthlyRent,
        depositHeld: input.depositHeld,
        dueDay: input.dueDay,
        startDate: new Date(input.startDate),
        endDate: input.endDate ? new Date(input.endDate) : null,
        notes: input.notes ?? null,
        createdById: user.id,
      },
    });
    await createAuditLog(user.id, "CREATE_LEASE", "Lease", lease.id, { propertyId: input.propertyId, monthlyRent: input.monthlyRent });
    return lease;
  });

export const updateLease = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      leaseId: z.number(),
      status: z.enum(["ACTIVE", "ENDED", "TERMINATED"]).optional(),
      monthlyRent: z.number().positive().optional(),
      endDate: z.string().nullable().optional(),
      managingAgentId: z.number().nullable().optional(),
      notes: z.string().optional(),
    }),
  )
  .mutation(async ({ input }) => {
    const user = await managerOnly(input.authToken);
    const { authToken, leaseId, endDate, ...rest } = input;
    const lease = await db.lease.update({
      where: { id: leaseId },
      data: { ...rest, ...(endDate !== undefined ? { endDate: endDate ? new Date(endDate) : null } : {}) },
    });
    await createAuditLog(user.id, "UPDATE_LEASE", "Lease", leaseId, rest);
    return lease;
  });

/** Create the monthly rent charge for every active lease (idempotent) and refresh overdue status. */
export const generateRentCharges = baseProcedure
  .input(z.object({ authToken: z.string() }))
  .mutation(async ({ input }) => {
    await managerOnly(input.authToken);
    const now = new Date();
    const leases = await db.lease.findMany({ where: { status: "ACTIVE" }, include: { charges: { select: { period: true } } } });
    let created = 0;
    for (const l of leases) {
      const have = new Set(l.charges.map((c) => c.period));
      for (const period of leasePeriods(l.startDate, l.endDate, now)) {
        if (have.has(period)) continue;
        const [y, m] = period.split("-").map(Number) as [number, number];
        const dueDate = new Date(Date.UTC(y, m - 1, l.dueDay));
        try {
          await db.rentCharge.create({
            data: { leaseId: l.id, period, amountDue: l.monthlyRent, dueDate, status: rentChargeStatus({ amountDue: l.monthlyRent, amountReceived: 0, dueDate, now }) },
          });
          created += 1;
        } catch (err: any) {
          if (err?.code !== "P2002") throw err;
        }
      }
    }
    const open = await db.rentCharge.findMany({ where: { status: { in: ["DUE", "PARTIAL", "OVERDUE"] } } });
    let refreshed = 0;
    for (const c of open) {
      const status = rentChargeStatus({ amountDue: c.amountDue, amountReceived: c.amountReceived, dueDate: c.dueDate, now });
      if (status !== c.status) {
        await db.rentCharge.update({ where: { id: c.id }, data: { status } });
        refreshed += 1;
      }
    }
    return { created, refreshed };
  });

export const recordRentPayment = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      chargeId: z.number(),
      amount: z.number().positive(),
      receivedAt: z.string().optional(),
      reference: z.string().min(2, "Enter the bank/EFT reference"),
    }),
  )
  .mutation(async ({ input }) => {
    const user = await managerOnly(input.authToken);
    const charge = await db.rentCharge.findUnique({ where: { id: input.chargeId }, include: { lease: true } });
    if (!charge) throw new TRPCError({ code: "NOT_FOUND", message: "Rent charge not found" });
    const outstanding = round2(charge.amountDue - charge.amountReceived);
    if (input.amount > outstanding + 0.009) {
      throw new TRPCError({ code: "BAD_REQUEST", message: `Payment exceeds the outstanding R${outstanding.toLocaleString("en-ZA")} for ${charge.period}.` });
    }
    const dup = await db.propertyFinancialEntry.findFirst({
      where: { propertyId: charge.lease.propertyId, reference: input.reference.trim(), category: "RENTAL_INCOME" },
      select: { id: true },
    });
    if (dup) throw new TRPCError({ code: "BAD_REQUEST", message: "That bank reference has already been recorded as rent." });

    const receivedAt = input.receivedAt ? new Date(input.receivedAt) : new Date();
    const received = round2(charge.amountReceived + input.amount);
    const status = rentChargeStatus({ amountDue: charge.amountDue, amountReceived: received, dueDate: charge.dueDate, now: new Date() });
    await db.$transaction([
      db.rentCharge.update({ where: { id: charge.id }, data: { amountReceived: received, receivedAt, reference: input.reference.trim(), status } }),
      db.propertyFinancialEntry.create({
        data: {
          propertyId: charge.lease.propertyId,
          type: "INCOME",
          category: "RENTAL_INCOME",
          amount: input.amount,
          description: `Rent ${charge.period} - ${charge.lease.tenantName}`,
          date: receivedAt,
          reference: input.reference.trim(),
          recordedById: user.id,
          period: charge.period,
        },
      }),
    ]);
    try {
      await postRentReceived({ propertyId: charge.lease.propertyId, chargeId: charge.id, amount: input.amount, date: receivedAt, tenant: charge.lease.tenantName, period: charge.period }, user.id);
    } catch (err) {
      console.error("[ledger] rent auto-post failed:", err);
    }
    await createAuditLog(user.id, "RECORD_RENT_PAYMENT", "RentCharge", charge.id, { amount: input.amount, reference: input.reference });
    return { success: true, status, outstanding: round2(charge.amountDue - received) };
  });

export const recordAgentRemittance = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      propertyId: z.number(),
      managingAgentId: z.number(),
      period: z.string().regex(/^\d{4}-\d{2}$/, "Use YYYY-MM"),
      grossRent: z.number().positive(),
      otherDeductions: z.number().min(0).default(0),
      /** Override the agent's standard fee % for this statement (e.g. letting fee). */
      feePercentOverride: z.number().min(0).max(30).optional(),
      reference: z.string().min(2, "Enter the bank/EFT reference"),
      statementUrl: z.string().optional(),
      receivedAt: z.string().optional(),
    }),
  )
  .mutation(async ({ input }) => {
    const user = await managerOnly(input.authToken);
    const agent = await db.managingAgent.findUnique({ where: { id: input.managingAgentId } });
    if (!agent) throw new TRPCError({ code: "NOT_FOUND", message: "Managing agent not found" });
    const math = agentRemittanceMath({ grossRent: input.grossRent, feePercent: input.feePercentOverride ?? agent.feePercent, otherDeductions: input.otherDeductions });
    if (math.netRemitted < 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Deductions exceed the gross rent." });
    const receivedAt = input.receivedAt ? new Date(input.receivedAt) : new Date();

    let remittance;
    try {
      remittance = await db.agentRemittance.create({
        data: {
          propertyId: input.propertyId,
          managingAgentId: agent.id,
          period: input.period,
          grossRent: input.grossRent,
          agentFee: math.agentFee,
          otherDeductions: input.otherDeductions,
          netRemitted: math.netRemitted,
          reference: input.reference.trim(),
          statementUrl: input.statementUrl ?? null,
          receivedAt,
          recordedById: user.id,
        },
      });
    } catch (err: any) {
      if (err?.code === "P2002") throw new TRPCError({ code: "BAD_REQUEST", message: `A remittance for ${agent.name} / ${input.period} is already recorded on this property.` });
      throw err;
    }
    await db.propertyFinancialEntry.createMany({
      data: [
        { propertyId: input.propertyId, type: "INCOME", category: "RENTAL_INCOME", amount: input.grossRent, description: `Gross rent ${input.period} via ${agent.name}`, date: receivedAt, reference: `AGENT-${remittance.id}`, recordedById: user.id, period: input.period },
        ...(math.agentFee > 0 ? [{ propertyId: input.propertyId, type: "EXPENSE" as const, category: "MANAGEMENT_FEE" as const, amount: math.agentFee, description: `Managing agent fee ${input.period} (${agent.name})`, date: receivedAt, reference: `AGENT-${remittance.id}-FEE`, recordedById: user.id, period: input.period }] : []),
        ...(input.otherDeductions > 0 ? [{ propertyId: input.propertyId, type: "EXPENSE" as const, category: "OTHER_EXPENSE" as const, amount: input.otherDeductions, description: `Other agent deductions ${input.period} (${agent.name})`, date: receivedAt, reference: `AGENT-${remittance.id}-OTHER`, recordedById: user.id, period: input.period }] : []),
      ],
    });
    try {
      await postAgentRemittance(remittance.id, user.id);
    } catch (err) {
      console.error("[ledger] agent remittance auto-post failed:", err);
    }
    await createAuditLog(user.id, "RECORD_AGENT_REMITTANCE", "AgentRemittance", remittance.id, { gross: input.grossRent, fee: math.agentFee, net: math.netRemitted });
    return remittance;
  });

export const listAgentRemittances = baseProcedure
  .input(z.object({ authToken: z.string(), propertyId: z.number().optional() }))
  .query(async ({ input }) => {
    await manager(input.authToken);
    const rows = await db.agentRemittance.findMany({
      where: input.propertyId ? { propertyId: input.propertyId } : {},
      orderBy: { receivedAt: "desc" },
      take: 100,
    });
    const agents = await db.managingAgent.findMany({ select: { id: true, name: true } });
    const nameOf = new Map(agents.map((a) => [a.id, a.name]));
    return rows.map((r) => ({ ...r, agentName: nameOf.get(r.managingAgentId) ?? `Agent #${r.managingAgentId}` }));
  });

// ═══════════════════════════════════════════════════════════════
//  Unit sales (explicit record with VAT / cost of sale)
// ═══════════════════════════════════════════════════════════════

export const recordUnitSale = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      unitId: z.number(),
      soldPrice: z.number().positive(),
      buyerName: z.string().optional(),
      depositPaid: z.number().min(0).default(0),
      costOfSale: z.number().min(0).default(0),
      vatApplicable: z.boolean().default(false),
      transferredAt: z.string().optional(),
    }),
  )
  .mutation(async ({ input }) => {
    const user = await managerOnly(input.authToken);
    const unit = await db.developmentUnit.findUnique({ where: { id: input.unitId } });
    if (!unit) throw new TRPCError({ code: "NOT_FOUND", message: "Unit not found" });
    const date = input.transferredAt ? new Date(input.transferredAt) : new Date();
    await db.developmentUnit.update({
      where: { id: unit.id },
      data: {
        status: "TRANSFERRED",
        soldPrice: input.soldPrice,
        buyerName: input.buyerName ?? unit.buyerName,
        depositPaid: input.depositPaid,
        soldAt: unit.soldAt ?? date,
        transferredAt: date,
      },
    });
    const result = await recordUnitSaleProceeds(unit.id, user.id, { costOfSale: input.costOfSale, vatApplicable: input.vatApplicable, date });
    await createAuditLog(user.id, "RECORD_UNIT_SALE", "DevelopmentUnit", unit.id, { soldPrice: input.soldPrice, vat: input.vatApplicable });
    return result;
  });

export const listUnitsForSale = baseProcedure
  .input(z.object({ authToken: z.string(), propertyId: z.number() }))
  .query(async ({ input }) => {
    await manager(input.authToken);
    return db.developmentUnit.findMany({ where: { propertyId: input.propertyId }, orderBy: { unitNumber: "asc" } });
  });

// ═══════════════════════════════════════════════════════════════
//  Platform fees: accrued vs collected
// ═══════════════════════════════════════════════════════════════

export const getPlatformFeeCollections = baseProcedure
  .input(z.object({ authToken: z.string() }))
  .query(async ({ input }) => {
    await adminOnly(input.authToken);
    const rows = await db.platformRevenue.findMany({
      where: { collectionStatus: "ACCRUED" },
      orderBy: { createdAt: "asc" },
      take: 300,
      include: { property: { select: { id: true, title: true } } },
    });
    const byType = new Map<string, number>();
    for (const r of rows) byType.set(r.feeType, round2((byType.get(r.feeType) ?? 0) + r.feeAmount));
    return {
      total: round2(rows.reduce((s, r) => s + r.feeAmount, 0)),
      byType: [...byType.entries()].map(([feeType, amount]) => ({ feeType, amount })),
      rows,
    };
  });

export const collectPlatformFees = baseProcedure
  .input(z.object({ authToken: z.string(), feeIds: z.array(z.number()).min(1).max(300), reference: z.string().min(3, "Enter the bank transfer reference") }))
  .mutation(async ({ input }) => {
    const user = await adminOnly(input.authToken);
    const fees = await db.platformRevenue.findMany({ where: { id: { in: input.feeIds }, collectionStatus: "ACCRUED" } });
    let posted = 0;
    for (const f of fees) {
      await db.platformRevenue.update({ where: { id: f.id }, data: { collectionStatus: "COLLECTED", collectedAt: new Date(), collectionRef: input.reference.trim() } });
      try {
        if (await postFeeCollection(f.id, user.id)) posted += 1;
      } catch (err) {
        console.error("[ledger] fee collection auto-post failed:", err);
      }
    }
    await createAuditLog(user.id, "COLLECT_PLATFORM_FEES", "PlatformRevenue", null, { count: fees.length, total: round2(fees.reduce((s, f) => s + f.feeAmount, 0)), reference: input.reference });
    return { collected: fees.length, ledgerPosted: posted };
  });

// ═══════════════════════════════════════════════════════════════
//  Bank payment files (bulk EFT CSV)
// ═══════════════════════════════════════════════════════════════

export const exportBankPaymentFile = baseProcedure
  .input(z.object({ authToken: z.string(), kind: z.enum(["WITHDRAWALS", "CONTRACTORS"]) }))
  .mutation(async ({ input }) => {
    const user = await managerOnly(input.authToken);
    const rows: BankPaymentRow[] = [];
    const skipped: string[] = [];
    const date = new Date().toISOString().slice(0, 10);

    if (input.kind === "WITHDRAWALS") {
      const wds = await db.walletWithdrawal.findMany({
        where: { status: { in: ["REQUESTED", "APPROVED"] } },
        orderBy: { createdAt: "asc" },
      });
      for (const w of wds) {
        if (w.bankChanged) {
          skipped.push(`Withdrawal #${w.id}: bank account changed - verify with the investor first, then pay manually.`);
          continue;
        }
        if (!w.accountNumber || !w.bankName || !w.accountName) {
          skipped.push(`Withdrawal #${w.id}: missing bank details.`);
          continue;
        }
        rows.push({
          beneficiary: w.accountName,
          bankName: w.bankName,
          accountNumber: w.accountNumber,
          branchCode: w.branchCode ?? universalBranchCode(w.bankName) ?? "",
          amount: centsToRands(w.netCents),
          reference: w.reference ?? `wd-${w.id}`,
        });
      }
      // Exported items are now "in progress" so they can't be exported or paid twice.
      const exportedRefs = rows.map((r) => r.reference);
      if (exportedRefs.length > 0) {
        await db.walletWithdrawal.updateMany({
          where: { reference: { in: exportedRefs }, status: { in: ["REQUESTED", "APPROVED"] } },
          data: { status: "PROCESSING", payoutMethod: "MANUAL", reviewedById: user.id, reviewedAt: new Date() },
        });
      }
    } else {
      const invs = await db.contractorInvoice.findMany({
        where: { status: "APPROVED" },
        include: { contractorProfile: true },
        orderBy: { createdAt: "asc" },
      });
      for (const i of invs) {
        const cp = i.contractorProfile;
        if (!cp.bankAccountNumber || !cp.bankName) {
          skipped.push(`Invoice ${i.invoiceNumber}: contractor has no bank details.`);
          continue;
        }
        if (cp.taxClearanceExpiry && cp.taxClearanceExpiry < new Date()) {
          skipped.push(`Invoice ${i.invoiceNumber}: tax clearance expired.`);
          continue;
        }
        rows.push({
          beneficiary: cp.companyName,
          bankName: cp.bankName,
          accountNumber: cp.bankAccountNumber,
          branchCode: cp.bankBranchCode ?? universalBranchCode(cp.bankName) ?? "",
          amount: i.netPayable || i.totalAmount,
          reference: `INV-${i.id}`,
        });
      }
    }

    await createAuditLog(user.id, "EXPORT_BANK_PAYMENT_FILE", input.kind, null, { count: rows.length, total: round2(rows.reduce((s, r) => s + r.amount, 0)), skipped: skipped.length });
    return {
      filename: `investprop-${input.kind.toLowerCase()}-${date}.csv`,
      csv: buildBankPaymentCsv(rows),
      count: rows.length,
      totalRands: round2(rows.reduce((s, r) => s + r.amount, 0)),
      skipped,
    };
  });

// ═══════════════════════════════════════════════════════════════
//  Bank statement reconciliation (withdrawals, invoices, contributions, payouts, agents)
// ═══════════════════════════════════════════════════════════════

export const reconcileBankStatement = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      rows: z.array(z.object({ reference: z.string().min(1), amount: z.number(), date: z.string().optional() })).min(1).max(5000),
      apply: z.boolean().default(false),
    }),
  )
  .mutation(async ({ input }) => {
    const user = await managerOnly(input.authToken);
    const results: Array<{ reference: string; amount: number; kind: string; id: number; expected: number; status: "MATCHED" | "AMOUNT_MISMATCH"; applied: boolean; note?: string }> = [];
    const unmatched: Array<{ reference: string; amount: number }> = [];
    const now = new Date();

    for (const row of input.rows) {
      const ref = row.reference.trim();
      const out = Math.abs(row.amount);

      const wd = await db.walletWithdrawal.findFirst({ where: { OR: [{ reference: ref }, { reviewNotes: { contains: ref } }] } });
      if (wd) {
        const expected = centsToRands(wd.netCents);
        const ok = amountsMatch(out, expected);
        let applied = false;
        let note: string | undefined;
        if (ok && input.apply) {
          if (wd.status === "PROCESSING" || wd.status === "APPROVED" || wd.status === "REQUESTED") {
            await finaliseWithdrawalPaid(wd.id, { userId: user.id, notes: `Statement ref ${ref}`, method: wd.payoutMethod === "PAYSTACK" ? "PAYSTACK" : "MANUAL" });
            note = "Marked paid from the statement";
          }
          await db.walletWithdrawal.update({ where: { id: wd.id }, data: { reconciledAt: now, reconciliationNotes: `Matched ${ref} R${out.toFixed(2)}` } });
          applied = true;
        }
        results.push({ reference: ref, amount: out, kind: "WITHDRAWAL", id: wd.id, expected, status: ok ? "MATCHED" : "AMOUNT_MISMATCH", applied, note });
        continue;
      }

      const invoiceId = /^INV-(\d+)$/.exec(ref)?.[1];
      const inv = await db.contractorInvoice.findFirst({ where: { OR: [{ paymentReference: ref }, ...(invoiceId ? [{ id: Number(invoiceId) }] : [])] } });
      if (inv) {
        const expected = inv.netPayable || inv.totalAmount;
        const ok = amountsMatch(out, expected);
        let applied = false;
        if (ok && input.apply) {
          await db.contractorInvoice.update({ where: { id: inv.id }, data: { reconciledAt: now } });
          applied = true;
        }
        results.push({ reference: ref, amount: out, kind: "CONTRACTOR_INVOICE", id: inv.id, expected, status: ok ? "MATCHED" : "AMOUNT_MISMATCH", applied, note: inv.status !== "PAID" ? `Invoice is ${inv.status} - record the payment on the invoice` : undefined });
        continue;
      }

      const contrib = await db.investorContribution.findFirst({ where: { paymentReference: ref } });
      if (contrib) {
        const ok = amountsMatch(row.amount, contrib.contributionAmount);
        let applied = false;
        if (ok && input.apply) {
          await db.investorContribution.update({ where: { id: contrib.id }, data: { reconciledAt: now } });
          applied = true;
        }
        results.push({ reference: ref, amount: row.amount, kind: "INVESTMENT_RECEIPT", id: contrib.id, expected: contrib.contributionAmount, status: ok ? "MATCHED" : "AMOUNT_MISMATCH", applied, note: contrib.paymentStatus !== "PAID" ? `Contribution is ${contrib.paymentStatus}` : undefined });
        continue;
      }

      const rem = await db.agentRemittance.findFirst({ where: { reference: ref } });
      if (rem) {
        const ok = amountsMatch(row.amount, rem.netRemitted);
        let applied = false;
        if (ok && input.apply) {
          await db.agentRemittance.update({ where: { id: rem.id }, data: { reconciledAt: now } });
          applied = true;
        }
        results.push({ reference: ref, amount: row.amount, kind: "AGENT_REMITTANCE", id: rem.id, expected: rem.netRemitted, status: ok ? "MATCHED" : "AMOUNT_MISMATCH", applied });
        continue;
      }

      unmatched.push({ reference: ref, amount: row.amount });
    }

    await createAuditLog(user.id, "RECONCILE_BANK_STATEMENT", "BankStatement", null, {
      rows: input.rows.length,
      matched: results.filter((r) => r.status === "MATCHED").length,
      mismatched: results.filter((r) => r.status === "AMOUNT_MISMATCH").length,
      unmatched: unmatched.length,
      apply: input.apply,
    });
    return { results, unmatched };
  });

// ═══════════════════════════════════════════════════════════════
//  Investor bank verification
// ═══════════════════════════════════════════════════════════════

export const verifyInvestorBankDetails = baseProcedure
  .input(z.object({ authToken: z.string(), userId: z.number(), note: z.string().min(5, "Record how you verified it (e.g. bank letter checked)") }))
  .mutation(async ({ input }) => {
    const user = await managerOnly(input.authToken);
    const target = await db.user.findUnique({ where: { id: input.userId }, select: { id: true, bankAccountNumber: true, name: true } });
    if (!target?.bankAccountNumber) throw new TRPCError({ code: "BAD_REQUEST", message: "This investor has no bank account on file." });
    await db.user.update({ where: { id: target.id }, data: { bankVerifiedAt: new Date() } });
    await createAuditLog(user.id, "VERIFY_INVESTOR_BANK", "User", target.id, { note: input.note });
    await createNotification(target.id, "Bank account verified", "Your payout bank account has been verified.", "SUCCESS", "SYSTEM");
    return { success: true };
  });
