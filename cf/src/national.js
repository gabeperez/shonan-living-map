// ---------- national mode: all 47 prefectures, drilled one file at a time ----------
// Inlined by cf/build.mjs into the page's main script block (shares S, D, H, go, refresh, panels...).
// Active only when the build sets NAT (the deployed site); site/index.html alone stays the Kanagawa page.
const SH12 = [...SHONAN];
const NATQ = new Map();
// every national file is fetched once; prefetches on hover land in the same promise
function jget(path) {
  if (!NATQ.has(path)) NATQ.set(path, fetch(NAT.base + path).then(r => { if (!r.ok) throw new Error(path); return r.json(); }).then(jaNames).catch(e => { NATQ.delete(path); throw e; }));
  return NATQ.get(path);
}
const SMALL = new Set(), PLOADED = new Set();
const hasSmall = c => SMALL.has(c);
const prefOf = c => String(c).slice(0, 2);
const PP = () => D.prefP[S.pref];
const hzFull = pp => !!(D.hzFull && D.hzFull[pp]);
const regionBy = slug => D.regions.find(r => r.slug === slug);
const regionMuni = r => r.codes.length === 1 && r.codes[0].length === 5 ? r.codes[0] : null;
const centreOf = b => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const HZ_EMPTY = HZ_KEYS.map(() => null);
const expandHz = (row, eqOnly) => eqOnly ? HZ_KEYS.map((k, i) => k === 'eq60' ? row[0] : k === 'eq55' ? row[1] : null) : row;

async function ensurePref(pp) {
  if (PLOADED.has(pp)) return;
  const [p, h] = await Promise.all([jget(`p/${pp}.json`), jget(`h/${pp}.json`)]);
  if (PLOADED.has(pp)) return;
  for (const f of p.features) {
    const q = f.properties; if (q.nodata) continue;
    q.pp = pp; D.munis.features.push(f);
    D.muniByCode[q.c] = q; D.cityBox[q.c] = bbox([f]); D.muniCentre[q.c] = centreOf(D.cityBox[q.c]); D.cityCensus[q.c] = q.census;
    if (q.census25) D.meta.census2025.city[q.c] = q.census25;
  }
  for (const lvl of ['m', 'o', 'k']) for (const [id, row] of Object.entries(h[lvl] || {})) D.hazard[lvl][id] = expandHz(row, h.eqOnly);
  D.hzFull[pp] = !h.eqOnly; D.prefFc[pp] = p;
  PLOADED.add(pp);
}
async function ensureCity(c) {
  if (SMALL.has(c)) return;
  const pp = prefOf(c); await ensurePref(pp);
  const m = D.muniByCode[c]; if (!m || !m.small) return;
  const t = await jget(`c/${c}.json`); if (SMALL.has(c)) return;
  const chome = topojson.feature(t, t.objects.chome).features;
  chome.forEach(f => { f.properties.c = c; D.chomeByKey[f.properties.k] = f.properties; });
  const byO = {};
  t.objects.chome.geometries.forEach(g => (byO[g.properties.o] = byO[g.properties.o] || []).push(g));
  const oaza = Object.entries(t.oaza || {}).filter(([o]) => byO[o]).map(([o, q]) => ({type: 'Feature', properties: {...q, o, c}, geometry: topojson.merge(t, byO[o])}));
  oaza.forEach(f => D.oazaByCode[f.properties.o] = f.properties);
  applyC25([...oaza, ...chome]);
  D.chome.features.push(...chome); D.oaza.features.push(...oaza);
  if (t.unmatched25) Object.assign(C25.unmatched, t.unmatched25);
  SMALL.add(c);
}
async function natHousing(pp = S.pref) {
  if (!pp) return;
  if (H.pp === pp && (H.data || H.busy)) return;  // loaded, or already on its way
  H.pp = pp; H.data = null; H.cache = null; H.busy = true;
  let d;
  try {
    if (pp === '14') { d = await load('housing'); }
    else d = await jget(`l/${pp}.json`);
  } catch (e) { H.busy = false; H.pp = null; $('l-home').title = 'Housing data could not be loaded'; return; }
  H.busy = false;
  if (H.pp !== pp) return;
  // official land price medians per municipality and neighbourhood, used where sale prices are not in yet
  const med = {m: {}, o: {}}, acc = {m: {}, o: {}};
  for (const r of d.landPrice.rows) if (r[8] === 'residential') { (acc.m[r[5]] = acc.m[r[5]] || []).push(r[2]); if (r[6]) (acc.o[r[6]] = acc.o[r[6]] || []).push(r[2]); }
  for (const k of ['m', 'o']) for (const [id, a] of Object.entries(acc[k])) med[k][id] = {v: median(a), n: a.length};
  d.landMed = med; H.data = d; H.cache = null; H.busy = false;
}
const noSales = () => NAT && H.data && !H.data.sales && S.home.mode === 'buy';
function natLandInfo(kind, p) {
  const t = H.data.landMed; const i = kind === 'm' ? t.m[p.c] : t.o[p.o];
  return i && (kind === 'm' || i.n >= 1) ? {v: i.v, n: null, land: i.n} : null;
}

