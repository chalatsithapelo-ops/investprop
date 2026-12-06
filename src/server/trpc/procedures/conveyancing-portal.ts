import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { db } from "~/server/db";
import { baseProcedure } from "~/server/trpc/main";
import { getAuthenticatedUser, requireRole } from "~/server/trpc/auth-helpers";
import { createAuditLog } from "~/server/trpc/procedures/audit-log";
import { createNotification } from "~/server/trpc/procedures/notifications";

// Conveyancers handle transfer / registration; managers + admin also oversee.
// The independent compliance officer gets read-only visibility of every matter.
const CONVEYANCER_ROLES = ["CONVEYANCER", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER"] as const;
const CONVEYANCER_READ_ROLES = [...CONVEYANCER_ROLES, "COMPLIANCE_OFFICER"] as const;

const TRANSFER_STEPS = [
  "AUCTION_WON",
  "DEPOSIT_PAID",
  "SPV_ASSIGNED",
  "CESSION_EXECUTED",
  "CONVEYANCING_IN_PROGRESS",
  "REGISTERED_AT_DEEDS",
  "TRANSFER_COMPLETE",
] as const;

/** Standard transfer checklist seeded on every matter. */
const CHECKLIST_TEMPLATE: { key: string; label: string; required: boolean; gate: "REGISTRATION" | "COMPLETION" }[] = [
  { key: "FICA_PARTIES", label: "FICA verification of seller and purchaser (SPV directors)", required: true, gate: "REGISTRATION" },
  { key: "TRANSFER_DOCS_SIGNED", label: "Transfer documents signed by all parties", required: true, gate: "REGISTRATION" },
  { key: "RATES_CLEARANCE", label: "Rates and taxes clearance certificate", required: true, gate: "REGISTRATION" },
  { key: "LEVY_CLEARANCE", label: "Levy clearance (body corporate / HOA)", required: false, gate: "REGISTRATION" },
  { key: "TRANSFER_DUTY", label: "Transfer duty / VAT receipt from SARS", required: true, gate: "REGISTRATION" },
  { key: "BOND_CANCELLATION", label: "Existing bond cancellation figures and consent", required: false, gate: "REGISTRATION" },
  { key: "FUNDS_IN_TRUST", label: "Purchase funds / guarantees received in trust", required: true, gate: "REGISTRATION" },
  { key: "COMPLIANCE_CERTS", label: "Compliance certificates (electrical, plumbing, beetle, gas)", required: false, gate: "REGISTRATION" },
  { key: "LODGEMENT", label: "Lodged at the Deeds Office", required: true, gate: "REGISTRATION" },
  { key: "REGISTRATION", label: "Registration confirmed by the Deeds Office", required: true, gate: "COMPLETION" },
  { key: "FUNDS_DISBURSED", label: "Trust funds disbursed and matter account closed", required: true, gate: "COMPLETION" },
];

const REQUIRED_FOR_REGISTRATION = CHECKLIST_TEMPLATE.filter((c) => c.required && c.gate === "REGISTRATION").map((c) => c.key);

const STALE_DAYS = 14;

async function ensureChecklist(acquisitionId: number) {
  const count = await db.conveyancingChecklistItem.count({ where: { acquisitionId } });
  if (count > 0) return;
  await db.conveyancingChecklistItem.createMany({
    data: CHECKLIST_TEMPLATE.map((c, i) => ({
      acquisitionId,
      key: c.key,
      label: c.label,
      required: c.required,
      sortOrder: i,
    })),
    skipDuplicates: true,
  });
}

function matterAlerts(a: {
  transferStatus: string;
  updatedAt: Date;
  ratesClearanceExpiry: Date | null;
  trustFundsReceived: number;
  trustFundsDisbursed: number;
  cessionExecuted: boolean;
  expectedTransferDate: Date | null;
}) {
  const alerts: { code: string; severity: "HIGH" | "MEDIUM"; text: string }[] = [];
  const now = Date.now();
  const done = a.transferStatus === "TRANSFER_COMPLETE";
  if (!done) {
    const idleDays = Math.floor((now - a.updatedAt.getTime()) / 86_400_000);
    if (idleDays >= STALE_DAYS) {
      alerts.push({ code: "STALE", severity: "MEDIUM", text: `No update for ${idleDays} days` });
    }
    if (a.ratesClearanceExpiry) {
      const days = Math.ceil((a.ratesClearanceExpiry.getTime() - now) / 86_400_000);
      if (days < 0) alerts.push({ code: "CLEARANCE_EXPIRED", severity: "HIGH", text: "Rates clearance has expired" });
      else if (days <= 14) alerts.push({ code: "CLEARANCE_EXPIRING", severity: "MEDIUM", text: `Rates clearance expires in ${days} days` });
    }
    if (a.expectedTransferDate && a.expectedTransferDate.getTime() < now) {
      alerts.push({ code: "OVERDUE", severity: "HIGH", text: "Past the expected transfer date" });
    }
    if (!a.cessionExecuted && ["CONVEYANCING_IN_PROGRESS", "REGISTERED_AT_DEEDS"].includes(a.transferStatus)) {
      alerts.push({ code: "NO_CESSION", severity: "HIGH", text: "Cession to SPV not executed" });
    }
  } else if (a.trustFundsReceived - a.trustFundsDisbursed > 0.005) {
    alerts.push({ code: "TRUST_BALANCE", severity: "HIGH", text: "Completed matter still holds trust funds" });
  }
  if (a.trustFundsDisbursed - a.trustFundsReceived > 0.005) {
    alerts.push({ code: "TRUST_OVERDRAWN", severity: "HIGH", text: "Trust account overdrawn" });
  }
  return alerts;
}

/**
 * Conveyancer transfer queue — every acquisition and its transfer/registration
 * progress. Conveyancers advance each matter through the Deeds Office pipeline.
 */
export const getConveyancingQueue = baseProcedure
  .input(z.object({ authToken: z.string() }))
  .query(async ({ input }) => {
    const user = await getAuthenticatedUser(input.authToken);
    requireRole(user, [...CONVEYANCER_READ_ROLES], "Conveyancer access required");

    const acquisitions = await db.acquisition.findMany({
      orderBy: { updatedAt: "desc" },
      include: {
        property: { select: { id: true, title: true, city: true, state: true } },
        spv: { select: { id: true, name: true, registrationNumber: true } },
        checklist: { select: { status: true, required: true } },
      },
    });

    const rows = acquisitions.map((a) => {
      const alerts = matterAlerts(a);
      const checklistTotal = a.checklist.filter((c) => c.status !== "NOT_APPLICABLE").length;
      const checklistDone = a.checklist.filter((c) => c.status === "DONE").length;
      return {
        id: a.id,
        propertyId: a.propertyId,
        propertyTitle: a.property.title,
        location: [a.property.city, a.property.state].filter(Boolean).join(", "),
        spvName: a.spv?.name ?? null,
        spvRegistration: a.spv?.registrationNumber ?? null,
        purchasePrice: a.purchasePrice,
        transferDuty: a.transferDuty,
        conveyancingFees: a.conveyancingFees,
        cessionExecuted: a.cessionExecuted,
        cessionDate: a.cessionDate,
        deedsOfficeRef: a.deedsOfficeRef,
        transferStatus: a.transferStatus,
        stepIndex: TRANSFER_STEPS.indexOf(a.transferStatus as any),
        expectedTransferDate: a.expectedTransferDate,
        actualTransferDate: a.actualTransferDate,
        lodgementDate: a.lodgementDate,
        ratesClearanceExpiry: a.ratesClearanceExpiry,
        trustFundsReceived: a.trustFundsReceived,
        trustFundsDisbursed: a.trustFundsDisbursed,
        trustBalance: Math.round((a.trustFundsReceived - a.trustFundsDisbursed) * 100) / 100,
        checklistTotal,
        checklistDone,
        alerts,
        notes: a.notes,
        updatedAt: a.updatedAt,
      };
    });

    const summary = {
      total: rows.length,
      inProgress: rows.filter((r) => r.transferStatus !== "TRANSFER_COMPLETE").length,
      completed: rows.filter((r) => r.transferStatus === "TRANSFER_COMPLETE").length,
      awaitingCession: rows.filter((r) => !r.cessionExecuted).length,
      withAlerts: rows.filter((r) => r.alerts.length > 0).length,
      trustHeld: rows.reduce((s, r) => s + r.trustBalance, 0),
    };

    return { rows, summary, steps: TRANSFER_STEPS };
  });

/** One matter in full: checklist and activity timeline. */
export const getConveyancingMatter = baseProcedure
  .input(z.object({ authToken: z.string(), acquisitionId: z.number() }))
  .query(async ({ input }) => {
    const user = await getAuthenticatedUser(input.authToken);
    requireRole(user, [...CONVEYANCER_READ_ROLES], "Conveyancer access required");
    const acq = await db.acquisition.findUnique({ where: { id: input.acquisitionId }, select: { id: true } });
    if (!acq) throw new TRPCError({ code: "NOT_FOUND", message: "Acquisition not found" });

    if (user.role !== "COMPLIANCE_OFFICER") await ensureChecklist(acq.id);

    const [checklist, timeline] = await Promise.all([
      db.conveyancingChecklistItem.findMany({
        where: { acquisitionId: acq.id },
        orderBy: { sortOrder: "asc" },
      }),
      db.auditLog.findMany({
        where: { entity: "Acquisition", entityId: acq.id },
        orderBy: { createdAt: "desc" },
        take: 50,
        include: { user: { select: { name: true, role: true } } },
      }),
    ]);

    return {
      checklist: checklist.map((c) => ({
        id: c.id,
        key: c.key,
        label: c.label,
        required: c.required,
        status: c.status,
        dueDate: c.dueDate,
        completedAt: c.completedAt,
        documentUrl: c.documentUrl,
        note: c.note,
      })),
      timeline: timeline.map((t) => ({
        id: t.id,
        action: t.action,
        changes: t.changes,
        actor: t.user?.name ?? "System",
        role: t.user?.role ?? null,
        createdAt: t.createdAt,
      })),
    };
  });

/** Tick off / annotate a checklist item (with optional supporting document). */
export const updateConveyancingChecklistItem = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      itemId: z.number(),
      status: z.enum(["PENDING", "IN_PROGRESS", "DONE", "NOT_APPLICABLE"]).optional(),
      dueDate: z.string().nullable().optional(),
      documentUrl: z.string().max(500).nullable().optional(),
      note: z.string().max(1000).nullable().optional(),
    }),
  )
  .mutation(async ({ input }) => {
    const user = await getAuthenticatedUser(input.authToken);
    requireRole(user, [...CONVEYANCER_ROLES], "Conveyancer access required");
    const item = await db.conveyancingChecklistItem.findUnique({ where: { id: input.itemId } });
    if (!item) throw new TRPCError({ code: "NOT_FOUND", message: "Checklist item not found" });
    if (input.status === "NOT_APPLICABLE" && item.required) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "A required step cannot be marked not applicable." });
    }

    const data: any = {};
    if (input.status) {
      data.status = input.status;
      data.completedAt = input.status === "DONE" ? new Date() : null;
      data.completedById = input.status === "DONE" ? user.id : null;
    }
    if (input.dueDate !== undefined) data.dueDate = input.dueDate ? new Date(input.dueDate) : null;
    if (input.documentUrl !== undefined) data.documentUrl = input.documentUrl || null;
    if (input.note !== undefined) data.note = input.note?.trim() || null;

    const updated = await db.conveyancingChecklistItem.update({ where: { id: item.id }, data });
    await createAuditLog(user.id, "CONVEYANCING_CHECKLIST_UPDATE", "Acquisition", item.acquisitionId, {
      item: item.key,
      status: updated.status,
    });
    return { id: updated.id, status: updated.status };
  });

