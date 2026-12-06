import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  Landmark, FileText, CheckCircle2, Clock, Plus, X, Send, AlertTriangle,
  Loader2, Phone, Mail, Paperclip, Scale,
} from "lucide-react";
import { Navbar } from "~/components/Navbar";
import { useTRPC, useTRPCClient } from "~/trpc/react";
import { useAuthStore } from "~/stores/authStore";
import toast from "react-hot-toast";

export const Route = createFileRoute("/partner-portal/")({
  component: PartnerPortalPage,
});

const R = (n: number) => `R${Math.round(n).toLocaleString("en-ZA")}`;

const STAGE_LABEL: Record<string, string> = {
  APPROVAL_IN_PRINCIPLE: "Approval in principle",
  VALUATION: "Property valuation",
  GRANT_SIGNED: "Bond grant signed",
  LODGED: "Lodged at Deeds Office",
  REGISTERED: "Bond registered",
  PAID_OUT: "Funds paid out",
};

function Tile({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-400">{label}</p>
      <p className={`text-xl font-bold ${warn ? "text-rose-600" : "text-gray-900"}`}>{value}</p>
    </div>
  );
}

type OfferDraft = {
  bankName: string;
  approvedAmount: number;
  annualInterestRate: number;
  monthlyInstalment: number;
  loanTermYears: number;
  notes: string;
};

function emptyOffer(): OfferDraft {
  return { bankName: "", approvedAmount: 0, annualInterestRate: 11.75, monthlyInstalment: 0, loanTermYears: 20, notes: "" };
}

