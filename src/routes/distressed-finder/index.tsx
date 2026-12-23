import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  Search, RefreshCw, Star, ExternalLink, MapPin, Calendar, Clock,
  Building2, Home, Filter, Plus, Trash2, Eye, Gavel, Landmark,
  TrendingDown, AlertTriangle, CheckCircle2, XCircle, Loader2,
  ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Banknote, Bed, Bath, Maximize,
  ShieldAlert, Globe, Lock, Zap, Heart, Download, Sparkles, Send, Layers, Scale,
} from 'lucide-react';
import { Navbar } from '~/components/Navbar';
import { ConfirmModal } from '~/components/ConfirmModal';
import { useTRPC } from '~/trpc/react';
import { useAuthStore } from '~/stores/authStore';
import toast from 'react-hot-toast';

export const Route = createFileRoute('/distressed-finder/')({
  component: DistressedFinderPage,
});

const SOURCE_LABELS: Record<string, string> = {
  // Tier 1: Verified working scrapers
  property24: 'Property24',
  private_property: 'Private Property',
  iol_property: 'IOL Property',
  myroof: 'MyRoof (Standard Bank)',
  // Tier 2: Auction houses & property sites
  in2assets: 'In2assets',
  aucor_property: 'Aucor Property',
  highstreet_auctions: 'High Street Auctions',
  broll: 'Broll Property Group',
  bidx1: 'BidX1 Auctions',
  auction_inc: 'Auction Inc',
  realnet: 'RealNet Property',
  // Added Dec 2026: bank repossessions + auction houses
  pp_bank_sales: 'Private Property Bank Sales',
  rawson_auctions: 'Rawson Auctions',
  prime_auctions: 'Prime Auctions',
  wh_auctions: 'WH Properties',
  // Tier 3: Sheriff (login)
  sheriffhq: 'SheriffHQ',
  sa_sheriff: 'SA Sheriff',
  // Tier 4: Student Accommodation (for-sale investment properties)
  student_accommodation: 'Student Accommodation',
  // Tier 5: Bank repo links (not scraped)
  fnb_repos: 'FNB Repos',
  absa_repos: 'ABSA Repos',
  standard_bank: 'Standard Bank',
  nedbank_pip: 'Nedbank PIP',
  capitec_repos: 'Capitec Bank',
  sa_home_loans: 'SA Home Loans',
  // Manual
  manual: 'Manual Entry',
};

const AUCTION_TYPE_LABELS: Record<string, string> = {
  SHERIFF: 'Sheriff / Court',
  BANK_REPO: 'Bank Repossession',
  LIQUIDATION: 'Liquidation',
  ONLINE: 'Online Auction',
  ONLINE_AUCTION: 'Online Auction',
  AUCTION: 'Live Auction',
  LIVE_AUCTION: 'Live Auction',
  SALE: 'For Sale',

  SOLD: 'Sold',
};

const GAUTENG_CITIES = [
  'All Cities', 'Johannesburg', 'Pretoria', 'Tshwane', 'Centurion', 'Midrand',
  'Sandton', 'Randburg', 'Roodepoort', 'Soweto', 'Benoni',
  'Boksburg', 'Germiston', 'Springs', 'Alberton', 'Vereeniging',
  'Vanderbijlpark', 'Krugersdorp', 'Kempton Park', 'Edenvale',
];

