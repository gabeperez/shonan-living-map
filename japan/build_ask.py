"""Compact index for the Ask panel (cf/src/ask*.js). Usage: python3 build_ask.py   ->  out/ask/ask.json

One row per municipality with the figures the Ask executor ranks on, so a question about all of Japan needs one
small file instead of 47 prefecture files with geometry. Every number is copied or aggregated from the same
sources the map uses; nothing is estimated.

  nationality and residence status: ISA 31 Dec 2025, full municipality x nationality x status table (the map's
      p/<pp>.json keeps only the top 30 nationalities and top 20 statuses per town; this keeps all of them)
  population, foreign residents, trend: MIC resident register (web/p/<pp>.json, 1 Jan 2014-2026)
  census: 2020 and 2025 Census municipality totals (web/p)
  hazard: web/h/<pp>.json municipality rows (zone shares for the prefectures in meta.hazardFull, J-SHIS everywhere)
  land: median 2026 residential 地価公示/地価調査 point per municipality (web/l/<pp>.json; Kanagawa: site/data/housing.json)
  rent: 2023 Housing and Land Survey average rent paid (same files), 3 living rooms (2LDK/2DK) and all sizes
  sale: all prefectures with data (Kanagawa from housing.json, others from web/l/<pp>.json), median recorded sale price by property type and room count, last 5 years (site/data/housing.json)
  coast: municipality outline touches the edge of Japan's land (N03 outlines as drawn on the map, 120 m);
      lake shores that are not part of any municipality count too
"""
import csv, json, os, statistics, sys
from shapely.geometry import shape
from shapely.ops import unary_union

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)
WEB = os.path.join(HERE, 'web')
OUT = os.path.join(HERE, 'out', 'ask')
sys.path.insert(0, os.path.join(PROJ, 'build'))
from isa_tables import NAT_EN, STATUS_EN, ST2G, GROUPS, REGION  # noqa: E402

HZ_KEYS = ['tsu', 'tsu2', 'flood', 'flood05', 'slide', 'slideRed', 'any', 'eq60', 'eq55', 'collapse', 'collapseFlow', 'collapseErosion', 'flood3', 'floodPlan', 'dur12h', 'dur1d', 'dur3d', 'dur1w']
KEEP_HZ = ['any', 'tsu', 'tsu2', 'flood', 'flood05', 'flood3', 'slide', 'slideRed', 'eq60', 'eq55']
meta = json.load(open(os.path.join(WEB, 'meta.json')))
japan = json.load(open(os.path.join(WEB, 'japan.json')))
regions = json.load(open(os.path.join(WEB, 'regions.json')))['regions']
housing14 = json.load(open(os.path.join(PROJ, 'site', 'data', 'housing.json')))

# ---- ISA, full table ----
nat_tot, st_tot, nat_reg, cells_nat, cells_st, isa_total = {}, {}, {}, {}, {}, {}
for r in csv.DictReader(open(os.path.join(PROJ, 'raw', 'isa', 'extracted', '000040472266_all.csv'), encoding='utf-8')):
    c, natraw, straw, n = r['市区町村コード'], r['国籍・地域'], r['在留資格'], int(r['在留外国人数'])
    isa_total[c] = isa_total.get(c, 0) + n
    if '：' not in natraw: continue
    reg, nat = natraw.split('：', 1)[0][:2], natraw.split('：', 1)[1]
    st = straw.split('：', 1)[1] if '：' in straw else None
    nat_reg[nat] = REGION.get(reg, 'Other')
    nat_tot[nat] = nat_tot.get(nat, 0) + n
    cells_nat.setdefault(c, {}); cells_nat[c][nat] = cells_nat[c].get(nat, 0) + n
    if st:
        st_tot[st] = st_tot.get(st, 0) + n
        cells_st.setdefault(c, {}); cells_st[c][st] = cells_st[c].get(st, 0) + n
nats = sorted(nat_tot, key=lambda k: -nat_tot[k])
sts = sorted(st_tot, key=lambda k: -st_tot[k])
NI = {n: i for i, n in enumerate(nats)}
SI = {s: i for i, s in enumerate(sts)}

