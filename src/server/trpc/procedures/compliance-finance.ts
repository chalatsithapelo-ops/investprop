import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { db } from "~/server/db";
import { baseProcedure } from "~/server/trpc/main";
import { getAuthenticatedUser, requireRole } from "~/server/trpc/auth-helpers";
import { createAuditLog } from "~/server/trpc/procedures/audit-log";
import { createNotification } from "~/server/trpc/procedures/notifications";
import { getFeeConfig } from "~/server/fees/platform-fees";
import { findUnpostedMoney } from "~/server/accounting/auto-post";

// Independent financial oversight for the compliance officer (Refuge Financial
// Services): every rand in, out and held in between, with control exceptions
// and a signed period opinion. Everything here is READ-ONLY except the
// sign-off, so the compliance function can never move money it audits.
const FINANCE_OVERSIGHT_ROLES = ["COMPLIANCE_OFFICER", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER"] as const;

/** Single-transaction value above which enhanced due-diligence is expected (FICA/FIC). */
const LARGE_TXN_ZAR = 50_000;
const WITHDRAWAL_SLA_DAYS = 3;
const PAYOUT_RECON_DAYS = 7;
const PAYOUT_STUCK_DAYS = 14;
const SETTLEMENT_STUCK_DAYS = 3;
const COMMISSION_OVERDUE_DAYS = 30;

async function requireOversight(authToken: string) {
  const user = await getAuthenticatedUser(authToken);
  requireRole(user, [...FINANCE_OVERSIGHT_ROLES], "Compliance access required");
  return user;
}

const rands = (cents: number | null | undefined) => Math.round(((cents ?? 0) / 100) * 100) / 100;
const round2 = (n: number | null | undefined) => Math.round((n ?? 0) * 100) / 100;
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

type Severity = "BLOCKER" | "MATERIAL" | "RECOMMENDED";
type Exception = {
  code: string;
  area: string;
  severity: Severity;
  title: string;
  count: number;
  amount: number;
  detail: string;
  regulation: string;
  samples: Record<string, unknown>[];
};

function resolvePeriod(from?: string, to?: string) {
  const end = to ? new Date(to) : new Date();
  const start = from ? new Date(from) : daysAgo(90);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid reporting period" });
  }
  // Include the whole of the end day when only a date was supplied.
  if (to && to.length <= 10) end.setHours(23, 59, 59, 999);
  return { start, end };
}

