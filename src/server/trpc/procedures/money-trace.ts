import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { db } from "~/server/db";
import { baseProcedure } from "~/server/trpc/main";
import { getAuthenticatedUser, requireRole } from "~/server/trpc/auth-helpers";
import { createAuditLog } from "~/server/trpc/procedures/audit-log";
import { createNotification } from "~/server/trpc/procedures/notifications";
import { getFeeConfig } from "~/server/fees/platform-fees";

// "Follow the money": given any reference or record id, rebuild the full chain
// of what happened to that rand - who paid, who approved, which fees were taken,
// where it went next - plus the audit-log entries, and flag any missing link.
// Also hosts the complaint workflow that is wired to these money records.

const OVERSIGHT_ROLES = ["COMPLIANCE_OFFICER", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER"] as const;
const ACK_SLA_DAYS = 5; // acknowledge a complaint within 5 business-ish days
const RESOLVE_SLA_DAYS = 42; // 6 weeks – TCF Outcome 6 / Ombud escalation window

async function requireOversight(authToken: string) {
  const user = await getAuthenticatedUser(authToken);
  requireRole(user, [...OVERSIGHT_ROLES], "Compliance access required");
  return user;
}

const rands = (cents: number | null | undefined) => Math.round(((cents ?? 0) / 100) * 100) / 100;
const round2 = (n: number | null | undefined) => Math.round((n ?? 0) * 100) / 100;
const dayMs = 86_400_000;

export type TraceNode = {
  stage: string;
  entity: string;
  id: number | string;
  direction: "IN" | "OUT" | "INTERNAL" | null;
  amount: number | null;
  status: string | null;
  reference: string | null;
  date: Date | null;
  actor: string | null;
  note: string | null;
};

export type TraceChain = {
  root: { entity: string; id: number; label: string };
  nodes: TraceNode[];
  audit: { id: number; action: string; entity: string; entityId: number | null; actor: string | null; status: string | null; date: Date }[];
  gaps: string[];
};

const node = (n: Partial<TraceNode> & Pick<TraceNode, "stage" | "entity" | "id">): TraceNode => ({
  direction: null,
  amount: null,
  status: null,
  reference: null,
  date: null,
  actor: null,
  note: null,
  ...n,
});

const who = (u: { name: string; investorCode?: string | null } | null | undefined) =>
  u ? (u.investorCode ? `${u.name} (${u.investorCode})` : u.name) : null;

async function userName(id: number | null | undefined) {
  if (!id) return null;
  const u = await db.user.findUnique({ where: { id }, select: { name: true, role: true } });
  return u ? `${u.name} (${u.role})` : `User #${id}`;
}

async function loadAudit(targets: { entity: string; id: number }[]) {
  if (targets.length === 0) return [];
  const rows = await db.auditLog.findMany({
    where: { OR: targets.map((t) => ({ entity: t.entity, entityId: t.id })) },
    orderBy: { createdAt: "asc" },
    take: 60,
    include: { user: { select: { name: true, role: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    action: r.action,
    entity: r.entity,
    entityId: r.entityId,
    actor: r.user ? `${r.user.name} (${r.user.role})` : r.userId === 0 ? "System" : null,
    status: r.status ?? null,
    date: r.createdAt,
  }));
}

const userSel = { select: { id: true, name: true, investorCode: true, ficaVerified: true } } as const;

// ─── Chain builders ────────────────────────────────────────────
async function traceContribution(id: number): Promise<TraceChain | null> {
  const c = await db.investorContribution.findUnique({
    where: { id },
    include: { investor: userSel, property: { select: { id: true, title: true } }, certificate: true },
  });
  if (!c) return null;
  const gaps: string[] = [];
  const nodes: TraceNode[] = [];
  nodes.push(
    node({
      stage: "Investor commitment",
      entity: "InvestorContribution",
      id: c.id,
      direction: c.paymentStatus === "PAID" ? "IN" : null,
      amount: round2(c.contributionAmount),
      status: `${c.status} / ${c.paymentStatus}`,
      reference: c.paymentReference,
      date: c.contributionDate,
      actor: who(c.investor),
      note: `${c.property?.title ?? "Property"} via ${c.paymentMethod ?? "unspecified method"}`,
    }),
  );
  if (c.paymentReviewedBy) {
    nodes.push(
      node({
        stage: "Payment verified by",
        entity: "InvestorContribution",
        id: c.id,
        status: "REVIEWED",
        date: c.paymentReviewedAt,
        actor: await userName(c.paymentReviewedBy),
        note: c.paymentReviewNotes,
      }),
    );
    if (c.paymentReviewedBy === c.investorId) gaps.push("Payment was verified by the investor themselves (segregation of duties).");
  } else if (c.paymentStatus === "PAID" && c.paymentMethod !== "PAYSTACK") {
    gaps.push("Marked PAID with no recorded reviewer for the manual payment.");
  }
  if (c.paymentStatus === "PAID") {
    if (!c.paymentReference) gaps.push("No payment reference recorded - cannot be matched to a bank movement.");
    if (!c.investor.ficaVerified) gaps.push("Investor is not FICA-verified.");
    const fee = await db.platformRevenue.findFirst({ where: { sourceType: "InvestorContribution", sourceId: c.id } });
    if (fee) {
      nodes.push(
        node({
          stage: "Platform fee retained",
          entity: "PlatformRevenue",
          id: fee.id,
          direction: "INTERNAL",
          amount: round2(fee.feeAmount),
          status: fee.feeType,
          date: fee.createdAt,
          note: fee.description,
        }),
      );
    } else {
      const cfg = await getFeeConfig().catch(() => null);
      if (cfg && cfg.capitalRaiseFeeBps > 0) gaps.push("No capital-raise platform fee booked for this contribution.");
    }
    const je = await db.journalEntry.findFirst({ where: { reference: `AUTO-CONTRIB-${c.id}` }, select: { id: true, status: true, entryDate: true } });
    if (je) {
      nodes.push(
        node({
          stage: "General ledger posting",
          entity: "JournalEntry",
          id: je.id,
          direction: "INTERNAL",
          amount: round2(c.contributionAmount),
          status: je.status,
          reference: `AUTO-CONTRIB-${c.id}`,
          date: je.entryDate,
          note: "Dr Bank / Cr Investor Capital",
        }),
      );
    } else {
      gaps.push("No general-ledger posting for this contribution.");
    }
    if (c.certificate) {
      nodes.push(
        node({
          stage: "Share certificate issued",
          entity: "ShareCertificate",
          id: c.certificate.id,
          reference: c.certificate.certificateNumber,
          amount: round2(c.certificate.totalValue),
          date: c.certificate.issueDate,
          note: `${c.certificate.numberOfShares} shares (${round2(c.certificate.ownershipPercentage)}%)`,
        }),
      );
    } else {
      gaps.push("Paid but no share certificate issued.");
    }
  }
  if (c.cancelledAt) {
    nodes.push(
      node({ stage: "Cancelled / refunded", entity: "InvestorContribution", id: c.id, direction: "OUT", status: "CANCELLED", date: c.cancelledAt, note: c.cancelledReason }),
    );
  }
  // Where the money went next: distributions received on this property.
  const payouts = await db.distributionPayout.findMany({
    where: { investorId: c.investorId, distribution: { propertyId: c.propertyId } },
    orderBy: { createdAt: "desc" },
    take: 10,
    include: { distribution: { select: { type: true, period: true } } },
  });
  for (const p of payouts) {
    nodes.push(
      node({
        stage: "Return paid to investor",
        entity: "DistributionPayout",
        id: p.id,
        direction: "OUT",
        amount: round2(p.netAmount),
        status: p.status,
        reference: p.paymentRef,
        date: p.paidAt ?? p.createdAt,
        note: `${p.distribution.type.replace(/_/g, " ").toLowerCase()}${p.distribution.period ? ` ${p.distribution.period}` : ""}; tax withheld R${round2(p.taxWithheld)}`,
      }),
    );
  }
  return {
    root: { entity: "InvestorContribution", id: c.id, label: `Contribution C${c.id} - ${who(c.investor)}` },
    nodes,
    audit: await loadAudit([{ entity: "InvestorContribution", id: c.id }]),
    gaps,
  };
}

async function traceWalletTxn(id: number): Promise<TraceChain | null> {
  const t = await db.walletTransaction.findUnique({ where: { id }, include: { wallet: { select: { id: true, user: userSel } } } });
  if (!t) return null;
  const gaps: string[] = [];
  const nodes: TraceNode[] = [];
  const mk = (x: typeof t, stage: string) =>
    node({
      stage,
      entity: "WalletTransaction",
      id: x.id,
      direction: x.type === "DEPOSIT" ? "IN" : x.type === "WITHDRAWAL" ? "OUT" : "INTERNAL",
      amount: rands(x.amountCents),
      status: x.status,
      reference: x.reference,
      date: x.createdAt,
      actor: who(t.wallet.user),
      note: `${x.type}${x.description ? ` - ${x.description}` : ""}; balance after R${rands(x.balanceAfter)}`,
    });
  nodes.push(mk(t, "Wallet movement"));
  if (t.type === "DEPOSIT" && !t.reference) gaps.push("Deposit has no gateway reference.");
  const audit: { entity: string; id: number }[] = [{ entity: "Wallet", id: t.walletId }];

  if (t.settlementId) {
    const sub = await traceSettlement(t.settlementId);
    if (sub) {
      nodes.push(...sub.nodes.filter((n) => !(n.entity === "WalletTransaction" && n.id === t.id)));
      gaps.push(...sub.gaps);
      audit.push({ entity: "ShareTradeSettlement", id: t.settlementId });
    }
  } else if (t.withdrawalId) {
    const sub = await traceWithdrawal(t.withdrawalId);
    if (sub) {
      nodes.push(...sub.nodes.filter((n) => !(n.entity === "WalletTransaction" && n.id === t.id)));
      gaps.push(...sub.gaps);
      audit.push({ entity: "WalletWithdrawal", id: t.withdrawalId });
    }
  }
  return {
    root: { entity: "WalletTransaction", id: t.id, label: `Wallet txn W${t.id} - ${who(t.wallet.user)}` },
    nodes,
    audit: await loadAudit(audit),
    gaps,
  };
}

async function traceWithdrawal(id: number): Promise<TraceChain | null> {
  const w = await db.walletWithdrawal.findUnique({ where: { id }, include: { user: userSel } });
  if (!w) return null;
  const gaps: string[] = [];
  const nodes: TraceNode[] = [];
  nodes.push(
    node({
      stage: "Withdrawal requested",
      entity: "WalletWithdrawal",
      id: w.id,
      direction: "OUT",
      amount: rands(w.amountCents),
      status: w.status,
      reference: w.reference,
      date: w.createdAt,
      actor: who(w.user),
      note: `Bank: ${w.bankName ?? "-"} acc ending ${w.accountNumber ? w.accountNumber.slice(-4) : "-"}`,
    }),
  );
  if (w.feeCents > 0) {
    nodes.push(node({ stage: "Withdrawal fee retained", entity: "WalletWithdrawal", id: w.id, direction: "INTERNAL", amount: rands(w.feeCents) }));
  }
  if (w.reviewedById) {
    nodes.push(
      node({ stage: "Reviewed by", entity: "WalletWithdrawal", id: w.id, status: w.status, date: w.reviewedAt, actor: await userName(w.reviewedById), note: w.reviewNotes }),
    );
    if (w.reviewedById === w.userId) gaps.push("Approved by the account holder (segregation of duties).");
  }
  if (w.status === "PAID") {
    nodes.push(
      node({ stage: "Paid to bank", entity: "WalletWithdrawal", id: w.id, direction: "OUT", amount: rands(w.netCents), status: "PAID", reference: w.paystackTransferCode ?? w.reference, date: w.processedAt }),
    );
    if (!w.reviewedById) gaps.push("Paid with no recorded approver.");
    if (!w.paystackTransferCode && !w.reference) gaps.push("Paid with no transfer/bank reference.");
  }
  const txns = await db.walletTransaction.findMany({ where: { withdrawalId: w.id }, orderBy: { createdAt: "asc" } });
  for (const x of txns) {
    nodes.push(
      node({
        stage: "Wallet movement",
        entity: "WalletTransaction",
        id: x.id,
        direction: "INTERNAL",
        amount: rands(x.amountCents),
        status: x.status,
        reference: x.reference,
        date: x.createdAt,
        note: x.type + (x.description ? ` - ${x.description}` : ""),
      }),
    );
  }
  if (txns.length === 0 && w.status !== "REJECTED") gaps.push("No wallet debit is linked to this withdrawal.");
  return {
    root: { entity: "WalletWithdrawal", id: w.id, label: `Withdrawal WD${w.id} - ${who(w.user)}` },
    nodes,
    audit: await loadAudit([{ entity: "WalletWithdrawal", id: w.id }]),
    gaps,
  };
}

async function traceSettlement(id: number): Promise<TraceChain | null> {
  const s = await db.shareTradeSettlement.findUnique({
    where: { id },
    include: { buyer: userSel, seller: userSel, shareClass: { select: { name: true, property: { select: { title: true } } } } },
  });
  if (!s) return null;
  const gaps: string[] = [];
  const nodes: TraceNode[] = [];
  nodes.push(
    node({
      stage: "Secondary trade (escrow)",
      entity: "ShareTradeSettlement",
      id: s.id,
      direction: "INTERNAL",
      amount: round2(s.totalAmount),
      status: s.status,
      reference: s.paymentReference,
      date: s.createdAt,
      actor: `${who(s.buyer)} buys from ${who(s.seller)}`,
      note: `${s.quantity} x R${round2(s.pricePerShare)} in ${s.shareClass.property?.title ?? s.shareClass.name}; fees: seller R${round2(s.platformFee)}, buyer R${round2(s.buyerFee)}, STT R${round2(s.securitiesTransferTax)}`,
    }),
  );
  if (s.reviewedById) {
    nodes.push(node({ stage: "Reviewed by", entity: "ShareTradeSettlement", id: s.id, date: s.reviewedAt, actor: await userName(s.reviewedById), note: s.reviewNotes }));
    if (s.reviewedById === s.buyerId || s.reviewedById === s.sellerId) gaps.push("Settlement reviewed by a party to the trade.");
  }
  if (s.reversedAt) {
    nodes.push(node({ stage: "Trade reversed", entity: "ShareTradeSettlement", id: s.id, date: s.reversedAt, actor: await userName(s.reversedById), note: s.reversedReason }));
  }
  const txns = await db.walletTransaction.findMany({ where: { settlementId: s.id }, orderBy: { createdAt: "asc" }, include: { wallet: { select: { user: userSel } } } });
  for (const x of txns) {
    nodes.push(
      node({
        stage: "Wallet movement",
        entity: "WalletTransaction",
        id: x.id,
        direction: "INTERNAL",
        amount: rands(x.amountCents),
        status: x.status,
        reference: x.reference,
        date: x.createdAt,
        actor: who(x.wallet.user),
        note: x.type + (x.description ? ` - ${x.description}` : ""),
      }),
    );
  }
  const fee = await db.platformRevenue.findMany({
    where: { OR: [{ sourceType: "ShareTradeSettlement", sourceId: s.id }, ...(s.settledTradeId ? [{ sourceType: "ShareTrade", sourceId: s.settledTradeId }] : [])] },
  });
  for (const f of fee) {
    nodes.push(node({ stage: "Platform fee retained", entity: "PlatformRevenue", id: f.id, direction: "INTERNAL", amount: round2(f.feeAmount), status: f.feeType, date: f.createdAt, note: f.description }));
  }
  if (s.status === "SETTLED") {
    if (txns.length === 0 && !s.paymentReference) gaps.push("Settled with neither a wallet movement nor a payment reference.");
    if (s.platformFee + s.buyerFee > 0 && fee.length === 0) gaps.push("Trade fees were charged but no platform revenue entry exists.");
  }
  return {
    root: { entity: "ShareTradeSettlement", id: s.id, label: `Trade settlement T${s.id}` },
    nodes,
    audit: await loadAudit([{ entity: "ShareTradeSettlement", id: s.id }]),
    gaps,
  };
}

async function tracePayout(id: number): Promise<TraceChain | null> {
  const p = await db.distributionPayout.findUnique({
    where: { id },
    include: { investor: userSel, distribution: { include: { property: { select: { title: true } } } } },
  });
  if (!p) return null;
  const d = p.distribution;
  const gaps: string[] = [];
  const nodes: TraceNode[] = [];
  nodes.push(
    node({
      stage: "Distribution declared",
      entity: "Distribution",
      id: d.id,
      direction: "INTERNAL",
      amount: round2(d.grossAmount),
      status: d.status,
      date: d.createdAt,
      note: `${d.type.replace(/_/g, " ").toLowerCase()} for ${d.property?.title ?? ""}; management fee R${round2(d.managementFee)}; net R${round2(d.netAmount)}`,
    }),
  );
  const rev = await db.platformRevenue.findMany({ where: { sourceType: "Distribution", sourceId: d.id } });
  for (const f of rev) {
    nodes.push(node({ stage: "Platform fee / carry retained", entity: "PlatformRevenue", id: f.id, direction: "INTERNAL", amount: round2(f.feeAmount), status: f.feeType, date: f.createdAt, note: f.description }));
  }
  nodes.push(
    node({
      stage: "Investor allocation",
      entity: "DistributionPayout",
      id: p.id,
      direction: "OUT",
      amount: round2(p.netAmount),
      status: p.status,
      reference: p.paymentRef,
      date: p.paidAt ?? p.createdAt,
      actor: who(p.investor),
      note: `${p.sharesAtTime} shares (${round2(p.percentageShare)}%); gross R${round2(p.grossAmount)}, tax withheld R${round2(p.taxWithheld)}`,
    }),
  );
  if (p.taxWithheld > 0) {
    nodes.push(node({ stage: "Tax withheld (owed to SARS)", entity: "DistributionPayout", id: p.id, direction: "INTERNAL", amount: round2(p.taxWithheld), note: d.taxClassification }));
  }
  if (p.reconciledAt) {
    nodes.push(node({ stage: "Reconciled to bank", entity: "DistributionPayout", id: p.id, status: "RECONCILED", date: p.reconciledAt, note: p.reconciliationNotes }));
  }
  if (p.status === "PAID") {
    const je = await db.journalEntry.findFirst({ where: { reference: `AUTO-DIST-${d.id}` }, select: { id: true, status: true, entryDate: true } });
    if (je) {
      nodes.push(node({ stage: "General ledger posting", entity: "JournalEntry", id: je.id, direction: "INTERNAL", status: je.status, reference: `AUTO-DIST-${d.id}`, date: je.entryDate, note: "Dr equity / Cr Bank and Withholding Tax Payable" }));
    } else {
      gaps.push("No general-ledger posting for this distribution.");
    }
    if (!p.paymentRef) gaps.push("Paid with no bank/payment reference.");
    if (!p.reconciledAt && p.paidAt && Date.now() - p.paidAt.getTime() > 7 * dayMs) gaps.push("Not reconciled to the bank statement after 7 days.");
    if (p.paymentRef) {
      const shared = await db.distributionPayout.count({ where: { distributionId: d.id, paymentRef: p.paymentRef } });
      if (shared > 1) gaps.push(`Payment reference is shared by ${shared} payouts - cannot be matched to a single bank line.`);
    }
  }
  return {
    root: { entity: "DistributionPayout", id: p.id, label: `Payout P${p.id} - ${who(p.investor)}` },
    nodes,
    audit: await loadAudit([
      { entity: "DistributionPayout", id: p.id },
      { entity: "Distribution", id: d.id },
    ]),
    gaps,
  };
}

async function traceSubscription(id: number): Promise<TraceChain | null> {
  const s = await db.subscriptionPayment.findUnique({ where: { id }, include: { user: userSel } });
  if (!s) return null;
  const gaps: string[] = [];
  const rev = await db.platformRevenue.findMany({ where: { sourceType: "SubscriptionPayment", sourceId: s.id } });
  const nodes: TraceNode[] = [
    node({
      stage: "Subscription payment",
      entity: "SubscriptionPayment",
      id: s.id,
      direction: "IN",
      amount: round2(s.amount),
      status: s.status,
      reference: s.reference,
      date: s.paidAt ?? s.createdAt,
      actor: who(s.user),
      note: `${s.tier} ${s.billingCycle}`,
    }),
    ...rev.map((f) => node({ stage: "Platform revenue", entity: "PlatformRevenue", id: f.id, direction: "INTERNAL", amount: round2(f.feeAmount), status: f.feeType, date: f.createdAt })),
  ];
  if (s.status === "PAID" && rev.length === 0) gaps.push("Paid subscription has no platform revenue entry.");
  return {
    root: { entity: "SubscriptionPayment", id: s.id, label: `Subscription S${s.id} - ${who(s.user)}` },
    nodes,
    audit: await loadAudit([{ entity: "Subscription", id: s.userId }]),
    gaps,
  };
}

const BUILDERS: Record<string, (id: number) => Promise<TraceChain | null>> = {
  CONTRIBUTION: traceContribution,
  WALLET_TXN: traceWalletTxn,
  WITHDRAWAL: traceWithdrawal,
  PAYOUT: tracePayout,
  TRADE: traceSettlement,
  SUBSCRIPTION: traceSubscription,
};

export type MoneyRef = { type: string; id?: number | null; reference?: string | null };

/** Trace a list of stored references (used for complaint-linked records). */
export async function traceRefs(refs: MoneyRef[]): Promise<TraceChain[]> {
  const out: TraceChain[] = [];
  for (const r of refs.slice(0, 10)) {
    const build = BUILDERS[r.type];
    if (build && r.id) {
      const chain = await build(r.id).catch(() => null);
      if (chain) out.push(chain);
    }
  }
  return out;
}

// ─── Procedure: trace by reference / id ────────────────────────
export const traceMoney = baseProcedure
  .input(z.object({ authToken: z.string(), query: z.string().trim().min(1).max(120) }))
  .query(async ({ input }) => {
    const user = await requireOversight(input.authToken);
    const q = input.query;
    const prefixed = /^(WD|C|W|P|S|T)[-# ]?(\d{1,9})$/i.exec(q);
    const numeric = /^\d{1,9}$/.test(q) ? Number(q) : null;
    const prefix = prefixed?.[1]!.toUpperCase();
    const pid = prefixed ? Number(prefixed[2]) : numeric;
    const text = q.length >= 4 ? q : null;

    const want = (p: string) => !prefixed || prefix === p;
    const [contribs, txns, wds, payouts, trades, subs] = await Promise.all([
      want("C")
        ? db.investorContribution.findMany({
            where: { OR: [...(pid ? [{ id: pid }] : []), ...(text ? [{ paymentReference: { contains: text, mode: "insensitive" as const } }] : [])] },
            select: { id: true },
            take: 5,
          })
        : [],
      want("W")
        ? db.walletTransaction.findMany({
            where: { OR: [...(pid ? [{ id: pid }] : []), ...(text ? [{ reference: { contains: text, mode: "insensitive" as const } }] : [])] },
            select: { id: true },
            take: 5,
          })
        : [],
      want("WD")
        ? db.walletWithdrawal.findMany({
            where: {
              OR: [
                ...(pid ? [{ id: pid }] : []),
                ...(text ? [{ reference: { contains: text, mode: "insensitive" as const } }, { paystackTransferCode: { contains: text, mode: "insensitive" as const } }] : []),
              ],
            },
            select: { id: true },
            take: 5,
          })
        : [],
      want("P")
        ? db.distributionPayout.findMany({
            where: { OR: [...(pid ? [{ id: pid }] : []), ...(text ? [{ paymentRef: { contains: text, mode: "insensitive" as const } }] : [])] },
            select: { id: true },
            take: 5,
          })
        : [],
      want("T")
        ? db.shareTradeSettlement.findMany({
            where: { OR: [...(pid ? [{ id: pid }] : []), ...(text ? [{ paymentReference: { contains: text, mode: "insensitive" as const } }] : [])] },
            select: { id: true },
            take: 5,
          })
        : [],
      want("S")
        ? db.subscriptionPayment.findMany({
            where: { OR: [...(pid ? [{ id: pid }] : []), ...(text ? [{ reference: { contains: text, mode: "insensitive" as const } }] : [])] },
            select: { id: true },
            take: 5,
          })
        : [],
    ]);

    const refs: MoneyRef[] = [
      ...contribs.map((x) => ({ type: "CONTRIBUTION", id: x.id })),
      ...txns.map((x) => ({ type: "WALLET_TXN", id: x.id })),
      ...wds.map((x) => ({ type: "WITHDRAWAL", id: x.id })),
      ...payouts.map((x) => ({ type: "PAYOUT", id: x.id })),
      ...trades.map((x) => ({ type: "TRADE", id: x.id })),
      ...subs.map((x) => ({ type: "SUBSCRIPTION", id: x.id })),
    ];
    const chains = await traceRefs(refs.slice(0, 8));
    await createAuditLog(user.id, "COMPLIANCE_TRACE_MONEY", "MoneyTrace", null, { query: q, matches: chains.length });
    return { query: q, chains };
  });

// ═══════════════════════════════════════════════════════════════
//  Complaints wired to money records
// ═══════════════════════════════════════════════════════════════

const refSchema = z.object({
  type: z.enum(["CONTRIBUTION", "WALLET_TXN", "WITHDRAWAL", "PAYOUT", "TRADE", "SUBSCRIPTION", "OTHER"]),
  id: z.number().int().positive().optional(),
  reference: z.string().max(120).optional(),
});

async function ownsRef(userId: number, r: z.infer<typeof refSchema>): Promise<boolean> {
  if (!r.id) return true;
  switch (r.type) {
    case "CONTRIBUTION":
      return !!(await db.investorContribution.findFirst({ where: { id: r.id, investorId: userId }, select: { id: true } }));
    case "WALLET_TXN":
      return !!(await db.walletTransaction.findFirst({ where: { id: r.id, wallet: { userId } }, select: { id: true } }));
    case "WITHDRAWAL":
      return !!(await db.walletWithdrawal.findFirst({ where: { id: r.id, userId }, select: { id: true } }));
    case "PAYOUT":
      return !!(await db.distributionPayout.findFirst({ where: { id: r.id, investorId: userId }, select: { id: true } }));
    case "TRADE":
      return !!(await db.shareTradeSettlement.findFirst({ where: { id: r.id, OR: [{ buyerId: userId }, { sellerId: userId }] }, select: { id: true } }));
    case "SUBSCRIPTION":
      return !!(await db.subscriptionPayment.findFirst({ where: { id: r.id, userId }, select: { id: true } }));
    default:
      return true;
  }
}

/** The caller's own recent money records, so a complaint can point at the exact transaction. */
export const getMyMoneyReferences = baseProcedure
  .input(z.object({ authToken: z.string() }))
  .query(async ({ input }) => {
    const user = await getAuthenticatedUser(input.authToken);
    const [contribs, txns, wds, payouts] = await Promise.all([
      db.investorContribution.findMany({ where: { investorId: user.id, deletedAt: null }, orderBy: { contributionDate: "desc" }, take: 15, include: { property: { select: { title: true } } } }),
      db.walletTransaction.findMany({ where: { wallet: { userId: user.id } }, orderBy: { createdAt: "desc" }, take: 20 }),
      db.walletWithdrawal.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 10 }),
      db.distributionPayout.findMany({ where: { investorId: user.id }, orderBy: { createdAt: "desc" }, take: 15, include: { distribution: { select: { type: true, property: { select: { title: true } } } } } }),
    ]);
    const items = [
      ...contribs.map((c) => ({ type: "CONTRIBUTION", id: c.id, reference: c.paymentReference, label: `Investment - ${c.property?.title ?? ""}`, amount: round2(c.contributionAmount), date: c.contributionDate })),
      ...txns.map((t) => ({ type: "WALLET_TXN", id: t.id, reference: t.reference, label: `Wallet ${t.type.replace(/_/g, " ").toLowerCase()}`, amount: rands(t.amountCents), date: t.createdAt })),
      ...wds.map((w) => ({ type: "WITHDRAWAL", id: w.id, reference: w.reference, label: `Withdrawal (${w.status.toLowerCase()})`, amount: rands(w.amountCents), date: w.createdAt })),
      ...payouts.map((p) => ({ type: "PAYOUT", id: p.id, reference: p.paymentRef, label: `Distribution - ${p.distribution.property?.title ?? ""}`, amount: round2(p.netAmount), date: p.paidAt ?? p.createdAt })),
    ].sort((a, b) => b.date.getTime() - a.date.getTime());
    return { items };
  });

export const submitComplaint = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      title: z.string().trim().min(3).max(200),
      description: z.string().trim().min(10).max(5000),
      category: z.enum(["PAYMENT", "WITHDRAWAL", "DISTRIBUTION", "TRADE", "FEES", "SERVICE", "OTHER"]).default("OTHER"),
      amountDisputed: z.number().min(0).max(1_000_000_000).optional(),
      relatedRefs: z.array(refSchema).max(10).default([]),
      channel: z.enum(["WEB", "APP"]).default("WEB"),
    }),
  )
  .mutation(async ({ input }) => {
    const user = await getAuthenticatedUser(input.authToken);
    const recent = await db.complianceCase.count({
      where: { investorId: user.id, caseType: "COMPLAINT", raisedAt: { gte: new Date(Date.now() - dayMs) } },
    });
    if (recent >= 5) {
      throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "You have lodged several complaints today. Please wait for a response or add detail to an existing complaint." });
    }
    for (const r of input.relatedRefs) {
      if (!(await ownsRef(user.id, r))) {
        throw new TRPCError({ code: "FORBIDDEN", message: "You can only link your own transactions to a complaint." });
      }
    }
    const amount = input.amountDisputed ?? 0;
    const severity = amount >= 50_000 ? "HIGH" : amount >= 10_000 ? "MEDIUM" : "LOW";
    const now = new Date();
    const row = await db.complianceCase.create({
      data: {
        caseType: "COMPLAINT",
        title: input.title,
        description: input.description,
        severity,
        status: "OPEN",
        subjectName: user.name,
        investorId: user.id,
        channel: input.channel,
        category: input.category,
        amountDisputed: input.amountDisputed ?? null,
        relatedRefs: input.relatedRefs as any,
        dueDate: new Date(now.getTime() + RESOLVE_SLA_DAYS * dayMs),
        createdById: user.id,
        events: {
          create: [{ actorId: user.id, kind: "SUBMITTED", message: `Complaint lodged via ${input.channel.toLowerCase()}.`, visibleToInvestor: true }],
        },
      },
    });
    await createAuditLog(user.id, "SUBMIT_COMPLAINT", "ComplianceCase", row.id, { category: input.category, amountDisputed: amount, refs: input.relatedRefs.length });
    const officers = await db.user.findMany({ where: { role: { in: ["COMPLIANCE_OFFICER", "ADMIN"] }, status: "ACTIVE" }, select: { id: true } });
    await Promise.all(
      officers.map((o) => createNotification(o.id, "New client complaint", `${user.name} lodged a complaint: ${input.title}. Acknowledge within ${ACK_SLA_DAYS} days.`, "WARNING", "SYSTEM", row.id)),
    );
    return { id: row.id, dueDate: row.dueDate };
  });

