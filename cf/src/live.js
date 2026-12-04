// ---------- Cloudflare build: live sources, members rent, lazy data ----------
// Inlined by cf/build.mjs into the page's main script block, so it shares that block's scope
// (S, D, H, go, refresh, search, placeAt...). site/index.html itself stays artifact-safe.
const CFG = window.SLM_CONFIG || {};
const TRACK = window.SLM_TRACK || {page() {}, event() {}};
const FETCH_TIMEOUT = 8000;
const timed = () => (AbortSignal.timeout ? AbortSignal.timeout(FETCH_TIMEOUT) : undefined);

// ----- data that the first view does not need -----
const DEEP = {ready: false, p: null};
function deep() {
  if (DEEP.ready) return Promise.resolve();
  return DEEP.p = DEEP.p || Promise.all(['oaza', 'chome', 'hazard'].map(load)).then(([oaza, chome, hazard]) => {
    D.oaza = oaza; D.chome = chome; D.hazard = hazard;
    D.oazaByCode = {}; D.oaza.features.forEach(f => D.oazaByCode[f.properties.o] = f.properties);
    D.chomeByKey = {}; D.chome.features.forEach(f => D.chomeByKey[f.properties.k] = f.properties);
    applyC25([...D.oaza.features, ...D.chome.features]);
    DEEP.ready = true;
  }).catch(e => { DEEP.p = null; $('findmsg').textContent = 'Neighbourhood data could not be loaded. Check your connection and try again.'; throw e; });
}
const needsDeep = (n = {}) => (n.level || S.level) !== 'pref' || S.lens === 'haz';
let housingP = null;
function loadHousing() { if (NAT) return natHousing().then(() => { if (S.lens === 'home') refresh(); }); return housingP = housingP || loadHousing0(); }