// ---------- navigation ----------
function natGo(n) {
  const lvl = n.level || S.level;
  const city = n.city || ((lvl === 'oaza' || lvl === 'chome') ? String(n.oaza || n.chome || '').slice(0, 5) || S.city : lvl === 'city' ? S.city : null);
  if (city && (lvl === 'oaza' || lvl === 'chome') && !n.city) n.city = city;
  const reg = lvl === 'region' ? regionBy(n.region || S.region) : null;
  const pp = n.pref || (city && lvl !== 'japan' && lvl !== 'pref' ? prefOf(city) : reg ? reg.pref : lvl === 'pref' ? S.pref : null);
  if (n._loaded) delete n._loaded;
  else {
    const need = [];
    if (pp && !PLOADED.has(pp)) need.push(ensurePref(pp));
    if (city && (lvl === 'city' || lvl === 'oaza' || lvl === 'chome') && !SMALL.has(city)) need.push(ensureCity(city));
    if (reg && !regionMuni(reg) && reg.codes[0].length > 5) need.push(ensureCity(reg.codes[0].slice(0, 5)));
    if (S.lens === 'home' && pp && H.pp !== pp) need.push(natHousing(pp));
    if (isSel() && (whoMissing(pp || null))) need.push(whoEnsure(pp || null).catch(() => {}));
    if (pp === '14' && !POP) need.push(load('popTrend').then(d => { POP = d; }).catch(() => {}));
    if (need.length) {
      document.body.style.cursor = 'progress';
      Promise.all(need).then(() => { document.body.style.cursor = ''; go({...n, _loaded: true}); })
        .catch(() => { document.body.style.cursor = ''; $('findmsg').textContent = 'That area could not be loaded. Check your connection and try again.'; });
      return true;
    }
  }
  if (pp) S.pref = pp;
  if (!('region' in n)) S.region = null;
  if (!('notice' in n)) S.notice = null;
  if (S.pref) { D.kanaTrend = D.prefP[S.pref].trend; D.kanaPop = D.prefP[S.pref].pop; }
  if (lvl === 'japan' || lvl === 'pref' || lvl === 'region') {
    const prev = {...S};
    Object.assign(S, n, {city: null, oaza: null, chome: null});
    if (lvl === 'japan') { S.pref = null; fly(D.japanHome, 20); }
    else if (lvl === 'pref') fly(S.region === 'shonan' ? bbox(D.munis.features.filter(f => SH12.includes(f.properties.c))) : PP().home, 30);
    else {
      const r = regionBy(S.region); S.pref = r.pref;
      const fs = r.codes[0].length === 5 ? D.munis.features.filter(f => r.codes.includes(f.properties.c)) : regionChome(r);
      if (prev.region !== S.region || prev.level !== 'region') fly(bbox(fs), 60);
    }
    refresh(); natUrl(); trackNav();
    return true;
  }
  return false;
}
function regionChome(r) {
  const o = new Set(r.codes.filter(c => c.length === 9)), k = new Set(r.codes.filter(c => c.length === 11));
  return D.chome.features.filter(f => o.has(f.properties.o) || k.has(f.properties.k));
}
function regionNav(slug) {
  const r = regionBy(slug); if (!r) return {level: 'japan'};
  if (slug === 'shonan') return {level: 'pref', pref: '14', region: 'shonan'};
  const m = regionMuni(r); if (m) return {level: 'city', city: m, region: slug};
  return {level: 'region', region: slug};
}
function natNav(route) {
  if (!route || route.t === 'home') return go({level: 'japan'});
  if (route.t === 'cmp') {
    go({level: 'japan'});
    if (window.SLM_CMP && route.slugs && route.slugs.length) window.SLM_CMP.openFromSlugs(route.slugs, false);
    return;
  }
  if (route.t === 'p') return go({level: 'pref', pref: route.id});
  if (route.t === 'r') return go(regionNav(route.id));
  if (route.t === 'm') {
    const sub = route.sub || [];
    if (!sub.length) return go({level: 'city', city: route.id});
    ensureCity(route.id).then(() => {
      const o = D.oaza.features.map(f => f.properties).find(q => q.c === route.id && q.ro === sub[0]);
      if (!o) return go({level: 'city', city: route.id});
      const k = sub[1] && o.o + String(+sub[1]).padStart(2, '0');
      if (k && D.chomeByKey[k]) go({level: 'chome', city: route.id, oaza: o.o, chome: k}); else go({level: 'oaza', city: route.id, oaza: o.o});
    }).catch(() => go({level: 'city', city: route.id}));
    return;
  }
  return go({level: 'japan', notice: route});
}
let natPop = false;
function natPath() {
  if (S.notice) return location.pathname;
  if (S.level === 'japan') return '/';
  if (S.region && (S.level === 'pref' || S.level === 'region' || (S.level === 'city' && regionMuni(regionBy(S.region)) === S.city))) return '/' + S.region;
  if (S.level === 'pref') return '/' + PP().slug;
  const m = D.muniByCode[S.city]; if (!m) return '/';
  let p = '/' + m.slug;
  const o = S.oaza && D.oazaByCode[S.oaza];
  if (o && o.ro && (S.level === 'oaza' || S.level === 'chome')) p += '/' + o.ro + (S.level === 'chome' && S.chome ? '/' + (+S.chome.slice(9)) : '');
  return p;
}
function natUrl() {
  if (window.SLM_CMP && window.SLM_CMP.isOpen()) return;
  const nav = {level: S.level, pref: S.pref, region: S.region, city: S.city, oaza: S.oaza, chome: S.chome, who: S.who};
  const path = natPath(), url = path + whoQS() + location.hash;
  document.title = ($('title').textContent || 'Japan') + ' | Japan Living Map';
  if (natPop) return;
  if (!history.state || !history.state.nav) history.replaceState({nav}, '', url);
  else if (path !== location.pathname) history.pushState({nav}, '', url);
  else history.replaceState({nav}, '', url);
}
addEventListener('popstate', e => {
  if (!NAT || !e.state || !e.state.nav) return;
  natPop = true;
  const n = {...e.state.nav}; if (!n.region) n.region = null;
  if (n.who) S.who = normWho(n.who); delete n.who;
  try { go(n); } finally { setTimeout(() => { natPop = false; }, 0); }
});
// a prefecture or town's file starts loading when the pointer rests on it
let hoverT = null;
function natHover({object, layer}) {
  clearTimeout(hoverT);
  if (!object || !layer || !object.properties) return;
  const p = object.properties;
  hoverT = setTimeout(() => {
    if (S.level === 'japan' && p.p) { jget(`p/${p.p}.json`).catch(() => {}); jget(`h/${p.p}.json`).catch(() => {}); }
    else if (p.c && p.small && !SMALL.has(p.c) && !p.o) jget(`c/${p.c}.json`).catch(() => {});
  }, 90);
}
function natClick(object, layer) {
  const p = object.properties;
  if (S.level === 'japan') { if (p.p) go({level: 'pref', pref: p.p}); return true; }
  if (S.level === 'region' && layer.id === 'ctx') { go({level: 'oaza', city: p.c, oaza: p.o}); return true; }
  if (S.level === 'pref' && (layer.id === 'focus' || layer.id === 'base')) { go({level: 'city', city: p.c}); return true; }
  return false;
}

