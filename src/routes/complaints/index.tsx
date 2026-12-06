import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Gavel, Loader2, Send, CheckCircle2, Clock } from "lucide-react";
import { Navbar } from "~/components/Navbar";
import { useTRPC, useTRPCClient } from "~/trpc/react";
import { useAuthStore } from "~/stores/authStore";
import toast from "react-hot-toast";

export const Route = createFileRoute("/complaints/")({
  component: ComplaintsPage,
});

const R2 = (n: number | null | undefined) =>
  `R${(n ?? 0).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmt = (d: any) => (d ? new Date(d).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short" }) : "-");

const CATEGORIES = [
  ["PAYMENT", "A payment I made"],
  ["WITHDRAWAL", "A withdrawal"],
  ["DISTRIBUTION", "A distribution / income payout"],
  ["TRADE", "A share trade"],
  ["FEES", "Fees or charges"],
  ["SERVICE", "Service or conduct"],
  ["OTHER", "Something else"],
] as const;

const STATUS_STYLE: Record<string, string> = {
  OPEN: "bg-amber-100 text-amber-700",
  INVESTIGATING: "bg-sky-100 text-sky-700",
  REPORTED: "bg-sky-100 text-sky-700",
  RESOLVED: "bg-emerald-100 text-emerald-700",
  CLOSED: "bg-gray-100 text-gray-600",
};

function ComplaintsPage() {
  const trpc = useTRPC();
  const trpcClient = useTRPCClient();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const authToken = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const hasHydrated = useAuthStore((s) => s._hasHydrated);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number][0]>("PAYMENT");
  const [amount, setAmount] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [reply, setReply] = useState<Record<number, string>>({});

  useEffect(() => {
    if (!hasHydrated) return;
    if (!user || !authToken) void navigate({ to: "/login" });
  }, [user, authToken, hasHydrated]);

  const refs = useQuery({ ...trpc.getMyMoneyReferences.queryOptions({ authToken: authToken ?? "" }), enabled: !!authToken });
  const mine = useQuery({ ...trpc.getMyComplaints.queryOptions({ authToken: authToken ?? "" }), enabled: !!authToken });

  if (!user || !authToken) return null;

  const submit = async () => {
    if (title.trim().length < 3 || description.trim().length < 10) {
      toast.error("Add a short title and describe what went wrong (at least 10 characters).");
      return;
    }
    const items = (refs.data?.items ?? []).filter((i: any) => picked.includes(`${i.type}:${i.id}`));
    setSending(true);
    try {
      await trpcClient.submitComplaint.mutate({
        authToken,
        title: title.trim(),
        description: description.trim(),
        category,
        channel: "WEB",
        ...(amount ? { amountDisputed: Number(amount) } : {}),
        relatedRefs: items.map((i: any) => ({ type: i.type, id: i.id, ...(i.reference ? { reference: i.reference } : {}) })),
      });
      toast.success("Complaint lodged. We will acknowledge it within 5 days and resolve it within 6 weeks.");
      setTitle("");
      setDescription("");
      setAmount("");
      setPicked([]);
      void queryClient.invalidateQueries({ queryKey: trpc.getMyComplaints.queryKey() });
    } catch (e: any) {
      toast.error(e?.message ?? "Could not lodge complaint.");
    } finally {
      setSending(false);
    }
  };

  const sendReply = async (id: number) => {
    const message = (reply[id] ?? "").trim();
    if (message.length < 2) return;
    try {
      await trpcClient.replyToComplaint.mutate({ authToken, caseId: id, message });
      setReply((r) => ({ ...r, [id]: "" }));
      void queryClient.invalidateQueries({ queryKey: trpc.getMyComplaints.queryKey() });
    } catch (e: any) {
      toast.error(e?.message ?? "Could not send.");
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <Navbar />
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <h1 className="mb-1 flex items-center gap-2 text-2xl font-bold"><Gavel size={22} className="text-rose-600" /> Complaints</h1>
        <p className="mb-6 text-sm text-gray-500">
          Tell us when something about your money looks wrong. Point to the exact transaction so our compliance team can trace every rand.
          We acknowledge within 5 days and aim to resolve within 6 weeks; if you are unhappy you may escalate to the FAIS Ombud.
        </p>

        <div className="mb-8 space-y-3 rounded-xl border border-gray-200 bg-white p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <select value={category} onChange={(e) => setCategory(e.target.value as any)} className="rounded-md border border-gray-300 px-3 py-2 text-sm">
              {CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="Amount in dispute (R, optional)" className="rounded-md border border-gray-300 px-3 py-2 text-sm" />
          </div>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Short title, e.g. Withdrawal not received" className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm" />
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} placeholder="What happened, when, and what outcome you expect" className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm" />

          {(refs.data?.items?.length ?? 0) > 0 && (
            <div>
              <p className="mb-1.5 text-sm font-medium text-gray-700">Which transactions is this about? (optional)</p>
              <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-gray-200 p-2">
                {refs.data!.items.map((i: any) => {
                  const key = `${i.type}:${i.id}`;
                  return (
                    <label key={key} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-gray-50">
                      <input
                        type="checkbox"
                        checked={picked.includes(key)}
                        onChange={(e) => setPicked((p) => (e.target.checked ? [...p, key].slice(0, 10) : p.filter((x) => x !== key)))}
                      />
                      <span className="flex-1">{i.label}</span>
                      <span className="text-xs text-gray-400">{new Date(i.date).toLocaleDateString("en-ZA")}</span>
                      <span className="w-28 text-right font-medium">{R2(Math.abs(i.amount))}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <button onClick={submit} disabled={sending} className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-60">
            {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Lodge complaint
          </button>
        </div>

        <h2 className="mb-3 text-lg font-semibold">Your complaints</h2>
        {mine.isLoading ? (
          <div className="flex justify-center py-10"><Loader2 className="animate-spin text-rose-600" /></div>
        ) : (mine.data?.complaints.length ?? 0) === 0 ? (
          <p className="py-8 text-center text-sm text-gray-400">You have not lodged any complaints.</p>
        ) : (
          <div className="space-y-3">
            {mine.data!.complaints.map((c: any) => (
              <div key={c.id} className="rounded-xl border border-gray-200 bg-white p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">#{c.id} {c.title}</p>
                    <p className="text-xs text-gray-500">
                      Lodged {fmt(c.raisedAt)}
                      {c.amountDisputed ? ` · ${R2(c.amountDisputed)} in dispute` : ""}
                      {c.relatedRefs.length ? ` · ${c.relatedRefs.length} transaction(s) linked` : ""}
                    </p>
                  </div>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[c.status] ?? "bg-gray-100"}`}>{c.status}</span>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm text-gray-700">{c.description}</p>
                <p className="mt-2 flex items-center gap-1 text-xs text-gray-500">
                  {c.acknowledgedAt ? <><CheckCircle2 size={12} className="text-emerald-600" /> Acknowledged {fmt(c.acknowledgedAt)}</> : <><Clock size={12} /> Awaiting acknowledgement</>}
                  {c.dueDate && !c.closedAt ? ` · we aim to resolve by ${fmt(c.dueDate)}` : ""}
                </p>
                {c.resolution && (
                  <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-sm text-emerald-800"><strong>Outcome:</strong> {c.resolution}</div>
                )}
                <ol className="mt-3 space-y-1.5 border-l-2 border-gray-100 pl-3">
                  {c.events.map((e: any) => (
                    <li key={e.id} className="text-sm">
                      <span className="text-xs text-gray-400">{fmt(e.date)} · {e.kind === "INVESTOR_REPLY" ? "You" : e.kind === "SUBMITTED" ? "Lodged" : "Compliance"}</span>
                      <p className="text-gray-700">{e.message}</p>
                    </li>
                  ))}
                </ol>
                <div className="mt-3 flex gap-2">
                  <input
                    value={reply[c.id] ?? ""}
                    onChange={(e) => setReply((r) => ({ ...r, [c.id]: e.target.value }))}
                    placeholder={["RESOLVED", "CLOSED"].includes(c.status) ? "Not satisfied? Reply to reopen" : "Add more detail"}
                    className="w-full rounded-md border border-gray-300 px-3 py-1.5 text-sm"
                  />
                  <button onClick={() => sendReply(c.id)} className="rounded-md border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50">Send</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
