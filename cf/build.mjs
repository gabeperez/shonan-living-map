// Builds cf/dist (public static site) from ../site. Run before every deploy: `bun build.mjs` or `node build.mjs`; `npm run deploy` does both.
// site/ is read only. Data is copied fresh each time, so edits to site/data/* ship on the next deploy.
//   --with-hz   also ship site/data/hz/* as a fallback for when the live GSI hazard tiles fail
import fs from 'node:fs';
import {translateJS, translateHTML, loadCat} from './i18n.mjs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.join(HERE, '..', 'site');
const DIST = path.join(HERE, 'dist');
const JA_CAT = loadCat(), JA_SEEN = new Set();
const BUILD = path.join(HERE, '.build');
const WITH_HZ = process.argv.includes('--with-hz');

// files the page loads by name; anything else in site/data is not shipped
const PUBLIC = ['meta', 'kanagawa', 'oaza', 'chome', 'hazard', 'neighbours', 'rail', 'stations', 'addr', 'popTrend', 'housing', 'life', 'nb14'];
const MARKET = /suumo|chintai|rentMarket/i;

fs.rmSync(DIST, {recursive: true, force: true});
fs.mkdirSync(path.join(DIST, 'data'), {recursive: true});
fs.mkdirSync(BUILD, {recursive: true});

const hash = buf => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10);
const manifest = {};
function emit(name, buf) {
  const file = `${name}.${hash(buf)}.json`;
  const out = path.join(DIST, 'data', file);
  fs.mkdirSync(path.dirname(out), {recursive: true});
  fs.writeFileSync(out, buf);
  manifest[name] = `/data/${file}`;
}

// ---------- data ----------
for (const name of PUBLIC) emit(name, fs.readFileSync(path.join(SITE, 'data', name + '.json')));
// market rents (SUUMO, CHINTAI) were removed on 2026-12-05 (code at git tag archive/market-rent); keep them from coming back by accident
if (MARKET.test(fs.readFileSync(path.join(SITE, 'data', 'housing.json'), 'utf8'))) throw new Error('housing.json has market-rent data again; rebuild it without SUUMO');

if (WITH_HZ) {
  for (const f of fs.readdirSync(path.join(SITE, 'data', 'hz'))) if (f.endsWith('.json')) emit('hz/' + f.replace(/\.json$/, ''), fs.readFileSync(path.join(SITE, 'data', 'hz', f)));
}

// ---------- page ----------
let html = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8');
const read = f => fs.readFileSync(path.join(HERE, 'src', f), 'utf8');
let patched = 0;
function patch(find, repl) {
  const n = html.split(find).length - 1;
  if (n !== 1) throw new Error(`patch anchor found ${n} times (want 1). site/index.html changed? Anchor:\n${find.slice(0, 160)}`);
  html = html.replace(find, () => repl);
  patched++;
}

// head: description, config + tracking (before any other script), extra styles
patch('<title>Shonan Living Map</title>', `<title>Shonan Living Map</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%230b1a20'/%3E%3Cpath d='M6 24h5V14H6zm7 0h5V8h-5zm7 0h5V17h-5z' fill='%23f08a62'/%3E%3C/svg%3E">
<meta name="description" content="3D map of Shonan and Kanagawa: who lives where, hazard zones, sale prices and official rents, from Japanese government data.">
<script src="/config.js"></script>
<script>${read('track.js')}</script>`);
patch('@media(prefers-reduced-motion:reduce)', read('extra.css') + '\n' + read('ask.css') + '\n' + read('compare.css') + '\n@media(prefers-reduced-motion:reduce)');

// controls
patch('<button id="l-home" data-l="home" aria-pressed="false" disabled title="Loading prices…">Housing</button>', '<button id="l-home" data-l="home" aria-pressed="false">Housing</button>');
patch('<label class="check"><input type="checkbox" id="zones" checked> Show hazard zones on the map</label>',
  '<label class="check"><input type="checkbox" id="zones" checked> Show hazard zones on the map</label>\n      <fieldset id="tilesel" class="tilesel" hidden></fieldset>');

// sources and privacy
patch(`<li>SUUMO <a href="https://suumo.jp/chintai/soba/kanagawa/">家賃相場</a> (asking-rent averages by city, layout, walk time and building age), a commercial listing portal rather than an official source.</li>`,
  `<li>出典：<a href="https://disaportal.gsi.go.jp/hazardmapportal/hazardmap/copyright/opendata.html">ハザードマップポータルサイト</a> (国土交通省・国土地理院). The hazard zones on the map are its open-data tiles (river flood including national rivers, inland flooding, storm surge, tsunami, sediment-disaster zones), loaded live and overlaid semi-transparently: ハザードマップポータルサイトのオープンデータを加工して作成.</li>
        <li>Live lookups: earthquake probability for a chosen point from the <a href="https://www.j-shis.bosai.go.jp/">J-SHIS</a> API (NIED); kanji address search from the 国土地理院 address search; postcodes from <a href="https://zipcloud.ibsnet.co.jp/doc/api">zipcloud</a> (Japan Post data).</li>`);