async function computeFinanceControls(start: Date, end: Date) {
  const inRange = { gte: start, lte: end };

  const [
    contribPaid,
    walletDeposits,
    subscriptions,
    revenueByType,
    payoutsPaid,
    withdrawalsPaid,
    refunds,
    walletAgg,
    inFlight,
    escrow,
    contribAwaiting,
    payoutsPending,
    trustAgg,
    commissionsOpen,
  ] = await Promise.all([
    db.investorContribution.aggregate({
      where: { paymentStatus: "PAID", deletedAt: null, contributionDate: inRange },
      _sum: { contributionAmount: true },
      _count: { _all: true },
    }),
    db.walletTransaction.aggregate({
      where: { type: "DEPOSIT", status: "COMPLETED", createdAt: inRange },
      _sum: { amountCents: true },
      _count: { _all: true },
    }),
    db.subscriptionPayment.aggregate({
      where: { status: "PAID", paidAt: inRange },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    db.platformRevenue.groupBy({ by: ["feeType"], where: { createdAt: inRange }, _sum: { feeAmount: true } }),
    db.distributionPayout.aggregate({
      where: { status: "PAID", paidAt: inRange },
      _sum: { netAmount: true, taxWithheld: true, grossAmount: true },
      _count: { _all: true },
    }),
    db.walletWithdrawal.aggregate({
      where: { status: "PAID", updatedAt: inRange },
      _sum: { netCents: true, feeCents: true, amountCents: true },
      _count: { _all: true },
    }),
    db.walletTransaction.aggregate({
      where: { type: "REFUND", status: "COMPLETED", createdAt: inRange },
      _sum: { amountCents: true },
      _count: { _all: true },
    }),
    db.wallet.aggregate({ _sum: { balanceCents: true }, _count: { _all: true } }),
    db.walletWithdrawal.aggregate({
      where: { status: { in: ["REQUESTED", "APPROVED", "PROCESSING"] } },
      _sum: { amountCents: true },
      _count: { _all: true },
    }),
    db.shareTradeSettlement.aggregate({
      where: { status: { in: ["PENDING_PAYMENT", "POP_SUBMITTED"] } },
      _sum: { totalAmount: true },
      _count: { _all: true },
    }),
    db.investorContribution.aggregate({
      where: { status: "APPROVED", paymentStatus: { not: "PAID" }, deletedAt: null, cancelledAt: null },
      _sum: { contributionAmount: true },
      _count: { _all: true },
    }),
    db.distributionPayout.aggregate({
      where: { status: { in: ["PENDING", "PROCESSING"] } },
      _sum: { netAmount: true },
      _count: { _all: true },
    }),
    db.acquisition.aggregate({ _sum: { trustFundsReceived: true, trustFundsDisbursed: true } }),
    db.referralLead.aggregate({
      where: { status: "CONVERTED", commissionReceivedAt: null },
      _sum: { commissionAmount: true },
      _count: { _all: true },
    }),
  ]);

  const exceptions: Exception[] = [];

  // ── C1: wallet balances must equal the sum of their ledger lines ──
  const [wallets, walletSums] = await Promise.all([
    db.wallet.findMany({ select: { id: true, userId: true, balanceCents: true, user: { select: { name: true, investorCode: true } } } }),
    db.walletTransaction.groupBy({ by: ["walletId"], where: { status: "COMPLETED" }, _sum: { amountCents: true } }),
  ]);
  const sumByWallet = new Map(walletSums.map((s) => [s.walletId, s._sum.amountCents ?? 0]));
  const mismatched = wallets
    .map((w) => ({ w, diff: w.balanceCents - (sumByWallet.get(w.id) ?? 0) }))
    .filter((x) => x.diff !== 0);
  if (mismatched.length > 0) {
    exceptions.push({
      code: "WALLET_LEDGER_MISMATCH",
      area: "Wallet integrity",
      severity: "BLOCKER",
      title: "Wallet balance does not equal its transaction ledger",
      count: mismatched.length,
      amount: rands(mismatched.reduce((s, x) => s + Math.abs(x.diff), 0)),
      detail: "Stored wallet balance differs from the sum of completed wallet transactions. Money may have been created or lost outside the ledger.",
      regulation: "FAIS client-money / King IV financial controls",
      samples: mismatched.slice(0, 5).map((x) => ({
        walletId: x.w.id,
        investor: x.w.user?.investorCode ?? x.w.user?.name,
        balance: rands(x.w.balanceCents),
        ledger: rands(sumByWallet.get(x.w.id) ?? 0),
        difference: rands(x.diff),
      })),
    });
  }

  // ── C2: negative balances ──
  const negative = wallets.filter((w) => w.balanceCents < 0);
  if (negative.length > 0) {
    exceptions.push({
      code: "NEGATIVE_WALLET",
      area: "Wallet integrity",
      severity: "BLOCKER",
      title: "Wallets with a negative balance",
      count: negative.length,
      amount: rands(negative.reduce((s, w) => s + Math.abs(w.balanceCents), 0)),
      detail: "A negative client wallet means the platform has paid out money it did not hold.",
      regulation: "Client money rules",
      samples: negative.slice(0, 5).map((w) => ({ walletId: w.id, investor: w.user?.investorCode ?? w.user?.name, balance: rands(w.balanceCents) })),
    });
  }

  // ── C3/C4: withdrawal controls ──
  const [staleWithdrawals, paidWithdrawals] = await Promise.all([
    db.walletWithdrawal.findMany({
      where: { status: "REQUESTED", createdAt: { lt: daysAgo(WITHDRAWAL_SLA_DAYS) } },
      select: { id: true, amountCents: true, createdAt: true, user: { select: { name: true, investorCode: true } } },
      orderBy: { createdAt: "asc" },
      take: 50,
    }),
    db.walletWithdrawal.findMany({
      where: { status: "PAID" },
      select: { id: true, userId: true, reviewedById: true, amountCents: true, user: { select: { name: true, investorCode: true } } },
      orderBy: { id: "desc" },
      take: 500,
    }),
  ]);
  if (staleWithdrawals.length > 0) {
    exceptions.push({
      code: "WITHDRAWAL_SLA",
      area: "Money out",
      severity: "MATERIAL",
      title: `Withdrawal requests unprocessed for more than ${WITHDRAWAL_SLA_DAYS} days`,
      count: staleWithdrawals.length,
      amount: rands(staleWithdrawals.reduce((s, w) => s + w.amountCents, 0)),
      detail: "Investor money is being held beyond the service standard (TCF outcome 5).",
      regulation: "TCF Outcome 5",
      samples: staleWithdrawals.slice(0, 5).map((w) => ({ withdrawalId: w.id, investor: w.user?.investorCode ?? w.user?.name, amount: rands(w.amountCents), requestedAt: w.createdAt })),
    });
  }
  const noReviewer = paidWithdrawals.filter((w) => !w.reviewedById);
  if (noReviewer.length > 0) {
    exceptions.push({
      code: "WITHDRAWAL_NO_APPROVER",
      area: "Money out",
      severity: "BLOCKER",
      title: "Paid withdrawals with no recorded approver",
      count: noReviewer.length,
      amount: rands(noReviewer.reduce((s, w) => s + w.amountCents, 0)),
      detail: "Every payout must carry an authorising reviewer (segregation of duties).",
      regulation: "King IV / internal control",
      samples: noReviewer.slice(0, 5).map((w) => ({ withdrawalId: w.id, investor: w.user?.investorCode ?? w.user?.name, amount: rands(w.amountCents) })),
    });
  }
  const selfApproved = paidWithdrawals.filter((w) => w.reviewedById && w.reviewedById === w.userId);
  if (selfApproved.length > 0) {
    exceptions.push({
      code: "WITHDRAWAL_SELF_APPROVED",
      area: "Money out",
      severity: "BLOCKER",
      title: "Withdrawals approved by the account holder",
      count: selfApproved.length,
      amount: rands(selfApproved.reduce((s, w) => s + w.amountCents, 0)),
      detail: "The requester and approver are the same person - a segregation-of-duties breach.",
      regulation: "King IV / internal control",
      samples: selfApproved.slice(0, 5).map((w) => ({ withdrawalId: w.id, investor: w.user?.investorCode ?? w.user?.name, amount: rands(w.amountCents) })),
    });
  }

  // ── C5-C7: distribution payouts ──
  const [paidNoRef, unreconciled, stuckPayouts] = await Promise.all([
    db.distributionPayout.findMany({
      where: { status: "PAID", OR: [{ paymentRef: null }, { paymentRef: "" }] },
      select: { id: true, netAmount: true, investor: { select: { name: true, investorCode: true } } },
      take: 50,
    }),
    db.distributionPayout.findMany({
      where: { status: "PAID", reconciledAt: null, paidAt: { lt: daysAgo(PAYOUT_RECON_DAYS) } },
      select: { id: true, netAmount: true, paidAt: true, investor: { select: { name: true, investorCode: true } } },
      take: 50,
    }),
    db.distributionPayout.findMany({
      where: { status: { in: ["PENDING", "PROCESSING"] }, createdAt: { lt: daysAgo(PAYOUT_STUCK_DAYS) } },
      select: { id: true, netAmount: true, createdAt: true, investor: { select: { name: true, investorCode: true } } },
      take: 50,
    }),
  ]);
  const payoutSample = (p: any) => ({ payoutId: p.id, investor: p.investor?.investorCode ?? p.investor?.name, amount: round2(p.netAmount) });
  if (paidNoRef.length > 0) {
    exceptions.push({
      code: "PAYOUT_NO_REFERENCE",
      area: "Money out",
      severity: "MATERIAL",
      title: "Paid distributions without a bank/payment reference",
      count: paidNoRef.length,
      amount: round2(paidNoRef.reduce((s, p) => s + p.netAmount, 0)),
      detail: "A payout cannot be traced to a bank movement without its payment reference.",
      regulation: "Audit trail / FICA record-keeping",
      samples: paidNoRef.slice(0, 5).map(payoutSample),
    });
  }
  if (unreconciled.length > 0) {
    exceptions.push({
      code: "PAYOUT_UNRECONCILED",
      area: "Reconciliation",
      severity: "MATERIAL",
      title: `Paid distributions not reconciled to the bank after ${PAYOUT_RECON_DAYS} days`,
      count: unreconciled.length,
      amount: round2(unreconciled.reduce((s, p) => s + p.netAmount, 0)),
      detail: "Upload the bank/Paystack statement in Admin > Reconciliation to match these payouts.",
      regulation: "Financial controls",
      samples: unreconciled.slice(0, 5).map(payoutSample),
    });
  }
  if (stuckPayouts.length > 0) {
    exceptions.push({
      code: "PAYOUT_STUCK",
      area: "Money out",
      severity: "MATERIAL",
      title: `Distribution payouts pending for more than ${PAYOUT_STUCK_DAYS} days`,
      count: stuckPayouts.length,
      amount: round2(stuckPayouts.reduce((s, p) => s + p.netAmount, 0)),
      detail: "Investor distributions are owed but unpaid.",
      regulation: "TCF Outcome 5",
      samples: stuckPayouts.slice(0, 5).map(payoutSample),
    });
  }

  // ── C8: payouts must not exceed the distribution they came from ──
  const distributed = await db.distribution.findMany({
    where: { status: "DISTRIBUTED", deletedAt: null },
    select: { id: true, netAmount: true, propertyId: true },
    orderBy: { id: "desc" },
    take: 300,
  });
  if (distributed.length > 0) {
    const payoutSums = await db.distributionPayout.groupBy({
      by: ["distributionId"],
      where: { distributionId: { in: distributed.map((d) => d.id) } },
      _sum: { netAmount: true },
    });
    const paidOutBy = new Map(payoutSums.map((p) => [p.distributionId, p._sum.netAmount ?? 0]));
    const over = distributed.filter((d) => (paidOutBy.get(d.id) ?? 0) > d.netAmount + 0.01);
    if (over.length > 0) {
      exceptions.push({
        code: "DISTRIBUTION_OVERPAID",
        area: "Distributions",
        severity: "BLOCKER",
        title: "Investor payouts exceed the distribution declared",
        count: over.length,
        amount: round2(over.reduce((s, d) => s + ((paidOutBy.get(d.id) ?? 0) - d.netAmount), 0)),
        detail: "Sum of investor payouts is greater than the distribution net amount - investors may have been over-paid.",
        regulation: "Companies Act s46 / financial controls",
        samples: over.slice(0, 5).map((d) => ({ distributionId: d.id, propertyId: d.propertyId, declared: round2(d.netAmount), paidOut: round2(paidOutBy.get(d.id)) })),
      });
    }
  }

  // ── C9/C10: AML - money from unverified investors, large and structured deposits ──
  const unverifiedPaid = await db.investorContribution.findMany({
    where: {
      paymentStatus: "PAID",
      deletedAt: null,
      investor: { ficaVerified: false, ficaExempt: false },
    },
    select: { id: true, contributionAmount: true, investor: { select: { name: true, investorCode: true } }, property: { select: { title: true } } },
    orderBy: { contributionAmount: "desc" },
    take: 100,
  });
  if (unverifiedPaid.length > 0) {
    exceptions.push({
      code: "UNVERIFIED_INVESTOR_FUNDS",
      area: "AML / FICA",
      severity: "BLOCKER",
      title: "Funds accepted from investors who are not FICA-verified",
      count: unverifiedPaid.length,
      amount: round2(unverifiedPaid.reduce((s, c) => s + c.contributionAmount, 0)),
      detail: "FICA s21 requires customer due diligence before a business relationship is concluded. Verify or refund.",
      regulation: "FICA s21",
      samples: unverifiedPaid.slice(0, 5).map((c) => ({ contributionId: c.id, investor: c.investor?.investorCode ?? c.investor?.name, property: c.property?.title, amount: round2(c.contributionAmount) })),
    });
  }

  const deposits = await db.walletTransaction.findMany({
    where: { type: "DEPOSIT", status: "COMPLETED", createdAt: inRange },
    select: { id: true, amountCents: true, createdAt: true, wallet: { select: { userId: true, user: { select: { name: true, investorCode: true, ficaVerified: true, ficaExempt: true } } } } },
    orderBy: { createdAt: "asc" },
    take: 2000,
  });
  const largeDeposits = deposits.filter((d) => rands(d.amountCents) >= LARGE_TXN_ZAR && !d.wallet.user.ficaVerified && !d.wallet.user.ficaExempt);
  if (largeDeposits.length > 0) {
    exceptions.push({
      code: "LARGE_DEPOSIT_UNVERIFIED",
      area: "AML / FICA",
      severity: "BLOCKER",
      title: `Deposits of R${LARGE_TXN_ZAR.toLocaleString("en-ZA")} or more from unverified investors`,
      count: largeDeposits.length,
      amount: rands(largeDeposits.reduce((s, d) => s + d.amountCents, 0)),
      detail: "Large inflows require verified identity and source-of-funds checks; consider an STR to the FIC.",
      regulation: "FICA s28 / s29",
      samples: largeDeposits.slice(0, 5).map((d) => ({ txnId: d.id, investor: d.wallet.user.investorCode ?? d.wallet.user.name, amount: rands(d.amountCents), date: d.createdAt })),
    });
  }
  // Structuring: several sub-threshold deposits inside 7 days that together exceed the threshold.
  const byUser = new Map<number, typeof deposits>();
  for (const d of deposits) {
    if (rands(d.amountCents) >= LARGE_TXN_ZAR) continue;
    const list = byUser.get(d.wallet.userId) ?? [];
    list.push(d);
    byUser.set(d.wallet.userId, list);
  }
  const structuring: { investor: string; deposits: number; total: number }[] = [];
  for (const [, list] of byUser) {
    for (let i = 0; i < list.length; i++) {
      const windowEnd = list[i]!.createdAt.getTime() + 7 * 86_400_000;
      const win = list.filter((d) => d.createdAt.getTime() >= list[i]!.createdAt.getTime() && d.createdAt.getTime() <= windowEnd);
      const total = win.reduce((s, d) => s + rands(d.amountCents), 0);
      if (win.length >= 3 && total >= LARGE_TXN_ZAR) {
        const u = list[i]!.wallet.user;
        structuring.push({ investor: u.investorCode ?? u.name, deposits: win.length, total: round2(total) });
        break;
      }
    }
  }
  if (structuring.length > 0) {
    exceptions.push({
      code: "POSSIBLE_STRUCTURING",
      area: "AML / FICA",
      severity: "MATERIAL",
      title: "Possible structuring: several small deposits within 7 days adding up past the large-transaction threshold",
      count: structuring.length,
      amount: round2(structuring.reduce((s, x) => s + x.total, 0)),
      detail: "Review for suspicious or unusual transaction reporting under FICA s29.",
      regulation: "FICA s29",
      samples: structuring.slice(0, 5),
    });
  }

  // ── C11: paid contributions without a share certificate ──
  const noCert = await db.investorContribution.findMany({
    where: { paymentStatus: "PAID", deletedAt: null, certificate: { is: null } },
    select: { id: true, contributionAmount: true, contributionDate: true, investor: { select: { name: true, investorCode: true } } },
    take: 100,
  });
  const oldNoCert = noCert.filter((c) => c.contributionDate < daysAgo(2));
  if (oldNoCert.length > 0) {
    exceptions.push({
      code: "PAID_NO_CERTIFICATE",
      area: "Share register",
      severity: "MATERIAL",
      title: "Paid contributions with no share certificate issued",
      count: oldNoCert.length,
      amount: round2(oldNoCert.reduce((s, c) => s + c.contributionAmount, 0)),
      detail: "An investor has paid but holds no evidence of the participatory interest they bought.",
      regulation: "CISCA / Companies Act s50",
      samples: oldNoCert.slice(0, 5).map((c) => ({ contributionId: c.id, investor: c.investor?.investorCode ?? c.investor?.name, amount: round2(c.contributionAmount) })),
    });
  }

  // ── C12: unbalanced journals ──
  const journals = await db.journalEntry.findMany({
    where: { status: "POSTED" },
    select: { id: true, propertyId: true, description: true, lines: { select: { debit: true, credit: true } } },
    orderBy: { id: "desc" },
    take: 500,
  });
  const unbalanced = journals.filter((j) => {
    const dr = j.lines.reduce((s, l) => s + l.debit, 0);
    const cr = j.lines.reduce((s, l) => s + l.credit, 0);
    return Math.abs(dr - cr) > 0.01;
  });
  if (unbalanced.length > 0) {
    exceptions.push({
      code: "JOURNAL_UNBALANCED",
      area: "General ledger",
      severity: "BLOCKER",
      title: "Posted journal entries where debits do not equal credits",
      count: unbalanced.length,
      amount: round2(unbalanced.reduce((s, j) => s + Math.abs(j.lines.reduce((a, l) => a + l.debit - l.credit, 0)), 0)),
      detail: "Double-entry integrity is broken for these entries.",
      regulation: "IFRS / Companies Act s28",
      samples: unbalanced.slice(0, 5).map((j) => ({ journalId: j.id, propertyId: j.propertyId, description: j.description })),
    });
  }

  // ── C13: secondary-market settlements stuck in escrow ──
  const stuckSettlements = await db.shareTradeSettlement.findMany({
    where: { status: { in: ["PENDING_PAYMENT", "POP_SUBMITTED"] }, createdAt: { lt: daysAgo(SETTLEMENT_STUCK_DAYS) } },
    select: { id: true, totalAmount: true, status: true },
    take: 50,
  });
  if (stuckSettlements.length > 0) {
    exceptions.push({
      code: "SETTLEMENT_STUCK",
      area: "Money in between",
      severity: "MATERIAL",
      title: `Share-trade settlements unsettled for more than ${SETTLEMENT_STUCK_DAYS} days`,
      count: stuckSettlements.length,
      amount: round2(stuckSettlements.reduce((s, x) => s + x.totalAmount, 0)),
      detail: "Shares or cash are sitting in escrow awaiting payment confirmation.",
      regulation: "Financial controls",
      samples: stuckSettlements.slice(0, 5).map((s) => ({ settlementId: s.id, status: s.status, amount: round2(s.totalAmount) })),
    });
  }

  // ── C14: conveyancer trust accounts ──
  const trustMatters = await db.acquisition.findMany({
    where: { OR: [{ trustFundsReceived: { gt: 0 } }, { trustFundsDisbursed: { gt: 0 } }] },
    select: { id: true, transferStatus: true, trustFundsReceived: true, trustFundsDisbursed: true, property: { select: { title: true } } },
  });
  const trustBad = trustMatters.filter((m) => {
    const bal = m.trustFundsReceived - m.trustFundsDisbursed;
    return bal < -0.005 || (m.transferStatus === "TRANSFER_COMPLETE" && bal > 0.005);
  });
  if (trustBad.length > 0) {
    exceptions.push({
      code: "TRUST_ACCOUNT",
      area: "Third-party money",
      severity: "BLOCKER",
      title: "Conveyancer trust accounts overdrawn or still holding funds after completion",
      count: trustBad.length,
      amount: round2(trustBad.reduce((s, m) => s + Math.abs(m.trustFundsReceived - m.trustFundsDisbursed), 0)),
      detail: "Attorney trust money must balance to nil on completion (Legal Practice Act trust rules).",
      regulation: "Legal Practice Act s86",
      samples: trustBad.slice(0, 5).map((m) => ({ matterId: m.id, property: m.property.title, balance: round2(m.trustFundsReceived - m.trustFundsDisbursed) })),
    });
  }

  // ── C15: referral commission not collected ──
  const overdueCommission = await db.referralLead.findMany({
    where: { status: "CONVERTED", commissionReceivedAt: null, convertedAt: { lt: daysAgo(COMMISSION_OVERDUE_DAYS) } },
    select: { id: true, commissionAmount: true, reference: true },
    take: 50,
  });
  if (overdueCommission.length > 0) {
    exceptions.push({
      code: "COMMISSION_OVERDUE",
      area: "Third-party money",
      severity: "RECOMMENDED",
      title: `Partner commissions uncollected after ${COMMISSION_OVERDUE_DAYS} days`,
      count: overdueCommission.length,
      amount: round2(overdueCommission.reduce((s, l) => s + l.commissionAmount, 0)),
      detail: "Converted referral leads whose commission has not been received from the partner.",
      regulation: "Financial controls",
      samples: overdueCommission.slice(0, 5).map((l) => ({ leadId: l.id, reference: l.reference, amount: round2(l.commissionAmount) })),
    });
  }

  // ── C16: every wallet movement must link to something (gateway ref, trade or withdrawal) ──
  const unlinkedTxns = await db.walletTransaction.findMany({
    where: { status: "COMPLETED", createdAt: inRange, reference: null, settlementId: null, withdrawalId: null },
    select: { id: true, type: true, amountCents: true, description: true },
    take: 100,
  });
  if (unlinkedTxns.length > 0) {
    exceptions.push({
      code: "WALLET_TXN_UNLINKED",
      area: "Traceability",
      severity: "MATERIAL",
      title: "Wallet movements with no reference, trade or withdrawal link",
      count: unlinkedTxns.length,
      amount: rands(unlinkedTxns.reduce((s, t) => s + Math.abs(t.amountCents), 0)),
      detail: "These cash movements cannot be followed back to a bank/gateway reference or a business event.",
      regulation: "FICA record-keeping / audit trail",
      samples: unlinkedTxns.slice(0, 5).map((t) => ({ txnId: t.id, type: t.type, amount: rands(t.amountCents), description: t.description })),
    });
  }

  // ── C17: payouts in the same distribution must not share one payment reference ──
  const sharedRefs = await db.distributionPayout.groupBy({
    by: ["distributionId", "paymentRef"],
    where: { status: "PAID", paymentRef: { not: null } },
    _count: { _all: true },
    having: { paymentRef: { _count: { gt: 1 } } },
  });
  if (sharedRefs.length > 0) {
    exceptions.push({
      code: "PAYOUT_SHARED_REFERENCE",
      area: "Traceability",
      severity: "RECOMMENDED",
      title: "Several payouts share a single payment reference",
      count: sharedRefs.length,
      amount: 0,
      detail: "A shared reference cannot be matched to one bank line. New distributions get a unique reference per investor; older ones should be reconciled manually.",
      regulation: "Audit trail",
      samples: sharedRefs.slice(0, 5).map((r) => ({ distributionId: r.distributionId, reference: r.paymentRef, payouts: r._count._all })),
    });
  }

  // ── C18: platform fee revenue completeness on paid contributions ──
  const feeCfg = await getFeeConfig().catch(() => null);
  if (feeCfg && feeCfg.capitalRaiseFeeBps > 0) {
    const paidIds = await db.investorContribution.findMany({
      where: { paymentStatus: "PAID", deletedAt: null, contributionDate: inRange },
      select: { id: true, contributionAmount: true },
      take: 1000,
    });
    if (paidIds.length > 0) {
      const booked = await db.platformRevenue.findMany({
        where: { sourceType: "InvestorContribution", sourceId: { in: paidIds.map((p) => p.id) } },
        select: { sourceId: true },
      });
      const have = new Set(booked.map((b) => b.sourceId));
      const missing = paidIds.filter((p) => !have.has(p.id));
      if (missing.length > 0) {
        exceptions.push({
          code: "FEE_NOT_BOOKED",
          area: "Revenue completeness",
          severity: "MATERIAL",
          title: "Paid contributions with no capital-raise fee booked",
          count: missing.length,
          amount: round2(missing.reduce((s, p) => s + (p.contributionAmount * feeCfg.capitalRaiseFeeBps) / 10_000, 0)),
          detail: "Fee income may be unrecorded, so platform revenue and the investor's net position cannot be reconciled.",
          regulation: "IFRS 15 / financial controls",
          samples: missing.slice(0, 5).map((p) => ({ contributionId: p.id, amount: round2(p.contributionAmount) })),
        });
      }
    }
  }

  // ── C19: complaint handling SLAs (TCF Outcome 6) ──
  const openComplaints = await db.complianceCase.findMany({
    where: { caseType: "COMPLAINT", status: { in: ["OPEN", "INVESTIGATING", "REPORTED"] } },
    select: { id: true, title: true, raisedAt: true, acknowledgedAt: true, dueDate: true, amountDisputed: true },
  });
  const ackOverdue = openComplaints.filter((c) => !c.acknowledgedAt && c.raisedAt < daysAgo(5));
  const resolveOverdue = openComplaints.filter((c) => c.dueDate && c.dueDate < new Date());
  if (ackOverdue.length + resolveOverdue.length > 0) {
    const flagged = [...new Map([...ackOverdue, ...resolveOverdue].map((c) => [c.id, c])).values()];
    exceptions.push({
      code: "COMPLAINT_SLA",
      area: "Client complaints",
      severity: resolveOverdue.length > 0 ? "BLOCKER" : "MATERIAL",
      title: "Client complaints not acknowledged within 5 days or unresolved after 6 weeks",
      count: flagged.length,
      amount: round2(flagged.reduce((s, c) => s + (c.amountDisputed ?? 0), 0)),
      detail: "Unresolved complaints must be escalated and may be referred by the client to the FAIS Ombud.",
      regulation: "TCF Outcome 6 / FAIS General Code",
      samples: flagged.slice(0, 5).map((c) => ({ caseId: c.id, title: c.title, raisedAt: c.raisedAt, acknowledged: !!c.acknowledgedAt })),
    });
  }

  // ── C20: money events must be reflected in the general ledger ──
  const unposted = await findUnpostedMoney();
  const unpostedAmount = round2(
    unposted.contributions.reduce((s, c) => s + c.contributionAmount, 0) + unposted.distributions.reduce((s, d) => s + d.netAmount, 0),
  );
  if (unposted.contributions.length + unposted.distributions.length > 0) {
    exceptions.push({
      code: "GL_UNPOSTED",
      area: "General ledger",
      severity: "MATERIAL",
      title: "Paid contributions or executed distributions with no general-ledger entry",
      count: unposted.contributions.length + unposted.distributions.length,
      amount: unpostedAmount,
      detail: "The GL is out of step with the investor and payout sub-ledgers. A finance manager can post the missing entries in one step; properties with hand-posted entries are left for the accountant.",
      regulation: "Companies Act s28 / IFRS",
      samples: [
        ...unposted.contributions.slice(0, 3).map((c) => ({ contributionId: c.id, propertyId: c.propertyId, amount: round2(c.contributionAmount) })),
        ...unposted.distributions.slice(0, 2).map((d) => ({ distributionId: d.id, propertyId: d.propertyId, amount: round2(d.netAmount) })),
      ],
    });
  }

  const weight: Record<Severity, number> = { BLOCKER: 15, MATERIAL: 7, RECOMMENDED: 3 };
  const controlScore = Math.max(0, 100 - exceptions.reduce((s, e) => s + weight[e.severity], 0));

  const moneyIn = {
    investorContributions: { amount: round2(contribPaid._sum.contributionAmount), count: contribPaid._count._all },
    walletDeposits: { amount: rands(walletDeposits._sum.amountCents), count: walletDeposits._count._all },
    subscriptions: { amount: round2(subscriptions._sum.amount), count: subscriptions._count._all },
  };
  const moneyOut = {
    distributionPayouts: {
      net: round2(payoutsPaid._sum.netAmount),
      taxWithheld: round2(payoutsPaid._sum.taxWithheld),
      gross: round2(payoutsPaid._sum.grossAmount),
      count: payoutsPaid._count._all,
    },
    withdrawals: {
      net: rands(withdrawalsPaid._sum.netCents),
      fees: rands(withdrawalsPaid._sum.feeCents),
      count: withdrawalsPaid._count._all,
    },
    refunds: { amount: rands(refunds._sum.amountCents), count: refunds._count._all },
  };
  const trustReceived = round2(trustAgg._sum.trustFundsReceived);
  const trustDisbursed = round2(trustAgg._sum.trustFundsDisbursed);
  const inBetween = {
    walletLiability: { amount: rands(walletAgg._sum.balanceCents), wallets: walletAgg._count._all },
    withdrawalsInFlight: { amount: rands(inFlight._sum.amountCents), count: inFlight._count._all },
    settlementsInEscrow: { amount: round2(escrow._sum.totalAmount), count: escrow._count._all },
    contributionsAwaitingPayment: { amount: round2(contribAwaiting._sum.contributionAmount), count: contribAwaiting._count._all },
    payoutsPending: { amount: round2(payoutsPending._sum.netAmount), count: payoutsPending._count._all },
    conveyancerTrustBalance: { received: trustReceived, disbursed: trustDisbursed, balance: round2(trustReceived - trustDisbursed) },
    commissionsReceivable: { amount: round2(commissionsOpen._sum.commissionAmount), count: commissionsOpen._count._all },
  };
  const platformRevenue = {
    total: round2(revenueByType.reduce((s, r) => s + (r._sum.feeAmount ?? 0), 0)),
    byType: revenueByType.map((r) => ({ feeType: r.feeType, amount: round2(r._sum.feeAmount) })),
  };

  const totalIn = moneyIn.investorContributions.amount + moneyIn.walletDeposits.amount + moneyIn.subscriptions.amount;
  const totalOut = moneyOut.distributionPayouts.net + moneyOut.withdrawals.net + moneyOut.refunds.amount;

  return {
    period: { from: start, to: end },
    thresholds: { largeTransaction: LARGE_TXN_ZAR, withdrawalSlaDays: WITHDRAWAL_SLA_DAYS },
    moneyIn,
    moneyOut,
    inBetween,
    platformRevenue,
    totals: { in: round2(totalIn), out: round2(totalOut), net: round2(totalIn - totalOut) },
    exceptions,
    controlScore,
    counts: {
      blockers: exceptions.filter((e) => e.severity === "BLOCKER").length,
      material: exceptions.filter((e) => e.severity === "MATERIAL").length,
      recommended: exceptions.filter((e) => e.severity === "RECOMMENDED").length,
    },
  };
}

// ─── Money in / out / in-between with control exceptions ───────
export const getComplianceFinanceOverview = baseProcedure
  .input(z.object({ authToken: z.string(), from: z.string().optional(), to: z.string().optional() }))
  .query(async ({ input }) => {
    await requireOversight(input.authToken);
    const { start, end } = resolvePeriod(input.from, input.to);
    return computeFinanceControls(start, end);
  });

// ─── Unified, filterable money-movement feed (for sampling / testing) ──
export const getComplianceTransactionFeed = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      kinds: z.array(z.enum(["CONTRIBUTION", "DEPOSIT", "WITHDRAWAL", "PAYOUT", "TRADE", "FEE", "REFUND", "ADJUSTMENT", "SUBSCRIPTION"])).optional(),
      minAmount: z.number().min(0).optional(),
      search: z.string().max(100).optional(),
      investorId: z.number().int().positive().optional(),
      from: z.string().optional(),
      to: z.string().optional(),
      limit: z.number().int().min(1).max(500).default(100),
    }),
  )
  .query(async ({ input }) => {
    await requireOversight(input.authToken);
    const { start, end } = resolvePeriod(input.from, input.to);
    const inRange = { gte: start, lte: end };
    const want = (k: string) => !input.kinds || input.kinds.length === 0 || input.kinds.includes(k as any);
    const q = input.search?.trim();
    const userMatch = q
      ? { OR: [{ name: { contains: q, mode: "insensitive" as const } }, { email: { contains: q, mode: "insensitive" as const } }, { investorCode: { contains: q, mode: "insensitive" as const } }] }
      : undefined;
    const take = input.limit;

    type Row = {
      key: string;
      kind: string;
      direction: "IN" | "OUT" | "INTERNAL";
      amount: number;
      date: Date;
      status: string;
      reference: string | null;
      description: string | null;
      party: { id: number; name: string; investorCode: string | null; ficaVerified: boolean } | null;
    };
    const rows: Row[] = [];
    const party = (u: any) => (u ? { id: u.id, name: u.name, investorCode: u.investorCode ?? null, ficaVerified: !!u.ficaVerified } : null);
    const userSel = { select: { id: true, name: true, investorCode: true, ficaVerified: true } } as const;

    if (want("CONTRIBUTION")) {
      const items = await db.investorContribution.findMany({
        where: {
          paymentStatus: "PAID",
          deletedAt: null,
          contributionDate: inRange,
          ...(input.investorId ? { investorId: input.investorId } : {}),
          ...(userMatch ? { investor: userMatch } : {}),
        },
        orderBy: { contributionDate: "desc" },
        take,
        include: { investor: userSel, property: { select: { title: true } } },
      });
      for (const c of items) {
        rows.push({
          key: `C${c.id}`,
          kind: "CONTRIBUTION",
          direction: "IN",
          amount: round2(c.contributionAmount),
          date: c.contributionDate,
          status: c.status,
          reference: c.paymentReference,
          description: c.property?.title ?? null,
          party: party(c.investor),
        });
      }
    }

    const walletKinds = ["DEPOSIT", "WITHDRAWAL", "TRADE", "FEE", "REFUND", "ADJUSTMENT"].filter(want);
    if (walletKinds.length > 0) {
      const typeMap: Record<string, string[]> = {
        DEPOSIT: ["DEPOSIT"],
        WITHDRAWAL: ["WITHDRAWAL"],
        TRADE: ["TRADE_DEBIT", "TRADE_CREDIT"],
        FEE: ["FEE"],
        REFUND: ["REFUND"],
        ADJUSTMENT: ["ADJUSTMENT"],
      };
      const types = walletKinds.flatMap((k) => typeMap[k]!) as any[];
      const items = await db.walletTransaction.findMany({
        where: {
          type: { in: types },
          createdAt: inRange,
          ...(input.investorId || userMatch
            ? { wallet: { ...(input.investorId ? { userId: input.investorId } : {}), ...(userMatch ? { user: userMatch } : {}) } }
            : {}),
        },
        orderBy: { createdAt: "desc" },
        take,
        include: { wallet: { select: { user: userSel } } },
      });
      for (const t of items) {
        const dir: Row["direction"] = t.type === "DEPOSIT" ? "IN" : t.type === "WITHDRAWAL" ? "OUT" : "INTERNAL";
        const kind = t.type === "TRADE_DEBIT" || t.type === "TRADE_CREDIT" ? "TRADE" : t.type;
        rows.push({
          key: `W${t.id}`,
          kind,
          direction: dir,
          amount: rands(Math.abs(t.amountCents)),
          date: t.createdAt,
          status: t.status,
          reference: t.reference,
          description: t.description ?? (t.amountCents < 0 ? "Debit" : "Credit"),
          party: party(t.wallet.user),
        });
      }
    }

    if (want("PAYOUT")) {
      const items = await db.distributionPayout.findMany({
        where: {
          createdAt: inRange,
          ...(input.investorId ? { investorId: input.investorId } : {}),
          ...(userMatch ? { investor: userMatch } : {}),
        },
        orderBy: { createdAt: "desc" },
        take,
        include: { investor: userSel, distribution: { select: { type: true, property: { select: { title: true } } } } },
      });
      for (const p of items) {
        rows.push({
          key: `P${p.id}`,
          kind: "PAYOUT",
          direction: "OUT",
          amount: round2(p.netAmount),
          date: p.paidAt ?? p.createdAt,
          status: p.status,
          reference: p.paymentRef,
          description: `${p.distribution.type.replace(/_/g, " ").toLowerCase()} - ${p.distribution.property?.title ?? ""}`.trim(),
          party: party(p.investor),
        });
      }
    }

    if (want("SUBSCRIPTION")) {
      const items = await db.subscriptionPayment.findMany({
        where: {
          status: "PAID",
          paidAt: inRange,
          ...(input.investorId ? { userId: input.investorId } : {}),
          ...(userMatch ? { user: userMatch } : {}),
        },
        orderBy: { paidAt: "desc" },
        take,
        include: { user: userSel },
      });
      for (const s of items) {
        rows.push({
          key: `S${s.id}`,
          kind: "SUBSCRIPTION",
          direction: "IN",
          amount: round2(s.amount),
          date: s.paidAt ?? s.createdAt,
          status: s.status,
          reference: s.reference,
          description: `${s.tier} ${s.billingCycle}`,
          party: party(s.user),
        });
      }
    }

    const filtered = rows
      .filter((r) => (input.minAmount ? r.amount >= input.minAmount : true))
      .sort((a, b) => b.date.getTime() - a.date.getTime())
      .slice(0, input.limit);

    return {
      rows: filtered.map((r) => ({
        ...r,
        flagged: r.amount >= LARGE_TXN_ZAR || (r.direction === "IN" && r.party !== null && !r.party.ficaVerified),
      })),
      largeThreshold: LARGE_TXN_ZAR,
      totals: {
        in: round2(filtered.filter((r) => r.direction === "IN").reduce((s, r) => s + r.amount, 0)),
        out: round2(filtered.filter((r) => r.direction === "OUT").reduce((s, r) => s + r.amount, 0)),
      },
    };
  });

