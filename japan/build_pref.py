"""Per-prefecture build for the nationwide map. Usage: python3 build_pref.py <prefcode 01..47> [...]

Writes the files the national page loads on demand (japan/web/, copied into the Worker's assets by cf/build.mjs):

  web/p/<pp>.json     municipalities (wards for designated cities) at 120 m, with resident register 2014-2026 (MIC),
                      ISA Dec 2025 nationality x status, 2020 and 2025 Census totals; plus framing (home/jump)
  web/c/<code>.json   one TopoJSON per municipality: chome polygons (2020 outlines) with 2020 and 2025 Census
                      counts, and an `oaza` table (neighbourhood figures); neighbourhood outlines are merged in the browser
  web/a/<pp>.json     address search index (same layout as site/data/addr.json)
  web/h/<pp>.json     J-SHIS earthquake values per chome / oaza / municipality (hazard_nat.py adds zone exposure)
  work/<pp>/          intermediates for hazard_nat.py and build_national.py (not deployed)

Inputs (fetch_sources.sh):
  raw/census/<pp>.csv           2020 Census small-area Table 2 (cp932)
  raw/census2025/<pp>.csv       2025 Census small-area Table 2 (cp932, published 2026-12-01)
  raw/bound/<pp>/*.shp          2020 Census small-area boundaries
  raw/n03_26/<pp>/*.geojson     MLIT N03 administrative boundaries, 1 Jan 2026
  raw/jshis/P-Y2024-MAP-AVR-TTL_MTTL.zip  J-SHIS 2024, all-Japan 250 m mesh CSV (streamed)
  out/national/mic.json         MIC resident register by municipality 2014-2026 (build_mic.py)
  ../raw/isa/extracted/000040472266_all.csv  ISA 31 Dec 2025, municipality x nationality x status
                                (../build/isa_extract.py with prefecture "" on the Power Pivot workbook)
  ../raw/post/latest.csv        geolonia japanese-addresses (MIT)

Python 3 + shapely 2 + pyshp; mapshaper 0.6.121 (npx).
"""
import csv, glob, io, json, os, re, subprocess, sys, time, zipfile
import shapefile
from shapely.geometry import shape, Point
from shapely.strtree import STRtree

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)
RAW = os.path.join(HERE, 'raw')
WEB = os.path.join(HERE, 'web')
log = lambda *a: print(*a, file=sys.stderr, flush=True)
sys.path.insert(0, os.path.join(PROJ, 'build'))

NO_DATA = {'01695', '01696', '01697', '01698', '01699', '01700'}  # Northern Territories: no Japanese statistics
REGION = {'01': 'Asia', '02': 'Europe', '03': 'Africa', '04': 'North America', '05': 'South America', '06': 'Oceania', '07': 'Stateless'}

# residence status groups and English names: the same tables the Kanagawa build uses
from isa_tables import GROUPS, ST2G, STATUS_EN, NAT_EN  # noqa: E402


def num(v):
    if v in (None, '', '-', 'X', '…', '***'): return 0
    try: return int(float(str(v).replace(',', '')))
    except ValueError: return 0


num25 = lambda v: None if v in ('X', '-', '', None) else int(v)


def ms(*args):
    subprocess.run(['npx', '-y', 'mapshaper@0.6.121', '-quiet'] + list(args), check=True)


