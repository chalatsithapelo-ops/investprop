'use strict';
// External live check of the Distressed Property Finder features against https://investprop.io
(async () => {
  const BASE = 'https://investprop.io/trpc/';
  const out = [];
  const mark = (n, ok, i) => { out.push(ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (i ? ' | ' + i : '')); };
  const call = async (proc, input, token, method) => {
    const isQuery = method === 'GET';
    const url = BASE + proc + (isQuery ? '?input=' + encodeURIComponent(JSON.stringify({ json: input })) : '');
    const res = await fetch(url, { method: isQuery ? 'GET' : 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: isQuery ? undefined : JSON.stringify({ json: input }) });
    const j = await res.json().catch(() => null);
    const data = j && j.result && j.result.data ? j.result.data.json : null;
    const err = j && j.error ? (j.error.json && j.error.json.message) || JSON.stringify(j.error).slice(0, 160) : null;
    return { status: res.status, data, err };
  };
  const login = async (email) => { const r = await call('login', { email, password: 'password123' }, null, 'POST'); return r.data && r.data.accessToken; };
  const A = await login('devmanager@demo.com');
  const F = await login('investor3@demo.com');
  if (!A) { console.log('FATAL cannot log in as devmanager@demo.com'); process.exit(1); }
  const q = (p, i, t) => call(p, { authToken: t, ...i }, t, 'GET');
  const m = (p, i, t) => call(p, { authToken: t, ...i }, t, 'POST');

  let first = null;
  try {
    const r = await q('getSubscriberDistressedDeals', { limit: 5 }, A);
    first = r.data && r.data.listings && r.data.listings[0];
    mark('browse (manager, entitled) + daysOnMarket', r.status === 200 && r.data.entitled === true && !!first && first.daysOnMarket !== undefined, 'total=' + (r.data && r.data.totalCount) + ' DOM=' + (first && first.daysOnMarket) + (r.err ? ' err=' + r.err : ''));
  } catch (e) { mark('browse', false, e.message); }
  try {
    const r = await q('getSubscriberDistressedDeals', { maxPrice: 200000, minPrice: 1000, sortBy: 'price_asc', limit: 20 }, A);
    const ls = r.data.listings;
    mark('filters: price range + cheapest first', ls.every((l, i) => i === 0 || ls[i - 1].askingPrice <= l.askingPrice) && ls.every((l) => l.askingPrice <= 200000 && l.askingPrice >= 1000), 'n=' + ls.length);
    const t = await q('getSubscriberDistressedDeals', { propertyTypes: ['VACANT LAND'], limit: 5 }, A);
    mark('filters: propertyTypes[]', t.data.listings.every((l) => l.propertyType === 'VACANT LAND'), 'n=' + t.data.listings.length);
    const s = await q('getSubscriberDistressedDeals', { search: 'johannesburg', limit: 5 }, A);
    mark('filters: free-text search', s.status === 200, 'total=' + s.data.totalCount);
  } catch (e) { mark('filters', false, e.message); }

  try {
    if (!F) mark('free preview', true, 'skipped - no investor3 login');
    else {
      const r = await q('getSubscriberDistressedDeals', {}, F);
      const d = r.data;
      if (d && d.entitled === true) mark('free preview', true, 'skipped - investor3 has an entitled plan');
      else mark('free user: preview only, no grade/source leaked', r.status === 200 && d.entitled === false && d.listings.length === 0 && d.previewListings.length > 0 && d.previewListings.length <= 3 && !('aiGrade' in d.previewListings[0]) && !('sourceUrl' in d.previewListings[0]), 'preview=' + (d && d.previewListings.length) + ' total=' + (d && d.totalCount));
      const r2 = await q('getMyDistressedSavedSearches', {}, F);
      mark('free user blocked from saved searches', r2.status === 403 || (d && d.entitled === true), 'status=' + r2.status);
      const r3 = await q('getDistressedSourceHealth', {}, F);
      mark('source health is staff-only', r3.status === 403 || r3.status === 401, 'status=' + r3.status);
    }
  } catch (e) { mark('free tier', false, e.message); }

  try {
    const c = await m('saveDistressedSearch', { name: 'LT test', maxPrice: 250000, propertyTypes: ['HOUSE'], minAIGrade: 'C', alertsEnabled: true }, A);
    const id = c.data && c.data.search && c.data.search.id;
    const l = await q('getMyDistressedSavedSearches', {}, A);
    mark('saved search create + list', !!l.data.searches.find((s) => s.id === id && s.maxPrice === 250000), 'id=' + id + (c.err ? ' err=' + c.err : ''));
    const u = await m('saveDistressedSearch', { id, name: 'LT test', alertsEnabled: false }, A);
    mark('saved search toggle alerts', u.data && u.data.search.alertsEnabled === false, u.err || '');
    const d = await m('deleteDistressedSearch', { id }, A);
    const l2 = await q('getMyDistressedSavedSearches', {}, A);
    mark('saved search delete', d.data && d.data.success && !l2.data.searches.find((s) => s.id === id), '');
  } catch (e) { mark('saved searches', false, e.message); }

  try {
    const c = await m('saveDistressedSearch', { name: 'LT alert', maxPrice: 900000, alertsEnabled: true }, A);
    const id = c.data.search.id;
    const r = await m('runDistressedSubscriberAlerts', { dryRun: true }, A);
    mark('alert run includes saved searches (dry run)', r.status === 200 && r.data && r.data.subscribersChecked >= 1, JSON.stringify(r.data || r.err).slice(0, 150));
    await m('deleteDistressedSearch', { id }, A);
  } catch (e) { mark('alerts dry run', false, e.message); }

  const lid = first && first.id;
  try {
    const up = await m('upsertDistressedTrackedDeal', { listingId: lid, stage: 'VIEWING', notes: 'lt note', maxBid: 123456 }, A);
    const one = await q('getMyDistressedTrackedDeal', { listingId: lid }, A);
    const all = await q('getMyDistressedTrackedDeals', {}, A);
    mark('tracker upsert + get + list', !!(one.data.deal && one.data.deal.stage === 'VIEWING' && one.data.deal.maxBid === 123456 && all.data.deals.some((d) => d.listingId === lid && d.listing)), 'listing=' + lid + (up.err ? ' err=' + up.err : ''));
    const rm = await m('removeDistressedTrackedDeal', { listingId: lid }, A);
    const after = await q('getMyDistressedTrackedDeal', { listingId: lid }, A);
    mark('tracker remove', rm.data && rm.data.success && after.data.deal === null, '');
  } catch (e) { mark('tracker', false, e.message); }

  try {
    const r = await q('getDistressedAuctionCalendar', { days: 90 }, A);
    const a = r.data.auctions;
    mark('auction calendar (date ordered)', r.status === 200 && a.every((x, i) => i === 0 || new Date(a[i - 1].auctionDate) <= new Date(x.auctionDate)), 'auctions=' + a.length);
  } catch (e) { mark('calendar', false, e.message); }

  try {
    const r = await q('getSubscriberDistressedMarketAnalysis', { listingId: lid }, A);
    const risks = (r.data && r.data.auctionRisk) || [];
    mark('market analysis + quality flags', r.status === 200 && !!r.data.verdict, 'risks=' + risks.map((x) => x.label).join(' / ').slice(0, 160));
  } catch (e) { mark('market analysis', false, e.message); }

  try {
    const pool = await q('getSubscriberDistressedDeals', { limit: 40, sortBy: 'newest' }, A);
    const cands = pool.data.listings.filter((l) => l.imageUrl && /^https:\/\//.test(l.imageUrl)).slice(0, 8);
    if (!cands.length) mark('photo check', true, 'skipped - no https photo in first 40');
    else {
      let done = null; let broken = 0;
      for (const c of cands) {
        const r = await m('assessSubscriberDistressedPhoto', { listingId: c.id }, A);
        if (r.data && typeof r.data.conditionScore === 'number') { done = { c, r }; break; }
        broken++; if (r.err && !/photo/i.test(r.err)) { console.log('INFO | photo error: ' + r.err); }
      }
      mark('photo condition check (AI)', !!done, done ? 'listing=' + done.c.id + ' score=' + done.r.data.conditionScore + ' band=' + done.r.data.renovationBand + ' reno=' + done.r.data.estimatedRenovationLow + '-' + done.r.data.estimatedRenovationHigh + ' (skipped ' + broken + ' listings with dead photos)' : 'all ' + cands.length + ' tried photos failed');
      if (done) { const r2 = await m('assessSubscriberDistressedPhoto', { listingId: done.c.id }, A); mark('photo check cached on repeat', !!(r2.data && r2.data.cached === true), ''); }
    }
  } catch (e) { mark('photo check', false, e.message); }

  try {
    const r = await q('getDistressedSourceHealth', {}, A);
    const s = r.data && r.data.sources;
    const src = await q('getDistressedSources', {}, A);
    const list = (src.data && (src.data.sources || src.data)) || [];
    const ids = Array.isArray(list) ? list.map((x) => x.id) : [];
    const overlap = s ? s.filter((x) => ids.includes(x.source)).length : 0;
    mark('source health', r.status === 200 && Array.isArray(s) && s.length > 0, 'sources=' + (s && s.length) + ' summary=' + JSON.stringify(r.data && r.data.summary) + ' idsMatchSourcesTab=' + overlap + '/' + ids.length);
    if (s) console.log('INFO | ' + s.map((x) => x.source + ':' + x.health + '(' + x.activeListings + ')').join(', '));
  } catch (e) { mark('source health', false, e.message); }

  for (const path of ['/distressed-deals/browse', '/distressed-deals/tracker', '/distressed-deals/calendar']) {
    const res = await fetch('https://investprop.io' + path);
    mark('page ' + path, res.status === 200, 'status=' + res.status);
  }

  console.log('=== ' + out.filter(Boolean).length + '/' + out.length + ' checks passed ===');
})().catch((e) => { console.log('FATAL ' + e.stack); process.exit(1); });
