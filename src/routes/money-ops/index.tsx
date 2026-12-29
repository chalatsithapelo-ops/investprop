import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  Building2,
  CheckCircle,
  Download,
  FileSpreadsheet,
  Landmark,
  Loader2,
  Receipt,
  RefreshCw,
  Scale,
  Wrench,
} from "lucide-react";
import toast from "react-hot-toast";
import { Navbar } from "~/components/Navbar";
import { useTRPC, useTRPCClient } from "~/trpc/react";
import { useAuthStore } from "~/stores/authStore";

export const Route = createFileRoute("/money-ops/")({
  component: MoneyOpsPage,
});

type TabKey = "overview" | "payments" | "rent" | "sales" | "fees" | "reconcile";

const fmt = (n: number) =>
  `R${(n ?? 0).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function download(filename: string, text: string) {
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const card = "rounded-xl border border-gray-200 bg-white p-5 shadow-sm";
const input = "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-indigo-500";
const btn = "rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50";
const btnGhost = "rounded-lg border border-gray-300 px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-100";

function MoneyOpsPage() {
  const trpc = useTRPC() as any;
  const authToken = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user) as any;
  const hasHydrated = useAuthStore((s) => s._hasHydrated);
  const navigate = useNavigate();
  const allowed = ["ADMIN", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "COMPLIANCE_OFFICER"].includes(user?.role);
  const isAdmin = user?.role === "ADMIN";
  const [tab, setTab] = useState<TabKey>("overview");

  useEffect(() => {
    if (!hasHydrated) return;
    if (!authToken) navigate({ to: "/login" });
    else if (!allowed) navigate({ to: "/dashboard" });
  }, [hasHydrated, authToken, allowed, navigate]);

  const overview = useQuery({
    ...trpc.getMoneyOverview.queryOptions({ authToken: authToken ?? "" }),
    enabled: !!authToken && allowed,
    refetchInterval: 30000,
  });
  const o = overview.data as any;

  if (!allowed) return null;

  const tabs: { key: TabKey; label: string; icon: any }[] = [
    { key: "overview", label: "Overview", icon: Scale },
    { key: "payments", label: "Payments & bank files", icon: Banknote },
    { key: "rent", label: "Rent roll", icon: Building2 },
    { key: "sales", label: "Unit sales", icon: Receipt },
    { key: "fees", label: "Platform fees", icon: Landmark },
    { key: "reconcile", label: "Bank reconciliation", icon: FileSpreadsheet },
  ];

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <Navbar />
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-6">
          <h1 className="text-3xl font-bold">Money Operations</h1>
          <p className="text-gray-600">
            Every rand in and out, with controls: bank files, rent, agents, sales, fees and statement reconciliation.
          </p>
        </div>

        {o && !o.paystackConfigured && (
          <div className="mb-6 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Paystack is not configured on the server (PAYSTACK_SECRET_KEY is empty). Card deposits and automatic
              transfers are off. Use bank files and manual payments below until it is configured.
            </span>
          </div>
        )}

        <div className="mb-6 flex flex-wrap gap-2 border-b border-gray-200">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium ${
                tab === t.key ? "border-indigo-600 text-indigo-700" : "border-transparent text-gray-500 hover:text-gray-800"
              }`}
            >
              <t.icon className="h-4 w-4" /> {t.label}
            </button>
          ))}
        </div>

        {tab === "overview" && <OverviewTab authToken={authToken ?? ""} o={o} />}
        {tab === "payments" && <PaymentsTab authToken={authToken ?? ""} />}
        {tab === "rent" && <RentTab authToken={authToken ?? ""} />}
        {tab === "sales" && <SalesTab authToken={authToken ?? ""} />}
        {tab === "fees" && <FeesTab authToken={authToken ?? ""} isAdmin={isAdmin} />}
        {tab === "reconcile" && <ReconcileTab authToken={authToken ?? ""} />}
      </div>
    </div>
  );
}

// ─── Overview + solvency ──────────────────────────────────────