def dump(obj, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    json.dump(obj, open(path, 'w'), ensure_ascii=False, separators=(',', ':'))


def mesh250(lon, lat):
    """JIS X 0410 250 m mesh code as used by J-SHIS (checked against the J-SHIS point API on 1,120 Kanagawa chome)."""
    y = lat * 1.5; x = lon - 100
    p, u = int(y), int(x); y = (y - p) * 8; x = (x - u) * 8
    q, v = int(y), int(x); y = (y - q) * 10; x = (x - v) * 10
    r, w = int(y), int(x); y -= r; x -= w
    s = 1 + (y >= .5) * 2 + (x >= .5); y = (y * 2) % 1; x = (x * 2) % 1
    t = 1 + (y >= .5) * 2 + (x >= .5)
    return f'{p:02d}{u:02d}{q}{v}{r}{w}{s}{t}'


MIC = json.load(open(os.path.join(HERE, 'out', 'national', 'mic.json')))
ISA_ROWS = None


def isa_rows():
    global ISA_ROWS
    if ISA_ROWS is None:
        ISA_ROWS = {}
        for r in csv.DictReader(open(os.path.join(PROJ, 'raw', 'isa', 'extracted', '000040472266_all.csv'), encoding='utf-8')):
            ISA_ROWS.setdefault(r['市区町村コード'][:2], []).append((r['市区町村コード'], r['国籍・地域'], r['在留資格'], int(r['在留外国人数'])))
    return ISA_ROWS


def load_isa(pp):
    isa = {}
    for code, natraw, straw, n in isa_rows().get(pp, []):
        # a few hundred rows nationwide carry '-' for both (not stated); they count in the total only
        reg, nat = (natraw.split('：', 1)[0][:2], natraw.split('：', 1)[1]) if '：' in natraw else ('', '不詳')
        st = straw.split('：', 1)[1] if '：' in straw else '不詳'
        d = isa.setdefault(code, {'nat': {}, 'st': {}, 'grp': {}, 'reg': {}, 'x': {}, 'total': 0, 'natreg': {}})
        d['total'] += n
        d['nat'][nat] = d['nat'].get(nat, 0) + n
        d['st'][st] = d['st'].get(st, 0) + n
        g = ST2G.get(st, 'other'); d['grp'][g] = d['grp'].get(g, 0) + n
        rg = REGION.get(reg, 'Other'); d['reg'][rg] = d['reg'].get(rg, 0) + n
        d['x'].setdefault(nat, {}); d['x'][nat][g] = d['x'][nat].get(g, 0) + n
        d['natreg'][nat] = rg
    return isa


def isa_summary(d):
    if not d: return None
    nats = sorted(d['nat'].items(), key=lambda kv: -kv[1])
    return {'total': d['total'],
            'nat': [[NAT_EN.get(n, n), v, d['natreg'][n], n] for n, v in nats if v > 0][:30],
            'grp': {g: d['grp'].get(g, 0) for g, _, _ in GROUPS},
            'st': sorted([[STATUS_EN.get(s, s), v, ST2G.get(s, 'other')] for s, v in d['st'].items() if v > 0], key=lambda r: -r[1])[:20],
            'reg': d['reg'],
            'x': {NAT_EN.get(n, n): {g: v for g, v in d['x'][n].items() if v} for n, _ in nats[:8]}}


def mic_props(c):
    s = MIC['m'].get(c)
    if not s: return {}
    ys = MIC['years']
    return {'pop': s[-1][0], 'for': s[-1][1], 'trend': {str(y): v[1] for y, v in zip(ys, s) if v},
            'tot': {str(y): v[0] for y, v in zip(ys, s) if v}}


KIND = {'SHI': '', 'KU': ' Ward', 'MACHI': ' (Town)', 'CHO': ' (Town)', 'MURA': ' (Village)', 'SON': ' (Village)'}
EN_OVERRIDE = {'22138': 'HAMAMATSU SHI CHUO KU', '22139': 'HAMAMATSU SHI HAMANA KU', '22140': 'HAMAMATSU SHI TENRYU KU'}


def build(PP):
    t0 = time.time()
    WORK = os.path.join(HERE, 'work', PP)
    os.makedirs(WORK, exist_ok=True)
    T = lambda n: os.path.join(WORK, n)

    # ---------------- municipalities (N03, 1 Jan 2026) ----------------
    n03p = sorted(glob.glob(os.path.join(RAW, 'n03_26', PP, f'N03-*_{PP}.geojson')))
    n03 = json.load(open(n03p[-1]))
    munis = {}
    for f in n03['features']:
        p = f['properties']; c = p['N03_007']
        if not c: continue
        munis.setdefault(c, {'pref': p['N03_001'], 'gun': p.get('N03_003') or '', 'city': p.get('N03_004') or '', 'ward': p.get('N03_005') or ''})
    unassigned = sorted(c for c, m in munis.items() if m['city'] in ('所属未定地', '') or c.endswith('000'))
    dump({'type': 'FeatureCollection', 'features': [
        {'type': 'Feature', 'properties': {'c': f['properties']['N03_007']}, 'geometry': f['geometry']}
        for f in n03['features'] if f['properties']['N03_007']]}, T('muni_raw.json'))
    del n03

    # ---------------- census 2020 small area, Table 2 ----------------
    rows = list(csv.reader(open(os.path.join(RAW, 'census', f'{PP}.csv'), encoding='cp932')))
    rows = rows[next(i for i, r in enumerate(rows) if '市区町村コード' in r) + 1:]
    census_city, oaza_stats, leaf = {}, {}, {}
    for x in rows:
        if len(x) < 16 or not x[1].isdigit(): continue
        city, code, lvl = x[1], x[2], x[3]
        rec = {'pop': num(x[11]), 'for': num(x[14]), 'hh': num(x[15]), 'hidden': x[4] == '秘匿地域',
               'into': x[5], 'merged': x[6], 'oaza': x[9], 'chome': x[10]}
        if lvl == '1': census_city[city] = rec
        if lvl in ('2', '3'): oaza_stats[city + code] = rec
        if lvl in ('2', '4'): leaf[city + code.ljust(6, '0')] = rec

    # ---------------- census 2025 small area, Table 2 (joined onto the 2020 outlines) ----------------
    r25 = list(csv.reader(open(os.path.join(RAW, 'census2025', f'{PP}.csv'), encoding='cp932')))
    r25 = r25[next(i for i, r in enumerate(r25) if '市区町村コード' in r) + 1:]
    leaf25, oaza25, city25 = {}, {}, {}
    for x in r25:
        if len(x) < 22 or not x[1].isdigit(): continue
        city, code, lvl = x[1], x[2], x[3]
        rec = {'pop': num25(x[12]), 'jp': num25(x[15]), 'for': num25(x[18]), 'hh': num25(x[21]), 'hidden': x[4] == '秘匿地域',
               'into': x[5], 'merged': x[6], 'oaza': x[10] if x[10] != '-' else '', 'chome': x[11] if x[11] != '-' else ''}
        if lvl == '1': city25[city] = rec
        if lvl in ('2', '3'): oaza25[city + code] = rec
        if lvl in ('2', '4'): leaf25[city + code.ljust(6, '0')] = rec

    def resolve(key, lf):
        """The Census folds tiny areas into a neighbour; returns (record or None, keys sharing that figure)."""
        rec = lf.get(key)
        if not rec: return None, [key]
        city = key[:5]
        if rec['hidden']:
            tgt = city + rec['into'].ljust(6, '0')
            t = lf.get(tgt)
            if not t: return None, [key]
            return t, [tgt] + [city + m.ljust(6, '0') for m in t['merged'].split(',') if m]
        return rec, [key] + [city + m.ljust(6, '0') for m in rec['merged'].split(',') if m]

    # ---------------- ISA, 31 Dec 2025 ----------------
    isa = load_isa(PP)

    # ---------------- small-area boundaries ----------------
    feats, areas, water = [], {}, 0
    for shp in sorted(glob.glob(os.path.join(RAW, 'bound', PP, '**', '*.shp'), recursive=True)):
        rd = shapefile.Reader(shp, encoding='cp932')
        for sr in rd.iterShapeRecords():
            rec = sr.record.as_dict()
            if rec.get('HCODE') == 8154: water += 1; continue
            if not sr.shape.points: continue
            key = str(rec['PREF']).zfill(2) + str(rec['CITY']).zfill(3) + str(rec['S_AREA']).zfill(6)
            areas[key] = areas.get(key, 0) + (rec.get('AREA') or 0)
            feats.append({'type': 'Feature', 'properties': {'k': key}, 'geometry': sr.shape.__geo_interface__})
    dump({'type': 'FeatureCollection', 'features': feats}, T('chome_raw.json'))
    del feats

    ms('-i', T('muni_raw.json'), '-dissolve', 'c', '-simplify', 'interval=120', 'keep-shapes', '-o', 'precision=0.0001', T('muni.json'))
    ms('-i', T('chome_raw.json'), '-dissolve', 'k', '-simplify', 'interval=20', 'keep-shapes', '-o', 'precision=0.00001', T('chome.json'))
    log(PP, 'mapshaper', round(time.time() - t0, 1), 's')

    chome = json.load(open(T('chome.json')))
    muni = json.load(open(T('muni.json')))
    cpt = {f['properties']['k']: shape(f['geometry']).representative_point() for f in chome['features']}
    mpt = {f['properties']['c']: shape(f['geometry']).representative_point() for f in muni['features']}

    # 2020 codes that no longer exist (Hamamatsu's 7 wards became 3 in 2024, Tokyo Bay 13199 ...) are re-homed to
    # the current municipality containing the area's representative point.
    mg = [(f['properties']['c'], shape(f['geometry']).buffer(0)) for f in muni['features']]
    mtree = STRtree([g for _, g in mg])

    def current_code(code, pt):
        if code in munis and code not in unassigned: return code
        hits = [mg[i][0] for i in mtree.query(pt, predicate='intersects') if mg[i][0] not in unassigned]
        if not hits:
            d = [(mg[i][1].distance(pt), mg[i][0]) for i in mtree.query(pt.buffer(0.05)) if mg[i][0] not in unassigned]
            hits = [min(d)[1]] if d else [None]
        return hits[0]

    cur = {k: current_code(k[:5], pt) for k, pt in cpt.items()}

    # ---------------- J-SHIS 2024 from the bulk 250 m mesh CSV ----------------
    want = {k: mesh250(p.x, p.y) for k, p in cpt.items()}
    mwant = {c: mesh250(p.x, p.y) for c, p in mpt.items()}
    need = set(want.values()) | set(mwant.values())
    first = {m[:4] for m in need}
    eq = {}
    jz = os.path.join(RAW, 'jshis', 'P-Y2024-MAP-AVR-TTL_MTTL.zip')
    split = os.path.join(RAW, 'jshis', 'split')
    if os.path.isdir(split):  # per-1st-mesh text files cut once from the bulk CSV (jshis_split.py)
        for m1 in first:
            p = os.path.join(split, m1 + '.csv')
            if not os.path.exists(p): continue
            for line in open(p):
                if line[:10] in need:
                    v = line.split(','); eq[line[:10]] = (round(100 * float(v[4]), 1), round(100 * float(v[3]), 1))
    else:
        with zipfile.ZipFile(jz) as z:
            for info in z.infolist():
                if not info.filename.endswith('.csv'): continue
                for line in io.TextIOWrapper(z.open(info), encoding='ascii'):
                    if line[0] != '#' and line[:10] in need:
                        v = line.split(','); eq[line[:10]] = (round(100 * float(v[4]), 1), round(100 * float(v[3]), 1))  # I60, I55
    log(PP, 'J-SHIS meshes', len(need), 'found', len(eq))

    # ---------------- names ----------------
    addr_rows, romaji, pref_ro = [], {}, ''
    with open(os.path.join(PROJ, 'raw', 'post', 'latest.csv'), encoding='utf-8') as fh:
        rd = csv.reader(fh); next(rd)
        for x in rd:
            if x[0] != PP: continue
            romaji[x[4]] = x[7]; pref_ro = x[3]
            addr_rows.append(x)

    def muni_name(c):
        m = munis.get(c, {})
        ja = (m.get('city', '') + m.get('ward', '')) or c
        r = EN_OVERRIDE.get(c) or romaji.get(c)
        if not r: return ja, None, None
        w = re.sub(r'^.* GUN ', '', r).split()
        out, i = [], 0
        while i < len(w):  # "SHIZUOKA SHI AOI KU" -> "Shizuoka Aoi Ward"; "TARAMA SON" -> "Tarama (Village)"
            if i + 1 < len(w) and w[i + 1] in KIND:
                out.append(w[i].title() + (KIND[w[i + 1]] if i + 2 >= len(w) else '')); i += 2
            else:
                out.append(w[i].title()); i += 1
        return ja, ' '.join(out), ' '.join(w)

    # ---------------- 2025 Census join: by code, then by unique name within the municipality ----------------
    name20 = {k: (leaf[k]['oaza'] + leaf[k]['chome']) for k in cpt if k in leaf}
    by_name25 = {}
    for k, r in leaf25.items():
        by_name25.setdefault((k[:5], r['oaza'] + r['chome']), []).append(k)
    by_name20 = {}
    for k, n in name20.items():
        by_name20.setdefault((cur[k], n), []).append(k)
    key25 = {}
    for k in cpt:
        if k in leaf25: key25[k] = k; continue
        n = name20.get(k)
        if not n: continue
        c25 = [x for x in by_name25.get((cur[k], n), []) if x not in cpt]
        if len(c25) == 1 and len(by_name20.get((cur[k], n), [])) == 1: key25[k] = c25[0]
    used25 = set(key25.values())
    by_code = sum(1 for k, v in key25.items() if k == v)

    # ---------------- assemble chome, per current municipality ----------------
    by_city = {}
    derived = {}
    oz_of = {}
    for f in chome['features']:
        k = f['properties']['k']; c = cur[k]
        rec, group = resolve(k, leaf)
        own = leaf.get(k, {})
        p = {'k': k, 'o': k[:9], 'ja': (own.get('oaza', '') + own.get('chome', '')) or '(unnamed)',
             'pop': rec['pop'] if rec else None, 'for': rec['for'] if rec else None, 'hh': rec['hh'] if rec else None,
             'area': round(areas.get(k, 0) / 1e6, 4), 'garea': round(sum(areas.get(g, 0) for g in group) / 1e6, 4),
             'grp': len(group) > 1,
             'gname': [leaf.get(g, {}).get('oaza', '') + leaf.get(g, {}).get('chome', '') for g in group] if len(group) > 1 else None}
        k5 = key25.get(k)
        r5, g5 = resolve(k5, leaf25) if k5 else (None, [])
        p.update({'pop25': r5['pop'] if r5 else None, 'jp25': r5['jp'] if r5 else None, 'for25': r5['for'] if r5 else None,
                  'hh25': r5['hh'] if r5 else None,
                  # group keys in 2020 numbering where they map back; the page names them from this file
                  'grp25': ([next((a for a, b in key25.items() if b == g), g) for g in g5] if r5 and len(g5) > 1 else None)})
        if k5 and k5 != k: p['k25'] = k5
        f['properties'] = {a: b for a, b in p.items() if b is not None and b is not False}
        if c != k[:5] and own and not own['hidden']:
            d = derived.setdefault(c, {'pop': 0, 'for': 0, 'hh': 0})
            for a in d: d[a] += own[a]
        f['properties']['c'] = c
        by_city.setdefault(c, []).append(f)
        oz_of.setdefault(c, set()).add(k[:9])

    # oaza figures (2020 + 2025), neighbourhood outlines are merged in the browser from the chome topology
    oz_area = {}
    for k, a in areas.items(): oz_area[k[:9]] = oz_area.get(k[:9], 0) + a
    oz25_name = {}
    for o, r in oaza25.items(): oz25_name.setdefault((o[:5], r['oaza']), []).append(o)
    # romaji per neighbourhood (for /<municipality>/<neighbourhood> links), from the address dataset
    oz_ro = {}
    for x in addr_rows:
        m = re.match(r'^(.*?)[一二三四五六七八九十]+丁目$', x[8])
        base = m.group(1) if m else x[8]
        ro = re.sub(r'\s*\d+$', '', x[10]).strip().lower()
        if ro: oz_ro.setdefault((x[4], base), ro)
    oaza_tab = {}
    for c, os_ in oz_of.items():
        t = oaza_tab.setdefault(c, {})
        for o in sorted(os_):
            rec = oaza_stats.get(o, {})
            r5 = oaza25.get(o)
            if r5 is None and rec.get('oaza'):
                cand = [x for x in oz25_name.get((c, rec['oaza']), []) if x not in oaza_stats]
                if len(cand) == 1: r5 = oaza25[cand[0]]
            p = {'ja': rec.get('oaza') or '(unnamed)', 'pop': rec.get('pop'), 'for': rec.get('for'), 'hh': rec.get('hh'),
                 'area': round(oz_area.get(o, 0) / 1e6, 4)}
            ro = oz_ro.get((c, rec.get('oaza'))) or oz_ro.get((o[:5], rec.get('oaza')))
            if ro: p['ro'] = re.sub(r'[^a-z0-9]+', '-', ro).strip('-')
            if r5: p.update({'pop25': r5['pop'], 'jp25': r5['jp'], 'for25': r5['for'], 'hh25': r5['hh']})
            t[o] = {a: b for a, b in p.items() if b is not None}

    # 2025 areas that could not be placed on a 2020 outline, per municipality (shown as a note, never drawn)
    unmatched = {}
    for k, r in leaf25.items():
        if k in used25 or r['hidden']: continue
        if r['pop'] is None and r['for'] is None: continue
        c = k[:5] if k[:5] in munis else None
        if c is None:
            c = next((cur[x] for x in cpt if x[:5] == k[:5]), k[:5])
        unmatched.setdefault(c, {})[k] = [r['oaza'] + r['chome'], r['pop'], r['for']]

    # per-municipality TopoJSON (mapshaper -split), then the oaza table is attached
    for c in list(by_city):
        if c not in munis: by_city.pop(c)
    dump({'type': 'FeatureCollection', 'features': [f for fs in by_city.values() for f in fs]}, T('chome_full.json'))
    cdir = os.path.join(WEB, 'c'); os.makedirs(cdir, exist_ok=True)
    tdir = T('topo'); os.makedirs(tdir, exist_ok=True)
    for fn in glob.glob(os.path.join(tdir, '*.json')): os.remove(fn)
    ms('-i', T('chome_full.json'), '-split', 'c', '-o', tdir + '/', 'format=topojson', 'singles', 'quantization=100000')
    for fn in glob.glob(os.path.join(tdir, '*.json')):
        c = os.path.basename(fn)[:-5]
        topo = json.load(open(fn))
        topo['objects'] = {'chome': topo['objects'][c]}
        topo['oaza'] = oaza_tab.get(c, {})
        if unmatched.get(c): topo['unmatched25'] = unmatched[c]
        dump(topo, os.path.join(cdir, f'{c}.json'))

    # ---------------- hazard file: J-SHIS values (zone exposure is added by hazard_nat.py) ----------------
    hz = {'eqOnly': True, 'k': {}, 'o': {}, 'm': {}}
    oacc, macc = {}, {}
    for f in chome['features']:
        p = f['properties']; v = eq.get(want[p['k']])
        if not v: continue
        hz['k'][p['k']] = list(v)
        a = p.get('area') or 0.0001
        for acc, key in ((oacc, p['o']), (macc, p['c'])):
            s = acc.setdefault(key, [0, 0, 0]); s[0] += v[0] * a; s[1] += v[1] * a; s[2] += a
    for acc, out in ((oacc, hz['o']), (macc, hz['m'])):
        for key, s in acc.items(): out[key] = [round(s[0] / s[2], 1), round(s[1] / s[2], 1)]
    for c, m in mwant.items():
        if c not in hz['m'] and c not in NO_DATA and c not in unassigned and m in eq: hz['m'][c] = list(eq[m])
    dump(hz, os.path.join(WEB, 'h', f'{PP}.json'))

    # ---------------- municipalities ----------------
    marea = {}
    for k, a in areas.items():
        c = cur.get(k) or (k[:5] if k[:5] in munis else None)
        if c: marea[c] = marea.get(c, 0) + a
    for f in muni['features']:
        c = f['properties']['c']
        ja, en, ro = muni_name(c)
        m = munis.get(c, {})
        p = {'c': c, 'ja': ja, 'en': en or ja, 'ro': ro}
        if m.get('ward'): p['parent'] = m['city']
        if m.get('gun'): p['gun'] = m['gun']
        if c in NO_DATA or c in unassigned:
            p['nodata'] = 'northern_territories' if c in NO_DATA else 'unassigned'
        else:
            cen = census_city.get(c) or derived.get(c)
            c5 = city25.get(c)
            p.update(mic_props(c))
            p.update({'area': round(marea.get(c, 0) / 1e6, 2) or None,
                      'census': {'pop': cen['pop'], 'for': cen['for'], 'hh': cen['hh'], **({'derived': True} if c not in census_city else {})} if cen else None,
                      'census25': {'pop': c5['pop'], 'jp': c5['jp'], 'for': c5['for'], 'hh': c5['hh']} if c5 else None,
                      'isa': isa_summary(isa.get(c)), 'small': c in by_city})
        f['properties'] = {a: b for a, b in p.items() if b is not None}

    # ---------------- framing: home view + island jump groups ----------------
    GAP = 0.25
    parts = []
    for f in muni['features']:
        if f['properties'].get('nodata'): continue
        g = shape(f['geometry'])
        for q in (g.geoms if hasattr(g, 'geoms') else [g]):
            parts.append((f['properties']['c'], q.area, q.bounds))
    parent = list(range(len(parts)))

    def find(i):
        while parent[i] != i: parent[i] = parent[parent[i]]; i = parent[i]
        return i
    order = sorted(range(len(parts)), key=lambda i: parts[i][2][0])
    for ai, i in enumerate(order):
        bi = parts[i][2]
        for j in order[ai + 1:]:
            bj = parts[j][2]
            if bj[0] > bi[2] + GAP: break
            if bj[1] <= bi[3] + GAP and bj[3] >= bi[1] - GAP: parent[find(i)] = find(j)
    groups = {}
    for i, (c, a, b) in enumerate(parts):
        g = groups.setdefault(find(i), {'bbox': list(b), 'area': {}})
        g['bbox'] = [min(g['bbox'][0], b[0]), min(g['bbox'][1], b[1]), max(g['bbox'][2], b[2]), max(g['bbox'][3], b[3])]
        g['area'][c] = g['area'].get(c, 0) + a
    home_of = {}
    for gid, g in groups.items():
        for c, a in g['area'].items():
            if c not in home_of or a > groups[home_of[c]]['area'][c]: home_of[c] = gid
    popc = lambda c: (census_city.get(c) or derived.get(c) or {}).get('pop') or 0
    gpop = {}
    for c, gid in home_of.items(): gpop[gid] = gpop.get(gid, 0) + popc(c)
    ranked = sorted(groups, key=lambda gid: (-gpop.get(gid, 0), -sum(groups[gid]['area'].values())))
    regions = []
    for gid in ranked:
        g = groups[gid]
        cs = sorted([c for c in g['area'] if home_of.get(c) == gid], key=lambda c: -popc(c))
        if not cs: continue
        regions.append({'bbox': [round(v, 3) for v in g['bbox']], 'munis': cs, 'pop': gpop.get(gid, 0),
                        'label': '・'.join(muni_name(c)[0] for c in cs[:3]),
                        'en': ', '.join((muni_name(c)[1] or c).replace(' (Town)', '').replace(' (Village)', '') for c in cs[:3])})
    pref_ja = next(iter(munis.values()))['pref']
    pref_en = re.sub(r' (TO|FU|KEN)$', '', pref_ro).title()
    summary = {'p': PP, 'ja': pref_ja, 'en': pref_en,
               'census2020': {'pop': sum(v['pop'] for v in census_city.values()), 'for': sum(v['for'] for v in census_city.values())},
               'home': regions[0], 'jump': [r for r in regions[1:] if r['pop'] > 0],
               'join25': {'chome': len(cpt), 'byCode': by_code, 'byName': len(key25) - by_code,
                          'unmatched': sum(len(v) for v in unmatched.values())}}
    muni.update(summary)
    dump(muni, os.path.join(WEB, 'p', f'{PP}.json'))

    # ---------------- address search index (site/data/addr.json layout) ----------------
    seen, rows_out, mnames = set(), [], {}
    for x in addr_rows:
        c = x[4]
        if not x[12]: continue
        lon, lat = round(float(x[13]), 5), round(float(x[12]), 5)
        if c not in munis or c in unassigned: c = current_code(c, Point(lon, lat))
        if not c: continue
        key = (c, x[8])
        if key in seen: continue
        seen.add(key)
        rows_out.append([c, x[8], x[9].replace(' ', ''), x[10].lower(), lon, lat])
        if c not in mnames:
            ja, en, ro = muni_name(c)
            mnames[c] = [ja, x[6] if c == x[4] else '', (ro or '').lower()]
    dump({'cols': ['c', 'ja', 'kana', 'roma', 'lon', 'lat'], 'rows': rows_out, 'munis': mnames}, os.path.join(WEB, 'a', f'{PP}.json'))

    # summary for build_national.py
    dump({'p': PP, 'ja': pref_ja, 'en': pref_en, 'munis': len([c for c in munis if c not in unassigned and c not in NO_DATA]),
          'chome': len(cpt), 'oaza': sum(len(v) for v in oaza_tab.values()), 'eq': f'{len(eq)}/{len(need)}',
          'join25': summary['join25'], 'files': len(by_city), 'seconds': round(time.time() - t0, 1)}, T('summary.json'))
    log(PP, 'done', json.dumps(summary['join25']), 'files', len(by_city), round(time.time() - t0, 1), 's')


if __name__ == '__main__':
    for pp in sys.argv[1:]:
        build(pp.zfill(2))