// ---------- map ----------
function natMunis() { return D.munis.features.filter(f => f.properties.pp === S.pref); }
function natScene() {
  if (S.level === 'japan') return {focus: D.japanMain || D.japan.features, fkind: 'p', ctx: [], ckind: 'p', H: 90000};
  const span = b => Math.max(b[2] - b[0], b[3] - b[1]);
  if (S.level === 'pref') {
    const fs = natMunis(); fs.forEach(f => f.properties.shonan = S.region === 'shonan' ? SH12.includes(f.properties.c) : true);
    const b = S.region === 'shonan' ? [139.0, 35.2, 139.6, 35.5] : PP().home;
    return {focus: fs, fkind: 'm', ctx: [], ckind: 'm', H: Math.min(30000, Math.max(2600, span(b) * 5200))};
  }
  if (S.level === 'region') {
    const r = regionBy(S.region);
    if (r.codes[0].length === 5) { const fs = natMunis(); return {focus: fs.filter(f => r.codes.includes(f.properties.c)), fkind: 'm', ctx: fs.filter(f => !r.codes.includes(f.properties.c)), ckind: 'm', H: 2600}; }
    const focus = regionChome(r), inR = new Set(focus.map(f => f.properties.o)), city = r.codes[0].slice(0, 5);
    return {focus, fkind: 'k', ctx: D.oaza.features.filter(f => f.properties.c === city && !inR.has(f.properties.o)), ckind: 'o', H: 420};
  }
  return null;
}
function natBase() { return S.level === 'japan' ? [] : natMunis(); }
function natLabels(deep) {
  if (S.level === 'japan') return D.japan.features.map(f => f.properties);
  return natMunis().map(f => f.properties).filter(p => !deep || p.c !== S.city).sort((a, b) => (b.pop || 0) - (a.pop || 0)).slice(0, 60);
}
function natPrefVal(p) {
  if (S.lens === 'res') return muniVal(p);
  if (S.lens === 'haz') { const v = p.hz && p.hz[hzIdx(S.hz)]; return S.hz.startsWith('eq') || p.hzFull ? v : null; }
  if (S.lens === 'life') return lifeVal(p.p, true);
  const h = p.housing; if (!h) return null;
  return S.home.mode === 'rent' ? h.rent : h.land;
}