patch(`  </aside>`, `    <details class="src" id="privacy">
      <summary>Privacy and tracking</summary>
      <p>Your location never leaves your browser. My location is used on your device to find your chome; the earthquake lookup then sends the centre of that chome, not your position.</p>
      <p><b>外部送信について</b> (information sent to other companies, under Japan's Telecommunications Business Act). To draw the map, your browser fetches files from these services, which receive your IP address, browser details and the area on screen: Google Fonts (typefaces), 国土地理院 (hazard map tiles and address search), NIED J-SHIS (earthquake value for a point you choose), zipcloud (only when you search a postcode) and Cloudflare (hosting).</p>
      <p id="trk-list"></p>
    </details>
  </aside>`);

// ---------- script ----------
const urls = JSON.stringify(manifest);
patch(`const zoneCache = {};`, `const zoneCache = {};
// content-hashed data files: new data gets a new URL, so long browser caching never shows stale figures
function dataUrl(name) { const m = ${urls}; return m[name] || null; }`);
patch('const r = await fetch(`data/${name}.json`); if (!r.ok) throw new Error(name);',
  'const u = dataUrl(name); if (!u) throw new Error(name); const r = await fetch(u); if (!r.ok) throw new Error(name);');

// hazard zones: live GSI tiles anywhere in the view, stored polygons only as a fallback
patch(`const flat = S.zones && S.lens === 'haz' && lvlDeep && zones;`, `const flat = S.zones && S.lens === 'haz';`);
patch(`  if (flat) {
    for (const [name, a] of [['flood', 170], ['tsunami', 175], ['slide', 200]]) {
      L.push(new deck.GeoJsonLayer({id: 'z-' + name, data: zones[name], filled: true, stroked: false, pickable: false,
        getFillColor: f => [...ZONE[name][f.properties.d], a]}));
    }
  }`, `  if (flat) L.push(...hazardLayers(zones));`);
patch(`  if (S.zones && S.lens === 'haz' && S.level !== 'pref' && SHONAN.includes(S.city)) {`, `  if (hzFallback() && S.zones && S.lens === 'haz' && S.level !== 'pref' && SHONAN.includes(S.city)) {`);
patch(`  $('zones').disabled = S.level === 'pref' || !SHONAN.includes(S.city);`, `  $('zones').disabled = false; syncTileSel();`);
patch(`  if (S.lens === 'haz' && S.zones && S.level !== 'pref') {
    const s = (c, l) => \`<span><i style="background:rgb(\${c})"></i>\${l}</span>\`;
    sw = \`<div class="sw">\${s(ZONE.tsunami[2], 'Tsunami')}\${s(ZONE.flood[2], 'Flood')}\${s(ZONE.flood[3], 'Flood 3 m+')}\${s(ZONE.slide[1], 'Landslide')}\${s(ZONE.slide[2], 'Red zone')}</div>\`;
  }`, `  if (S.lens === 'haz' && S.zones) sw = tileLegend();`);
patch(`$('hz').addEventListener('change', e => { S.hz = e.target.value; refresh(); });`, `$('hz').addEventListener('change', e => { S.hz = e.target.value; presetTiles(); refresh(); });`);

// lazy data: neighbourhood, chome and hazard files load after the first paint
patch(`function go(n) {
  const prev = {...S};`, `function go(n) {
  if (!DEEP.ready && needsDeep(n)) { document.body.style.cursor = 'progress'; deep().then(() => { document.body.style.cursor = ''; go(n); }); return; }
  const prev = {...S};`);
patch(`  refresh();
}
async function refresh() {
  LEG = null;
  panel();`, `  refresh(); trackNav();
}
async function refresh() {
  if (!DEEP.ready && needsDeep()) await deep();
  LEG = null;
  panel();`);
patch(`function placeAt(lon, lat, label, me) {`, `function placeAt(lon, lat, label, me) {
  if (!DEEP.ready) { deep().then(() => placeAt(lon, lat, label, me)); return; }`);
patch(`const FILES = ['meta', 'kanagawa', 'oaza', 'chome', 'hazard', 'neighbours', 'rail', 'stations'];`, `const FILES = ['meta', 'kanagawa', 'neighbours', 'rail', 'stations'];`);
patch(`  D.oazaByCode = {}; D.oaza.features.forEach(f => D.oazaByCode[f.properties.o] = f.properties);
  D.chomeByKey = {}; D.chome.features.forEach(f => D.chomeByKey[f.properties.k] = f.properties);
`, '');
patch(`  applyC25([...D.oaza.features, ...D.chome.features]);\n`, '');
patch(`  syncHome(); loadHousing();`, `  syncHome(); postBoot();`);
patch(`async function loadHousing() {
  try { H.data = await load('housing');`, `async function loadHousing0() {
  try { H.data = await load('housing');`);