// ─── Investor search + full money trail ────────────────────────
export const searchComplianceInvestors = baseProcedure
  .input(z.object({ authToken: z.string(), query: z.string().min(2).max(100) }))
  .query(async ({ input }) => {
    await requireOversight(input.authToken);
    const users = await db.user.findMany({
      where: {
        role: { in: ["INVESTOR", "PROPERTY_OWNER"] },
        OR: [
          { name: { contains: input.query, mode: "insensitive" } },
          { email: { contains: input.query, mode: "insensitive" } },
          { investorCode: { contains: input.query, mode: "insensitive" } },
        ],
      },
      select: { id: true, name: true, email: true, investorCode: true, ficaVerified: true },
      take: 20,
    });
    return { users };
  });

export const getComplianceInvestorTrail = baseProcedure
  .input(z.object({ authToken: z.string(), investorId: z.number().int().positive() }))
  .query(async ({ input }) => {
    const viewer = await requireOversight(input.authToken);
    const investor = await db.user.findUnique({
      where: { id: input.investorId },
      select: {
        id: true, name: true, email: true, phoneNumber: true, investorCode: true, role: true,
        ficaVerified: true, ficaVerifiedAt: true, ficaExempt: true, createdAt: true,
      },
    });
    if (!investor) throw new TRPCError({ code: "NOT_FOUND", message: "Investor not found" });

    const [wallet, contributions, withdrawals, payouts] = await Promise.all([
      db.wallet.findUnique({
        where: { userId: investor.id },
        include: { transactions: { orderBy: { createdAt: "desc" }, take: 200 } },
      }),
      db.investorContribution.findMany({
        where: { investorId: investor.id, deletedAt: null },
        orderBy: { contributionDate: "desc" },
        take: 100,
        include: { property: { select: { title: true } } },
      }),
      db.walletWithdrawal.findMany({ where: { userId: investor.id }, orderBy: { createdAt: "desc" }, take: 100 }),
      db.distributionPayout.findMany({
        where: { investorId: investor.id },
        orderBy: { createdAt: "desc" },
        take: 100,
        include: { distribution: { select: { type: true, property: { select: { title: true } } } } },
      }),
    ]);

    const paidContribs = contributions.filter((c) => c.paymentStatus === "PAID");
    const deposits = (wallet?.transactions ?? []).filter((t) => t.type === "DEPOSIT" && t.status === "COMPLETED");
    const ledgerSum = (wallet?.transactions ?? []).reduce((s, t) => s + (t.status === "COMPLETED" ? t.amountCents : 0), 0);
    const totals = {
      contributed: round2(paidContribs.reduce((s, c) => s + c.contributionAmount, 0)),
      deposited: rands(deposits.reduce((s, t) => s + t.amountCents, 0)),
      withdrawn: rands(withdrawals.filter((w) => w.status === "PAID").reduce((s, w) => s + w.netCents, 0)),
      distributionsPaid: round2(payouts.filter((p) => p.status === "PAID").reduce((s, p) => s + p.netAmount, 0)),
      taxWithheld: round2(payouts.filter((p) => p.status === "PAID").reduce((s, p) => s + p.taxWithheld, 0)),
      walletBalance: rands(wallet?.balanceCents ?? 0),
      // Only meaningful for wallets with >100 lines (list is capped), so shown as an indicator.
      walletLedgerDifference: wallet && (wallet.transactions.length < 200) ? rands(wallet.balanceCents - ledgerSum) : null,
    };

    await createAuditLog(viewer.id, "COMPLIANCE_VIEW_INVESTOR_TRAIL", "User", investor.id, {});

    return {
      investor,
      totals,
      contributions: contributions.map((c) => ({
        id: c.id,
        property: c.property?.title ?? null,
        amount: round2(c.contributionAmount),
        status: c.status,
        paymentStatus: c.paymentStatus,
        date: c.contributionDate,
        reference: c.paymentReference,
      })),
      walletTransactions: (wallet?.transactions ?? []).map((t) => ({
        id: t.id,
        type: t.type,
        amount: rands(t.amountCents),
        balanceAfter: rands(t.balanceAfter),
        status: t.status,
        reference: t.reference,
        description: t.description,
        date: t.createdAt,
      })),
      withdrawals: withdrawals.map((w) => ({
        id: w.id,
        amount: rands(w.amountCents),
        fee: rands(w.feeCents),
        net: rands(w.netCents),
        status: w.status,
        reviewedById: w.reviewedById,
        date: w.createdAt,
      })),
      payouts: payouts.map((p) => ({
        id: p.id,
        gross: round2(p.grossAmount),
        tax: round2(p.taxWithheld),
        net: round2(p.netAmount),
        status: p.status,
        reference: p.paymentRef,
        reconciled: !!p.reconciledAt,
        description: `${p.distribution.type.replace(/_/g, " ").toLowerCase()} - ${p.distribution.property?.title ?? ""}`.trim(),
        date: p.paidAt ?? p.createdAt,
      })),
    };
  });

