import { db } from "~/server/db";
import { postEntry } from "~/server/accounting/ledger";
import type { JournalEntryDraft, JournalLineDraft } from "~/accounting-calculations";

// Money events post themselves to the property ledger so the GL cannot drift from
// the sub-ledgers. Each entry carries a deterministic AUTO- reference, which makes
// posting idempotent and lets compliance find any money event with no journal.

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const contribRef = (id: number) => `AUTO-CONTRIB-${id}`;
const distRef = (id: number) => `AUTO-DIST-${id}`;

async function refExists(reference: string) {
  return !!(await db.journalEntry.findFirst({ where: { reference }, select: { id: true } }));
}

const line = (accountCode: string, debit: number, credit: number, memo: string, investorId?: number): JournalLineDraft => ({
  accountCode,
  debit,
  credit,
  memo,
  ...(investorId ? { investorId } : {}),
});

export async function postContributionToLedger(contributionId: number, actorId?: number) {
  const reference = contribRef(contributionId);
  if (await refExists(reference)) return null;
  const c = await db.investorContribution.findUnique({
    where: { id: contributionId },
    include: { investor: { select: { name: true } } },
  });
  if (!c || c.paymentStatus !== "PAID" || c.deletedAt) return null;
  const amount = round2(c.contributionAmount);
  if (amount <= 0) return null;
  const draft: JournalEntryDraft = {
    kind: "CAPITAL_CONTRIBUTION",
    date: c.contributionDate,
    description: `Capital contribution - ${c.investor.name} (contribution #${c.id})`,
    reference,
    lines: [line("1000", amount, 0, "Cash received"), line("3000", 0, amount, "Investor capital", c.investorId)],
  };
  return postEntry(c.propertyId, draft, actorId ?? c.investorId);
}

export async function postDistributionToLedger(distributionId: number, actorId: number) {
  const reference = distRef(distributionId);
  if (await refExists(reference)) return null;
  const d = await db.distribution.findUnique({ where: { id: distributionId }, include: { payouts: true } });
  if (!d || d.status !== "DISTRIBUTED" || d.payouts.length === 0) return null;

  const capitalReturn = d.type === "CAPITAL_RETURN";
  const payoutGross = round2(d.payouts.reduce((s, p) => s + p.grossAmount, 0));
  const tax = round2(d.payouts.reduce((s, p) => s + p.taxWithheld, 0));
  const fee = round2(d.managementFee);
  // Whatever of the net pool did not go to investors was retained by the platform as carry.
  const carry = Math.max(0, round2(d.netAmount - payoutGross));

  const lines: JournalLineDraft[] = [];
  if (capitalReturn) {
    for (const p of d.payouts) {
      const g = round2(p.grossAmount);
      if (g > 0) lines.push(line("3000", g, 0, "Return of capital", p.investorId));
    }
  } else if (payoutGross > 0) {
    lines.push(line("3900", payoutGross, 0, "Distribution to investors"));
  }
  if (fee > 0) lines.push(line("5400", fee, 0, "Platform management fee"));
  if (carry > 0) lines.push(line("3900", carry, 0, "Platform carry"));
  const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
  if (totalDebit <= 0) return null;
  if (tax > 0) lines.push(line("2300", 0, tax, "Withholding tax owed to SARS"));
  lines.push(line("1000", 0, round2(totalDebit - tax), "Cash paid out"));

  const draft: JournalEntryDraft = {
    kind: "DISTRIBUTION",
    date: d.distributedAt ?? new Date(),
    description: `${d.type.replace(/_/g, " ").toLowerCase()} distribution #${d.id}${d.period ? ` (${d.period})` : ""}`,
    reference,
    lines,
  };
  return postEntry(d.propertyId, draft, actorId);
}

/** Cooling-off refund: capital returned to the investor (credited to their wallet). */
export async function postCoolingOffRefundToLedger(args: {
  propertyId: number;
  investorId: number;
  amount: number;
  ledgerEntryId: number;
}) {
  const reference = `AUTO-COOLOFF-${args.ledgerEntryId}`;
  if (await refExists(reference)) return null;
  const amount = round2(args.amount);
  if (amount <= 0) return null;
  return postEntry(
    args.propertyId,
    {
      kind: "MANUAL",
      date: new Date(),
      description: `Cooling-off refund to investor #${args.investorId}`,
      reference,
      lines: [
        line("3000", amount, 0, "Capital returned within cooling-off", args.investorId),
        line("1000", 0, amount, "Cash credited to investor wallet"),
      ],
    },
    args.investorId,
  );
}

/** Money events that have no journal yet. Properties with hand-posted entries are left to the accountant. */
export async function findUnpostedMoney() {
  const [manualCap, manualDist, posted, contribs, dists] = await Promise.all([
    db.journalEntry.findMany({ where: { kind: "CAPITAL_CONTRIBUTION", OR: [{ reference: null }, { NOT: { reference: { startsWith: "AUTO-" } } }] }, select: { propertyId: true } }),
    db.journalEntry.findMany({ where: { kind: "DISTRIBUTION", OR: [{ reference: null }, { NOT: { reference: { startsWith: "AUTO-" } } }] }, select: { propertyId: true } }),
    db.journalEntry.findMany({ where: { reference: { startsWith: "AUTO-" } }, select: { reference: true } }),
    db.investorContribution.findMany({
      where: { paymentStatus: "PAID", deletedAt: null },
      select: { id: true, propertyId: true, contributionAmount: true },
    }),
    db.distribution.findMany({
      where: { status: "DISTRIBUTED", deletedAt: null },
      select: { id: true, propertyId: true, netAmount: true },
    }),
  ]);
  const have = new Set(posted.map((p) => p.reference));
  const manualCapProps = new Set(manualCap.map((m) => m.propertyId));
  const manualDistProps = new Set(manualDist.map((m) => m.propertyId));
  return {
    contributions: contribs.filter((c) => !have.has(contribRef(c.id)) && !manualCapProps.has(c.propertyId)),
    distributions: dists.filter((d) => !have.has(distRef(d.id)) && !manualDistProps.has(d.propertyId)),
    manualProperties: [...new Set([...manualCapProps, ...manualDistProps])],
  };
}

export async function backfillLedgerPostings(actorId: number) {
  const missing = await findUnpostedMoney();
  let contributionsPosted = 0;
  let distributionsPosted = 0;
  const failures: string[] = [];
  for (const c of missing.contributions) {
    try {
      if (await postContributionToLedger(c.id, actorId)) contributionsPosted++;
    } catch (e: any) {
      failures.push(`contribution ${c.id}: ${e?.message ?? e}`);
    }
  }
  for (const d of missing.distributions) {
    try {
      if (await postDistributionToLedger(d.id, actorId)) distributionsPosted++;
    } catch (e: any) {
      failures.push(`distribution ${d.id}: ${e?.message ?? e}`);
    }
  }
  return { contributionsPosted, distributionsPosted, skippedManualProperties: missing.manualProperties, failures };
}