patch(`S.lens = b.dataset.l; document.querySelectorAll('.lens button').forEach(x => x.setAttribute('aria-pressed', x === b)); refreshSoon(); });`,
  `S.lens = b.dataset.l; document.querySelectorAll('.lens button').forEach(x => x.setAttribute('aria-pressed', x === b)); if (S.lens === 'home') loadHousing(); if (S.lens === 'haz') syncTileSel(); refreshSoon(); trackNav(); });`);

// the housing panel asks for its data itself, so a deep link (#rent) that opens before the prefecture is known still loads it
patch(`function homeWait() { $('title').textContent = 'Housing prices';`, `function homeWait() { loadHousing(); $('title').textContent = 'Housing prices';`);
// rent: the official 2023 survey (MR() is always false since market rents were removed)
patch(`function rentRow(c, layout = S.home.rl) {`, `function rentRow(c, layout = S.home.rl) {
  if (!MR()) return null;`);
patch(`const rentCities = () => new Set(H.data.rentMarket.rows.map(r => r[0]));`, `const rentCities = () => new Set(MR() ? H.data.rentMarket.rows.map(r => r[0]) : []);`);
patch(`if (S.home.mode === 'rent') { if (kind !== 'm') return null; const v = rentRow(p.c); return v == null ? null : {v, n: null}; }`,
  `if (S.home.mode === 'rent') { if (kind !== 'm') return null; const v = MR() ? rentRow(p.c) : (officialRent(p.c) || {}).v; return v == null ? null : {v, n: null}; }`);
patch(`let homeName = () => __JA ?`, `let homeName = () => S.home.mode === 'rent' && !MR() ? 'average rent paid, 2023 survey' : __JA ?`);
patch(`  if (S.home.mode === 'rent') {
    const have = rentCities(), rows`, `  if (S.home.mode === 'rent' && !MR()) return rentPublicPref();
  if (S.home.mode === 'rent') {
    const have = rentCities(), rows`);
patch(`.map(x => ({label: short(x.p), v: x.r.v, txt: yen(x.r.v)})), 140000);`, `.map(x => ({label: short(x.p), v: x.r.v, txt: yen(x.r.v)})), 140000);`);
patch(`  if (S.home.mode === 'rent') {
    const v = rentRow(p.c), off`, `  if (S.home.mode === 'rent' && !MR()) return rentPublicCity(p);
  if (S.home.mode === 'rent') {
    const v = rentRow(p.c), off`);
patch(`H.data && !rentCities().has(p.c)`, `H.data && MR() && !rentCities().has(p.c)`);
patch(`(S.home.mode === 'rent' ? 'SUUMO asking-rent 相場, city level' :`, `(S.home.mode === 'rent' ? '2023 Housing and Land Survey, average rent paid' :`);
patch(`$('h-buy').hidden = h.mode !== 'buy'; $('h-rent').hidden = h.mode !== 'rent';`, `$('h-buy').hidden = h.mode !== 'buy'; $('h-rent').hidden = h.mode !== 'rent' || !MR();`);

// search: postcodes and GSI fallback; J-SHIS point value in the chome panel
patch(`qTimer = setTimeout(async () => { if (!D.munis) return; results = await search($('q').value); cursor = results.length ? 0 : -1; showResults(); }, 120);`,
  `qTimer = setTimeout(async () => { if (!D.munis) return; const mine = ++qSeq, v = $('q').value, r = await searchLive(v); if (mine !== qSeq) return; results = r; cursor = results.length ? 0 : -1; showResults(); }, isPostcode($('q').value) ? 60 : 160);`);
patch(`No match. Try the neighbourhood name, e.g. 鵠沼海岸 or Kugenuma Kaigan.`, `No match. Try a neighbourhood (鵠沼海岸, Kugenuma Kaigan), a kanji address or a 7-digit postcode.`);
patch(`  S.pin = {lon, lat, label, me: !!me};
  const c = muni.properties.c;
  const ch = SHONAN.includes(c) && D.chome.features.find(f => f.properties.c === c && inFeature(lon, lat, f));`, `  S.pin = {lon, lat, label, me: !!me};
  const c = muni.properties.c;
  const ch = SHONAN.includes(c) && D.chome.features.find(f => f.properties.c === c && inFeature(lon, lat, f));
  S.point = ch ? {lon, lat, src: me ? 'me' : 'search', k: ch.properties.k} : null;`);
