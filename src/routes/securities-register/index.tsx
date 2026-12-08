import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ArrowLeft, BookOpen, Download, Printer, ShieldCheck, AlertTriangle, Loader2 } from "lucide-react";
import { Navbar } from "~/components/Navbar";
import { useTRPC } from "~/trpc/react";
import { useAuthStore } from "~/stores/authStore";

export const Route = createFileRoute("/securities-register/")({
  component: SecuritiesRegisterPage,
});

const ALLOWED = ["COMPLIANCE_OFFICER", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER", "ADMIN"];
const fmtDate = (d: any) => (d ? new Date(d).toLocaleDateString("en-ZA") : "-");
const n = (v: number | null | undefined) => (v ?? 0).toLocaleString("en-ZA");
const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

function SecuritiesRegisterPage() {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const authToken = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const hasHydrated = useAuthStore((s) => s._hasHydrated);
  const [propertyId, setPropertyId] = useState<number | null>(null);

  useEffect(() => {
    if (!hasHydrated) return;
    if (!user || !authToken) void navigate({ to: "/login" });
  }, [user, authToken, hasHydrated]);

  const isAllowed = ALLOWED.includes(user?.role ?? "");
  const props = useQuery({ ...trpc.getRegisterProperties.queryOptions({ authToken: authToken ?? "" }), enabled: !!authToken && isAllowed });
  const reg = useQuery({
    ...trpc.getSecuritiesRegister.queryOptions({ authToken: authToken ?? "", propertyId: propertyId ?? 0 }),
    enabled: !!authToken && isAllowed && !!propertyId,
  });

  useEffect(() => {
    if (!propertyId && props.data?.properties?.length) setPropertyId(props.data.properties[0]!.id);
  }, [props.data, propertyId]);

  if (!user || !authToken) return null;
  if (!isAllowed) {
    return (
      <div className="min-h-screen bg-gray-50">
        <Navbar />
        <p className="mx-auto max-w-xl py-24 text-center text-gray-600">Access restricted. The securities register is for managers and compliance.</p>
      </div>
    );
  }

  const data: any = reg.data;

  const downloadCsv = () => {
    if (!data) return;
    const head = ["Class", "Holder", "Investor code", "ID / reg no", "Address", "Shares", "% of issued", "Certificate(s)", "Date entered", "Status"];
    const rows: string[][] = [];
    for (const c of data.classes) {
      for (const h of c.holders) {
        rows.push([c.name, h.name, h.investorCode ?? "", h.idNumber ?? "", h.address ?? "", h.shares, h.percentOfIssued, h.certificates.map((x: any) => x.number).join("; "), fmtDate(h.dateEntered), "Current"]);
      }
      if (c.carryShares) rows.push([c.name, c.carryShares.holder, "", "", "", c.carryShares.shares, c.carryShares.percentOfIssued, "", "", "Current (carry)"]);
      for (const f of c.formerHolders) rows.push([c.name, f.name, f.investorCode ?? "", "", "", 0, 0, "", fmtDate(f.dateEntered), `Ceased ${fmtDate(f.dateCeased)}`]);
    }
    const csv = [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `securities-register-${data.property.id}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 print:bg-white">
      <div className="print:hidden"><Navbar /></div>
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <Link to="/compliance" className="mb-3 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 print:hidden">
          <ArrowLeft size={14} /> Compliance portal
        </Link>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold"><BookOpen size={22} className="text-rose-600" /> Securities register</h1>
            <p className="text-sm text-gray-500">Live register of shareholders, certificates and share movements, kept for each SPV (Companies Act s50).</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <select
              value={propertyId ?? ""}
              onChange={(e) => setPropertyId(Number(e.target.value))}
              className="rounded-md border border-gray-300 px-3 py-2 text-sm"
            >
              {(props.data?.properties ?? []).map((p: any) => (
                <option key={p.id} value={p.id}>{p.title}{p.spv ? ` - ${p.spv.name}` : ""}</option>
              ))}
            </select>
            <button onClick={downloadCsv} disabled={!data} className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-3 py-2 text-sm hover:bg-white disabled:opacity-50"><Download size={14} /> CSV</button>
            <button onClick={() => window.print()} disabled={!data} className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-3 py-2 text-sm hover:bg-white disabled:opacity-50"><Printer size={14} /> Print</button>
          </div>
        </div>

        {(props.isLoading || reg.isLoading) && <div className="flex justify-center py-16"><Loader2 className="animate-spin text-rose-600" /></div>}
        {props.data && props.data.properties.length === 0 && <p className="py-16 text-center text-gray-400">No property has a share class yet.</p>}

        {data && (
          <div className="space-y-6">
            <div className="rounded-xl border border-gray-200 bg-white p-4">
              <p className="font-semibold">{data.spv?.name ?? "No SPV assigned"} {data.spv?.registrationNumber ? <span className="font-normal text-gray-500">(Reg. {data.spv.registrationNumber})</span> : null}</p>
              <p className="text-sm text-gray-500">{data.property.title} - {data.property.address}</p>
              <p className="mt-1 text-xs text-gray-400">Generated {new Date(data.generatedAt).toLocaleString("en-ZA")}</p>
              <p className={`mt-2 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${data.balanced ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`}>
                {data.balanced ? <><ShieldCheck size={12} /> Register agrees to the ledger and certificates</> : <><AlertTriangle size={12} /> Register has discrepancies</>}
              </p>
            </div>

            {data.classes.map((c: any) => (
              <div key={c.shareClassId} className="rounded-xl border border-gray-200 bg-white">
                <div className="border-b border-gray-100 px-4 py-3">
                  <h2 className="font-semibold">{c.name} shares <span className="text-sm font-normal text-gray-500">at R{c.pricePerShare}</span></h2>
                  <div className="mt-2 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
                    <Stat label="Authorised" value={n(c.authorised)} />
                    <Stat label="Issued to investors" value={n(c.issuedToInvestors)} />
                    <Stat label="Manager carry" value={c.carryShares ? n(c.carryShares.shares) : "-"} />
                    <Stat label="Unissued" value={n(c.unissued)} />
                    <Stat label="In pending settlements" value={n(c.reservedInSettlements)} />
                  </div>
                  {(c.checks.overIssued || !c.checks.ledgerBalanced || c.checks.certificateMismatches > 0 || c.checks.holdersWithoutCertificate > 0 || c.checks.holdersNotFicaVerified > 0) && (
                    <ul className="mt-3 space-y-1 text-xs text-amber-800">
                      {c.checks.overIssued && <li>More shares are held than the class authorises.</li>}
                      {!c.checks.ledgerBalanced && <li>{c.checks.ledgerDiscrepancies.length} holder(s) whose ledger does not equal their holding.</li>}
                      {c.checks.certificateMismatches > 0 && <li>{c.checks.certificateMismatches} holder(s) whose certificate shares differ from their holding.</li>}
                      {c.checks.holdersWithoutCertificate > 0 && <li>{c.checks.holdersWithoutCertificate} holder(s) with no valid certificate.</li>}
                      {c.checks.holdersNotFicaVerified > 0 && <li>{c.checks.holdersNotFicaVerified} holder(s) not FICA-verified.</li>}
                    </ul>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                      <tr>
                        <th className="px-3 py-2">Holder</th><th className="px-3 py-2">ID / address</th><th className="px-3 py-2 text-right">Shares</th><th className="px-3 py-2 text-right">% issued</th><th className="px-3 py-2">Certificate</th><th className="px-3 py-2">Entered</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.holders.map((h: any) => (
                        <tr key={h.investorId} className="border-t border-gray-100 align-top">
                          <td className="px-3 py-2">{h.name}<span className="block text-xs text-gray-400">{h.investorCode}{h.ficaVerified ? "" : " - not FICA verified"}</span></td>
                          <td className="px-3 py-2 text-xs text-gray-600">{h.idNumber ?? "-"}<span className="block text-gray-400">{h.address ?? "-"}</span></td>
                          <td className="px-3 py-2 text-right font-medium">{n(h.shares)}</td>
                          <td className="px-3 py-2 text-right">{h.percentOfIssued}%</td>
                          <td className="px-3 py-2 text-xs">{h.certificates.length ? h.certificates.map((x: any) => <span key={x.number} className={`block ${x.valid ? "" : "text-rose-600 line-through"}`}>{x.number}</span>) : <span className="text-amber-700">none</span>}</td>
                          <td className="px-3 py-2 text-xs">{fmtDate(h.dateEntered)}</td>
                        </tr>
                      ))}
                      {c.carryShares && (
                        <tr className="border-t border-gray-100 bg-amber-50/40">
                          <td className="px-3 py-2">{c.carryShares.holder}</td><td className="px-3 py-2 text-xs text-gray-400">-</td>
                          <td className="px-3 py-2 text-right font-medium">{n(c.carryShares.shares)}</td><td className="px-3 py-2 text-right">{c.carryShares.percentOfIssued}%</td><td className="px-3 py-2 text-xs text-gray-400">-</td><td className="px-3 py-2 text-xs">-</td>
                        </tr>
                      )}
                      {c.holders.length === 0 && <tr><td colSpan={6} className="px-3 py-8 text-center text-gray-400">No current holders.</td></tr>}
                    </tbody>
                  </table>
                </div>
                {c.formerHolders.length > 0 && (
                  <div className="border-t border-gray-100 px-4 py-3">
                    <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400">Former holders</p>
                    <ul className="space-y-0.5 text-xs text-gray-600">
                      {c.formerHolders.map((f: any) => <li key={f.investorId}>{f.name} ({f.investorCode}) - entered {fmtDate(f.dateEntered)}, ceased {fmtDate(f.dateCeased)}</li>)}
                    </ul>
                  </div>
                )}
              </div>
            ))}

            <div className="rounded-xl border border-gray-200 bg-white">
              <div className="border-b border-gray-100 px-4 py-3">
                <h2 className="font-semibold">Issues and transfers</h2>
                <p className="text-xs text-gray-400">Showing the latest {data.movementsShown} of {data.movementsTotal} entries.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                    <tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Holder</th><th className="px-3 py-2 text-right">Shares</th><th className="px-3 py-2 text-right">Price</th><th className="px-3 py-2 text-right">Balance after</th><th className="px-3 py-2">Reference</th></tr>
                  </thead>
                  <tbody>
                    {data.movements.map((m: any) => (
                      <tr key={m.id} className="border-t border-gray-100">
                        <td className="px-3 py-2 whitespace-nowrap">{fmtDate(m.date)}</td>
                        <td className="px-3 py-2 text-xs">{String(m.type).replace(/_/g, " ").toLowerCase()}</td>
                        <td className="px-3 py-2">{m.holder}<span className="block text-xs text-gray-400">{m.investorCode}</span></td>
                        <td className={`px-3 py-2 text-right font-medium ${m.shares < 0 ? "text-rose-600" : "text-emerald-700"}`}>{m.shares > 0 ? "+" : ""}{n(m.shares)}</td>
                        <td className="px-3 py-2 text-right">R{m.pricePerShare}</td>
                        <td className="px-3 py-2 text-right">{n(m.balanceAfter)}</td>
                        <td className="px-3 py-2 text-xs text-gray-500">{m.reference ?? "-"}</td>
                      </tr>
                    ))}
                    {data.movements.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-gray-400">No entries yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-gray-400">{label}</p>
      <p className="text-base font-semibold">{value}</p>
    </div>
  );
}
