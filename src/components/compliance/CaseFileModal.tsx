import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { X, Loader2, CheckCircle2, Eye, EyeOff, Link2, Clock } from "lucide-react";
import toast from "react-hot-toast";
import { useTRPC, useTRPCClient } from "~/trpc/react";
import { TraceChains } from "~/components/compliance/TraceChains";

const R2 = (n: number | null | undefined) =>
  `R${(n ?? 0).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmt = (d: any) => (d ? new Date(d).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short" }) : "-");

const SLA_STYLE: Record<string, string> = {
  OK: "bg-emerald-100 text-emerald-700",
  ACK_OVERDUE: "bg-amber-100 text-amber-700",
  OVERDUE: "bg-rose-100 text-rose-700",
  CLOSED: "bg-gray-100 text-gray-600",
};
const SLA_LABEL: Record<string, string> = {
  OK: "Within SLA",
  ACK_OVERDUE: "Not acknowledged in time",
  OVERDUE: "Past resolution deadline",
  CLOSED: "Closed",
};
const REF_TYPES = [
  ["CONTRIBUTION", "Investment (C)"],
  ["WALLET_TXN", "Wallet txn (W)"],
  ["WITHDRAWAL", "Withdrawal (WD)"],
  ["PAYOUT", "Distribution payout (P)"],
  ["TRADE", "Trade settlement (T)"],
  ["SUBSCRIPTION", "Subscription (S)"],
] as const;

/** Full case file: timeline, SLA, investor-facing replies, resolution and linked money trace. */
export function CaseFileModal({ caseId, authToken, onClose, onChanged }: { caseId: number; authToken: string; onClose: () => void; onChanged: () => void }) {
  const trpc = useTRPC();
  const trpcClient = useTRPCClient();
  const detail = useQuery({ ...trpc.getComplianceCaseDetail.queryOptions({ authToken, caseId }) });
  const [note, setNote] = useState("");
  const [visible, setVisible] = useState(false);
  const [outcome, setOutcome] = useState("");
  const [linkType, setLinkType] = useState<(typeof REF_TYPES)[number][0]>("CONTRIBUTION");
  const [linkId, setLinkId] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      await detail.refetch();
      onChanged();
    } catch (e: any) {
      toast.error(e?.message ?? "Action failed.");
    } finally {
      setBusy(false);
    }
  };

  const d = detail.data;
  const c: any = d?.case;
  const isComplaint = c?.caseType === "COMPLAINT";
  const closed = c && ["RESOLVED", "CLOSED"].includes(c.status);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4">
      <div className="w-full max-w-3xl rounded-2xl bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
          <div>
            <h2 className="text-lg font-semibold">{c ? c.title : "Case file"}</h2>
            {c && (
              <p className="text-xs text-gray-500">
                Case #{c.id} · {c.caseType} · {c.category ?? "-"} · raised {fmt(c.raisedAt)}
                {c.channel ? ` via ${c.channel.toLowerCase()}` : ""}
              </p>
            )}
          </div>
          <button onClick={onClose} className="rounded p-1 text-gray-400 hover:bg-gray-100"><X size={18} /></button>
        </div>

        {detail.isLoading || !d ? (
          <div className="flex justify-center py-16"><Loader2 className="animate-spin text-rose-600" /></div>
        ) : (
          <div className="space-y-5 px-5 py-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-gray-100 px-2 py-0.5 font-medium">{c.status}</span>
              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${SLA_STYLE[d.sla.state]}`}>
                <Clock size={11} /> {SLA_LABEL[d.sla.state]} · {d.sla.ageDays}d old
              </span>
              {c.dueDate && <span className="text-gray-500">Resolve by {fmt(c.dueDate)}</span>}
              <span className="text-gray-500">{c.acknowledgedAt ? `Acknowledged ${fmt(c.acknowledgedAt)}` : `Not yet acknowledged (target ${d.sla.ackDays} days)`}</span>
              {c.amountDisputed ? <span className="font-medium text-rose-700">Amount disputed {R2(c.amountDisputed)}</span> : null}
            </div>

            {d.investor && (
              <p className="text-sm text-gray-600">
                Complainant: <strong>{d.investor.name}</strong> {d.investor.investorCode ? `(${d.investor.investorCode})` : ""} · {d.investor.email}
                {d.investor.phoneNumber ? ` · ${d.investor.phoneNumber}` : ""} · {d.investor.ficaVerified ? "FICA verified" : "not FICA verified"}
              </p>
            )}
            <p className="whitespace-pre-wrap rounded-lg bg-gray-50 p-3 text-sm text-gray-700">{c.description}</p>
            {c.resolution && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                <p className="mb-0.5 flex items-center gap-1 font-semibold"><CheckCircle2 size={14} /> Outcome</p>
                {c.resolution}
              </div>
            )}

            <div>
              <h3 className="mb-2 text-sm font-semibold">Money records this case is about</h3>
              <TraceChains chains={d.traces} emptyText="No money records linked yet. Link the transaction below to follow it end-to-end." />
              {!closed && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <Link2 size={14} className="text-gray-400" />
                  <select value={linkType} onChange={(e) => setLinkType(e.target.value as any)} className="rounded-md border border-gray-300 px-2 py-1">
                    {REF_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                  <input value={linkId} onChange={(e) => setLinkId(e.target.value.replace(/\D/g, ""))} placeholder="Record id" className="w-28 rounded-md border border-gray-300 px-2 py-1" />
                  <button
                    disabled={busy || !linkId}
                    onClick={() => run(async () => { await trpcClient.addComplianceCaseEvent.mutate({ authToken, caseId, kind: "LINK", linkRef: { type: linkType, id: Number(linkId) } }); setLinkId(""); }, "Record linked.")}
                    className="rounded-md border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-50"
                  >
                    Link record
                  </button>
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-sm font-semibold">Timeline</h3>
              <ol className="space-y-2">
                {d.events.map((e: any) => (
                  <li key={e.id} className="rounded-lg border border-gray-100 p-2.5 text-sm">
                    <div className="flex items-center justify-between gap-2 text-xs text-gray-500">
                      <span><strong className="text-gray-700">{e.kind.replace(/_/g, " ")}</strong> · {e.actor}</span>
                      <span className="flex items-center gap-1">
                        {e.visibleToInvestor ? <Eye size={11} /> : <EyeOff size={11} />} {fmt(e.date)}
                      </span>
                    </div>
                    <p className="mt-0.5 whitespace-pre-wrap text-gray-700">{e.message}</p>
                  </li>
                ))}
              </ol>
            </div>

            {!closed ? (
              <div className="space-y-3 rounded-xl border border-gray-200 p-3">
                <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Add a note or an update for the investor" className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm" />
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  {c.investorId && (
                    <label className="flex items-center gap-1.5 text-gray-600">
                      <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} /> Visible to complainant
                    </label>
                  )}
                  <button
                    disabled={busy || note.trim().length < 2}
                    onClick={() => run(async () => { await trpcClient.addComplianceCaseEvent.mutate({ authToken, caseId, kind: "NOTE", message: note.trim(), visibleToInvestor: visible }); setNote(""); }, "Note added.")}
                    className="rounded-md bg-gray-800 px-3 py-1.5 font-medium text-white disabled:opacity-50"
                  >
                    Add note
                  </button>
                  {isComplaint && !c.acknowledgedAt && (
                    <button
                      disabled={busy}
                      onClick={() => run(() => trpcClient.addComplianceCaseEvent.mutate({ authToken, caseId, kind: "ACKNOWLEDGED", message: note.trim() }), "Complaint acknowledged.")}
                      className="rounded-md border border-amber-300 px-3 py-1.5 font-medium text-amber-700 disabled:opacity-50"
                    >
                      Acknowledge to complainant
                    </button>
                  )}
                  {c.status === "OPEN" && (
                    <button
                      disabled={busy}
                      onClick={() => run(() => trpcClient.addComplianceCaseEvent.mutate({ authToken, caseId, kind: "STATUS", status: "INVESTIGATING", message: "Investigation started." }), "Status updated.")}
                      className="rounded-md border border-gray-300 px-3 py-1.5 disabled:opacity-50"
                    >
                      Start investigation
                    </button>
                  )}
                </div>
                <div className="border-t border-gray-100 pt-3">
                  <textarea value={outcome} onChange={(e) => setOutcome(e.target.value)} rows={2} placeholder="Outcome / resolution (what was found, any refund or correction, evidence reference) - required to close" className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm" />
                  <div className="mt-2 flex gap-2">
                    <button
                      disabled={busy || outcome.trim().length < 10}
                      onClick={() => run(() => trpcClient.addComplianceCaseEvent.mutate({ authToken, caseId, kind: "RESOLUTION", message: outcome.trim() }), "Case resolved.")}
                      className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      Resolve with outcome
                    </button>
                    {!isComplaint && (
                      <button
                        disabled={busy || outcome.trim().length < 10}
                        onClick={() => run(() => trpcClient.addComplianceCaseEvent.mutate({ authToken, caseId, kind: "STATUS", status: "CLOSED", message: outcome.trim() }), "Case closed.")}
                        className="rounded-md border border-gray-300 px-3 py-1.5 text-sm disabled:opacity-50"
                      >
                        Close
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-center text-xs text-gray-400">This case is {c.status.toLowerCase()}. The complainant can reopen it by replying.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