// ----- members: market rents behind Cloudflare Access -----
let MEM = null;
const MR = () => !!(CFG.marketRent && H.data && H.data.rentMarket);
async function memberCheck() {
  document.querySelectorAll('.mr-only').forEach(el => el.hidden = !CFG.marketRent);
  if (!CFG.marketRent) return;
  // only browsers that have signed in before ask: for everyone else the request is a guaranteed 403 and a console error
  let was = false; try { was = /[?&]signedin=1/.test(location.search) || localStorage.getItem('slm-member') === '1'; } catch (e) {}
  if (!was) return;
  try {
    // logged out: Access answers with a redirect to its login page, which `manual` turns into an opaque response
    const r = await fetch('/members/rent.json', {redirect: 'manual', credentials: 'same-origin', cache: 'no-store'});
    if (r.ok && (r.headers.get('content-type') || '').includes('json')) MEM = await r.json();
  } catch (e) { MEM = null; }
  try { MEM ? localStorage.setItem('slm-member', '1') : localStorage.removeItem('slm-member'); } catch (e) {}
  if (MEM && H.data) { H.data.rentMarket = MEM.rentMarket; H.cache = null; }
  if (MEM) { syncHome(); if (S.lens === 'home') refresh(); }
}
function signInBox() {
  if (!CFG.marketRent || MEM) return '';
  return `<div class="signin"><button type="button" class="signin-btn" data-signin>Sign in with your email to see market asking rents (SUUMO and CHINTAI listing averages)</button>`
    + `<p class="note">Free. Cloudflare emails you a one-time code; there is no password. The figures above stay official either way.</p></div>`;
}
function memberLine() {
  if (!MEM) return '';
  return `<p class="note">Signed in${MEM.user && MEM.user.email ? ' as ' + esc(MEM.user.email) : ''}. Market rents are listing-portal averages (SUUMO, CHINTAI), not official figures, and are for your own use. <a href="/cdn-cgi/access/logout">Sign out</a></p>`;
}
document.addEventListener('click', e => {
  if (!e.target.closest('[data-signin]')) return;
  TRACK.event('sign_up_start');
  location.href = '/members/login';
});
const ROOMS = {1: '1 room', 2: '2 rooms', 3: '3 rooms (e.g. 2LDK)', 4: '4 rooms', 5: '5 rooms', 6: '6 rooms', '7+': '7 or more rooms'};
const officialNote = `<p class="note">2023 Housing and Land Survey (総務省): what current tenants pay on average, including long-standing leases, so it runs below today's asking rents. "Rooms" counts living rooms, so a 2LDK is 3 rooms.</p>`;
function rentPublicPref() {
  const rows = SHONAN.map(c => ({p: muniP(c), r: officialRent(c)})).filter(x => x.r).sort((a, b) => a.r.v - b.r.v);
  const lo = rows[0], hi = rows[rows.length - 1], broad = rows.filter(x => x.r.rooms !== '3');
  $('title').textContent = rows.length ? `Average rent paid in Shonan: ${yen(lo.r.v)} to ${yen(hi.r.v)} a month` : 'Rent in Shonan';
  $('lede').textContent = 'Official 2023 survey of what renting households pay, by town. Rent is published per town, so the map stays at town level.';
  return signInBox()
    + `<h2>Shonan towns, cheapest first</h2>` + bars(rows.map(x => ({label: short(x.p), v: x.r.v, txt: yen(x.r.v), go: 'c:' + x.p.c})), Math.max(1, ...rows.map(x => x.r.v)))
    + officialNote
    + (broad.length ? `<p class="note">Private rentals with 3 living rooms where published; ${broad.map(x => esc(short(x.p))).join(', ')} only publish one figure for all rentals of every size.</p>` : '');
}
function rentPublicCity(p) {
  const off = officialRent(p.c), rows = H.data.rent.rows.filter(r => r[0] === p.c && r[4] != null);
  const byRooms = rows.filter(r => r[1] === 'all' && r[2] !== 'all'), byTenure = rows.filter(r => r[2] === 'all');
  $('title').textContent = off ? `${short(p)}: average rent paid ${yen(off.v)} a month` : `${short(p)}: rent`;
  $('lede').textContent = `${p.ja}. Official 2023 Housing and Land Survey${off ? `, ${off.tenure === 'private' ? 'private rentals' : 'all rentals'}${off.rooms === '3' ? ' with 3 living rooms (2LDK, 2DK)' : ' of every size'}` : ''}.`;
  const TEN = {all: 'All rentals', private: 'Private rentals', public: 'Public housing', ur: 'UR / public corporation', company: 'Company housing'};
  let h = signInBox();
  if (byRooms.length) h += `<h2>By number of living rooms</h2><table class="t"><tbody>${byRooms.map(r => `<tr><td>${esc(ROOMS[r[2]] || r[2])}</td><td class="n">${yen(r[4])}/mo</td><td class="n note">${fmt(r[3])} homes</td></tr>`).join('')}</tbody></table>`;
  if (byTenure.length) h += `<h2>By type of landlord</h2><table class="t"><tbody>${byTenure.map(r => `<tr><td>${esc(TEN[r[1]] || r[1])}</td><td class="n">${yen(r[4])}/mo</td><td class="n note">${r[7] ? fmt(r[7]) + ' yen/m²' : ''}</td></tr>`).join('')}</tbody></table>`;
  return h + chintaiTable(p.c) + officialNote;
}
function chintaiTable(c) {
  const ch = MEM && MEM.chintai; if (!ch) return '';
  const rows = ch.rows.filter(r => r[0] === c && r[1] === S.home.rb);
  if (!rows.length) return '';
  const order = ['1R', '1K/1DK', '1LDK/2K/2DK', '2LDK/3K/3DK'];
  rows.sort((a, b) => order.indexOf(a[2]) - order.indexOf(b[2]));
  return `<h2>CHINTAI asking rents</h2><table class="t"><tbody>${rows.map(r => `<tr><td>${esc(r[2])}</td><td class="n">${yen(r[3])}/mo</td></tr>`).join('')}</tbody></table>`
    + `<p class="note">CHINTAI 家賃相場: listings within 20 minutes' walk of a station, ${S.home.rb === 'mansion' ? 'condo-type' : 'low-rise'} buildings, any age. Its layout groups differ from SUUMO's.</p>`;
}