patch(`function onClick({object, layer}) {`, `function onClick({object, layer, coordinate}) {`);
patch(`  else if (sc.fkind === 'k') { if (p.o !== S.oaza)`, `  else if (sc.fkind === 'k') { if (coordinate) S.point = {lon: coordinate[0], lat: coordinate[1], src: 'click', k: p.k}; if (p.o !== S.oaza)`);
patch(`  $('body').innerHTML = fn[li](cp, op, chp);
  drawCharts();`, `  $('body').innerHTML = fn[li](cp, op, chp) + (S.level === 'chome' && chp ? jshisBox(chp) : '');
  drawCharts();
  if (S.level === 'chome' && chp) fillJshis(chp);`);

// the rest of the live code shares the main script's scope
patch(`// ---------- boot ----------`, read('live.js') + '\n' + read('national.js') + `\n// ---------- boot ----------`);


// ---------- national mode ----------
// japan/web (built by japan/*.py) ships as one content-hashed folder: any data change gives every file a new URL,
// so all of it can be cached for a year. Raw downloads in japan/raw are never copied.
const JWEB = path.join(HERE, '..', 'japan', 'web');
const jfiles = [];
(function walk(d) { for (const f of fs.readdirSync(d, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name))) { const q = path.join(d, f.name); if (f.isDirectory()) walk(q); else if (f.name.endsWith('.json')) jfiles.push(q); } })(JWEB);
const jh = crypto.createHash('sha256');
for (const f of jfiles) { jh.update(path.relative(JWEB, f)); jh.update(fs.readFileSync(f)); }
const JDIR = `jp-${jh.digest('hex').slice(0, 10)}`;
for (const f of jfiles) { const out = path.join(DIST, 'data', JDIR, path.relative(JWEB, f)); fs.mkdirSync(path.dirname(out), {recursive: true}); fs.copyFileSync(f, out); }
const NATBASE = `/data/${JDIR}/`;
// libraries: self-hosted and hashed (one origin, one connection, cached for a year)
const LIB = {};
fs.mkdirSync(path.join(DIST, 'lib'), {recursive: true});
for (const [k, f] of [['deck', 'deck.gl-9.1.14-slm.min.js'], ['topo', 'topojson-client-3.1.0.min.js']]) {
  const buf = fs.readFileSync(path.join(HERE, 'vendor', f)), name = f.replace(/\.min\.js$/, `.${hash(buf)}.min.js`);
  fs.writeFileSync(path.join(DIST, 'lib', name), buf); LIB[k] = `/lib/${name}`;
}
// ---------- Ask panel: index and code, hashed; nothing loads until a visitor opens Ask ----------
const ASKIX = path.join(HERE, '..', 'japan', 'out', 'ask', 'ask.json');
if (!fs.existsSync(ASKIX)) throw new Error('japan/out/ask/ask.json is missing: run `python3 japan/build_ask.py`');
// model tiers (src/ask-tiers.json): empty = quick answers only, so no model runtime or worker is shipped. The eval in cf/ask-eval
// found no in-browser model that beat the rules parser; weights would come from Hugging Face, never from here.
const ASK_TIERS = JSON.parse(fs.readFileSync(path.join(HERE, 'src', 'ask-tiers.json'), 'utf8'));
const ASK_MODEL = Object.keys(ASK_TIERS).length > 0;
const ASK = {};
for (const [k, file, buf] of [['core', 'ask-core.js', Buffer.from(read('ask-core.js'))], ['ask', 'ask.js', Buffer.from(translateJS(read('ask.js'), JA_CAT, JA_SEEN))], ['index', 'ask-index.json', fs.readFileSync(ASKIX)],
  ...(ASK_MODEL ? [['worker', 'ask-worker.js', Buffer.from(read('ask-worker.js'))], ['webllm', 'web-llm-0.2.89.js', fs.readFileSync(path.join(HERE, 'vendor', 'web-llm-0.2.89.js'))]] : [])]) {
  const name = file.replace(/(\.[a-z]+)$/, `.${hash(buf)}$1`);
  fs.writeFileSync(path.join(DIST, 'lib', name), buf); ASK[k] = `/lib/${name}`;
}
for (const t of Object.values(ASK_TIERS)) if (t.runtime === 'webllm') t.lib = ASK.webllm;
const HOODS_LIB = {dir: null, files: []};
// neighbourhood names for Ask (japan/build_ask_hoods.py), in buckets so a question fetches only what its characters could start.
// The bucket functions are ask-core.js A.hoodBucketJ / A.hoodBucketR.
{
  const HOODS = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'japan', 'out', 'ask', 'hoods.json'), 'utf8'));
  const core = {}; new Function('globalThis', read('ask-core.js'))(core);
  const AC = core.ASK_CORE, buckets = {};
  for (const r of HOODS) {
    const ks = new Set([AC.hoodBucketJ(r[1].normalize('NFKC').replace(/^ヵ/, 'カ')[0])]);
    if (r[2] && r[2].length >= 5 && /^[a-z]{2}/.test(r[2])) ks.add(AC.hoodBucketR(r[2]));
    for (const k of ks) (buckets[k] = buckets[k] || []).push(r);
  }
  const dir = `hoods-${hash(Buffer.from(JSON.stringify(buckets)))}`;
  fs.mkdirSync(path.join(DIST, 'lib', dir), {recursive: true});
  for (const [k, rows] of Object.entries(buckets)) fs.writeFileSync(path.join(DIST, 'lib', dir, k + '.json'), JSON.stringify(rows));
  HOODS_LIB.dir = `/lib/${dir}`; HOODS_LIB.files = Object.keys(buckets).map(k => `/lib/${dir}/${k}.json`);
}
// eval harness: served by the Worker only under /ask-eval/<token>
fs.mkdirSync(path.join(DIST, 'ask-eval'), {recursive: true});
for (const f of ['index.html', 'questions.json', 'holdout.json']) fs.copyFileSync(path.join(HERE, 'ask-eval', f), path.join(DIST, 'ask-eval', f));
for (const f of ['ask-core.js', 'ask-worker.js']) fs.copyFileSync(path.join(HERE, 'src', f), path.join(DIST, 'ask-eval', f));
fs.copyFileSync(ASKIX, path.join(DIST, 'ask-eval', 'ask.json'));
fs.copyFileSync(path.join(HERE, '..', 'japan', 'out', 'ask', 'hoods.json'), path.join(DIST, 'ask-eval', 'hoods.json'));
// routes for the Worker: slug -> page; plus what each page should preload
const routes = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'japan', 'routes.json'), 'utf8'));
const regionsJ = JSON.parse(fs.readFileSync(path.join(JWEB, 'regions.json'), 'utf8')).regions;
const pre = {};
for (const [slug, r] of Object.entries(routes)) {
  const files = [];
  if (r.t === 'p') files.push(`p/${r.id}.json`, `h/${r.id}.json`);
  if (r.t === 'm') { const pp = r.id.slice(0, 2); files.push(`p/${pp}.json`, `h/${pp}.json`, `c/${r.id}.json`); }
  if (r.t === 'r') { const g = regionsJ.find(x => x.slug === r.id); const pp = g.pref; files.push(`p/${pp}.json`, `h/${pp}.json`); const c0 = g.codes[0]; if (c0.length > 5 || g.codes.length === 1) files.push(`c/${c0.slice(0, 5)}.json`); }
  pre[slug] = files.filter(f => fs.existsSync(path.join(JWEB, f)));
}
const labels = {};
for (const [slug, r] of Object.entries(routes)) if (r.t === 'm') labels[slug] = r.title.replace(/ \([^)]*\)$/, '');
for (const r of Object.values(routes)) if (r.t === 'a') r.labels = Object.fromEntries(r.options.map(o => [o, labels[o] || o]));
// pre-compressed copies at maximum brotli; the Worker serves them with encodeBody 'manual' (smaller than on-the-fly)
const zlib = await import('node:zlib');
let brIn = 0, brOut = 0;
const brFiles = [...jfiles.map(f => path.join(DIST, 'data', JDIR, path.relative(JWEB, f))), ...Object.values(LIB).map(u => path.join(DIST, u)), ...Object.values(ASK).map(u => path.join(DIST, u)), ...HOODS_LIB.files.map(u => path.join(DIST, u))];
for (const f of brFiles) {
  const buf = fs.readFileSync(f);
  // cached by content, so a deploy only compresses files that changed
  const cp = path.join(BUILD, 'br', crypto.createHash('sha256').update(buf).digest('hex') + '.br');
  let br;
  if (fs.existsSync(cp)) br = fs.readFileSync(cp);
  else { br = zlib.brotliCompressSync(buf, {params: {[zlib.constants.BROTLI_PARAM_QUALITY]: buf.length > 2e6 ? 9 : 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length}}); fs.mkdirSync(path.dirname(cp), {recursive: true}); fs.writeFileSync(cp, br); }
  fs.writeFileSync(f + '.br', br); brIn += buf.length; brOut += br.length;
}
console.log(`brotli: ${brFiles.length} files, ${(brIn / 1e6).toFixed(1)} MB -> ${(brOut / 1e6).toFixed(1)} MB`);
fs.writeFileSync(path.join(BUILD, 'routes.json'), JSON.stringify({base: NATBASE, lib: LIB, routes, pre}));