function PartnerPortalPage() {
  const trpc = useTRPC();
  const trpcClient = useTRPCClient();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const authToken = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const hasHydrated = useAuthStore((s) => s._hasHydrated);

  const isOriginator = user?.role === "BOND_ORIGINATOR";
  const isConveyancer = user?.role === "CONVEYANCER";

  useEffect(() => {
    if (!hasHydrated) return;
    if (!user || !authToken) navigate({ to: "/login" });
    else if (!isOriginator && !isConveyancer) navigate({ to: "/dashboard" });
  }, [user, authToken, hasHydrated, isOriginator, isConveyancer]);

  const appsQuery = useQuery({
    ...trpc.getOriginatorApplications.queryOptions({ authToken: authToken ?? "" }),
    enabled: !!authToken && isOriginator,
  });
  const leadsQuery = useQuery({
    ...trpc.getMyPartnerLeads.queryOptions({ authToken: authToken ?? "" }),
    enabled: !!authToken && (isConveyancer || isOriginator),
  });
  const dashQuery = useQuery({
    ...trpc.getOriginatorDashboard.queryOptions({ authToken: authToken ?? "" }),
    enabled: !!authToken && isOriginator,
  });

  const [openId, setOpenId] = useState<number | null>(null);
  const [docsId, setDocsId] = useState<number | null>(null);
  const [docsMsg, setDocsMsg] = useState("");
  const [stageNote, setStageNote] = useState<Record<number, string>>({});
  const [offers, setOffers] = useState<OfferDraft[]>([emptyOffer()]);
  const [busy, setBusy] = useState(false);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: trpc.getOriginatorApplications.queryKey() });
    void queryClient.invalidateQueries({ queryKey: trpc.getMyPartnerLeads.queryKey() });
    void queryClient.invalidateQueries({ queryKey: trpc.getOriginatorDashboard.queryKey() });
  };

  const requestDocs = async (id: number) => {
    if (docsMsg.trim().length < 5) {
      toast.error("Tell the applicant what you still need.");
      return;
    }
    setBusy(true);
    try {
      await trpcClient.originatorRequestDocuments.mutate({ authToken: authToken!, id, message: docsMsg.trim() });
      toast.success("Request sent to the applicant.");
      setDocsId(null);
      setDocsMsg("");
      refresh();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not send request.");
    } finally {
      setBusy(false);
    }
  };

  const setStage = async (id: number, stage: string) => {
    if (!stage) return;
    setBusy(true);
    try {
      await trpcClient.originatorUpdateStage.mutate({
        authToken: authToken!,
        id,
        stage: stage as any,
        note: stageNote[id]?.trim() || undefined,
      });
      toast.success("Stage updated - the applicant has been notified.");
      setStageNote((p) => ({ ...p, [id]: "" }));
      refresh();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not update stage.");
    } finally {
      setBusy(false);
    }
  };

  const acknowledge = async (id: number) => {
    setBusy(true);
    try {
      await trpcClient.originatorAcknowledgeApplication.mutate({ authToken: authToken!, id });
      toast.success("Application acknowledged — status set to Banks reviewing.");
      refresh();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not acknowledge.");
    } finally {
      setBusy(false);
    }
  };

  const submitOffers = async (id: number) => {
    const clean = offers.filter((o) => o.bankName.trim() && o.approvedAmount > 0);
    if (!clean.length) {
      toast.error("Add at least one bank offer with a bank name and amount.");
      return;
    }
    setBusy(true);
    try {
      await trpcClient.originatorSubmitOffers.mutate({ authToken: authToken!, id, offers: clean });
      toast.success("Offers submitted — the applicant has been notified.");
      setOpenId(null);
      setOffers([emptyOffer()]);
      refresh();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not submit offers.");
    } finally {
      setBusy(false);
    }
  };

  const decline = async (id: number) => {
    setBusy(true);
    try {
      await trpcClient.originatorSubmitOffers.mutate({ authToken: authToken!, id, decline: true });
      toast.success("Application marked declined — the applicant has been notified.");
      refresh();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not decline.");
    } finally {
      setBusy(false);
    }
  };

  if (!user || !authToken || (!isOriginator && !isConveyancer)) return null;

  const apps = appsQuery.data?.applications ?? [];
  const leads = leadsQuery.data?.leads ?? [];

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <Navbar />
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-teal-100 p-2 text-teal-700">
            {isConveyancer ? <Scale size={22} /> : <Landmark size={22} />}
          </div>
          <div>
            <h1 className="text-2xl font-bold">
              {isConveyancer ? "Conveyancer Portal" : "Bond Originator Portal"}
            </h1>
            <p className="text-sm text-gray-600">
              {isConveyancer
                ? "Referral leads routed to your firm."
                : "Applications routed to you — acknowledge, submit bank offers, keep everyone in sync."}
            </p>
          </div>
        </div>

        {/* Originator: dashboard */}
        {isOriginator && dashQuery.data && (
          <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tile label="Applications" value={String(dashQuery.data.total)} />
            <Tile label="Pipeline value" value={R(dashQuery.data.pipelineValue)} />
            <Tile label="Conversion" value={`${dashQuery.data.conversionRate}%`} />
            <Tile label="Avg. acknowledge" value={dashQuery.data.avgAcknowledgeHours == null ? "-" : `${dashQuery.data.avgAcknowledgeHours}h`} />
            <Tile label="SLA breached (>24h)" value={String(dashQuery.data.slaBreached)} warn={dashQuery.data.slaBreached > 0} />
            <Tile label="Awaiting documents" value={String(dashQuery.data.awaitingDocs)} />
            <Tile label="Commission earned" value={R(dashQuery.data.commission.earned)} />
            <Tile label="Commission outstanding" value={R(dashQuery.data.commission.outstanding)} warn={dashQuery.data.commission.outstanding > 0} />
          </section>
        )}

        {/* Originator: application queue */}
        {isOriginator && (
          <section className="mt-6">
            <h2 className="mb-3 text-lg font-semibold">Application queue</h2>
            {appsQuery.isLoading ? (
              <p className="text-sm text-gray-500">Loading…</p>
            ) : apps.length === 0 ? (
              <p className="rounded-lg border border-gray-200 bg-white p-6 text-sm text-gray-500">
                No applications routed to you yet.
              </p>
            ) : (
              <div className="space-y-3">
                {apps.map((a: any) => (
                  <div key={a.id} className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold">{a.applicantName ?? "Applicant"}</p>
                        <p className="text-sm text-gray-500">
                          Ref {a.referralReference ?? "—"} · requested {R(a.requestedBondAmount)}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
                          {a.applicantEmail && (
                            <span className="inline-flex items-center gap-1"><Mail size={12} />{a.applicantEmail}</span>
                          )}
                          {a.applicantPhone && (
                            <span className="inline-flex items-center gap-1"><Phone size={12} />{a.applicantPhone}</span>
                          )}
                          <span>Income {R(a.grossMonthlyIncome)}/mo</span>
                          <span>Deposit {R(a.depositAmount)}</span>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-700">
                          {a.status}
                        </span>
                        {a.bankStage && (
                          <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
                            {STAGE_LABEL[a.bankStage] ?? a.bankStage}
                          </span>
                        )}
                        {a.slaBreached && (
                          <span className="rounded-full bg-rose-100 px-3 py-1 text-xs font-semibold text-rose-700">
                            Not acknowledged for {Math.floor(a.ageHours / 24)}d
                          </span>
                        )}
                      </div>
                    </div>

                    {a.docsRequestedNote && (
                      <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                        Documents requested: {a.docsRequestedNote}
                      </p>
                    )}
                    {a.originatorNotes && (
                      <pre className="mt-3 whitespace-pre-wrap rounded-md bg-gray-50 px-3 py-2 font-sans text-xs text-gray-600">{a.originatorNotes}</pre>
                    )}

                    {/* Documents */}
                    {a.documents?.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {a.documents.map((d: any) => (
                          <a
                            key={d.id}
                            href={d.fileUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-gray-50 px-2 py-1 text-xs text-gray-700 hover:bg-gray-100"
                          >
                            <Paperclip size={12} /> {d.docType}
                          </a>
                        ))}
                      </div>
                    )}

                    {/* Existing offers */}
                    {a.offers?.length > 0 && (
                      <ul className="mt-3 space-y-1 text-sm">
                        {a.offers.map((o: any) => (
                          <li key={o.id} className="flex items-center justify-between rounded border border-gray-100 bg-gray-50 px-2 py-1">
                            <span>{o.bankName} — {R(o.approvedAmount)} @ {o.annualInterestRate}%</span>
                            <span className="text-xs text-gray-400">{o.status}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {/* Actions */}
                    {!["ACCEPTED", "WITHDRAWN", "DECLINED"].includes(a.status) && (
                      <div className="mt-4 flex flex-wrap gap-2">
                        {a.status === "SUBMITTED" && (
                          <button
                            onClick={() => acknowledge(a.id)}
                            disabled={busy}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-teal-500 disabled:opacity-60"
                          >
                            <Clock size={14} /> Acknowledge
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setOpenId(openId === a.id ? null : a.id);
                            setOffers([emptyOffer()]);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-teal-600"
                        >
                          <Plus size={14} /> Submit offers
                        </button>
                        <button
                          onClick={() => {
                            setDocsId(docsId === a.id ? null : a.id);
                            setDocsMsg("");
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 px-3 py-1.5 text-sm font-semibold text-amber-700 hover:bg-amber-50"
                        >
                          <FileText size={14} /> Request documents
                        </button>
                        <button
                          onClick={() => decline(a.id)}
                          disabled={busy}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-3 py-1.5 text-sm font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-60"
                        >
                          <AlertTriangle size={14} /> Decline
                        </button>
                      </div>
                    )}

                    {docsId === a.id && (
                      <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                        <textarea
                          value={docsMsg}
                          onChange={(e) => setDocsMsg(e.target.value)}
                          rows={2}
                          placeholder="e.g. Please upload your last 3 payslips and 3 months of bank statements"
                          className="w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                        />
                        <button onClick={() => requestDocs(a.id)} disabled={busy} className="mt-2 inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-amber-500 disabled:opacity-60">
                          <Send size={14} /> Send request
                        </button>
                      </div>
                    )}

                    {["OFFERS_IN", "ACCEPTED"].includes(a.status) && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/40 p-3">
                        <select
                          value={a.bankStage ?? ""}
                          disabled={busy}
                          onChange={(e) => void setStage(a.id, e.target.value)}
                          className="rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                        >
                          <option value="">Move to bank stage...</option>
                          {Object.entries(STAGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                        <input
                          value={stageNote[a.id] ?? ""}
                          onChange={(e) => setStageNote((p) => ({ ...p, [a.id]: e.target.value }))}
                          placeholder="Optional note (shared with the applicant)"
                          className="min-w-[220px] flex-1 rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                        />
                      </div>
                    )}

                    {/* Offer entry form */}
                    {openId === a.id && (
                      <div className="mt-4 rounded-lg border border-teal-200 bg-teal-50/50 p-4">
                        {offers.map((o, i) => (
                          <div key={i} className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                            <input
                              placeholder="Bank"
                              value={o.bankName}
                              onChange={(e) => setOffers((p) => p.map((x, j) => (j === i ? { ...x, bankName: e.target.value } : x)))}
                              className="rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                            />
                            <input
                              type="number"
                              placeholder="Approved amount"
                              value={o.approvedAmount || ""}
                              onChange={(e) => setOffers((p) => p.map((x, j) => (j === i ? { ...x, approvedAmount: Number(e.target.value) } : x)))}
                              className="rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                            />
                            <input
                              type="number"
                              step="0.01"
                              placeholder="Rate %"
                              value={o.annualInterestRate || ""}
                              onChange={(e) => setOffers((p) => p.map((x, j) => (j === i ? { ...x, annualInterestRate: Number(e.target.value) } : x)))}
                              className="rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                            />
                            <input
                              type="number"
                              placeholder="Instalment /mo"
                              value={o.monthlyInstalment || ""}
                              onChange={(e) => setOffers((p) => p.map((x, j) => (j === i ? { ...x, monthlyInstalment: Number(e.target.value) } : x)))}
                              className="rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                            />
                            <input
                              type="number"
                              placeholder="Term (yrs)"
                              value={o.loanTermYears || ""}
                              onChange={(e) => setOffers((p) => p.map((x, j) => (j === i ? { ...x, loanTermYears: Number(e.target.value) } : x)))}
                              className="rounded-md border border-gray-300 px-2 py-1.5 text-sm"
                            />
                            {offers.length > 1 && (
                              <button
                                onClick={() => setOffers((p) => p.filter((_, j) => j !== i))}
                                className="inline-flex items-center justify-center rounded-md border border-gray-300 text-gray-400 hover:text-rose-500"
                                aria-label="Remove offer"
                              >
                                <X size={14} />
                              </button>
                            )}
                          </div>
                        ))}
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => setOffers((p) => [...p, emptyOffer()])}
                            className="inline-flex items-center gap-1 rounded-md border border-teal-300 px-2 py-1 text-xs font-medium text-teal-700 hover:bg-teal-100"
                          >
                            <Plus size={12} /> Add another bank
                          </button>
                          <button
                            onClick={() => submitOffers(a.id)}
                            disabled={busy}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-teal-600 disabled:opacity-60"
                          >
                            {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Submit to applicant
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Referral leads (conveyancer + originator) */}
        <section className="mt-8">
          <h2 className="mb-3 text-lg font-semibold">Referral leads</h2>
          {leadsQuery.isLoading ? (
            <p className="text-sm text-gray-500">Loading…</p>
          ) : leads.length === 0 ? (
            <p className="rounded-lg border border-gray-200 bg-white p-6 text-sm text-gray-500">
              No referral leads yet.
            </p>
          ) : (
            <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                  <tr>
                    <th className="px-4 py-2">Ref</th>
                    <th className="px-4 py-2">Contact</th>
                    <th className="px-4 py-2">Value</th>
                    <th className="px-4 py-2">Status</th>
                    <th className="px-4 py-2">Received</th>
                  </tr>
                </thead>
                <tbody>
                  {leads.map((l: any) => (
                    <tr key={l.id} className="border-t border-gray-100">
                      <td className="px-4 py-2 font-mono text-xs">{l.reference ?? "—"}</td>
                      <td className="px-4 py-2">
                        <div>{l.contactName ?? "—"}</div>
                        <div className="text-xs text-gray-400">{l.contactEmail}</div>
                      </td>
                      <td className="px-4 py-2">{l.estimatedValue ? R(l.estimatedValue) : "—"}</td>
                      <td className="px-4 py-2">
                        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs">{l.status}</span>
                      </td>
                      <td className="px-4 py-2">{new Date(l.createdAt).toLocaleDateString("en-ZA")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