// ----- hazard zones: GSI ハザードマップポータルサイト tiles, live -----
const GSI_HZ = 'https://disaportaldata.gsi.go.jp/raster/';
const TILE_SETS = [
  {k: 'flood', label: 'River flood, max-scale rain (national and prefectural rivers)', paths: ['01_flood_l2_shinsuishin_data']},
  {k: 'naisui', label: 'Inland flooding (rain water)', paths: ['02_naisui_data']},
  {k: 'surge', label: 'Storm surge', paths: ['03_hightide_l2_shinsuishin_data']},
  {k: 'tsunami', label: 'Tsunami', paths: ['04_tsunami_newlegend_data']},
  {k: 'slide', label: 'Landslide and debris-flow warning zones', paths: ['05_dosekiryukeikaikuiki', '05_kyukeishakeikaikuiki', '05_jisuberikeikaikuiki']},
];
const TILE_PRESET = {any: ['flood', 'naisui', 'surge', 'tsunami', 'slide'], tsu: ['tsunami'], tsu2: ['tsunami'], flood: ['flood', 'naisui'], flood05: ['flood', 'naisui'], slide: ['slide'], slideRed: ['slide'], eq60: [], eq55: []};
const TILES = {on: new Set(TILE_PRESET.any), ok: 0, fail: 0, failed: false};
const hzFallback = () => TILES.failed && dataUrl('hz/flood_14207') !== null;
async function hzTile({url, signal}) {
  let r;
  try { r = await fetch(url, {signal, mode: 'cors'}); } catch (e) { if (!signal || !signal.aborted) tileFail(); return null; }
  if (r.status === 404) { TILES.ok++; return null; } // GSI answers 404 for an empty tile
  if (!r.ok) { tileFail(); return null; }
  TILES.ok++;
  return createImageBitmap(await r.blob());
}
function tileFail() {
  TILES.fail++;
  if (!TILES.failed && TILES.fail >= 8 && TILES.ok === 0) { TILES.failed = true; legend(); refresh(); }
}
function hazardLayers(zones) {
  if (TILES.failed) {
    if (!zones) return [];
    return [['flood', 170], ['tsunami', 175], ['slide', 200]].map(([name, a]) => new deck.GeoJsonLayer({id: 'z-' + name, data: zones[name], filled: true, stroked: false, pickable: false,
      getFillColor: f => [...ZONE[name][f.properties.d], a]}));
  }
  const L = [];
  for (const t of TILE_SETS) if (TILES.on.has(t.k)) for (const path of t.paths) {
    L.push(new deck.TileLayer({id: 'hzt-' + path, data: GSI_HZ + path + '/{z}/{x}/{y}.png', minZoom: 2, maxZoom: 17, tileSize: 256, opacity: 0.72,
      maxRequests: 8, debounceTime: 250, getTileData: hzTile, pickable: false,
      renderSubLayers: props => {
        if (!props.data) return null;
        const [[w, s], [e, n]] = props.tile.boundingBox;
        return new deck.BitmapLayer(props, {data: null, image: props.data, bounds: [w, s, e, n]});
      }}));
  }
  return L;
}
function tileLegend() {
  if (TILES.failed) return `<div class="note" style="margin-top:6px">${hzFallback() ? 'Live hazard tiles are unavailable; showing our stored zones for the Shonan towns.' : 'The live hazard map tiles (GSI) could not be loaded right now. Try again later.'}</div>`;
  const on = TILE_SETS.filter(t => TILES.on.has(t.k));
  if (!on.length) return `<div class="note" style="margin-top:6px">${S.hz.startsWith('eq') ? 'Earthquake shaking has no zone map; open a chome for the value at that exact point.' : 'No zone layers selected.'}</div>`;
  const water = on.some(t => t.k !== 'slide'), slide = on.some(t => t.k === 'slide');
  const sw = (c, l) => `<span><i style="background:rgb(${c})"></i>${l}</span>`;
  // colours read from the GSI tiles themselves and matched to the portal's published legend
  return (water ? `<div class="note" style="margin-top:6px">Water depth</div><div class="sw">${sw('247,245,169', 'under 0.5 m')}${sw('255,216,192', '0.5 to 3 m')}${sw('255,183,183', '3 to 5 m')}${sw('255,145,145', '5 m or more')}</div>` : '')
    + (slide ? `<div class="sw">${sw('250,230,0', 'Landslide zone')}${sw('250,40,0', 'Special (red) zone')}</div>` : '')
    + `<div class="note" style="margin-top:4px">Official <a href="https://disaportal.gsi.go.jp/hazardmapportal/hazardmap/copyright/opendata.html" target="_blank" rel="noopener">legend</a>. 出典：ハザードマップポータルサイト</div>`;
}
function presetTiles() { TILES.on = new Set(TILE_PRESET[S.hz] || []); syncTileSel(); }
function syncTileSel() {
  const box = $('tilesel'); if (!box) return;
  box.hidden = !(S.zones && S.lens === 'haz');
  box.querySelectorAll('input[data-t]').forEach(i => i.checked = TILES.on.has(i.dataset.t));
}
(() => {
  const box = $('tilesel'); if (!box) return;
  box.innerHTML = '<legend class="note">Zones from the national hazard map portal</legend>'
    + TILE_SETS.map(t => `<label class="check"><input type="checkbox" data-t="${t.k}"> ${esc(t.label)}</label>`).join('');
  box.addEventListener('change', e => { const i = e.target.closest('[data-t]'); if (!i) return; i.checked ? TILES.on.add(i.dataset.t) : TILES.on.delete(i.dataset.t); refresh(); });
})();

