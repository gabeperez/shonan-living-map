"""National layer, run after build_pref.py (all prefectures), hazard_nat.py and housing_nat.py.

  web/japan.json    47 prefecture outlines (2 km, islands under 1 km2 dropped) with register, Census, ISA,
                    hazard and housing summaries, framing (home bbox + island jump groups)
  web/names.json    every prefecture, municipality and featured area: names, kana, slug (search + URLs)
  web/regions.json  featured areas with resolved codes and Census aggregates (2020 and 2025)
  web/meta.json     mode flag, dates and sources for the national page
  routes.json       slug table for the Worker (titles, descriptions); bundled into cf/src, not served

regions.json (next to this script) is the editable config; its `codes` are filled in here from the Census names.
"""
import csv, glob, json, os, re, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)
WEB = os.path.join(HERE, 'web')
sys.path.insert(0, HERE)
from build_pref import load_isa, isa_summary, MIC, dump, ms  # noqa: E402

HZ_KEYS = ['tsu', 'tsu2', 'flood', 'flood05', 'slide', 'slideRed', 'any', 'eq60', 'eq55', 'collapse', 'collapseFlow',
           'collapseErosion', 'flood3', 'floodPlan', 'dur12h', 'dur1d', 'dur3d', 'dur1w']
PREFS = sorted(os.path.basename(p)[:2] for p in glob.glob(os.path.join(WEB, 'p', '*.json')))
log = lambda *a: print(*a, file=sys.stderr, flush=True)


def mic(c):
    s = MIC['m'].get(c)
    if not s: return {}
    return {'pop': s[-1][0], 'for': s[-1][1], 'trend': {str(y): v[1] for y, v in zip(MIC['years'], s) if v},
            'tot': {str(y): v[0] for y, v in zip(MIC['years'], s) if v}}


# ---------------- per-prefecture inputs ----------------
P, H, L = {}, {}, {}
for pp in PREFS:
    P[pp] = json.load(open(os.path.join(WEB, 'p', f'{pp}.json')))
    H[pp] = json.load(open(os.path.join(WEB, 'h', f'{pp}.json')))
    lp = os.path.join(WEB, 'l', f'{pp}.json')
    L[pp] = json.load(open(lp)) if os.path.exists(lp) else None

# ---------------- slugs ----------------
KINDS = {'SHI': 'shi', 'KU': 'ku', 'MACHI': 'machi', 'CHO': 'cho', 'MURA': 'mura', 'SON': 'son'}
RESERVED = {'api', 'members', 'data', 'config.js', 'index.html', 'japan', 'search', 'about', 'cdn-cgi', 'favicon.ico', 'robots.txt'}
cfg = json.load(open(os.path.join(HERE, 'regions.json')))
REG = cfg['regions']


def pref_slug(pp): return re.sub(r'[^a-z]+', '-', P[pp]['en'].lower()).strip('-')


def base_slug(ro):
    w = ro.split()
    parts, kinds, i = [], [], 0
    while i < len(w):
        if i + 1 < len(w) and w[i + 1] in KINDS: parts.append(w[i].lower()); kinds.append(KINDS[w[i + 1]]); i += 2
        else: parts.append(w[i].lower()); i += 1
    return re.sub(r'[^a-z0-9-]+', '', '-'.join(parts)), (kinds[-1] if kinds else '')


munis = {}  # code -> props + pp
for pp in PREFS:
    for f in P[pp]['features']:
        p = f['properties']
        if p.get('nodata'): continue
        munis[p['c']] = {**p, 'pp': pp}
pslugs = {pp: pref_slug(pp) for pp in PREFS}
rslugs = {r['slug']: r for r in REG}
same_place = {r['munis'][0]: r['slug'] for r in REG if len(r.get('munis', [])) == 1}
groups = {}
for c, m in munis.items():
    b, k = base_slug(m.get('ro') or m['en'])
    m['_base'], m['_kind'] = b, k
    groups.setdefault(b, []).append(c)
