"""Hazard-zone exposure for one prefecture (share of each chome's land inside each assumed zone).
Usage: python3 hazard_nat.py <pp> [...]   Run after build_pref.py <pp>; rewrites web/h/<pp>.json.

Same method and keys as ../build/hazard.py (the Shonan build), per prefecture:
  A40 tsunami (newest edition for the prefecture), A31a-25 flood (prefecture files _10 and _20, plus the MLIT
  regional-bureau file for national rivers, members kept where they touch the prefecture), A33-25 sediment-disaster
  zones (designated only: A33_002 1 and 2). Every zone is unioned before measuring, so overlaps count once.
Chome exposure is measured on the chome polygons; neighbourhood and municipality values are land-area-weighted means
of their chome. J-SHIS values come from the existing web/h/<pp>.json. Display tiles are not built: the page uses
the live GSI hazard-map tiles. Raw downloads stay in raw/hazard (never deployed).
"""
import glob, json, os, re, sys, time, zipfile
import shapely, shapely.prepared
from shapely.geometry import shape, Polygon
from shapely.strtree import STRtree

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)
HZ = os.path.join(HERE, 'raw', 'hazard')
WEB = os.path.join(HERE, 'web')
KEYS = ['tsu', 'tsu2', 'flood', 'flood05', 'slide', 'slideRed', 'any']
EXTRA = ['collapse', 'collapseFlow', 'collapseErosion', 'flood3', 'floodPlan', 'dur12h', 'dur1d', 'dur3d', 'dur1w']
BUREAU = {'13': ['83'], '14': ['83'], '11': ['83'], '12': ['83'], '08': ['83'], '09': ['83'], '10': ['83'], '19': ['83'],
          '26': ['86'], '27': ['86'], '28': ['86'], '29': ['86'], '25': ['86'], '30': ['86'], '24': ['85', '86'],
          '20': ['84', '85'], '21': ['85'], '22': ['85'], '23': ['85'], '15': ['84'], '16': ['84'], '17': ['84'], '18': ['86', '84'],
          '01': ['81'], '02': ['82'], '03': ['82'], '04': ['82'], '05': ['82'], '06': ['82'], '07': ['82'],
          '31': ['87'], '32': ['87'], '33': ['87'], '34': ['87'], '35': ['87'], '36': ['88'], '37': ['88'], '38': ['88'], '39': ['88'],
          '40': ['89'], '41': ['89'], '42': ['89'], '43': ['89'], '44': ['89'], '45': ['89'], '46': ['89'], '47': []}


def extract(zpath):
    """Unzip a KSJ archive whose member names are cp932 with Windows separators into x_<name>/ with real folders."""
    dest = os.path.join(HZ, 'x_' + os.path.basename(zpath)[:-4])
    if os.path.isdir(dest) and os.listdir(dest): return dest
    with zipfile.ZipFile(zpath) as z:
        for info in z.infolist():
            name = info.filename if info.flag_bits & 0x800 else info.filename.encode('cp437').decode('cp932', 'replace')
            name = name.replace('\\', '/')
            if name.endswith('/'): continue
            if not re.search(r'\.(geojson|shp|shx|dbf|prj)$', name): continue
            if re.search(r'A31a', name) and not re.search(r'(^|/)(10|20|30|41|42)_', name): continue
            out = os.path.join(dest, name)
            os.makedirs(os.path.dirname(out), exist_ok=True)
            with z.open(info) as src, open(out, 'wb') as dst: dst.write(src.read())
    return dest


def explode(g):
    if g is None or g.is_empty: return []
    if isinstance(g, Polygon): return [g]
    return [q for p in getattr(g, 'geoms', []) for q in explode(p)]