// ----- search: postcode (zipcloud) and kanji addresses (GSI) -----
let qSeq = 0;
const isPostcode = t => /^〒?\s*\d{3}\s*[-‐−ー]?\s*\d{4}$/.test(t.normalize('NFKC').trim());
async function searchLive(q) {
  const t = q.normalize('NFKC').trim();
  $('findmsg').textContent = '';
  if (isPostcode(t)) return postcodeSearch(t.replace(/\D/g, ''));
  const local = await search(q);
  if (local.length || t.length < 2 || !/[぀-ヿ㐀-鿿]/.test(t)) return local;
  return gsiSearch(t);
}
async function postcodeSearch(pc) {
  const label = `〒${pc.slice(0, 3)}-${pc.slice(3)}`;
  $('findmsg').textContent = `Looking up ${label}…`;
  let res;
  try {
    const r = await fetch(`https://zipcloud.ibsnet.co.jp/api/search?zipcode=${pc}`, {signal: timed()});
    res = (await r.json()).results;
  } catch (e) { $('findmsg').textContent = 'The postcode service did not answer. Try the neighbourhood name instead.'; return []; }
  if (!res || !res.length) { $('findmsg').textContent = `No address is registered for ${label}.`; return []; }
  const inMap = x => NAT || x.prefcode === '14';
  if (!res.some(inMap)) { $('findmsg').textContent = `${label} is in ${res[0].address1}${res[0].address2}. This map covers Kanagawa for now.`; return []; }
  $('findmsg').textContent = '';
  const out = [];
  for (const x of res.filter(inMap)) {
    const town = x.address3.replace(/[（(].*$/, '').replace(/以下に掲載がない場合|の次に番地がくる場合/g, '').trim();
    const hit = (await search(x.address2 + town))[0];
    if (hit) { out.push({...hit, name: town ? hit.name : x.address2, sub: `${label} · ${hit.sub}`}); continue; }
    const g = (await gsiSearch(x.address1 + x.address2 + town))[0];
    if (g) out.push({...g, sub: `${label} · ${x.address2}`});
  }
  return out.slice(0, 8);
}
async function gsiSearch(t) {
  try {
    const r = await fetch(`https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(t)}`, {signal: timed()});
    const a = await r.json();
    return a.filter(x => x.geometry && x.geometry.coordinates).sort((x, y) => NAT ? 0 : (y.properties.title.startsWith('神奈川県') ? 1 : 0) - (x.properties.title.startsWith('神奈川県') ? 1 : 0)).slice(0, 8)
      .map(x => ({name: NAT ? x.properties.title : x.properties.title.replace(/^神奈川県/, ''), sub: 'GSI address search', lon: x.geometry.coordinates[0], lat: x.geometry.coordinates[1]}));
  } catch (e) { return []; }
}

// ----- earthquake probability at a point: J-SHIS, live -----
const JSHIS = new Map();
function jshisPoint(chp) {
  // a searched or clicked point is used as is; for My location we send the chome centre, never the device position
  const pt = S.point && S.point.k === chp.k && S.point.src !== 'me' ? S.point : null;
  if (pt) return {lon: pt.lon, lat: pt.lat, exact: true};
  const f = D.chome.features.find(x => x.properties.k === chp.k);
  const [lon, lat] = centroid(f); return {lon, lat, exact: false};
}
function jshisBox(chp) {
  const pt = jshisPoint(chp);
  return `<div class="live" id="jshis" data-k="${esc(chp.k)}"><h2>Earthquake ${pt.exact ? 'at this exact point' : 'at the centre of this chome'}</h2><p class="note">Asking J-SHIS…</p></div>`;
}
async function fillJshis(chp) {
  const el = $('jshis'); if (!el || el.dataset.k !== chp.k) return;
  const pt = jshisPoint(chp), key = pt.lon.toFixed(5) + ',' + pt.lat.toFixed(5);
  const ask = () => fetch(`https://www.j-shis.bosai.go.jp/map/api/pshm/Y2024/AVR/TTL_MTTL/meshinfo.geojson?position=${key}&epsg=4326`, {signal: timed()})
    .then(r => r.json()).then(d => (d.features && d.features[0] && d.features[0].properties) || null);
  // one retry: the request can be dropped while the map is busy fetching hazard tiles
  if (!JSHIS.has(key)) JSHIS.set(key, ask().catch(() => new Promise(r => setTimeout(r, 800)).then(ask)).catch(() => { JSHIS.delete(key); return null; }));
  const p = await JSHIS.get(key);
  const now = $('jshis'); if (!now || now.dataset.k !== chp.k) return;
  const out = now.querySelector('p');
  if (!p || p.T30_I60_PS == null) { out.textContent = 'J-SHIS did not return a value for this point right now.'; return; }
  const v = k => +p[k] * 100, stored = hzRow('k', chp.k);
  out.innerHTML = `Chance of shaking within 30 years: <b>${pct(v('T30_I60_PS'), 0)}</b> for 6-lower or stronger, <b>${pct(v('T30_I55_PS'), 0)}</b> for 5-upper or stronger.`
    + ` <span class="note">Live from J-SHIS (NIED), 2024 model, 250 m mesh ${esc(p.meshcode || '')}${stored && stored[hzIdx('eq60')] != null ? `; the chome figure in the bars is ${pct(stored[hzIdx('eq60')], 0)}` : ''}.</span>`;
}

// ----- analytics: virtual page views for in-app navigation -----
let lastPath = null;
function trackNav() {
  const view = {res: 'residents', haz: 'safety', home: 'housing'}[S.lens];
  const path = NAT ? location.pathname + `?view=${view}` : (S.level === 'pref' ? '/' : S.level === 'city' ? `/city/${S.city}` : S.level === 'oaza' ? `/area/${S.oaza}` : `/chome/${S.chome}`) + `?view=${view}`;
  if (lastPath === null) { lastPath = path; return; } // the tag's own page view covers the first screen
  if (path === lastPath) return;
  lastPath = path;
  TRACK.page(path, $('title').textContent);
}

// ----- privacy note: list the tags that are actually active -----
(() => {
  const el = $('trk-list'); if (!el) return;
  const on = [CFG.ga4 && 'Google Analytics 4 (Google LLC)', CFG.googleAds && 'Google Ads conversion tag (Google LLC)', CFG.metaPixel && 'Meta Pixel (Meta Platforms, Inc.)',
    CFG.xPixel && 'X Pixel (X Corp.)', CFG.tiktokPixel && 'TikTok Pixel (TikTok)'].filter(Boolean);
  el.textContent = on.length
    ? `Analytics and advertising tags in use: ${on.join('; ')}. They receive the page address, your IP address, browser details and their own cookie IDs, to count visits and measure ad results.${CFG.consentBanner ? ' They load only after you accept.' : ''}`
    : 'No analytics or advertising tags are active on this site right now.';
})();

async function postBoot() {
  deep().catch(() => {});
  const wantRent = location.hash === '#rent', signed = /[?&]signedin=1/.test(location.search);
  $('l-home').addEventListener('pointerenter', () => loadHousing(), {once: true});
  if (wantRent) { S.lens = 'home'; S.home.mode = 'rent'; syncHome(); loadHousing(); refresh(); }
  await memberCheck();
  if (signed) {
    history.replaceState(null, '', location.pathname + (wantRent ? '#rent' : ''));
    if (MEM) TRACK.event('sign_up');
    else $('findmsg').textContent = 'Sign-in did not finish. Try again from the Rent view under Housing.';
  }
}
