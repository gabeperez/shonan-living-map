// Place Compare: compare 2 to 4 prefectures, towns, regions or neighbourhoods side by side across all four lenses.
// Reuses the shared ask-index.json (loaded lazily via SLM_API.loadIndex) and syncs numbered pins + camera with the 3D map.
(function () {
'use strict';
const API = window.SLM_API;
if (!API) return;
const {S, D, go, fly, regionNav, ensureCity, refresh, fmt, pct, yen, centroid, short, HZ_KEYS} = API;
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
const JA = () => typeof window.__JA !== 'undefined' && !!window.__JA;
const MAX = 4;

// ---------- state ----------
const CMP = {
  items: [],     // [{kind:'pref'|'muni'|'region'|'city'|'oaza'|'chome', id, slug, label, ja, pp, city, codes}]
  open: false,
  diff: false,
  activeMetric: null,
  prevPath: null,
  prevNav: null,
  ix: null,
  byC: null,
  bySlug: null,
  prefBySlug: null,
  regBySlug: null,
};

const sum = (ms, f) => { let s = 0, n = 0; for (const m of ms) { const v = f(m); if (v != null && !isNaN(v)) { s += v; n++; } } return n ? s : null; };
const median = a => { const b = a.filter(v => v != null && isFinite(v)).sort((x, y) => x - y); if (!b.length) return null; const i = b.length >> 1; return b.length % 2 ? b[i] : (b[i - 1] + b[i]) / 2; };

async function ensureIndex() {
  if (CMP.ix) return CMP.ix;
  const ix = await API.loadIndex();
  CMP.ix = ix;
  CMP.byC = {}; CMP.bySlug = {}; CMP.prefBySlug = {}; CMP.regBySlug = {};
  for (const m of ix.munis) { CMP.byC[m.c] = m; if (m.slug) CMP.bySlug[m.slug] = m; }
  for (const p of ix.prefs) CMP.prefBySlug[p[3]] = p;
  for (const r of ix.regions) CMP.regBySlug[r.slug] = r;
  return ix;
}

const prefLabel = pp => {
  if (CMP.ix) { const p = CMP.ix.prefs.find(x => x[0] === pp); if (p) return JA() ? p[1] : p[2]; }
  return D.prefP && D.prefP[pp] ? (JA() ? D.prefP[pp].ja : D.prefP[pp].en) : pp;
};
const muniLabel = m => JA() && m.ja ? m.ja : m.en.replace(/ \((Town|Village)\)$/, '');

// ---------- entity resolution ----------
function itemKey(it) { return it.kind + ':' + it.id; }

function currentPlace() {
  if (S.level === 'japan') return null;
  if (S.level === 'pref' && S.region === 'shonan') {
    const r = D.regions && D.regions.find(x => x.slug === 'shonan');
    return {kind: 'region', id: 'shonan', slug: 'shonan', label: r ? r.name_en : 'Shonan', ja: r ? r.name_ja : '湘南', pp: '14'};
  }
  if (S.level === 'region' && S.region) {
    const r = D.regions && D.regions.find(x => x.slug === S.region);
    if (!r) return null;
    return {kind: 'region', id: r.slug, slug: r.slug, label: r.name_en, ja: r.name_ja, pp: r.pref};
  }
  if (S.level === 'pref' && S.pref && D.prefP && D.prefP[S.pref]) {
    const p = D.prefP[S.pref];
    return {kind: 'pref', id: S.pref, slug: p.slug, label: p.en, ja: p.ja, pp: S.pref};
  }
  const m = S.city && D.muniByCode && D.muniByCode[S.city];
  if (!m) return null;
  if (S.level === 'oaza' && S.oaza && D.oazaByCode && D.oazaByCode[S.oaza]) {
    const o = D.oazaByCode[S.oaza];
    return {kind: 'oaza', id: o.o, city: m.c, pp: m.pp || m.c.slice(0, 2), slug: o.ro ? m.slug + '/' + o.ro : m.slug, label: `${o.ja}, ${short(m)}`, ja: `${o.ja}（${m.ja}）`};
  }
  if (S.level === 'chome' && S.chome && D.chomeByKey && D.chomeByKey[S.chome]) {
    const c = D.chomeByKey[S.chome], o = S.oaza && D.oazaByCode && D.oazaByCode[S.oaza];
    return {kind: 'chome', id: c.k, city: m.c, oaza: S.oaza, pp: m.pp || m.c.slice(0, 2), slug: o && o.ro ? `${m.slug}/${o.ro}/${+c.k.slice(9)}` : m.slug, label: `${c.ja}, ${short(m)}`, ja: `${c.ja}（${m.ja}）`};
  }
  return {kind: 'muni', id: m.c, slug: m.slug, label: short(m), ja: m.ja, pp: m.pp || m.c.slice(0, 2)};
}

function itemFromSlug(rawSlug) {
  const slug = decodeURIComponent(String(rawSlug || '').trim()).replace(/~/g, '/').toLowerCase();
  if (!slug || !CMP.ix) return null;
  if (CMP.prefBySlug[slug]) {
    const p = CMP.prefBySlug[slug];
    return {kind: 'pref', id: p[0], slug: p[3], label: JA() ? p[1] : p[2], ja: p[1], pp: p[0]};
  }
  if (CMP.regBySlug[slug]) {
    const r = CMP.regBySlug[slug];
    return {kind: 'region', id: r.slug, slug: r.slug, label: JA() ? r.ja : r.en, ja: r.ja, pp: r.pref};
  }
  const parts = slug.split('/');
  const m = CMP.bySlug[parts[0]];
  if (m) {
    return {kind: 'muni', id: m.c, slug: m.slug, label: muniLabel(m), ja: m.ja, pp: m.pp};
  }
  return null;
}

function itemFromAskEntity(E) {
  if (!E || E.kind === 'japan') return null;
  if (E.kind === 'pref') {
    const p = CMP.ix && CMP.ix.prefs.find(x => x[0] === E.id);
    return {kind: 'pref', id: E.id, slug: p ? p[3] : E.id, label: E.label, ja: p ? p[1] : E.label, pp: E.id};
  }
  if (E.kind === 'region') {
    const r = CMP.ix && CMP.regBySlug[E.id];
    return {kind: 'region', id: E.id, slug: E.id, label: E.label, ja: r ? r.ja : E.label, pp: E.pp || (r && r.pref)};
  }
  if (E.kind === 'muni' && E.munis && E.munis[0]) {
    const m = E.munis[0];
    return {kind: 'muni', id: m.c, slug: m.slug, label: muniLabel(m), ja: m.ja, pp: m.pp};
  }
  if (E.kind === 'city' && E.munis && E.munis.length) {
    return {kind: 'city', id: E.munis.map(m => m.c).join(','), slug: E.munis[0].slug, label: E.label, ja: E.munis[0].parent || E.label, pp: E.pp, codes: E.munis.map(m => m.c)};
  }
  return null;
}

// resolve an item into its backing municipality array + optional sub-area record
async function resolveData(it) {
  const ix = await ensureIndex();
  if (it.kind === 'pref') {
    const munis = ix.munis.filter(m => m.pp === it.id);
    const p = D.prefP && D.prefP[it.id];
    const xy = p && p.home ? [(p.home[0] + p.home[2]) / 2, (p.home[1] + p.home[3]) / 2] : avgXY(munis);
    return {it, munis, xy, pp: it.id, sub: null};
  }
  if (it.kind === 'region') {
    const r = CMP.regBySlug[it.id];
    const five = r ? r.codes.filter(c => c.length === 5) : [];
    const munis = five.length ? five.map(c => CMP.byC[c]).filter(Boolean) : r ? [CMP.byC[r.codes[0].slice(0, 5)]].filter(Boolean) : [];
    return {it, munis, xy: avgXY(munis), pp: r ? r.pref : it.pp, sub: null, note: r && !five.length ? (JA() ? '町全体（市区町村）の数値' : 'Municipality figures') : null};
  }
  if (it.kind === 'city') {
    const codes = it.codes || String(it.id).split(',');
    const munis = codes.map(c => CMP.byC[c]).filter(Boolean);
    return {it, munis, xy: avgXY(munis), pp: it.pp || (munis[0] && munis[0].pp), sub: null};
  }
  if (it.kind === 'oaza' || it.kind === 'chome') {
    const m = CMP.byC[it.city];
    await ensureCity(it.city).catch(() => {});
    const nb = window.SLM_NB ? await window.SLM_NB.ensure(it.city).catch(() => null) : null;
    const isK = it.kind === 'chome';
    const feat = (isK ? D.chome.features : D.oaza.features).find(f => (isK ? f.properties.k : f.properties.o) === it.id);
    const props = feat ? feat.properties : (isK ? D.chomeByKey[it.id] : D.oazaByCode[it.id]);
    const hzArr = D.hazard && D.hazard[isK ? 'k' : 'o'] && D.hazard[isK ? 'k' : 'o'][it.id];
    const nbRow = nb && nb[isK ? 'k' : 'o'] && nb[isK ? 'k' : 'o'][it.id];
    const xy = feat ? centroid(feat) : (m && m.xy);
    return {it, munis: m ? [m] : [], xy, pp: m ? m.pp : it.pp, sub: {kind: it.kind, props, hzArr, nbRow, nbCols: window.SLM_NB ? window.SLM_NB.cols : []}};
  }
  const m = CMP.byC[it.id];
  return {it, munis: m ? [m] : [], xy: m ? m.xy : null, pp: m ? m.pp : it.pp, sub: null};
}

function avgXY(munis) {
  const xs = munis.map(m => m.xy).filter(Boolean);
  if (!xs.length) return null;
  return [xs.reduce((s, p) => s + p[0], 0) / xs.length, xs.reduce((s, p) => s + p[1], 0) / xs.length];
}

// ---------- shared metric registry (4 lenses) ----------
const hzFull = pp => CMP.ix && CMP.ix.hazardFull.includes(pp);
const hzFromRow = (row, k) => { if (!row) return null; const i = HZ_KEYS.indexOf(k); return i >= 0 ? row[i] : null; };
const areaWeighted = (ms, k) => {
  let s = 0, w = 0;
  for (const m of ms) { const v = m.hz && m.hz[k]; if (v != null) { s += v * (m.area || 1); w += m.area || 1; } }
  return w ? s / w : null;
};
const lifeWeighted = (ms, k) => {
  const ok = ms.filter(m => m.life && m.life[k] != null);
  if (!ok.length) return null;
  if (ms.length === 1) return ok[0].life[k];
  const w = sum(ok, m => m.pop || 0);
  return w ? ok.reduce((s, m) => s + m.life[k] * (m.pop || 0), 0) / w : null;
};
const rentVal = m => {
  if (!m.rent) return null;
  const r = m.rent['3'] || m.rent.all;
  return r ? r[1] : null;
};
const saleVal = (m, type) => {
  const s = m.sale && m.sale[type];
  if (!s) return null;
  const r = s.any || s['2'] || s['3'];
  return r ? r[0] : null;
};
const topNat = ms => {
  if (!CMP.ix || !ms.length) return null;
  const acc = new Map();
  for (const m of ms) for (let i = 0; i < (m.nat || []).length; i += 2) acc.set(m.nat[i], (acc.get(m.nat[i]) || 0) + m.nat[i + 1]);
  let best = null;
  for (const [idx, cnt] of acc) if (!best || cnt > best[1]) best = [idx, cnt];
  if (!best) return null;
  const n = CMP.ix.nats[best[0]];
  return n ? `${JA() ? n[1] : n[0]} (${fmt(best[1])})` : null;
};

const pctFmt = (v, d = 1) => v == null ? null : pct(v, d);
const signedPct = v => v == null ? null : (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(Math.abs(v) < 10 ? 1 : 0) + '%';

const SECTIONS = [
  {
    id: 'res', lens: 'res', title: 'Residents', jaTitle: '住民',
    metrics: [
      {id: 'population', label: 'Residents', ja: '総人口', better: null, map: {lens: 'res', who: 'everyone', metric: 'count'},
        get: R => R.sub && R.sub.props ? R.sub.props.pop : sum(R.munis, m => m.pop), fmt: v => fmt(v), diff: d => (d >= 0 ? '+' : '−') + fmt(Math.abs(d))},
      {id: 'foreign', label: 'Foreign residents', ja: '外国人住民', better: null, map: {lens: 'res', who: 'all', metric: 'count'},
        get: R => R.sub && R.sub.props ? R.sub.props.for : sum(R.munis, m => m.for), fmt: v => fmt(v), diff: d => (d >= 0 ? '+' : '−') + fmt(Math.abs(d))},
      {id: 'foreign_share', label: 'Foreign share', ja: '外国人割合', better: null, map: {lens: 'res', who: 'all', metric: 'share'},
        get: R => {
          if (R.sub && R.sub.props) { const p = R.sub.props; return p.pop ? p.for / p.pop * 100 : null; }
          const f = sum(R.munis, m => m.for), p = sum(R.munis, m => m.pop); return f != null && p ? f / p * 100 : null;
        }, fmt: v => pctFmt(v, v < 1 ? 2 : 1), diff: d => (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1) + ' pt'},
      {id: 'foreign_growth', label: 'Foreign growth (5 yrs)', ja: '外国人増減（5年）', better: null, muniOnly: true, map: {lens: 'res', who: 'all', metric: 'growth'},
        get: R => { const ok = R.munis.filter(m => m.f21 && m.f26 != null), a = sum(ok, m => m.f21), b = sum(ok, m => m.f26); return a ? (b / a - 1) * 100 : null; },
        fmt: signedPct, diff: d => (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(0) + ' pt'},
      {id: 'density', label: 'Foreign per km²', ja: '外国人密度（/km²）', better: null, map: {lens: 'res', who: 'all', metric: 'density'},
        get: R => {
          if (R.sub && R.sub.props) { const p = R.sub.props; return p.area ? p.for / p.area : null; }
          const f = sum(R.munis, m => m.for), a = sum(R.munis, m => m.area); return f != null && a ? f / a : null;
        }, fmt: v => fmt(v), diff: d => (d >= 0 ? '+' : '−') + fmt(Math.abs(d))},
      {id: 'top_nat', label: 'Largest nationality', ja: '最多国籍', better: null, text: true, muniOnly: true,
        get: R => topNat(R.munis), fmt: v => v},
    ],
  },
  {
    id: 'haz', lens: 'haz', title: 'Safety & Hazards', jaTitle: '防災・ハザード',
    metrics: [
      {id: 'hazard_any', label: 'Any hazard zone', ja: 'ハザード区域計', better: 'low', haz: true, map: {lens: 'haz', hz: 'any'},
        get: R => R.sub ? hzFromRow(R.sub.hzArr, 'any') : areaWeighted(R.munis, 'any'), fmt: v => pctFmt(v, v < 10 ? 1 : 0), diff: d => (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1) + ' pt'},
      {id: 'quake', label: 'Quake 6-lower+ (30 yrs)', ja: '震度6弱以上（30年）', better: 'low', map: {lens: 'haz', hz: 'eq60'},
        get: R => R.sub ? hzFromRow(R.sub.hzArr, 'eq60') : areaWeighted(R.munis, 'eq60'), fmt: v => pctFmt(v, 0), diff: d => (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(0) + ' pt'},
      {id: 'tsunami', label: 'Tsunami zone', ja: '津波浸水想定', better: 'low', haz: true, map: {lens: 'haz', hz: 'tsu'},
        get: R => R.sub ? hzFromRow(R.sub.hzArr, 'tsu') : areaWeighted(R.munis, 'tsu'), fmt: v => pctFmt(v, v < 10 ? 1 : 0), diff: d => (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1) + ' pt'},
      {id: 'flood', label: 'River flood zone', ja: '洪水浸水想定', better: 'low', haz: true, map: {lens: 'haz', hz: 'flood'},
        get: R => R.sub ? hzFromRow(R.sub.hzArr, 'flood') : areaWeighted(R.munis, 'flood'), fmt: v => pctFmt(v, v < 10 ? 1 : 0), diff: d => (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1) + ' pt'},
      {id: 'landslide', label: 'Landslide warning zone', ja: '土砂災害警戒', better: 'low', haz: true, map: {lens: 'haz', hz: 'slide'},
        get: R => R.sub ? hzFromRow(R.sub.hzArr, 'slide') : areaWeighted(R.munis, 'slide'), fmt: v => pctFmt(v, v < 10 ? 1 : 0), diff: d => (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1) + ' pt'},
    ],
  },
  {
    id: 'home', lens: 'home', title: 'Housing', jaTitle: '住まい',
    metrics: [
      {id: 'land_price', label: 'Official land price', ja: '公示地価（住宅地）', better: null, muniOnly: true, map: {lens: 'home', mode: 'buy'},
        get: R => R.munis.length === 1 ? (R.munis[0].land ? R.munis[0].land[0] : null) : median(R.munis.map(m => m.land && m.land[0])),
        fmt: v => yen(v) + '/m²', diff: d => (d >= 0 ? '+' : '−') + yen(Math.abs(d))},
      {id: 'rent', label: 'Average rent paid (2023)', ja: '平均家賃（2023年）', better: null, muniOnly: true, map: {lens: 'home', mode: 'rent'},
        get: R => R.munis.length === 1 ? rentVal(R.munis[0]) : median(R.munis.map(rentVal)),
        fmt: v => yen(v) + (JA() ? '/月' : '/mo'), diff: d => (d >= 0 ? '+' : '−') + yen(Math.abs(d))},
      {id: 'sale_condo', label: 'Condo median sale', ja: 'マンション成約中央値', better: null, muniOnly: true, map: {lens: 'home', mode: 'buy', type: 'condo'},
        get: R => R.munis.length === 1 ? saleVal(R.munis[0], 'condo') : median(R.munis.map(m => saleVal(m, 'condo'))),
        fmt: v => yen(v), diff: d => (d >= 0 ? '+' : '−') + yen(Math.abs(d))},
      {id: 'sale_house', label: 'House median sale', ja: '戸建て成約中央値', better: null, muniOnly: true, map: {lens: 'home', mode: 'buy', type: 'house'},
        get: R => R.munis.length === 1 ? saleVal(R.munis[0], 'house') : median(R.munis.map(m => saleVal(m, 'house'))),
        fmt: v => yen(v), diff: d => (d >= 0 ? '+' : '−') + yen(Math.abs(d))},
    ],
  },
  {
    id: 'life', lens: 'life', title: 'Everyday Life', jaTitle: '暮らし',
    metrics: [
      {id: 'income', label: 'Income per taxpayer', ja: '納税者1人あたり所得', better: null, muniOnly: true, map: {lens: 'life', life: 'inc'},
        get: R => lifeWeighted(R.munis, 'inc'), fmt: v => yen(v), diff: d => (d >= 0 ? '+' : '−') + yen(Math.abs(d))},
      {id: 'clinics', label: 'Clinics per 10k', ja: '診療所（人口1万人あたり）', better: 'high', muniOnly: true, map: {lens: 'life', life: 'clin'},
        get: R => lifeWeighted(R.munis, 'clin'), fmt: v => v.toFixed(1), diff: d => (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1)},
      {id: 'hospitals', label: 'Hospitals per 100k', ja: '病院（人口10万人あたり）', better: 'high', muniOnly: true, map: {lens: 'life', life: 'hosp'},
        get: R => lifeWeighted(R.munis, 'hosp'), fmt: v => v.toFixed(1), diff: d => (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1)},
      {id: 'childcare', label: 'Nurseries per 10k kids', ja: '保育所等（子ども1万人あたり）', better: 'high', muniOnly: true, map: {lens: 'life', life: 'nurs'},
        get: R => lifeWeighted(R.munis, 'nurs'), fmt: v => String(Math.round(v)), diff: d => (d >= 0 ? '+' : '−') + Math.round(Math.abs(d))},
      {id: 'class_size', label: 'Pupils per teacher', ja: '小学校教員1人あたり児童', better: 'low', muniOnly: true, map: {lens: 'life', life: 'ppt'},
        get: R => lifeWeighted(R.munis, 'ppt'), fmt: v => v.toFixed(1), diff: d => (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1)},
      {id: 'children', label: 'Under 15 (%)', ja: '15歳未満割合', better: null, map: {lens: 'life', life: 'kids'},
        get: R => {
          if (R.sub && R.sub.nbRow && R.sub.nbCols.includes('kids')) return R.sub.nbRow[R.sub.nbCols.indexOf('kids')];
          return lifeWeighted(R.munis, 'kids');
        }, fmt: v => pctFmt(v, 1), diff: d => (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1) + ' pt'},
      {id: 'elderly', label: '65 and over (%)', ja: '65歳以上割合', better: null, map: {lens: 'life', life: 'old'},
        get: R => {
          if (R.sub && R.sub.nbRow && R.sub.nbCols.includes('old')) return R.sub.nbRow[R.sub.nbCols.indexOf('old')];
          return lifeWeighted(R.munis, 'old');
        }, fmt: v => pctFmt(v, 1), diff: d => (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1) + ' pt'},
      {id: 'life_exp', label: 'Life expectancy (women)', ja: '平均寿命（女性）', better: null, muniOnly: true, map: {lens: 'life', life: 'lifeF'},
        get: R => lifeWeighted(R.munis, 'lifeF'), fmt: v => v.toFixed(1) + (JA() ? '歳' : ' yrs'), diff: d => (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1)},
    ],
  },
];

// ---------- map pins & camera ----------
window.CMP_HL = [];
window.cmpPins = function () {
  const P = window.CMP_HL;
  if (!P || !P.length) return [];
  const C = API.C;
  const z = S.level === 'japan' ? 150000 : S.level === 'pref' || S.level === 'region' ? 9000 : 3200;
  const pos = p => [p.xy[0], p.xy[1], z];
  return [
    new deck.LineLayer({id: 'cmp-l', data: P, getSourcePosition: p => [p.xy[0], p.xy[1], 0], getTargetPosition: pos, getColor: [...C.ink, 230], getWidth: 2, widthUnits: 'pixels'}),
    new deck.ScatterplotLayer({id: 'cmp-d', data: P, getPosition: pos, getRadius: 12, radiusUnits: 'pixels', getFillColor: [...C.acc, 255], getLineColor: [...C.panel, 255], stroked: true, lineWidthMinPixels: 2, billboard: true}),
    new deck.TextLayer({id: 'cmp-n', data: P, getPosition: pos, getText: p => String(p.n), getSize: 12, getColor: [...C.panel, 255], fontWeight: 700, characterSet: 'auto'}),
    new deck.TextLayer({id: 'cmp-t', data: P, getPosition: pos, getText: p => p.label, getSize: 12, getPixelOffset: [0, -21], getColor: [...C.ink, 255], characterSet: 'auto',
      outlineWidth: 3, outlineColor: [...C.panel, 255], fontSettings: {sdf: true}}),
  ];
};

function syncMapPins(resolved, shouldFly) {
  window.CMP_HL = resolved.map((R, i) => R.xy ? {n: i + 1, label: JA() && R.it.ja ? R.it.ja : R.it.label, xy: R.xy} : null).filter(Boolean);
  if (shouldFly && window.CMP_HL.length) {
    const pts = window.CMP_HL.map(p => p.xy);
    const raw = pts.reduce((a, p) => [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[2], p[0]), Math.max(a[3], p[1])], [180, 90, -180, -90]);
    const pps = [...new Set(resolved.map(R => R.pp).filter(Boolean))];
    const padBox = (b, minHalf) => {
      const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
      const hw = Math.max((b[2] - b[0]) / 2 * 1.35, minHalf), hh = Math.max((b[3] - b[1]) / 2 * 1.35, minHalf * 0.8);
      return [cx - hw, cy - hh, cx + hw, cy + hh];
    };
    if (pps.length > 1) {
      if (S.level !== 'japan') go({level: 'japan'});
      setTimeout(() => { fly(padBox(raw, 1.4), 90); refresh(); }, 90);
    } else if (pps.length === 1 && S.level === 'japan') {
      go({level: 'pref', pref: pps[0]});
      setTimeout(() => { fly(padBox(raw, 0.12), 90); refresh(); }, 130);
    } else {
      fly(padBox(raw, 0.08), 90);
      refresh();
    }
  } else {
    refresh();
  }
}

function applyMetricToMap(m) {
  if (!m || !m.map) return;
  CMP.activeMetric = m.id;
  const spec = m.map;
  const click = sel => { const b = document.querySelector(sel); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); };
  click(`.lens [data-l="${spec.lens}"]`);
  if (spec.lens === 'res') {
    if (spec.who && typeof window.setWho === 'function') window.setWho(spec.who);
    if (spec.metric) click(`#m-${spec.metric}`);
  } else if (spec.lens === 'haz' && spec.hz) {
    const sel = $('hz'); if (sel && sel.value !== spec.hz) { sel.value = spec.hz; sel.dispatchEvent(new Event('change', {bubbles: true})); }
  } else if (spec.lens === 'home') {
    if (spec.mode) click(`[data-hm="${spec.mode}"]`);
    if (spec.type) { const sel = $('h-type'); if (sel && sel.value !== spec.type) { sel.value = spec.type; sel.dispatchEvent(new Event('change', {bubbles: true})); } }
  } else if (spec.lens === 'life' && spec.life) {
    const sel = $('lf'); if (sel && sel.value !== spec.life) { sel.value = spec.life; sel.dispatchEvent(new Event('change', {bubbles: true})); }
  }
  renderDrawer();
}

// ---------- URL sync ----------
function comparePath() {
  const slugs = CMP.items.map(it => (it.slug || '').replace(/\//g, '~')).filter(Boolean);
  return slugs.length >= 2 ? '/compare/' + slugs.join('+') : null;
}

function syncUrl(push) {
  if (!CMP.open) return;
  const p = comparePath();
  if (!p) return;
  const names = CMP.items.map(it => JA() && it.ja ? it.ja : it.label).join(' vs ');
  document.title = `${names} | Japan Living Map`;
  const st = {cmp: CMP.items.map(it => it.slug)};
  if (push && location.pathname !== p) history.pushState(st, '', p);
  else history.replaceState(st, '', p);
}

// ---------- DOM scaffolding ----------
let pinBtn, trayEl, drawerEl, liveEl;

function announce(msg) {
  if (!liveEl) return;
  liveEl.textContent = '';
  setTimeout(() => { liveEl.textContent = msg; }, 30);
}

function mount() {
  const crumbrow = document.querySelector('.crumbrow');
  if (crumbrow && !$('cmp-pin')) {
    pinBtn = document.createElement('button');
    pinBtn.type = 'button'; pinBtn.id = 'cmp-pin'; pinBtn.className = 'cmp-pin';
    pinBtn.setAttribute('aria-pressed', 'false');
    pinBtn.hidden = true;
    const target = $('themesw') || $('langsw');
    if (target) target.before(pinBtn); else crumbrow.appendChild(pinBtn);
    pinBtn.addEventListener('click', toggleCurrent);
  }
  const mapEl = $('map');
  if (mapEl && !$('cmp-tray')) {
    trayEl = document.createElement('div');
    trayEl.id = 'cmp-tray'; trayEl.className = 'cmp-tray'; trayEl.hidden = true;
    trayEl.setAttribute('role', 'region');
    trayEl.setAttribute('aria-label', JA() ? '比較リスト' : 'Compare places');
    mapEl.appendChild(trayEl);
  }
  const panelEl = $('panel');
  if (panelEl && !$('cmp-drawer')) {
    drawerEl = document.createElement('section');
    drawerEl.id = 'cmp-drawer'; drawerEl.hidden = true;
    drawerEl.setAttribute('aria-label', JA() ? '地域の比較' : 'Side-by-side comparison');
    const grab = panelEl.querySelector('.grab');
    if (grab) grab.after(drawerEl); else panelEl.prepend(drawerEl);
  }
  if (!$('cmp-live')) {
    liveEl = document.createElement('p');
    liveEl.id = 'cmp-live'; liveEl.className = 'sr'; liveEl.setAttribute('role', 'status'); liveEl.setAttribute('aria-live', 'polite');
    document.body.appendChild(liveEl);
  }
}

function syncPinButton() {
  if (!pinBtn) return;
  const cur = currentPlace();
  if (!cur) { pinBtn.hidden = true; return; }
  pinBtn.hidden = false;
  const has = CMP.items.some(x => itemKey(x) === itemKey(cur));
  pinBtn.setAttribute('aria-pressed', String(has));
  pinBtn.textContent = has ? (JA() ? '比較中 ✓' : 'Comparing ✓') : (JA() ? '+ 比較' : '+ Compare');
  pinBtn.title = has ? (JA() ? '比較リストから外す' : 'Remove from comparison') : (JA() ? '比較リストに追加' : 'Add this place to comparison');
}

function renderTray() {
  if (!trayEl) return;
  if (!CMP.items.length || CMP.open) { trayEl.hidden = true; return; }
  trayEl.hidden = false;
  const chips = CMP.items.map((it, i) => {
    const nm = JA() && it.ja ? it.ja : it.label;
    return `<span class="cmp-chip"><span class="cmp-n">${i + 1}</span><span class="nm" title="${esc(nm)}">${esc(nm)}</span><button type="button" data-cmp-rm="${i}" aria-label="${JA() ? esc(nm) + 'を外す' : 'Remove ' + esc(nm)}">×</button></span>`;
  }).join('');
  const canGo = CMP.items.length >= 2;
  const goTxt = JA() ? `比較する（${CMP.items.length}）` : `Compare (${CMP.items.length})`;
  const hint = !canGo ? `<span class="note">${JA() ? 'もう1つ選択' : 'Pick 1 more'}</span>` : '';
  trayEl.innerHTML = `${chips}${hint}<button type="button" class="cmp-go" data-cmp-open ${canGo ? '' : 'disabled'}>${goTxt}</button><button type="button" class="cmp-clr" data-cmp-clear>${JA() ? 'クリア' : 'Clear'}</button>`;
}

// ---------- search inside compare drawer ----------
function searchCandidates(q) {
  if (!CMP.ix) return [];
  const t = String(q || '').normalize('NFKC').trim().toLowerCase();
  if (!t) return [];
  const out = [];
  const seen = new Set(CMP.items.map(itemKey));
  for (const r of CMP.ix.regions) {
    if ([r.en.toLowerCase(), r.ja, r.slug].some(k => k.includes(t))) {
      const it = {kind: 'region', id: r.slug, slug: r.slug, label: JA() ? r.ja : r.en, ja: r.ja, pp: r.pref, sub: JA() ? '注目エリア' : 'Featured area'};
      if (!seen.has(itemKey(it))) out.push(it);
    }
  }
  for (const p of CMP.ix.prefs) {
    if ([p[2].toLowerCase(), p[1], p[3]].some(k => k.includes(t))) {
      const it = {kind: 'pref', id: p[0], slug: p[3], label: JA() ? p[1] : p[2], ja: p[1], pp: p[0], sub: JA() ? '都道府県' : 'Prefecture'};
      if (!seen.has(itemKey(it))) out.push(it);
    }
  }
  for (const m of CMP.ix.munis) {
    if ([m.en.toLowerCase(), m.ja, m.slug || ''].some(k => k.includes(t))) {
      const it = {kind: 'muni', id: m.c, slug: m.slug, label: muniLabel(m), ja: m.ja, pp: m.pp, sub: prefLabel(m.pp)};
      if (!seen.has(itemKey(it))) out.push(it);
      if (out.length >= 10) break;
    }
  }
  return out.slice(0, 8);
}

// ---------- drawer rendering ----------
let renderSeq = 0;
async function renderDrawer(shouldFly = false) {
  if (!drawerEl || !CMP.open) return;
  const seq = ++renderSeq;
  drawerEl.innerHTML = `<div class="cmp-top"><button type="button" class="cmp-back" data-cmp-close>← ${JA() ? '地図に戻る' : 'Back to map'}</button><span class="note">${JA() ? 'データを読み込み中…' : 'Loading comparison data…'}</span></div>`;
  try { await ensureIndex(); } catch (e) {
    drawerEl.innerHTML = `<div class="cmp-top"><button type="button" class="cmp-back" data-cmp-close>← ${JA() ? '地図に戻る' : 'Back to map'}</button></div><p class="note">${JA() ? '比較データを読み込めませんでした。' : 'Could not load comparison data.'}</p>`;
    return;
  }
  const resolved = await Promise.all(CMP.items.map(resolveData));
  if (seq !== renderSeq || !CMP.open) return;
  syncMapPins(resolved, shouldFly);

  const baseName = resolved[0] ? (JA() && resolved[0].it.ja ? resolved[0].it.ja : resolved[0].it.label) : '';
  const top = `<div class="cmp-top">
    <button type="button" class="cmp-back" data-cmp-close>← ${JA() ? '地図に戻る' : 'Back to map'}</button>
    <div class="cmp-actions">
      ${resolved.length >= 2 ? `<button type="button" class="cmp-btn" data-cmp-diff aria-pressed="${CMP.diff}">${JA() ? `${esc(baseName)}との差` : `Diff vs ${esc(baseName)}`}</button>` : ''}
      ${resolved.length >= 2 ? `<button type="button" class="cmp-btn" data-cmp-copy>${JA() ? 'リンクをコピー' : 'Copy link'}</button>` : ''}
      <button type="button" class="cmp-clr" data-cmp-clear>${JA() ? 'クリア' : 'Clear'}</button>
    </div>
  </div>`;

  const addBox = CMP.items.length < MAX
    ? `<div class="cmp-add"><input id="cmp-q" type="search" placeholder="${JA() ? '比較する地域を追加（例：鎌倉、港区、京都）' : 'Add a place to compare (e.g. Kamakura, Minato, Kyoto)'}" autocomplete="off" aria-label="${JA() ? '比較する地域を追加' : 'Add a place to compare'}"><span class="note">${CMP.items.length}/${MAX}</span><ul id="cmp-qres" role="listbox" hidden></ul></div>`
    : `<p class="note" style="margin:0">${JA() ? `最大${MAX}地域まで比較できます。入れ替えるには列の×を押してください。` : `Comparing the maximum of ${MAX} places. Remove one to add another.`}</p>`;

  if (resolved.length < 2) {
    drawerEl.innerHTML = top + addBox + `<div class="cmp-empty">${JA() ? '比較するには2つ以上の地域を選んでください。上の検索欄から追加できます。' : 'Pick at least 2 places to compare side by side. Search above to add one.'}</div>`;
    wireAddSearch();
    return;
  }

  const colgroup = `<colgroup><col class="c-lbl">${resolved.map(() => '<col>').join('')}</colgroup>`;
  const thead = `<thead><tr><th scope="col">${JA() ? '指標' : 'Metric'}</th>${resolved.map((R, i) => {
    const nm = JA() && R.it.ja ? R.it.ja : R.it.label;
    return `<th scope="col"><div class="cmp-colh">
      <span class="cmp-colh-top"><span class="cmp-n">${i + 1}</span><button type="button" class="cmp-link" data-cmp-nav="${i}" title="${esc(nm)}">${esc(nm)}</button></span>
      <span class="cmp-colh-sub">${i > 0 ? `<button type="button" data-cmp-base="${i}" title="${JA() ? '基準にする' : 'Set as baseline'}">${JA() ? '基準' : 'base'}</button>` : `<span>${JA() ? '基準' : 'base'}</span>`}<button type="button" data-cmp-rm="${i}" aria-label="${JA() ? esc(nm) + 'を外す' : 'Remove ' + esc(nm)}">×</button></span>
    </div></th>`;
  }).join('')}</tr></thead>`;

  const hasSub = resolved.some(R => R.sub);
  const sectionsHtml = SECTIONS.map(sec => {
    const open = true;
    const rowsHtml = sec.metrics.map(m => {
      const vals = resolved.map(R => m.get(R));
      const nums = m.text ? [] : vals.filter(v => v != null && isFinite(v));
      const maxAbs = nums.length ? Math.max(...nums.map(v => Math.abs(v)), 1e-9) : 1;
      let bestVal = null;
      if (m.better === 'low' && nums.length >= 2) bestVal = Math.min(...nums);
      else if (m.better === 'high' && nums.length >= 2) bestVal = Math.max(...nums);
      const baseV = vals[0];
      const active = CMP.activeMetric === m.id;
      const cells = resolved.map((R, i) => {
        const v = vals[i];
        if (v == null) {
          const miss = m.haz && R.pp && !hzFull(R.pp) ? (JA() ? '未集計' : 'not computed') : '–';
          return `<td><span class="cmp-val miss">${miss}</span></td>`;
        }
        const txt = m.fmt(v);
        const isBest = bestVal != null && v === bestVal && nums.some(x => x !== bestVal);
        let diffHtml = '';
        if (CMP.diff && !m.text && i > 0 && baseV != null && isFinite(baseV) && m.diff) {
          const d = v - baseV;
          if (Math.abs(d) > 1e-6) diffHtml = `<span class="cmp-diff">${esc(m.diff(d))}</span>`;
        }
        const barHtml = !m.text && nums.length >= 2 && v >= 0
          ? `<span class="cmp-bar"><i style="width:${Math.min(100, Math.max(3, Math.round(v / maxAbs * 100)))}%"></i></span>` : '';
        return `<td><span class="cmp-val${isBest ? ' best' : ''}">${esc(txt)}</span>${diffHtml}${barHtml}</td>`;
      }).join('');
      const subTag = hasSub && m.muniOnly ? `<small>${JA() ? '市区町村単位' : 'town-wide'}</small>` : '';
      return `<tr class="${m.map ? 'map-hit' : ''}${active ? ' map-active' : ''}" ${m.map ? `data-cmp-metric="${m.id}"` : ''}><th scope="row">${esc(JA() ? m.ja : m.label)}${subTag}</th>${cells}</tr>`;
    }).join('');
    return `<details class="cmp-sec"${open ? ' open' : ''}><summary>${esc(JA() ? sec.jaTitle : sec.title)}</summary><div class="cmp-tbl-wrap"><table class="cmp-tbl">${colgroup}${thead}<tbody>${rowsHtml}</tbody></table></div></details>`;
  }).join('');

  const footnote = `<p class="cmp-src">${JA()
    ? '行をクリックすると地図の表示指標が切り替わります。出典：住民基本台帳（2026年1月）、出入国在留管理庁（2025年12月）、国交省ハザードマップ・地価公示（2026年）・不動産情報ライブラリ、NIED J-SHIS（2024年）、総務省 住宅・土地統計調査（2023年）、e-Stat 社会・人口統計体系。'
    : 'Click any metric row to map it in 3D. Sources: Resident register (Jan 2026), ISA (Dec 2025), MLIT hazard zones / official land prices (2026) / Reinfolib sales, NIED J-SHIS (2024), 2023 Housing and Land Survey, and e-Stat Life indicators.'}</p>`;

  drawerEl.innerHTML = top + addBox + sectionsHtml + footnote;
  wireAddSearch();
}

function wireAddSearch() {
  const inp = $('cmp-q'), ul = $('cmp-qres');
  if (!inp || !ul) return;
  let cands = [], cur = -1;
  const draw = () => {
    if (!cands.length) { ul.hidden = true; ul.innerHTML = ''; return; }
    ul.hidden = false;
    ul.innerHTML = cands.map((c, i) => `<li><button type="button" data-idx="${i}" aria-selected="${i === cur}">${esc(c.label)}<small>${esc(c.sub || '')}</small></button></li>`).join('');
  };
  inp.addEventListener('input', async () => {
    await ensureIndex();
    cands = searchCandidates(inp.value);
    cur = cands.length ? 0 : -1;
    draw();
  });
  inp.addEventListener('keydown', e => {
    if (ul.hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); cur = (cur + 1) % cands.length; draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); cur = (cur - 1 + cands.length) % cands.length; draw(); }
    else if (e.key === 'Enter' && cur >= 0 && cands[cur]) { e.preventDefault(); addItem(cands[cur], true); }
    else if (e.key === 'Escape') { ul.hidden = true; }
  });
  ul.addEventListener('click', e => {
    const b = e.target.closest('[data-idx]');
    if (b && cands[+b.dataset.idx]) addItem(cands[+b.dataset.idx], true);
  });
}

// ---------- actions ----------
function addItem(it, flyNow = false) {
  if (!it) return;
  if (CMP.items.some(x => itemKey(x) === itemKey(it))) return;
  if (CMP.items.length >= MAX) {
    announce(JA() ? `最大${MAX}地域まで比較できます` : `Maximum of ${MAX} places in comparison`);
    return;
  }
  CMP.items.push(it);
  announce((JA() && it.ja ? it.ja : it.label) + (JA() ? 'を比較に追加しました' : ' added to comparison'));
  syncPinButton();
  renderTray();
  if (CMP.open) { syncUrl(false); renderDrawer(flyNow); }
}

function removeAt(idx) {
  const [rm] = CMP.items.splice(idx, 1);
  if (rm) announce((JA() && rm.ja ? rm.ja : rm.label) + (JA() ? 'を比較から外しました' : ' removed from comparison'));
  syncPinButton();
  if (!CMP.items.length && CMP.open) { close(true); return; }
  renderTray();
  if (CMP.open) { syncUrl(false); renderDrawer(true); }
}

function toggleCurrent() {
  const cur = currentPlace();
  if (!cur) return;
  const idx = CMP.items.findIndex(x => itemKey(x) === itemKey(cur));
  if (idx >= 0) removeAt(idx);
  else addItem(cur);
}

function open(pushUrl = true) {
  if (!CMP.open) {
    CMP.prevPath = location.pathname;
    CMP.prevNav = {level: S.level, pref: S.pref, region: S.region, city: S.city, oaza: S.oaza, chome: S.chome};
  }
  CMP.open = true;
  document.querySelector('.app')?.classList.add('cmp-open');
  $('panel')?.classList.add('cmp-mode');
  if (drawerEl) drawerEl.hidden = false;
  renderTray();
  syncUrl(pushUrl);
  renderDrawer(true);
}

function close(restoreUrl = true) {
  if (!CMP.open) return;
  CMP.open = false;
  CMP.activeMetric = null;
  window.CMP_HL = [];
  document.querySelector('.app')?.classList.remove('cmp-open');
  $('panel')?.classList.remove('cmp-mode');
  if (drawerEl) drawerEl.hidden = true;
  syncPinButton();
  renderTray();
  if (restoreUrl && location.pathname.startsWith('/compare/')) {
    if (CMP.prevNav) go(CMP.prevNav);
    else go({level: 'japan'});
  } else {
    refresh();
  }
}

function navigateToItem(idx) {
  const it = CMP.items[idx];
  if (!it) return;
  close(false);
  if (it.kind === 'pref') go({level: 'pref', pref: it.id});
  else if (it.kind === 'region') go(regionNav(it.id));
  else if (it.kind === 'muni') go({level: 'city', city: it.id});
  else if (it.kind === 'oaza') go({level: 'oaza', city: it.city, oaza: it.id});
  else if (it.kind === 'chome') go({level: 'chome', city: it.city, oaza: it.oaza, chome: it.id});
  else if (it.kind === 'city' && it.pp) go({level: 'pref', pref: it.pp});
}

// ---------- delegated events ----------
document.addEventListener('click', e => {
  const t = e.target;
  const rm = t.closest('[data-cmp-rm]');
  if (rm) { removeAt(+rm.dataset.cmpRm); return; }
  if (t.closest('[data-cmp-open]')) { open(true); return; }
  if (t.closest('[data-cmp-close]')) { close(true); return; }
  if (t.closest('[data-cmp-clear]')) { CMP.items = []; window.CMP_HL = []; close(true); renderTray(); syncPinButton(); return; }
  if (t.closest('[data-cmp-diff]')) { CMP.diff = !CMP.diff; renderDrawer(false); return; }
  const base = t.closest('[data-cmp-base]');
  if (base) { const i = +base.dataset.cmpBase; if (i > 0 && i < CMP.items.length) { const [x] = CMP.items.splice(i, 1); CMP.items.unshift(x); syncUrl(false); renderDrawer(false); } return; }
  const nav = t.closest('[data-cmp-nav]');
  if (nav) { navigateToItem(+nav.dataset.cmpNav); return; }
  const cp = t.closest('[data-cmp-copy]');
  if (cp) {
    const url = location.origin + (comparePath() || location.pathname);
    navigator.clipboard?.writeText(url).then(() => {
      const prev = cp.textContent;
      cp.textContent = JA() ? 'コピーしました ✓' : 'Copied ✓';
      setTimeout(() => { cp.textContent = prev; }, 1600);
    }).catch(() => {});
    return;
  }
  const mr = t.closest('tr[data-cmp-metric]');
  if (mr && !t.closest('button')) {
    const id = mr.dataset.cmpMetric;
    for (const s of SECTIONS) { const m = s.metrics.find(x => x.id === id); if (m) { applyMetricToMap(m); break; } }
  }
});

addEventListener('popstate', e => {
  if (location.pathname.startsWith('/compare/')) {
    const slugs = location.pathname.slice('/compare/'.length).split('+').filter(Boolean);
    openFromSlugs(slugs, false);
  } else if (CMP.open) {
    close(false);
  }
});

async function openFromSlugs(slugs, pushUrl = false) {
  await ensureIndex();
  const items = slugs.map(itemFromSlug).filter(Boolean).slice(0, MAX);
  if (!items.length) { go({level: 'japan'}); return; }
  CMP.items = items;
  syncPinButton();
  open(pushUrl);
}

async function openFromAsk(entities) {
  await ensureIndex();
  const items = (entities || []).map(itemFromAskEntity).filter(Boolean).slice(0, MAX);
  if (!items.length) return;
  CMP.items = items;
  syncPinButton();
  open(true);
}

// ---------- public hook ----------
window.SLM_CMP = {
  sync() { mount(); syncPinButton(); renderTray(); },
  openFromSlugs,
  openFromAsk,
  isOpen: () => CMP.open,
};

mount();
syncPinButton();
})();