def run(PP):
    t0 = time.time()
    log = lambda *a: print(f'[{PP} {time.time() - t0:6.0f}s]', *a, file=sys.stderr, flush=True)

    def union(geoms):
        log('  union of', len(geoms))
        return shapely.union_all(shapely.make_valid(shapely.set_precision(geoms, 1e-7))) if len(geoms) else Polygon()

    munis = json.load(open(os.path.join(HERE, 'work', PP, 'muni.json')))['features']
    outline = shapely.union_all([shape(f['geometry']).buffer(0) for f in munis]).buffer(0.005)
    OUT_P = shapely.prepared.prep(outline)

    def files(pattern_dirs, sub):
        out = []
        for d in pattern_dirs:
            out += [p for p in glob.glob(os.path.join(d, '**', '*.geojson'), recursive=True) if re.search(r'(^|/)' + sub, p)]
        return sorted(out)

    def load(paths, prop, clip=False, keep=None):
        n = 0
        for fn in paths:
            for f in json.load(open(fn))['features']:
                if not f['geometry']: continue
                p = f['properties']
                if keep and not keep(p): continue
                g = shape(f['geometry'])
                if clip and not OUT_P.intersects(g): continue
                n += 1
                yield (int(p.get(prop) or 0) if prop else p, shapely.make_valid(g))
        log('  ', len(paths), 'files', n, 'polygons', prop or '')

    CHUNK = 100000

    def zunion(items, preds):
        """Union of the polygons whose value passes each predicate, in chunks of CHUNK so memory stays low
        (Hokkaido's flood layer alone is 2.4 million polygons). Same result as one union of the whole list."""
        buf = {k: [] for k in preds}; part = {k: [] for k in preds}; n = 0

        def flush(k):
            if buf[k]: part[k].append(union(buf[k])); buf[k] = []
        for v, g in items:
            n += 1
            for k, ok in preds.items():
                if ok(v):
                    buf[k].append(g)
                    if len(buf[k]) >= CHUNK: flush(k)
        for k in preds: flush(k)
        return {k: (part[k][0] if len(part[k]) == 1 else shapely.union_all(part[k]) if part[k] else Polygon()) for k in preds}

    # ---- sources ----
    pdirs = [extract(z) for z in sorted(glob.glob(os.path.join(HZ, f'A31a-25_{PP}_*_GEOJSON.zip')))]
    pdirs += [d for d in glob.glob(os.path.join(HZ, f'x_A31a-25_{PP}_*_GEOJSON')) if d not in pdirs]
    if PP == '14': pdirs += [d for d in (os.path.join(PROJ, 'raw', 'hazard', 'A31a-25_14_10'), os.path.join(PROJ, 'raw', 'hazard', 'A31a-25_14_20')) if os.path.isdir(d)]
    bdirs = []
    for b in BUREAU.get(PP, []):
        z = glob.glob(os.path.join(HZ, f'A31a-25_{b}_10_GEOJSON.zip')) + glob.glob(os.path.join(PROJ, 'raw', 'dl', f'A31a-25_{b}_10_GEOJSON.zip'))
        if z: bdirs.append(extract(z[0]))
        else: log('  WARNING no bureau file', b)
    a40 = sorted(glob.glob(os.path.join(HZ, f'A40-*_{PP}_GML.zip')))
    adirs = [extract(a40[-1])] if a40 else []
    # Kanagawa's own build keeps unpacked copies in ../raw/hazard; used only when the zip was not fetched here
    if PP == '14' and not adirs and os.path.isdir(os.path.join(PROJ, 'raw', 'hazard', 'A40-20_14_GML')): adirs = [os.path.join(PROJ, 'raw', 'hazard', 'A40-20_14_GML')]
    a33 = glob.glob(os.path.join(HZ, f'A33-25_{PP}_GEOJSON.zip'))
    sdirs = [extract(a33[0])] if a33 else ([os.path.join(PROJ, 'raw', 'hazard', 'A33-25_14')] if PP == '14' else [])
    src = {'tsunami': [os.path.basename(d) for d in adirs], 'flood_pref': [os.path.basename(d) for d in pdirs],
           'flood_bureau': [os.path.basename(d) for d in bdirs], 'sediment': [os.path.basename(d) for d in sdirs]}
    log('sources', src)
    if not pdirs or not sdirs: raise SystemExit(f'{PP}: missing flood or sediment source')

    zones = {}
    # tsunami (A40_003 = depth class text, e.g. "2.0m以上5.0m未満")
    def tsu_lo(s):
        m = re.match(r'([\d.]+)m以上', s or ''); return float(m.group(1)) if m else 0
    ntp = [0]

    def tsunami():
        for d in adirs:
            gj = glob.glob(os.path.join(d, '**', '*.geojson'), recursive=True)
            for fn in gj:
                for f in json.load(open(fn))['features']:
                    if f['geometry']: ntp[0] += 1; yield (tsu_lo(f['properties'].get('A40_003')), shapely.make_valid(shape(f['geometry'])))
            if not gj:
                import shapefile
                for fn in glob.glob(os.path.join(d, '**', '*.shp'), recursive=True):
                    r = shapefile.Reader(fn, encoding='cp932'); names = [x[0] for x in r.fields[1:]]
                    for sr in r.iterShapeRecords():
                        if sr.shape.points: ntp[0] += 1; yield (tsu_lo(dict(zip(names, sr.record)).get('A40_003')), shapely.make_valid(shape(sr.shape.__geo_interface__)))
    zones.update(zunion(tsunami(), {'tsu': lambda d: True, 'tsu2': lambda d: d >= 2}))
    log('tsunami polygons', ntp[0], '(none: landlocked or not distributed)' if not ntp[0] else '')

    # sediment: designated zones only
    sp = load([f for f in files(sdirs, '') if 'Polygon' in os.path.basename(f)], 'A33_002', keep=lambda p: p.get('A33_002') in (1, 2))
    zones.update(zunion(sp, {'slide': lambda z: True, 'slideRed': lambda z: z == 2}))

    # flood: prefecture + national rivers
    def a31(sub, prop):
        yield from load(files(pdirs, sub), prop, clip=True)
        yield from load(files(bdirs, sub), prop, clip=True)
    anyv = lambda d: True
    zones.update(zunion(a31('20_', 'A31a_205'), {'flood': anyv, 'flood05': lambda d: d >= 2, 'flood3': lambda d: d >= 3}))
    zones['collapseFlow'] = zunion(a31('41_', 'A31a_405'), {'x': anyv})['x']
    zones['collapseErosion'] = zunion(a31('42_', 'A31a_405'), {'x': anyv})['x']
    zones['collapse'] = union([zones['collapseFlow'], zones['collapseErosion']])
    zones['floodPlan'] = zunion(a31('10_', 'A31a_105'), {'x': anyv})['x']
    zones.update(zunion(a31('30_', 'A31a_305'), {key: (lambda k: lambda d: d >= k)(k) for key, k in (('dur12h', 2), ('dur1d', 3), ('dur3d', 4), ('dur1w', 5))}))
    zones['any'] = union([zones['tsu'], zones['slide'], zones['flood']])

    trees = {}
    for k, z in zones.items():
        parts = [p for p in explode(z) if not p.is_empty]
        trees[k] = (parts, STRtree(parts))

    def frac(k, geom):
        parts, tree = trees[k]; a = geom.area
        if not a or not parts: return 0.0
        return min(1.0, sum(parts[i].intersection(geom).area for i in tree.query(geom, predicate='intersects')) / a)

    old = json.load(open(os.path.join(WEB, 'h', f'{PP}.json')))
    if not old.get('eqOnly'):
        eqk = {k: v[7:9] for k, v in old['k'].items()}; eqo = {k: v[7:9] for k, v in old['o'].items()}; eqm = {k: v[7:9] for k, v in old['m'].items()}
    else:
        eqk, eqo, eqm = old['k'], old['o'], old['m']
    out = {'keys': KEYS + ['eq60', 'eq55'] + EXTRA, 'k': {}, 'o': {}, 'm': {}, 'src': src}
    chome = json.load(open(os.path.join(HERE, 'work', PP, 'chome_full.json')))['features']
    log('exposure:', len(chome), 'chome')
    acc = {}
    for i, f in enumerate(chome):
        p = f['properties']; g = shape(f['geometry']).buffer(0)
        e = [round(100 * frac(k, g), 1) for k in KEYS]; x = [round(100 * frac(k, g), 1) for k in EXTRA]
        out['k'][p['k']] = e + (eqk.get(p['k']) or [None, None]) + x
        a = p.get('area') or g.area * 1e4
        for key in (('o', p['o']), ('m', p['c'])):
            s = acc.setdefault(key, {'a': 0, 'v': [0] * (len(KEYS) + len(EXTRA))})
            s['a'] += a; s['v'] = [u + v * a for u, v in zip(s['v'], e + x)]
        if i and i % 2000 == 0: log('  ', i)
    for (lvl, key), s in acc.items():
        v = [round(u / s['a'], 1) for u in s['v']] if s['a'] else [None] * (len(KEYS) + len(EXTRA))
        eq = (eqo if lvl == 'o' else eqm).get(key) or [None, None]
        out[lvl][key] = v[:len(KEYS)] + eq + v[len(KEYS):]
    json.dump(out, open(os.path.join(WEB, 'h', f'{PP}.json'), 'w'), separators=(',', ':'))
    log('done', os.path.getsize(os.path.join(WEB, 'h', f'{PP}.json')) // 1024, 'KB')


if __name__ == '__main__':
    if sys.argv[1:2] == ['--bureaus']:  # MLIT bureau files a prefecture needs (used by the national workflow)
        print(' '.join(BUREAU.get(sys.argv[2].zfill(2), []))); sys.exit()
    for pp in sys.argv[1:]: run(pp.zfill(2))