// ---------- panels ----------
function natCrumbs() {
  const c = ['<button data-nav="japan">Japan</button>'];
  if (S.level === 'japan' || !S.pref) return c;
  const pe = esc(PP().en), r = S.region && regionBy(S.region);
  c.push('<span>›</span>' + (S.level === 'pref' && !r ? `<b>${pe}</b>` : `<button data-nav="pref">${pe}</button>`));
  if (r && (S.level === 'pref' || S.level === 'region')) c.push(`<span>›</span><b>${esc(r.name_en)}</b>`);
  return c;
}
const pctChg = (a, b) => a && b != null ? (b >= a ? '+' : '') + pct((b / a - 1) * 100, 0) : '–';
// headline change: "+38%" / "−5%", nothing when there is no earlier figure
const chg = (a, b) => a && b != null ? (b >= a ? '+' : '−') + pct(Math.abs((b / a - 1) * 100), 0) : '';
const shareOf = c => c && c.pop ? c.for / c.pop * 100 : null;
function natNotice() {
  const n = S.notice; if (!n) return '';
  if (n.t === 'a') return `<div class="pending"><b>Several places share this name.</b> Pick one:<div class="rows" style="margin-top:6px">${n.options.map(o => `<a class="row" href="/${esc(o)}" style="color:var(--acc)">${esc(n.labels && n.labels[o] || o)}</a>`).join('')}</div></div>`;
  return `<div class="pending"><b>No page at ${esc(n.path || location.pathname)}.</b> Search for a place above, or pick a prefecture on the map.</div>`;
}
function featuredList() {
  const rows = D.regions.map(r => { const a = r.census['2020'], b = r.census['2025']; return {r, a, b, g: a.for && b.for ? b.for / a.for - 1 : null}; });
  return `<h2>Featured areas</h2><div class="rows">` + rows.map(x => `<a class="row" href="/${esc(x.r.slug)}" data-route="${esc(x.r.slug)}"><span class="t">${esc(x.r.name_en)}</span><span class="note">${esc(x.r.name_ja)}</span><span class="v">${fmt(x.b.for)} foreign</span></a>`).join('') + `</div>`
    + `<p class="note">Foreign residents in the 2025 Census (1 Oct 2025). Featured areas are a starting list of places people ask about, not a ranking.</p>`
    + `<h2>Featured areas by foreign-resident growth, 2020 to 2025 Census</h2>` + bars(rows.filter(x => x.g != null).sort((a, b) => b.g - a.g).map(x => ({label: x.r.name_en, v: Math.max(0, x.g * 100), txt: pctChg(x.a.for, x.b.for), go: 'r:' + x.r.slug})), Math.max(...rows.map(x => x.g * 100)));
}
function resJapan() {
  const n = D.japan.national, t = n.trend, s = shareOf(n);
  const c = chg(t['2021'], t['2026']);
  $('title').textContent = `Japan: ${fmt(n.for)} foreign residents${c ? (__JA ? '、' : ', ') + c : ''}`;
  $('lede').textContent = `Resident register, 1 Jan 2026: ${pct(s)} of ${fmt(n.pop)} residents${c ? `; ${c} since Jan 2021` : ''}. Click a prefecture to open its towns.`;
  const rank = D.japan.features.map(f => ({p: f.properties, v: muniVal(f.properties)})).filter(r => r.v != null).sort((a, b) => b.v - a.v);
  const fast = n.fast.slice(0, 12);
  return natNotice() + `<div class="figs"><div class="fig"><b>${fmt(n.for)}</b><small>foreign residents, Jan 2026</small></div><div class="fig"><b>${pct(s)}</b><small>of ${fmt(n.pop)} residents</small></div><div class="fig"><b>${pctChg(t['2021'], t['2026'])}</b><small>since Jan 2021</small></div></div>`
    + whoHere(natAll(), 'Japan')
    + `<h2>Prefectures by ${esc(measureName('m'))}${S.who !== 'all' ? ': ' + esc(whoLabel()) : ''}</h2>`
    + bars(rank.map(r => ({label: r.p.en, v: Math.abs(r.v), txt: fmtVal(r.v, 'm'), go: 'p:' + r.p.p})), Math.max(...rank.map(r => Math.abs(r.v))))
    + (isSel() ? `<p class="note">Nationality and visa counts: Immigration Services Agency, ${ISA_DATE}; shares use the Jan 2026 population.</p>` : '')
    + whoCompare(D.japan.features.map(f => f.properties), 'Prefecture', p => p.en, p => 'p:' + p.p)
    + featuredList()
    + `<h2>Fastest-growing foreign populations, 2021 to 2026</h2>` + bars(fast.map(r => ({label: `${r[2].replace(' (Town)', '').replace(' (Village)', '')}`, v: (r[5] / r[4] - 1) * 100, txt: pctChg(r[4], r[5]), go: 'c:' + r[0]})), (fast[0][5] / fast[0][4] - 1) * 100)
    + `<p class="note">Municipalities with 1,000 or more foreign residents on 1 Jan 2026, by change in foreign residents since 1 Jan 2021 (resident register).</p>`
    + foreignChart(t, 'Foreign residents in Japan');
}
function hazJapan() {
  const k = S.hz, eq = k.startsWith('eq');
  const rows = D.japan.features.map(f => f.properties).map(p => ({p, v: natPrefVal(p)}));
  const have = rows.filter(r => r.v != null).sort((a, b) => a.v - b.v), miss = rows.filter(r => r.v == null);
  $('title').textContent = eq ? `${HZ_SHORT[k]}: by prefecture` : `${HZ_SHORT[k]}: share of land, by prefecture`;
  $('lede').textContent = eq ? 'Probability of at least that shaking within 30 years (J-SHIS 2024), averaged over each prefecture\'s land from its chome.' : 'Share of land inside the government\'s assumed hazard zones. The zones themselves are drawn for all of Japan when you tick Show hazard zones.';
  return `<h2>Lowest first</h2>` + bars(have.map(r => ({label: r.p.en, v: r.v, txt: pct(r.v, 0), go: 'p:' + r.p.p})), Math.max(1, ...have.map(r => r.v)), 'risk')
    + (miss.length ? `<p class="note">Hazard-zone exposure not computed for these prefectures yet: ${miss.map(r => esc(r.p.en)).join(', ')}. Their earthquake figures and the live zone map are available.</p>` : '');
}
function lifeJapan() {
  if (!LF.data) return lifeWait();
  const i = lifeInd();
  $('title').textContent = `${i.label}, by prefecture`;
  $('lede').textContent = `Japan ${lifeFmt(LF.data.j[LF.data.cols.indexOf(S.life)])}. Official statistics for every town in Japan: pick a measure above, click a prefecture for its towns.`;
  return lifeRank(D.japan.features.map(f => f.properties), i.label, p => 'p:' + p.p) + `<p class="note">${esc(LIFE_NOTE[S.life] || '')} Prefecture figures add up their towns. Source: ${esc(LF.data.source)}.</p>`;
}
function lifePrefN() {
  if (!LF.data) return lifeWait();
  const p = PP(), i = lifeInd();
  $('title').textContent = `${p.en}: ${i.label.toLowerCase()} ${lifeFmt(lifeVal(S.pref, true))} (Japan ${lifeFmt(LF.data.j[LF.data.cols.indexOf(S.life)])})`;
  $('lede').textContent = `${p.ja}. Click a town for its full profile.`;
  return jumpChips() + lifeRank(natMunis().map(f => f.properties), i.label, q => 'c:' + q.c) + `<p class="note">${esc(LIFE_NOTE[S.life] || '')}</p>`;
}
function homeJapan() {
  const rent = S.home.mode === 'rent';
  const rows = D.japan.features.map(f => f.properties).filter(p => p.housing && (rent ? p.housing.rent : p.housing.land)).map(p => ({p, v: rent ? p.housing.rent : p.housing.land})).sort((a, b) => b.v - a.v);
  $('title').textContent = rent ? 'Average rent paid, by prefecture (2023)' : 'Official residential land price, by prefecture (2026)';
  $('lede').textContent = rent ? 'What renting households pay a month, 2023 Housing and Land Survey (private rentals with 3 living rooms where published).' : 'Median 地価公示 residential survey point, 1 Jan 2026, yen per m². Sale prices for all of Japan are coming soon; Kanagawa already has them.';
  return bars(rows.map(r => ({label: r.p.en, v: r.v, txt: rent ? yen(r.v) + '/mo' : yen(r.v) + '/m²', go: 'p:' + r.p.p})), rows[0] ? rows[0].v : 1)
    + `<div class="pending">Sale prices coming soon outside Kanagawa.</div>`;
}
function resPrefN() {
  const p = PP(), t = p.trend, s = shareOf(p);
  const c = t ? chg(t['2021'], t['2026']) : '';
  $('title').textContent = `${p.en}: ${fmt(p.for)} foreign residents${c ? (__JA ? '、' : ', ') + c : ''}`;
  $('lede').textContent = `${p.ja}. ${pct(s)} of residents (Japan ${pct(shareOf(D.japan.national))})${c ? `; ${c} since Jan 2021` : ''}. Resident register, 1 Jan 2026. Click a town for its neighbourhoods.`;
  const rank = natMunis().map(f => ({p: f.properties, v: muniVal(f.properties)})).filter(r => r.v != null).sort((a, b) => b.v - a.v);
  const top = rank.slice(0, 20), i = p.isa;
  let h = natNotice() + `<div class="figs"><div class="fig"><b>${fmt(p.for)}</b><small>foreign residents, Jan 2026</small></div><div class="fig"><b>${pct(s)}</b><small>of ${fmt(p.pop)} residents</small></div><div class="fig"><b>${pctChg(t['2021'], t['2026'])}</b><small>since Jan 2021</small></div></div>`
    + jumpChips()
    + whoHere(p, p.en)
    + `<h2>Towns by ${esc(measureName('m'))}${S.who !== 'all' ? ': ' + esc(whoLabel()) : ''}${rank.length > 20 ? ', top 20 of ' + rank.length : ''}</h2>`
    + bars(top.map(r => ({label: short(r.p), v: Math.abs(r.v), txt: fmtVal(r.v, 'm'), go: 'c:' + r.p.c})), Math.max(1e-9, ...top.map(r => Math.abs(r.v))))
    + whoCompare(natMunis().map(f => f.properties), 'Town', short, p => 'c:' + p.c);
  h += foreignChart(t, `Foreign residents in ${p.en}`);
  if (i) {
    h += `<h2>Nationalities (${ISA_DATE})</h2>` + `<p class="note">Select a row to add it to the map, or remove it.</p>` + bars(i.nat.slice(0, 12).map(n => ({label: __JA && n[3] ? n[3] : n[0], v: n[1], txt: fmt(n[1]), who: natTok(n), sel: whoHas(natTok(n))})), i.nat[0][1]);
    const gr = GROUPS.map(([k, l]) => ({label: l, v: i.grp[k] || 0, txt: pct((i.grp[k] || 0) / i.total * 100, 0), who: 'grp:' + k, sel: whoHas('grp:' + k)}));
    h += `<h2>Residence status (${ISA_DATE})</h2>` + bars(gr, Math.max(...gr.map(x => x.v)));
  }
  if (S.pref === '14') h += `<p><a class="row" href="/shonan" data-route="shonan" style="color:var(--acc)">Shonan: the original twelve-town view, with sale prices →</a></p>`;
  return h;
}
function jumpChips() {
  const j = (PP().jump || []).filter(x => x.label);
  if (!j.length) return '';
  return `<p class="note" style="margin-top:10px">Islands and outlying areas: ${j.map((x, i) => `<button class="chip" data-jump="${i}">${esc(x.en || x.label)}</button>`).join(' ')}</p>`;
}
function hazPrefN() {
  const p = PP(), k = S.hz, eq = k.startsWith('eq'), full = hzFull(S.pref);
  if (!eq && !full) {
    $('title').textContent = `${p.en}: hazard-zone exposure not computed for this prefecture yet`;
    $('lede').textContent = 'The share of land in each zone is computed prefecture by prefecture. The zones themselves are on the map now: tick Show hazard zones. Earthquake probability is available for every town.';
    const rows = natMunis().map(f => ({p: f.properties, v: hzVal('m', f.properties, 'eq60')})).filter(r => r.v != null).sort((a, b) => a.v - b.v);
    return jumpChips() + `<h2>Chance of 6-lower+ shaking within 30 years, lowest first</h2>` + bars(rows.slice(0, 25).map(r => ({label: short(r.p), v: r.v, txt: pct(r.v, 0), go: 'c:' + r.p.c})), 100, 'risk')
      + `<p class="note">J-SHIS 2024, averaged over each town's chome.</p>`;
  }
  const rows = natMunis().map(f => ({p: f.properties, v: hzVal('m', f.properties)})).filter(r => r.v != null).sort((a, b) => a.v - b.v);
  $('title').textContent = rows.length ? `${HZ_SHORT[k]}: lowest in ${short(rows[0].p)}, highest in ${short(rows[rows.length - 1].p)}` : `${p.en}: ${HZ_SHORT[k]}`;
  $('lede').textContent = eq ? `Probability of at least that shaking within 30 years (J-SHIS 2024), by town.` : `Share of each town's land inside the government's assumed ${HZ_SHORT[k].toLowerCase()}. Click a town for neighbourhood detail.`;
  const lo = rows.slice(0, 12), hi = rows.slice(-12).reverse(), max = Math.max(1, ...rows.map(r => r.v));
  return jumpChips() + `<h2>Lowest</h2>` + bars(lo.map(r => ({label: short(r.p), v: r.v, txt: pct(r.v, 0), go: 'c:' + r.p.c})), max, 'risk')
    + `<h2>Highest</h2>` + bars(hi.map(r => ({label: short(r.p), v: r.v, txt: pct(r.v, 0), go: 'c:' + r.p.c})), max, 'risk');
}
function homePrefN() {
  const p = PP();
  if (!H.data) return homeWait();
  if (S.home.mode === 'rent') {
    const rows = natMunis().map(f => ({p: f.properties, r: officialRent(f.properties.c)})).filter(x => x.r).sort((a, b) => a.r.v - b.r.v);
    $('title').textContent = rows.length ? `Average rent paid in ${p.en}: ${yen(rows[0].r.v)} to ${yen(rows[rows.length - 1].r.v)} a month` : `${p.en}: rent`;
    $('lede').textContent = 'Official 2023 Housing and Land Survey, by town (published for larger towns only).';
    return bars(rows.map(x => ({label: short(x.p), v: x.r.v, txt: yen(x.r.v), go: 'c:' + x.p.c})), Math.max(1, ...rows.map(x => x.r.v))) + officialNote;
  }
  const rows = natMunis().map(f => ({p: f.properties, i: H.data.landMed.m[f.properties.c]})).filter(x => x.i).sort((a, b) => b.i.v - a.i.v);
  $('title').textContent = `${p.en}: official residential land price, 2026`;
  $('lede').textContent = `Median of 地価公示 and 地価調査 residential points per town, yen per m².${H.data.sales ? '' : ' Sale prices for this prefecture are coming soon.'}`;
  return (H.data.sales ? '' : `<div class="pending">Sale prices coming soon for ${esc(p.en)}.</div>`) + jumpChips()
    + `<h2>Highest, top 20</h2>` + bars(rows.slice(0, 20).map(x => ({label: short(x.p), v: x.i.v, txt: yen(x.i.v) + '/m²', go: 'c:' + x.p.c})), rows[0] ? rows[0].i.v : 1)
    + landChartPref(p);
}
function landChartPref(p) {
  const t = landTrend('', 'pref'); if (!t) return '';
  const pr = project(t.years, t.values, {fitYears: 8, longRun: t.gAll});
  return `<h2>Official land price trend, ${esc(p.en)}</h2>` + chartBox({label: 'Land price', lines: [{name: 'Median residential land price', years: t.years, values: t.values, color: 'var(--acc)'}], proj: pr && {...pr, color: 'var(--acc)'}, fmt: v => yen(v) + '/m²'})
    + `<p class="note">地価公示 residential points, ${t.years[0]} to ${t.years[t.years.length - 1]}; growth measured on the same points year to year.</p>`;
}
function natHomeNoSales(cp, op, chp) {
  const land = H.data.landMed, name = chp ? chp.ja : op ? op.ja : short(cp);
  const i = op ? land.o[op.o] : land.m[cp.c];
  $('title').textContent = i ? `${name}: residential land ${yen(i.v)}/m² (2026)` : `${name}: housing`;
  $('lede').textContent = `${op ? short(cp) + '. ' : cp.ja + '. '}Official land prices; sale prices for ${esc(PP().en)} are coming soon.`;
  let h = `<div class="pending">Sale prices coming soon for ${esc(PP().en)}. Official land prices and average rents are below.</div>`;
  if (i) h += `<div class="figs"><div class="fig"><b>${yen(i.v)}</b><small>median residential land, per m²</small></div><div class="fig"><b>${fmt(i.n)}</b><small>survey points (2026)</small></div><div class="fig"><b>${op && land.m[cp.c] ? pctChg(land.m[cp.c].v, i.v) : '–'}</b><small>${op ? 'vs town median' : ''}</small></div></div>`;
  if (!op) h += landChart(cp.c, short(cp));
  const lp = landPoints(r => chp ? r[7] === chp.k : op ? r[6] === op.o : r[5] === cp.c);
  h += lp.length ? `<h2>Official land price points</h2>` + landTable(lp) : '<p class="note">No official land price survey point falls inside this area.</p>';
  const off = officialRent(cp.c);
  if (off) h += `<h2>Average rent paid (2023)</h2><p>${yen(off.v)} a month in ${esc(short(cp))}, ${off.tenure === 'private' ? 'private rentals' : 'all rentals'}${off.rooms === '3' ? ' with 3 living rooms' : ''}.</p>` + officialNote;
  return h;
}
function natHazNotComputed(cp, op, chp) {
  const name = chp ? chp.ja : op ? op.ja : short(cp), kind = chp ? 'k' : op ? 'o' : 'm', id = chp ? chp.k : op ? op.o : cp.c;
  const r = D.hazard[kind][id] || HZ_EMPTY;
  $('title').textContent = `${name}: hazard-zone exposure not computed for ${PP().en} yet`;
  $('lede').textContent = 'The zones themselves are on the map: tick Show hazard zones. Earthquake probability is below.';
  return bars(['eq60', 'eq55'].map(k => ({label: HZ_SHORT[k], v: r[hzIdx(k)], txt: pct(r[hzIdx(k)], 0)})), 100, 'risk')
    + `<p class="note">J-SHIS 2024 probability within 30 years${chp ? ', sampled at this chome' : ', averaged over its chome'}. The share of land in tsunami, flood and landslide zones is computed prefecture by prefecture; ${esc(PP().en)} is not done yet.</p>`;
}
function regionBox(r) {
  const a = r.census['2020'], b = r.census['2025'];
  const city = r.codes[0].slice(0, 5), m = D.muniByCode[city], p = D.prefP[r.pref];
  const mc20 = m && m.census, mc25 = m && m.census25, pc20 = p.census, pc25 = p.census25;
  const row = (label, c20, c25) => `<tr><td>${esc(label)}</td><td class="n">${pct(shareOf(c25), 1)}</td><td class="n">${pct(shareOf(c20), 1)}</td><td class="n">${pctChg(c20 && c20.for, c25 && c25.for)}</td></tr>`;
  return `<div class="figs"><div class="fig"><b>${fmt(b.for)}</b><small>foreign residents, Oct 2025</small></div><div class="fig"><b>${pct(shareOf(b))}</b><small>of ${fmt(b.pop)} residents</small></div><div class="fig"><b>${pctChg(a.for, b.for)}</b><small>since the 2020 Census</small></div></div>`
    + `<p class="note">${esc(r.description)}</p>`
    + `<table class="t"><thead><tr><th>Foreign share</th><th class="n">2025</th><th class="n">2020</th><th class="n">Foreign, change</th></tr></thead><tbody>`
    + row(r.name_en, a, b) + (r.codes[0].length > 5 && m ? row(short(m), mc20, mc25) : '') + row(p.en, pc20, pc25) + `</tbody></table>`
    + `<p class="note">Census 2020 (1 Oct 2020) and 2025 (1 Oct 2025, published 1 Dec 2026). The Census counts fewer foreign residents than the resident register. ${b.missing ? 'Some areas have no 2025 figure yet and are left out of 2025.' : ''}</p>`;
}
function regionPanel() {
  const r = regionBy(S.region), b = r.census['2025'];
  if (S.lens === 'res') {
    const a = r.census['2020'], c = a ? chg(a.for, b.for) : '';
    $('title').textContent = `${r.name_en}: ${fmt(b.for)} foreign residents${c ? (__JA ? '、' : ', ') + c : ''}`;
    $('lede').textContent = `${r.name_ja}. ${pct(shareOf(b))} of residents${c ? `; ${c} since the 2020 Census` : ''}. 2025 Census on 2020 neighbourhood outlines. Click a block to drill in.`;
    const items = [...D.oaza.features.map(f => f.properties).filter(o => r.codes.includes(o.o)).map(o => ({p: o, go: 'o:' + o.o})),
      ...r.codes.filter(k => k.length === 11).map(k => D.chomeByKey[k]).filter(Boolean).map(c => ({p: c, go: 'k:' + c.k}))]
      .map(x => ({...x, v: smallVal(x.p)})).filter(x => x.v != null).sort((x, y) => y.v - x.v);
    return regionBox(r) + `<h2>Neighbourhoods by ${esc(measureName('o'))}</h2>` + bars(items.map(x => ({label: x.p.ja, v: x.v, txt: fmtVal(x.v, 'o'), go: x.go})), Math.max(1e-9, ...items.map(x => x.v)));
  }
  const fs = regionChome(r);
  if (S.lens === 'haz') {
    const acc = HZ_KEYS.map(() => [0, 0]);
    fs.forEach(f => { const row = D.hazard.k[f.properties.k], a = f.properties.area || 0; if (row) row.forEach((v, i) => { if (v != null) { acc[i][0] += v * a; acc[i][1] += a; } }); });
    const v = acc.map(([s, w]) => w ? s / w : null), mrow = D.hazard.m[r.codes[0].slice(0, 5)] || HZ_EMPTY, full = hzFull(r.pref);
    $('title').textContent = full ? `${r.name_en}: ${pct(v[hzIdx('any')], 0)} of land in a hazard zone` : `${r.name_en}: earthquake ${pct(v[hzIdx('eq60')], 0)} (6-lower+, 30 years)`;
    $('lede').textContent = `Land-area average over the area's chome; ticks mark the ${short(D.muniByCode[r.codes[0].slice(0, 5)])} average.`;
    const order = (full ? ['any', 'tsu', 'flood', 'flood05', 'slide', 'eq60', 'eq55'] : ['eq60', 'eq55']);
    return bars(order.map(k => ({label: HZ_SHORT[k], v: v[hzIdx(k)], ref: mrow[hzIdx(k)], txt: pct(v[hzIdx(k)], 0), sel: k === S.hz})), 100, 'risk')
      + (full ? '' : `<p class="note">Hazard-zone exposure not computed for ${esc(D.prefP[r.pref].en)} yet; the zones are on the map with Show hazard zones.</p>`);
  }
  if (!H.data) return homeWait();
  const o = new Set(r.codes.filter(c => c.length === 9)), k = new Set(r.codes.filter(c => c.length === 11));
  const lp = landPoints(x => o.has(x[6]) || k.has(x[7]));
  $('title').textContent = `${r.name_en}: housing`;
  $('lede').textContent = 'Official land prices inside the area (2026) and the town\'s average rent paid (2023).';
  const city = r.codes[0].slice(0, 5), off = officialRent(city), res = lp.filter(x => x[8] === 'residential');
  return (H.data.sales ? '' : `<div class="pending">Sale prices coming soon for ${esc(D.prefP[r.pref].en)}.</div>`)
    + (res.length ? `<p>Median residential land price: <b>${yen(median(res.map(x => x[2])))}/m²</b> across ${res.length} survey point${!__JA && res.length > 1 ? 's' : ''}.</p>` : '')
    + (lp.length ? landTable(lp, 12) : '<p class="note">No official land price point falls inside the area.</p>')
    + (off ? `<h2>Average rent paid in ${esc(short(D.muniByCode[city]))} (2023)</h2><p>${yen(off.v)} a month.</p>` + officialNote : '');
}
// returns the panel for the national-only views; null hands over to the Shonan/Kanagawa panels
function natBody(cp, op, chp) {
  if (S.level === 'japan') return {res: resJapan, haz: hazJapan, home: homeJapan, life: lifeJapan}[S.lens]();
  if (S.level === 'region') return regionPanel();
  if (S.level === 'pref' && S.region !== 'shonan') return {res: resPrefN, haz: hazPrefN, home: homePrefN, life: lifePrefN}[S.lens]();
  if (S.level === 'pref') return null;
  if (S.lens === 'home' && noSales() && cp) return natHomeNoSales(cp, S.level !== 'city' ? op : null, S.level === 'chome' ? chp : null);
  if (S.lens === 'haz' && !S.hz.startsWith('eq') && !hzFull(S.pref) && cp) return natHazNotComputed(cp, S.level !== 'city' ? op : null, S.level === 'chome' ? chp : null);
  return null;
}
function natPrefix() {
  const r = S.region && regionBy(S.region);
  if (!r || S.level !== 'city' || regionMuni(r) !== S.city || S.lens !== 'res') return '';
  return `<h2>${esc(r.name_en)} at a glance</h2>` + regionBox(r);
}
function natLegendSrc(sc, src) {
  if (S.lens === 'life') return lifeSrc();
  if (sc.fkind === 'p') return S.lens === 'haz' ? (S.hz.startsWith('eq') ? 'J-SHIS 2024, prefecture average' : 'MLIT hazard zones; grey: not computed yet') : S.lens === 'home' ? (S.home.mode === 'rent' ? '2023 Housing and Land Survey' : '地価公示 2026, median residential point') : SMALL_WHO.includes(S.who) ? 'Resident register, 1 Jan 2026' : esc(whoLabel()) + ', ' + ISA_DATE;
  if (noSales()) return 'Official land prices 2026 (地価公示, 地価調査)' + (sc.fkind === 'k' ? '; chome show their neighbourhood' : '');
  if (S.lens === 'haz' && !S.hz.startsWith('eq') && S.pref && !hzFull(S.pref)) return 'Not computed for this prefecture yet';
  return src;
}