patch(`<script src="https://unpkg.com/deck.gl@9.1.14/dist.min.js"></script>`, `<script src="${LIB.deck}"></script>\n<script src="${LIB.topo}"></script>`);
patch(`<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@500;600;700&family=Zen+Kaku+Gothic+New:wght@400;500;700&display=swap" rel="stylesheet">`,
  `<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@500;600;700&family=Zen+Kaku+Gothic+New:wght@400;500;700&display=swap" rel="stylesheet" media="print" onload="this.media='all'">`);
patch(`<h1 id="title">Living in Shonan</h1>`, `<h1 id="title">Living in Japan</h1>`);
patch(`Loading official statistics for Kanagawa Prefecture…`, `Loading official statistics for Japan…`);
patch(`title="Start over: the whole map, search cleared">Start over</button>`, `title="Start over: all of Japan, search cleared">Start over</button>`);
patch(`<li>Kanagawa Prefecture, <a href="https://www.pref.kanagawa.jp/docs/k2w/cnt/f4695/index.html">`, `<li>Ministry of Internal Affairs and Communications, <a href="https://www.soumu.go.jp/main_sosiki/jichi_gyousei/daityo/jinkou_jinkoudoutai-setaisuu.html">resident register population</a> (住民基本台帳), 1 Jan 2014 to 1 Jan 2026: total, Japanese and foreign residents by municipality, all of Japan.</li>
        <li>MLIT National Land Numerical Information: municipal boundaries (N03, 1 Jan 2026) and official land prices (L01 地価公示 1 Jan 2026, L02 地価調査 1 Jul 2026) for all prefectures. Hazard-zone shares (A40, A31a-25 with the national-river files, A33-25) are computed prefecture by prefecture; the panel says where they are not done yet.</li>
        <li>Kanagawa Prefecture, <a href="https://www.pref.kanagawa.jp/docs/k2w/cnt/f4695/index.html">`);
