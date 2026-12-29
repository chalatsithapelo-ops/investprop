import { db } from "~/server/db";
import { postEntry } from "~/server/accounting/ledger";
import {
  revenueRecognitionEntry,
  type JournalEntryDraft,
  type JournalLineDraft,
} from "~/accounting-calculations";

// Operating-side postings (contractors, retention, rent, agents, unit sales,
// fee collection). Each carries a deterministic AUTO- reference so a replay or
// retry can never double-post.

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

async function refExists(reference: string) {
  return !!(await db.journalEntry.findFirst({ where: { reference }, select: { id: true } }));
}

const line = (accountCode: string, debit: number, credit: number, memo: string): JournalLineDraft => ({
  accountCode,
  debit: round2(debit),
  credit: round2(credit),
  memo,
});

const nonZero = (lines: JournalLineDraft[]) => lines.filter((l) => l.debit > 0 || l.credit > 0);

/** Contractor invoice approved: cost + input VAT against payables, with retention held back. */
export async function postContractorInvoiceApproved(invoiceId: number, actorId: number) {
  const reference = `AUTO-INV-${invoiceId}`;
  if (await refExists(reference)) return null;
  const inv = await db.contractorInvoice.findUnique({
    where: { id: invoiceId },
    include: {
      workOrder: {
        select: {
          title: true,
          propertyId: true,
          property: { select: { propertyFlip: { select: { id: true } }, propertyDevelopment: { select: { id: true } } } },
        },
      },
    },
  });
  if (!inv) return null;
  const costAccount = inv.workOrder.property.propertyDevelopment || inv.workOrder.property.propertyFlip ? "1200" : "5500";
  const amount = round2(inv.amount);
  const vat = round2(inv.taxAmount);
  const retention = round2(inv.retentionHeld);
  const net = round2(amount + vat - retention);
  const draft: JournalEntryDraft = {
    kind: "CONTRACTOR_INVOICE",
    date: inv.reviewedAt ?? new Date(),
    description: `Contractor invoice ${inv.invoiceNumber} - ${inv.workOrder.title}`,
    reference,
    lines: nonZero([
      line(costAccount, amount, 0, "Contractor cost"),
      line("1400", vat, 0, "Input VAT"),
      line("2600", 0, net, "Payable to contractor"),
      line("2100", 0, retention, "Retention withheld"),
    ]),
  };
  return postEntry(inv.workOrder.propertyId, draft, actorId);
}

/** Contractor invoice paid: clears the payable against bank. */
export async function postContractorInvoicePaid(invoiceId: number, actorId: number) {
  const reference = `AUTO-INVPAY-${invoiceId}`;
  if (await refExists(reference)) return null;
  const inv = await db.contractorInvoice.findUnique({
    where: { id: invoiceId },
    include: { workOrder: { select: { propertyId: true } } },
  });
  if (!inv || inv.status !== "PAID") return null;
  const net = round2(inv.netPayable);
  if (net <= 0) return null;
  return postEntry(
    inv.workOrder.propertyId,
    {
      kind: "CONTRACTOR_PAYMENT",
      date: inv.paidAt ?? new Date(),
      description: `Paid contractor invoice ${inv.invoiceNumber}${inv.paymentReference ? ` (ref ${inv.paymentReference})` : ""}`,
      reference,
      lines: [line("2600", net, 0, "Payable settled"), line("1000", 0, net, "Bank payment")],
    },
    actorId,
  );
}

export async function postRetentionRelease(args: { workOrderId: number; propertyId: number; amount: number; ref: string }, actorId: number) {
  const reference = `AUTO-RETREL-${args.workOrderId}`;
  if (await refExists(reference)) return null;
  const amount = round2(args.amount);
  if (amount <= 0) return null;
  return postEntry(
    args.propertyId,
    {
      kind: "RETENTION_RELEASE",
      date: new Date(),
      description: `Retention released - work order #${args.workOrderId} (ref ${args.ref})`,
      reference,
      lines: [line("2100", amount, 0, "Retention released"), line("1000", 0, amount, "Bank payment")],
    },
    actorId,
  );
}

/** Tenant rent received directly into the SPV account. */
export async function postRentReceived(
  args: { propertyId: number; chargeId: number; amount: number; date: Date; tenant: string; period: string },
  actorId: number,
) {
  const reference = `AUTO-RENT-${args.chargeId}-${Math.round(args.amount * 100)}-${args.date.getTime()}`;
  if (await refExists(reference)) return null;
  const amount = round2(args.amount);
  if (amount <= 0) return null;
  return postEntry(
    args.propertyId,
    {
      kind: "RENT_RECEIVED",
      date: args.date,
      description: `Rent received - ${args.tenant} (${args.period})`,
      reference,
      lines: [line("1000", amount, 0, "Rent banked"), line("4100", 0, amount, "Rental revenue")],
    },
    actorId,
  );
}

/** Managing agent remittance: gross rent as revenue, agent fee as expense, net as cash. */
export async function postAgentRemittance(remittanceId: number, actorId: number) {
  const reference = `AUTO-AGENT-${remittanceId}`;
  if (await refExists(reference)) return null;
  const r = await db.agentRemittance.findUnique({ where: { id: remittanceId } });
  if (!r) return null;
  const agent = await db.managingAgent.findUnique({ where: { id: r.managingAgentId }, select: { name: true } });
  return postEntry(
    r.propertyId,
    {
      kind: "AGENT_REMITTANCE",
      date: r.receivedAt,
      description: `Agent remittance ${r.period} - ${agent?.name ?? `agent #${r.managingAgentId}`}`,
      reference,
      lines: nonZero([
        line("1000", r.netRemitted, 0, "Net remitted to SPV"),
        line("5600", r.agentFee, 0, "Managing agent fee"),
        line("5500", r.otherDeductions, 0, "Other agent deductions"),
        line("4100", 0, r.grossRent, "Gross rent collected"),
      ]),
    },
    actorId,
  );
}

/** Unit sale on transfer: revenue, output VAT, deposit release and cost of sale. */
export async function postUnitSale(
  args: { unitId: number; propertyId: number; unitNumber: string; saleValue: number; costOfSale: number; depositApplied: number; vatApplicable: boolean; date: Date },
  actorId: number,
) {
  const reference = `AUTO-SALE-${args.unitId}`;
  if (await refExists(reference)) return null;
  const rr = revenueRecognitionEntry({
    saleValue: args.saleValue,
    costOfSale: args.costOfSale,
    depositApplied: args.depositApplied,
    vatApplicable: args.vatApplicable,
    date: args.date,
    unitRef: `Unit ${args.unitNumber}`,
  });
  return postEntry(
    args.propertyId,
    { ...rr.draft, reference, lines: nonZero(rr.draft.lines) },
    actorId,
  );
}

/** Platform fee swept from the SPV account to the platform. */
export async function postFeeCollection(feeId: number, actorId: number) {
  const reference = `AUTO-FEE-${feeId}`;
  if (await refExists(reference)) return null;
  const fee = await db.platformRevenue.findUnique({ where: { id: feeId } });
  if (!fee || !fee.propertyId) return null;
  const amount = round2(fee.feeAmount);
  if (amount <= 0) return null;
  return postEntry(
    fee.propertyId,
    {
      kind: "FEE_COLLECTION",
      date: new Date(),
      description: `Platform fee collected - ${fee.feeType.replace(/_/g, " ").toLowerCase()} (#${fee.id})`,
      reference,
      lines: [line("5400", amount, 0, "Platform fee"), line("1000", 0, amount, "Bank payment to platform")],
    },
    actorId,
  );
}
