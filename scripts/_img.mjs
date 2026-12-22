const BASE = 'https://investprop.io/trpc/';
const call = async (proc, input, token, method) => {
  const isQuery = method === 'GET';
  const url = BASE + proc + (isQuery ? '?input=' + encodeURIComponent(JSON.stringify({ json: input })) : '');
  const res = await fetch(url, { method: isQuery ? 'GET' : 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: isQuery ? undefined : JSON.stringify({ json: input }) });
  const j = await res.json().catch(() => null);
  return j && j.result && j.result.data ? j.result.data.json : null;
};
const A = (await call('login', { email: 'devmanager@demo.com', password: 'password123' }, null, 'POST')).accessToken;
const d = await call('getSubscriberDistressedDeals', { authToken: A, limit: 60, sortBy: 'newest' }, A, 'GET');
const by = {};
await Promise.all(d.listings.map(async (l) => {
  const k = l.source; by[k] ??= { n: 0, noImg: 0, ok: 0, bad: 0, sample: null };
  by[k].n++;
  if (!l.imageUrl) { by[k].noImg++; return; }
  try { const r = await fetch(l.imageUrl, { method: 'GET', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; InvestpropBot/1.0)' }, signal: AbortSignal.timeout(10000) }); const ok = r.ok && /^image\//.test(r.headers.get('content-type') || ''); ok ? by[k].ok++ : (by[k].bad++, by[k].sample ??= r.status + ' ' + l.imageUrl.slice(0, 90)); } catch (e) { by[k].bad++; by[k].sample ??= 'ERR ' + l.imageUrl.slice(0, 90); }
}));
console.log(JSON.stringify(by, null, 1));
