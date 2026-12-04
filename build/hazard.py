"""Hazard layer: per-area exposure to tsunami, river flood and sediment-disaster zones, plus J-SHIS
earthquake probability; and simplified hazard polygons for display.

Sources (raw/hazard):
  A40-20_14   MLIT National Land Numerical Info, tsunami inundation assumption (Kanagawa)
  A31a-25_14_10, A31a-25_14_20
              MLIT NLNI 2025 edition, flood inundation assumption (Kanagawa prefecture rivers, GeoJSON):
              20_想定最大規模 = maximum-scale rainfall depth (A31a_205), 41/42 = house-collapse zones
  A31a-25_83_10_kanagawa
              the same for national rivers (国管理河川), Kanto Regional Bureau file A31a-25_83_10, only the
              多摩川 (830305*) and 相模川 (830307*) members. All flood inputs are clipped to the N03 2026 Kanagawa outline. 鶴見川's
              national reach is already inside the prefecture file (MLIT data list: 国管理河川を含む水系データ).
  Also from A31a-25: 10_計画規模 (planned-scale depth), 30_浸水継続時間 (inundation duration), 41/42 house-collapse zones.
  A33-25_14   MLIT NLNI 2025 edition, sediment-disaster zones (Kanagawa); designated zones only
              (A33_002 1 = warning, 2 = special warning; 3/4 = survey published, not yet designated, left out)
  jshis_points.json  J-SHIS (NIED) 2024 probabilistic seismic hazard, average case, all earthquakes
Prefecture and bureau flood polygons overlap where reaches meet; every zone is unioned before exposure is
measured, so nothing is counted twice.
"""
import glob, json, os, re, sys
import shapely, shapely.prepared
from shapely.geometry import shape, mapping, Polygon, MultiPolygon, box
from shapely.strtree import STRtree

ROOT = os.path.join(os.path.dirname(__file__), '..')
HZ = os.path.join(ROOT, 'raw', 'hazard')
DATA = os.path.join(ROOT, 'site', 'data')
log = lambda *a: print(*a, file=sys.stderr, flush=True)

chome = [(f['properties']['k'], shape(f['geometry']).buffer(0)) for f in json.load(open(os.path.join(DATA, 'chome.json')))['features']]
munis = [(f['properties']['c'], shape(f['geometry']).buffer(0)) for f in json.load(open(os.path.join(DATA, 'kanagawa.json')))['features']]
SH = shapely.union_all([g for _, g in chome]).bounds
VIEW = box(SH[0] - 0.02, SH[1] - 0.02, SH[2] + 0.02, SH[3] + 0.02)  # display extent

def explode(g):
    if g is None or g.is_empty: return []
    if isinstance(g, Polygon): return [g]
    if hasattr(g, 'geoms'): return [q for p in g.geoms for q in explode(p)]
    return []

def union(geoms):
    log('  union of', len(geoms))
    return shapely.union_all(shapely.make_valid(shapely.set_precision(geoms, 1e-7))) if len(geoms) else Polygon()

def frac(zone_parts, tree, geom):
    """Share of geom covered by a dissolved zone (parts are disjoint after union)."""
    a = geom.area
    if not a: return 0.0
    idx = tree.query(geom, predicate='intersects')
    return min(1.0, sum(zone_parts[i].intersection(geom).area for i in idx) / a)

zones = {}

# ---- tsunami ----
log('tsunami')
g = json.load(open(glob.glob(os.path.join(HZ, 'A40-20_14_GML', '*', '*.geojson'))[0]))
def tsu_lo(s):
    m = re.match(r'([\d.]+)m以上', s or ''); return float(m.group(1)) if m else 0