taken = set(pslugs.values()) | set(rslugs) | RESERVED
mslug, ambiguous = {}, {}
for b, cs in groups.items():
    if len(cs) == 1 and cs[0] in same_place and same_place[cs[0]] == b:
        mslug[cs[0]] = b; continue
    if len(cs) == 1 and b not in taken:
        mslug[cs[0]] = b; continue
    if len(cs) == 1:
        mslug[cs[0]] = f"{b}-{munis[cs[0]]['_kind'] or 'town'}"; continue
    # same base in several places: add the prefecture, then the kind if that still collides
    cand = {c: f"{b}-{pslugs[munis[c]['pp']]}" for c in cs}
    dup = {v for v in cand.values() if list(cand.values()).count(v) > 1}
    for c in cs:
        if cand[c] in dup:
            # a city keeps the plain prefecture form (fuchu-hiroshima); the town of the same name gets its kind
            rivals = [x for x in cs if cand[x] == cand[c]]
            cities = [x for x in rivals if munis[x]['_kind'] == 'shi']
            mslug[c] = cand[c] if cities == [c] else f"{b}-{munis[c]['_kind']}-{pslugs[munis[c]['pp']]}"
        else: mslug[c] = cand[c]
    if b not in taken: ambiguous[b] = cs
# same romaji, same prefecture: 江差町 (Hiyama) and 枝幸町 (Soya) in Hokkaido
SLUG_OVERRIDE = {'01361': 'esashi-hiyama', '01514': 'esashi-soya'}
mslug.update(SLUG_OVERRIDE)
assert len(set(mslug.values())) == len(mslug), 'slug collision'
assert not (set(mslug.values()) & (set(pslugs.values()) | RESERVED)), 'muni slug hits a prefecture slug'
for c, s in mslug.items():
    if s in rslugs and same_place.get(c) != s: raise SystemExit(f'slug {s} used by a featured area and {c}')

# ---------------- kana for search ----------------
kana, pkana = {}, {}
for x in csv.reader(open(os.path.join(PROJ, 'raw', 'post', 'latest.csv'), encoding='utf-8')):
    if x[0] == '都道府県コード': continue
    kana.setdefault(x[4], x[6]); pkana.setdefault(x[0], x[2])

# ---------------- featured areas: resolve names to codes, aggregate the Census ----------------
def census_rows(pp, year):
    path = os.path.join(HERE, 'raw', 'census' if year == 2020 else 'census2025', f'{pp}.csv')
    rows = list(csv.reader(open(path, encoding='cp932')))
    rows = rows[next(i for i, r in enumerate(rows) if '市区町村コード' in r) + 1:]
    out = {}
    for x in rows:
        if len(x) < 16 or not x[1].isdigit(): continue
        if year == 2020:
            rec = {'pop': x[11], 'for': x[14], 'hh': x[15], 'oaza': x[9], 'chome': x[10], 'lvl': x[3], 'hidden': x[4] == '秘匿地域', 'into': x[5]}
        else:
            rec = {'pop': x[12], 'jp': x[15], 'for': x[18], 'hh': x[21], 'oaza': x[10], 'chome': x[11] if x[11] != '-' else '', 'lvl': x[3], 'hidden': x[4] == '秘匿地域', 'into': x[5]}
        out[x[1] + x[2] if x[3] != '1' else x[1]] = rec
    return out


