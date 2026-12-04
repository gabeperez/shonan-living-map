// Shonan Living Map: static site (Workers Static Assets) plus a few same-origin routes.
// Static files never reach this code; only the paths in wrangler.jsonc `run_worker_first` do.
import MEMBERS_RENT from '../.build/members-rent.json';
import NATROUTES from '../.build/routes.json';

const JSON_HEADERS = {'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff'};
const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {status, headers: {...JSON_HEADERS, 'cache-control': 'no-store', ...extra}});
const on = v => String(v ?? '').trim().toLowerCase() === 'true';

// ---------- keyed upstream APIs ----------
// Only these endpoint ids are forwarded, so the Worker cannot be used as a general proxy.
const REINFOLIB_IDS = new Set([
  'XIT001', 'XIT002', 'XCT001', 'XPT001', 'XPT002', 'XGT001', 'XST001',
  'XKT001', 'XKT002', 'XKT003', 'XKT004', 'XKT005', 'XKT006', 'XKT007', 'XKT008', 'XKT009', 'XKT010', 'XKT011',
  'XKT013', 'XKT014', 'XKT015', 'XKT016', 'XKT017', 'XKT018', 'XKT019', 'XKT020', 'XKT021', 'XKT022', 'XKT023',
  'XKT024', 'XKT025', 'XKT026', 'XKT027', 'XKT028', 'XKT029', 'XKT030', 'XKT031', 'XKT032',
]);
// appraisal reports change yearly; everything else at most quarterly
const reinfolibTtl = id => (id === 'XCT001' ? 7 * 86400 : 86400);
const ESTAT_METHODS = new Set(['getStatsList', 'getMetaInfo', 'getStatsData', 'getDataCatalog']);
const ESTAT_TTL = 7 * 86400;
const MAX_QUERY = 1024;

function sameOrigin(req, url) {
  // browsers send Origin on CORS and non-GET requests, Sec-Fetch-Site on all modern fetches
  const origin = req.headers.get('origin');
  if (origin) return origin === url.origin;
  const site = req.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const ref = req.headers.get('referer');
  return !!ref && ref.startsWith(url.origin + '/');
}

async function cachedUpstream(ctx, cacheKey, ttl, doFetch) {
  const cache = caches.default;
  const hit = await cache.match(cacheKey);
  if (hit) { const r = new Response(hit.body, hit); r.headers.set('x-cache', 'HIT'); return r; }
  const up = await doFetch();
  const body = await up.arrayBuffer();
  const headers = {'content-type': up.headers.get('content-type') || 'application/octet-stream', 'x-content-type-options': 'nosniff'};
  if (!up.ok) return new Response(body, {status: up.status === 401 || up.status === 403 ? 502 : up.status, headers: {...headers, 'cache-control': 'no-store', 'x-cache': 'MISS'}});
  const res = new Response(body, {status: 200, headers: {...headers, 'cache-control': `public, max-age=${Math.min(ttl, 3600)}`, 'x-cache': 'MISS'}});
  const store = new Response(body, {status: 200, headers: {...headers, 'cache-control': `public, max-age=${ttl}`}});
  ctx.waitUntil(cache.put(cacheKey, store));
  return res;
}

function cleanQuery(url, drop) {
  const q = new URLSearchParams(url.search);
  for (const k of drop) q.delete(k);
  q.sort(); // stable cache keys
  return q;
}

async function api(req, env, ctx, url) {
  if (req.method !== 'GET') return json({error: 'method not allowed'}, 405, {allow: 'GET'});
  if (!sameOrigin(req, url)) return json({error: 'same-origin requests only'}, 403);
  if (url.search.length > MAX_QUERY) return json({error: 'query too long'}, 414);
  if (env.API_LIMIT) {
    const {success} = await env.API_LIMIT.limit({key: req.headers.get('cf-connecting-ip') || 'anon'});
    if (!success) return json({error: 'rate limited'}, 429, {'retry-after': '60'});
  }
  const [, , service, id, ...rest] = url.pathname.split('/');
  if (rest.length) return json({error: 'unknown endpoint'}, 404);

  if (service === 'reinfolib') {
    if (!REINFOLIB_IDS.has(id)) return json({error: 'unknown endpoint'}, 404);
    if (!env.REINFOLIB_KEY) return json({error: 'key not configured'}, 503);
    const q = cleanQuery(url, []);
    const upstream = `https://www.reinfolib.mlit.go.jp/ex-api/external/${id}?${q}`;
    const key = new Request(`${url.origin}/__cache/reinfolib/${id}?${q}`);
    return cachedUpstream(ctx, key, reinfolibTtl(id), () => fetch(upstream, {headers: {'Ocp-Apim-Subscription-Key': env.REINFOLIB_KEY, 'accept-encoding': 'gzip'}}));
  }
  if (service === 'estat') {
    if (!ESTAT_METHODS.has(id)) return json({error: 'unknown endpoint'}, 404);
    if (!env.ESTAT_APPID) return json({error: 'key not configured'}, 503);
    const q = cleanQuery(url, ['appId', 'callback']);
    const key = new Request(`${url.origin}/__cache/estat/${id}?${q}`);
    q.set('appId', env.ESTAT_APPID);
    const upstream = `https://api.e-stat.go.jp/rest/3.0/app/json/${id}?${q}`;
    return cachedUpstream(ctx, key, ESTAT_TTL, () => fetch(upstream));
  }
  return json({error: 'unknown endpoint'}, 404);
}

