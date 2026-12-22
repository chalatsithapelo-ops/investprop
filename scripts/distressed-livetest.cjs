'use strict';
// Live end-to-end check of the Distressed Property Finder features. Run INSIDE the app container.
(async () => {
  const jwt = require('jsonwebtoken');
  const { PrismaClient } = require('@prisma/client');
  const db = new PrismaClient();
  const BASE = 'http://localhost:8010/trpc/';
  const JWT_SECRET = process.env.JWT_SECRET;
  const out = [];
  const mark = (n, ok, i) => { out.push(ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (i ? ' | ' + i : '')); };

  const admin = await db.user.findFirst({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { id: true } });
  const sub = await db.subscription.findMany({ where: { status: { in: ['ACTIVE', 'TRIALING'] } }, select: { userId: true } });
  const paid = new Set(sub.map((s) => s.userId));
  const free = await db.user.findFirst({ where: { role: 'INVESTOR', status: 'ACTIVE', id: { notIn: [...paid] } }, select: { id: true, email: true } });
  const tok = (id) => jwt.sign({ userId: id }, JWT_SECRET, { expiresIn: '10m' });
  const A = tok(admin.id);
  const call = async (proc, input, token, method) => {
    const isQuery = method === 'GET';
    const url = BASE + proc + (isQuery ? '?input=' + encodeURIComponent(JSON.stringify({ json: input })) : '');
    const res = await fetch(url, { method: isQuery ? 'GET' : 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: isQuery ? undefined : JSON.stringify({ json: input }) });
    const j = await res.json().catch(() => null);
    const data = j && j.result && j.result.data ? j.result.data.json : null;
    const err = j && j.error ? (j.error.json && j.error.json.message) || JSON.stringify(j.error).slice(0, 160) : null;
    return { status: res.status, data, err };
  };
  const q = (p, i, t) => call(p, Object.assign({ authToken: t }, i), t, 'GET');
  const m = (p, i, t) => call(p, Object.assign({ authToken: t }, i), t, 'POST');

  // --- DB schema ---
  try {
    const cols = await db.$queryRawUnsafe(`select column_name from information_schema.columns where table_name='DistressedListing' and column_name in ('aiPhotoAssessment','aiPhotoAssessedAt')`);
    const tabs = await db.$queryRawUnsafe(`select table_name from information_schema.tables where table_name in ('DistressedSavedSearch','DistressedTrackedDeal')`);
    mark('schema: new columns + tables', cols.length === 2 && tabs.length === 2, 'cols=' + cols.length + ' tables=' + tabs.length);
  } catch (e) { mark('schema', false, e.message); }

  // --- Browse (entitled) ---
  let first = null;
  try {
    const r = await q('getSubscriberDistressedDeals', { limit: 5 }, A);
    first = r.data && r.data.listings && r.data.listings[0];
    mark('browse (staff entitled) + daysOnMarket', r.status === 200 && r.data.entitled === true && r.data.listings.length > 0 && first.daysOnMarket !== undefined, 'total=' + (r.data && r.data.totalCount) + ' firstDOM=' + (first && first.daysOnMarket) + (r.err ? ' err=' + r.err : ''));
  } catch (e) { mark('browse', false, e.message); }
  try {
    const r = await q('getSubscriberDistressedDeals', { maxPrice: 200000, minPrice: 1000, sortBy: 'price_asc', limit: 20 }, A);
    const ls = r.data.listings; const okSort = ls.every((l, i) => i === 0 || ls[i - 1].askingPrice <= l.askingPrice); const okCap = ls.every((l) => l.askingPrice <= 200000 && l.askingPrice >= 1000);
    mark('browse filters: price range + cheapest first', okSort && okCap, 'n=' + ls.length);
  } catch (e) { mark('browse filters', false, e.message); }
  try {
    const r = await q('getSubscriberDistressedDeals', { search: 'johannesburg', limit: 5 }, A);
    mark('browse free-text search', r.status === 200 && r.data.totalCount >= 0, 'total=' + r.data.totalCount);
  } catch (e) { mark('browse search', false, e.message); }

  // --- Free preview tier ---
  try {
    if (!free) mark('free preview tier', true, 'skipped - no unsubscribed investor');
    else {
      const r = await q('getSubscriberDistressedDeals', {}, tok(free.id));
      const d = r.data;
      mark('free user sees preview only', r.status === 200 && d.entitled === false && d.listings.length === 0 && d.previewListings.length > 0 && d.previewListings.length <= 3 && !('aiGrade' in d.previewListings[0]) && !('sourceUrl' in d.previewListings[0]), 'user=' + free.email + ' preview=' + d.previewListings.length + ' total=' + d.totalCount);
      const r2 = await q('getMyDistressedSavedSearches', {}, tok(free.id));
      mark('free user blocked from saved searches', r2.status === 403, 'status=' + r2.status);
    }
  } catch (e) { mark('free preview', false, e.message); }

  // --- Saved searches CRUD ---
  let ssId = null;
  try {
    const c = await m('saveDistressedSearch', { name: 'LT test', maxPrice: 250000, propertyTypes: ['HOUSE'], minAIGrade: 'C', alertsEnabled: true }, A);
    ssId = c.data && c.data.search && c.data.search.id;
    const l = await q('getMyDistressedSavedSearches', {}, A);
    const found = l.data.searches.find((s) => s.id === ssId);
    mark('saved search create + list', !!found && found.maxPrice === 250000, 'id=' + ssId + (c.err ? ' err=' + c.err : ''));
    const u = await m('saveDistressedSearch', { id: ssId, name: 'LT test', alertsEnabled: false }, A);
    mark('saved search toggle alerts off', u.data && u.data.search && u.data.search.alertsEnabled === false, u.err || '');
    const d = await m('deleteDistressedSearch', { id: ssId }, A);
    const l2 = await q('getMyDistressedSavedSearches', {}, A);
    mark('saved search delete', d.data && d.data.success && !l2.data.searches.find((s) => s.id === ssId), '');
  } catch (e) { mark('saved search crud', false, e.message); }

  // --- Alerts pipeline sees saved searches (dry run) ---
  try {
    const c = await m('saveDistressedSearch', { name: 'LT alert', maxPrice: 900000, alertsEnabled: true }, A);
    const id = c.data.search.id;
    const r = await m('runDistressedSubscriberAlerts', { dryRun: true }, A);
    mark('alerts run counts saved searches (dry run)', r.status === 200 && r.data && r.data.subscribersChecked >= 1, JSON.stringify(r.data || r.err).slice(0, 140));
    await m('deleteDistressedSearch', { id }, A);
  } catch (e) { mark('alerts dry run', false, e.message); }

  // --- Tracker ---
  const lid = first && first.id;
  try {
    const up = await m('upsertDistressedTrackedDeal', { listingId: lid, stage: 'VIEWING', notes: 'lt note', maxBid: 123456 }, A);
    const one = await q('getMyDistressedTrackedDeal', { listingId: lid }, A);
    const all = await q('getMyDistressedTrackedDeals', {}, A);
    mark('tracker upsert + get + list', up.data && one.data.deal && one.data.deal.stage === 'VIEWING' && one.data.deal.maxBid === 123456 && all.data.deals.some((d) => d.listingId === lid && d.listing), 'listing=' + lid + (up.err ? ' err=' + up.err : ''));
    const rm = await m('removeDistressedTrackedDeal', { listingId: lid }, A);
    const after = await q('getMyDistressedTrackedDeal', { listingId: lid }, A);
    mark('tracker remove', rm.data && rm.data.success && after.data.deal === null, '');
  } catch (e) { mark('tracker', false, e.message); }

  // --- Calendar ---
  try {
    const r = await q('getDistressedAuctionCalendar', { days: 90 }, A);
    const a = r.data.auctions;
    const sorted = a.every((x, i) => i === 0 || new Date(a[i - 1].auctionDate) <= new Date(x.auctionDate));
    mark('auction calendar', r.status === 200 && sorted, 'auctions=' + a.length);
  } catch (e) { mark('calendar', false, e.message); }

  // --- Market analysis quality flags ---
  try {
    const r = await q('getSubscriberDistressedMarketAnalysis', { listingId: lid }, A);
    const risks = (r.data && r.data.auctionRisk) || [];
    mark('market analysis + auction risks', r.status === 200 && Array.isArray(risks) && r.data.verdict, 'risks=' + risks.map((x) => x.label).join(' / ').slice(0, 150));
  } catch (e) { mark('market analysis', false, e.message); }

  // --- Photo check (real AI call, one listing) ---
  try {
    const withImg = await db.distressedListing.findFirst({ where: { status: { in: ['ACTIVE', 'WATCHED'] }, imageUrl: { startsWith: 'https://' }, askingPrice: { gt: 0 } }, select: { id: true } });
    if (!withImg) mark('photo check', true, 'skipped - no listing with https photo');
    else {
      const r = await m('assessSubscriberDistressedPhoto', { listingId: withImg.id }, A);
      const d = r.data;
      mark('photo condition check (AI)', r.status === 200 && d && typeof d.conditionScore === 'number' && typeof d.summary === 'string', 'listing=' + withImg.id + (d ? ' score=' + d.conditionScore + ' band=' + d.renovationBand + ' reno=' + d.estimatedRenovationLow + '-' + d.estimatedRenovationHigh : '') + (r.err ? ' err=' + r.err : ''));
      const r2 = await m('assessSubscriberDistressedPhoto', { listingId: withImg.id }, A);
      mark('photo check cached on second call', r2.data && r2.data.cached === true, '');
    }
  } catch (e) { mark('photo check', false, e.message); }

  // --- Source health ---
  try {
    const r = await q('getDistressedSourceHealth', {}, A);
    const s = r.data && r.data.sources;
    const src = await q('getDistressedSources', {}, A);
    const ids = ((src.data && (src.data.sources || src.data)) || []).map((x) => x.id);
    const overlap = s ? s.filter((x) => ids.includes(x.source)).length : 0;
    mark('source health', r.status === 200 && Array.isArray(s) && s.length > 0, 'sources=' + (s && s.length) + ' healthy/degraded/down=' + (r.data && JSON.stringify(r.data.summary)) + ' idMatch=' + overlap + '/' + ids.length);
    if (free) { const f = await q('getDistressedSourceHealth', {}, tok(free.id)); mark('source health staff-only', f.status === 403 || f.status === 401, 'status=' + f.status); }
  } catch (e) { mark('source health', false, e.message); }

  // --- Geocoding status ---
  try {
    const g = await db.$queryRawUnsafe(`select count(*) filter (where latitude is not null)::int as geo, count(*)::int as total from "DistressedListing" where status in ('ACTIVE','WATCHED')`);
    console.log('INFO | geocoded listings: ' + g[0].geo + '/' + g[0].total + ' (filled by the nightly pipeline)');
  } catch (e) { console.log('INFO | geocode count failed: ' + e.message); }

  console.log('=== ' + out.filter(Boolean).length + '/' + out.length + ' checks passed ===');
  await db.$disconnect();
})().catch((e) => { console.log('FATAL ' + e.stack); process.exit(1); });
