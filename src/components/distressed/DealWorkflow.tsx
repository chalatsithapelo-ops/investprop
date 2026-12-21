import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bell, BellOff, Bookmark, Camera, Check, Loader2, Share2, Trash2, Briefcase } from "lucide-react";
import toast from "react-hot-toast";
import { useTRPC, useTRPCClient } from "~/trpc/react";

export const ZAR = (n: number) =>
  new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR", maximumFractionDigits: 0 }).format(n ?? 0);

export const STAGES = [
  { value: "INTERESTED", label: "Interested" },
  { value: "VIEWING", label: "Viewing" },
  { value: "DUE_DILIGENCE", label: "Due diligence" },
  { value: "BID_PLACED", label: "Bid placed" },
  { value: "WON", label: "Won" },
  { value: "LOST", label: "Lost" },
  { value: "PASSED", label: "Passed" },
] as const;

export interface BrowseFilters {
  province: string;
  propertyType: string;
  maxPrice: string;
  minDiscountPct: string;
  minAIGrade: string;
}

export function DistressedDisclaimer() {
  return (
    <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-snug text-amber-800">
      Grades, valuations and projections are automated research aids, not financial advice or a formal valuation.
      Comparables are other listings' asking prices, not deeds-office sale prices. Always inspect the property and
      read the conditions of sale before you bid.
    </p>
  );
}

export function SavedSearchesBar({
  authToken,
  filters,
  onApply,
}: {
  authToken: string;
  filters: BrowseFilters;
  onApply: (f: BrowseFilters) => void;
}) {
  const trpc = useTRPC();
  const trpcClient = useTRPCClient();
  const query = useQuery({ ...trpc.getMyDistressedSavedSearches.queryOptions({ authToken }), enabled: !!authToken });
  const searches: any[] = (query.data as any)?.searches ?? [];
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await trpcClient.saveDistressedSearch.mutate({
        authToken,
        name: name.trim(),
        provinces: filters.province === "all" ? [] : [filters.province],
        propertyTypes: filters.propertyType === "all" ? [] : [filters.propertyType],
        maxPrice: filters.maxPrice ? Number(filters.maxPrice) : null,
        minDiscountPct: filters.minDiscountPct ? Number(filters.minDiscountPct) : null,
        minAIGrade: (filters.minAIGrade || null) as any,
        alertsEnabled: true,
      });
      toast.success("Search saved. You'll get alerts for new matches.");
      setName("");
      setNaming(false);
      await query.refetch();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not save this search.");
    } finally {
      setBusy(false);
    }
  };

  const toggleAlerts = async (s: any) => {
    try {
      await trpcClient.saveDistressedSearch.mutate({
        authToken,
        id: s.id,
        name: s.name,
        provinces: s.provinces,
        cities: s.cities,
        propertyTypes: s.propertyTypes,
        maxPrice: s.maxPrice,
        minDiscountPct: s.minDiscountPct,
        minAIGrade: s.minAIGrade,
        channelEmail: s.channelEmail,
        channelPush: s.channelPush,
        alertsEnabled: !s.alertsEnabled,
      });
      await query.refetch();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not update alerts.");
    }
  };

  const remove = async (id: number) => {
    try {
      await trpcClient.deleteDistressedSearch.mutate({ authToken, id });
      await query.refetch();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not delete.");
    }
  };

  const apply = (s: any) =>
    onApply({
      province: s.provinces?.[0] ?? "all",
      propertyType: s.propertyTypes?.[0] ?? "all",
      maxPrice: s.maxPrice ? String(s.maxPrice) : "",
      minDiscountPct: s.minDiscountPct != null ? String(s.minDiscountPct) : "",
      minAIGrade: s.minAIGrade ?? "",
    });

  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      {searches.map((s) => (
        <span
          key={s.id}
          className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-white py-1 pl-3 pr-1 text-sm text-gray-700 shadow-sm"
        >
          <button onClick={() => apply(s)} className="font-medium hover:text-teal-700" title="Apply this search">
            {s.name}
          </button>
          <button
            onClick={() => toggleAlerts(s)}
            className={`rounded-full p-1 ${s.alertsEnabled ? "text-teal-600" : "text-gray-400"} hover:bg-gray-100`}
            title={s.alertsEnabled ? "Alerts on. Click to turn off" : "Alerts off. Click to turn on"}
          >
            {s.alertsEnabled ? <Bell size={14} /> : <BellOff size={14} />}
          </button>
          <button
            onClick={() => remove(s.id)}
            className="rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-red-600"
            title="Delete"
          >
            <Trash2 size={14} />
          </button>
        </span>
      ))}
      {naming ? (
        <span className="inline-flex items-center gap-1">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save()}
            maxLength={60}
            placeholder="Name this search"
            className="rounded-md border border-gray-300 px-2 py-1 text-sm"
          />
          <button
            onClick={save}
            disabled={busy || !name.trim()}
            className="inline-flex items-center gap-1 rounded-md bg-teal-600 px-2.5 py-1 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? <Loader2 className="animate-spin" size={14} /> : <Check size={14} />} Save
          </button>
          <button onClick={() => setNaming(false)} className="px-1 text-sm text-gray-500">
            Cancel
          </button>
        </span>
      ) : (
        <button
          onClick={() => setNaming(true)}
          className="inline-flex items-center gap-1 rounded-full border border-dashed border-teal-400 px-3 py-1 text-sm font-medium text-teal-700 hover:bg-teal-50"
        >
          <Bookmark size={14} /> Save this search and get alerts
        </button>
      )}
    </div>
  );
}

