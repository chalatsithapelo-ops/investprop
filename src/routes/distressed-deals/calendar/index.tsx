import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Loader2, MapPin, ArrowLeft, CalendarPlus, Download } from "lucide-react";
import { Navbar } from "~/components/Navbar";
import { useTRPC } from "~/trpc/react";
import { useAuthStore } from "~/stores/authStore";
import { STAGES, ZAR } from "~/components/distressed/DealWorkflow";

export const Route = createFileRoute("/distressed-deals/calendar/")({
  component: CalendarPage,
});

function startDate(a: any): Date {
  const d = new Date(a.auctionDate);
  const m = /(\d{1,2})[:h.](\d{2})/.exec(a.auctionTime ?? "");
  if (m) d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  else d.setHours(10, 0, 0, 0);
  return d;
}

const pad = (n: number) => String(n).padStart(2, "0");
const fmtLocal = (d: Date) =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
const fmtUtc = (d: Date) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;

function describe(a: any) {
  const where = [a.suburb, a.city].filter(Boolean).join(", ");
  return `${a.title} (${where}). Asking ${ZAR(a.askingPrice)}.${a.auctionVenue ? ` Venue: ${a.auctionVenue}.` : ""}${a.auctioneer ? ` Auctioneer: ${a.auctioneer}.` : ""} Check the conditions of sale before bidding.`;
}

function googleUrl(a: any) {
  const s = startDate(a);
  const e = new Date(s.getTime() + 2 * 3_600_000);
  const p = new URLSearchParams({
    action: "TEMPLATE",
    text: `Auction: ${a.title}`,
    dates: `${fmtLocal(s)}/${fmtLocal(e)}`,
    details: describe(a),
    location: a.auctionVenue ?? [a.suburb, a.city].filter(Boolean).join(", "),
    ctz: "Africa/Johannesburg",
  });
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

const icsEscape = (t: string) => t.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

function downloadIcs(list: any[]) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//InvestProp//Distressed Auctions//EN"];
  for (const a of list) {
    const s = startDate(a);
    const e = new Date(s.getTime() + 2 * 3_600_000);
    lines.push(
      "BEGIN:VEVENT",
      `UID:distressed-${a.id}@investprop.io`,
      `DTSTAMP:${fmtUtc(new Date())}`,
      `DTSTART:${fmtUtc(s)}`,
      `DTEND:${fmtUtc(e)}`,
      `SUMMARY:${icsEscape(`Auction: ${a.title}`)}`,
      `DESCRIPTION:${icsEscape(describe(a))}`,
      `LOCATION:${icsEscape(a.auctionVenue ?? [a.suburb, a.city].filter(Boolean).join(", "))}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  const url = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "investprop-auctions.ics";
  a.click();
  URL.revokeObjectURL(url);
}

function CalendarPage() {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const authToken = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user) as any;
  const hasHydrated = useAuthStore((s) => s._hasHydrated);

  useEffect(() => {
    if (!hasHydrated) return;
    if (!user || !authToken) navigate({ to: "/login" });
  }, [user, authToken, hasHydrated]);

  const q = useQuery({
    ...trpc.getDistressedAuctionCalendar.queryOptions({ authToken: authToken ?? "", days: 90 }),
    enabled: !!authToken,
    retry: false,
  });
  const auctions: any[] = (q.data as any)?.auctions ?? [];

  const byMonth = new Map<string, any[]>();
  for (const a of auctions) {
    const key = new Date(a.auctionDate).toLocaleDateString("en-ZA", { month: "long", year: "numeric" });
    byMonth.set(key, [...(byMonth.get(key) ?? []), a]);
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Navbar />
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <Link to="/distressed-deals/browse" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-teal-700">
          <ArrowLeft size={14} /> Back to deals
        </Link>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Auction calendar</h1>
            <p className="mt-1 text-sm text-gray-600">Auctions in the next 90 days. Check the date and venue with the auctioneer.</p>
          </div>
          {auctions.length > 0 && (
            <button
              onClick={() => downloadIcs(auctions)}
              className="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              <Download size={14} /> Download all (.ics)
            </button>
          )}
        </div>

        {q.isLoading ? (
          <div className="flex justify-center py-24 text-gray-500">
            <Loader2 className="animate-spin" size={28} />
          </div>
        ) : q.isError ? (
          <div className="mt-8 rounded-xl border border-dashed border-gray-300 bg-white py-16 text-center text-gray-500">
            {(q.error as any)?.message ?? "Could not load the calendar."}
          </div>
        ) : auctions.length === 0 ? (
          <div className="mt-8 rounded-xl border border-dashed border-gray-300 bg-white py-16 text-center text-gray-500">
            No dated auctions in the next 90 days.
          </div>
        ) : (
          [...byMonth.entries()].map(([month, list]) => (
            <div key={month} className="mt-6">
              <h2 className="text-sm font-bold uppercase tracking-wide text-gray-500">{month}</h2>
              <div className="mt-2 space-y-2">
                {list.map((a) => {
                  const d = new Date(a.auctionDate);
                  const stage = STAGES.find((s) => s.value === a.trackedStage)?.label;
                  return (
                    <div key={a.id} className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
                      <div className="w-14 shrink-0 rounded-lg bg-teal-50 py-1 text-center text-teal-700">
                        <div className="text-lg font-bold leading-none">{d.getDate()}</div>
                        <div className="text-[11px] uppercase">{d.toLocaleDateString("en-ZA", { weekday: "short" })}</div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="line-clamp-1 font-semibold text-gray-900">{a.title}</div>
                        <div className="flex items-center gap-1 text-xs text-gray-500">
                          <MapPin size={11} /> {[a.suburb, a.city].filter(Boolean).join(", ")}
                          {a.auctionTime ? ` · ${a.auctionTime}` : ""}
                          {a.auctionType ? ` · ${a.auctionType}` : ""}
                          {a.noReserve ? " · No reserve" : ""}
                        </div>
                        <div className="text-xs text-gray-600">
                          {ZAR(a.askingPrice)}
                          {a.aiGrade ? ` · Grade ${a.aiGrade}` : ""}
                          {stage ? ` · Tracking: ${stage}` : ""}
                        </div>
                      </div>
                      <a
                        href={googleUrl(a)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-teal-500/40 px-2.5 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50"
                      >
                        <CalendarPlus size={14} /> Add
                      </a>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