patch(`// content-hashed data files:`, `const NAT = ${JSON.stringify({base: NATBASE})};\n// content-hashed data files:`);
patch(`function scene() {
  const munis = D.munis.features;`, `function scene() {
  if (NAT) { const s = natScene(); if (s) return s; }
  const munis = NAT ? natMunis() : D.munis.features;`);
patch(`L.push(new deck.GeoJsonLayer({id: 'base', data: D.munis.features,`, `L.push(new deck.GeoJsonLayer({id: 'base', data: NAT ? natBase() : D.munis.features,`);
patch(`  L.push(new deck.GeoJsonLayer({id: 'rail', data: D.rail,`, `  if (D.rail) L.push(new deck.GeoJsonLayer({id: 'rail', data: D.rail,`);
patch(`  if (lvlDeep) {
    const b = D.cityBox[S.city];`, `  if (lvlDeep && S.city && D.stations.length) {
    const b = D.cityBox[S.city];`);
patch(`  const lab = D.munis.features.filter(f => f.properties.shonan && (!lvlDeep || f.properties.c !== S.city)).map(f => f.properties);`,
  `  const lab = NAT ? natLabels(lvlDeep) : D.munis.features.filter(f => f.properties.shonan && (!lvlDeep || f.properties.c !== S.city)).map(f => f.properties);`);
patch(`getPosition: p => { const v = !lvlDeep ? val('m', p) : null; return [...D.muniCentre[p.c], v == null ? 300 : 60 + norm(v, fs) * 2600 + 200]; },
    getText: p => p.en.replace(' (Town)', ''),`, `getPosition: p => { const top = !lvlDeep || S.level === 'japan', v = top ? val(S.level === 'japan' ? 'p' : 'm', p) : null; return [...(D.muniCentre[p.c] || [0, 0]), v == null ? 300 : 60 + norm(v, fs) * sc.H + 200]; },
    ...(NAT ? {characterSet: 'auto', extensions: [new deck.CollisionFilterExtension()], collisionEnabled: true, getCollisionPriority: p => p.pop || 0, collisionTestProps: {sizeScale: 2}} : {}),
    getText: p => p.en.replace(/ \\((Town|Village)\\)/, ''),`);
patch(`function val(kind, p) {\n`, `function val(kind, p) {\n  if (kind === 'p') return natPrefVal(p);\n`);
patch(`  const m = kind === 'm' ? S.metric : smallMetric();\n  return m === 'count'`, `  const m = kind === 'm' || kind === 'p' ? S.metric : smallMetric();\n  return m === 'count'`);
patch(`const m = kind === 'm' ? S.metric : smallMetric(), n = whoNoun();`, `const m = kind === 'm' || kind === 'p' ? S.metric : smallMetric(), n = whoNoun();`);
patch(`const name = kind === 'm' ?`, `const name = kind === 'm' || kind === 'p' ?`);
patch(`if (S.lens === 'res') extra = kind === 'm' ?`, `if (S.lens === 'res') extra = kind === 'm' || kind === 'p' ?`);
patch(`  if (S.lens === 'home') { const i = homeInfo(kind, p);`, `  if (S.lens === 'home' && kind !== 'p') { const i = homeInfo(kind, p);`);
patch(`function onClick({object, layer, coordinate}) {
  if (!object || !layer || !object.properties) return;`, `function onClick({object, layer, coordinate}) {
  if (!object || !layer || !object.properties) return;
  if (NAT && natClick(object, layer)) return;`);
