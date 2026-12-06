import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  ShieldAlert,
  ArrowDownCircle,
  ArrowUpCircle,
  Wallet,
  AlertTriangle,
  CheckCircle2,
  Download,
  Search,
  Loader2,
  FileSignature,
  ArrowLeft,
  Flag,
} from "lucide-react";
import { Navbar } from "~/components/Navbar";
import { useTRPC, useTRPCClient } from "~/trpc/react";
import { useAuthStore } from "~/stores/authStore";
import { TraceChains } from "~/components/compliance/TraceChains";
import toast from "react-hot-toast";

export const Route = createFileRoute("/compliance/finance/")({
  component: ComplianceFinancePage,
});

const ALLOWED = ["COMPLIANCE_OFFICER", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "ADMIN"];
const R = (n: number | null | undefined) => `R${Math.round(n ?? 0).toLocaleString("en-ZA")}`;
const R2 = (n: number | null | undefined) =>
  `R${(n ?? 0).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtDate = (d: any) => (d ? new Date(d).toLocaleDateString("en-ZA") : "-");

const SEV: Record<string, string> = {
  BLOCKER: "bg-rose-100 text-rose-700",
  MATERIAL: "bg-amber-100 text-amber-700",
  RECOMMENDED: "bg-sky-100 text-sky-700",
};

const KIND_OPTIONS = [
  "CONTRIBUTION",
  "DEPOSIT",
  "WITHDRAWAL",
  "PAYOUT",
  "TRADE",
  "FEE",
  "REFUND",
  "ADJUSTMENT",
  "SUBSCRIPTION",
] as const;

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

type Tab = "overview" | "transactions" | "trace" | "trail" | "signoff";

function ComplianceFinancePage() {
  const trpc = useTRPC();
  const trpcClient = useTRPCClient();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const authToken = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const hasHydrated = useAuthStore((s) => s._hasHydrated);

  const [tab, setTab] = useState<Tab>("overview");
  const [from, setFrom] = useState(isoDay(new Date(Date.now() - 90 * 86400000)));
  const [to, setTo] = useState(isoDay(new Date()));

  // Transactions filters
  const [kinds, setKinds] = useState<string[]>([]);
  const [minAmount, setMinAmount] = useState("");
  const [search, setSearch] = useState("");

  // Investor trail
  const [trailQuery, setTrailQuery] = useState("");
  const [trailInvestor, setTrailInvestor] = useState<number | null>(null);

  // Follow the money
  const [traceInput, setTraceInput] = useState("");
  const [traceQuery, setTraceQuery] = useState("");

  // Sign-off
  const [opinion, setOpinion] = useState<"UNQUALIFIED" | "QUALIFIED" | "ADVERSE" | "DISCLAIMER">("QUALIFIED");
  const [notes, setNotes] = useState("");
  const [signing, setSigning] = useState(false);

  useEffect(() => {
    if (!hasHydrated) return;
    if (!user || !authToken) void navigate({ to: "/login" });
  }, [user, authToken, hasHydrated]);

  const isAllowed = ALLOWED.includes(user?.role ?? "");

  const overview = useQuery({
    ...trpc.getComplianceFinanceOverview.queryOptions({ authToken: authToken ?? "", from, to }),
    enabled: !!authToken && isAllowed,
  });
  const feed = useQuery({
    ...trpc.getComplianceTransactionFeed.queryOptions({
      authToken: authToken ?? "",
      from,
      to,
      limit: 200,
      ...(kinds.length ? { kinds: kinds as any } : {}),
      ...(minAmount ? { minAmount: Number(minAmount) } : {}),
      ...(search.trim() ? { search: search.trim() } : {}),
    }),
    enabled: !!authToken && isAllowed && tab === "transactions",
  });
  const investorSearch = useQuery({
    ...trpc.searchComplianceInvestors.queryOptions({ authToken: authToken ?? "", query: trailQuery.trim() }),
    enabled: !!authToken && isAllowed && tab === "trail" && trailQuery.trim().length >= 2,
  });
  const trace = useQuery({
    ...trpc.traceMoney.queryOptions({ authToken: authToken ?? "", query: traceQuery || "0" }),
    enabled: !!authToken && isAllowed && tab === "trace" && traceQuery.length > 0,
  });
  const trail = useQuery({
    ...trpc.getComplianceInvestorTrail.queryOptions({ authToken: authToken ?? "", investorId: trailInvestor ?? 0 }),
    enabled: !!authToken && isAllowed && tab === "trail" && !!trailInvestor,
  });

  const ov = overview.data;

  const csv = useMemo(() => {
    const rows = feed.data?.rows ?? [];
    const head = ["date", "kind", "direction", "amount", "status", "reference", "investor", "investorCode", "ficaVerified", "description"];
    const lines = rows.map((r: any) =>
      [
        new Date(r.date).toISOString(),
        r.kind,
        r.direction,
        r.amount,
        r.status,
        r.reference ?? "",
        r.party?.name ?? "",
        r.party?.investorCode ?? "",
        r.party ? (r.party.ficaVerified ? "yes" : "no") : "",
        (r.description ?? "").replace(/[\r\n,]/g, " "),
      ].join(","),
    );
    return [head.join(","), ...lines].join("\n");
  }, [feed.data]);

  if (!user || !authToken) return null;
  if (!isAllowed) {
    return (
      <div className="min-h-screen bg-gray-50">
        <Navbar />
        <div className="mx-auto max-w-2xl px-4 py-16 text-center">
          <ShieldAlert className="mx-auto mb-4 text-red-600" size={48} />
          <h1 className="text-2xl font-bold text-gray-900">Access restricted</h1>
          <p className="mt-2 text-gray-500">This area is for the compliance officer and admin team.</p>
        </div>
      </div>
    );
  }

  const downloadCsv = () => {
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `money-movements-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const signOff = async () => {
    if (notes.trim().length < 10) {
      toast.error("Add at least a short basis for the opinion.");
      return;
    }
    setSigning(true);
    try {
      const res = await trpcClient.signOffFinancialPeriod.mutate({
        authToken: authToken!,
        from,
        to,
        opinion,
        notes: notes.trim(),
      });
      toast.success(`Opinion issued (control score ${res.controlScore}%). Saved in Reports and sent to the admin team.`);
      setNotes("");
      void queryClient.invalidateQueries({ queryKey: trpc.getComplianceReports.queryKey() });
    } catch (e: any) {
      toast.error(e?.message ?? "Could not issue opinion.");
    } finally {
      setSigning(false);
    }
  };

  const tabBtn = (id: Tab, label: string) => (
    <button
      onClick={() => setTab(id)}
      className={`px-4 py-2 text-sm font-medium ${tab === id ? "border-b-2 border-rose-600 text-rose-700" : "text-gray-500"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <Navbar />
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <Link to="/compliance" className="mb-3 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800">
          <ArrowLeft size={14} /> Compliance portal
        </Link>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Financial oversight</h1>
            <p className="text-sm text-gray-500">
              Every rand in, out and held in between - independently tested, with control exceptions and a signed opinion.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label className="text-gray-500">From</label>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-md border border-gray-300 px-2 py-1" />
            <label className="text-gray-500">To</label>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-md border border-gray-300 px-2 py-1" />
          </div>
        </div>

        <div className="mb-6 flex flex-wrap gap-2 border-b border-gray-200">
          {tabBtn("overview", "Overview & controls")}
          {tabBtn("transactions", "Transactions")}
          {tabBtn("trace", "Follow the money")}
          {tabBtn("trail", "Investor trail")}
          {tabBtn("signoff", "Sign-off")}
        </div>

        {tab === "overview" && (
          <>
            {overview.isLoading || !ov ? (
              <div className="flex justify-center py-20"><div className="h-8 w-8 animate-spin rounded-full border-4 border-rose-500 border-r-transparent" /></div>
            ) : (
              <div className="space-y-6">
                <div className="grid gap-3 sm:grid-cols-4">
                  <Card label="Control score" value={`${ov.controlScore}%`} tone={ov.controlScore >= 80 ? "good" : ov.controlScore >= 50 ? "warn" : "bad"} />
                  <Card label="Money in (period)" value={R(ov.totals.in)} />
                  <Card label="Money out (period)" value={R(ov.totals.out)} />
                  <Card label="Client wallets held" value={R(ov.inBetween.walletLiability.amount)} />
                </div>

                <div className="grid gap-4 lg:grid-cols-3">
                  <Panel title="Money IN" icon={<ArrowDownCircle className="text-emerald-600" size={18} />}>
                    <Line label="Investor contributions (paid)" value={R(ov.moneyIn.investorContributions.amount)} sub={`${ov.moneyIn.investorContributions.count} payments`} />
                    <Line label="Wallet deposits" value={R(ov.moneyIn.walletDeposits.amount)} sub={`${ov.moneyIn.walletDeposits.count} deposits`} />
                    <Line label="Subscriptions" value={R(ov.moneyIn.subscriptions.amount)} sub={`${ov.moneyIn.subscriptions.count} payments`} />
                    <Line label="Platform fees earned" value={R(ov.platformRevenue.total)} sub="income, not client money" />
                  </Panel>
                  <Panel title="Money OUT" icon={<ArrowUpCircle className="text-rose-600" size={18} />}>
                    <Line label="Distributions paid (net)" value={R(ov.moneyOut.distributionPayouts.net)} sub={`${ov.moneyOut.distributionPayouts.count} payouts`} />
                    <Line label="Tax withheld on payouts" value={R(ov.moneyOut.distributionPayouts.taxWithheld)} sub="owed to SARS" />
                    <Line label="Withdrawals paid (net)" value={R(ov.moneyOut.withdrawals.net)} sub={`${ov.moneyOut.withdrawals.count} withdrawals`} />
                    <Line label="Refunds to wallets" value={R(ov.moneyOut.refunds.amount)} sub={`${ov.moneyOut.refunds.count} refunds`} />
                  </Panel>
                  <Panel title="In between (held now)" icon={<Wallet className="text-sky-600" size={18} />}>
                    <Line label="Investor wallets" value={R(ov.inBetween.walletLiability.amount)} sub={`${ov.inBetween.walletLiability.wallets} wallets`} />
                    <Line label="Withdrawals in flight" value={R(ov.inBetween.withdrawalsInFlight.amount)} sub={`${ov.inBetween.withdrawalsInFlight.count} requests`} />
                    <Line label="Trades in escrow" value={R(ov.inBetween.settlementsInEscrow.amount)} sub={`${ov.inBetween.settlementsInEscrow.count} settlements`} />
                    <Line label="Approved, awaiting payment" value={R(ov.inBetween.contributionsAwaitingPayment.amount)} sub={`${ov.inBetween.contributionsAwaitingPayment.count} contributions`} />
                    <Line label="Payouts owed to investors" value={R(ov.inBetween.payoutsPending.amount)} sub={`${ov.inBetween.payoutsPending.count} pending`} />
                    <Line label="Conveyancer trust balance" value={R(ov.inBetween.conveyancerTrustBalance.balance)} sub="attorney trust accounts" />
                    <Line label="Partner commission receivable" value={R(ov.inBetween.commissionsReceivable.amount)} sub={`${ov.inBetween.commissionsReceivable.count} leads`} />
                  </Panel>
                </div>

                <div>
                  <h2 className="mb-2 flex items-center gap-2 text-lg font-semibold">
                    Control exceptions
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700">{ov.counts.blockers} blocker</span>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">{ov.counts.material} material</span>
                    <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-700">{ov.counts.recommended} recommended</span>
                  </h2>
                  {ov.exceptions.length === 0 ? (
                    <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-800">
                      <CheckCircle2 size={22} /> All financial controls passed for the period.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {ov.exceptions.map((e: any) => (
                        <ExceptionCard key={e.code} e={e} authToken={authToken!} trpcClient={trpcClient} />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {tab === "transactions" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-4">
              <div>
                <p className="mb-1 text-xs font-semibold text-gray-500">Type</p>
                <div className="flex flex-wrap gap-1.5">
                  {KIND_OPTIONS.map((k) => (
                    <button
                      key={k}
                      onClick={() => setKinds((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]))}
                      className={`rounded-full border px-2.5 py-1 text-xs ${kinds.includes(k) ? "border-rose-600 bg-rose-50 text-rose-700" : "border-gray-300 text-gray-600"}`}
                    >
                      {k.toLowerCase()}
                    </button>
                  ))}
                </div>
              </div>
              <label className="text-xs font-semibold text-gray-500">
                Min amount (R)
                <input value={minAmount} onChange={(e) => setMinAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="mt-1 block w-28 rounded-md border border-gray-300 px-2 py-1.5 text-sm" />
              </label>
              <label className="text-xs font-semibold text-gray-500">
                Investor
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="name, email or code" className="mt-1 block w-48 rounded-md border border-gray-300 px-2 py-1.5 text-sm" />
              </label>
              <button onClick={() => setMinAmount(String(feed.data?.largeThreshold ?? 50000))} className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50">
                <Flag size={12} /> Large only
              </button>
              <button onClick={downloadCsv} disabled={!feed.data?.rows?.length} className="ml-auto inline-flex items-center gap-1 rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">
                <Download size={12} /> Export CSV
              </button>
            </div>

            {feed.isLoading ? (
              <div className="flex justify-center py-16"><div className="h-8 w-8 animate-spin rounded-full border-4 border-rose-500 border-r-transparent" /></div>
            ) : (
              <>
                <div className="flex gap-6 text-sm text-gray-600">
                  <span>In: <strong className="text-emerald-700">{R2(feed.data?.totals.in)}</strong></span>
                  <span>Out: <strong className="text-rose-700">{R2(feed.data?.totals.out)}</strong></span>
                  <span>{feed.data?.rows.length ?? 0} rows</span>
                </div>
                <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
                  <table className="min-w-full text-sm">
                    <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">Investor</th>
                        <th className="px-3 py-2 text-right">Amount</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">Reference</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(feed.data?.rows ?? []).map((r: any) => (
                        <tr key={r.key} className="border-t border-gray-100">
                          <td className="px-3 py-2 whitespace-nowrap">{fmtDate(r.date)}</td>
                          <td className="px-3 py-2">
                            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.direction === "IN" ? "bg-emerald-100 text-emerald-700" : r.direction === "OUT" ? "bg-rose-100 text-rose-700" : "bg-gray-100 text-gray-600"}`}>
                              {r.kind.toLowerCase()}
                            </span>
                            {r.description && <p className="mt-0.5 max-w-[220px] truncate text-xs text-gray-400">{r.description}</p>}
                          </td>
                          <td className="px-3 py-2">
                            {r.party ? (
                              <button
                                className="text-left hover:underline"
                                onClick={() => {
                                  setTrailInvestor(r.party.id);
                                  setTab("trail");
                                }}
                              >
                                {r.party.name}
                                <span className="block text-xs text-gray-400">{r.party.investorCode ?? ""}{r.party.ficaVerified ? "" : " - not FICA verified"}</span>
                              </button>
                            ) : "-"}
                          </td>
                          <td className="px-3 py-2 text-right font-medium">
                            {r.flagged && <Flag size={12} className="mr-1 inline text-amber-600" />}
                            {r.direction === "OUT" ? "-" : ""}{R2(r.amount)}
                          </td>
                          <td className="px-3 py-2 text-xs text-gray-600">{r.status}</td>
                          <td className="px-3 py-2 text-xs text-gray-500">
                            {r.reference ?? "-"}
                            <button
                              className="ml-2 rounded border border-rose-200 px-1.5 py-0.5 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
                              onClick={() => {
                                setTraceInput(r.key);
                                setTraceQuery(r.key);
                                setTab("trace");
                              }}
                            >
                              Trace
                            </button>
                          </td>
                        </tr>
                      ))}
                      {(feed.data?.rows ?? []).length === 0 && (
                        <tr><td colSpan={6} className="px-3 py-10 text-center text-gray-400">No money movements match the filters.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {tab === "trace" && (
          <div className="space-y-4">
            <form
              className="rounded-xl border border-gray-200 bg-white p-4"
              onSubmit={(e) => {
                e.preventDefault();
                setTraceQuery(traceInput.trim());
              }}
            >
              <div className="flex items-center gap-2">
                <Search size={16} className="text-gray-400" />
                <input
                  value={traceInput}
                  onChange={(e) => setTraceInput(e.target.value)}
                  placeholder="Payment / Paystack / bank reference, or a record id: C12 contribution, W45 wallet, WD3 withdrawal, P8 payout, T5 trade, S2 subscription"
                  className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                />
                <button type="submit" className="rounded-md bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500">Trace</button>
              </div>
              <p className="mt-2 text-xs text-gray-500">
                Rebuilds who paid, who approved, the fees taken, where the money went next and every audit-log entry - and flags missing links.
              </p>
            </form>
            {traceQuery && trace.isLoading && <div className="flex justify-center py-10"><Loader2 className="animate-spin text-rose-600" /></div>}
            {traceQuery && trace.data && <TraceChains chains={trace.data.chains} emptyText="No record matches that reference or id." />}
            {!traceQuery && <p className="py-10 text-center text-sm text-gray-400">Enter a reference or id to follow a rand end-to-end.</p>}
          </div>
        )}

        {tab === "trail" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-gray-200 bg-white p-4">
              <div className="flex items-center gap-2">
                <Search size={16} className="text-gray-400" />
                <input
                  value={trailQuery}
                  onChange={(e) => setTrailQuery(e.target.value)}
                  placeholder="Find an investor by name, email or investor code"
                  className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
              {investorSearch.data?.users?.length ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {investorSearch.data.users.map((u: any) => (
                    <button key={u.id} onClick={() => setTrailInvestor(u.id)} className="rounded-lg border border-gray-200 px-3 py-1.5 text-left text-sm hover:bg-gray-50">
                      {u.name} <span className="text-xs text-gray-400">{u.investorCode ?? u.email}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {trailInvestor && trail.isLoading && <div className="flex justify-center py-10"><Loader2 className="animate-spin text-rose-600" /></div>}
            {trail.data && <InvestorTrail data={trail.data} />}
            {!trailInvestor && <p className="py-10 text-center text-sm text-gray-400">Select an investor to see every rand they put in, took out and still hold.</p>}
          </div>
        )}

        {tab === "signoff" && ov && (
          <div className="max-w-3xl space-y-4">
            <div className="rounded-xl border border-gray-200 bg-white p-5">
              <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold"><FileSignature size={18} className="text-rose-700" /> Issue a financial controls opinion</h2>
              <p className="mb-4 text-sm text-gray-600">
                Records your independent opinion on {fmtDate(from)} - {fmtDate(to)} together with the exceptions found. It is saved as a report and sent to the admin team.
                An unqualified opinion is blocked while any blocker exception is open.
              </p>
              <div className="mb-3 grid gap-2 sm:grid-cols-4">
                {(["UNQUALIFIED", "QUALIFIED", "ADVERSE", "DISCLAIMER"] as const).map((o) => (
                  <button
                    key={o}
                    onClick={() => setOpinion(o)}
                    className={`rounded-lg border px-3 py-2 text-sm font-medium ${opinion === o ? "border-rose-600 bg-rose-50 text-rose-700" : "border-gray-300 text-gray-600"}`}
                  >
                    {o.charAt(0) + o.slice(1).toLowerCase()}
                  </button>
                ))}
              </div>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={5} placeholder="Basis for the opinion: work performed, samples tested, matters to be resolved..." className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm" />
              <div className="mt-3 flex items-center justify-between">
                <p className="text-xs text-gray-500">
                  {ov.counts.blockers} blocker / {ov.counts.material} material / {ov.counts.recommended} recommended exceptions in this period.
                </p>
                <button onClick={signOff} disabled={signing} className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-60">
                  {signing ? <Loader2 size={15} className="animate-spin" /> : <FileSignature size={15} />} Sign off period
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Card({ label, value, tone }: { label: string; value: string; tone?: "good" | "warn" | "bad" }) {
  const color = tone === "good" ? "text-emerald-600" : tone === "warn" ? "text-amber-600" : tone === "bad" ? "text-rose-600" : "text-gray-900";
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-400">{label}</p>
      <p className={`text-2xl font-bold ${color}`}>{value}</p>
    </div>
  );
}

function Panel({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">{icon}{title}</h3>
      <div className="space-y-2.5">{children}</div>
    </div>
  );
}

function Line({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <div>
        <p className="text-sm text-gray-700">{label}</p>
        {sub && <p className="text-xs text-gray-400">{sub}</p>}
      </div>
      <p className="whitespace-nowrap text-sm font-semibold">{value}</p>
    </div>
  );
}

function ExceptionCard({ e, authToken, trpcClient }: { e: any; authToken: string; trpcClient: any }) {
  const [open, setOpen] = useState(false);
  const [raising, setRaising] = useState(false);

  const raise = async () => {
    setRaising(true);
    try {
      await trpcClient.upsertComplianceAction.mutate({
        authToken,
        title: e.title,
        area: e.area,
        severity: e.severity,
        sourceRef: e.code.slice(0, 20),
        status: "OPEN",
        note: `${e.count} item(s), R${Math.round(e.amount).toLocaleString("en-ZA")}. ${e.detail}`,
      });
      toast.success("Corrective action raised. See the Action plan tab on the compliance portal.");
    } catch (err: any) {
      toast.error(err?.message ?? "Could not raise action.");
    } finally {
      setRaising(false);
    }
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <AlertTriangle size={18} className={e.severity === "BLOCKER" ? "text-rose-600" : "text-amber-500"} />
          <div>
            <p className="font-semibold">{e.title}</p>
            <p className="mt-0.5 text-sm text-gray-600">{e.detail}</p>
            <p className="mt-1 text-xs text-gray-400">{e.area} - {e.regulation} - {e.count} item(s) - {R(e.amount)}</p>
          </div>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${SEV[e.severity]}`}>{e.severity.toLowerCase()}</span>
      </div>
      <div className="mt-3 flex items-center justify-between">
        <button onClick={() => setOpen((v) => !v)} className="text-xs font-semibold text-gray-600 hover:text-gray-900">
          {open ? "Hide samples" : `Show samples (${e.samples.length})`}
        </button>
        <button onClick={raise} disabled={raising} className="rounded-lg border border-rose-300 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60">
          Raise corrective action
        </button>
      </div>
      {open && (
        <div className="mt-2 overflow-x-auto rounded-lg bg-gray-50 p-3">
          <table className="min-w-full text-xs">
            <tbody>
              {e.samples.map((s: any, i: number) => (
                <tr key={i} className="border-b border-gray-100 last:border-0">
                  {Object.entries(s).map(([k, v]) => (
                    <td key={k} className="py-1 pr-4"><span className="text-gray-400">{k}: </span>{typeof v === "number" ? v.toLocaleString("en-ZA") : String(v ?? "-")}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function InvestorTrail({ data }: { data: any }) {
  const t = data.totals;
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-lg font-semibold">{data.investor.name}</p>
            <p className="text-sm text-gray-500">{data.investor.investorCode ?? "-"} - {data.investor.email}</p>
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${data.investor.ficaVerified ? "bg-emerald-100 text-emerald-700" : data.investor.ficaExempt ? "bg-sky-100 text-sky-700" : "bg-rose-100 text-rose-700"}`}>
            {data.investor.ficaVerified ? "FICA verified" : data.investor.ficaExempt ? "FICA exempt" : "Not FICA verified"}
          </span>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Card label="Contributed" value={R(t.contributed)} />
        <Card label="Deposited" value={R(t.deposited)} />
        <Card label="Withdrawn" value={R(t.withdrawn)} />
        <Card label="Distributions" value={R(t.distributionsPaid)} />
        <Card label="Tax withheld" value={R(t.taxWithheld)} />
        <Card label="Wallet now" value={R2(t.walletBalance)} tone={t.walletLedgerDifference ? "bad" : undefined} />
      </div>
      {t.walletLedgerDifference ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          Wallet balance differs from its ledger by {R2(t.walletLedgerDifference)}. Escalate immediately.
        </div>
      ) : null}
      <TrailTable title="Wallet ledger" head={["Date", "Type", "Amount", "Balance", "Reference"]} rows={data.walletTransactions.map((x: any) => [fmtDate(x.date), x.type.toLowerCase(), R2(x.amount), R2(x.balanceAfter), x.reference ?? x.description ?? "-"])} />
      <TrailTable title="Contributions" head={["Date", "Property", "Amount", "Status", "Payment"]} rows={data.contributions.map((x: any) => [fmtDate(x.date), x.property ?? "-", R2(x.amount), x.status, x.paymentStatus])} />
      <TrailTable title="Withdrawals" head={["Date", "Gross", "Fee", "Net", "Status"]} rows={data.withdrawals.map((x: any) => [fmtDate(x.date), R2(x.amount), R2(x.fee), R2(x.net), x.status])} />
      <TrailTable title="Distribution payouts" head={["Date", "Description", "Gross", "Tax", "Net", "Status", "Reconciled"]} rows={data.payouts.map((x: any) => [fmtDate(x.date), x.description, R2(x.gross), R2(x.tax), R2(x.net), x.status, x.reconciled ? "yes" : "no"])} />
    </div>
  );
}

function TrailTable({ title, head, rows }: { title: string; head: string[]; rows: string[][] }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white">
      <p className="border-b border-gray-100 px-4 py-2 text-sm font-semibold">{title} <span className="text-xs font-normal text-gray-400">({rows.length})</span></p>
      <div className="max-h-72 overflow-auto">
        <table className="min-w-full text-xs">
          <thead className="sticky top-0 bg-gray-50 text-left text-gray-500">
            <tr>{head.map((h) => <th key={h} className="px-3 py-1.5">{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-gray-100">
                {r.map((c, j) => <td key={j} className="px-3 py-1.5 whitespace-nowrap">{c}</td>)}
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={head.length} className="px-3 py-4 text-center text-gray-400">None</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