// ---------- search ----------
let NAMES = null;
async function natNames() {
  if (NAMES) return NAMES;
  const n = await jget('names.json');
  const strip = s => squash(s).replace(/^.*郡/, '');
  n.mk = n.munis.map(m => {
    const ja = strip(m[1]), en = squash(m[3]).replace(/\(town\)|\(village\)|ward$|city$/g, '');
    return {c: m[0], ja: m[1], en: m[3], slug: m[4], pp: m[5], keys: [ja, ja.replace(/[市町村区]$/, ''), kata(m[2] || '').replace(/^.*グン/, ''), en, m[4].replace(/-/g, '')].filter(k => k && k.length > 1)};
  });
  n.pk = n.prefs.map(p => ({pp: p[0], ja: p[1], en: p[3], keys: [squash(p[1]), squash(p[1]).replace(/[都道府県]$/, ''), squash(p[3])]}));
  return NAMES = n;
}
const ADDRP = {};
async function addrFor(pp) {
  if (ADDRP[pp]) return ADDRP[pp];
  const a = await jget(`a/${pp}.json`);
  return ADDRP[pp] = a.rows.map(r => {
    const ja = kanjiNum(r[1].normalize('NFKC')), m = ja.match(/^(.*?)(\d+)丁目$/), base = m ? m[1] : ja;
    return {c: r[0], name: r[1], n: m ? +m[2] : null, lon: r[4], lat: r[5], keys: [squash(base), kata(r[2] || '').replace(/\d+$/, ''), (r[3] || '').replace(/\s*\d+$/, '').replace(/ /g, '').toLowerCase()]};
  });
}
async function natSearch(q) {
  const N = await natNames(), {text, n} = parseQuery(q);
  if (!text) return [];
  let rest = kata(text), pref = null, city = null;
  // a place name counts only at the start or end of the query, so 'kai' inside 'kugenumakaigan' is not Kai City
  const edge = k => rest.startsWith(k) || rest.endsWith(k);
  for (const p of N.pk) for (const k of p.keys) if (k.length > 1 && edge(k) && (!pref || k.length > pref.k.length)) pref = {pp: p.pp, k};
  if (pref) rest = rest.replace(pref.k, '').replace(/^(都|道|府|県|ken|to|fu)/, '');
  for (const m of N.mk) { if (pref && m.pp !== pref.pp) continue; for (const k of m.keys) if (edge(k) && (!city || k.length > city.k.length)) city = {c: m.c, pp: m.pp, k, m}; }
  const out = [];
  // featured areas and prefectures by name
  for (const r of D.regions) if ([squash(r.name_en), squash(r.name_ja), r.slug.replace(/-/g, '')].some(k => k === rest || (rest.length > 2 && k.startsWith(rest)))) out.push({name: r.name_en, sub: `${r.name_ja} · featured area`, nav: regionNav(r.slug)});
  if (pref && !rest) out.push({name: D.prefP[pref.pp].en, sub: D.prefP[pref.pp].ja, nav: {level: 'pref', pref: pref.pp}});
  if (city) {
    rest = rest.replace(city.k, '').replace(/^(shi|machi|cho|ku|市|町|区)/, '');
    if (!rest) return [...out, {name: city.m.ja, sub: `${city.m.en}, ${D.prefP[city.pp].en}`, nav: {level: 'city', city: city.c}}];
  }
  // no town named: the prefectures already open, plus Kanagawa (the map's home)
  const pps = city ? [city.pp] : pref ? [pref.pp] : [...new Set([S.pref, ...PLOADED, '14'].filter(Boolean))];
  const scored = [];
  for (const pp of pps) {
    let rows; try { rows = await addrFor(pp); } catch (e) { continue; }
    for (const r of rows) {
      if (city && r.c !== city.c) continue;
      let best = 0;
      for (const k of r.keys) { if (!k) continue; if (k === rest) best = Math.max(best, 6); else if (k.startsWith(rest)) best = Math.max(best, 4); else if (rest.startsWith(k) && k.length > 1) best = Math.max(best, 3); else if (rest.length > 1 && k.includes(rest)) best = Math.max(best, 2); }
      if (!best) continue;
      if (n != null) best += r.n === n ? 3 : r.n == null ? 0.5 : -1; else best += r.n == null ? 1 : 0;
      scored.push([best, r]);
    }
  }
  const mname = c => { const m = N.mk.find(x => x.c === c); return m ? `${m.en}, ${D.prefP[m.pp].en}` : ''; };
  out.push(...scored.sort((a, b) => b[0] - a[0] || a[1].name.length - b[1].name.length).slice(0, 8).map(([, r]) => ({name: r.name, sub: mname(r.c), lon: r.lon, lat: r.lat, c: r.c})));
  // a town name alone, anywhere in Japan
  if (!out.length) for (const m of N.mk) if (m.keys.some(k => k === rest || (rest.length > 2 && k.startsWith(rest)))) { out.push({name: m.ja, sub: `${m.en}, ${D.prefP[m.pp].en}`, nav: {level: 'city', city: m.c}}); if (out.length >= 8) break; }
  return out.slice(0, 8);
}
async function natPlaceAt(lon, lat, label, me) {
  const inB = (b, pad = 0) => lon >= b[0] - pad && lon <= b[2] + pad && lat >= b[1] - pad && lat <= b[3] + pad;
  let pref = D.japan.features.find(f => inB(bbox([f])) && inFeature(lon, lat, f));
  const cands = pref ? [pref.properties.p] : D.japan.features.filter(f => inB(bbox([f]), 0.05)).map(f => f.properties.p);
  if (!cands.length) { $('findmsg').textContent = 'That point is outside Japan.'; return; }
  let muni = null;
  for (const pp of cands) {
    await ensurePref(pp);
    muni = D.munis.features.find(f => f.properties.pp === pp && inB(D.cityBox[f.properties.c]) && inFeature(lon, lat, f));
    if (muni) break;
  }
  if (!muni) { $('findmsg').textContent = 'That point is not inside any municipality on the map (offshore, or between outlines).'; return; }
  const c = muni.properties.c;
  S.pin = {lon, lat, label, me: !!me};
  await ensureCity(c).catch(() => {});
  const ch = D.chome.features.find(f => f.properties.c === c && inFeature(lon, lat, f));
  S.point = ch ? {lon, lat, src: me ? 'me' : 'search', k: ch.properties.k} : null;
  if (ch) { go({level: 'chome', city: c, oaza: ch.properties.o, chome: ch.properties.k}); $('findmsg').textContent = me ? `You are in ${ch.properties.ja}, ${short(muni.properties)}.` : `Showing ${ch.properties.ja}, ${short(muni.properties)}. Search finds the chome, not the exact building.`; }
  else { go({level: 'city', city: c}); $('findmsg').textContent = (me ? 'You are in ' : 'Showing ') + short(muni.properties) + '.'; }
}