// ---------- members area (Cloudflare Access in front of /members/*) ----------
// Access already blocks anonymous visitors at the edge; checking its JWT here as well means
// the data stays closed even if the Access application is ever removed or misconfigured.
let certCache = {at: 0, keys: null};
const b64url = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));

async function accessKeys(team) {
  if (certCache.keys && Date.now() - certCache.at < 3600e3) return certCache.keys;
  const r = await fetch(`https://${team}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error('certs ' + r.status);
  certCache = {at: Date.now(), keys: (await r.json()).keys};
  return certCache.keys;
}

async function verifyAccess(req, env) {
  const token = req.headers.get('cf-access-jwt-assertion');
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  const [h, p, s] = token.split('.');
  if (!h || !p || !s) return null;
  const header = JSON.parse(new TextDecoder().decode(b64url(h)));
  const payload = JSON.parse(new TextDecoder().decode(b64url(p)));
  const jwk = (await accessKeys(env.ACCESS_TEAM_DOMAIN)).find(k => k.kid === header.kid);
  if (!jwk || header.alg !== 'RS256') return null;
  const key = await crypto.subtle.importKey('jwk', jwk, {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'}, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(s), new TextEncoder().encode(`${h}.${p}`));
  const aud = [].concat(payload.aud || []);
  const now = Date.now() / 1000;
  if (!ok || !aud.includes(env.ACCESS_AUD) || payload.iss !== `https://${env.ACCESS_TEAM_DOMAIN}` || !(payload.exp > now) || (payload.nbf && payload.nbf > now + 60)) return null;
  return payload;
}

async function members(req, env, url) {
  if (url.pathname === '/members/login') {
    // Access sends the visitor here after the PIN step; go back to the map with the rent view open
    return new Response(null, {status: 302, headers: {location: '/?signedin=1#rent', 'cache-control': 'no-store'}});
  }
  if (url.pathname !== '/members/rent.json') return json({error: 'not found'}, 404);
  if (!on(env.MARKET_RENT_ENABLED)) return json({error: 'market rent is switched off'}, 404);
  let user;
  try { user = await verifyAccess(req, env); } catch (e) { return json({error: 'sign-in check unavailable'}, 503); }
  if (!user) return json({error: 'sign in required'}, 403);
  return new Response(JSON.stringify({...MEMBERS_RENT, user: {email: user.email || null}}), {
    headers: {...JSON_HEADERS, 'cache-control': 'private, no-store', 'vary': 'cookie'},
  });
}

// ---------- Ask eval harness (cf/ask-eval) ----------
// The harness page and its results endpoint need the secret ASK_EVAL_TOKEN in the URL. Results go to KV (ASK_EVAL):
// device details (user agent, GPU, memory class, screen) and per-question scores only.
const EVAL_MAX = 96 * 1024;
const DEVICE_KEYS = ['ua', 'platform', 'mobile', 'deviceMemory', 'cores', 'screen', 'gpu', 'f16', 'adapter', 'maxBuffer', 'maxStorage', 'coi', 'wasmThreads'];
async function tokenOk(env, t) {
  if (!env.ASK_EVAL_TOKEN || !t || t.length !== env.ASK_EVAL_TOKEN.length) return false;
  const a = new TextEncoder().encode(t), b = new TextEncoder().encode(env.ASK_EVAL_TOKEN);
  return crypto.subtle.timingSafeEqual(a, b);
}
async function askEvalPage(req, env, url) {
  const [, , tok, ...rest] = url.pathname.split('/');
  if (!(await tokenOk(env, tok))) return new Response('Not found', {status: 404, headers: {'cache-control': 'no-store'}});
  if (!rest.length) return new Response(null, {status: 301, headers: {location: url.pathname + '/' + url.search, 'cache-control': 'no-store'}});
  const file = rest.join('/') || 'index.html';
  if (!/^[a-z0-9.-]+$/.test(file)) return new Response('Not found', {status: 404});
  const r = await env.ASSETS.fetch(new Request(new URL('/ask-eval/' + file, url)));
  const h = new Headers(r.headers);
  h.set('cache-control', 'no-store'); h.set('x-robots-tag', 'noindex'); h.set('referrer-policy', 'no-referrer');
  // ?coi=1 turns on cross-origin isolation so wllama can use threads (COEP credentialless keeps Hugging Face downloads working)
  if (url.searchParams.get('coi') === '1' || (req.headers.get('referer') || '').includes('coi=1')) { h.set('cross-origin-opener-policy', 'same-origin'); h.set('cross-origin-embedder-policy', 'credentialless'); }
  return new Response(r.body, {status: r.status, headers: h});
}
async function askEvalPost(req, env, url) {
  if (req.method !== 'POST') return json({error: 'method not allowed'}, 405, {allow: 'POST'});
  if (!sameOrigin(req, url)) return json({error: 'same-origin requests only'}, 403);
  if (!(await tokenOk(env, url.searchParams.get('t')))) return json({error: 'not found'}, 404);
  if (!env.ASK_EVAL) return json({error: 'storage not configured'}, 503);
  if (env.API_LIMIT) { const {success} = await env.API_LIMIT.limit({key: 'eval:' + (req.headers.get('cf-connecting-ip') || 'anon')}); if (!success) return json({error: 'rate limited'}, 429); }
  const len = +(req.headers.get('content-length') || 0);
  if (len > EVAL_MAX) return json({error: 'too large'}, 413);
  const text = await req.text();
  if (text.length > EVAL_MAX) return json({error: 'too large'}, 413);
  let b; try { b = JSON.parse(text); } catch (e) { return json({error: 'bad json'}, 400); }
  if (!b || !/^[a-z0-9]{8,40}$/.test(b.run || '') || !Number.isInteger(b.seq) || !/^[a-z0-9.+-]{1,40}$/.test(b.cfg || '')) return json({error: 'bad body'}, 400);
  const device = {}; for (const k of DEVICE_KEYS) if (b.device && b.device[k] != null) device[k] = typeof b.device[k] === 'string' ? b.device[k].slice(0, 300) : b.device[k];
  const rec = {run: b.run, seq: b.seq, at: new Date().toISOString(), cfg: b.cfg, device, summary: b.summary || null, crash: b.crash || null, done: !!b.done, loaded: !!b.loaded, crashReport: !!b.crashReport,
    items: Array.isArray(b.items) ? b.items.slice(0, 120) : []};
  await env.ASK_EVAL.put(`${b.run}:${b.cfg}:${String(b.seq).padStart(4, '0')}`, JSON.stringify(rec), {expirationTtl: 90 * 86400, metadata: {cfg: b.cfg, done: !!b.done, crash: b.crash || null}});
  return json({ok: true});
}

// ---------- page config ----------
// The one place tracking ids and feature flags reach the page. Set them in wrangler.jsonc `vars`
// (or the dashboard); a change applies on the next page load, no rebuild needed.
function configObj(env) {
  const v = k => String(env[k] ?? '').trim() || null;
  const cfg = {
    marketRent: on(env.MARKET_RENT_ENABLED),
    consentBanner: on(env.CONSENT_BANNER),
    ga4: v('GA4_MEASUREMENT_ID'),
    googleAds: v('GOOGLE_ADS_ID'),
    googleAdsSignupLabel: v('GOOGLE_ADS_SIGNUP_LABEL'),
    metaPixel: v('META_PIXEL_ID'),
    xPixel: v('X_PIXEL_ID'),
    xSignupEvent: v('X_SIGNUP_EVENT_ID'),
    tiktokPixel: v('TIKTOK_PIXEL_ID'),
  };
  return cfg;
}
function config(env) {
  return new Response(`window.SLM_CONFIG=${JSON.stringify(configObj(env))};`, {
    headers: {'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff'},
  });
}


// ---------- pages: /, /tokyo, /fujisawa, /shonan, /fujisawa/kugenuma ... ----------
// One HTML file for every page; the Worker names the page (title, description, Open Graph), tells the
// browser which data files that page needs before the script asks (Link preload), and inlines the config.
const SITE = 'Japan Living Map';
const HOME = {t: 'home', title: 'Japan Living Map: who lives where, hazards and housing',
  desc: '3D map of Japan from government data: foreign and Japanese residents by town and neighbourhood, hazard zones, earthquake odds, land prices and official rents.'};
const scriptJson = o => JSON.stringify(o).replace(/</g, '\\u003c');
function linkHeader(files) {
  const lib = NATROUTES.lib, base = NATROUTES.base;
  return [`<${lib.deck}>; rel=preload; as=script`, `<${lib.topo}>; rel=preload; as=script`,
    ...['japan.json', 'regions.json', ...files].map(f => `<${base}${f}>; rel=preload; as=fetch; crossorigin`)].join(', ');
}
async function page(req, env, url) {
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  let route = HOME, status = 200, files = [];
  if (parts.length) {
    const r = NATROUTES.routes[parts[0]], sub = parts.slice(1);
    if (r && (!sub.length || (r.t === 'm' && sub.length <= 2 && sub.every(x => /^[a-z0-9-]{1,60}$/.test(x))))) {
      const nice = sub.length ? sub[0].split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ') + (sub[1] ? ' ' + sub[1] : '') + ', ' : '';
      route = {...r, sub, title: nice + r.title};
      files = NATROUTES.pre[parts[0]] || [];
    } else {
      status = 404;
      route = {t: '404', path: url.pathname, title: 'Page not found', desc: 'No page at this address. Search for a place in Japan instead.'};
    }
  }
  const asset = await env.ASSETS.fetch(new Request(new URL('/', url)));
  const title = route.t === 'home' ? route.title : `${route.title} | ${SITE}`;
  const desc = route.desc;
  const canon = url.origin + (route.t === '404' ? '/' : url.pathname);
  const client = {t: route.t, id: route.id, sub: route.sub, path: route.path, options: route.options, labels: route.labels};
  const out = new HTMLRewriter()
    .on('title', {element(e) { e.setInnerContent(title); }})
    .on('meta[name="description"]', {element(e) { e.setAttribute('content', desc); }})
    .on('script[src="/config.js"]', {element(e) { e.replace(`<script>window.SLM_CONFIG=${scriptJson(configObj(env))};window.SLM_ROUTE=${scriptJson(client)};</script>`, {html: true}); }})
    .on('head', {element(e) {
      e.append(`<link rel="canonical" href="${canon}"><meta property="og:type" content="website"><meta property="og:site_name" content="${SITE}">`
        + `<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${canon}"><meta name="twitter:card" content="summary">`, {html: true});
    }})
    .transform(asset);
  const headers = new Headers(out.headers);
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('cache-control', 'no-cache');
  headers.set('link', linkHeader(files));
  headers.delete('etag');
  return new Response(out.body, {status, headers});
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));

