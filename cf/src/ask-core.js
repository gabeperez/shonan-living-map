// Ask panel core: query schema, prompt, rule parser, validation and scoring.
// Pure functions with no DOM, shared by the page (lib/ask), the inference worker, the eval harness and node.
// A query is plain JSON; the page's executor (ask.js) computes every answer from the loaded data.
(function (root) {
'use strict';
const A = {};
// everyday-life questions the Life tab answers (checked before the out-of-scope list, which still catches crime, jobs, weather)
A.lifeMetric = q => { const ql = q.toLowerCase();
  if (/\b(life expectancy|live longest|longevity|lifespan|live the longest)\b|平均寿命|長寿|平均余命/.test(ql)) return 'life_exp';
  if (/\b(average age|median age|youngest|oldest)\b|平均年齢|若い/.test(ql)) return 'avg_age';
  if (/\b(nurser(y|ies)|daycare|day care|childcare|child care|preschools?|hoikuen|kindergartens?)\b|保育|幼稚園|待機児童/.test(ql)) return 'childcare';
  if (/\b(class sizes?|pupils per teacher|student[- ]teacher|teacher ratio|smaller classes|smallest classes|schools?)\b|教員一人|先生一人|学級|学校/.test(ql)) return 'class_size';
  if (/\bhospitals?\b|病院/.test(ql)) return 'hospitals';
  if (/\b(clinics?|doctors?|gps?|medical|healthcare|health care|dentists?)\b|診療所|クリニック|医者|医療|歯医者/.test(ql)) return 'clinics';
  if (/\b(incomes?|salar(y|ies)|wealthy|wealthiest|richest|rich|affluent|earn\w*|high[- ]income|low[- ]income|poor|poorer|poorest|poverty)\b|所得|年収|収入|裕福|お金持ち|高所得/.test(ql)) return 'income';
  if (/\b(elderly|older people|retirees|ageing|aging|seniors?|65 and over|old people)\b|高齢|お年寄り/.test(ql)) return 'elderly';
  if (/\b(kids|children|young families|famil(y|ies) with (kids|children)|family[- ]friendly|for families|lots of kids)\b|子ども|子供|子育て|ファミリー/.test(ql)) return 'children';
  return null; };

A.INTENTS = ['rank', 'find', 'compare', 'overlap', 'navigate', 'explain'];
A.LEVELS = ['pref', 'muni', 'oaza', 'chome'];
A.METRICS = ['foreign', 'foreign_share', 'group', 'group_share', 'foreign_growth', 'population', 'population_growth', 'japanese',
  'hazard_any', 'tsunami', 'flood', 'landslide', 'quake', 'land_price', 'rent', 'sale_price',
  'income', 'clinics', 'hospitals', 'class_size', 'childcare', 'children', 'elderly', 'life_exp', 'avg_age', 'overview', 'none'];
A.LAYOUTS = ['any', '1R', '1K', '1DK', '1LDK', '2K', '2DK', '2LDK', '3LDK', '4LDK'];
// visa groups: the map's eight ISA groups plus "high_skill", a narrower set of statuses (listed in every answer)
A.VISA = ['high_skill', 'pro', 'skill', 'intern', 'student', 'perm', 'spouse', 'family', 'other'];
// groups of nationalities ("westerners", "Europeans"): a group key 'bloc:<id>' whose count is the sum of its members.
// Members are listed by their ISA Japanese name, so countries the index only names in Japanese are included too.
const ANGLO = ['米国', '英国', 'カナダ', 'オーストラリア', 'ニュージーランド', 'アイルランド'];
const W_EUROPE = ['フランス', 'ドイツ', 'イタリア', 'スペイン', 'ポルトガル', 'オランダ', 'ベルギー', 'ルクセンブルク', 'スイス', 'オーストリア', 'スウェーデン', 'ノルウェー', 'デンマーク', 'フィンランド', 'アイスランド', 'ギリシャ', 'マルタ', 'モナコ', 'リヒテンシュタイン', 'アンドラ', 'サンマリノ'];
const NOT_EUROPE = ['ウズベキスタン', 'キルギス', 'カザフスタン', 'タジキスタン', 'トルクメニスタン', 'アゼルバイジャン', 'ジョージア', 'アルメニア'];
const LATIN_NA = ['メキシコ', 'キューバ', 'ドミニカ共和国', 'コスタリカ', 'エルサルバドル', 'グアテマラ', 'ホンジュラス', 'パナマ', 'ニカラグア'];
A.BLOCS = {
  western: {en: 'Western', label: 'Western nationals', ja: '欧米国籍の人', what: 'the US, Canada, the UK, Ireland, Australia, New Zealand and Western Europe', pick: n => ANGLO.includes(n.ja) || W_EUROPE.includes(n.ja),
    words: ['westerners', 'westerner', 'western people', 'western nationals', 'western foreigners', 'western expats', 'western residents', 'western families', 'people from the west', '欧米人', '欧米系', '欧米', '西洋人', '西洋']},
  anglo: {en: 'English-speaking', label: 'nationals of English-speaking countries', ja: '英語圏の国籍の人', what: 'the US, the UK, Canada, Australia, New Zealand and Ireland (people from the Philippines, India, Singapore and elsewhere also speak English but are not counted)', pick: n => ANGLO.includes(n.ja),
    words: ['english speakers', 'english speaker', 'english-speaking', 'english speaking', 'native english', 'anglophones', 'anglophone', 'english-speaking countries', '英語圏', '英語を話す', 'ネイティブスピーカー']},
  europe: {en: 'European', label: 'European nationals', ja: 'ヨーロッパ国籍の人', what: 'every European country including Russia and Ukraine (Central Asia and the Caucasus left out)', pick: n => n.reg === 'Europe' && !NOT_EUROPE.includes(n.ja),
    words: ['europeans', 'european people', 'european nationals', 'european expats', 'european residents', 'european foreigners', 'people from europe', 'from europe', 'ヨーロッパ人', 'ヨーロッパ系', 'ヨーロッパ', '欧州人', '欧州']},
  namerica: {en: 'North American', label: 'US and Canadian nationals', ja: '米国・カナダ国籍の人', what: 'the US and Canada', pick: n => ['米国', 'カナダ'].includes(n.ja),
    words: ['north americans', 'north american', '北米人', '北米']},
  latin: {en: 'Latin American', label: 'Latin American nationals', ja: '中南米国籍の人', what: 'South America (except Guyana and Suriname), Mexico, Central America, Cuba and the Dominican Republic', pick: n => (n.reg === 'South America' && !['ガイアナ', 'スリナム'].includes(n.ja)) || LATIN_NA.includes(n.ja),
    words: ['latin americans', 'latin american', 'south americans', 'south american', 'latinos', 'latinas', 'latino', 'latina', 'latinx', 'hispanics', 'hispanic', '中南米', '南米人', '南米', 'ラテンアメリカ', 'ラテン系']},
  african: {en: 'African', label: 'African nationals', ja: 'アフリカ国籍の人', what: 'every African country', pick: n => n.reg === 'Africa',
    words: ['africans', 'african people', 'african nationals', 'people from africa', 'from africa', 'アフリカ人', 'アフリカ系', 'アフリカ']},
};
A.isBloc = g => typeof g === 'string' && g.startsWith('bloc:') && !!A.BLOCS[g.slice(5)];
A.HIGH_SKILL = ['高度専門職１号イ', '高度専門職１号ロ', '高度専門職１号ハ', '高度専門職２号', '技術・人文知識・国際業務', '経営・管理', '企業内転勤', '法律・会計業務', '医療', '研究', '教授'];
A.METRIC_LENS = {foreign: 'res', foreign_share: 'res', group: 'res', group_share: 'res', foreign_growth: 'res', population: 'res', population_growth: 'res', japanese: 'res',
  hazard_any: 'haz', tsunami: 'haz', flood: 'haz', landslide: 'haz', quake: 'haz', land_price: 'home', rent: 'home', sale_price: 'home',
  income: 'life', clinics: 'life', hospitals: 'life', class_size: 'life', childcare: 'life', children: 'life', elderly: 'life', life_exp: 'life', avg_age: 'life', overview: null, none: null};
// Life metric -> the page's Life measure and the index field
A.LIFE_KEY = {income: 'inc', clinics: 'clin', hospitals: 'hosp', class_size: 'ppt', childcare: 'nurs', children: 'kids', elderly: 'old', life_exp: 'lifeF', avg_age: 'avgAge'};
// Life measures the 2025 Census also gives per neighbourhood
A.NB_METRIC = {children: 'kids', elderly: 'old', avg_age: 'avgAge'};
A.HAZ_KEY = {hazard_any: 'any', tsunami: 'tsu', flood: 'flood', landslide: 'slide', quake: 'eq60'};

// ---------- text helpers ----------
const nfkc = s => String(s || '').normalize('NFKC');
const low = s => nfkc(s).toLowerCase();
const squash = s => low(s).replace(/[\s\-_'’.,()・]/g, '');
const hasJa = s => /[぀-ヿ㐀-鿿]/.test(s);
function lev(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  // optimal string alignment distance (a swapped pair of letters counts as one edit)
  let pp = null, prev = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (pp && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], pp[j - 2] + 1);
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    pp = prev; prev = cur;
  }
  return prev[b.length];
}
A.lev = lev;
const tolerance = n => n >= 9 ? 2 : n >= 5 ? 1 : 0;

// English and Spanish demonyms and common Japanese names; anything else matches the ISA name itself
const DEMONYM = {
  'United States': ['american', 'americans', 'us', 'usa', 'u.s.', 'u.s', 'united states', 'america', 'yank', 'yanks', 'estadounidense', 'estadounidenses', 'norteamericano', 'norteamericanos', 'アメリカ', 'アメリカ人', '米国人', '米国籍'],
  'Colombia': ['colombian', 'colombians', 'colombiano', 'colombianos', 'colombiana', 'colombianas', 'コロンビア人'],
  'China': ['chinese', 'chino', 'chinos', '中国人'], 'Vietnam': ['vietnamese', 'viet nam', 'ベトナム人'], 'South Korea': ['korean', 'koreans', 'korea', 'south korean', '韓国人'],
  'Korea (Chosen)': ['朝鮮', '朝鮮籍'], 'Philippines': ['filipino', 'filipinos', 'filipina', 'filipinas', 'philippine', 'pinoy', 'フィリピン人'], 'Nepal': ['nepali', 'nepalese', 'nepalis'],
  'Indonesia': ['indonesian', 'indonesians'], 'Myanmar': ['burmese', 'myanmarese', 'burma'], 'Brazil': ['brazilian', 'brazilians', 'brasileiro', 'brasileiros', 'brasileño', 'brasileños', 'brasil'],
  'Sri Lanka': ['sri lankan', 'sri lankans'], 'India': ['indian', 'indians'], 'Taiwan': ['taiwanese'], 'Peru': ['peruvian', 'peruvians', 'peruano', 'peruanos'], 'Thailand': ['thai', 'thais'],
  'Bangladesh': ['bangladeshi', 'bangladeshis'], 'Cambodia': ['cambodian', 'cambodians'], 'Pakistan': ['pakistani', 'pakistanis'], 'Mongolia': ['mongolian', 'mongolians'], 'Malaysia': ['malaysian', 'malaysians'],
  'Singapore': ['singaporean', 'singaporeans'], 'Laos': ['laotian', 'lao'], 'Iran': ['iranian', 'iranians'], 'Turkey': ['turkish', 'turks', 'türkiye'], 'Uzbekistan': ['uzbek', 'uzbeks'],
  'United Kingdom': ['british', 'brits', 'brit', 'uk', 'u.k.', 'england', 'english', 'britain', 'great britain', 'scottish', 'welsh', 'イギリス', 'イギリス人', '英国人'],
  'France': ['french', 'francais', 'français', 'フランス人'], 'Germany': ['german', 'germans', 'ドイツ人'], 'Italy': ['italian', 'italians'], 'Spain': ['spanish', 'spaniard', 'spaniards', 'españoles'],
  'Russia': ['russian', 'russians'], 'Ukraine': ['ukrainian', 'ukrainians'], 'Netherlands': ['dutch', 'holland'], 'Ireland': ['irish'], 'Sweden': ['swedish', 'swede', 'swedes'], 'Poland': ['polish', 'poles'],
  'Switzerland': ['swiss'], 'Belgium': ['belgian', 'belgians'], 'Romania': ['romanian', 'romanians'], 'Portugal': ['portuguese'], 'Finland': ['finnish', 'finns'], 'Denmark': ['danish', 'danes'],
  'Norway': ['norwegian', 'norwegians'], 'Austria': ['austrian', 'austrians'], 'Canada': ['canadian', 'canadians', 'カナダ人'], 'Mexico': ['mexican', 'mexicans', 'mexicano', 'mexicanos'],
  'Bolivia': ['bolivian', 'bolivians'], 'Argentina': ['argentine', 'argentinian', 'argentinians', 'argentines', 'argentino', 'argentinos'], 'Paraguay': ['paraguayan', 'paraguayans'], 'Chile': ['chilean', 'chileans', 'chileno', 'chilenos'],
  'Australia': ['australian', 'australians', 'aussie', 'aussies', 'オーストラリア人', '豪州'], 'New Zealand': ['new zealander', 'new zealanders', 'kiwi', 'kiwis', 'nz'],
  'Nigeria': ['nigerian', 'nigerians'], 'Ghana': ['ghanaian', 'ghanaians'], 'Kenya': ['kenyan', 'kenyans'], 'Egypt': ['egyptian', 'egyptians'], 'South Africa': ['south african', 'south africans'],
  'Afghanistan': ['afghan', 'afghans'], 'Israel': ['israeli', 'israelis'], 'Saudi Arabia': ['saudi', 'saudis'], 'Jamaica': ['jamaican', 'jamaicans'], 'Czechia': ['czech', 'czechs'],
  'Hungary': ['hungarian', 'hungarians'], 'Greece': ['greek', 'greeks'],
};
const VISA_WORDS = [
  ['high_skill', ['high achieving', 'high-achieving', 'highachieving', 'highly skilled', 'high skilled', 'high-skilled', 'skilled professionals', 'professionals', 'professional', 'engineers', 'engineer', 'white collar', 'white-collar', 'expat professionals', 'executives', 'business managers', 'researchers', 'high earners', 'talent', 'elite', '高度人材', '高度専門職', '専門職', 'エンジニア', '技術・人文知識', '技人国', '経営・管理', '経営管理', 'ホワイトカラー']],
  ['intern', ['technical interns', 'technical intern', 'trainees', 'interns', '技能実習生', '技能実習', '実習生']],
  ['skill', ['skilled workers', 'specified skilled', 'tokutei ginou', 'care workers', 'blue collar', 'factory workers', '特定技能', '介護']],
  ['student', ['students', 'student', 'international students', '留学生', '留学', '学生']],
  ['perm', ['permanent residents', 'permanent resident', 'long-term residents', 'long term residents', '永住者', '永住', '定住者']],
  ['spouse', ['spouses of japanese', 'married to japanese', 'spouse visa', '日本人の配偶者', '配偶者']],
  ['family', ['dependents', 'dependants', 'family visa', 'family members', '家族滞在']],
];

// ---------- vocabulary from the Ask index (out/ask/ask.json) ----------
A.vocab = function (ix) {
  const V = {ix, nats: [], natByName: {}, aliases: [], places: [], muniBy: {}, prefBy: {}, regionBy: {}};
  for (const [en, ja, reg, tot] of ix.nats) { V.nats.push(en); V.natByName[en] = {en, ja, reg, tot}; }
  const addAlias = (k, nat) => { k = low(k); if (k.length >= 2) V.aliases.push({k, nat, ja: hasJa(k), sq: squash(k)}); };
  for (const n of V.nats) {
    const {ja} = V.natByName[n];
    addAlias(n, n); addAlias(ja, n); addAlias(ja + '人', n);
    for (const d of DEMONYM[n] || []) addAlias(d, n);
  }
  V.aliases.sort((a, b) => b.k.length - a.k.length);
  ix.prefs.forEach(([pp, ja, en, slug]) => {
    V.prefBy[pp] = {pp, ja, en, slug};
    V.places.push({kind: 'pref', id: pp, pp, label: en, ja, pop: 1e9, keys: [en, slug, ja, ja.replace(/[都道府県]$/, ''), en + ' prefecture', en + '-ken']});
  });
  // the usual groupings of prefectures ("Kyushu", "関西"); 中国 alone is China, so the Chugoku region needs 地方
  for (const [id, en, ja, pps, extra] of AREAS) V.places.push({kind: 'area', id, pp: pps[0], label: en, ja, pop: 2e9, codes: pps, keys: [en, ja, ...extra]});
  ix.regions.forEach(r => {
    V.regionBy[r.slug] = r;
    V.places.push({kind: 'region', id: r.slug, pp: r.pref, label: r.en, ja: r.ja, pop: 0, keys: [r.en, r.slug, r.ja]});
  });
  const parents = {};
  ix.munis.forEach(m => {
    V.muniBy[m.c] = m;
    const en = m.en.replace(/ \((Town|Village)\)$/, '').replace(/ Ward$/, '');
    const keys = [en, m.slug || '', m.ja, m.ja.replace(/[市町村区]$/, '')];
    if (m.parent) { // designated-city wards: "Tsurumi Ward" alone is ambiguous, keep the city prefix
      const p = parents[m.parent] = parents[m.parent] || {codes: [], ja: m.parent, en: en.split(' ')[0], pp: m.pp, pop: 0};
      p.codes.push(m.c); p.pop += m.pop || 0;
      keys.push(m.parent + m.ja.replace(m.parent, ''));
    }
    V.places.push({kind: 'muni', id: m.c, pp: m.pp, label: m.en, ja: m.ja, pop: m.pop || 0, keys});
  });
  {
    const wards = ix.munis.filter(m => m.parent), cnt = {};
    const enOf = m => m.en.replace(/ \((Town|Village)\)$/, '').replace(/ Ward$/, '');
    const baseEn = m => m.parent ? enOf(m).split(' ').slice(1).join(' ') : enOf(m);
    const baseJa = m => m.parent ? m.ja.replace(m.parent, '') : m.ja;
    for (const m of ix.munis) { for (const k of [low(baseEn(m)), baseJa(m), baseJa(m).replace(/[市町村区]$/, '')]) cnt[k] = (cnt[k] || 0) + 1; }
    for (const m of wards) {
      const p = V.places.find(x => x.kind === 'muni' && x.id === m.c), en = low(baseEn(m)), ja = baseJa(m), jb = ja.replace(/区$/, '');
      if (cnt[en] === 1 && !COMMON.has(en)) p.keys.push(en);
      if (cnt[ja] === 1) p.keys.push(ja);
      if (cnt[jb] === 1 && jb.length >= 2 && !JA_COMMON.has(jb)) p.keys.push(jb);
    }
  }
  // wards that share a name ("小倉北区", "小倉南区"): people say Kokura for both
  for (const p of Object.values(parents)) {
    const ws = p.codes.map(c => V.muniBy[c]).map(m => ({m, ja: m.ja.replace(p.ja, '').replace(/区$/, ''), en: m.en.replace(/ Ward$/, '').split(' ').slice(1).join(' ')}));
    const by = {};
    for (const w of ws) if (w.ja.length >= 3) (by[w.ja.slice(0, 2)] = by[w.ja.slice(0, 2)] || []).push(w);
    for (const [ja, g] of Object.entries(by)) {
      if (g.length < 2) continue;
      let en = g[0].en; for (const w of g) while (!w.en.startsWith(en)) en = en.slice(0, -1);
      if (en.length < 4) continue;
      const label = `${en}, ${p.en}`;
      V.places.push({kind: 'city', id: g.map(w => w.m.c).join(','), codes: g.map(w => w.m.c), pp: p.pp, label, ja, pop: g.reduce((a, w) => a + (w.m.pop || 0), 0), keys: [en, label, ja]});
    }
  }
  for (const p of Object.values(parents)) V.places.push({kind: 'city', id: p.codes.join(','), codes: p.codes, pp: p.pp, label: p.en, ja: p.ja, pop: p.pop * 1.01, keys: [p.en, p.en + ' city', p.ja, p.ja.replace(/市$/, '')]});
  for (const p of V.places) {
    p.lat = [...new Set(p.keys.filter(k => k && !hasJa(k)).map(k => low(k).replace(/-/g, ' ').replace(/\s+/g, ' ').trim()))].filter(k => k.length >= 2);
    p.jk = [...new Set(p.keys.filter(k => k && hasJa(k)).map(nfkc))].filter(k => k.length >= 2);
  }
  V.placeWords = new Set(V.places.flatMap(p => p.lat.filter(k => !k.includes(' '))));
  V.blocs = {}; for (const [k, b] of Object.entries(A.BLOCS)) V.blocs['bloc:' + k] = V.nats.filter(n => b.pick(V.natByName[n]));
  V.groupEnum = [...A.VISA, ...V.nats, ...Object.keys(V.blocs)];
  return V;
};

// ---------- place resolution ----------
A.here = function (ctx) {
  if (!ctx || !ctx.level || ctx.level === 'japan') return {kind: 'japan', id: 'japan', label: 'Japan'};
  if (ctx.level === 'region' && ctx.region) return {kind: 'region', id: ctx.region, pp: ctx.pref, label: ctx.regionLabel || ctx.region};
  if (ctx.level === 'pref') return ctx.region ? {kind: 'region', id: ctx.region, pp: ctx.pref, label: ctx.regionLabel || ctx.region} : {kind: 'pref', id: ctx.pref, pp: ctx.pref, label: ctx.prefLabel || ctx.pref};
  return {kind: 'muni', id: ctx.city, pp: ctx.pref, label: ctx.cityLabel || ctx.city, sub: ctx.level !== 'city' ? {level: ctx.level, oaza: ctx.oaza, chome: ctx.chome, label: ctx.areaLabel} : null};
};
const HERE_RE = /\b(here|this (area|town|city|place|neighbou?rhood|ward|prefecture|region|view)|around here|near here|where i am|current (view|area))\b|ここ|この辺|このあたり|この地域|このエリア|この町|この街|この市|この区|この県|近く/;
A.resolvePlace = function (V, name, ctx) {
  if (name == null) return null;
  const s = String(name).trim();
  if (!s) return null;
  const l = low(s);
  if (/^(japan|all of japan|nationwide|全国|日本|日本全国|whole country)$/.test(l)) return {kind: 'japan', id: 'japan', label: 'Japan'};
  if (/^(here|current|current view|this area|view|ここ)$/.test(l) || HERE_RE.test(l)) return A.here(ctx);
  { const h = /^hood:(\d{5}:.+)$/.exec(s); if (h) return A.hoodPlace(V, h[1]); }
  const sq = squash(s.replace(/\b(city|ward|town|village|prefecture|-shi|-ku|-machi|-cho|-ken)\b/gi, ''));
  let best = null;
  const consider = (p, score) => { if (!best || score > best.score || (score === best.score && p.pop > best.p.pop)) best = {p, score}; };
  for (const p of V.places) {
    for (const k of p.lat) { const ks = squash(k); if (ks === sq) consider(p, 10); else if (sq.length >= 5 && lev(ks, sq, tolerance(sq.length)) <= tolerance(sq.length)) consider(p, 6); }
    for (const k of p.jk) { if (k === nfkc(s)) consider(p, 10); else if (nfkc(s).replace(/[都道府県市区町村]$/, '') === k) consider(p, 9); }
  }
  // a ward written with its city ("Yokohama Naka") or a city that is a ward group
  if (!best || best.score < 6) {
    for (const p of V.places) for (const k of p.lat) if (k.length >= 4 && sq.includes(squash(k)) && squash(k).length >= sq.length * 0.6) consider(p, 5);
  }
  if (!best) return null;
  const p = best.p;
  return {kind: p.kind, id: p.id, pp: p.pp, label: p.label, ja: p.ja, codes: p.codes};
};
// every place named in free text (used by the rule parser)
A.findPlaces = function (V, text, ctx) {
  const t = nfkc(text), tl = t.toLowerCase().replace(/-/g, ' ');
  const hits = [];
  const taken = new Array(tl.length).fill(false);
  const free = (i, n) => { for (let j = i; j < i + n; j++) if (taken[j]) return false; return true; };
  const take = (i, n) => { for (let j = i; j < i + n; j++) taken[j] = true; };
  const cands = [];
  for (const p of V.places) {
    for (const k of p.lat) {
      let i = tl.indexOf(k);
      while (i >= 0) {
        const before = i === 0 || !/[a-z]/.test(tl[i - 1]), after = i + k.length >= tl.length || !/[a-z]/.test(tl[i + k.length]);
        // short or English-looking keys count only when capitalised in the question ("Mine", "Ota", "Ise")
        const cap = /[A-Z]/.test(t[i]);
        if (before && after && (k.length > 4 && !COMMON.has(k) || cap)) cands.push({p, i, n: k.length});
        i = tl.indexOf(k, i + 1);
      }
    }
    for (const k of p.jk) {
      // "いの" (いの町) inside 多いの, "東北" (東北町) in 東北地方: kana-only names and everyday words count only with their suffix
      const loose = p.kind === 'muni' && (/^[ぁ-んー]+$/.test(k) || JA_COMMON.has(k));
      let i = t.indexOf(k);
      while (i >= 0) { if ((!loose || /[市町村区]/.test(t[i + k.length] || '')) && !/^([海湾]|地方|内海)/.test(t.slice(i + k.length, i + k.length + 2))) cands.push({p, i, n: k.length, ja: true}); i = t.indexOf(k, i + 1); }
    }
  }
  // typos: capitalised words of six letters or more
  const re = /\b([A-Z][a-z]{5,}|[a-z]{7,})\b/g; let m;
  while ((m = re.exec(t))) {
    const w = m[0].toLowerCase(); if (COMMON.has(w) || NOT_PLACE.has(w) || A.natFromWord(V, w) || V.places.some(p => p.lat.includes(w))) continue;
    let bp = null;
    for (const p of V.places) for (const k of p.lat) if (k.length >= 6 && !k.includes(' ') && lev(k, w, 1) <= 1 && k !== w && (!bp || p.pop > bp.pop)) bp = p;
    if (bp && !(V.hoodR && V.hoodR.has(w))) cands.push({p: bp, i: m.index, n: w.length, fuzzy: true});
  }
  // neighbourhoods: a town or prefecture named in the same question says which one
  const named = cands.filter(c => !c.fuzzy).map(c => c.p);
  const hc = hoodCands(V, t, tl, ctx, named);
  for (const h of hc) {
    // the same span as a town name ("藤沢" the city and 藤沢 the neighbourhood): the town, unless the town is named as well
    if (!h.named && cands.some(c => c.i === h.i && c.n === h.n && !c.fuzzy)) continue;
    const hp = A.hoodPlace(V, h.id); if (hp) cands.push({p: {...hp, label: 'hood:' + hp.id, pop: -1}, i: h.i, n: h.n, hood: true});
  }
  cands.sort((a, b) => b.n - a.n || (b.p.kind === 'city') - (a.p.kind === 'city') || b.p.pop - a.p.pop);
  for (const c of cands) if (free(c.i, c.n)) { take(c.i, c.n); hits.push(c); }
  // a prefecture next to a town narrows which town ("Fuchu, Tokyo")
  hits.sort((a, b) => a.i - b.i);
  const res = hits.map(h => ({kind: h.p.kind, id: h.p.id, pp: h.p.pp, label: h.p.label, ja: h.p.ja, codes: h.p.codes, c: h.p.c, at: h.i, n: h.n}));
  // names that are a neighbourhood in many towns, where no other place covers that spot
  res.ambiguous = (hc.amb || []).filter(x => free(x.at, x.n)).map(x => ({word: x.word, towns: x.towns.map(c => ({c, en: (V.muniBy[c] || {}).en || c, ja: (V.muniBy[c] || {}).ja || '', pp: c.slice(0, 2)}))}));
  return res;
};
// English words that are also place names (Mine, Ise...) and words that should never be read as a place
const NOT_PLACE = new Set(['foreigners', 'foreign', 'residents', 'cheapest', 'safest', 'highest', 'population', 'neighbourhoods', 'neighborhoods', 'permanent', 'students', 'international', 'professionals', 'americans', 'colombians', 'between', 'compare', 'fastest', 'growing', 'concentrated', 'expensive', 'earthquake', 'tsunami', 'landslide', 'flooding', 'japanese', 'prefecture', 'municipality', 'average', 'achieving', 'skilled', 'interns', 'technical', 'british', 'australian', 'nepalese', 'brazilians', 'filipinos', 'vietnamese', 'chinese', 'number', 'changed', 'apartment', 'apartments', 'weather', 'schools', 'kitchen', 'bedroom', 'bedrooms', 'million', 'monthly', 'nearest', 'somewhere', 'anywhere', 'everywhere', 'cheaper', 'beaches', 'coastline', 'without', 'outside', 'nearby', 'quieter', 'family', 'families', 'people', 'places', 'cities', 'towns', 'villages', 'wards', 'percentage', 'proportion', 'losing', 'declining', 'increasing', 'overlap', 'together', 'should', 'condo', 'condos', 'property', 'properties', 'houses', 'housing', 'rental', 'rentals', 'hazard', 'hazards', 'disaster', 'disasters', 'diverse', 'diversity']);
const AREAS = [
  ['hokkaido-tohoku', 'Tohoku', '東北地方', ['02', '03', '04', '05', '06', '07'], ['tohoku region', 'tohoku', '東北']],
  ['kanto', 'Kanto', '関東地方', ['08', '09', '10', '11', '12', '13', '14'], ['kanto region', 'kanto', '関東', '関東圏']],
  ['greater-tokyo', 'Greater Tokyo', '首都圏', ['11', '12', '13', '14'], ['greater tokyo', 'greater tokyo area', 'tokyo metropolitan area', 'tokyo area', '一都三県', '東京圏']],
  ['hokuriku', 'Hokuriku', '北陸地方', ['15', '16', '17', '18'], ['hokuriku', '北陸']],
  ['chubu', 'Chubu', '中部地方', ['15', '16', '17', '18', '19', '20', '21', '22', '23'], ['chubu', 'chubu region']],
  ['tokai', 'Tokai', '東海地方', ['21', '22', '23', '24'], ['tokai', '東海']],
  ['kansai', 'Kansai', '関西', ['24', '25', '26', '27', '28', '29', '30'], ['kansai', 'kinki', 'kansai region', '近畿', '近畿地方', '関西地方', '関西圏']],
  ['chugoku', 'Chugoku', '中国地方', ['31', '32', '33', '34', '35'], ['chugoku', 'chugoku region', '山陰', '山陽']],
  ['shikoku', 'Shikoku', '四国', ['36', '37', '38', '39'], ['shikoku', '四国地方']],
  ['kyushu', 'Kyushu', '九州', ['40', '41', '42', '43', '44', '45', '46'], ['kyushu', '九州地方']],
  ['kyushu-okinawa', 'Kyushu and Okinawa', '九州・沖縄', ['40', '41', '42', '43', '44', '45', '46', '47'], ['九州沖縄']],
];
const JA_COMMON = new Set(['南部', '北部', '東部', '西部', '中部', '東北', '中央', '本町', '上野', '大和', '清水', '朝日', '旭', '緑', '昭和', '大町', '中町', '北', '南', '東', '西', '中', '港', '美浜', '白鷹', '和', '岬', '太子', '長和', '高森', '平和', '豊', '浜']);
const COMMON = new Set(['most', 'mine', 'here', 'there', 'where', 'which', 'many', 'near', 'with', 'safe', 'rent', 'live', 'area', 'japan', 'tokyo bay', 'south', 'north', 'east', 'west', 'kita', 'minami', 'naka', 'nishi', 'higashi', 'chuo', 'midori', 'aoba', 'sakae', 'izumi', 'asahi', 'hon', 'oi', 'ise', 'ama', 'ena', 'aki', 'ina', 'kai', 'ono', 'ota', 'oga', 'yu', 'mino', 'mito', 'seto', 'hino', 'nan', 'tama', 'kami', 'ami', 'beach', 'ocean', 'colombia', 'america', 'brazil', 'china', 'korea', 'india', 'peru', 'chile']);

// ---------- neighbourhoods (大字/町): ~100k names, split into buckets so a question loads only the few it could mention ----------
// cf/build.mjs writes the buckets with the same two functions
A.HOOD_N = 256;
const kanaFix = s => s.replace(/ヵ/g, 'カ').replace(/(?<=[㐀-鿿々])[ヶケガが](?=[㐀-鿿])/g, 'ケ');
A.hoodBucketJ = ch => 'j' + (ch.codePointAt(0) % A.HOOD_N);
A.hoodBucketR = w => 'r' + (((w.charCodeAt(0) - 97) * 26 + (w.charCodeAt(1) - 97)) % A.HOOD_N + A.HOOD_N) % A.HOOD_N;
// which buckets a question needs: each Japanese character could start a name, each word of four letters or more a romanized one
A.hoodBuckets = function (text) {
  const t = kanaFix(nfkc(text)), out = new Set();
  for (const ch of t) if (/[぀-ヿ㐀-鿿]/.test(ch)) out.add(A.hoodBucketJ(ch));
  for (const w of t.toLowerCase().match(/[a-z]{4,}/g) || []) out.add(A.hoodBucketR(w));
  return [...out];
};
// rows are [code, ja, ro]; a name also stands for the neighbourhoods that start with it in the same town
// (鵠沼 = 鵠沼, 鵠沼海岸, 鵠沼石上...; 吉祥寺 = 吉祥寺本町, 吉祥寺東町...)
A.addHoods = function (V, rows) {
  if (!V.hoodJ) { V.hoodJ = new Map(); V.hoodR = new Map(); V.hoodBy = new Map(); V.hoodTown = new Map(); }
  const put = (m, k, r) => { const a = m.get(k); if (!a) m.set(k, [r]); else a.push(r); };
  for (const r of rows) {
    if (V.hoodBy.has(r[0])) continue;
    V.hoodBy.set(r[0], r); put(V.hoodTown, r[0].slice(0, 5), r);
    const ja = kanaFix(r[1]);
    for (let n = 2; n <= ja.length; n++) put(V.hoodJ, ja.slice(0, n), r);
    if (r[2] && r[2].length >= 5) {
      const ro = r[2].replace(/-/g, ' '), flat = ro.replace(/ /g, '');
      if (ro !== flat) put(V.hoodR, ro, r);
      for (let n = 5; n <= flat.length; n++) put(V.hoodR, flat.slice(0, n), r);
    }
  }
};
const roKey = r => r[2].replace(/-/g, '');
const titleRo = ro => ro.split(/[- ]/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
// one town's neighbourhoods under a name: the exact one plus those that start with it
A.hoodMembers = function (V, c, name) {
  const k = kanaFix(name);
  return (V.hoodTown && V.hoodTown.get(c) || []).filter(r => kanaFix(r[1]).startsWith(k));
};
A.hoodPlace = function (V, id) {
  const [c, name] = String(id).split(':'); if (!c || !name) return null;
  const rows = A.hoodMembers(V, c, name); if (!rows.length) return null;
  const exact = rows.find(r => kanaFix(r[1]) === kanaFix(name));
  // the romanization they share: azabudai, azabujuban -> azabu
  let ro = exact ? exact[2] : roKey(rows[0]);
  if (!exact) { for (const r of rows) while (ro && !roKey(r).startsWith(ro)) ro = ro.slice(0, -1); if (ro.length < 3) ro = ''; }
  const m = V.muniBy[c], town = m ? m.en.replace(/ \((Town|Village)\)$/, '') : c;
  return {kind: 'hood', id: c + ':' + name, pp: c.slice(0, 2), c, codes: [c], oaza: rows.map(r => r[0]), ja: exact ? exact[1] : name, ro, label: (ro ? titleRo(ro) : name) + ', ' + town, townLabel: town, townJa: m ? m.ja : ''};
};
// Neighbourhood names repeat across Japan (本町 is in 282 towns), so a name counts when the question or the open view says which town,
// or when it belongs to three towns or fewer (then the most populous). Two-character names, kana and everyday words need the town said.
function hoodCands(V, t, tl, ctx, named) {
  if (!V.hoodJ) return [];
  const out = [], tj = kanaFix(t);
  const town = r => r[0].slice(0, 5);
  const inNamed = r => named.some(p => p.kind === 'muni' ? p.id === town(r) : p.kind === 'city' ? p.codes.includes(town(r)) : p.kind === 'pref' ? p.id === r[0].slice(0, 2) : p.kind === 'area' ? p.codes.includes(r[0].slice(0, 2)) : false);
  const inCtx = r => ctx && ctx.scopeMode !== 'japan' && (ctx.city === town(r) || (!ctx.city && ctx.pref === r[0].slice(0, 2)));
  const pop = c => (V.muniBy[c] || {}).pop || 0;
  // which town: one named in the question, then the open view, then (for distinctive names) the largest of at most three
  const amb = [];
  const pick = (rows, exactOk, loose, word, i, n) => {
    const ok = rows.filter(exactOk);
    const towns = [...new Set(ok.map(town))];
    if (!towns.length) return null;
    const best = list => list.sort((a, b) => pop(b) - pop(a))[0];
    const a = towns.filter(c => ok.some(r => town(r) === c && inNamed(r))); if (a.length) return {c: best(a), named: true};
    const b = towns.filter(c => ok.some(r => town(r) === c && inCtx(r))); if (b.length) return {c: best(b)};
    if (!loose && towns.length <= 3) return {c: best(towns)};
    // a real neighbourhood name in too many towns to guess: the answer asks which
    if (!loose && towns.length <= 40) amb.push({word, at: i, n, towns: towns.sort((x, y) => pop(y) - pop(x)).slice(0, 8)});
    return null;
  };
  // a name is usable in a town when it is a neighbourhood there, or the start of two or more,
  // and is not the town's own name (清水 in 清水区 is the ward)
  const own = (c, k) => { const m = V.muniBy[c]; return !!m && kanaFix(m.ja).replace(/[市町村区]$/, '').endsWith(k); };
  const usable = (rows, k, key) => { const per = {}; for (const r of rows) (per[town(r)] = per[town(r)] || []).push(r); return r => !own(town(r), kanaFix(r[1]).slice(0, k.length)) && (per[town(r)].some(x => key(x) === k) || per[town(r)].length >= 2); };
  for (let i = 0; i < tj.length; i++) {
    if (!/[぀-ヿ㐀-鿿]/.test(tj[i])) continue;
    for (let n = Math.min(10, tj.length - i); n >= 2; n--) {
      const k = tj.slice(i, i + n), rows = V.hoodJ.get(k); if (!rows || HOOD_STOP.has(k)) continue;
      const exact = rows.some(r => kanaFix(r[1]) === k);
      // the start of other names ("日本" of 日本橋) only from three characters
      if (!exact && n < 3) continue;
      // a two-character name standing alone ("鵠沼の", "辻堂で"), not inside a longer word (技能実習, 最上位, 南海トラフ)
      // and followed by a particle, punctuation or a place word (引越し is moving house, not 引越)
      const alone = !/[㐀-鿿々]/.test(tj[i - 1] || '') && /^($|[\sのでにはとがやもを、。,.!?？！「」（）()・]|って|から|まで|どっち|どちら|か[、。？?\s]|かな|なら|とか|です|だと|エリア|駅|周辺|地区|界隈|あたり|辺り|付近|近く|在住|住み|に住|で住)/.test(tj.slice(i + n));
      const loose = (n === 2 && !alone) || /^[ぁ-んー]+$/.test(k) || JA_COMMON.has(k) || hoodWord(k);
      const got = pick(rows, usable(rows, k, r => kanaFix(r[1])), loose, t.slice(i, i + n), i, n);
      if (got) { out.push({id: got.c + ':' + k, i, n, named: got.named}); i += n - 1; }
      // the longest name found decides, matched or not: no falling back to a shorter piece of it
      break;
    }
  }
  const words = []; const wre = /[a-z]+/g; let m;
  while ((m = wre.exec(tl))) words.push({w: m[0], i: m.index});
  for (let a = 0; a < words.length; a++) {
    for (let len = Math.min(3, words.length - a); len >= 1; len--) {
      const ws = words.slice(a, a + len), i = ws[0].i, n = ws[len - 1].i + ws[len - 1].w.length - i;
      if (!/^[a-z]+( [a-z]+)*$/.test(tl.slice(i, i + n))) continue;
      const k = ws.map(x => x.w).join(''), rows = V.hoodR.get(k); if (!rows) continue;
      const w0 = ws[0].w;
      if (len === 1 && (COMMON.has(w0) || NOT_PLACE.has(w0) || STOP_CAPS.has(t.slice(i, i + n)) || hoodWord(w0))) continue;
      // a lone lowercase word must look like a place: capitalised, long, or after "in/near/around"
      const cap = /[A-Z]/.test(t[i]), prep = /\b(in|near|around|at|from|to|of|about)\s+$/i.test(tl.slice(Math.max(0, i - 8), i)), after = /^\s+(area|neighbou?rhood|district|station)\b/i.test(tl.slice(i + n));
      if (len === 1 && !cap && !prep && !after && w0.length < 7) continue;
      const got = pick(rows, usable(rows, k, roKey), len === 1 && w0.length < 6 && !cap, t.slice(i, i + n), i, n);
      if (!got) { a += len - 1; break; }
      // the Japanese name the romanization stands for: what that town's matching neighbourhoods have in common
      const mem = rows.filter(r => town(r) === got.c);
      let ja = kanaFix(mem[0][1]); for (const r of mem) while (!kanaFix(r[1]).startsWith(ja)) ja = ja.slice(0, -1);
      if (ja.length < 2 || own(got.c, ja)) { a += len - 1; break; }
      out.push({id: got.c + ':' + ja, i, n, named: got.named}); a += len - 1; break;
    }
  }
  out.amb = amb.filter(x => !out.some(o => o.i < x.at + x.n && x.at < o.i + o.n));
  return out;
}
const HOOD_STOP = new Set(['日中', '一番', '最上', '平屋', '南海', '日本', '全国', '日本全国', '都心', '郊外', '駅前', '中心', '市内', '県内', '都内', '区内', '海外', '外国', '地方', '田舎', '都会', '関東', '関西', '湘南', '首都', '本州', '沿線', '近郊', '住宅', '新築', '中古', '賃貸', '一戸建', '戸建']);
const hoodWord = w => Object.entries(R).some(([k, re]) => { if (k === 'explainQ') return false; const m = w.match(re); return m && m[0].length >= w.length - 1; });

A.natFromWord = function (V, w) {
  w = low(w);
  for (const a of V.aliases) if (!a.ja && a.k === w) return a.nat;
  return null;
};
A.findGroups = function (V, text) {
  const t = nfkc(text), tl = t.toLowerCase();
  const out = [], seen = new Set(), taken = new Array(tl.length).fill(false);
  const push = (g, i, n) => { for (let j = i; j < i + n; j++) taken[j] = true; if (!seen.has(g)) { seen.add(g); out.push({g, i}); } };
  for (const [k, b] of Object.entries(A.BLOCS)) for (const w of b.words) {
    let i = tl.indexOf(w);
    while (i >= 0) {
      const ok = hasJa(w) || ((i === 0 || !/[a-z]/.test(tl[i - 1])) && !/[a-z]/.test(tl[i + w.length] || ''));
      if (ok && !taken[i] && !(k === 'african' && /south $/.test(tl.slice(Math.max(0, i - 6), i)))) push('bloc:' + k, i, w.length);
      i = tl.indexOf(w, i + 1);
    }
  }
  for (const [g, words] of VISA_WORDS) for (const w of words) { const i = tl.indexOf(w); if (i >= 0 && !taken[i] && (hasJa(w) || ((i === 0 || !/[a-z]/.test(tl[i - 1])) && !/[a-z]/.test(tl[i + w.length] || '')))) push(g, i, w.length); }
  for (const a of V.aliases) {
    let i = tl.indexOf(a.k);
    while (i >= 0) {
      const ok = a.ja ? true : (i === 0 || !/[a-z]/.test(tl[i - 1])) && !/[a-z]/.test(tl[i + a.k.length] || '');
      // "us" and "uk" only as capitals (US, U.S., UK), never the pronoun
      const caps = a.k.length <= 3 && !a.ja ? /^[A-Z.]+$/.test(t.slice(i, i + a.k.length)) : true;
      if (ok && caps && !taken[i]) push(a.nat, i, a.k.length);
      i = tl.indexOf(a.k, i + 1);
    }
  }
  // typos and plurals: words of five letters or more within one or two edits of an English alias
  const re = /[a-zà-ÿ]{5,}/g; let m;
  while ((m = re.exec(tl))) {
    if (taken[m.index]) continue;
    const w = m[0]; if (NOT_NAT.has(w)) continue;
    let best = null;
    for (const a of V.aliases) {
      if (a.ja || a.k.length < 5 || a.k.includes(' ')) continue;
      const d = lev(a.k, w, tolerance(Math.min(a.k.length, w.length)));
      if (d <= tolerance(Math.min(a.k.length, w.length)) && (!best || d < best.d)) best = {a, d};
    }
    if (best && !(V.placeWords && V.placeWords.has(w))) push(best.a.nat, m.index, w.length);
  }
  return out.sort((a, b) => a.i - b.i).map(x => x.g);
};
const NOT_NAT = new Set(['child', 'children', 'childs', 'chili', 'cheapest', 'cheaper', 'safest', 'people', 'places', 'living', 'americas', 'canadian dollar', 'where', 'there', 'which', 'these', 'those', 'french fries', 'islands', 'island', 'italy', 'income', 'indian ocean', 'border', 'chinatown', 'mexico city', 'housing', 'growing', 'greater', 'german town', 'citizens', 'expats', 'foreign', 'foreigners', 'americano', 'spanish speaking', 'japanese', 'japanese people']);

// ---------- money, layout ----------
A.money = function (text) {
  const t = nfkc(text).toLowerCase().replace(/,/g, '');
  const out = [];
  const unit = u => !u ? 1 : /^(k|千)$/.test(u) ? 1e3 : /^(m|mil|million|mn)$/.test(u) ? 1e6 : u === '万' || u === 'man' ? 1e4 : u === '億' ? 1e8 : u === '千万' ? 1e7 : 1;
  const re = /(¥|￥|jpy\s?)?(\d+(?:\.\d+)?)\s?(千万|億|万|千|k|million|mil|mn|man|m)?\s?(円|yen|jpy)?(?![a-z0-9])/g;
  let m;
  while ((m = re.exec(t))) {
    const yenish = !!(m[1] || m[4] || m[3]);
    let v = parseFloat(m[2]) * unit(m[3]);
    if (m[3] === 'm' && !m[1] && !m[4] && /^\s?(2|²|in)/.test(t.slice(re.lastIndex))) continue; // "50 m2", "500 m in"
    if (/^\s?(ldk|dk|min|minutes|分|km|years|年|yrs|%|percent|m2|㎡|sqm)/.test(t.slice(m.index + m[0].length))) continue;
    if (v < 10000 || (!yenish && v < 30000)) continue;
    out.push({v: Math.round(v), at: m.index});
  }
  return out;
};
A.layout = function (text) {
  const t = nfkc(text).toUpperCase();
  let m = t.match(/\b([1-9])\s?-?\s?(SLDK|LDK|SDK|DK|LK|K|R)\b/) || t.match(/([1-9])(LDK|DK|K|R)/);
  if (m) { const L = `${m[1]}${m[2].replace('S', '')}`; return A.LAYOUTS.includes(L) ? L : +m[1] >= 4 ? '4LDK' : m[1] + 'LDK'; }
  const tl = t.toLowerCase();
  if (/\bstudio\b|ワンルーム|one[- ]room/.test(tl)) return '1R';
  m = tl.match(/\b(one|two|three|four|1|2|3|4)[- ]?(bed(room)?s?|br)\b/);
  if (m) { const n = {one: 1, two: 2, three: 3, four: 4}[m[1]] || +m[1]; return n >= 4 ? '4LDK' : n + 'LDK'; }
  return null;
};

// ---------- rule parser: question -> raw query (same shape the model returns) ----------
const W = (s) => new RegExp(s, 'i');
const R = {
  outScope: W('\\b(crime|criminal|safe at night|schools?|kindergarten|universit|salary|salaries|wages?|income|jobs?|employment|weather|climate|temperature|rain(fall)?|snow|restaurants?|ramen|sushi|bars?|nightlife|hospitals?|doctors?|traffic|commute|train times?|noise|taxes|tax rate|visa application|apply for (a )?visa|how (do|can) i get (a )?visa|immigration law|politics|religion|dating|best food|internet speed|pollution|air quality|sunshine)\\b|治安|犯罪|学校|学区|補助金|助成金|移住\\s*支援|子育て\\s*支援|ペット|標高|物価|空き家バンク|幼稚園|大学|給料|年収|仕事|求人|天気|気候|雨|雪|レストラン|ラーメン|病院|通勤|渋滞|騒音|税金|ビザの申請|政治'),
  navigate: W('\\b(show me|go to|take me|open|zoom( in)?( to)?|fly to|jump to|navigate|bring up|display)\\b|を表示|見せて|に移動|へ移動|を開いて|に飛んで|を見たい'),
  overlap: W('\\b(overlap|overlaps|both|together|mix|mixed|alongside|as well as|coexist|in common|same (areas?|places?|towns?)|both live)\\b|重な|両方|共に|一緒|ともに|どちらも|混在'),
  compare: W('\\b(vs\\.?|versus|compare|comparison|compared|or|difference between|better|differ)\\b|比較|比べ|どちら|どっち|違い|対'),
  rent: W('\\b(rent|rents|rental|renting|lease|apartment|apartments|flat|flats|monthly)\\b|家賃|賃貸|借り|月額|アパート'),
  buy: W('\\b(how much (is|are|does|do|would) (a |an |the )?(house|houses|home|homes|condo|condos|apartment to buy|property|properties)|cost of (a )?(house|home)|price of (a )?(house|home|condo)|akiya|vacant houses?|buy|buying|purchase|for sale|sale price|sale prices|property prices?|house prices?|home prices?|condo|condos|mansion|own|real estate|sold|detached|houses? to buy)\\b|購入|買|売買|マンション|中古|新築|価格|物件|一戸建|戸建'),
  land: W('\\b(land price|land prices|land value|land values|price of land|land|per (m2|m²|square met(er|re)))\\b|地価|土地の価格|土地|公示'),
  housing: W('\\b(cheap|cheapest|cheaper|affordable|expensive|budget|cost of housing|housing)\\b|安い|安く|高い|手頃|住宅'),
  hazAny: W('\\b(safe|safer|safest|safety|hazard|hazards|risk|risky|dangerous|danger|disaster|disasters|natural disasters?)\\b|安全|危険|災害|ハザード|リスク'),
  tsunami: W('\\btsunami|津波'),
  flood: W('\\b(flood|floods|flooding|flooded|inundation)\\b|洪水|浸水|水害|氾濫'),
  slide: W('\\b(landslides?|mudslides?|debris flows?|slope failure)\\b|土砂|がけ崩れ|崖崩れ|地すべり|土石流'),
  quake: W('\\b(earthquakes?|quakes?|seismic|shaking|tremors?)\\b|地震|揺れ|震度'),
  growth: W('\\b(grow|grows|growing|growth|grew|increase|increasing|increased|rising|rise|fastest|losing|lose|lost|boom|booming|trend|trends|declin(e|es|ed|ing)|shrink(s|ing)?|shrank|decrease|decreasing|change|changed|over time|since 20\\d\\d|trending|downward|upward|falling|fall(s|en)?|dropp(ing|ed)|drops?)\\b|増加|増え|伸び|減少|減って|推移|トレンド|成長|急増'),
  foreign: W('\\b(foreign|foreigners|immigrants?|expats?|non[- ]japanese|international residents?|migrants?|gaijin|diverse|diversity|multicultural)\\b|外国人|外国籍|在留外国人|移民|多国籍|国際'),
  share: W('\\b(share|percent|percentage|proportion|ratio|rate|%|concentration|concentrated|density of|highest share|most diverse|diverse|diversity|per capita)\\b|割合|比率|率|％|多国籍|密度'),
  pop: W('\\b(population|populated|people|residents|inhabitants|biggest|largest towns?|largest cities)\\b|人口|住民'),
  japanese: W('\\b(japanese (people|residents|nationals|population))\\b|日本人'),
  asc: W('\\b(poor|poorer|poorest|low[- ]income|least|lowest|fewest|che+a?pe?st|cheaper|cheap|losing|lose|smallest|safest|safe|safer|low|lower|minimum|min|affordable|less|declin(e|ing)|shrink(ing)?|decreas(e|ing)|bottom|downward|falling|dropping)\\b|少な|低い|安い|安く|安全|最小|減'),
  desc: W('\\b(most|highest|largest|biggest|greatest|top|max|maximum|many|lots|more|dangerous|risky|riskiest|worst|expensive|priciest)\\b|最も多|多い|一番多|高い|危険|最大'),
  sea: W('\\b(sea|seaside|ocean|beach|beaches|coast|coastal|coastline|waterfront|by the water|surf|surfing|bay)\\b|海|ビーチ|海沿い|海辺|海岸|湾'),
  oaza: W('\\b(neighbou?rhoods?|districts?|areas? (in|of|within)|parts? of|which part|blocks?|streets?|oaza)\\b|地区|町内|エリア内|どの辺|どのあたり|大字|地域内'),
  chome: W('\\b(chome|blocks?)\\b|丁目|町丁'),
  pref: W('\\b(which prefectures?|prefectures?|by prefecture|prefecture level)\\b|都道府県|県'),
  nationwide: W('\\b(in japan|across japan|all of japan|nationwide|whole country|the country|anywhere)\\b|全国|日本全国|日本で|日本の'),
  // which nationalities are behind a change, and why a share moved: answered as a breakdown of the change
  natWord: W('\\b(ethnic\\w*|etnic\\w*|nationalit(y|ies)|races?|origins?|(which|what) (countries|groups|communities|people)|where (are )?(they|people|foreigners) (are )?from)\\b|国籍|民族|どの国|どこの国'),
  why: W('\\b(why|reasons?|causes?|caused|driv(e|es|ing|en|ers?)|behind)\\b|なぜ|どうして|理由|原因'),
  explainQ: W('^(what|why|how|explain|tell me about|define)\\b(?!.*\\b(most|least|cheapest|safest|highest|lowest|many|which)\\b)|とは|って何|説明|どういう意味|出典|データ'),
};
// "per capita", "relative to population": rank a nationality by its share of residents, not its headcount
const SHARE_RE = /\b(per capita|per person|per head|per (1,?000|100,?000|thousand)|percent|percentage|share|proportion\w*|ratio|rate|concentrat\w*|densit(y|ies)|dense|relative to (the )?(population|size|town size)|for (its|their|the town's|the city's) size|adjusted for (population|size))\b|割合|比率|人口比|人口当たり|人口あたり|密度|率/i;
A.rules = function (V, question, ctx) {
  const q = nfkc(question);
  const raw = {intent: 'explain', scope: 'japan', places: [], level: 'muni', metric: 'none', groups: [], filters: {layout: 'any', max_rent: 0, max_price: 0, near_sea: false, max_hazard: 0}, sort: 'desc', limit: 10};
  const groups = A.findGroups(V, q);
  let places = A.findPlaces(V, q, ctx);
  const spans = places.map(p => [p.at, p.at + p.n]);
  raw.ambiguous = places.ambiguous || [];
  // a nationality name ("Brazil") is a group, not a place
  places = places.filter(p => !(p.kind === 'pref' && false));
  const nat = groups.filter(g => !A.VISA.includes(g));
  // "Europeans and Americans": a group of nationalities plus others means all of them together, unless the question asks for overlap
  const union = groups.some(A.isBloc);
  // place names blanked out, so 海 in 北海道 or 海老名 is not "the sea" and 県 in 千葉県 does not mean "by prefecture"
  const masked = places.reduce((s, p) => s.slice(0, p.at) + ' '.repeat(p.n) + s.slice(p.at + p.n), q).replace(/南海トラフ|首都直下/g, ' 地震 ');
  // a place you travel to ("東京にアクセス", "commute to Tokyo") is not where to look
  places = places.filter(p => !/^\s*(都心|心|駅)?\s*(に|へ|まで|方面)?\s*(の)?\s*(アクセス|通勤|通学|通え|通う|行け|出やす|近い|近く)/.test(q.slice(p.at + p.n)) && !/\b((commute|commuting|access|get|close|distance) (in)?to|outside( of)?)\s*$/i.test(q.slice(0, p.at)));
  // where you are moving from is not where to look
  if (places.length >= 2) places = places.filter(p => !/\bfrom\s*$/i.test(q.slice(0, p.at)) && !/^\s*(から|より)/.test(q.slice(p.at + p.n)));
  // a prefecture named next to towns inside it only says which towns ("愛知県安城市と静岡県沼津市")
  places = places.filter(p => !(p.kind === 'pref' && places.some(o => o !== p && o.kind !== 'pref' && o.pp === p.id)));
  // so does a town named next to a neighbourhood inside it ("藤沢市鵠沼", "Kugenuma, Fujisawa")
  const holds = (p, o) => p.kind === 'muni' ? p.id === o.c : p.kind === 'city' ? (p.codes || []).includes(o.c) : p.kind === 'area' ? (p.codes || []).includes(o.pp) : p.kind === 'pref' ? p.id === o.pp : false;
  const nextTo = (p, o) => p.at < o.at ? /^[市町村区都道府県]?\s*(の)?\s*$/.test(q.slice(p.at + p.n, o.at)) : /^\s*,?\s*(in\s+)?$/i.test(q.slice(o.at + o.n, p.at));
  places = places.filter(p => !(p.kind !== 'hood' && places.some(o => o.kind === 'hood' && holds(p, o) && nextTo(p, o))));
  const here = HERE_RE.test(q.toLowerCase()) || /ここ|この辺|このあたり|この地域|このエリア|この町|この街|この市|この区|この県/.test(q);
  const money = A.money(q);
  // living alone means a one-room place, when the question is about housing at all
  let lay = A.layout(q);
  if (!lay && /一人暮らし|独り暮らし|単身|\b(living alone|live alone|single person|by myself)\b/i.test(q) && (R.rent.test(q) || R.buy.test(q) || R.housing.test(q))) lay = '1K';
  const has = k => R[k].test(k === 'sea' || k === 'pref' || k === 'quake' ? masked : q);
  let metric = 'none', intent = null, conf = 1;
  // pay for a job is not the town's average income
  // crime, safety at night, commuting distance, schools for foreigners, religion, visas: not in this data
  const offData = /\b(safe at night|at night|(safe|safety|dangerous)\b[\w\s]{0,30}\bas an? (woman|female|girl|foreigner|american|gaijin)|for (women|tourists|a woman)|colder|warmer|hotter|snow|snowfall|typhoons?|humid\w*|walk alone|crime|criminal|dangerous (area|neighbou?rhood|city)|international schools?|halal|muslims?|mosques?|churches|how far|distance (from|to|between)|commute|commuting|train ride|can (an? )?\w+ (live|move|work|stay) (in|to) japan|permanently)\b/i.test(q)
    || (places.length === 2 && /^\s*\S+\s+to\s+\S+\s*$/i.test(q));
  const jobPay = /\b(salary|salaries|wages?|pay)\b[\w\s]{0,30}\b(engineers?|developers?|programmers?|teachers?|nurses?)\b|\b(teachers?|engineers?|nurses?|developers?|programmers?|alts?|eikaiwa|translators?|interpreters?)\b[\w\s]{0,25}\b(earn|earns|make|makes|salary|salaries|pay|paid|wages?)\b|(earn|make|salary|salaries|pay|paid)\b[\w\s]{0,15}\b(as an? |for )(teacher|engineer|nurse|developer|programmer|alt)/i.test(q);
  const subsidy = /子育て\s*支援|移住\s*支援|補助金|助成金|\b(subsid(y|ies)|grants?|relocation support|incentives?)\b/i.test(q);
  const outScope = offData || jobPay || subsidy || (has('outScope') && !A.lifeMetric(q) && !has('hazAny') && !has('rent') && !has('buy'));
  if (outScope) {
    raw.intent = 'explain';
    // name the missing topic in plain words rather than echoing the matched fragment
    const T = [[/crime|criminal|safe at night|at night|walk alone|dangerous|as an? (woman|female|girl|foreigner|american|gaijin)|for (women|tourists|a woman)|治安|犯罪/i, 'crime and personal safety'],
      [/colder|warmer|hotter|snow|typhoon|humid|weather|climate|temperature|rain|sunshine|天気|気候|雨|雪/i, 'weather'],
      [/how far|distance|commut|train ride|train times?|通勤|traffic/i, 'commuting and travel times'],
      [/international school|学区|school district/i, 'schools and school districts'],
      [/halal|muslim|mosque|church|religion/i, 'religious communities or halal food'],
      [/visa|permanently|can (an? )?\w+ (live|move|work|stay)/i, 'visas and immigration rules'],
      [/subsid|grant|incentive|relocation support|支援|補助金|助成金/i, 'subsidies and support programmes'],
      [/salar|wage|earn|pay|給料/i, 'pay for particular jobs']];
    raw.topic = (T.find(([re]) => re.test(q)) || [, (q.match(R.outScope) || [''])[0]])[1];
    return {raw, conf: 0.9};
  }
  // housing first: budgets and layouts are unambiguous
  const life0 = A.lifeMetric(q);
  if (has('land')) metric = 'land_price';
  else if (life0 && !has('rent') && !has('buy')) metric = 'none';
  else if (has('rent') || (lay && !has('buy') && !(money.length && money[0].v >= 3e6))) metric = 'rent';
  else if (has('buy') || (money.length && money[0].v >= 3e6)) metric = 'sale_price';
  else if (money.length && money[0].v < 1e6) metric = 'rent';
  else if (has('housing') && !has('foreign') && !nat.length && !A.lifeMetric(q)) metric = 'rent';
  if (metric === 'none') {
    if (has('tsunami')) metric = 'tsunami';
    else if (has('flood')) metric = 'flood';
    else if (has('slide')) metric = 'landslide';
    else if (has('quake')) metric = 'quake';
    else if (has('hazAny')) metric = 'hazard_any';
  }
  if (metric === 'none' && !groups.length) { metric = A.lifeMetric(q) || 'none';  if (metric === 'avg_age' && /\byoung(est)?\b|若い/i.test(q)) raw.sort = 'asc'; if (metric === 'class_size' && !/\b(most|highest|largest|biggest|worst)\b|多い|大きい/i.test(q)) raw.sort = 'asc'; }
  if (metric === 'none') {
    if (groups.length) metric = SHARE_RE.test(q) ? 'group_share' : 'group';
    else if (has('japanese') && !has('foreign')) metric = has('growth') ? 'population_growth' : 'japanese';
    else if (has('foreign')) metric = has('growth') ? 'foreign_growth' : has('share') ? 'foreign_share' : 'foreign';
    else if (has('growth') && has('pop')) metric = 'population_growth';
    else if (has('growth')) metric = /\b(cities|towns|places|areas|prefectures|population|wards)\b|人口|市町村|都市|街/i.test(q) ? 'population_growth' : 'foreign_growth';
    else if (has('pop')) metric = 'population';
  }
  // hazard words next to housing ("cheap and safe") become a ceiling on hazard
  if (['rent', 'sale_price', 'land_price'].includes(metric) && has('hazAny')) raw.filters.max_hazard = 10;
  if (has('sea')) raw.filters.near_sea = true;
  if (lay) raw.filters.layout = lay;
  if (money.length) { if (metric === 'rent') raw.filters.max_rent = money[0].v; else if (metric === 'sale_price' || metric === 'land_price') raw.filters.max_price = money[0].v; }
  // "which nationality is shrinking", "why is the foreign share falling": break the change down instead of ranking towns
  if (!groups.length && has('growth') && (has('natWord') || (has('why') && (has('foreign') || has('share') || metric === 'foreign_growth' || metric === 'foreign_share'))) && ['none', 'foreign', 'foreign_share', 'foreign_growth', 'population_growth'].includes(metric)) {
    raw.breakdown = 'change'; metric = 'foreign_growth';
  }
  // "大泉町 外国人 国籍", "what nationalities live in Zushi", "visa types in Fujisawa": a breakdown of who lives there
  if (!raw.breakdown && !groups.length && ['none', 'foreign', 'foreign_share'].includes(metric) && !has('growth')) {
    if (/在留資格|\bvisa (types?|status(es)?|categories)\b|\b(what|which) visas?\b|\bby visa\b|ビザの種類/i.test(q)) { raw.breakdown = 'visa'; metric = 'foreign'; }
    else if (has('natWord') || /国籍/.test(q)) { raw.breakdown = 'nat'; metric = 'foreign'; }
  }
  // intent
  const nonHere = places.filter(p => p.kind !== 'japan');
  if ((nat.length >= 2 && !union) || (groups.length >= 2 && has('overlap'))) intent = 'overlap';
  else if (nonHere.length >= 2 && (has('compare') || metric === 'none' || /[、,]|\band\b|と/.test(q)) && !(nonHere.length === 2 && nonHere[0].kind === 'pref' && nonHere[1].kind !== 'pref' && nonHere[1].pp === nonHere[0].id)) intent = 'compare';
  else if (here && nonHere.length >= 1 && has('compare')) intent = 'compare';
  else if (metric === 'none' && (nonHere.length || here) && (has('navigate') || !has('explainQ'))) intent = 'navigate';
  else if (metric === 'none') intent = 'explain';
  else if (raw.filters.near_sea || raw.filters.max_rent || raw.filters.max_price || raw.filters.max_hazard || (lay && /\b(where|look|find|search|options?)\b|探|どこ/i.test(q))) intent = 'find';
  else intent = 'rank';
  raw.intent = intent;
  if (intent === 'navigate' && has('navigate') === false && !nonHere.length) conf = 0.4;
  // scope and places
  if (intent === 'compare') {
    // a designated city goes by its Japanese name, so "Fukuoka" next to "Sendai" stays the city, not the prefecture of the same name
    raw.places = nonHere.map(p => p.kind === 'city' ? p.ja : p.label);
    if (here && nonHere.length === 1) raw.places = ['here', nonHere[0].label];
    raw.scope = 'japan'; if (metric === 'none') metric = 'overview';
  } else if (here && !nonHere.length) raw.scope = 'here';
  else if (nonHere.length) {
    // a prefecture plus a town inside it: the town
    const town = nonHere.find(p => p.kind !== 'pref') || nonHere[0];
    raw.scope = town.label;
  } else if (ctx && ctx.scopeMode === 'japan') raw.scope = 'japan';
  else if (!has('nationwide')) { raw.scope = 'here'; raw.scopeDefault = true; }
  raw.ptypeSet = /\b(house|houses|detached|home with land|condo|condos|apartment|apartments|mansion|flat|flats)\b|一戸建|戸建|マンション/i.test(q);
  raw.ptype = /\b(house|houses|detached|home with land|akiya|vacant houses?)\b|一戸建|戸建|空き家/i.test(q) && !/\b(condo|condos|apartment|mansion)\b|マンション/i.test(q) ? 'house' : 'condo';
  raw.superlative = /\b(most|least|fewest|highest|lowest|cheapest|priciest|biggest|largest|smallest|top|best|worst|safest|rank\w*|which|where)\b|一番|最も|多い|少ない|安い|高い|どこ|ランキング/i.test(q);
  raw.profile = /\b(best (city|cities|town|towns|place|places|area|areas|neighbou?rhoods?|ward|wards) (to live|for)|liv(e)?able|livability|liveability|quality of life|child[- ]friendly|kid[- ]friendly|retire|retirement|retiring|tell me about|what('?s| is| are) [\w\s-]+ like|good (place|area|town|neighbou?rhood|spot)s?|nice (place|area|town)s?|worth (living|moving)|should (i|we) (live|move|stay|look)|where (should|could|can|to) (i|we)? ?(live|move|stay|look)|place to live|places to live|recommend\w*|suggest\w*|(quiet|nice|good|family|safe|cheap|affordable) (area|town|neighbou?rhood|place)s?|overview|summary|profile)\b|どんな(所|ところ|街|町|場所)|住みやすい|おすすめ|お勧め|どこに住|住むなら|概要/i.test(q);
  // "beach town", "somewhere by the sea" with nothing to rank: a shortlist of coastal towns
  if (raw.filters.near_sea && metric === 'none') raw.profile = true;
  // a whole region with nothing to rank ("Kyushu", "best city in Kansai"): a shortlist of its towns, not a map jump
  if (metric === 'none' && places.some(p => p.kind === 'area') && !has('compare')) raw.profile = true;
  raw.metric = metric;
  raw.groups = groups;
  // "is Chiba safe": answered with natural hazards, and the answer says crime is not covered
  raw.safeOnly = metric === 'hazard_any' && /\b(safe|safer|safest|safety|dangerous)\b|安全|危険/i.test(q) && !/\b(hazards?|disasters?|risk|natural)\b|災害|ハザード/i.test(q);
  // "best schools", "good hospitals": the data counts them, it does not rate them
  raw.quality = /\b(best|better|good|great|top[- ]rated|quality|reputable|excellent)\b|良い|いい|評判|質/i.test(q);
  // level
  if (has('chome') && !/\bblocks? of\b/i.test(q)) raw.level = 'chome';
  else if (has('oaza')) raw.level = 'oaza';
  else if (has('pref') && !nonHere.some(p => p.kind !== 'pref' && p.kind !== 'area')) raw.level = 'pref';
  // "which prefecture…" with no place named means all of Japan, not the prefecture on screen
  if (raw.level === 'pref' && raw.scopeDefault) { raw.scope = 'japan'; delete raw.scopeDefault; }
  // sort
  const asc = has('asc'), desc = has('desc');
  if (asc && !desc) raw.sort = 'asc';
  else if (asc && desc) raw.sort = /\b(least|lowest|fewest|cheapest|safest)\b|一番安|最も安|少な/i.test(q) ? 'asc' : 'desc';
  else if (['rent', 'sale_price', 'land_price'].includes(metric) && intent === 'find') raw.sort = 'asc';
  else if (A.METRIC_LENS[metric] === 'haz' && !/\b(affected|hit hardest|impacted|in the path|damage\w*|most|highest|worst|dangerous|risky|riskiest|exposed|at risk)\b|危険|高い|多い/i.test(q)) raw.sort = 'asc';
  // fewer children waiting for a nursery place = more places: rank capacity from the top
  if (metric === 'childcare' && /待機児童|waiting list|waitlist/i.test(q)) raw.sort = /多い|\b(most|longest)\b/i.test(q) ? 'asc' : 'desc';
  // akiya are the cheap end of the market
  if (metric === 'sale_price' && /\bakiya\b|空き家/i.test(q) && !has('desc')) raw.sort = 'asc';
  // "poorest ward in Tokyo": the 23 special wards, not every town in the prefecture
  raw.wards = /\bwards?\b|[^地]区(?!域)/i.test(q) && !nonHere.some(p => p.kind === 'muni');
  const lim = q.match(/\btop\s?(\d{1,2})\b|\b(\d{1,2})\s(places|towns|cities|areas|municipalities|prefectures|neighbou?rhoods)\b|上位\s?(\d{1,2})|(\d{1,2})\s?(つ|か所|カ所|件)/i);
  if (lim) raw.limit = +(lim[1] || lim[2] || lim[3] || lim[4]);
  // confidence: low when a capitalised word was not understood, or nothing pins the question down
  const content = (q.match(/\b[A-Z][a-z]{3,}\b/g) || []).filter(w => !COMMON.has(w.toLowerCase()) && !STOP_CAPS.has(w));
  // a capitalised word is understood when it is a place, a group, or a word the rules already act on ("Average", "Cheap")
  const vocabWord = w => NOT_PLACE.has(w.toLowerCase()) || !!A.lifeMetric(w) || Object.entries(R).some(([k, re]) => k !== 'explainQ' && re.test(w));
  const inSpan = w => { let i = q.indexOf(w); while (i >= 0) { if (spans.some(([a, b]) => i >= a && i < b)) return true; i = q.indexOf(w, i + 1); } return false; };
  const known = content.every(w => vocabWord(w) || inSpan(w) || groups.some(g => g.toLowerCase().includes(w.toLowerCase())) || A.natFromWord(V, w) || places.some(p => p.label.toLowerCase().includes(w.toLowerCase())) || V.places.some(p => p.lat.includes(w.toLowerCase())));
  if (!known) conf = Math.min(conf, 0.5);
  if (intent === 'explain') conf = Math.min(conf, 0.6);
  return {raw, conf};
};
const STOP_CAPS = new Set(['Moving', 'Move', 'Living', 'Retire', 'Retiring', 'Akiya', 'Advice', 'Any', 'Nankai', 'Trough', 'Westerners', 'Western', 'Westerner', 'Europeans', 'European', 'Europe', 'English', 'Latin', 'Latinos', 'Latino', 'Hispanic', 'Hispanics', 'African', 'Africans', 'Africa', 'North', 'Americans', 'Anglophone', 'Anglophones', 'Speakers', 'Speaking', 'Capita', 'Relative', 'Proportionally', 'Where', 'Which', 'What', 'Show', 'Compare', 'Find', 'Give', 'List', 'Tell', 'How', 'Who', 'Are', 'Is', 'Do', 'Does', 'The', 'And', 'Top', 'Most', 'Japan', 'Japanese', 'Ward', 'City', 'Town', 'Prefecture', 'Look', 'Rank', 'Best', 'Safest', 'Cheapest', 'Should', 'Could', 'Would', 'Near', 'Under', 'Please', 'Places', 'Area', 'Areas', 'With', 'Also', 'Many', 'Lots', 'Highest', 'Lowest', 'Least', 'Fewest', 'Biggest', 'Largest', 'Growing', 'Fastest', 'Take', 'Open', 'Zoom', 'Bring', 'Display', 'Explain', 'Why', 'When', 'Can', 'Does', 'This', 'That', 'There', 'Here', 'Then', 'Some', 'Any', 'Live', 'Living', 'Want', 'Need', 'Looking', 'Neighbourhood', 'Neighborhood', 'Rent', 'Buy', 'Sea', 'Beach', 'Coast', 'Flood', 'Tsunami', 'Earthquake', 'Hazard', 'Risk', 'Safe', 'Data', 'Map', 'Source']);

// ---------- model prompt and schema ----------
A.schema = function (V) {
  return {
    type: 'object',
    properties: {
      intent: {type: 'string', enum: A.INTENTS},
      scope: {type: 'string', maxLength: 40},
      places: {type: 'array', items: {type: 'string', maxLength: 40}, maxItems: 4},
      level: {type: 'string', enum: A.LEVELS},
      metric: {type: 'string', enum: A.METRICS},
      groups: {type: 'array', items: {type: 'string', enum: V.groupEnum}, maxItems: 4},
      filters: {type: 'object', properties: {
        layout: {type: 'string', enum: A.LAYOUTS}, max_rent: {type: 'integer'}, max_price: {type: 'integer'}, near_sea: {type: 'boolean'}, max_hazard: {type: 'number'},
      }, required: ['layout', 'max_rent', 'max_price', 'near_sea', 'max_hazard'], additionalProperties: false},
      sort: {type: 'string', enum: ['desc', 'asc']},
      limit: {type: 'integer', minimum: 1, maximum: 30},
    },
    required: ['intent', 'scope', 'places', 'level', 'metric', 'groups', 'filters', 'sort', 'limit'],
    additionalProperties: false,
  };
};
const F0 = {layout: 'any', max_rent: 0, max_price: 0, near_sea: false, max_hazard: 0};
const EX = [
  ['Where do the most Brazilians live?', {intent: 'rank', scope: 'japan', places: [], level: 'muni', metric: 'group', groups: ['Brazil'], filters: F0, sort: 'desc', limit: 10}],
  ['Which towns in Chiba have the highest share of foreign residents?', {intent: 'rank', scope: 'Chiba', places: [], level: 'muni', metric: 'foreign_share', groups: [], filters: F0, sort: 'desc', limit: 10}],
  ['海の近くで家賃12万円以下の2LDKはどこ？', {intent: 'find', scope: 'japan', places: [], level: 'muni', metric: 'rent', groups: [], filters: {...F0, layout: '2LDK', max_rent: 120000, near_sea: true}, sort: 'asc', limit: 10}],
  ['Compare Kamakura and Chigasaki', {intent: 'compare', scope: 'japan', places: ['Kamakura', 'Chigasaki'], level: 'muni', metric: 'overview', groups: [], filters: F0, sort: 'desc', limit: 10}],
  ['Where do Indians and Nepalis both live?', {intent: 'overlap', scope: 'japan', places: [], level: 'muni', metric: 'group', groups: ['India', 'Nepal'], filters: F0, sort: 'desc', limit: 10}],
  ['least flood risk around here', {intent: 'rank', scope: 'here', places: [], level: 'muni', metric: 'flood', groups: [], filters: F0, sort: 'asc', limit: 10}],
  ['Where is the best ramen?', {intent: 'explain', scope: 'japan', places: [], level: 'muni', metric: 'none', groups: [], filters: F0, sort: 'desc', limit: 10}],
];
A.ctxLine = function (ctx) {
  if (!ctx || !ctx.level || ctx.level === 'japan') return 'all of Japan';
  const parts = [];
  if (ctx.areaLabel && (ctx.level === 'oaza' || ctx.level === 'chome')) parts.push(`${ctx.level === 'chome' ? 'block' : 'neighbourhood'} ${ctx.areaLabel}`);
  if (ctx.cityLabel) parts.push(ctx.cityLabel);
  if (ctx.regionLabel) parts.push(`featured area ${ctx.regionLabel}`);
  if (ctx.prefLabel) parts.push(ctx.prefLabel);
  return parts.join(', ') + (ctx.lens ? `; map showing ${{res: 'residents', haz: 'hazards', home: 'housing'}[ctx.lens] || ctx.lens}` : '');
};
A.system = function (V, ctx) {
  return `Turn a question about a map of Japan into one JSON query. Do not answer it.
Data per municipality: foreign residents and population (Jan 2014-2026), nationality and visa status (Dec 2025, municipality only), Census 2025 counts (also per neighbourhood), hazard-zone share of land, earthquake chance, land price, average rent paid (2023), Kanagawa sale prices, coastline.
intent: rank = most/least/top places by a metric; find = places meeting filters (budget, layout, near the sea); compare = two or more named places; overlap = where two or more groups both live; navigate = just show a place; explain = anything else, or topics not in the data (crime, schools, jobs, weather, food).
scope: "japan", "here" (here, this area, this town, ここ, この辺 = the current view), or a place name as written.
places: named places for compare, else [].
level: pref, muni (default), oaza = neighbourhood, chome = block.
metric: foreign = number of foreign residents; foreign_share = % of residents; group = number in the groups; group_share; foreign_growth = change since 2021; population; population_growth; japanese; hazard_any = any hazard zone ("safe", "safest"); tsunami; flood; landslide; quake = earthquake; land_price; rent; sale_price = buying; overview = compare without a metric; none.
groups: country names (Americans = "United States", 中国人 = "China", Colombians = "Colombia"), or visa groups: high_skill = highly skilled, professionals, engineers, high-achieving; skill = skilled workers; intern = technical interns; student; perm = permanent residents; spouse; family.
filters: layout ("any" or "2LDK"...; 2 bedrooms = 2LDK), max_rent yen per month, max_price yen, near_sea, max_hazard %; 0 = no limit.
sort: desc = most, highest; asc = least, cheapest, safest. limit default 10.
Current view: ${A.ctxLine(ctx)}.`;
};
A.messages = function (V, question, ctx) {
  const m = [{role: 'system', content: A.system(V, ctx)}];
  for (const [q, a] of EX) { m.push({role: 'user', content: q}); m.push({role: 'assistant', content: JSON.stringify(a)}); }
  m.push({role: 'user', content: String(question).slice(0, 300)});
  return m;
};
// pull a JSON object out of free text (runtimes without constrained decoding)
A.extractJson = function (s) {
  s = String(s || '').replace(/<think>[\s\S]*?<\/think>/g, '');
  const i = s.indexOf('{'); if (i < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) { try { return JSON.parse(s.slice(i, j + 1)); } catch (e) { return null; } }
  }
  try { return JSON.parse(s.slice(i) + '}'.repeat(depth)); } catch (e) { return null; }
};

// ---------- validation: raw (from the model or the rules) -> a query the executor can run ----------
A.normalize = function (V, raw, ctx) {
  const notes = [];
  raw = raw && typeof raw === 'object' ? raw : {};
  const pick = (v, list, d) => list.includes(v) ? v : d;
  const q = {intent: pick(raw.intent, A.INTENTS, 'explain'), level: pick(raw.level, A.LEVELS, 'muni'), metric: pick(raw.metric, A.METRICS, 'none'), sort: pick(raw.sort, ['asc', 'desc'], 'desc'),
    limit: Math.max(1, Math.min(30, parseInt(raw.limit, 10) || 10)), groups: [], unknownGroups: [], places: [], unknownPlaces: [], notes, topic: raw.topic || null};
  for (const g of Array.isArray(raw.groups) ? raw.groups : []) {
    if (typeof g !== 'string' || !g.trim()) continue;
    let k = A.VISA.includes(g) || V.natByName[g] || (A.isBloc(g) && V.blocs) ? g : null;
    if (!k) { const f = A.findGroups(V, g); k = f[0] || null; }
    if (!k) { const w = low(g); for (const n of V.nats) if (lev(low(n), w, 2) <= 2 && n.length > 4) { k = n; break; } }
    if (k && !q.groups.includes(k)) q.groups.push(k); else if (!k) q.unknownGroups.push(g);
  }
  const f = raw.filters && typeof raw.filters === 'object' ? raw.filters : {};
  const posNum = v => { const n = Number(v); return isFinite(n) && n > 0 ? n : 0; };
  q.filters = {layout: pick(f.layout, A.LAYOUTS, 'any'), max_rent: posNum(f.max_rent), max_price: posNum(f.max_price), near_sea: f.near_sea === true || f.near_sea === 'true', max_hazard: Math.min(100, posNum(f.max_hazard))};
  // rents written in 万 by mistake ("12" for 12万) or prices in 万
  if (q.filters.max_rent && q.filters.max_rent < 1000) q.filters.max_rent *= 1e4;
  if (q.filters.max_price && q.filters.max_price < 100000) q.filters.max_price *= 1e4;
  const sc = A.resolvePlace(V, raw.scope == null ? 'japan' : raw.scope, ctx);
  if (sc) q.scope = sc; else { q.scope = {kind: 'japan', id: 'japan', label: 'Japan'}; if (raw.scope) q.unknownPlaces.push(String(raw.scope)); }
  for (const p of Array.isArray(raw.places) ? raw.places : []) { const r = A.resolvePlace(V, p, ctx); if (r && r.kind !== 'japan' && !q.places.some(x => x.id === r.id)) q.places.push(r); else if (!r) q.unknownPlaces.push(String(p)); }
  // consistency
  const nats = q.groups.filter(g => !A.VISA.includes(g));
  if (q.groups.length && ['foreign', 'foreign_share', 'none'].includes(q.metric) && ['rank', 'overlap', 'find'].includes(q.intent)) q.metric = q.metric === 'foreign_share' ? 'group_share' : 'group';
  if (!q.groups.length && (q.metric === 'group' || q.metric === 'group_share')) q.metric = q.metric === 'group' ? 'foreign' : 'foreign_share';
  if (q.intent === 'overlap' && q.groups.length < 2) q.intent = 'rank';
  if (q.intent !== 'overlap' && nats.length >= 2 && !q.groups.some(A.isBloc) && (q.metric === 'group' || q.metric === 'group_share') && q.intent === 'rank') q.intent = 'overlap';
  if (q.intent === 'compare' && q.places.length < 2) {
    if (q.places.length === 1 && q.scope.kind !== 'japan' && q.scope.id !== q.places[0].id) q.places.unshift(q.scope);
    else if (q.places.length < 2) q.intent = q.places.length || q.scope.kind !== 'japan' ? (q.metric === 'none' || q.metric === 'overview' ? 'navigate' : 'rank') : 'explain';
    if (q.intent === 'rank' && q.places.length === 1) { q.scope = q.places[0]; q.places = []; }
  }
  if (q.intent === 'compare' && q.metric === 'none') q.metric = 'overview';
  if (q.intent === 'navigate' && q.scope.kind === 'japan' && q.places.length) q.scope = q.places[0];
  if ((q.intent === 'rank' || q.intent === 'find' || q.intent === 'overlap') && (q.metric === 'none' || q.metric === 'overview')) q.intent = q.groups.length ? q.intent : 'explain';
  if (raw.scopeDefault) q.scopeDefault = true;
  if (Array.isArray(raw.ambiguous) && raw.ambiguous.length) q.ambiguous = raw.ambiguous;
  q.superlative = raw.superlative !== false;
  q.profile = !!raw.profile;
  q.ptype = raw.ptype === 'house' ? 'house' : 'condo';
  q.ptypeSet = !!raw.ptypeSet;
  q.quality = !!raw.quality;
  q.safeOnly = !!raw.safeOnly;
  q.wards = !!raw.wards;
  q.breakdown = ['change', 'nat', 'visa'].includes(raw.breakdown) && !q.groups.length && q.intent !== 'compare' ? raw.breakdown : null;
  if (q.unknownGroups.length) notes.push('unknown-group');
  return q;
};
// what is compared when scoring: the resolved query, not the model's spelling
A.scopeKey = s => !s ? 'japan' : s.kind === 'japan' ? 'japan' : s.kind + ':' + s.id;
A.key = function (q) {
  return {intent: q.intent, scope: A.scopeKey(q.scope), places: q.places.map(A.scopeKey).sort().join('|'), level: q.level, metric: q.metric,
    groups: [...q.groups].sort().join('|'), layout: q.filters.layout, max_rent: q.filters.max_rent, max_price: q.filters.max_price, near_sea: q.filters.near_sea,
    max_hazard: q.filters.max_hazard > 0, sort: q.sort, breakdown: q.breakdown || null};
};
// expected: the fields that matter for that question; arrays mean "any of"
A.score = function (V, expected, q, ctx) {
  const k = A.key(q), fields = {}, exp = {...expected};
  const resolveExp = (v) => { const r = A.resolvePlace(V, v, ctx); return r ? A.scopeKey(r) : 'unresolved:' + v; };
  for (const [f, want] of Object.entries(exp)) {
    let got = k[f], ok;
    const alts = Array.isArray(want) && (f !== 'groups' && f !== 'places' || Array.isArray(want[0])) ? want : [want];
    ok = alts.some(w => {
      if (f === 'scope') return resolveExp(w) === got;
      if (f === 'places') return [].concat(w).map(resolveExp).sort().join('|') === got;
      if (f === 'groups') return [...[].concat(w)].sort().join('|') === got;
      if (f === 'max_rent' || f === 'max_price') return Math.abs((got || 0) - w) <= Math.max(1, w * 0.01);
      return got === w;
    });
    fields[f] = ok;
  }
  const n = Object.keys(fields).length, good = Object.values(fields).filter(Boolean).length;
  return {exact: good === n, partial: good < n && fields.intent !== false && good >= n / 2, fields};
};

root.ASK_CORE = A;
if (typeof module !== 'undefined' && module.exports) module.exports = A;
})(typeof globalThis !== 'undefined' ? globalThis : this);