function DistressedFinderPage() {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const authToken = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const hasHydrated = useAuthStore((s) => s._hasHydrated);

  const role = (user as any)?.role ?? '';
  // Access: ops/admin only. Property owners don't need to see other people's distress data.
  const isManager = role === 'DEVELOPMENT_MANAGER' || role === 'PROJECT_MANAGER' || role === 'ADMIN';

  useEffect(() => {
    if (!hasHydrated) return;
    if (!user || !authToken) { navigate({ to: '/login' }); return; }
    // Only managers/admins can access the distressed finder
    if (!isManager) navigate({ to: '/dashboard' });
  }, [user, authToken, hasHydrated, isManager]);

  const [tab, setTab] = useState<'listings' | 'sources' | 'add'>('listings');
  const [showFilters, setShowFilters] = useState(false);
  const [view, setView] = useState<'list' | 'map'>('list');
  const [currentPage, setCurrentPage] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; title: string } | null>(null);
  const [comparablesTarget, setComparablesTarget] = useState<{ id: number; title: string } | null>(null);
  const [filters, setFilters] = useState({
    city: 'all',
    source: 'all',
    auctionType: 'all',
    propertyType: 'all',
    maxPrice: 450000,
    onlyUpcoming: false,
    onlyFavourited: false,
    sortBy: 'recommended' as string,
  });

  // Add form state
  const [addForm, setAddForm] = useState({
    title: '', source: 'manual', sourceUrl: '', address: '', suburb: '', city: 'Johannesburg',
    marketValue: '', askingPrice: '', bedrooms: '', bathrooms: '', erfSize: '', floorSize: '',
    auctionDate: '', auctionTime: '', auctionVenue: '', auctionType: '', auctioneer: '', notes: '',
  });

  const listingsQuery = useQuery({
    ...trpc.getDistressedListings.queryOptions({
      authToken: authToken ?? '',
      maxPrice: filters.maxPrice,
      city: filters.city === 'all' ? undefined : filters.city,
      source: filters.source === 'all' ? undefined : filters.source,
      auctionType: filters.auctionType === 'all' ? undefined : filters.auctionType,
      onlyUpcoming: filters.onlyUpcoming || undefined,
      onlyFavourited: filters.onlyFavourited || undefined,
      sortBy: filters.sortBy as any,
      propertyType: filters.propertyType === 'all' ? undefined : filters.propertyType,
      page: currentPage,
      limit: 20,
    }),
    enabled: !!authToken,
    refetchInterval: 5 * 60 * 1000, // Auto-refresh every 5 minutes
    placeholderData: keepPreviousData,
  });

  // If a query returns UNAUTHORIZED and refresh fails, force logout & redirect
  useEffect(() => {
    if (listingsQuery.error) {
      const msg = (listingsQuery.error as any)?.message ?? '';
      if (msg.includes('UNAUTHORIZED') || msg.includes('expired') || msg.includes('Invalid')) {
        useAuthStore.getState().logout();
        navigate({ to: '/login' });
      }
    }
  }, [listingsQuery.error]);

  const sourcesQuery = useQuery({
    ...trpc.getDistressedSources.queryOptions({ authToken: authToken ?? '' }),
    enabled: !!authToken && tab === 'sources',
  });
  const healthQuery = useQuery({
    ...trpc.getDistressedSourceHealth.queryOptions({ authToken: authToken ?? '' }),
    enabled: !!authToken && tab === 'sources',
    retry: false,
  });
  const healthBySource = new Map<string, any>(((healthQuery.data as any)?.sources ?? []).map((h: any) => [h.source, h]));
  const healthSummary = (healthQuery.data as any)?.summary as { healthy: number; degraded: number; down: number } | undefined;

  const scrapeMutation = useMutation(
    trpc.triggerDistressedScrape.mutationOptions({
      onSuccess: (data: any) => {
        toast.success(`Scan complete: ${data.totalFound} found, ${data.totalNew} new listings`);
        qc.invalidateQueries({ queryKey: trpc.getDistressedListings.queryKey() });
        qc.invalidateQueries({ queryKey: trpc.getDistressedSources.queryKey() });
      },
      onError: (e: any) => toast.error(e.message ?? 'Scan failed'),
    })
  );

  const favMutation = useMutation(
    trpc.toggleDistressedFavourite.mutationOptions({
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: trpc.getDistressedListings.queryKey() });
      },
    })
  );

  const addMutation = useMutation(
    trpc.addDistressedListing.mutationOptions({
      onSuccess: () => {
        toast.success('Listing added');
        qc.invalidateQueries({ queryKey: trpc.getDistressedListings.queryKey() });
        setTab('listings');
        setAddForm({ title: '', source: 'manual', sourceUrl: '', address: '', suburb: '', city: 'Johannesburg', marketValue: '', askingPrice: '', bedrooms: '', bathrooms: '', erfSize: '', floorSize: '', auctionDate: '', auctionTime: '', auctionVenue: '', auctionType: '', auctioneer: '', notes: '' });
      },
      onError: (e: any) => toast.error(e.message),
    })
  );

  const deleteMutation = useMutation(
    trpc.deleteDistressedListing.mutationOptions({
      onSuccess: () => {
        toast.success('Listing removed');
        qc.invalidateQueries({ queryKey: trpc.getDistressedListings.queryKey() });
      },
    })
  );

  const screenMutation = useMutation(
    trpc.screenDistressedListing.mutationOptions({
      onSuccess: (data: any) => {
        toast.success(`AI grade: ${data.grade} (risk ${data.riskScore}/100)`);
        qc.invalidateQueries({ queryKey: trpc.getDistressedListings.queryKey() });
      },
      onError: (e: any) => toast.error(e.message ?? 'AI screen failed'),
    })
  );

  const screenBatchMutation = useMutation(
    trpc.screenDistressedBatch.mutationOptions({
      onSuccess: (data: any) => {
        toast.success(`Screened ${data.screened} listing(s) (${data.failed} failed)`);
        qc.invalidateQueries({ queryKey: trpc.getDistressedListings.queryKey() });
      },
      onError: (e: any) => toast.error(e.message ?? 'Batch screen failed'),
    })
  );

  const dedupMutation = useMutation(
    trpc.runDistressedDedup.mutationOptions({
      onSuccess: (data: any) => {
        toast.success(`Dedup: ${data.groupsFound} group(s) covering ${data.listingsGrouped} listing(s)`);
        qc.invalidateQueries({ queryKey: trpc.getDistressedListings.queryKey() });
      },
    })
  );

  const remindersMutation = useMutation(
    trpc.runDistressedReminders.mutationOptions({
      onSuccess: (data: any) => {
        toast.success(`Sent ${data.auctionReminders} auction reminder(s), ${data.priceDropAlerts} price-drop alert(s)`);
      },
    })
  );

  const promoteMutation = useMutation(
    trpc.promoteDistressedToProperty.mutationOptions({
      onSuccess: (data: any) => {
        toast.success(`Promoted to pipeline as property #${data.propertyId}: ${data.title}`);
        qc.invalidateQueries({ queryKey: trpc.getDistressedListings.queryKey() });
        navigate({ to: `/properties/${data.propertyId}` as any });
      },
      onError: (e: any) => toast.error(e.message ?? 'Promote failed'),
    })
  );

  if (!user || !authToken) {
    return (
      <div className="min-h-screen bg-white">
        <Navbar />
        <div className="flex items-center justify-center py-32">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-gold-500 border-r-transparent" />
        </div>
      </div>
    );
  }

  const data = listingsQuery.data as any;
  const listings = (data?.listings ?? []) as any[];
  const stats = data?.stats ?? {};
  const totalCount = data?.totalCount ?? 0;
  const totalPages = data?.totalPages ?? 1;
  const hasMore = data?.hasMore ?? false;
  const sources = (sourcesQuery.data ?? []) as any[];

  const fmt = (n: number) => `R${(n ?? 0).toLocaleString('en-ZA', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

  return (
    <div className="min-h-screen bg-navy-950">
      <Navbar />
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-gradient-to-br from-gold-500/15 to-gold-600/10 p-3 ring-1 ring-gold-500/20">
              <Zap className="text-gold-600" size={28} />
            </div>
            <div>
              <h1 className="text-3xl font-bold text-gray-900">Distressed Property Finder</h1>
              <p className="text-navy-400">Scans 14+ SA property &amp; auction sites &middot; Filter by area, type and price cap &middot; Current cap: <span className="font-semibold text-gold-600">R{filters.maxPrice.toLocaleString('en-ZA')}</span></p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => scrapeMutation.mutate({ authToken: authToken ?? '' })}
              disabled={scrapeMutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-gold-500 to-gold-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-gold-500/15 transition hover:shadow-gold-500/30 disabled:opacity-50"
            >
              {scrapeMutation.isPending ? (
                <><Loader2 size={16} className="animate-spin" /> Scanning 14 sites...</>
              ) : (
                <><RefreshCw size={16} /> Scan All Sites Now</>
              )}
            </button>
            <button
              onClick={() => screenBatchMutation.mutate({ authToken: authToken ?? '', limit: 20 })}
              disabled={screenBatchMutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg border border-gold-500/40 bg-gold-50 px-4 py-2.5 text-sm font-semibold text-gold-700 hover:bg-gold-100 disabled:opacity-50"
              title="Run AI screen on next 20 unrated listings"
            >
              {screenBatchMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
              AI Screen Batch
            </button>
            <button
              onClick={() => dedupMutation.mutate({ authToken: authToken ?? '' })}
              disabled={dedupMutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg border border-navy-700/50 bg-navy-800/40 px-3 py-2.5 text-sm text-navy-300 hover:bg-navy-800 hover:text-gray-900 transition disabled:opacity-50"
              title="Merge same property listed on multiple sources"
            >
              {dedupMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Layers size={14} />}
              Dedup
            </button>
            <button
              onClick={() => remindersMutation.mutate({ authToken: authToken ?? '' })}
              disabled={remindersMutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg border border-navy-700/50 bg-navy-800/40 px-3 py-2.5 text-sm text-navy-300 hover:bg-navy-800 hover:text-gray-900 transition disabled:opacity-50"
              title="Send auction-date reminders + price-drop alerts now"
            >
              {remindersMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              Reminders
            </button>
            <button
              onClick={() => {
                if (!listings.length) { toast.error('Nothing to export'); return; }
                const header = ['Title','Source','City','Suburb','Property Type','Asking Price','Market Value','Discount %','AI Grade','AI Risk','Auction Date','Source URL'];
                const lines = [header.join(',')];
                listings.forEach((l: any) => {
                  const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
                  lines.push([
                    esc(l.title), esc(l.source), esc(l.city), esc(l.suburb), esc(l.propertyType),
                    l.askingPrice ?? 0, l.marketValue ?? '', l.discount ? l.discount.toFixed(1) : '',
                    l.aiGrade ?? '', l.aiRiskScore ?? '',
                    l.auctionDate ? new Date(l.auctionDate).toISOString().slice(0,10) : '',
                    esc(l.sourceUrl ?? ''),
                  ].join(','));
                });
                const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `distressed-listings-${new Date().toISOString().slice(0,10)}.csv`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-navy-700/50 bg-navy-800/40 px-3 py-2.5 text-sm text-navy-300 hover:bg-navy-800 hover:text-gray-900 transition"
            >
              <Download size={14} /> CSV
            </button>
            <button
              onClick={() => setTab('add')}
              className="inline-flex items-center gap-2 rounded-lg border border-navy-700/50 bg-navy-800/40 px-3 py-2.5 text-sm text-navy-300 hover:bg-navy-800 hover:text-gray-900 transition"
            >
              <Plus size={14} /> Add
            </button>
          </div>
        </div>

        {/* Stats Bar */}
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-xl border border-navy-800/40 bg-navy-900/60 p-4">
            <div className="flex items-center gap-2 text-gold-600"><Search size={16} /><span className="text-xs uppercase tracking-wide">Active Listings</span></div>
            <p className="mt-1 text-2xl font-bold text-gray-900">{stats.totalActive ?? 0}</p>
          </div>
          <div className="rounded-xl border border-navy-800/40 bg-navy-900/60 p-4">
            <div className="flex items-center gap-2 text-gold-600"><Star size={16} /><span className="text-xs uppercase tracking-wide">Watchlist</span></div>
            <p className="mt-1 text-2xl font-bold text-gray-900">{stats.totalWatched ?? 0}</p>
          </div>
          <div className="rounded-xl border border-navy-800/40 bg-navy-900/60 p-4">
            <div className="flex items-center gap-2 text-gold-600"><Gavel size={16} /><span className="text-xs uppercase tracking-wide">Upcoming Auctions</span></div>
            <p className="mt-1 text-2xl font-bold text-gray-900">{stats.upcomingAuctions ?? 0}</p>
          </div>
          <div className="rounded-xl border border-navy-800/40 bg-navy-900/60 p-4">
            <div className="flex items-center gap-2 text-emerald-600"><TrendingDown size={16} /><span className="text-xs uppercase tracking-wide">Cheapest</span></div>
            <p className="mt-1 text-2xl font-bold text-gray-900">{stats.cheapest ? fmt(stats.cheapest) : 'N/A'}</p>
          </div>
          <div className="rounded-xl border border-navy-800/40 bg-navy-900/60 p-4">
            <div className="flex items-center gap-2 text-navy-400"><Banknote size={16} /><span className="text-xs uppercase tracking-wide">Avg Price</span></div>
            <p className="mt-1 text-2xl font-bold text-gray-900">{stats.avgPrice ? fmt(stats.avgPrice) : 'N/A'}</p>
          </div>
        </div>

        {/* Tabs */}
        <div className="mb-6 flex gap-1 rounded-xl bg-navy-900/50 p-1">
          {[
            { key: 'listings', label: 'Property Listings', icon: Home },
            { key: 'sources', label: 'Data Sources', icon: Globe },
            { key: 'add', label: 'Add Manual', icon: Plus },
          ].map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key as any)}
              className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition ${
                tab === t.key ? 'bg-gold-500 text-white shadow' : 'text-gray-500 hover:text-gold-600'
              }`}
            >
              <t.icon size={16} /> {t.label}
            </button>
          ))}
        </div>

        {/* ═══ LISTINGS TAB ═══ */}
        {tab === 'listings' && (
          <>
            {/* Filter bar */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <button
                onClick={() => setShowFilters(!showFilters)}
                className="inline-flex items-center gap-2 rounded-lg border border-navy-700 bg-navy-800/50 px-4 py-2 text-sm text-gray-600 hover:text-gray-900"
              >
                <Filter size={16} /> Filters {showFilters ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
              {/* View toggle: list vs map (geo-clustered) */}
              <div className="inline-flex rounded-lg border border-navy-700 bg-navy-800/50 p-0.5">
                <button
                  type="button"
                  onClick={() => setView('list')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${view === 'list' ? 'bg-gold-500 text-navy-950' : 'text-gray-500 hover:text-gray-700'}`}
                >
                  List
                </button>
                <button
                  type="button"
                  onClick={() => setView('map')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${view === 'map' ? 'bg-gold-500 text-navy-950' : 'text-gray-500 hover:text-gray-700'}`}
                >
                  Map
                </button>
              </div>
            </div>

            {showFilters && (
              <div className="mb-6 grid grid-cols-2 gap-3 rounded-xl border border-navy-800/50 bg-navy-900/50 p-4 sm:grid-cols-3 lg:grid-cols-7">
                <div>
                  <label className="mb-1 block text-xs text-gray-500">City</label>
                  <select value={filters.city} onChange={(e) => { setFilters({ ...filters, city: e.target.value }); setCurrentPage(1); }} className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2 text-sm text-gray-900">
                    <option value="all">All Cities</option>
                    {GAUTENG_CITIES.slice(1).map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-gray-500">Source</label>
                  <select value={filters.source} onChange={(e) => { setFilters({ ...filters, source: e.target.value }); setCurrentPage(1); }} className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2 text-sm text-gray-900">
                    <option value="all">All Sources</option>
                    {Object.entries(SOURCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-gray-500">Auction Type</label>
                  <select value={filters.auctionType} onChange={(e) => { setFilters({ ...filters, auctionType: e.target.value }); setCurrentPage(1); }} className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2 text-sm text-gray-900">
                    <option value="all">All Types</option>
                    {Object.entries(AUCTION_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-gray-500">Property Type</label>
                  <select value={filters.propertyType} onChange={(e) => { setFilters({ ...filters, propertyType: e.target.value }); setCurrentPage(1); }} className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2 text-sm text-gray-900">
                    <option value="all">All Types</option>
                    <option value="HOUSE">Houses (All)</option>
                    <option value="HOUSE_STANDALONE">Standalone Houses</option>
                    <option value="HOUSE_APARTMENT">Apartments / Flats / Townhouses</option>
                    <option value="STUDENT">Student Accommodation</option>
                    <option value="OFFICE">Office / Commercial</option>
                    <option value="INDUSTRIAL">Industrial</option>
                    <option value="VACANT LAND">Vacant Land</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-gray-500">Max Price</label>
                  <input type="number" value={filters.maxPrice} onChange={(e) => { setFilters({ ...filters, maxPrice: Number(e.target.value) || 450000 }); setCurrentPage(1); }} className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2 text-sm text-gray-900" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-gray-500">Sort By</label>
                  <select value={filters.sortBy} onChange={(e) => { setFilters({ ...filters, sortBy: e.target.value }); setCurrentPage(1); }} className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2 text-sm text-gray-900">
                    <option value="recommended">⭐ Recommended</option>
                    <option value="ai_grade">🧠 AI Grade (A → E)</option>
                    <option value="newest">Newest First</option>
                    <option value="price_asc">Price: Low to High</option>
                    <option value="price_desc">Price: High to Low</option>
                    <option value="date_asc">Auction Date: Soonest</option>
                    <option value="discount">Biggest Discount</option>
                  </select>
                </div>
                <div className="flex flex-col gap-2 pt-5">
                  <label className="inline-flex items-center gap-2 text-xs text-gray-500">
                    <input type="checkbox" checked={filters.onlyUpcoming} onChange={(e) => { setFilters({ ...filters, onlyUpcoming: e.target.checked }); setCurrentPage(1); }} className="rounded border-navy-600 bg-navy-800" />
                    Upcoming auctions only
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-gray-500">
                    <input type="checkbox" checked={filters.onlyFavourited} onChange={(e) => { setFilters({ ...filters, onlyFavourited: e.target.checked }); setCurrentPage(1); }} className="rounded border-navy-600 bg-navy-800" />
                    Watchlist only
                  </label>
                </div>
              </div>
            )}

            {/* Results */}
            {listingsQuery.isLoading ? (
              <div className="flex justify-center py-16"><div className="h-10 w-10 animate-spin rounded-full border-4 border-gold-500 border-r-transparent" /></div>
            ) : listings.length === 0 ? (
              <div className="rounded-xl border border-navy-800/50 bg-navy-900/50 p-16 text-center">
                <Search className="mx-auto mb-4 text-gray-600" size={48} />
                <h3 className="text-xl font-semibold text-gray-900">No Distressed Properties Found</h3>
                <p className="mt-2 text-gray-500">Click "Scan All Sites Now" to search SA property websites for distressed listings, or add listings manually.</p>
              </div>
            ) : view === 'map' ? (
              <DistressedMapView listings={listings} />
            ) : (
              <div className="space-y-3">
                {/* Results count bar */}
                <div className="flex items-center justify-between rounded-lg border border-navy-800/50 bg-navy-900/30 px-4 py-2.5">
                  <p className="text-sm text-gray-500">
                    Showing <span className="font-semibold text-gray-900">{listings.length}</span> of <span className="font-semibold text-gray-900">{totalCount}</span> properties
                    {totalPages > 1 && <> &middot; Page <span className="font-semibold text-gray-900">{currentPage}</span> of <span className="font-semibold text-gray-900">{totalPages}</span></>}
                  </p>
                  {listingsQuery.isFetching && !listingsQuery.isLoading && (
                    <Loader2 size={14} className="animate-spin text-gold-600" />
                  )}
                </div>
                {listings.map((listing: any) => {
                  const daysUntilAuction = listing.auctionDate
                    ? Math.ceil((new Date(listing.auctionDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
                    : null;
                  const isUpcoming = daysUntilAuction !== null && daysUntilAuction >= 0;
                  const isUrgent = daysUntilAuction !== null && daysUntilAuction <= 7 && daysUntilAuction >= 0;

                  return (
                    <div
                      key={listing.id}
                      className={`group relative overflow-hidden rounded-xl border transition-all hover:border-gold-300 ${
                        isUrgent
                          ? 'border-red-200 bg-red-950/10'
                          : listing.isFavourited
                            ? 'border-gold-300 bg-gold-950/10'
                            : 'border-navy-800/50 bg-navy-900/50'
                      }`}
                    >
                      <div className="flex flex-col lg:flex-row">
                        {/* Image / Placeholder */}
                        <div className="relative w-full flex-shrink-0 lg:w-48">
                          {listing.imageUrl ? (
                            <img src={listing.imageUrl} alt={listing.title} className="h-48 w-full object-cover lg:h-full" />
                          ) : (
                            <div className="flex h-48 w-full items-center justify-center bg-navy-800/50 lg:h-full">
                              <Home className="text-gray-700" size={40} />
                            </div>
                          )}
                          {/* Source badge */}
                          <div className="absolute left-2 top-2 rounded-md bg-black/70 px-2 py-0.5 text-xs font-medium text-gray-900 backdrop-blur">
                            {SOURCE_LABELS[listing.source] ?? listing.source}
                          </div>
                          {isUrgent && (
                            <div className="absolute right-2 top-2 flex items-center gap-1 rounded-md bg-red-500 px-2 py-0.5 text-xs font-bold text-white">
                              <AlertTriangle size={12} /> {daysUntilAuction === 0 ? 'TODAY' : `${daysUntilAuction}d left`}
                            </div>
                          )}
                          {listing.noReserve && (
                            <div className="absolute left-2 bottom-2 rounded-md bg-emerald-600 px-2 py-0.5 text-xs font-bold text-white uppercase tracking-wide">
                              No Reserve
                            </div>
                          )}
                          {listing.aiGrade && (
                            <div
                              className={`absolute right-2 ${isUrgent ? 'top-10' : 'top-2'} rounded-md px-2 py-0.5 text-xs font-bold text-white shadow ${
                                listing.aiGrade === 'A' ? 'bg-emerald-600' :
                                listing.aiGrade === 'B' ? 'bg-lime-600' :
                                listing.aiGrade === 'C' ? 'bg-amber-500' :
                                listing.aiGrade === 'D' ? 'bg-orange-600' :
                                'bg-red-600'
                              }`}
                              title={`AI grade ${listing.aiGrade} — risk ${listing.aiRiskScore ?? '?'}/100`}
                            >
                              AI {listing.aiGrade}
                            </div>
                          )}
                          {listing.dedupCount > 1 && (
                            <div className="absolute right-2 bottom-2 rounded-md bg-blue-600 px-2 py-0.5 text-xs font-bold text-white">
                              On {listing.dedupCount} sites
                            </div>
                          )}
                        </div>

                        {/* Content */}
                        <div className="flex flex-1 flex-col p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <h3 className="text-lg font-semibold text-gray-900 truncate">{listing.title}</h3>
                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-500">
                                <span className="inline-flex items-center gap-1"><MapPin size={13} /> {listing.suburb ? `${listing.suburb}, ` : ''}{listing.city}</span>
                                {listing.address && <span className="text-gray-600">&middot; {listing.address}</span>}
                              </div>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => screenMutation.mutate({ authToken: authToken ?? '', listingId: listing.id, force: !!listing.aiGrade })}
                                disabled={screenMutation.isPending}
                                className="rounded-lg p-2 text-gold-600 hover:text-gold-500 disabled:opacity-50"
                                title={listing.aiGrade ? 'Re-screen with AI' : 'Screen with AI'}
                              >
                                {screenMutation.isPending && screenMutation.variables?.listingId === listing.id
                                  ? <Loader2 size={18} className="animate-spin" />
                                  : <Sparkles size={18} />}
                              </button>
                              <button
                                onClick={() => favMutation.mutate({ authToken: authToken ?? '', listingId: listing.id })}
                                className={`rounded-lg p-2 transition ${listing.isFavourited ? 'text-gold-600 hover:text-gold-500' : 'text-gray-600 hover:text-gold-600'}`}
                                title={listing.isFavourited ? 'Remove from watchlist' : 'Add to watchlist'}
                              >
                                <Heart size={18} fill={listing.isFavourited ? 'currentColor' : 'none'} />
                              </button>
                              {listing.sourceUrl && (
                                <a href={listing.sourceUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg p-2 text-gray-600 hover:text-blue-600" title="View original listing">
                                  <ExternalLink size={18} />
                                </a>
                              )}
                              {!listing.convertedToPropertyId && role !== 'PROJECT_MANAGER' && (
                                <button
                                  onClick={() => {
                                    if (confirm(`Promote "${listing.title}" to the pipeline as a new property?`)) {
                                      promoteMutation.mutate({ authToken: authToken ?? '', listingId: listing.id });
                                    }
                                  }}
                                  disabled={promoteMutation.isPending}
                                  className="rounded-lg p-2 text-emerald-600 hover:text-emerald-500 disabled:opacity-50"
                                  title="Promote to pipeline (create property)"
                                >
                                  <Send size={18} />
                                </button>
                              )}
                              <button
                                onClick={() => setComparablesTarget({ id: listing.id, title: listing.title })}
                                className="rounded-lg p-2 text-gray-600 hover:text-blue-600"
                                title="View comparable listings nearby"
                              >
                                <Scale size={18} />
                              </button>
                              <button
                                onClick={() => setDeleteTarget({ id: listing.id, title: listing.title })}
                                className="rounded-lg p-2 text-gray-700 hover:text-red-600"
                                title="Delete"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </div>

                          {/* Price & Details Row */}
                          <div className="mt-3 flex flex-wrap items-end gap-4">
                            <div>
                              <p className="text-xs text-gray-500 uppercase">Asking Price</p>
                              <p className="text-2xl font-bold text-emerald-600">{fmt(listing.askingPrice)}</p>
                            </div>
                            {listing.marketValue && (
                              <div>
                                <p className="text-xs text-gray-500 uppercase">Market Value</p>
                                <p className="text-lg font-semibold text-gray-500 line-through">{fmt(listing.marketValue)}</p>
                              </div>
                            )}
                            {listing.discount && (
                              <div className="rounded-lg bg-emerald-50 px-3 py-1">
                                <p className="text-sm font-bold text-emerald-600">{listing.discount.toFixed(0)}% below market</p>
                              </div>
                            )}
                            {typeof listing.firstAskingPrice === 'number' && listing.firstAskingPrice > listing.askingPrice && (
                              <div className="rounded-lg bg-blue-50 px-3 py-1">
                                <p className="text-xs font-semibold text-blue-700">
                                  ↓ Dropped from R{Number(listing.firstAskingPrice).toLocaleString('en-ZA')}
                                </p>
                              </div>
                            )}
                            {listing.convertedToPropertyId && (
                              <div className="rounded-lg bg-violet-50 px-3 py-1">
                                <p className="text-xs font-semibold text-violet-700">Promoted → #{listing.convertedToPropertyId}</p>
                              </div>
                            )}

                            {/* Property details */}
                            <div className="flex items-center gap-3 text-sm text-gray-500">
                              {listing.bedrooms && <span className="inline-flex items-center gap-1"><Bed size={14} /> {listing.bedrooms} bed</span>}
                              {listing.bathrooms && <span className="inline-flex items-center gap-1"><Bath size={14} /> {listing.bathrooms} bath</span>}
                              {listing.floorSize && <span className="inline-flex items-center gap-1"><Maximize size={14} /> {listing.floorSize}m&sup2;</span>}
                            </div>
                          </div>

                          {/* Auction Info */}
                          {(listing.auctionDate || listing.auctionVenue || listing.auctionType) && (
                            <div className="mt-3 flex flex-wrap gap-3 rounded-lg border border-navy-800/50 bg-navy-950/50 p-3">
                              {listing.auctionType && (
                                <span className="inline-flex items-center gap-1.5 text-sm text-gray-600">
                                  <Gavel size={14} className="text-gold-600" />
                                  {AUCTION_TYPE_LABELS[listing.auctionType] ?? listing.auctionType}
                                </span>
                              )}
                              {listing.auctionDate && (
                                <span className={`inline-flex items-center gap-1.5 text-sm ${isUrgent ? 'font-semibold text-red-600' : 'text-gray-600'}`}>
                                  <Calendar size={14} className={isUrgent ? 'text-red-600' : 'text-gold-600'} />
                                  {new Date(listing.auctionDate).toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}
                                </span>
                              )}
                              {listing.auctionTime && (
                                <span className="inline-flex items-center gap-1.5 text-sm text-gray-600">
                                  <Clock size={14} className="text-gold-600" /> {listing.auctionTime}
                                </span>
                              )}
                              {listing.auctionVenue && (
                                <span className="inline-flex items-center gap-1.5 text-sm text-gray-600">
                                  <MapPin size={14} className="text-gold-600" /> {listing.auctionVenue}
                                </span>
                              )}
                              {listing.auctioneer && (
                                <span className="inline-flex items-center gap-1.5 text-sm text-gray-500">
                                  <Landmark size={14} /> {listing.auctioneer}
                                </span>
                              )}
                              {listing.caseNumber && (
                                <span className="inline-flex items-center gap-1.5 text-sm text-gray-500">
                                  Case: {listing.caseNumber}
                                </span>
                              )}
                              {listing.courtDivision && (
                                <span className="inline-flex items-center gap-1.5 text-sm text-gray-500">
                                  {listing.courtDivision}
                                </span>
                              )}
                            </div>
                          )}

                          {/* Notes */}
                          {listing.notes && (
                            <p className="mt-2 text-sm text-gray-500 italic">{listing.notes}</p>
                          )}
                          {listing.aiSummary && (
                            <div className="mt-3 rounded-lg border border-gold-200 bg-gold-50/50 px-3 py-2">
                              <p className="text-xs font-semibold uppercase tracking-wide text-gold-700 mb-1 flex items-center gap-1">
                                <Sparkles size={12} /> AI Summary
                              </p>
                              <p className="text-sm text-gray-700">{listing.aiSummary}</p>
                              {listing.aiUnderwriting?.redFlags?.length > 0 && (
                                <p className="mt-1 text-xs text-red-700">
                                  <strong>Red flags:</strong> {listing.aiUnderwriting.redFlags.join('; ')}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {/* Pagination Controls */}
                {totalPages > 1 && (
                  <div className="flex items-center justify-between rounded-xl border border-navy-800/50 bg-navy-900/50 p-4">
                    <button
                      onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                      disabled={currentPage <= 1}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-navy-700 bg-navy-800/50 px-4 py-2 text-sm font-medium text-gray-600 transition hover:bg-navy-800 hover:text-gray-900 disabled:opacity-30 disabled:hover:bg-navy-800/50 disabled:hover:text-gray-600"
                    >
                      <ChevronLeft size={14} /> Previous
                    </button>

                    <div className="flex items-center gap-1">
                      {/* Generate page numbers with ellipsis */}
                      {(() => {
                        const pages: (number | string)[] = [];
                        if (totalPages <= 7) {
                          for (let i = 1; i <= totalPages; i++) pages.push(i);
                        } else {
                          pages.push(1);
                          if (currentPage > 3) pages.push('...');
                          for (let i = Math.max(2, currentPage - 1); i <= Math.min(totalPages - 1, currentPage + 1); i++) {
                            pages.push(i);
                          }
                          if (currentPage < totalPages - 2) pages.push('...');
                          pages.push(totalPages);
                        }
                        return pages.map((p, idx) =>
                          typeof p === 'string' ? (
                            <span key={`ellipsis-${idx}`} className="px-2 text-gray-600">...</span>
                          ) : (
                            <button
                              key={p}
                              onClick={() => setCurrentPage(p)}
                              className={`min-w-[36px] rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                                p === currentPage
                                  ? 'bg-gold-500 text-white shadow'
                                  : 'text-gray-500 hover:bg-navy-800 hover:text-gray-900'
                              }`}
                            >
                              {p}
                            </button>
                          )
                        );
                      })()}
                    </div>

                    <button
                      onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                      disabled={currentPage >= totalPages}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-navy-700 bg-navy-800/50 px-4 py-2 text-sm font-medium text-gray-600 transition hover:bg-navy-800 hover:text-gray-900 disabled:opacity-30 disabled:hover:bg-navy-800/50 disabled:hover:text-gray-600"
                    >
                      Next <ChevronRight size={14} />
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* ═══ SOURCES TAB ═══ */}
        {tab === 'sources' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-navy-800/50 bg-navy-900/50 p-6">
              <h2 className="mb-2 text-lg font-semibold text-gray-900">Data Sources</h2>
              {healthSummary && (
                <div className="mb-3 flex flex-wrap gap-2 text-xs font-semibold">
                  <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-emerald-700">{healthSummary.healthy} healthy</span>
                  <span className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-700">{healthSummary.degraded} degraded</span>
                  <span className="rounded-full bg-red-100 px-2.5 py-1 text-red-700">{healthSummary.down} down</span>
                </div>
              )}
              <p className="mb-4 text-sm text-gray-500">
                The scraper checks these South African property &amp; accommodation websites automatically.
                Sites marked with <Lock size={12} className="inline text-gold-600" /> require login credentials to access full listings.
              </p>

              <div className="space-y-3">
                {sources.map((s: any) => (
                  <div key={s.id} className="flex items-center justify-between rounded-lg border border-navy-800/50 bg-navy-800/20 p-4">
                    <div className="flex items-center gap-3">
                      <div className={`rounded-lg p-2 ${s.loginRequired ? 'bg-gold-50' : 'bg-emerald-50'}`}>
                        {s.loginRequired ? <Lock className="text-gold-600" size={18} /> : <Globe className="text-emerald-600" size={18} />}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-medium text-gray-900">{s.name}</h3>
                          <span className="rounded bg-navy-700 px-1.5 py-0.5 text-xs text-gray-500">{s.type}</span>
                          {healthBySource.get(s.id) && (
                            <span
                              title={healthBySource.get(s.id).lastError ?? `Avg ${healthBySource.get(s.id).avgFound} found per run`}
                              className={`rounded px-1.5 py-0.5 text-xs font-semibold ${
                                healthBySource.get(s.id).health === 'HEALTHY'
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : healthBySource.get(s.id).health === 'DEGRADED'
                                    ? 'bg-amber-100 text-amber-700'
                                    : 'bg-red-100 text-red-700'
                              }`}
                            >
                              {healthBySource.get(s.id).health}
                            </span>
                          )}
                        </div>
                        <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-600 hover:underline">{s.url}</a>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="flex items-center gap-2">
                        {s.lastStatus === 'SUCCESS' && <CheckCircle2 className="text-emerald-600" size={16} />}
                        {s.lastStatus === 'PARTIAL' && <AlertTriangle className="text-gold-600" size={16} />}
                        {s.lastStatus === 'FAILED' && <XCircle className="text-red-600" size={16} />}
                        {!s.lastStatus && <span className="text-xs text-gray-600">Not scanned yet</span>}
                        <span className="text-sm font-medium text-gray-900">{s.activeListings} listings</span>
                      </div>
                      {s.lastScraped && (
                        <p className="text-xs text-gray-500">Last scan: {new Date(s.lastScraped).toLocaleString('en-ZA')}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Login credentials info */}
            <div className="rounded-xl border border-gold-200 bg-gold-950/10 p-6">
              <div className="flex items-start gap-3">
                <Lock className="mt-0.5 flex-shrink-0 text-gold-600" size={20} />
                <div>
                  <h3 className="font-semibold text-gold-500">Login-Required Sites</h3>
                  <p className="mt-1 text-sm text-gray-500">
                    FNB, Nedbank, and ABSA repossession portals require bank account login credentials to access full property listings.
                    To enable these sources:
                  </p>
                  <ol className="mt-2 list-inside list-decimal space-y-1 text-sm text-gray-600">
                    <li>Register on each bank&#39;s repossessed property portal</li>
                    <li>Add your credentials to the <code className="rounded bg-navy-800 px-1 py-0.5 text-xs text-gold-600">.env</code> file</li>
                    <li>Variables: <code className="rounded bg-navy-800 px-1 py-0.5 text-xs text-gold-600">FNB_REPO_EMAIL</code>, <code className="rounded bg-navy-800 px-1 py-0.5 text-xs text-gold-600">NEDBANK_PIP_EMAIL</code>, <code className="rounded bg-navy-800 px-1 py-0.5 text-xs text-gold-600">ABSA_REPO_EMAIL</code> (and matching _PASSWORD)</li>
                    <li>Re-run the scan after adding credentials</li>
                  </ol>
                  <p className="mt-3 text-sm text-gray-500">
                    Even without login, the scraper will find public auction listings from Property24, BidX1, High Street Auctions, Sheriff Sales, and Standard Bank.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ═══ ADD MANUAL TAB ═══ */}
        {tab === 'add' && (
          <div className="rounded-xl border border-navy-800/50 bg-navy-900/50 p-6">
            <h2 className="mb-2 text-lg font-semibold text-gray-900">Add Property Manually</h2>
            <p className="mb-6 text-sm text-gray-500">
              Found a distressed property on a site the scraper couldn&#39;t reach? Add it here with all the details.
            </p>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <label className="mb-1 block text-sm text-gray-500">Property Title *</label>
                <input value={addForm.title} onChange={(e) => setAddForm({ ...addForm, title: e.target.value })} placeholder="e.g. 3 Bed House in Soweto — Bank Repo" className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900 placeholder-gray-600" />
              </div>
              <div>
                <label className="mb-1 block text-sm text-gray-500">Source</label>
                <select value={addForm.source} onChange={(e) => setAddForm({ ...addForm, source: e.target.value })} className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900">
                  <option value="manual">Manual Find</option>
                  {Object.entries(SOURCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="lg:col-span-2">
                <label className="mb-1 block text-sm text-gray-500">Source URL</label>
                <input value={addForm.sourceUrl} onChange={(e) => setAddForm({ ...addForm, sourceUrl: e.target.value })} placeholder="https://..." className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900 placeholder-gray-600" />
              </div>
              <div>
                <label className="mb-1 block text-sm text-gray-500">City in Gauteng</label>
                <select value={addForm.city} onChange={(e) => setAddForm({ ...addForm, city: e.target.value })} className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900">
                  {GAUTENG_CITIES.slice(1).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-sm text-gray-500">Suburb</label>
                <input value={addForm.suburb} onChange={(e) => setAddForm({ ...addForm, suburb: e.target.value })} placeholder="e.g. Diepkloof" className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900 placeholder-gray-600" />
              </div>
              <div>
                <label className="mb-1 block text-sm text-gray-500">Street Address</label>
                <input value={addForm.address} onChange={(e) => setAddForm({ ...addForm, address: e.target.value })} placeholder="12 Main Rd" className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900 placeholder-gray-600" />
              </div>

              {/* Price */}
              <div>
                <label className="mb-1 block text-sm text-gray-500">Asking / Reserve Price (R) *</label>
                <input type="number" value={addForm.askingPrice} onChange={(e) => setAddForm({ ...addForm, askingPrice: e.target.value })} placeholder="350000" className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900 placeholder-gray-600" />
              </div>
              <div>
                <label className="mb-1 block text-sm text-gray-500">Estimated Market Value (R)</label>
                <input type="number" value={addForm.marketValue} onChange={(e) => setAddForm({ ...addForm, marketValue: e.target.value })} placeholder="1200000" className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900 placeholder-gray-600" />
              </div>

              {/* Property details */}
              <div>
                <label className="mb-1 block text-sm text-gray-500">Bedrooms</label>
                <input type="number" value={addForm.bedrooms} onChange={(e) => setAddForm({ ...addForm, bedrooms: e.target.value })} placeholder="3" className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900 placeholder-gray-600" />
              </div>
              <div>
                <label className="mb-1 block text-sm text-gray-500">Bathrooms</label>
                <input type="number" value={addForm.bathrooms} onChange={(e) => setAddForm({ ...addForm, bathrooms: e.target.value })} placeholder="2" className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900 placeholder-gray-600" />
              </div>
              <div>
                <label className="mb-1 block text-sm text-gray-500">Erf Size (m&sup2;)</label>
                <input type="number" value={addForm.erfSize} onChange={(e) => setAddForm({ ...addForm, erfSize: e.target.value })} placeholder="600" className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900 placeholder-gray-600" />
              </div>
              <div>
                <label className="mb-1 block text-sm text-gray-500">Floor Size (m&sup2;)</label>
                <input type="number" value={addForm.floorSize} onChange={(e) => setAddForm({ ...addForm, floorSize: e.target.value })} placeholder="120" className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900 placeholder-gray-600" />
              </div>

              {/* Auction details */}
              <div className="lg:col-span-3">
                <div className="mb-3 border-t border-navy-800/50 pt-3">
                  <h3 className="text-sm font-medium text-gold-600">Auction Details (if applicable)</h3>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-sm text-gray-500">Auction Date</label>
                <input type="date" value={addForm.auctionDate} onChange={(e) => setAddForm({ ...addForm, auctionDate: e.target.value })} className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900" />
              </div>
              <div>
                <label className="mb-1 block text-sm text-gray-500">Auction Time</label>
                <input type="time" value={addForm.auctionTime} onChange={(e) => setAddForm({ ...addForm, auctionTime: e.target.value })} className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900" />
              </div>
              <div>
                <label className="mb-1 block text-sm text-gray-500">Auction Type</label>
                <select value={addForm.auctionType} onChange={(e) => setAddForm({ ...addForm, auctionType: e.target.value })} className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900">
                  <option value="">Select...</option>
                  {Object.entries(AUCTION_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="lg:col-span-2">
                <label className="mb-1 block text-sm text-gray-500">Auction Venue</label>
                <input value={addForm.auctionVenue} onChange={(e) => setAddForm({ ...addForm, auctionVenue: e.target.value })} placeholder="e.g. Johannesburg Magistrate's Court" className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900 placeholder-gray-600" />
              </div>
              <div>
                <label className="mb-1 block text-sm text-gray-500">Auctioneer</label>
                <input value={addForm.auctioneer} onChange={(e) => setAddForm({ ...addForm, auctioneer: e.target.value })} placeholder="e.g. Sheriff of the Court" className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900 placeholder-gray-600" />
              </div>

              <div className="lg:col-span-3">
                <label className="mb-1 block text-sm text-gray-500">Notes</label>
                <textarea value={addForm.notes} onChange={(e) => setAddForm({ ...addForm, notes: e.target.value })} rows={3} placeholder="Any additional notes, condition info, contact details..." className="w-full rounded-lg border border-navy-700 bg-navy-800/50 p-2.5 text-gray-900 placeholder-gray-600" />
              </div>
            </div>

            <div className="mt-6 flex gap-3">
              <button
                onClick={() => {
                  if (!addForm.title || !addForm.askingPrice) { toast.error('Title and asking price are required'); return; }
                  addMutation.mutate({
                    authToken: authToken ?? '',
                    title: addForm.title,
                    source: addForm.source,
                    sourceUrl: addForm.sourceUrl || undefined,
                    address: addForm.address || undefined,
                    suburb: addForm.suburb || undefined,
                    city: addForm.city,
                    marketValue: addForm.marketValue ? Number(addForm.marketValue) : undefined,
                    askingPrice: Number(addForm.askingPrice),
                    bedrooms: addForm.bedrooms ? Number(addForm.bedrooms) : undefined,
                    bathrooms: addForm.bathrooms ? Number(addForm.bathrooms) : undefined,
                    erfSize: addForm.erfSize ? Number(addForm.erfSize) : undefined,
                    floorSize: addForm.floorSize ? Number(addForm.floorSize) : undefined,
                    auctionDate: addForm.auctionDate || undefined,
                    auctionTime: addForm.auctionTime || undefined,
                    auctionVenue: addForm.auctionVenue || undefined,
                    auctionType: addForm.auctionType || undefined,
                    auctioneer: addForm.auctioneer || undefined,
                    notes: addForm.notes || undefined,
                  });
                }}
                disabled={addMutation.isPending}
                className="rounded-lg bg-gold-500 px-6 py-2.5 text-sm font-medium text-white hover:bg-gold-600 disabled:opacity-50"
              >
                {addMutation.isPending ? 'Adding...' : 'Add Listing'}
              </button>
              <button onClick={() => setTab('listings')} className="rounded-lg border border-navy-700 px-4 py-2.5 text-sm text-gray-600 hover:bg-navy-800/30">
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteMutation.mutate({ authToken: authToken ?? '', listingId: deleteTarget.id });
            setDeleteTarget(null);
          }
        }}
        title="Delete distressed listing?"
        message={
          <span>
            This will remove <strong>{deleteTarget?.title}</strong> from the active listings.
            It will re-appear on the next scrape if still listed on the source site.
          </span>
        }
        confirmLabel="Delete"
        tone="danger"
        loading={deleteMutation.isPending}
      />

      {comparablesTarget && (
        <DistressedComparablesModal
          listingId={comparablesTarget.id}
          title={comparablesTarget.title}
          authToken={authToken ?? ''}
          onClose={() => setComparablesTarget(null)}
        />
      )}
    </div>
  );
}

// ─── Distressed Comparables Modal ───────────────────────────────────────
// Shows nearby comparable listings (same suburb/city + property type) to
// help managers sanity-check an asking price before promoting to pipeline.

function DistressedComparablesModal({
  listingId,
  title,
  authToken,
  onClose,
}: {
  listingId: number;
  title: string;
  authToken: string;
  onClose: () => void;
}) {
  const trpc = useTRPC();
  const { data, isLoading, isError, error } = useQuery(
    trpc.getDistressedComparables.queryOptions({ authToken, listingId }),
  );

  const fmt = (n: number | null | undefined) =>
    n == null ? '—' : `R${Math.round(Number(n)).toLocaleString('en-ZA')}`;

  const vsMedian = data?.summary.priceVsMedian;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-navy-700 bg-navy-900 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="flex items-center gap-2 text-lg font-semibold text-white">
              <Scale size={18} className="text-blue-400" /> Comparable listings
            </h3>
            <p className="mt-1 text-sm text-gray-400 truncate">{title}</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-gray-400 hover:text-white">
            <XCircle size={20} />
          </button>
        </div>

        {isLoading && (
          <div className="flex items-center justify-center gap-2 py-12 text-gray-400">
            <Loader2 size={18} className="animate-spin" /> Finding comparables…
          </div>
        )}

        {isError && (
          <div className="mt-4 rounded-lg border border-red-800 bg-red-950/40 p-4 text-sm text-red-300">
            {(error as any)?.message ?? 'Failed to load comparables.'}
          </div>
        )}

        {data && (
          <>
            <div className="mt-4 grid grid-cols-3 gap-3">
              <div className="rounded-lg border border-navy-700 bg-navy-800/40 p-3">
                <p className="text-xs text-gray-400">Comparables found</p>
                <p className="mt-1 text-xl font-semibold text-white">{data.summary.count}</p>
              </div>
              <div className="rounded-lg border border-navy-700 bg-navy-800/40 p-3">
                <p className="text-xs text-gray-400">Median asking</p>
                <p className="mt-1 text-xl font-semibold text-white">{fmt(data.summary.medianAskingPrice)}</p>
              </div>
              <div className="rounded-lg border border-navy-700 bg-navy-800/40 p-3">
                <p className="text-xs text-gray-400">This vs median</p>
                <p className={`mt-1 text-xl font-semibold ${vsMedian == null ? 'text-gray-400' : vsMedian < 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {vsMedian == null ? '—' : `${vsMedian > 0 ? '+' : ''}${vsMedian.toFixed(1)}%`}
                </p>
              </div>
            </div>

            {vsMedian != null && (
              <p className="mt-3 text-sm text-gray-400">
                {vsMedian < -5
                  ? `Priced ${Math.abs(vsMedian).toFixed(0)}% below the local median — potential value buy.`
                  : vsMedian > 5
                    ? `Priced ${vsMedian.toFixed(0)}% above the local median — verify before promoting.`
                    : 'Priced in line with the local median.'}
              </p>
            )}

            <div className="mt-5 space-y-2">
              {data.comparables.length === 0 && (
                <p className="rounded-lg border border-navy-700 bg-navy-800/40 p-4 text-sm text-gray-400">
                  No comparable listings found in the same suburb or city.
                </p>
              )}
              {data.comparables.map((c: any) => (
                <div key={c.id} className="flex items-center justify-between gap-3 rounded-lg border border-navy-700 bg-navy-800/30 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-white">{c.title}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-gray-400">
                      <span className="inline-flex items-center gap-1"><MapPin size={11} />{c.suburb ? `${c.suburb}, ` : ''}{c.city}</span>
                      {c.bedrooms != null && <span>· {c.bedrooms} bed</span>}
                      {c.aiGrade && <span className="rounded bg-navy-700 px-1.5 py-0.5 font-semibold text-gold-400">{c.aiGrade}</span>}
                      {c.convertedToPropertyId && <span className="text-violet-400">· in pipeline</span>}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold text-white">{fmt(c.askingPrice)}</p>
                    {c.sourceUrl && (
                      <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-400 hover:text-blue-300">
                        View source
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Distressed Map View ────────────────────────────────────────────────
// Geo-aware visualisation of listings. Uses latitude/longitude when present
// and falls back to a province-grouped bubble chart for the rest. No
// external map dep — keeps bundle small and stays usable offline.
function DistressedMapView({ listings }: { listings: any[] }) {
  // South Africa bounding box (rough)
  const SA_BOUNDS = { minLat: -34.9, maxLat: -22.0, minLng: 16.4, maxLng: 32.9 };
  const withCoords = listings.filter((l) => Number(l.latitude) && Number(l.longitude));
  const withoutCoords = listings.filter((l) => !(Number(l.latitude) && Number(l.longitude)));

  // Province aggregation for listings without coords
  const provinceCounts: Record<string, { count: number; aGrade: number; total: number }> = {};
  for (const l of withoutCoords) {
    const province = (l.province || l.city || "Unknown").trim();
    if (!provinceCounts[province]) provinceCounts[province] = { count: 0, aGrade: 0, total: 0 };
    provinceCounts[province].count += 1;
    provinceCounts[province].total += Number(l.askingPrice ?? 0);
    if (l.aiGrade === "A" || l.aiGrade === "B") provinceCounts[province].aGrade += 1;
  }
  const provinceEntries = Object.entries(provinceCounts).sort((a, b) => b[1].count - a[1].count);

  const project = (lat: number, lng: number) => {
    const xPct = ((lng - SA_BOUNDS.minLng) / (SA_BOUNDS.maxLng - SA_BOUNDS.minLng)) * 100;
    const yPct = ((SA_BOUNDS.maxLat - lat) / (SA_BOUNDS.maxLat - SA_BOUNDS.minLat)) * 100;
    return { left: `${Math.min(98, Math.max(2, xPct))}%`, top: `${Math.min(98, Math.max(2, yPct))}%` };
  };

  const gradeTone = (grade: string | null | undefined) => {
    switch (grade) {
      case "A": return "bg-emerald-500 border-emerald-300";
      case "B": return "bg-lime-500 border-lime-300";
      case "C": return "bg-amber-500 border-amber-300";
      case "D": return "bg-orange-500 border-orange-300";
      case "E": return "bg-red-600 border-red-300";
      default: return "bg-blue-500 border-blue-300";
    }
  };

  return (
    <div className="rounded-xl border border-navy-800/50 bg-navy-900/50 p-4">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-900">Geographic distribution</h3>
        <div className="flex gap-3 text-xs">
          <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-emerald-500" /> A</span>
          <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-lime-500" /> B</span>
          <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-amber-500" /> C</span>
          <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-orange-500" /> D</span>
          <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-red-600" /> E</span>
          <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-blue-500" /> Unscored</span>
        </div>
      </div>

      {/* Geo-positioned map (uses lat/lng) */}
      {withCoords.length > 0 ? (
        <div className="relative mb-4 h-[420px] w-full overflow-hidden rounded-lg border border-navy-700 bg-gradient-to-br from-navy-900 via-navy-950 to-navy-900">
          {/* Simple SA outline backdrop using SVG */}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full opacity-25">
            <path
              d="M5,40 Q12,30 22,32 Q35,28 45,30 Q56,28 65,35 Q75,40 85,45 Q92,55 90,70 Q85,82 70,88 Q55,93 40,88 Q25,82 15,72 Q5,60 5,40 Z"
              fill="none"
              stroke="#fcd34d"
              strokeWidth="0.5"
              strokeDasharray="1 1"
            />
            <text x="50" y="50" textAnchor="middle" fill="#fcd34d" fontSize="3" opacity="0.4">South Africa</text>
          </svg>
          {withCoords.map((l: any) => {
            const pos = project(Number(l.latitude), Number(l.longitude));
            return (
              <a
                key={l.id}
                href={l.url || `#listing-${l.id}`}
                target="_blank"
                rel="noopener noreferrer"
                title={`${l.title} · R${Number(l.askingPrice).toLocaleString("en-ZA")}${l.aiGrade ? ` · AI ${l.aiGrade}` : ""}`}
                className={`absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow-lg transition hover:h-4 hover:w-4 ${gradeTone(l.aiGrade)}`}
                style={pos}
              />
            );
          })}
          <p className="absolute bottom-2 right-2 rounded bg-navy-950/80 px-2 py-1 text-[10px] text-gray-400">
            {withCoords.length} of {listings.length} have GPS coords
          </p>
        </div>
      ) : (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          No GPS coordinates yet on any listings. Coordinates are stored when scrapers can extract them.
          Aggregate view by province shown below.
        </div>
      )}

      {/* Province-aggregated breakdown (covers listings without coords) */}
      {provinceEntries.length > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {provinceEntries.map(([province, stats]) => {
            const avg = stats.count > 0 ? stats.total / stats.count : 0;
            return (
              <div key={province} className="rounded-lg border border-navy-700 bg-navy-800/40 p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-gray-900">{province}</p>
                  <span className="rounded-full bg-gold-500/20 px-2 py-0.5 text-xs font-bold text-gold-300">
                    {stats.count}
                  </span>
                </div>
                <p className="mt-1 text-xs text-gray-400">
                  Avg R{avg.toLocaleString("en-ZA", { maximumFractionDigits: 0 })} · {stats.aGrade} graded A/B
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