function OverviewTab({ authToken, o }: { authToken: string; o: any }) {
  const trpc = useTRPC() as any;
  const [bank, setBank] = useState("");
  const solvency = useQuery({
    ...trpc.getWalletSolvency.queryOptions({ authToken, bankBalanceRands: bank.trim() === "" ? undefined : Number(bank) }),
    enabled: !!authToken,
  });
  const s = solvency.data as any;

  const tiles = [
    { label: "Distributions awaiting release", value: o?.distributionsAwaitingRelease, href: "/distributions" },
    { label: "Withdrawals to process", value: o?.withdrawalsToProcess, href: "/wallet" },
    { label: "Contractor invoices to pay", value: o?.invoicesAwaitingPayment, href: "/contractor-management" },
    { label: "Overdue rent", value: o ? fmt(o.overdueRentAmount) : "-", sub: `${o?.overdueRentCount ?? 0} charges` },
    { label: "Fees accrued, not collected", value: o ? fmt(o.feesAccruedAmount) : "-", sub: `${o?.feesAccruedCount ?? 0} fees` },
    { label: "Paid withdrawals not reconciled", value: o?.withdrawalsUnreconciled },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.label} className={card}>
            <div className="text-sm text-gray-500">{t.label}</div>
            <div className="mt-1 text-2xl font-bold">{t.value ?? "-"}</div>
            {t.sub && <div className="text-xs text-gray-500">{t.sub}</div>}
            {t.href && (
              <a href={t.href} className="mt-2 inline-block text-xs text-indigo-600 hover:underline">
                Open
              </a>
            )}
          </div>
        ))}
      </div>

      <div className={card}>
        <h2 className="mb-1 text-lg font-semibold">Investor funds check (solvency)</h2>
        <p className="mb-4 text-sm text-gray-600">
          Investor wallet balances plus withdrawals not yet paid are money you owe investors. Enter the actual balance of the
          bank account that holds investor funds to confirm it covers them.
        </p>
        <div className="grid gap-4 sm:grid-cols-4">
          <div>
            <div className="text-xs text-gray-500">Wallet balances ({s?.walletsCount ?? 0})</div>
            <div className="font-semibold">{s ? fmt(s.walletBalancesRands) : "-"}</div>
          </div>
          <div>
            <div className="text-xs text-gray-500">Withdrawals in flight</div>
            <div className="font-semibold">{s ? fmt(s.withdrawalsInFlightRands) : "-"}</div>
          </div>
          <div>
            <div className="text-xs text-gray-500">Total owed to investors</div>
            <div className="text-lg font-bold">{s ? fmt(s.totalOwedToInvestorsRands) : "-"}</div>
          </div>
          <div>
            <label className="text-xs text-gray-500">Bank balance today (R)</label>
            <input className={input} inputMode="decimal" value={bank} onChange={(e) => setBank(e.target.value)} placeholder="e.g. 250000" />
          </div>
        </div>
        {s && s.solvent !== null && (
          <div
            className={`mt-4 rounded-lg border p-3 text-sm ${
              s.solvent ? "border-green-300 bg-green-50 text-green-800" : "border-red-300 bg-red-50 text-red-800"
            }`}
          >
            {s.solvent
              ? `Covered. The bank holds ${fmt(s.differenceRands)} more than investors are owed.`
              : `SHORTFALL of ${fmt(Math.abs(s.differenceRands))}. Do not pay out further until investor funds are topped up.`}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Payments & bank files + retention ────────────────────────

function PaymentsTab({ authToken }: { authToken: string }) {
  const trpcClient = useTRPCClient() as any;
  const trpc = useTRPC() as any;
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [retRef, setRetRef] = useState<Record<number, string>>({});

  const completed = useQuery({
    ...trpc.getWorkOrders.queryOptions({ authToken, status: "COMPLETED" }),
    enabled: !!authToken,
  });
  const wos = ((completed.data as any)?.workOrders ?? completed.data ?? []) as any[];

  async function exportFile(kind: "WITHDRAWALS" | "CONTRACTORS") {
    setBusy(kind);
    try {
      const res = await trpcClient.exportBankPaymentFile.mutate({ authToken, kind });
      setSkipped(res.skipped ?? []);
      if (res.count === 0) {
        toast("Nothing to export right now.");
      } else {
        download(res.filename, res.csv);
        toast.success(
          kind === "WITHDRAWALS"
            ? `${res.count} payments (${fmt(res.totalRands)}) exported. Those withdrawals are now marked "in a bank file".`
            : `${res.count} payments (${fmt(res.totalRands)}) exported.`,
        );
      }
      qc.invalidateQueries();
    } catch (e: any) {
      toast.error(e.message ?? "Export failed");
    } finally {
      setBusy(null);
    }
  }

  async function release(workOrderId: number) {
    const ref = (retRef[workOrderId] ?? "").trim();
    if (ref.length < 3) {
      toast.error("Enter the bank/EFT reference for the retention payment");
      return;
    }
    setBusy(`ret-${workOrderId}`);
    try {
      const res = await trpcClient.releaseRetention.mutate({ authToken, workOrderId, paymentReference: ref });
      toast.success(`Retention of ${fmt(res.released)} released`);
      qc.invalidateQueries();
    } catch (e: any) {
      toast.error(e.message ?? "Could not release retention");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        <div className={card}>
          <h2 className="mb-1 text-lg font-semibold">Investor withdrawals bank file</h2>
          <p className="mb-4 text-sm text-gray-600">
            Downloads all requested withdrawals as a CSV you can upload to your bank&apos;s bulk-payment tool. Withdrawals with a
            changed bank account are held back for verification. After the bank pays, confirm them on the Wallet page or by
            uploading the statement under Bank reconciliation.
          </p>
          <button className={btn} disabled={busy === "WITHDRAWALS"} onClick={() => exportFile("WITHDRAWALS")}>
            {busy === "WITHDRAWALS" ? <Loader2 className="inline h-4 w-4 animate-spin" /> : <Download className="inline h-4 w-4" />}{" "}
            Download withdrawals file
          </button>
        </div>
        <div className={card}>
          <h2 className="mb-1 text-lg font-semibold">Contractor payments bank file</h2>
          <p className="mb-4 text-sm text-gray-600">
            Approved invoices, paid net of retention. Contractors without bank details or with expired tax clearance are
            skipped. After paying, mark each invoice paid with its bank reference in Contractor Management.
          </p>
          <button className={btn} disabled={busy === "CONTRACTORS"} onClick={() => exportFile("CONTRACTORS")}>
            {busy === "CONTRACTORS" ? <Loader2 className="inline h-4 w-4 animate-spin" /> : <Download className="inline h-4 w-4" />}{" "}
            Download contractor file
          </button>
        </div>
      </div>

      {skipped.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800">
          <div className="mb-1 font-semibold">Not included:</div>
          <ul className="list-disc pl-5">
            {skipped.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      )}

      <div className={card}>
        <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold">
          <Wrench className="h-5 w-5" /> Retention release (completed work orders)
        </h2>
        <p className="mb-4 text-sm text-gray-600">
          Retention withheld from invoices is released once the work order is completed and all invoices are settled.
        </p>
        {wos.length === 0 ? (
          <p className="text-sm text-gray-500">No completed work orders.</p>
        ) : (
          <div className="space-y-2">
            {wos.map((w) => {
              const releasable = Math.max(0, (w.retentionAmount ?? 0) - (w.retentionReleasedAmount ?? 0));
              return (
                <div key={w.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 p-3 text-sm">
                  <div>
                    <div className="font-medium">
                      #{w.id} {w.title}
                    </div>
                    <div className="text-xs text-gray-500">
                      {w.retentionPercent}% retention · {w.retentionReleasedAt ? `released ${fmt(w.retentionReleasedAmount)}` : "not yet released"}
                    </div>
                  </div>
                  {!w.retentionReleasedAt && w.retentionPercent > 0 && (
                    <div className="flex items-center gap-2">
                      <input
                        className={`${input} w-52`}
                        placeholder="Bank/EFT reference"
                        value={retRef[w.id] ?? ""}
                        onChange={(e) => setRetRef({ ...retRef, [w.id]: e.target.value })}
                      />
                      <button className={btn} disabled={busy === `ret-${w.id}`} onClick={() => release(w.id)}>
                        Release {releasable > 0 ? `up to ${fmt(releasable)}` : ""}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Rent roll, agents, remittances ───────────────────────────

function RentTab({ authToken }: { authToken: string }) {
  const trpc = useTRPC() as any;
  const trpcClient = useTRPCClient() as any;
  const qc = useQueryClient();

  const props = useQuery({ ...trpc.getProperties.queryOptions({ limit: 100 }), enabled: !!authToken });
  const properties = (((props.data as any)?.properties ?? []) as any[]).filter((p) => p.id);
  const agentsQ = useQuery({ ...trpc.listManagingAgents.queryOptions({ authToken }), enabled: !!authToken });
  const agents = (agentsQ.data ?? []) as any[];
  const rentQ = useQuery({ ...trpc.getRentRoll.queryOptions({ authToken }), enabled: !!authToken });
  const leases = (rentQ.data ?? []) as any[];
  const remQ = useQuery({ ...trpc.listAgentRemittances.queryOptions({ authToken }), enabled: !!authToken });
  const remittances = (remQ.data ?? []) as any[];

  const gen = useMutation({
    mutationFn: () => trpcClient.generateRentCharges.mutate({ authToken }),
    onSuccess: (r: any) => {
      toast.success(`${r.created} new charge(s), ${r.refreshed} status update(s)`);
      qc.invalidateQueries();
    },
    onError: (e: any) => toast.error(e.message),
  });
  // Keep the roll current: create this month's charges and refresh overdue status on open.
  useEffect(() => {
    if (authToken) gen.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authToken]);

  const [agent, setAgent] = useState({ name: "", feePercent: "8", contactEmail: "" });
  const [lease, setLease] = useState({ propertyId: "", tenantName: "", monthlyRent: "", startDate: "", managingAgentId: "", depositHeld: "0", dueDay: "1" });
  const [rem, setRem] = useState({ propertyId: "", managingAgentId: "", period: "", grossRent: "", otherDeductions: "0", reference: "" });
  const [pay, setPay] = useState<Record<number, { amount: string; reference: string }>>({});

  const run = async (fn: () => Promise<any>, ok: string) => {
    try {
      await fn();
      toast.success(ok);
      qc.invalidateQueries();
    } catch (e: any) {
      toast.error(e.message ?? "Failed");
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-3">
        <div className={card}>
          <h3 className="mb-3 font-semibold">Managing agent</h3>
          <div className="space-y-2">
            <input className={input} placeholder="Agent / company name" value={agent.name} onChange={(e) => setAgent({ ...agent, name: e.target.value })} />
            <input className={input} placeholder="Fee % of gross rent" value={agent.feePercent} onChange={(e) => setAgent({ ...agent, feePercent: e.target.value })} />
            <input className={input} placeholder="Contact email" value={agent.contactEmail} onChange={(e) => setAgent({ ...agent, contactEmail: e.target.value })} />
            <button
              className={btn}
              onClick={() =>
                run(
                  () => trpcClient.upsertManagingAgent.mutate({ authToken, name: agent.name, feePercent: Number(agent.feePercent), contactEmail: agent.contactEmail || undefined, active: true }),
                  "Agent saved",
                )
              }
            >
              Save agent
            </button>
            <div className="text-xs text-gray-500">{agents.length} agent(s): {agents.map((a) => `${a.name} (${a.feePercent}%)`).join(", ") || "none"}</div>
          </div>
        </div>

        <div className={card}>
          <h3 className="mb-3 font-semibold">New lease</h3>
          <div className="space-y-2">
            <select className={input} value={lease.propertyId} onChange={(e) => setLease({ ...lease, propertyId: e.target.value })}>
              <option value="">Property...</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>{p.title}</option>
              ))}
            </select>
            <input className={input} placeholder="Tenant name" value={lease.tenantName} onChange={(e) => setLease({ ...lease, tenantName: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <input className={input} placeholder="Monthly rent (R)" value={lease.monthlyRent} onChange={(e) => setLease({ ...lease, monthlyRent: e.target.value })} />
              <input className={input} placeholder="Deposit held (R)" value={lease.depositHeld} onChange={(e) => setLease({ ...lease, depositHeld: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input className={input} type="date" value={lease.startDate} onChange={(e) => setLease({ ...lease, startDate: e.target.value })} />
              <input className={input} placeholder="Rent due day (1-28)" value={lease.dueDay} onChange={(e) => setLease({ ...lease, dueDay: e.target.value })} />
            </div>
            <select className={input} value={lease.managingAgentId} onChange={(e) => setLease({ ...lease, managingAgentId: e.target.value })}>
              <option value="">No managing agent (tenant pays us directly)</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
            <button
              className={btn}
              onClick={() =>
                run(
                  () =>
                    trpcClient.createLease.mutate({
                      authToken,
                      propertyId: Number(lease.propertyId),
                      tenantName: lease.tenantName,
                      monthlyRent: Number(lease.monthlyRent),
                      depositHeld: Number(lease.depositHeld || 0),
                      dueDay: Number(lease.dueDay || 1),
                      startDate: lease.startDate,
                      managingAgentId: lease.managingAgentId ? Number(lease.managingAgentId) : undefined,
                    }),
                  "Lease created",
                )
              }
            >
              Create lease
            </button>
          </div>
        </div>

        <div className={card}>
          <h3 className="mb-3 font-semibold">Agent remittance statement</h3>
          <div className="space-y-2">
            <select className={input} value={rem.propertyId} onChange={(e) => setRem({ ...rem, propertyId: e.target.value })}>
              <option value="">Property...</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>{p.title}</option>
              ))}
            </select>
            <select className={input} value={rem.managingAgentId} onChange={(e) => setRem({ ...rem, managingAgentId: e.target.value })}>
              <option value="">Agent...</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input className={input} placeholder="Period YYYY-MM" value={rem.period} onChange={(e) => setRem({ ...rem, period: e.target.value })} />
              <input className={input} placeholder="Gross rent (R)" value={rem.grossRent} onChange={(e) => setRem({ ...rem, grossRent: e.target.value })} />
            </div>
            <input className={input} placeholder="Other deductions (R)" value={rem.otherDeductions} onChange={(e) => setRem({ ...rem, otherDeductions: e.target.value })} />
            <input className={input} placeholder="Bank/EFT reference of the payment received" value={rem.reference} onChange={(e) => setRem({ ...rem, reference: e.target.value })} />
            <button
              className={btn}
              onClick={() =>
                run(
                  () =>
                    trpcClient.recordAgentRemittance.mutate({
                      authToken,
                      propertyId: Number(rem.propertyId),
                      managingAgentId: Number(rem.managingAgentId),
                      period: rem.period,
                      grossRent: Number(rem.grossRent),
                      otherDeductions: Number(rem.otherDeductions || 0),
                      reference: rem.reference,
                    }),
                  "Remittance recorded: gross rent, agent fee and net cash booked",
                )
              }
            >
              Record remittance
            </button>
          </div>
        </div>
      </div>

      <div className={card}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-semibold">Rent roll</h3>
          <button className={btnGhost} onClick={() => gen.mutate()}>
            <RefreshCw className="mr-1 inline h-3 w-3" /> Refresh charges
          </button>
        </div>
        {leases.length === 0 ? (
          <p className="text-sm text-gray-500">No leases yet.</p>
        ) : (
          <div className="space-y-4">
            {leases.map((l) => (
              <div key={l.id} className="rounded-lg border border-gray-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-medium">
                      {l.tenantName} <span className="text-gray-500">- {l.propertyTitle}</span>
                    </div>
                    <div className="text-xs text-gray-500">
                      {fmt(l.monthlyRent)} / month, due day {l.dueDay} · {l.agentName ? `via ${l.agentName}` : "paid directly"} · {l.status}
                    </div>
                  </div>
                  <div className="text-right text-sm">
                    <div className={l.overdue > 0 ? "font-semibold text-red-600" : "text-gray-600"}>Overdue {fmt(l.overdue)}</div>
                    <div className="text-xs text-gray-500">Outstanding {fmt(l.outstanding)}</div>
                  </div>
                </div>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="text-left text-gray-500">
                      <tr><th className="py-1">Period</th><th>Due</th><th>Received</th><th>Status</th><th>Record payment</th></tr>
                    </thead>
                    <tbody>
                      {l.charges.map((c: any) => (
                        <tr key={c.id} className="border-t border-gray-100">
                          <td className="py-1.5">{c.period}</td>
                          <td>{fmt(c.amountDue)}</td>
                          <td>{fmt(c.amountReceived)}</td>
                          <td>
                            <span className={`rounded px-1.5 py-0.5 ${c.status === "PAID" ? "bg-green-100 text-green-700" : c.status === "OVERDUE" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}>
                              {c.status}
                            </span>
                          </td>
                          <td>
                            {c.status !== "PAID" && !l.managingAgentId && (
                              <div className="flex gap-1">
                                <input
                                  className="w-24 rounded border border-gray-300 px-2 py-1"
                                  placeholder="Amount"
                                  value={pay[c.id]?.amount ?? ""}
                                  onChange={(e) => setPay({ ...pay, [c.id]: { amount: e.target.value, reference: pay[c.id]?.reference ?? "" } })}
                                />
                                <input
                                  className="w-32 rounded border border-gray-300 px-2 py-1"
                                  placeholder="Bank ref"
                                  value={pay[c.id]?.reference ?? ""}
                                  onChange={(e) => setPay({ ...pay, [c.id]: { amount: pay[c.id]?.amount ?? "", reference: e.target.value } })}
                                />
                                <button
                                  className="rounded bg-green-600 px-2 py-1 text-white"
                                  onClick={() =>
                                    run(
                                      () =>
                                        trpcClient.recordRentPayment.mutate({
                                          authToken,
                                          chargeId: c.id,
                                          amount: Number(pay[c.id]?.amount),
                                          reference: pay[c.id]?.reference ?? "",
                                        }),
                                      "Rent recorded and posted to the ledger",
                                    )
                                  }
                                >
                                  <CheckCircle className="inline h-3 w-3" />
                                </button>
                              </div>
                            )}
                            {c.status !== "PAID" && l.managingAgentId && <span className="text-gray-400">via agent remittance</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className={card}>
        <h3 className="mb-3 font-semibold">Agent remittances</h3>
        {remittances.length === 0 ? (
          <p className="text-sm text-gray-500">None recorded.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-gray-500">
              <tr><th>Period</th><th>Agent</th><th>Gross</th><th>Fee</th><th>Net</th><th>Reference</th><th>Reconciled</th></tr>
            </thead>
            <tbody>
              {remittances.map((r) => (
                <tr key={r.id} className="border-t border-gray-100">
                  <td className="py-1.5">{r.period}</td>
                  <td>{r.agentName}</td>
                  <td>{fmt(r.grossRent)}</td>
                  <td>{fmt(r.agentFee)}</td>
                  <td>{fmt(r.netRemitted)}</td>
                  <td>{r.reference}</td>
                  <td>{r.reconciledAt ? "Yes" : "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ─── Unit sales ───────────────────────────────────────────────

function SalesTab({ authToken }: { authToken: string }) {
  const trpc = useTRPC() as any;
  const trpcClient = useTRPCClient() as any;
  const qc = useQueryClient();
  const props = useQuery({ ...trpc.getProperties.queryOptions({ limit: 100 }), enabled: !!authToken });
  const properties = (((props.data as any)?.properties ?? []) as any[]).filter((p) => p.id);
  const [propertyId, setPropertyId] = useState("");
  const unitsQ = useQuery({
    ...trpc.listUnitsForSale.queryOptions({ authToken, propertyId: Number(propertyId) }),
    enabled: !!authToken && !!propertyId,
  });
  const units = (unitsQ.data ?? []) as any[];
  const [form, setForm] = useState<Record<number, { price: string; buyer: string; deposit: string; vat: boolean; cost: string }>>({});
  const get = (id: number, listPrice: number) => form[id] ?? { price: String(listPrice || ""), buyer: "", deposit: "0", vat: false, cost: "0" };

  async function record(u: any) {
    const f = get(u.id, u.listPrice);
    try {
      await trpcClient.recordUnitSale.mutate({
        authToken,
        unitId: u.id,
        soldPrice: Number(f.price),
        buyerName: f.buyer || undefined,
        depositPaid: Number(f.deposit || 0),
        costOfSale: Number(f.cost || 0),
        vatApplicable: f.vat,
      });
      toast.success("Sale recorded: proceeds booked as income and revenue posted to the ledger");
      qc.invalidateQueries();
    } catch (e: any) {
      toast.error(e.message ?? "Could not record sale");
    }
  }

  return (
    <div className="space-y-4">
      <div className={card}>
        <p className="mb-3 text-sm text-gray-600">
          Marking a unit transferred books its sale proceeds as income (so it counts as distributable cash) and posts revenue,
          VAT, deposit release and cost of sale to the ledger.
        </p>
        <select className={`${input} max-w-md`} value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
          <option value="">Select a development...</option>
          {properties.map((p) => (
            <option key={p.id} value={p.id}>{p.title}</option>
          ))}
        </select>
      </div>
      {propertyId && units.length === 0 && <p className="text-sm text-gray-500">No units on this property.</p>}
      {units.map((u) => {
        const f = get(u.id, u.listPrice);
        const set = (patch: any) => setForm({ ...form, [u.id]: { ...f, ...patch } });
        return (
          <div key={u.id} className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-medium">Unit {u.unitNumber} <span className="text-xs text-gray-500">({u.status}, list {fmt(u.listPrice)})</span></div>
              {u.status === "TRANSFERRED" && <span className="rounded bg-green-100 px-2 py-0.5 text-xs text-green-700">Recorded {fmt(u.soldPrice ?? 0)}</span>}
            </div>
            {u.status !== "TRANSFERRED" && (
              <div className="mt-3 grid gap-2 sm:grid-cols-6">
                <input className={input} placeholder="Sale price" value={f.price} onChange={(e) => set({ price: e.target.value })} />
                <input className={input} placeholder="Buyer" value={f.buyer} onChange={(e) => set({ buyer: e.target.value })} />
                <input className={input} placeholder="Deposit held" value={f.deposit} onChange={(e) => set({ deposit: e.target.value })} />
                <input className={input} placeholder="Cost of sale" value={f.cost} onChange={(e) => set({ cost: e.target.value })} />
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.vat} onChange={(e) => set({ vat: e.target.checked })} /> Price incl. 15% VAT</label>
                <button className={btn} onClick={() => record(u)}>Record transfer</button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ─── Platform fees ────────────────────────────────────────────

function FeesTab({ authToken, isAdmin }: { authToken: string; isAdmin: boolean }) {
  const trpc = useTRPC() as any;
  const trpcClient = useTRPCClient() as any;
  const qc = useQueryClient();
  const feesQ = useQuery({ ...trpc.getPlatformFeeCollections.queryOptions({ authToken }), enabled: !!authToken && isAdmin });
  const data = feesQ.data as any;
  const [selected, setSelected] = useState<number[]>([]);
  const [reference, setReference] = useState("");

  if (!isAdmin) return <div className={card}>Only an admin can collect platform fees.</div>;
  const rows = (data?.rows ?? []) as any[];
  const total = rows.filter((r) => selected.includes(r.id)).reduce((s, r) => s + r.feeAmount, 0);

  async function collect() {
    try {
      const res = await trpcClient.collectPlatformFees.mutate({ authToken, feeIds: selected, reference });
      toast.success(`${res.collected} fee(s) collected`);
      setSelected([]);
      setReference("");
      qc.invalidateQueries();
    } catch (e: any) {
      toast.error(e.message ?? "Could not collect");
    }
  }

  return (
    <div className="space-y-4">
      <div className={card}>
        <p className="text-sm text-gray-600">
          Distribution fees, carry, trade fees and withdrawal fees are deducted at source and shown as collected. Capital-raise,
          sourcing and owner fees stay <b>accrued</b> until you sweep them from the SPV bank account to the platform and record the
          transfer here (this also posts the entry to that property&apos;s ledger).
        </p>
        <div className="mt-3 text-sm">
          Accrued total: <b>{fmt(data?.total ?? 0)}</b> {(data?.byType ?? []).map((t: any) => `· ${t.feeType.replace(/_/g, " ")} ${fmt(t.amount)}`).join(" ")}
        </div>
      </div>
      {rows.length > 0 && (
        <div className={card}>
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-gray-500">
              <tr><th></th><th>Type</th><th>Property</th><th>Earned</th><th className="text-right">Amount</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-gray-100">
                  <td className="py-1.5"><input type="checkbox" checked={selected.includes(r.id)} onChange={(e) => setSelected(e.target.checked ? [...selected, r.id] : selected.filter((i) => i !== r.id))} /></td>
                  <td>{r.feeType.replace(/_/g, " ")}</td>
                  <td>{r.property?.title ?? "-"}</td>
                  <td>{new Date(r.createdAt).toLocaleDateString("en-ZA")}</td>
                  <td className="text-right">{fmt(r.feeAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button className={btnGhost} onClick={() => setSelected(rows.map((r) => r.id))}>Select all</button>
            <input className={`${input} w-64`} placeholder="Bank transfer reference" value={reference} onChange={(e) => setReference(e.target.value)} />
            <button className={btn} disabled={selected.length === 0 || reference.trim().length < 3} onClick={collect}>
              Mark {selected.length} collected ({fmt(total)})
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Bank statement reconciliation ────────────────────────────

function ReconcileTab({ authToken }: { authToken: string }) {
  const trpcClient = useTRPCClient() as any;
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => {
    return text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const parts = l.split(/[,;\t]/).map((p) => p.trim().replace(/^"|"$/g, ""));
        const amount = Number((parts[1] ?? "").replace(/[^\d.\-]/g, ""));
        return { reference: parts[0] ?? "", amount, date: parts[2] };
      })
      .filter((r) => r.reference && Number.isFinite(r.amount) && !/^reference$/i.test(r.reference));
  }, [text]);

  async function go(apply: boolean) {
    setBusy(true);
    try {
      const res = await trpcClient.reconcileBankStatement.mutate({ authToken, rows, apply });
      setResult(res);
      if (apply) {
        toast.success("Matched items reconciled; withdrawals matched to the statement were marked paid");
        qc.invalidateQueries();
      }
    } catch (e: any) {
      toast.error(e.message ?? "Reconciliation failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className={card}>
        <p className="mb-3 text-sm text-gray-600">
          Paste bank statement lines as <code>reference, amount</code> (one per line; copy two columns from the statement CSV).
          References are matched against withdrawals (<code>wd-…</code>), contractor invoices (<code>INV-…</code> or the payment
          reference), investor payments, and agent remittances. Preview first, then apply.
        </p>
        <textarea className={`${input} font-mono`} rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={"wd-12-1766000000000, 1990.00\nINV-7, 94500.00"} />
        <div className="mt-3 flex gap-2">
          <button className={btn} disabled={busy || rows.length === 0} onClick={() => go(false)}>Preview ({rows.length} lines)</button>
          <button className="rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-500 disabled:opacity-50" disabled={busy || !result} onClick={() => go(true)}>
            Apply matches
          </button>
        </div>
      </div>
      {result && (
        <div className={card}>
          <h3 className="mb-2 font-semibold">
            {result.results.filter((r: any) => r.status === "MATCHED").length} matched ·{" "}
            {result.results.filter((r: any) => r.status === "AMOUNT_MISMATCH").length} amount differs · {result.unmatched.length} unmatched
          </h3>
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-gray-500">
              <tr><th>Reference</th><th>Type</th><th>Statement</th><th>Expected</th><th>Result</th></tr>
            </thead>
            <tbody>
              {result.results.map((r: any, i: number) => (
                <tr key={i} className="border-t border-gray-100">
                  <td className="py-1.5">{r.reference}</td>
                  <td>{r.kind.replace(/_/g, " ")} #{r.id}</td>
                  <td>{fmt(r.amount)}</td>
                  <td>{fmt(r.expected)}</td>
                  <td className={r.status === "MATCHED" ? "text-green-700" : "text-red-700"}>
                    {r.status === "MATCHED" ? (r.applied ? "Reconciled" : "Match") : "Amount differs"} {r.note ? `- ${r.note}` : ""}
                  </td>
                </tr>
              ))}
              {result.unmatched.map((r: any, i: number) => (
                <tr key={`u${i}`} className="border-t border-gray-100 text-amber-700">
                  <td className="py-1.5">{r.reference}</td>
                  <td colSpan={2}>{fmt(r.amount)}</td>
                  <td colSpan={2}>No matching record</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