// ─── Issue a signed financial-period opinion ───────────────────
export const signOffFinancialPeriod = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      from: z.string(),
      to: z.string(),
      opinion: z.enum(["UNQUALIFIED", "QUALIFIED", "ADVERSE", "DISCLAIMER"]),
      notes: z.string().min(10).max(4000),
    }),
  )
  .mutation(async ({ input }) => {
    const user = await requireOversight(input.authToken);
    const { start, end } = resolvePeriod(input.from, input.to);
    const controls = await computeFinanceControls(start, end);

    if (input.opinion === "UNQUALIFIED" && controls.counts.blockers > 0) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `An unqualified opinion cannot be issued while ${controls.counts.blockers} blocker exception(s) are open. Qualify the opinion or clear them first.`,
      });
    }

    const findings = controls.exceptions.map((e, i) => ({
      ref: `FIN${i + 1}`,
      area: e.area,
      requirement: e.title,
      severity: e.severity,
      status: "FAIL",
      note: `${e.count} item(s), R${Math.round(e.amount).toLocaleString("en-ZA")}. ${e.detail}`,
      regulation: e.regulation,
    }));

    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    const summary =
      `[${input.opinion} OPINION] Financial controls review ${fmt(start)} to ${fmt(end)}. ` +
      `Money in R${Math.round(controls.totals.in).toLocaleString("en-ZA")}, out R${Math.round(controls.totals.out).toLocaleString("en-ZA")}, ` +
      `client wallets held R${Math.round(controls.inBetween.walletLiability.amount).toLocaleString("en-ZA")}. ` +
      `${controls.counts.blockers} blocker, ${controls.counts.material} material, ${controls.counts.recommended} recommended exception(s). ` +
      input.notes.trim();

    const report = await db.complianceReport.create({
      data: {
        authorId: user.id,
        title: `Financial controls opinion ${fmt(start)} - ${fmt(end)}`,
        reportType: "FINANCIAL_REVIEW",
        periodStart: start,
        periodEnd: end,
        summary,
        findings: findings as any,
        metrics: {
          opinion: input.opinion,
          totals: controls.totals,
          moneyIn: controls.moneyIn,
          moneyOut: controls.moneyOut,
          inBetween: controls.inBetween,
          counts: controls.counts,
        } as any,
        overallScore: controls.controlScore,
        status: "SUBMITTED",
      },
    });

    await createAuditLog(user.id, "SIGN_OFF_FINANCIAL_PERIOD", "ComplianceReport", report.id, {
      opinion: input.opinion,
      blockers: controls.counts.blockers,
      period: [fmt(start), fmt(end)],
    });

    const admins = await db.user.findMany({
      where: { role: { in: ["ADMIN", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER"] }, status: "ACTIVE" },
      select: { id: true },
    });
    await Promise.all(
      admins.map((a) =>
        createNotification(
          a.id,
          `Financial opinion issued: ${input.opinion.toLowerCase()}`,
          `${user.name} signed off ${fmt(start)} to ${fmt(end)} with ${controls.counts.blockers} blocker exception(s).`,
          input.opinion === "UNQUALIFIED" ? "SUCCESS" : "WARNING",
          "SYSTEM",
          null,
        ).catch(() => undefined),
      ),
    );

    return { id: report.id, opinion: input.opinion, controlScore: controls.controlScore };
  });
