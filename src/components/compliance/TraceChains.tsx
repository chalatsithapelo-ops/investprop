import { AlertTriangle, ArrowDownCircle, ArrowUpCircle, CircleDot, ShieldCheck } from "lucide-react";

const R2 = (n: number | null | undefined) =>
  `R${(n ?? 0).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmt = (d: any) => (d ? new Date(d).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short" }) : "");

/** Renders the "follow the money" chains returned by traceMoney / getComplianceCaseDetail. */
export function TraceChains({ chains, emptyText }: { chains: any[]; emptyText?: string }) {
  if (!chains || chains.length === 0) {
    return <p className="py-6 text-center text-sm text-gray-400">{emptyText ?? "Nothing found."}</p>;
  }
  return (
    <div className="space-y-5">
      {chains.map((c, i) => (
        <div key={`${c.root.entity}-${c.root.id}-${i}`} className="rounded-xl border border-gray-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
            <h3 className="text-sm font-semibold">{c.root.label}</h3>
            {c.gaps.length === 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700">
                <ShieldCheck size={12} /> Chain complete
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
                <AlertTriangle size={12} /> {c.gaps.length} gap{c.gaps.length > 1 ? "s" : ""}
              </span>
            )}
          </div>

          {c.gaps.length > 0 && (
            <ul className="space-y-1 border-b border-amber-100 bg-amber-50 px-4 py-3 text-xs text-amber-800">
              {c.gaps.map((g: string, gi: number) => (
                <li key={gi} className="flex gap-1.5"><AlertTriangle size={12} className="mt-0.5 shrink-0" /> {g}</li>
              ))}
            </ul>
          )}

          <ol className="space-y-3 px-4 py-4">
            {c.nodes.map((n: any, ni: number) => (
              <li key={ni} className="flex gap-3">
                <div className="mt-0.5">
                  {n.direction === "IN" ? (
                    <ArrowDownCircle size={16} className="text-emerald-600" />
                  ) : n.direction === "OUT" ? (
                    <ArrowUpCircle size={16} className="text-rose-600" />
                  ) : (
                    <CircleDot size={16} className="text-gray-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-medium">
                      {n.stage}
                      {n.status && <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-normal text-gray-600">{n.status}</span>}
                    </p>
                    {n.amount !== null && <p className="text-sm font-semibold">{R2(n.amount)}</p>}
                  </div>
                  <p className="text-xs text-gray-500">
                    {[n.actor, fmt(n.date), n.reference ? `Ref ${n.reference}` : null, `${n.entity} #${n.id}`].filter(Boolean).join(" · ")}
                  </p>
                  {n.note && <p className="mt-0.5 text-xs text-gray-600">{n.note}</p>}
                </div>
              </li>
            ))}
          </ol>

          <div className="border-t border-gray-100 px-4 py-3">
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-400">Audit log ({c.audit.length})</p>
            {c.audit.length === 0 ? (
              <p className="text-xs text-amber-700">No audit-log entries exist for this record.</p>
            ) : (
              <ul className="space-y-1 text-xs text-gray-600">
                {c.audit.map((a: any) => (
                  <li key={a.id}>
                    <span className="text-gray-400">{fmt(a.date)}</span> · <span className="font-medium">{a.action}</span> · {a.actor ?? "unknown"}
                    {a.status && a.status !== "SUCCESS" ? ` · ${a.status}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