tpolys = [(tsu_lo(f['properties']['A40_003']), shape(f['geometry'])) for f in g['features']]
zones['tsu'] = union([p for _, p in tpolys])
zones['tsu2'] = union([p for d, p in tpolys if d >= 2])
tsu_disp = {1: [p for d, p in tpolys if d < 1], 2: [p for d, p in tpolys if 1 <= d < 3], 3: [p for d, p in tpolys if 3 <= d < 5], 4: [p for d, p in tpolys if d >= 5]}

# ---- sediment disasters ----
log('landslide')
g = json.load(open(os.path.join(HZ, 'A33-25_14', 'A33-25_14Polygon.geojson')))
spolys = [(f['properties']['A33_002'], shape(f['geometry'])) for f in g['features'] if f['geometry'] and f['properties']['A33_002'] in (1, 2)]
log('  designated sediment polygons', len(spolys))
zones['slide'] = union([p for _, p in spolys])
zones['slideRed'] = union([p for z, p in spolys if z == 2])

# ---- river flood (GeoJSON, prefecture + national-river bureau files) ----
log('flood')
n03 = json.load(open(os.path.join(ROOT, 'raw', 'n03_2026', '14', 'N03-20260101_14.geojson')))
KANA = shapely.union_all(shapely.make_valid(shapely.set_precision([shape(f['geometry']) for f in n03['features']], 1e-7)))
KANA_P = shapely.prepared.prep(KANA)

def a31(folder, prop, clip):
    out = []
    for fn in sorted(glob.glob(os.path.join(HZ, folder))):
        for f in json.load(open(fn))['features']:
            if not f['geometry']: continue
            g = shapely.make_valid(shape(f['geometry']))
            if clip:
                if not KANA_P.intersects(g): continue
                if not KANA_P.contains(g): g = g.intersection(KANA)
                if g.is_empty: continue
            out.append((int(f['properties'].get(prop) or 0), f['properties'].get(prop[:-1] + '2'), g))
    log('  ', folder, len(out))
    return out
fl_src = a31('A31a-25_14_10/20_*/*.geojson', 'A31a_205', True) + a31('A31a-25_14_20/20_*/*.geojson', 'A31a_205', True)
fl_nat = a31('A31a-25_83_10_kanagawa/20_*/*.geojson', 'A31a_205', True)
fpolys = [(d, g) for d, _, g in fl_src + fl_nat]
log('  flood polygons', len(fpolys), 'of which national-river (clipped)', len(fl_nat), sorted({r for _, r, _ in fl_nat}))
def a31_all(sub, prop):
    """One A31a theme folder from the prefecture files and the national-river bureau extract, clipped to Kanagawa."""
    return [(d, g) for d, _, g in a31(f'A31a-25_14_10/{sub}/*.geojson', prop, True) + a31(f'A31a-25_14_20/{sub}/*.geojson', prop, True)
            + a31(f'A31a-25_83_10_kanagawa/{sub}/*.geojson', prop, True)]

# house-collapse zones: 41 = 氾濫流 (flood flow can sweep houses away), 42 = 河岸侵食 (bank erosion)
cflow = [g for _, g in a31_all('41_*', 'A31a_405')]
cero = [g for _, g in a31_all('42_*', 'A31a_405')]
zones['collapseFlow'] = union(cflow)
zones['collapseErosion'] = union(cero)
zones['collapse'] = union([zones['collapseFlow'], zones['collapseErosion']])
zones['flood'] = union([p for _, p in fpolys])
zones['flood05'] = union([p for d, p in fpolys if d >= 2])
fl_deep = union([p for d, p in fpolys if d >= 3])
zones['flood3'] = fl_deep
fl_mid = shapely.difference(zones['flood05'], fl_deep)
fl_low = shapely.difference(zones['flood'], zones['flood05'])

# planned-scale rain (計画規模, the river-plan design flood: more likely, smaller than max-scale)
plan = a31_all('10_*', 'A31a_105')
log('  planned-scale flood polygons', len(plan))
zones['floodPlan'] = union([g for _, g in plan])

