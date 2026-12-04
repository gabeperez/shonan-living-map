"""Generalised hazard build for one prefecture (prototype). Usage: python3 hazard_pref.py <pp>
Run after build_pref.py <pp>. Same method as ../build/hazard.py + ../build/hz_split.py, per prefecture:

  out/<pp>/hazard.json            % of each chome / oaza / municipality inside each hazard zone
  out/<pp>/hz/<kind>_<city>.json  simplified display polygons per municipality (tsunami, flood, slide)

Inputs (./fetch_sources.sh hazard <pp>, then unzip with the cp932-aware helper into raw/hazard/x_<zip name>/):
  A40-<yy>_<pp>  tsunami inundation (shapefile or GeoJSON; A40_003 = depth class text)
  A31a-25_<pp>_10/_20 GeoJSON, folder 20_想定最大規模 (A31a_205 = depth rank). National rivers live in the
                 MLIT bureau files (81-89) and must be clipped to the prefecture; not done in this prototype.
  A33-25_<pp>    sediment-disaster zones (A33_002: 1 = warning, 2 = special warning)
J-SHIS values are already on the chome/municipality records from build_pref.py.
"""
import glob, json, os, re, sys, time
import shapely, shapefile
from shapely.geometry import shape, mapping, Polygon, box
from shapely.strtree import STRtree

HERE = os.path.dirname(os.path.abspath(__file__))
PP = sys.argv[1].zfill(2)
OUT = os.path.join(HERE, 'out', PP); HZ = os.path.join(HERE, 'raw', 'hazard')
os.makedirs(os.path.join(OUT, 'hz'), exist_ok=True)
t0 = time.time()
log = lambda *a: print(f'[{time.time() - t0:6.1f}s]', *a, file=sys.stderr, flush=True)

def explode(g):
    if g is None or g.is_empty: return []
    if isinstance(g, Polygon): return [g]
    return [q for p in getattr(g, 'geoms', []) for q in explode(p)]

def union(geoms):
    log('  union of', len(geoms))
    return shapely.union_all(shapely.make_valid(shapely.set_precision(geoms, 1e-7))) if len(geoms) else Polygon()

def features(pattern):
    for p in sorted(glob.glob(os.path.join(HZ, pattern), recursive=True)):
        if p.endswith('.shp'):
            r = shapefile.Reader(p, encoding='cp932'); names = [f[0] for f in r.fields[1:]]
            for sr in r.iterShapeRecords():
                if sr.shape.points: yield dict(zip(names, sr.record)), shape(sr.shape.__geo_interface__)
        else:
            for f in json.load(open(p))['features']:
                if f['geometry']: yield f['properties'], shape(f['geometry'])

zones, disp = {}, {}
# tsunami
def tsu_lo(s):
    m = re.match(r'([\d.]+)m以上', s or ''); return float(m.group(1)) if m else 0
tp = [(tsu_lo(p.get('A40_003')), g) for p, g in features(f'x_A40-*_{PP}_*/**/*.shp')] or \
     [(tsu_lo(p.get('A40_003')), g) for p, g in features(f'x_A40-*_{PP}_*/**/*.geojson')]
log('tsunami polygons', len(tp))
zones['tsu'] = union([g for _, g in tp]); zones['tsu2'] = union([g for d, g in tp if d >= 2])
disp['tsunami'] = {1: [g for d, g in tp if d < 1], 2: [g for d, g in tp if 1 <= d < 3], 3: [g for d, g in tp if 3 <= d < 5], 4: [g for d, g in tp if d >= 5]}
# flood, maximum-scale rainfall
fp = [(int(p.get('A31a_205') or 0), g) for p, g in features(f'x_A31a-25_{PP}_*_GEOJSON/20_*')]
log('flood polygons', len(fp))
zones['flood'] = union([g for _, g in fp]); zones['flood05'] = union([g for d, g in fp if d >= 2])
deep = union([g for d, g in fp if d >= 3])
disp['flood'] = {1: shapely.difference(zones['flood'], zones['flood05']), 2: shapely.difference(zones['flood05'], deep), 3: deep}
# sediment
sp = [(p.get('A33_002'), g) for p, g in features(f'x_A33-25_{PP}_GEOJSON/*Polygon.geojson')]
log('sediment polygons', len(sp))
zones['slide'] = union([g for _, g in sp]); zones['slideRed'] = union([g for z, g in sp if z == 2])
disp['slide'] = {1: shapely.difference(zones['slide'], zones['slideRed']), 2: zones['slideRed']}
zones['any'] = union([zones['tsu'], zones['slide'], zones['flood']])