// ---------- national data and libraries: brotli files made at build time (quality 11) ----------
async function precompressed(req, env, url) {
  if (url.pathname.endsWith('.br') || !/\bbr\b/.test(req.headers.get('accept-encoding') || '')) return env.ASSETS.fetch(req);
  const r = await env.ASSETS.fetch(new Request(new URL(url.pathname + '.br', url), {method: req.method}));
  if (!r.ok) return env.ASSETS.fetch(req);
  const type = url.pathname.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'application/json; charset=utf-8';
  return new Response(r.body, {encodeBody: 'manual', headers: {'content-type': type, 'content-encoding': 'br', 'cache-control': 'public, max-age=31536000, immutable',
    'vary': 'accept-encoding', 'access-control-allow-origin': '*', 'x-content-type-options': 'nosniff', 'etag': r.headers.get('etag') || ''}});
}
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname === '/config.js') return config(env);
    if (url.pathname === '/api/ask-eval') return askEvalPost(req, env, url);
    if (url.pathname === '/ask-eval' || url.pathname.startsWith('/ask-eval/')) return askEvalPage(req, env, url);
    if (url.pathname.startsWith('/api/')) return api(req, env, ctx, url);
    if (url.pathname === '/members' || url.pathname.startsWith('/members/')) return members(req, env, url);
    // any case is accepted, the lowercase address is the real one
    if (/[A-Z]/.test(url.pathname) && !url.pathname.startsWith('/data/') && !url.pathname.startsWith('/lib/')) {
      return new Response(null, {status: 301, headers: {location: url.pathname.toLowerCase() + url.search, 'cache-control': 'public, max-age=3600'}});
    }
    if (url.pathname.length > 1 && url.pathname.endsWith('/')) return new Response(null, {status: 301, headers: {location: url.pathname.replace(/\/+$/, '') + url.search}});
    if ((url.pathname.startsWith('/data/jp-') || url.pathname.startsWith('/lib/')) && (req.method === 'GET' || req.method === 'HEAD')) return precompressed(req, env, url);
    if ((req.method === 'GET' || req.method === 'HEAD') && !url.pathname.startsWith('/data/') && !url.pathname.startsWith('/lib/') && !/\.[a-z0-9]{2,5}$/.test(url.pathname)) return page(req, env, url);
    return env.ASSETS.fetch(req);
  },
};