# inundation duration under max-scale rain, A31a_305: 1 <12 h, 2 12-24 h, 3 1-3 days, 4 3-7 days,
# 5 1-2 weeks, 6 2-4 weeks, 7 4 weeks+. Cumulative zones (code >= k) for exposure, disjoint bands for display.
dur = a31_all('30_*', 'A31a_305')
log('  duration polygons', len(dur))
dur_ge = {k: union([g for d, g in dur if d >= k]) for k in range(1, 8)}
zones['dur12h'], zones['dur1d'], zones['dur3d'], zones['dur1w'] = dur_ge[2], dur_ge[3], dur_ge[4], dur_ge[5]
dur_band = {k: (shapely.difference(dur_ge[k], dur_ge[k + 1]) if k < 7 else dur_ge[7]) for k in range(1, 8)}

zones['any'] = union([zones['tsu'], zones['slide'], zones['flood']])  # unchanged definition; collapse is reported on its own

# ---- exposure per area ----
trees = {}
for k, z in zones.items():
    parts = [p for p in explode(z) if not p.is_empty]
    trees[k] = (parts, STRtree(parts))
KEYS = ['tsu', 'tsu2', 'flood', 'flood05', 'slide', 'slideRed', 'any']
# appended after eq60/eq55 so the existing indices stay put
EXTRA = ['collapse', 'collapseFlow', 'collapseErosion', 'flood3', 'floodPlan', 'dur12h', 'dur1d', 'dur3d', 'dur1w']
def expo(geom, keys=KEYS):
    return [round(100 * frac(trees[k][0], trees[k][1], geom), 1) for k in keys]

jsh = json.load(open(os.path.join(HZ, 'jshis_points.json')))
num = lambda v: float(v) if v not in (None, '') else None

out = {'keys': KEYS + ['eq60', 'eq55'] + EXTRA, 'k': {}, 'o': {}, 'm': {}}
log('chome exposure')
oz_acc = {}
for k, geom in chome:
    e = expo(geom)
    j = jsh.get('k' + k, {})
    eq = [num(j.get('T30_I60_PS')), num(j.get('T30_I55_PS'))]
    eq = [round(100 * x, 1) if x is not None else None for x in eq]
    x = expo(geom, EXTRA)
    out['k'][k] = e + eq + x
    acc = oz_acc.setdefault(k[:9], {'a': 0, 'v': [0] * len(KEYS), 'x': [0] * len(EXTRA), 'eq': [0, 0], 'eqa': 0})
    a = geom.area; acc['a'] += a
    acc['v'] = [s + v * a for s, v in zip(acc['v'], e)]
    acc['x'] = [s + v * a for s, v in zip(acc['x'], x)]
    if eq[0] is not None: acc['eq'] = [s + v * a for s, v in zip(acc['eq'], eq)]; acc['eqa'] += a
for o, acc in oz_acc.items():
    out['o'][o] = [round(v / acc['a'], 1) for v in acc['v']] + ([round(v / acc['eqa'], 1) for v in acc['eq']] if acc['eqa'] else [None, None]) \
                  + [round(v / acc['a'], 1) for v in acc['x']]

log('municipal exposure')
city_acc = {}
for o, acc in oz_acc.items():
    c = city_acc.setdefault(o[:5], {'a': 0, 'eq': [0, 0]})
    c['a'] += acc['eqa']; c['eq'] = [s + v for s, v in zip(c['eq'], acc['eq'])]
for c, geom in munis:
    e = expo(geom)
    if c in city_acc and city_acc[c]['a']:
        eq = [round(v / city_acc[c]['a'], 1) for v in city_acc[c]['eq']]
    else:
        j = jsh.get('m' + c, {}); eq = [round(100 * num(j[a]), 1) if num(j.get(a)) is not None else None for a in ('T30_I60_PS', 'T30_I55_PS')]
    out['m'][c] = e + eq + expo(geom, EXTRA)