export const getMyComplaints = baseProcedure
  .input(z.object({ authToken: z.string() }))
  .query(async ({ input }) => {
    const user = await getAuthenticatedUser(input.authToken);
    const rows = await db.complianceCase.findMany({
      where: { investorId: user.id, caseType: "COMPLAINT" },
      orderBy: { raisedAt: "desc" },
      take: 50,
      include: { events: { where: { visibleToInvestor: true }, orderBy: { createdAt: "asc" } } },
    });
    return {
      complaints: rows.map((r) => ({
        id: r.id,
        title: r.title,
        description: r.description,
        category: r.category,
        status: r.status,
        amountDisputed: r.amountDisputed,
        raisedAt: r.raisedAt,
        acknowledgedAt: r.acknowledgedAt,
        dueDate: r.dueDate,
        closedAt: r.closedAt,
        resolution: r.resolution,
        relatedRefs: (r.relatedRefs as MoneyRef[] | null) ?? [],
        events: r.events.map((e) => ({ id: e.id, kind: e.kind, message: e.message, date: e.createdAt })),
      })),
    };
  });

export const replyToComplaint = baseProcedure
  .input(z.object({ authToken: z.string(), caseId: z.number().int().positive(), message: z.string().trim().min(2).max(3000) }))
  .mutation(async ({ input }) => {
    const user = await getAuthenticatedUser(input.authToken);
    const c = await db.complianceCase.findFirst({ where: { id: input.caseId, investorId: user.id, caseType: "COMPLAINT" } });
    if (!c) throw new TRPCError({ code: "NOT_FOUND", message: "Complaint not found" });
    const reopen = c.status === "RESOLVED" || c.status === "CLOSED";
    await db.$transaction([
      db.complianceCaseEvent.create({ data: { caseId: c.id, actorId: user.id, kind: "INVESTOR_REPLY", message: input.message, visibleToInvestor: true } }),
      ...(reopen ? [db.complianceCase.update({ where: { id: c.id }, data: { status: "OPEN", closedAt: null } })] : []),
    ]);
    await createAuditLog(user.id, reopen ? "REOPEN_COMPLAINT" : "REPLY_COMPLAINT", "ComplianceCase", c.id, {});
    return { success: true, reopened: reopen };
  });