trees = {k: (lambda parts: (parts, STRtree(parts)))([p for p in explode(z)]) for k, z in zones.items()}
KEYS = ['tsu', 'tsu2', 'flood', 'flood05', 'slide', 'slideRed', 'any']
def expo(geom):
    a = geom.area; r = []
    for k in KEYS:
        parts, tree = trees[k]
        r.append(round(100 * min(1.0, sum(parts[i].intersection(geom).area for i in tree.query(geom, predicate='intersects')) / a), 1) if a and parts else 0.0)
    return r

out = {'keys': KEYS, 'k': {}, 'o': {}, 'm': {}}
log('exposure: chome')
for fn in glob.glob(os.path.join(OUT, 'chome', '*.json')):
    for f in json.load(open(fn))['features']:
        out['k'][f['properties']['k']] = expo(shape(f['geometry']).buffer(0))
log('exposure: oaza')
for fn in glob.glob(os.path.join(OUT, 'oaza', '*.json')):
    for f in json.load(open(fn))['features']:
        out['o'][f['properties']['o']] = expo(shape(f['geometry']).buffer(0))
log('exposure: municipalities')
munis = {f['properties']['c']: shape(f['geometry']).buffer(0) for f in json.load(open(os.path.join(OUT, 'pref.json')))['features']}
for c, g in munis.items(): out['m'][c] = expo(g)
json.dump(out, open(os.path.join(OUT, 'hazard.json'), 'w'), separators=(',', ':'))

_K = float(os.environ.get('HZ_TOL_X', '1'))  # 1 = the Shonan build's tolerances
TOL = {'tsunami': 0.00008 * _K, 'flood': 0.00008 * _K, 'slide': 0.00006 * _K}
sizes = {}
for kind, classes in disp.items():
    classes = {c: (union(g) if isinstance(g, list) else g) for c, g in classes.items()}
    for c, mg in munis.items():
        clip = box(*mg.buffer(0.004).bounds); feats = []
        for cls, geom in classes.items():
            g = shapely.intersection(geom, clip).simplify(TOL[kind], preserve_topology=True)
            for p in explode(g):
                if p.area < TOL[kind] ** 2 * 4: continue
                gj = mapping(p)
                feats.append({'type': 'Feature', 'properties': {'d': cls}, 'geometry': {'type': 'Polygon',
                              'coordinates': [[[round(x, 5), round(y, 5)] for x, y in r] for r in gj['coordinates']]}})
        if not feats: continue
        fn = os.path.join(OUT, 'hz', f'{kind}_{c}.json')
        json.dump({'type': 'FeatureCollection', 'features': feats}, open(fn, 'w'), separators=(',', ':'))
        sizes.setdefault(kind, []).append(os.path.getsize(fn))
rep = {k: {'files': len(v), 'total_kb': sum(v) // 1024, 'max_kb': max(v) // 1024} for k, v in sizes.items()}
rep['hazard_json_kb'] = os.path.getsize(os.path.join(OUT, 'hazard.json')) // 1024
rep['seconds'] = round(time.time() - t0, 1)
json.dump(rep, open(os.path.join(OUT, 'hazard_sizes.json'), 'w'))
log(json.dumps(rep))