iv = lambda v: int(v) if str(v).isdigit() else None
C20, C25 = {}, {}
regions_out = []
for r in REG:
    pp = r['pref']
    if pp not in C20: C20[pp], C25[pp] = census_rows(pp, 2020), census_rows(pp, 2025)
    c20, c25 = C20[pp], C25[pp]
    codes = list(r.get('munis', []))
    if r.get('oaza') or r.get('chome'):
        city = r['muni']
        for name in r.get('oaza', []):
            hit = [k for k, v in c20.items() if k.startswith(city) and len(k) == 9 and v['lvl'] in ('2', '3') and v['oaza'] == name]
            if len(hit) != 1: raise SystemExit(f"{r['slug']}: oaza {name} matched {hit}")
            codes.append(hit[0])
        for name in r.get('chome', []):
            hit = [k for k, v in c20.items() if k.startswith(city) and len(k) == 11 and v['lvl'] == '4' and v['oaza'] + v['chome'] == name]
            if len(hit) != 1: raise SystemExit(f"{r['slug']}: chome {name} matched {hit}")
            codes.append(hit[0])
    r['codes'] = codes
    # aggregates: whole municipalities from their Census level-1 rows; oaza from level 2/3 rows; chome from level 4
    agg = {2020: {'pop': 0, 'for': 0, 'hh': 0, 'n': 0, 'missing': []}, 2025: {'pop': 0, 'jp': 0, 'for': 0, 'hh': 0, 'n': 0, 'missing': []}}
    for code in codes:
        key = code if len(code) == 5 else code[:5] + code[5:9] if len(code) == 9 else code
        for y, tab in ((2020, c20), (2025, c25)):
            v = tab.get(key)
            if v is None and y == 2025 and len(code) > 5:  # renumbered in 2025: match by name
                v0 = c20.get(key) or {}
                nm = v0.get('oaza', '') + (v0.get('chome', '') if len(code) == 11 else '')
                hits = [vv for kk, vv in c25.items() if kk.startswith(code[:5]) and len(kk) == len(key) and vv['oaza'] + (vv['chome'] if len(code) == 11 else '') == nm]
                v = hits[0] if len(hits) == 1 else None
            a = agg[y]
            if v is None or iv(v['pop']) is None: a['missing'].append(code); continue
            for f in a:
                if f in ('n', 'missing'): continue
                a[f] += iv(v.get(f)) or 0
            a['n'] += 1
    out = {k: r[k] for k in ('slug', 'name_en', 'name_ja', 'pref', 'description', 'codes') if k in r}
    if r.get('note'): out['note'] = r['note']
    out['census'] = {str(y): {k: v for k, v in a.items() if k != 'missing' or v} for y, a in agg.items()}
    mc = [c for c in codes if len(c) == 5]
    if mc and all(c in MIC['m'] for c in mc):  # whole municipalities: resident register series too
        tr = {}
        for c in mc:
            for y, v in zip(MIC['years'], MIC['m'][c]):
                if not v: continue
                tr.setdefault(str(y), [0, 0]); tr[str(y)][0] += v[0]; tr[str(y)][1] += v[1]
        out['register'] = tr
    city = r.get('muni') or (mc[0] if mc else None)
    bb = None
    regions_out.append(out)
    log(r['slug'], len(codes), 'codes', out['census'])
json.dump(cfg, open(os.path.join(HERE, 'regions.json'), 'w'), ensure_ascii=False, indent=1)

# ---------------- prefecture outlines ----------------
tmp = os.path.join(HERE, 'work', 'national'); os.makedirs(tmp, exist_ok=True)
feats = []
for pp in PREFS:
    # same geometry as work/<pp>/muni.json (build_pref.py writes those features into p/<pp>.json), so a partial
    # rebuild can reuse the committed files of the prefectures it did not rebuild
    for f in P[pp]['features']: feats.append({'type': 'Feature', 'properties': {'p': pp}, 'geometry': f['geometry']})
dump({'type': 'FeatureCollection', 'features': feats}, os.path.join(tmp, 'all_munis.json'))
ms('-i', os.path.join(tmp, 'all_munis.json'), '-dissolve', 'p', '-filter-islands', 'min-area=1km2', '-simplify', 'interval=1500',
   'keep-shapes', '-o', 'precision=0.001', os.path.join(tmp, 'prefs.json'))
pref_geo = json.load(open(os.path.join(tmp, 'prefs.json')))