patch(`function go(n) {
  if (!DEEP.ready`, `function go(n) {
  if (NAT && natGo(n)) return;
  if (!DEEP.ready`);
patch(`  refresh(); trackNav();
}`, `  refresh(); if (NAT) natUrl(); trackNav();
}`);
patch("const crumbs = [`<button data-nav=\"pref\">Kanagawa</button>`];", "const crumbs = NAT ? natCrumbs() : [`<button data-nav=\"pref\">Kanagawa</button>`];");
patch(`  if (S.level === 'chome' && chp) fillJshis(chp);
  legend();
}`, `  if (S.level === 'chome' && chp) fillJshis(chp);
  legend();
  if (window.SLM_CMP) window.SLM_CMP.sync();
}`);
patch(`  CHARTS.clear();\n`, `  CHARTS.clear();\n  if (NAT) { const nb = natBody(cp, op, chp); if (nb != null) { $('body').innerHTML = withProfile(nb); drawCharts(); legend(); if (window.SLM_CMP) window.SLM_CMP.sync(); return; } }\n`);
patch(`  $('body').innerHTML = fn[li](cp, op, chp) +`, `  $('body').innerHTML = (NAT ? natPrefix() : '') + fn[li](cp, op, chp) +`);
// a picked nationality or visa group: its profile leads the Residents panel
patch(`  $('body').innerHTML = (NAT ? natPrefix() : '') + fn[li](cp, op, chp) + (S.level === 'chome' && chp ? jshisBox(chp) : '');`, `  $('body').innerHTML = withProfile((NAT ? natPrefix() : '') + fn[li](cp, op, chp) + (S.level === 'chome' && chp ? jshisBox(chp) : ''));`);
patch(`go(n === 'pref' ? {level: 'pref'} :`, `go(n === 'japan' ? {level: 'japan'} : n === 'pref' ? {level: 'pref', region: null} :`);
patch(`  if (k === 'c') go({level: 'city', city: v});`, `  if (k === 'p') go({level: 'pref', pref: v}); else if (k === 'r') go(regionNav(v)); else if (k === 'c') go({level: 'city', city: v});`);
patch(`go({level: 'pref'}); });`, `go({level: NAT ? 'japan' : 'pref'}); });`);
patch(`lvl = (__JA ? {m: '市区町村', o: '地区', k: '丁目'} : {m: 'municipality', o: 'neighbourhood', k: 'chome'})[sc.fkind];`, `lvl = (__JA ? {p: '都道府県', m: '市区町村', o: '地区', k: '丁目'} : {p: 'prefecture', m: 'municipality', o: 'neighbourhood', k: 'chome'})[sc.fkind];`);
patch(`  if (S.lens === 'res' && sc.fkind !== 'm' && sc.ckind === 'm') src +=`, `  if (NAT) src = natLegendSrc(sc, src);\n  if (S.lens === 'res' && sc.fkind !== 'm' && sc.fkind !== 'p' && sc.ckind === 'm') src +=`);
patch(`function homeInfo(kind, p) {\n  if (!H.data) return null;`, `function homeInfo(kind, p) {\n  if (!H.data || kind === 'p') return null;`);
patch(`if (SHONAN.includes(c)) push(yAll`, `if (SH12.includes(c)) push(yAll`);
patch(`  if (SHONAN.includes(p.c)) {
    const oz = D.oaza.features.map(f => f.properties).filter(o => o.c === p.c).map(o => ({o, i: st.o[o.o]}))`, `  if (SH12.includes(p.c)) {
    const oz = D.oaza.features.map(f => f.properties).filter(o => o.c === p.c).map(o => ({o, i: st.o[o.o]}))`);