# ---- per prefecture files ----
munis, geoms = [], {}
for pf in japan['features']:
    pp = pf['properties']['p']
    p = json.load(open(os.path.join(WEB, 'p', f'{pp}.json')))
    h = json.load(open(os.path.join(WEB, 'h', f'{pp}.json')))
    if pp == '14':
        land_rows, rent_rows = housing14['landPrice']['rows'], housing14['rent']['rows']
    else:
        l = json.load(open(os.path.join(WEB, 'l', f'{pp}.json')))
        land_rows, rent_rows = l['landPrice']['rows'], l['rent']['rows']
    land = {}
    for r in land_rows:
        if r[8] == 'residential' and r[3] == 2026: land.setdefault(r[5], []).append(r[2])
    rent = {}
    for r in rent_rows:
        if r[4] is not None: rent.setdefault(r[0], {})[(r[1], r[2])] = r[4]
    for f in p['features']:
        q = f['properties']
        if q.get('nodata'): continue
        c = q['c']
        geoms[c] = shape(f['geometry'])
        hz = h['m'].get(c)
        if hz is not None and h.get('eqOnly'): hz = {'eq60': hz[0], 'eq55': hz[1]}
        elif hz is not None: hz = {k: hz[HZ_KEYS.index(k)] for k in KEEP_HZ}
        rr = rent.get(c, {})
        # average rent paid by number of living rooms (a 2LDK is 3 rooms); private rentals where published, else all rentals
        rooms = {}
        for k in ('1', '2', '3', '4', '5', '6', '7+', 'all'):
            for ten in ('private', 'all'):
                if rr.get((ten, k)): rooms[k] = [ten, rr[(ten, k)]]; break
        t = q.get('trend', {})
        nat = sorted(((NI[n], v) for n, v in cells_nat.get(c, {}).items() if v > 0), key=lambda x: -x[1])
        st = sorted(((SI[s], v) for s, v in cells_st.get(c, {}).items() if v > 0), key=lambda x: -x[1])
        lm = land.get(c)
        munis.append({
            'c': c, 'pp': pp, 'ja': q['ja'], 'en': q['en'], 'slug': q.get('slug'), 'parent': q.get('parent'),
            'pop': q.get('pop'), 'for': q.get('for'), 'area': q.get('area'),
            'f14': t.get('2014'), 'f21': t.get('2021'), 'f26': t.get('2026'),
            'p21': q.get('tot', {}).get('2021'), 'p26': q.get('tot', {}).get('2026'),
            'c20': q.get('census'), 'c25': q.get('census25'),
            'isa': isa_total.get(c, 0), 'nat': [x for pair in nat for x in pair], 'st': [x for pair in st for x in pair],
            'hz': hz, 'land': [statistics.median(lm), len(lm), int(statistics.mean(lm)), int(max(lm)), int(min(lm))] if lm else None,
            'rent': rooms or None, 'small': bool(q.get('small')),
            'xy': [round(v, 4) for v in shape(f['geometry']).representative_point().coords[0]],
        })

# ---- coast: the part of each outline on the edge of all land ----
print('coast: union of', len(geoms), 'outlines', file=sys.stderr, flush=True)
land_all = unary_union([g.buffer(0.0005) for g in geoms.values()]).buffer(-0.0005)
edge = land_all.boundary
for m in munis:
    g = geoms[m['c']]
    m['coast'] = bool(g.boundary.buffer(0.002).intersection(edge).length > 0.01)  # roughly 1 km of shoreline

# ---- Kanagawa sales: median by type and room count, last 5 years ----
# Kanagawa from site/data/housing.json; every other prefecture from web/l/<pp>.json (same columns, from sales_nat.py)
acc = {}
def add_sales(dicts, sales):
    cols = sales['cols']; ci = {k: cols.index(k) for k in cols}
    for r in sales['rows']:
        lay = dicts['layout'][r[ci['layout']]] if r[ci['layout']] is not None else None
        rooms = lay[0] if lay and lay[0].isdigit() else None
        key = (dicts['c'][r[ci['c']]], dicts['type'][r[ci['type']]], rooms)
        acc.setdefault(key, []).append(r[ci['price']])
        acc.setdefault((key[0], key[1], 'any'), []).append(r[ci['price']])