isa_all = {}
for pp in PREFS:
    d = {'nat': {}, 'st': {}, 'grp': {}, 'reg': {}, 'x': {}, 'total': 0, 'natreg': {}}
    for c, v in load_isa(pp).items():
        d['total'] += v['total']
        for k in ('nat', 'st', 'grp', 'reg'):
            for a, b in v[k].items(): d[k][a] = d[k].get(a, 0) + b
        for n, gg in v['x'].items():
            for a, b in gg.items(): d['x'].setdefault(n, {}); d['x'][n][a] = d['x'][n].get(a, 0) + b
        d['natreg'].update(v['natreg'])
    isa_all[pp] = isa_summary(d)


def hz_pref(pp):
    """Area-weighted prefecture value for every hazard key from the municipality rows."""
    h = H[pp]; acc = [[0, 0] for _ in HZ_KEYS]
    for f in P[pp]['features']:
        p = f['properties']; a = p.get('area') or 0
        row = h['m'].get(p['c'])
        if not row or not a: continue
        if h.get('eqOnly'): row = [None] * 7 + row + [None] * 9
        for i, v in enumerate(row):
            if v is not None: acc[i][0] += v * a; acc[i][1] += a
    return [round(s / w, 1) if w else None for s, w in acc]


def home_pref(pp):
    l = L.get(pp)
    if not l: return None
    res = sorted(r[2] for r in l['landPrice']['rows'] if r[8] == 'residential' and r[9] == 'L01')
    rent = [r for r in l['rent']['rows'] if r[0] == pp + '000' and r[4] is not None]
    pick = lambda t, k: next((r for r in rent if r[1] == t and r[2] == k), None)
    rr = pick('private', '3') or pick('all', '3') or pick('private', 'all') or pick('all', 'all')
    return {'land': res[len(res) // 2] if res else None, 'landN': len(res),
            'rent': rr[4] if rr else None, 'rentTenure': rr[1] if rr else None, 'rentRooms': rr[2] if rr else None}


for f in pref_geo['features']:
    pp = f['properties']['p']; s = P[pp]
    m25 = [x['properties'].get('census25') for x in s['features'] if x['properties'].get('census25')]
    hz = hz_pref(pp)
    f['properties'] = {'p': pp, 'c': pp + '000', 'ja': s['ja'], 'en': s['en'], 'slug': pslugs[pp], 'kana': pkana.get(pp),
                       **mic(pp + '000'),
                       'area': round(sum(x['properties'].get('area') or 0 for x in s['features']), 1),
                       'census': s['census2020'],
                       'census25': {k: sum(m.get(k) or 0 for m in m25) for k in ('pop', 'jp', 'for', 'hh')},
                       'isa': isa_all[pp], 'hz': hz, 'hzFull': not H[pp].get('eqOnly'), 'housing': home_pref(pp),
                       'home': s['home']['bbox'], 'jump': [{'bbox': j['bbox'], 'label': j['label'], 'en': j['en'], 'pop': j['pop'], 'munis': j['munis']} for j in s['jump']],
                       'n': len([x for x in s['features'] if not x['properties'].get('nodata')])}
pref_geo['features'].sort(key=lambda f: f['properties']['p'])
# fastest-growing foreign population, 2021 to 2026 (resident register), municipalities with 1,000+ foreign residents
fast = []
for c, m in munis.items():
    t = mic(c).get('trend') or {}
    if t.get('2021') and t.get('2026') and t['2026'] >= 1000: fast.append([c, m['ja'], m['en'], mslug[c], t['2021'], t['2026']])
fast.sort(key=lambda r: -(r[5] / r[4]))
# slugs go into the prefecture files so the page can build URLs without the full names index
for pp in PREFS:
    for f in P[pp]['features']:
        c = f['properties']['c']
        if c in mslug: f['properties']['slug'] = mslug[c]
    P[pp]['slug'] = pslugs[pp]
    json.dump(P[pp], open(os.path.join(WEB, 'p', f'{pp}.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
pref_geo['national'] = {**mic('00000'), 'fast': fast[:25], 'census25': {k: sum(f['properties']['census25'][k] for f in pref_geo['features']) for k in ('pop', 'jp', 'for', 'hh')}}
dump(pref_geo, os.path.join(WEB, 'japan.json'))

# ---------------- names (search + URLs) ----------------
names = {'cols': ['c', 'ja', 'kana', 'en', 'slug', 'pp', 'parent'],
         'prefs': [[pp, P[pp]['ja'], pkana.get(pp), P[pp]['en'], pslugs[pp]] for pp in PREFS],
         'munis': [[c, m['ja'], kana.get(c, ''), m['en'], mslug[c], m['pp'], m.get('parent', '')] for c, m in sorted(munis.items())],
         'regions': [[r['slug'], r['name_ja'], r['name_en'], r['pref'], r['codes']] for r in regions_out],
         'ambiguous': ambiguous}
dump(names, os.path.join(WEB, 'names.json'))
dump({'regions': regions_out}, os.path.join(WEB, 'regions.json'))

# ---------------- Worker route table ----------------
fmt = lambda n: f'{n:,}'
routes = {}
for pp in PREFS:
    m = mic(pp + '000')
    routes[pslugs[pp]] = {'t': 'p', 'id': pp, 'title': f"{P[pp]['en']} ({P[pp]['ja']})",
                          'desc': f"{P[pp]['en']} on a 3D map: who lives where, hazard zones and housing, from Japanese government data. {fmt(m['for'])} foreign residents among {fmt(m['pop'])} (resident register, 1 Jan 2026)."}
for c, m in munis.items():
    mm = mic(c); pe = P[m['pp']]['en']
    routes[mslug[c]] = {'t': 'm', 'id': c, 'title': f"{m['en']}, {pe} ({m['ja']})",
                        'desc': f"{m['en']}, {pe}: neighbourhoods, residents, hazard zones and housing on a 3D map, from Japanese government data."
                                + (f" {fmt(mm['for'])} foreign residents among {fmt(mm['pop'])} (resident register, 1 Jan 2026)." if mm else '')}
for r in regions_out:
    routes[r['slug']] = {'t': 'r', 'id': r['slug'], 'title': f"{r['name_en']} ({r['name_ja']})", 'desc': r['description'] + ' Residents, hazard zones and housing on a 3D map, from Japanese government data.'}
for b, cs in ambiguous.items():
    routes[b] = {'t': 'a', 'id': b, 'title': b.title(), 'desc': 'Several places share this name: ' + '; '.join(f"{munis[c]['en']}, {P[munis[c]['pp']]['en']}" for c in cs) + '.',
                 'options': [mslug[c] for c in cs]}
dump(routes, os.path.join(HERE, 'routes.json'))

meta = {'mode': 'national', 'built': '2026-12-04',
        'micDate': '2026-01-01', 'isaDate': '2025-12-31',
        'census2025': {'date': '2025-10-01', 'published': '2026-12-01',
                       'table': '令和7年国勢調査 小地域集計 第2表 (e-Stat, one file per prefecture)',
                       'note': '2025 figures joined onto 2020 small-area outlines by code, then by unique name; 2025 boundaries not yet published'},
        'hazardFull': [pp for pp in PREFS if not H[pp].get('eqOnly')],
        'housing': [pp for pp in PREFS if L.get(pp)],
        'groups': [['perm', 'Permanent & long-term'], ['spouse', 'Spouse of Japanese'], ['pro', 'Professionals & business'], ['skill', 'Skilled & care workers'],
                   ['intern', 'Technical interns'], ['student', 'Students'], ['family', 'Family of visa holders'], ['other', 'Designated & other']]}
dump(meta, os.path.join(WEB, 'meta.json'))
log('prefs', len(PREFS), 'munis', len(munis), 'routes', len(routes), 'ambiguous', len(ambiguous), 'hazard full', meta['hazardFull'])
log('japan.json', os.path.getsize(os.path.join(WEB, 'japan.json')) // 1024, 'KB; names.json', os.path.getsize(os.path.join(WEB, 'names.json')) // 1024, 'KB')
