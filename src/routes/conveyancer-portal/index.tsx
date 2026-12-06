import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  Scale,
  ShieldAlert,
  CheckCircle2,
  Clock,
  Building2,
  Save,
  Loader2,
  AlertTriangle,
  ListChecks,
  Landmark,
  Paperclip,
  Circle,
} from "lucide-react";
import { Navbar } from "~/components/Navbar";
import { useTRPC, useTRPCClient } from "~/trpc/react";
import { useAuthStore } from "~/stores/authStore";
import toast from "react-hot-toast";

export const Route = createFileRoute("/conveyancer-portal/")({
  component: ConveyancerPortalPage,
});

const ALLOWED = ["CONVEYANCER", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "ADMIN", "COMPLIANCE_OFFICER"];
const R = (n: number) => `R${Math.round(n ?? 0).toLocaleString("en-ZA")}`;

const STEP_LABEL: Record<string, string> = {
  AUCTION_WON: "Auction won",
  DEPOSIT_PAID: "Deposit paid",
  SPV_ASSIGNED: "SPV assigned",
  CESSION_EXECUTED: "Cession executed",
  CONVEYANCING_IN_PROGRESS: "Conveyancing in progress",
  REGISTERED_AT_DEEDS: "Registered at Deeds",
  TRANSFER_COMPLETE: "Transfer complete",
};

