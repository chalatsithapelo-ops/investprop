import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Loader2, MapPin, Gavel, ArrowLeft } from "lucide-react";
import toast from "react-hot-toast";
import { Navbar } from "~/components/Navbar";
import { useTRPC, useTRPCClient } from "~/trpc/react";
import { useAuthStore } from "~/stores/authStore";
import { STAGES, ZAR } from "~/components/distressed/DealWorkflow";

export const Route = createFileRoute("/distressed-deals/tracker/")({
  component: TrackerPage,
});

function TrackerPage() {
  const trpc = useTRPC();
  const trpcClient = useTRPCClient();
  const navigate = useNavigate();
  const authToken = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user) as any;
  const hasHydrated = useAuthStore((s) => s._hasHydrated);

  useEffect(() => {
    if (!hasHydrated) return;
    if (!user || !authToken) navigate({ to: "/login" });
  }, [user, authToken, hasHydrated]);

  const q = useQuery({
    ...trpc.getMyDistressedTrackedDeals.queryOptions({ authToken: authToken ?? "" }),
    enabled: !!authToken,
    retry: false,
  });
  const deals: any[] = (q.data as any)?.deals ?? [];

  const move = async (listingId: number, stage: string) => {
    try {
      await trpcClient.upsertDistressedTrackedDeal.mutate({ authToken: authToken ?? "", listingId, stage: stage as any });
      await q.refetch();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not update.");
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <Navbar />
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <Link to="/distressed-deals/browse" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-teal-700">
          <ArrowLeft size={14} /> Back to deals
        </Link>
        <h1 className="mt-3 text-2xl font-bold text-gray-900">My deal tracker</h1>
        <p className="mt-1 text-sm text-gray-600">Your personal pipeline of distressed deals, from first look to bid.</p>

        {q.isLoading ? (
          <div className="flex justify-center py-24 text-gray-500">
            <Loader2 className="animate-spin" size={28} />
          </div>
        ) : q.isError ? (
          <div className="mt-8 rounded-xl border border-dashed border-gray-300 bg-white py-16 text-center text-gray-500">
            {(q.error as any)?.message ?? "Could not load your tracker."}
          </div>
        ) : deals.length === 0 ? (
          <div className="mt-8 rounded-xl border border-dashed border-gray-300 bg-white py-16 text-center text-gray-500">
            Nothing tracked yet. Open a deal and choose "Track this deal".
          </div>
        ) : (
          <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {STAGES.map((st) => {
              const col = deals.filter((d) => d.stage === st.value);
              return (
                <div key={st.value} className="rounded-xl bg-gray-100 p-3">
                  <div className="mb-2 flex items-center justify-between text-sm font-semibold text-gray-700">
                    {st.label}
                    <span className="rounded-full bg-white px-2 text-xs">{col.length}</span>
                  </div>
                  <div className="space-y-3">
                    {col.map((d) => (
                      <div key={d.id} className="rounded-lg border border-gray-200 bg-white p-3 shadow-sm">
                        <div className="flex items-start gap-2">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded bg-gray-100 text-gray-300">
                            {d.listing.imageUrl ? (
                              <img src={d.listing.imageUrl} alt="" className="h-full w-full object-cover" />
                            ) : (
                              <Gavel size={16} />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="line-clamp-2 text-sm font-semibold text-gray-900">{d.listing.title}</div>
                            <div className="flex items-center gap-1 text-xs text-gray-500">
                              <MapPin size={11} /> {[d.listing.suburb, d.listing.city].filter(Boolean).join(", ")}
                            </div>
                          </div>
                        </div>
                        <div className="mt-2 text-sm font-bold text-gray-900">{ZAR(d.listing.askingPrice)}</div>
                        {d.maxBid ? <div className="text-xs text-teal-700">My max bid {ZAR(d.maxBid)}</div> : null}
                        {d.listing.auctionDate ? (
                          <div className="text-xs text-gray-500">
                            Auction {new Date(d.listing.auctionDate).toLocaleDateString("en-ZA")}
                          </div>
                        ) : null}
                        {d.listing.status && d.listing.status !== "ACTIVE" && d.listing.status !== "WATCHED" ? (
                          <div className="text-xs font-medium text-red-600">Listing {d.listing.status.toLowerCase()}</div>
                        ) : null}
                        {d.notes ? <p className="mt-1 line-clamp-2 text-xs text-gray-500">{d.notes}</p> : null}
                        <select
                          value={d.stage}
                          onChange={(e) => move(d.listingId, e.target.value)}
                          className="mt-2 w-full rounded border border-gray-300 px-1.5 py-1 text-xs"
                        >
                          {STAGES.map((s) => (
                            <option key={s.value} value={s.value}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