/** Record money received into / paid out of the matter's trust account. */
export const recordConveyancingTrustMovement = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      acquisitionId: z.number(),
      direction: z.enum(["RECEIVED", "DISBURSED"]),
      amount: z.number().positive().max(1_000_000_000),
      reference: z.string().min(2).max(120),
      payee: z.string().max(160).optional(),
    }),
  )
  .mutation(async ({ input }) => {
    const user = await getAuthenticatedUser(input.authToken);
    requireRole(user, [...CONVEYANCER_ROLES], "Conveyancer access required");
    const acq = await db.acquisition.findUnique({ where: { id: input.acquisitionId } });
    if (!acq) throw new TRPCError({ code: "NOT_FOUND", message: "Acquisition not found" });

    const balance = acq.trustFundsReceived - acq.trustFundsDisbursed;
    if (input.direction === "DISBURSED" && input.amount > balance + 0.005) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Trust account cannot be overdrawn. Balance is R${balance.toFixed(2)}.`,
      });
    }

    const updated = await db.acquisition.update({
      where: { id: acq.id },
      data:
        input.direction === "RECEIVED"
          ? { trustFundsReceived: { increment: input.amount } }
          : { trustFundsDisbursed: { increment: input.amount } },
    });
    await createAuditLog(user.id, `CONVEYANCING_TRUST_${input.direction}`, "Acquisition", acq.id, {
      amount: input.amount,
      reference: input.reference,
      payee: input.payee ?? null,
      balanceAfter: updated.trustFundsReceived - updated.trustFundsDisbursed,
    });
    return {
      trustFundsReceived: updated.trustFundsReceived,
      trustFundsDisbursed: updated.trustFundsDisbursed,
      trustBalance: Math.round((updated.trustFundsReceived - updated.trustFundsDisbursed) * 100) / 100,
    };
  });

/** Conveyancer advances a matter: update status, deeds ref, fees, dates. */
export const updateConveyancingMatter = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      acquisitionId: z.number(),
      transferStatus: z.enum(TRANSFER_STEPS).optional(),
      deedsOfficeRef: z.string().max(100).optional(),
      conveyancingFees: z.number().min(0).optional(),
      transferDuty: z.number().min(0).optional(),
      cessionExecuted: z.boolean().optional(),
      expectedTransferDate: z.string().optional(),
      actualTransferDate: z.string().optional(),
      lodgementDate: z.string().optional(),
      ratesClearanceExpiry: z.string().optional(),
      notes: z.string().max(2000).optional(),
    }),
  )
  .mutation(async ({ input }) => {
    const user = await getAuthenticatedUser(input.authToken);
    requireRole(user, [...CONVEYANCER_ROLES], "Conveyancer access required");

    const existing = await db.acquisition.findUnique({ where: { id: input.acquisitionId } });
    if (!existing) throw new TRPCError({ code: "NOT_FOUND", message: "Acquisition not found" });

    // Completion controls: a matter cannot be registered / completed with an open file.
    if (
      input.transferStatus &&
      input.transferStatus !== existing.transferStatus &&
      ["REGISTERED_AT_DEEDS", "TRANSFER_COMPLETE"].includes(input.transferStatus)
    ) {
      await ensureChecklist(existing.id);
      const items = await db.conveyancingChecklistItem.findMany({ where: { acquisitionId: existing.id } });
      const open = items.filter((i) => {
        if (!i.required || i.status === "DONE" || i.status === "NOT_APPLICABLE") return false;
        return input.transferStatus === "TRANSFER_COMPLETE" || REQUIRED_FOR_REGISTRATION.includes(i.key);
      });
      if (open.length > 0) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Complete the checklist first: ${open.map((i) => i.label).slice(0, 3).join("; ")}${open.length > 3 ? ` (+${open.length - 3} more)` : ""}`,
        });
      }
      if (input.transferStatus === "TRANSFER_COMPLETE") {
        const balance = existing.trustFundsReceived - existing.trustFundsDisbursed;
        if (Math.abs(balance) > 0.005) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Trust account must be nil before completion (balance R${balance.toFixed(2)}).`,
          });
        }
      }
    }

    const data: any = {};
    if (input.transferStatus) data.transferStatus = input.transferStatus;
    if (input.deedsOfficeRef !== undefined) data.deedsOfficeRef = input.deedsOfficeRef.trim() || null;
    if (input.conveyancingFees !== undefined) data.conveyancingFees = input.conveyancingFees;
    if (input.transferDuty !== undefined) data.transferDuty = input.transferDuty;
    if (input.cessionExecuted !== undefined) {
      data.cessionExecuted = input.cessionExecuted;
      if (input.cessionExecuted && !existing.cessionDate) data.cessionDate = new Date();
    }
    if (input.expectedTransferDate) data.expectedTransferDate = new Date(input.expectedTransferDate);
    if (input.actualTransferDate) data.actualTransferDate = new Date(input.actualTransferDate);
    if (input.lodgementDate) data.lodgementDate = new Date(input.lodgementDate);
    if (input.ratesClearanceExpiry) data.ratesClearanceExpiry = new Date(input.ratesClearanceExpiry);
    if (input.transferStatus === "TRANSFER_COMPLETE" && !existing.actualTransferDate && !input.actualTransferDate) {
      data.actualTransferDate = new Date();
    }
    if (input.notes !== undefined) data.notes = input.notes.trim() || null;

    const updated = await db.acquisition.update({ where: { id: input.acquisitionId }, data });

    await createAuditLog(user.id, "UPDATE_CONVEYANCING_MATTER", "Acquisition", updated.id, {
      transferStatus: updated.transferStatus,
      deedsOfficeRef: updated.deedsOfficeRef,
    });

    // Keep the deal team in the loop on milestone changes.
    if (input.transferStatus && input.transferStatus !== existing.transferStatus) {
      const managers = await db.user.findMany({
        where: { role: { in: ["DEVELOPMENT_MANAGER", "PROJECT_MANAGER"] }, status: "ACTIVE" },
        select: { id: true },
      });
      await Promise.all(
        managers.map((m) =>
          createNotification(
            m.id,
            "Transfer progress update",
            `Matter #${updated.id} moved to ${input.transferStatus!.replace(/_/g, " ").toLowerCase()}.`,
            input.transferStatus === "TRANSFER_COMPLETE" ? "SUCCESS" : "INFO",
            "SYSTEM",
            null,
          ).catch(() => undefined),
        ),
      );
    }

    return { id: updated.id, transferStatus: updated.transferStatus };
  });