export function TrackDealPanel({ authToken, listing }: { authToken: string; listing: any }) {
  const trpc = useTRPC();
  const trpcClient = useTRPCClient();
  const q = useQuery({
    ...trpc.getMyDistressedTrackedDeal.queryOptions({ authToken, listingId: listing.id }),
    enabled: !!authToken,
  });
  const deal = (q.data as any)?.deal ?? null;
  const [stage, setStage] = useState("INTERESTED");
  const [notes, setNotes] = useState("");
  const [maxBid, setMaxBid] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!q.data) return;
    setStage(deal?.stage ?? "INTERESTED");
    setNotes(deal?.notes ?? "");
    setMaxBid(deal?.maxBid ? String(deal.maxBid) : "");
  }, [q.data]);

  const save = async () => {
    setBusy(true);
    try {
      await trpcClient.upsertDistressedTrackedDeal.mutate({
        authToken,
        listingId: listing.id,
        stage: stage as any,
        notes: notes.trim() ? notes.trim() : null,
        maxBid: maxBid ? Number(maxBid) : null,
      });
      toast.success(deal ? "Deal updated" : "Added to your deal tracker");
      await q.refetch();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  const untrack = async () => {
    setBusy(true);
    try {
      await trpcClient.removeDistressedTrackedDeal.mutate({ authToken, listingId: listing.id });
      toast.success("Removed from tracker");
      await q.refetch();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not remove.");
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    const where = [listing.suburb, listing.city].filter(Boolean).join(", ");
    const text = `${listing.title} (${where}) asking ${ZAR(listing.askingPrice)}${listing.aiGrade ? `, AI grade ${listing.aiGrade}` : ""}${listing.sourceUrl ? `\n${listing.sourceUrl}` : ""}`;
    try {
      if (navigator.share) await navigator.share({ title: listing.title, text });
      else {
        await navigator.clipboard.writeText(text);
        toast.success("Deal summary copied");
      }
    } catch {
      /* cancelled */
    }
  };

  return (
    <div className="mt-6 rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 font-semibold text-gray-900">
          <Briefcase size={16} className="text-teal-600" /> My deal tracker
        </h3>
        <button onClick={share} className="inline-flex items-center gap-1 text-sm font-medium text-gray-600 hover:text-teal-700">
          <Share2 size={14} /> Share
        </button>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium text-gray-600">
          Stage
          <select
            value={stage}
            onChange={(e) => setStage(e.target.value)}
            className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900"
          >
            {STAGES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-gray-600">
          My maximum bid (R)
          <input
            type="number"
            value={maxBid}
            onChange={(e) => setMaxBid(e.target.value)}
            placeholder="Your own ceiling"
            className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900"
          />
        </label>
      </div>
      <label className="mt-3 block text-xs font-medium text-gray-600">
        Notes
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          maxLength={4000}
          placeholder="Viewing times, contacts, repair quotes..."
          className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-900"
        />
      </label>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          onClick={save}
          disabled={busy}
          className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
        >
          {busy && <Loader2 className="animate-spin" size={14} />} {deal ? "Update" : "Track this deal"}
        </button>
        {deal && (
          <button onClick={untrack} disabled={busy} className="text-sm font-medium text-red-600 hover:underline">
            Remove
          </button>
        )}
        <Link to="/distressed-deals/tracker" className="ml-auto text-sm font-medium text-teal-700 hover:underline">
          Open tracker
        </Link>
      </div>
    </div>
  );
}

export function PhotoCheckPanel({ authToken, listing }: { authToken: string; listing: any }) {
  const trpcClient = useTRPCClient();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  if (!listing.imageUrl) return null;

  const run = async () => {
    setBusy(true);
    try {
      setResult(await trpcClient.assessSubscriberDistressedPhoto.mutate({ authToken, listingId: listing.id }));
    } catch (e: any) {
      toast.error(e?.message ?? "The photo check failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-6 rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 font-semibold text-gray-900">
          <Camera size={16} className="text-teal-600" /> Photo condition check
        </h3>
        {!result && (
          <button
            onClick={run}
            disabled={busy}
            className="inline-flex items-center gap-1 rounded-lg border border-teal-500/40 px-3 py-1.5 text-sm font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-60"
          >
            {busy && <Loader2 className="animate-spin" size={14} />} Check photo
          </button>
        )}
      </div>
      {!result && !busy && (
        <p className="mt-2 text-sm text-gray-500">
          AI looks at the listing photo and gives a rough condition score and renovation range.
        </p>
      )}
      {result && (
        <div className="mt-3 text-sm text-gray-700">
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-bold text-gray-800">
              {result.conditionScore}/10 · {result.conditionLabel}
            </span>
            {result.estimatedRenovationLow != null && (
              <span className="font-semibold text-gray-900">
                Est. renovation {ZAR(result.estimatedRenovationLow)} to {ZAR(result.estimatedRenovationHigh)}
              </span>
            )}
          </div>
          <p className="mt-2">{result.summary}</p>
          {Array.isArray(result.issues) && result.issues.length > 0 && (
            <ul className="mt-2 space-y-1">
              {result.issues.map((i: string, idx: number) => (
                <li key={idx}>• {i}</li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-[11px] leading-snug text-gray-400">{result.caveat}</p>
        </div>
      )}
    </div>
  );
}