// ---------- boot ----------
async function natBoot() {
  const [japan, regions] = await Promise.all([jget('japan.json'), jget('regions.json')]).catch(() => [null, null]);
  if (!japan) { $('load').textContent = 'Could not load the map data.'; return; }
  D.japan = japan; D.regions = regions.regions; D.prefP = {};
  japan.features.forEach(f => { const p = f.properties; D.prefP[p.p] = p; p.c = p.p + '000'; });
  // omit tiny outlying island specks (e.g. Tokyo's Izu/Ogasawara needles) from the national extrusion so they don't render as vertical spikes
  D.japanMain = japan.features.map(f => {
    const p = f.properties;
    if (p.p === '47' || f.geometry.type !== 'MultiPolygon' || !p.home) return f;
    const h = p.home;
    const kept = f.geometry.coordinates.filter(poly => {
      const ring = poly[0]; let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
      for (const c of ring) { if (c[0] < x0) x0 = c[0]; if (c[0] > x1) x1 = c[0]; if (c[1] < y0) y0 = c[1]; if (c[1] > y1) y1 = c[1]; }
      const out = x1 < h[0] - 0.25 || x0 > h[2] + 0.25 || y1 < h[1] - 0.25 || y0 > h[3] + 0.25;
      return !(out && (x1 - x0) < 0.25 && (y1 - y0) < 0.25);
    });
    return kept.length && kept.length < f.geometry.coordinates.length ? {...f, geometry: {type: 'MultiPolygon', coordinates: kept}} : f;
  });
  D.neighbours = {type: 'FeatureCollection', features: japan.features};
  D.munis = {type: 'FeatureCollection', features: []}; D.oaza = {features: []}; D.chome = {features: []};
  D.muniByCode = {}; D.muniCentre = {}; D.cityBox = {}; D.cityCensus = {}; D.oazaByCode = {}; D.chomeByKey = {};
  D.hazard = {m: {}, o: {}, k: {}}; D.hzFull = {}; D.prefFc = {};
  D.rail = null; D.stations = [];
  D.meta = {census2025: {city: {}, unmatched: {}}};
  japan.features.forEach(f => { const p = f.properties; D.muniCentre[p.c] = centreOf(p.home); D.hazard.m[p.c] = p.hz; });
  // mainland view: every prefecture's main area except Okinawa, whose islands get their own jump
  D.japanHome = japan.features.filter(f => f.properties.p !== '47').reduce((b, f) => { const h = f.properties.home; return [Math.min(b[0], h[0]), Math.min(b[1], h[1]), Math.max(b[2], h[2]), Math.max(b[3], h[3])]; }, [180, 90, -180, -90]);
  C25 = D.meta.census2025; ISA_DATE = 'Dec 2025';
  DEEP.ready = true;
  SHONAN.includes = c => hasSmall(c);
  homeVal = ((f) => (kind, p) => noSales() ? (natLandInfo(kind, p) || {}).v ?? null : f(kind, p))(homeVal);
  homeFmt = ((f) => v => noSales() ? yen(v) + '/m²' : f(v))(homeFmt);
  homeName = ((f) => () => noSales() ? 'official residential land price, 2026' : f())(homeName);
  themeColors();
  deckgl = new deck.DeckGL({container: 'deck', initialViewState: view, controller: CTRL, getTooltip: tooltip, onClick, onHover: natHover, layers: [], onInteractionStateChange: st => { if (st.isDragging) setOrbit(false); },
    effects: [new deck.LightingEffect({amb: new deck.AmbientLight({color: [255, 255, 255], intensity: 1.1}), sun: new deck.DirectionalLight({color: [255, 244, 228], intensity: 1.6, direction: [-2, -4, -3]})})],
    onViewStateChange: p => { view = zoomGuard(p); needle(); return view; }});
  $('load').remove();
  const route = window.SLM_ROUTE || {t: 'home'};
  S.level = 'japan';
  natNav(route);
  syncHome(); postBoot();
  window.SLM_READY = performance.now();
}
document.addEventListener('click', e => {
  if (!NAT) return;
  const a = e.target.closest('[data-route]');
  if (a && !e.metaKey && !e.ctrlKey) { e.preventDefault(); const slug = a.dataset.route, r = regionBy(slug); go(r ? regionNav(slug) : {level: 'japan'}); return; }
  const j = e.target.closest('[data-jump]');
  if (j) { const x = PP().jump[+j.dataset.jump]; if (x) fly(x.bbox, 40); }
});