function slaOf(c: { caseType: string; status: string; raisedAt: Date; acknowledgedAt: Date | null; dueDate: Date | null }) {
  const open = ["OPEN", "INVESTIGATING", "REPORTED"].includes(c.status);
  const ageDays = Math.floor((Date.now() - c.raisedAt.getTime()) / dayMs);
  let state: "OK" | "ACK_OVERDUE" | "OVERDUE" | "CLOSED" = "OK";
  if (!open) state = "CLOSED";
  else if (c.caseType === "COMPLAINT") {
    if (c.dueDate && c.dueDate.getTime() < Date.now()) state = "OVERDUE";
    else if (!c.acknowledgedAt && ageDays > ACK_SLA_DAYS) state = "ACK_OVERDUE";
  } else if (c.dueDate && c.dueDate.getTime() < Date.now()) state = "OVERDUE";
  return { ageDays, state };
}
export { slaOf as complaintSla, ACK_SLA_DAYS, RESOLVE_SLA_DAYS };

export const getComplianceCaseDetail = baseProcedure
  .input(z.object({ authToken: z.string(), caseId: z.number().int().positive() }))
  .query(async ({ input }) => {
    const viewer = await requireOversight(input.authToken);
    const c = await db.complianceCase.findUnique({
      where: { id: input.caseId },
      include: { events: { orderBy: { createdAt: "asc" } } },
    });
    if (!c) throw new TRPCError({ code: "NOT_FOUND", message: "Case not found" });
    const actorIds = [...new Set(c.events.map((e) => e.actorId).filter((x): x is number => !!x))];
    const [actors, investor] = await Promise.all([
      actorIds.length ? db.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, role: true } }) : [],
      c.investorId
        ? db.user.findUnique({ where: { id: c.investorId }, select: { id: true, name: true, email: true, phoneNumber: true, investorCode: true, ficaVerified: true } })
        : null,
    ]);
    const actorMap = new Map(actors.map((a) => [a.id, `${a.name} (${a.role})`]));
    const refs = ((c.relatedRefs as MoneyRef[] | null) ?? []).filter((r) => r && r.type);
    const traces = await traceRefs(refs);
    await createAuditLog(viewer.id, "VIEW_COMPLIANCE_CASE", "ComplianceCase", c.id, {});
    return {
      case: { ...c, events: undefined },
      sla: { ...slaOf(c), ackDays: ACK_SLA_DAYS, resolveDays: RESOLVE_SLA_DAYS },
      investor,
      events: c.events.map((e) => ({ id: e.id, kind: e.kind, message: e.message, visibleToInvestor: e.visibleToInvestor, actor: e.actorId ? (actorMap.get(e.actorId) ?? `User #${e.actorId}`) : "System", date: e.createdAt })),
      relatedRefs: refs,
      traces,
    };
  });