out['meta'] = {
    'labels': {'tsu': 'Tsunami inundation zone', 'tsu2': 'Tsunami 2 m+ deep', 'flood': 'River flood zone (max-scale rain)',
               'flood05': 'River flood 0.5 m+ (above floor level)', 'slide': 'Sediment-disaster warning zone',
               'slideRed': 'Special warning zone (red)', 'any': 'Any designated hazard zone',
               'eq60': 'Chance of JMA 6-lower+ shaking in 30 yrs', 'eq55': 'Chance of JMA 5-upper+ shaking in 30 yrs',
               'collapse': 'House-collapse flood zone, either type (家屋倒壊等氾濫想定区域)',
               'collapseFlow': 'House-collapse zone: flood flow (氾濫流)', 'collapseErosion': 'House-collapse zone: bank erosion (河岸侵食)',
               'flood3': 'River flood 3 m+ (second floor reached)', 'floodPlan': 'River flood zone (planned-scale rain, 計画規模)',
               'dur12h': 'Flooded 12 h or longer (max-scale rain)', 'dur1d': 'Flooded 1 day or longer',
               'dur3d': 'Flooded 3 days or longer', 'dur1w': 'Flooded 1 week or longer'},
    'classes': {'flood': {1: '<0.5 m', 2: '0.5-3 m', 3: '3 m+'}, 'collapse': {1: '氾濫流 flood flow', 2: '河岸侵食 bank erosion'},
                'duration': {1: '<12 h', 2: '12-24 h', 3: '1-3 days', 4: '3-7 days', 5: '1-2 weeks', 6: '2-4 weeks', 7: '4 weeks+'},
                'floodplan': {1: '<0.5 m', 2: '0.5-3 m', 3: '3 m+'}},
    'sources': {'flood': 'A31a-25 (2025 edition) prefecture 14 + Kanto bureau 83 national rivers, max-scale rain',
                'slide': 'A33-25 (2025 edition), designated zones', 'tsu': 'A40-20', 'eq': 'J-SHIS Y2024'}}
json.dump(out, open(os.path.join(DATA, 'hazard.json'), 'w'), separators=(',', ':'))

# ---- display layers (clipped to the Shonan view, simplified) ----
def layer(name, classes, tol):
    feats = []
    for cls, geom in classes.items():
        if isinstance(geom, list): geom = union(geom)
        geom = shapely.intersection(geom, VIEW).simplify(tol, preserve_topology=True)
        for p in explode(geom):
            if p.area < tol * tol * 4: continue
            gj = mapping(p)
            gj = {'type': 'Polygon', 'coordinates': [[[round(x, 5), round(y, 5)] for x, y in r] for r in gj['coordinates']]}
            feats.append({'type': 'Feature', 'properties': {'d': cls}, 'geometry': gj})
    json.dump({'type': 'FeatureCollection', 'features': feats}, open(os.path.join(ROOT, 'build', 'tmp', f'hz_{name}.json'), 'w'), separators=(',', ':'))
    log(name, len(feats), os.path.getsize(os.path.join(ROOT, 'build', 'tmp', f'hz_{name}.json')) // 1024, 'KB')

layer('tsunami', tsu_disp, 0.00008)
layer('flood', {1: fl_low, 2: fl_mid, 3: fl_deep}, 0.00008)
layer('slide', {1: shapely.difference(zones['slide'], zones['slideRed']), 2: zones['slideRed']}, 0.00006)
layer('duration', dur_band, 0.00008)
layer('collapse', {1: zones['collapseFlow'], 2: shapely.difference(zones['collapseErosion'], zones['collapseFlow'])}, 0.00004)
pl05 = union([g for d, g in plan if d >= 2]); pl3 = union([g for d, g in plan if d >= 3])
layer('floodplan', {1: shapely.difference(zones['floodPlan'], pl05), 2: shapely.difference(pl05, pl3), 3: pl3}, 0.00008)
log('done')