function ConveyancerPortalPage() {
  const trpc = useTRPC();
  const trpcClient = useTRPCClient();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const authToken = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const hasHydrated = useAuthStore((s) => s._hasHydrated);
  const [editId, setEditId] = useState<number | null>(null);
  const [fileId, setFileId] = useState<number | null>(null);
  const [filter, setFilter] = useState<"ALL" | "ACTIVE" | "ALERTS" | "DONE">("ALL");
  const [draft, setDraft] = useState<any>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!hasHydrated) return;
    if (!user || !authToken) void navigate({ to: "/login" });
  }, [user, authToken, hasHydrated]);

  const isAllowed = ALLOWED.includes(user?.role ?? "");

  const q = useQuery({
    ...trpc.getConveyancingQueue.queryOptions({ authToken: authToken ?? "" }),
    enabled: !!authToken && isAllowed,
  });

  if (!user || !authToken) return null;
  if (!isAllowed) {
    return (
      <div className="min-h-screen bg-gray-50">
        <Navbar />
        <div className="mx-auto max-w-2xl px-4 py-16 text-center">
          <ShieldAlert className="mx-auto mb-4 text-red-600" size={48} />
          <h1 className="text-2xl font-bold text-gray-900">Access restricted</h1>
          <p className="mt-2 text-gray-500">This portal is for conveyancers and managers.</p>
        </div>
      </div>
    );
  }

  const rows = (q.data?.rows ?? []).filter((r: any) =>
    filter === "ALL" ? true
      : filter === "ACTIVE" ? r.transferStatus !== "TRANSFER_COMPLETE"
      : filter === "DONE" ? r.transferStatus === "TRANSFER_COMPLETE"
      : r.alerts.length > 0,
  );
  const canEdit = user.role !== "COMPLIANCE_OFFICER";
  const summary = q.data?.summary;
  const steps = q.data?.steps ?? [];

  const startEdit = (row: any) => {
    setEditId(row.id);
    setDraft({
      transferStatus: row.transferStatus,
      deedsOfficeRef: row.deedsOfficeRef ?? "",
      conveyancingFees: row.conveyancingFees ?? 0,
      cessionExecuted: row.cessionExecuted,
      expectedTransferDate: row.expectedTransferDate ? String(row.expectedTransferDate).slice(0, 10) : "",
      lodgementDate: row.lodgementDate ? String(row.lodgementDate).slice(0, 10) : "",
      ratesClearanceExpiry: row.ratesClearanceExpiry ? String(row.ratesClearanceExpiry).slice(0, 10) : "",
      notes: row.notes ?? "",
    });
  };

  const save = async (id: number) => {
    setBusy(true);
    try {
      await trpcClient.updateConveyancingMatter.mutate({
        authToken: authToken!,
        acquisitionId: id,
        transferStatus: draft.transferStatus,
        deedsOfficeRef: draft.deedsOfficeRef || undefined,
        conveyancingFees: Number(draft.conveyancingFees) || 0,
        cessionExecuted: draft.cessionExecuted,
        expectedTransferDate: draft.expectedTransferDate || undefined,
        lodgementDate: draft.lodgementDate || undefined,
        ratesClearanceExpiry: draft.ratesClearanceExpiry || undefined,
        notes: draft.notes || undefined,
      });
      toast.success("Matter updated.");
      setEditId(null);
      void queryClient.invalidateQueries({ queryKey: trpc.getConveyancingQueue.queryKey() });
    } catch (e: any) {
      toast.error(e?.message ?? "Could not update.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <Navbar />
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="rounded-xl bg-blue-100 p-2.5 text-blue-700">
            <Scale size={24} />
          </div>
          <div>
            <h1 className="text-2xl font-bold">Conveyancer Portal</h1>
            <p className="text-sm text-gray-500">
              Transfer &amp; registration matters — advance each property through the Deeds Office pipeline.
            </p>
          </div>
        </div>

        {summary && (
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Total matters" value={String(summary.total)} />
            <Stat label="In progress" value={String(summary.inProgress)} />
            <Stat label="Awaiting cession" value={String(summary.awaitingCession)} />
            <Stat label="Completed" value={String(summary.completed)} />
            <Stat label="Need attention" value={String(summary.withAlerts)} warn={summary.withAlerts > 0} />
            <Stat label="Trust funds held" value={R(summary.trustHeld)} />
          </div>
        )}

        <div className="mb-4 flex flex-wrap gap-2">
          {([["ALL", "All"], ["ACTIVE", "In progress"], ["ALERTS", "Needs attention"], ["DONE", "Completed"]] as const).map(([k, label]) => (
            <button key={k} onClick={() => setFilter(k)} className={`rounded-full border px-3 py-1 text-xs font-medium ${filter === k ? "border-blue-600 bg-blue-50 text-blue-700" : "border-gray-300 text-gray-600"}`}>{label}</button>
          ))}
        </div>

        {q.isLoading ? (
          <div className="flex justify-center py-20">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-500 border-r-transparent" />
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-xl border border-gray-200 bg-white p-12 text-center">
            <Building2 className="mx-auto mb-3 text-gray-300" size={40} />
            <p className="text-lg font-medium">No transfer matters yet</p>
            <p className="mt-1 text-sm text-gray-500">Acquisitions appear here once recorded by the deal team.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {rows.map((row: any) => (
              <div key={row.id} className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">{row.propertyTitle}</p>
                    <p className="text-sm text-gray-500">
                      {row.location || "—"}{row.spvName ? ` · ${row.spvName}` : ""}
                      {row.spvRegistration ? ` (${row.spvRegistration})` : ""}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
                      <span>Price {R(row.purchasePrice)}</span>
                      <span>Transfer duty {R(row.transferDuty)}</span>
                      <span>Conveyancing {R(row.conveyancingFees)}</span>
                      {row.deedsOfficeRef && <span>Deeds ref {row.deedsOfficeRef}</span>}
                    </div>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${row.transferStatus === "TRANSFER_COMPLETE" ? "bg-emerald-100 text-emerald-700" : "bg-blue-50 text-blue-700"}`}>
                    {STEP_LABEL[row.transferStatus] ?? row.transferStatus}
                  </span>
                </div>

                {/* Progress tracker */}
                <div className="mt-4 flex items-center gap-1">
                  {steps.map((s: string, i: number) => (
                    <div key={s} className="flex flex-1 items-center">
                      <div className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${i <= row.stepIndex ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-400"}`}>
                        {i < row.stepIndex ? <CheckCircle2 size={13} /> : i + 1}
                      </div>
                      {i < steps.length - 1 && <div className={`h-0.5 flex-1 ${i < row.stepIndex ? "bg-blue-600" : "bg-gray-200"}`} />}
                    </div>
                  ))}
                </div>

                {/* Alerts + checklist/trust snapshot */}
                {row.alerts.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {row.alerts.map((a: any) => (
                      <span key={a.code} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${a.severity === "HIGH" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700"}`}>
                        <AlertTriangle size={11} /> {a.text}
                      </span>
                    ))}
                  </div>
                )}
                <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-gray-500">
                  <span className="inline-flex items-center gap-1"><ListChecks size={13} /> Checklist {row.checklistDone}/{row.checklistTotal || "-"}</span>
                  <span className="inline-flex items-center gap-1"><Landmark size={13} /> Trust balance {R(row.trustBalance)}</span>
                  {row.lodgementDate && <span>Lodged {String(row.lodgementDate).slice(0, 10)}</span>}
                  {row.ratesClearanceExpiry && <span>Rates clearance valid to {String(row.ratesClearanceExpiry).slice(0, 10)}</span>}
                </div>

                {editId === row.id ? (
                  <div className="mt-4 grid gap-3 rounded-lg border border-blue-200 bg-blue-50/50 p-4 sm:grid-cols-2">
                    <label className="text-xs font-semibold text-gray-600">
                      Transfer status
                      <select
                        value={draft.transferStatus}
                        onChange={(e) => setDraft((d: any) => ({ ...d, transferStatus: e.target.value }))}
                        className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                      >
                        {steps.map((s: string) => <option key={s} value={s}>{STEP_LABEL[s] ?? s}</option>)}
                      </select>
                    </label>
                    <label className="text-xs font-semibold text-gray-600">
                      Deeds Office ref
                      <input
                        value={draft.deedsOfficeRef}
                        onChange={(e) => setDraft((d: any) => ({ ...d, deedsOfficeRef: e.target.value }))}
                        className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                      />
                    </label>
                    <label className="text-xs font-semibold text-gray-600">
                      Conveyancing fees (R)
                      <input
                        type="number"
                        value={draft.conveyancingFees}
                        onChange={(e) => setDraft((d: any) => ({ ...d, conveyancingFees: e.target.value }))}
                        className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                      />
                    </label>
                    <label className="text-xs font-semibold text-gray-600">
                      Expected transfer date
                      <input
                        type="date"
                        value={draft.expectedTransferDate}
                        onChange={(e) => setDraft((d: any) => ({ ...d, expectedTransferDate: e.target.value }))}
                        className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                      />
                    </label>
                    <label className="text-xs font-semibold text-gray-600">
                      Lodgement date
                      <input
                        type="date"
                        value={draft.lodgementDate}
                        onChange={(e) => setDraft((d: any) => ({ ...d, lodgementDate: e.target.value }))}
                        className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                      />
                    </label>
                    <label className="text-xs font-semibold text-gray-600">
                      Rates clearance valid until
                      <input
                        type="date"
                        value={draft.ratesClearanceExpiry}
                        onChange={(e) => setDraft((d: any) => ({ ...d, ratesClearanceExpiry: e.target.value }))}
                        className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                      />
                    </label>
                    <label className="flex items-center gap-2 text-xs font-semibold text-gray-600">
                      <input
                        type="checkbox"
                        checked={!!draft.cessionExecuted}
                        onChange={(e) => setDraft((d: any) => ({ ...d, cessionExecuted: e.target.checked }))}
                      />
                      Cession executed
                    </label>
                    <label className="text-xs font-semibold text-gray-600 sm:col-span-2">
                      Notes
                      <textarea
                        value={draft.notes}
                        onChange={(e) => setDraft((d: any) => ({ ...d, notes: e.target.value }))}
                        rows={2}
                        className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                      />
                    </label>
                    <div className="flex gap-2 sm:col-span-2">
                      <button
                        onClick={() => save(row.id)}
                        disabled={busy}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
                      >
                        {busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save
                      </button>
                      <button onClick={() => setEditId(null)} className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm">Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-xs text-gray-500">
                      {row.cessionExecuted ? <CheckCircle2 size={13} className="text-emerald-600" /> : <Clock size={13} className="text-amber-500" />}
                      {row.cessionExecuted ? "Cession executed" : "Cession pending"}
                    </span>
                    <div className="flex items-center">
                    <button onClick={() => setFileId(fileId === row.id ? null : row.id)} className="rounded-lg border border-blue-300 px-3 py-1.5 text-sm font-semibold text-blue-700 hover:bg-blue-50">
                      {fileId === row.id ? "Close file" : "Matter file"}
                    </button>
                    {canEdit && (
                      <button onClick={() => startEdit(row)} className="ml-2 rounded-lg bg-blue-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-600">
                        Update matter
                      </button>
                    )}
                    </div>
                  </div>
                )}
                {fileId === row.id && (
                  <MatterFile
                    matter={row}
                    canEdit={canEdit}
                    authToken={authToken!}
                    trpc={trpc}
                    trpcClient={trpcClient}
                    onChanged={() => void queryClient.invalidateQueries({ queryKey: trpc.getConveyancingQueue.queryKey() })}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-400">{label}</p>
      <p className={`text-xl font-bold ${warn ? "text-rose-600" : "text-gray-900"}`}>{value}</p>
    </div>
  );
}

const ITEM_STATUS: Record<string, string> = {
  PENDING: "Pending",
  IN_PROGRESS: "In progress",
  DONE: "Done",
  NOT_APPLICABLE: "N/A",
};

/** Checklist, trust account and activity timeline for one transfer matter. */
function MatterFile({
  matter,
  canEdit,
  authToken,
  trpc,
  trpcClient,
  onChanged,
}: {
  matter: any;
  canEdit: boolean;
  authToken: string;
  trpc: any;
  trpcClient: any;
  onChanged: () => void;
}) {
  const queryClient = useQueryClient();
  const detail = useQuery({
    ...trpc.getConveyancingMatter.queryOptions({ authToken, acquisitionId: matter.id }),
  });
  const detailData = detail.data as any;
  const [busyItem, setBusyItem] = useState<number | null>(null);
  const [trustDir, setTrustDir] = useState<"RECEIVED" | "DISBURSED">("RECEIVED");
  const [trustAmount, setTrustAmount] = useState("");
  const [trustRef, setTrustRef] = useState("");
  const [trustPayee, setTrustPayee] = useState("");
  const [trustBusy, setTrustBusy] = useState(false);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: trpc.getConveyancingMatter.queryKey() });
    onChanged();
  };

  const setStatus = async (item: any, status: string) => {
    setBusyItem(item.id);
    try {
      await trpcClient.updateConveyancingChecklistItem.mutate({ authToken, itemId: item.id, status });
      refresh();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not update.");
    } finally {
      setBusyItem(null);
    }
  };

  const attach = async (item: any, file: File) => {
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Files must be 5 MB or smaller.");
      return;
    }
    setBusyItem(item.id);
    try {
      const base64: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = () => reject(new Error("Could not read file"));
        reader.readAsDataURL(file);
      });
      const up = await trpcClient.uploadFile.mutate({ authToken, fileName: file.name, fileType: file.type, fileBase64: base64 });
      await trpcClient.updateConveyancingChecklistItem.mutate({ authToken, itemId: item.id, documentUrl: up.publicUrl });
      toast.success("Document attached.");
      refresh();
    } catch (e: any) {
      toast.error(e?.message ?? "Upload failed.");
    } finally {
      setBusyItem(null);
    }
  };

  const recordTrust = async () => {
    const amount = Number(trustAmount);
    if (!amount || amount <= 0 || trustRef.trim().length < 2) {
      toast.error("Enter an amount and a reference.");
      return;
    }
    setTrustBusy(true);
    try {
      await trpcClient.recordConveyancingTrustMovement.mutate({
        authToken,
        acquisitionId: matter.id,
        direction: trustDir,
        amount,
        reference: trustRef.trim(),
        payee: trustPayee.trim() || undefined,
      });
      toast.success("Trust movement recorded.");
      setTrustAmount("");
      setTrustRef("");
      setTrustPayee("");
      refresh();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not record.");
    } finally {
      setTrustBusy(false);
    }
  };

  return (
    <div className="mt-4 grid gap-4 rounded-lg border border-gray-200 bg-gray-50 p-4 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <p className="mb-2 text-sm font-semibold">Transfer checklist</p>
        {detail.isLoading ? (
          <Loader2 className="animate-spin text-blue-600" />
        ) : (
          <ul className="space-y-2">
            {(detailData?.checklist ?? []).map((c: any) => (
              <li key={c.id} className="rounded-lg border border-gray-200 bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-start gap-2">
                    {c.status === "DONE" ? <CheckCircle2 size={16} className="mt-0.5 text-emerald-600" /> : <Circle size={16} className="mt-0.5 text-gray-300" />}
                    <div>
                      <p className="text-sm">{c.label}{c.required && <span className="ml-1 text-rose-500">*</span>}</p>
                      {c.documentUrl && (
                        <a href={c.documentUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"><Paperclip size={11} /> View document</a>
                      )}
                    </div>
                  </div>
                  {canEdit ? (
                    <div className="flex items-center gap-2">
                      <select
                        value={c.status}
                        disabled={busyItem === c.id}
                        onChange={(e) => void setStatus(c, e.target.value)}
                        className="rounded-md border border-gray-300 px-2 py-1 text-xs"
                      >
                        {Object.entries(ITEM_STATUS).filter(([k]) => !(c.required && k === "NOT_APPLICABLE")).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                      <label className="cursor-pointer rounded-md border border-gray-300 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50">
                        <Paperclip size={12} className="inline" /> Attach
                        <input type="file" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void attach(c, f); e.target.value = ""; }} />
                      </label>
                    </div>
                  ) : (
                    <span className="text-xs text-gray-500">{ITEM_STATUS[c.status]}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-gray-500">* Required. All required steps must be done before the matter can be registered or completed.</p>
      </div>

      <div className="space-y-4">
        <div className="rounded-lg border border-gray-200 bg-white p-3">
          <p className="mb-2 text-sm font-semibold">Trust account</p>
          <div className="space-y-1 text-xs text-gray-600">
            <div className="flex justify-between"><span>Received</span><span>{R(matter.trustFundsReceived)}</span></div>
            <div className="flex justify-between"><span>Disbursed</span><span>{R(matter.trustFundsDisbursed)}</span></div>
            <div className="flex justify-between border-t border-gray-100 pt-1 font-semibold text-gray-900"><span>Balance</span><span>{R(matter.trustBalance)}</span></div>
          </div>
          {canEdit && (
            <div className="mt-3 space-y-2">
              <div className="flex gap-1">
                {(["RECEIVED", "DISBURSED"] as const).map((d) => (
                  <button key={d} onClick={() => setTrustDir(d)} className={`flex-1 rounded-md border px-2 py-1 text-xs ${trustDir === d ? "border-blue-600 bg-blue-50 text-blue-700" : "border-gray-300 text-gray-600"}`}>{d === "RECEIVED" ? "Money in" : "Money out"}</button>
                ))}
              </div>
              <input value={trustAmount} onChange={(e) => setTrustAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="Amount (R)" className="w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm" />
              <input value={trustRef} onChange={(e) => setTrustRef(e.target.value)} placeholder="Bank reference" className="w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm" />
              {trustDir === "DISBURSED" && <input value={trustPayee} onChange={(e) => setTrustPayee(e.target.value)} placeholder="Payee (SARS, seller, municipality...)" className="w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm" />}
              <button onClick={recordTrust} disabled={trustBusy} className="w-full rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60">{trustBusy ? "Saving..." : "Record movement"}</button>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-gray-200 bg-white p-3">
          <p className="mb-2 text-sm font-semibold">Activity</p>
          <ul className="max-h-56 space-y-2 overflow-y-auto text-xs text-gray-600">
            {(detailData?.timeline ?? []).map((t: any) => (
              <li key={t.id}>
                <span className="font-medium text-gray-800">{String(t.action).replace(/_/g, " ").toLowerCase()}</span>
                <span className="block text-gray-400">{t.actor} - {new Date(t.createdAt).toLocaleString("en-ZA")}</span>
              </li>
            ))}
            {(detailData?.timeline ?? []).length === 0 && <li className="text-gray-400">No activity yet.</li>}
          </ul>
        </div>
      </div>
    </div>
  );
}