add_sales(housing14['dicts'], housing14['sales'])
# the rest of Kanagawa: national API rows (sales_nat.py 14), only for towns housing.json does not have row by row
_f14 = os.path.join(HERE, 'out', 'ask', 'sales14.json')
if os.path.exists(_f14):
    _k = json.load(open(_f14)); _hc = housing14['sales']['cols'].index('c'); _have = {housing14['dicts']['c'][r[_hc]] for r in housing14['sales']['rows']}; _ci = _k['sales']['cols'].index('c')
    add_sales(_k['dicts'], {'cols': _k['sales']['cols'], 'rows': [r for r in _k['sales']['rows'] if _k['dicts']['c'][r[_ci]] not in _have]})
sales_prefs = ['14']
for pp in ['%02d' % i for i in range(1, 48)]:
    if pp == '14': continue
    fp = os.path.join(HERE, 'web', 'l', pp + '.json')
    if not os.path.exists(fp): continue
    L = json.load(open(fp))
    if L.get('sales') and L['sales'].get('rows'):
        add_sales(L['dicts'], L['sales']); sales_prefs.append(pp)
sale = {}
for (c, ty, rooms), v in acc.items():
    if rooms is None or len(v) < 5: continue
    # median, count, average, highest, lowest
    sale.setdefault(c, {}).setdefault(ty, {})[rooms] = [int(statistics.median(v)), len(v), int(statistics.mean(v)), int(max(v)), int(min(v))]
for m in munis:
    if m['c'] in sale: m['sale'] = sale[m['c']]

out = {
    'built': meta['built'],
    'dates': {'mic': meta['micDate'], 'isa': meta['isaDate'], 'census2025': meta['census2025']['date'], 'land': '2026-01-01',
              'rent': '2023', 'jshis': '2024', 'sales': housing14['meta']['periods'][0] + ' to ' + housing14['meta']['periods'][-1]},
    'salesPrefs': sorted(sales_prefs),
    'hazardFull': meta['hazardFull'],
    'hzKeys': KEEP_HZ,
    'groups': [[g, l, [STATUS_EN.get(s, s) for s in ss], ss] for g, l, ss in GROUPS],
    'prefs': [[f['properties']['p'], f['properties']['ja'], f['properties']['en'], f['properties']['slug'], f['properties'].get('kana', '')] for f in japan['features']],
    'nats': [[NAT_EN.get(n, n), n, nat_reg[n], nat_tot[n]] for n in nats],
    'sts': [[STATUS_EN.get(s, s), s, ST2G.get(s, 'other'), st_tot[s]] for s in sts],
    'regions': [{'slug': r['slug'], 'en': r['name_en'], 'ja': r['name_ja'], 'pref': r['pref'], 'codes': r['codes'], 'census': r['census']} for r in regions],
    'munis': munis,
}
os.makedirs(OUT, exist_ok=True)
# life indicators (site/data/life.json, built by japan/build_life.py)
_lf = os.path.join(HERE, '..', 'site', 'data', 'life.json')
if os.path.exists(_lf):
    _L = json.load(open(_lf)); _cols = _L['cols']
    for m in munis:
        r = _L['m'].get(m['c'])
        if r: m['life'] = {k: r[i] for i, k in enumerate(_cols) if k in ('inc', 'clin', 'hosp', 'nurs', 'ppt', 'kids', 'old', 'lifeF', 'lifeM') and r[i] is not None} | ({'ward': 1} if r[-1] else {})
json.dump(out, open(os.path.join(OUT, 'ask.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
print('ask.json', os.path.getsize(os.path.join(OUT, 'ask.json')) // 1000, 'KB,', len(munis), 'municipalities,', len(nats), 'nationalities,', len(sts), 'statuses', file=sys.stderr)