patch(`async function search(q) {\n`, `async function search(q) {\n  if (NAT) return natSearch(q);\n`);
patch(`async function addrIndex() {\n  if (ADDR) return ADDR;`, `async function addrIndex() {\n  if (NAT) return natNames();\n  if (ADDR) return ADDR;`);
patch(`  placeAt(r.lon, r.lat, r.name);\n}`, `  if (r.nav) { go(r.nav); return; }\n  placeAt(r.lon, r.lat, r.name);\n}`);
patch(`function placeAt(lon, lat, label, me) {\n`, `function placeAt(lon, lat, label, me) {\n  if (NAT) return natPlaceAt(lon, lat, label, me);\n`);
patch("  if (!POP) return `<div class=\"pending\">Population history", "  if (!POP) return NAT && S.pref !== '14' ? '' : `<div class=\"pending\">Population history");
patch("residents (Kanagawa ${pct(D.kanaTrend[2026] / D.kanaPop * 100)}).` + (g != null", "residents (${NAT ? esc(PP().en) : 'Kanagawa'} ${pct(D.kanaTrend[2026] / D.kanaPop * 100)}).` + (g != null");
patch(`(async () => {\n  try { const res = await Promise.all(FILES.map(load));`, `(async () => {\n  if (NAT) return natBoot();\n  try { const res = await Promise.all(FILES.map(load));`);

// Ask + Compare: hooks for pins, shared lazy index loader, and Ask/Compare UI
patch('  if (S.pin) {', '  if (window.ASK_HL && window.askPins) L.push(...window.askPins());\n  if (window.CMP_HL && window.cmpPins) L.push(...window.cmpPins());\n  if (S.pin) {');
patch(`(async () => {\n  if (NAT) return natBoot();`, `// ---------- Ask + Compare ----------
// the page script is one block; Ask and Compare reach its state through this
let _ixP = null;
window.SLM_API = {get S() { return S; }, get D() { return D; }, get H() { return H; }, get C() { return C; },
  go, fly, regionNav, ensureCity, refresh, fmt, pct, yen, centroid, short, HZ_KEYS, jget: typeof jget === 'function' ? jget : null,
  loadIndex: () => _ixP || (_ixP = fetch(window.ASK_LIBS.index).then(r => { if (!r.ok) throw new Error('index'); return r.json(); }).catch(e => { _ixP = null; throw e; }))};
window.ASK_LIBS = ${JSON.stringify({core: ASK.core, ask: ASK.ask, worker: ASK.worker, index: ASK.index, hoods: HOODS_LIB.dir, tiers: ASK_TIERS})};
${read('compare.js')}
(function askStub() {
  const find = document.querySelector('.find'); if (!find || !window.Worker) return;
  const b = document.createElement('button'); b.type = 'button'; b.id = 'ask-open';
  b.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg><span><b>Ask a question about the map</b><small>e.g. Where do most Americans live?</small></span>';
  b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', 'ask');
  const msg = $('findmsg') || find; msg.after(b);
  const sec = document.createElement('section'); sec.id = 'ask'; sec.hidden = true; sec.setAttribute('aria-label', 'Ask about the map'); b.after(sec);
  const js = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  let p = null;
  b.addEventListener('click', () => {
    const open = sec.hidden; sec.hidden = !open; b.hidden = open; b.setAttribute('aria-expanded', String(open));
    if (!open) { b.focus(); return; }
    p = p || js(ASK_LIBS.core).then(() => js(ASK_LIBS.ask));
    p.then(() => window.ASK.open(sec)).catch(e => { console.error('Ask panel', e); p = null; sec.textContent = 'The Ask panel could not be loaded. Check your connection and try again.'; });
  });
})();
(async () => {\n  if (NAT) return natBoot();`);
fs.mkdirSync(BUILD, {recursive: true}); fs.writeFileSync(path.join(BUILD, 'index.en.html'), html); // what i18n.mjs reads to list strings
html = translateHTML(html, JA_CAT, JA_SEEN);
// visa status names in Japanese (ISA's own names), for the status lists the page shows
{ const ix = JSON.parse(fs.readFileSync(ASKIX, 'utf8')), m = {}; for (const g of ix.groups) (g[2] || []).forEach((en, i) => { if (g[3] && g[3][i]) m[en] = g[3][i]; });
  html = html.replace('</head>', `<script>window.STATUS_JA=${JSON.stringify(m)};</script>\n</head>`); }
fs.writeFileSync(path.join(DIST, 'index.html'), html);
{ const missing = [...JA_SEEN].filter(k => !(k in JA_CAT)); if (missing.length) console.log(`i18n: ${missing.length} strings have no Japanese yet (node i18n.mjs lists them)`); }
fs.copyFileSync(path.join(HERE, 'src', '_headers'), path.join(DIST, '_headers'));
if (fs.existsSync(path.join(HERE, 'src', 'og.gif'))) fs.copyFileSync(path.join(HERE, 'src', 'og.gif'), path.join(DIST, 'og.gif'));

const size = f => fs.statSync(f).size;
let total = 0; for (const u of Object.values(manifest)) total += size(path.join(DIST, u));
console.log(`patches ${patched}, data files ${Object.keys(manifest).length} (${(total / 1e6).toFixed(1)} MB raw), index.html ${(size(path.join(DIST, 'index.html')) / 1e3).toFixed(0)} KB${WITH_HZ ? ', hz fallback included' : ''}`);
