"""Official housing figures per prefecture for the national page. Usage: python3 housing_nat.py [pp ...]
Run after build_pref.py. Writes web/l/<pp>.json:

  landPrice  every 2026 point of 地価公示 (L01, 1 Jan 2026) and 都道府県地価調査 (L02, 1 Jul 2026), with the chome and
             neighbourhood it falls in (same columns as site/data/housing.json)
  priceTrend L01 residential price history 2005-2026 per prefecture, municipality and neighbourhood (same method
             as build/housing.py: median level, chain-linked same-point index)
  rent       2023 Housing and Land Survey average rent paid (site/data/rent_japan.json rows for this prefecture)

Sale prices need the reinfolib API key: see ../build/scrapers/reinfolib_sales_national.py.
"""
import glob, json, os, re, sys, unicodedata
from shapely.geometry import shape, Point
from shapely.strtree import STRtree
HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(PROJ, 'build'))
WEB = os.path.join(HERE, 'web')
# housing.py is a build script with a main(); only its pure helpers are reused
src = open(os.path.join(PROJ, 'build', 'housing.py')).read()
ns = {'__name__': 'housing_helpers', '__file__': os.path.join(PROJ, 'build', 'housing.py')}
exec(compile(src.split('# ---------------------------------------------------------------- main')[0], 'housing.py', 'exec'), ns)
USE, trend_series, MIN_PTS = ns['USE'], ns['trend_series'], ns['MIN_PTS']
nfkc = lambda s: unicodedata.normalize('NFKC', s or '')
RENT = json.load(open(os.path.join(PROJ, 'site', 'data', 'rent_japan.json')))


def build(pp):
    ch = json.load(open(os.path.join(HERE, 'work', pp, 'chome_full.json')))['features']
    cg = [(f['properties']['k'], f['properties']['o'], f['properties']['c'], shape(f['geometry'])) for f in ch]
    tree = STRtree([g for *_, g in cg])
    pref_ja = json.load(open(os.path.join(WEB, 'p', f'{pp}.json')))['ja']
    rows, l01 = [], []
    by_m, by_o = {}, {}
    for kind, fields in (('L01', dict(c='L01_001', use='L01_002', year='L01_007', price='L01_008', addr='L01_025')),
                         ('L02', dict(c='L02_020', use='L02_001', year='L02_005', price='L02_006', addr='L02_022'))):
        paths = glob.glob(os.path.join(HERE, 'raw', 'land', pp, f'{kind}-26_{pp}.geojson'))
        if not paths: print(pp, 'missing', kind, file=sys.stderr); continue
        for f in json.load(open(paths[0], encoding='utf-8'))['features']:
            p = f['properties']; lon, lat = f['geometry']['coordinates'][:2]
            pt = Point(lon, lat); k = o = None; c = p[fields['c']]
            for i in tree.query(pt, predicate='intersects'):
                k, o, c2 = cg[i][0], cg[i][1], cg[i][2]
                if c2: c = c2
                break
            addr = nfkc(re.sub('^' + pref_ja + r'[\s　]*', '', p[fields['addr']] or ''))
            rows.append([round(lon, 5), round(lat, 5), int(p[fields['price']]), int(p[fields['year']]), addr, c, o, k,
                         USE.get(p[fields['use']], p[fields['use']]), kind])
            if kind == 'L01' and p['L01_002'] == '000':
                l01.append(p); by_m.setdefault(c, []).append(p)
                if o: by_o.setdefault(o, []).append(p)
    trend = {'pref': trend_series(l01) if l01 else None,
             'm': {c: trend_series(v) for c, v in sorted(by_m.items())},
             'o': {o: trend_series(v) for o, v in sorted(by_o.items()) if len(v) >= MIN_PTS}}
    rent = [r for r in RENT['rows'] if r[0][:2] == pp or r[0] == '00000']
    out = {'landPrice': {'cols': ['lon', 'lat', 'yenPerM2', 'year', 'address', 'c', 'o', 'k', 'use', 'survey'], 'rows': rows},
           'priceTrend': {'land': trend}, 'rent': {'cols': RENT['cols'], 'rows': rent}}
    os.makedirs(os.path.join(WEB, 'l'), exist_ok=True)
    json.dump(out, open(os.path.join(WEB, 'l', f'{pp}.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    print(pp, 'land points', len(rows), 'L01 residential', len(l01), 'rent rows', len(rent),
          os.path.getsize(os.path.join(WEB, 'l', f'{pp}.json')) // 1024, 'KB', file=sys.stderr)


if __name__ == '__main__':
    for pp in (sys.argv[1:] or sorted(os.path.basename(p)[:2] for p in glob.glob(os.path.join(WEB, 'p', '*.json')))):
        build(pp.zfill(2))