export const addComplianceCaseEvent = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      caseId: z.number().int().positive(),
      kind: z.enum(["NOTE", "ACKNOWLEDGED", "STATUS", "RESOLUTION", "LINK"]),
      message: z.string().trim().max(4000).default(""),
      visibleToInvestor: z.boolean().default(false),
      status: z.enum(["OPEN", "INVESTIGATING", "REPORTED", "RESOLVED", "CLOSED"]).optional(),
      linkRef: refSchema.optional(),
    }),
  )
  .mutation(async ({ input }) => {
    const user = await requireOversight(input.authToken);
    const c = await db.complianceCase.findUnique({ where: { id: input.caseId } });
    if (!c) throw new TRPCError({ code: "NOT_FOUND", message: "Case not found" });

    const data: Record<string, unknown> = {};
    let message = input.message;
    let visible = input.visibleToInvestor;
    const now = new Date();

    if (input.kind === "ACKNOWLEDGED") {
      if (!c.acknowledgedAt) data.acknowledgedAt = now;
      if (c.status === "OPEN") data.status = "INVESTIGATING";
      message = message || "Your complaint has been received and is being investigated.";
      visible = true;
    } else if (input.kind === "STATUS") {
      if (!input.status) throw new TRPCError({ code: "BAD_REQUEST", message: "Choose a status" });
      data.status = input.status;
      data.closedAt = input.status === "RESOLVED" || input.status === "CLOSED" ? now : null;
      if (input.status === "RESOLVED" || input.status === "CLOSED") {
        if (input.message.length < 10) throw new TRPCError({ code: "BAD_REQUEST", message: "Record the outcome (min 10 characters) before closing a case." });
        data.resolution = input.message;
      }
      message = message || `Status changed to ${input.status}.`;
    } else if (input.kind === "RESOLUTION") {
      if (input.message.length < 10) throw new TRPCError({ code: "BAD_REQUEST", message: "Describe the resolution (min 10 characters)." });
      data.status = "RESOLVED";
      data.closedAt = now;
      data.resolution = input.message;
      if (!c.acknowledgedAt) data.acknowledgedAt = now;
      visible = true;
    } else if (input.kind === "LINK") {
      if (!input.linkRef) throw new TRPCError({ code: "BAD_REQUEST", message: "Provide a record to link" });
      const existing = ((c.relatedRefs as MoneyRef[] | null) ?? []).filter((r) => r && r.type);
      const dup = existing.some((r) => r.type === input.linkRef!.type && r.id === input.linkRef!.id && (r.reference ?? "") === (input.linkRef!.reference ?? ""));
      if (!dup) data.relatedRefs = [...existing, input.linkRef] as any;
      message = message || `Linked ${input.linkRef.type} ${input.linkRef.id ?? input.linkRef.reference ?? ""}.`;
    } else if (message.length < 2) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Write a note" });
    }

    await db.$transaction([
      db.complianceCaseEvent.create({ data: { caseId: c.id, actorId: user.id, kind: input.kind, message, visibleToInvestor: visible } }),
      ...(Object.keys(data).length ? [db.complianceCase.update({ where: { id: c.id }, data: data as any })] : []),
    ]);
    await createAuditLog(user.id, `COMPLIANCE_CASE_${input.kind}`, "ComplianceCase", c.id, { status: data.status ?? c.status, visibleToInvestor: visible });

    if (visible && c.investorId) {
      await createNotification(
        c.investorId,
        input.kind === "RESOLUTION" ? "Your complaint has been resolved" : "Update on your complaint",
        message.slice(0, 240),
        input.kind === "RESOLUTION" ? "SUCCESS" : "INFO",
        "SYSTEM",
        c.id,
      );
    }
    return { success: true };
  });
