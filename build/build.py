"""Build the map's data files from the official sources in ../raw.

Sources:
  census2020_t2_chome.csv   e-Stat, 2020 Census small-area Table 2 (foreign population by chome)
  census2025/t2_14.csv      e-Stat, 2025 Census small-area Table 2 (1 Oct 2025, published 1 Dec 2026) -> *25 properties
  bound/<code>/*.shp        e-Stat 2020 small-area boundaries (JGD2011)
  pref/<year>.xlsx          Kanagawa Prefecture, foreign residents by municipality x nationality (Jan 1)
  isa/000040228086.xlsx     Immigration Services Agency, residents by municipality x nationality x status (Jun 2024) -> isa
  isa/extracted/000040472266_14.csv  same table for 31 Dec 2025, pulled out of the Power Pivot workbook
                            000040472266.xlsx by build/isa_extract.py -> isaLatest
  pop_2026_01.xlsx          Kanagawa population estimate, 1 Jan 2026 (kept on 1 Jan to match the foreign-resident counts)
  n03_2026/<pp>/            MLIT National Land Numerical Info N03 admin boundaries, 1 Jan 2026 edition
  n02_25/                   MLIT NLNI N02 railways and stations, 2025 edition
"""
import csv, glob, json, os, re, subprocess, sys
import openpyxl, shapefile

RAW = os.path.join(os.path.dirname(__file__), '..', 'raw')
OUT = os.path.join(os.path.dirname(__file__), '..', 'site', 'data')
TMP = os.path.join(os.path.dirname(__file__), 'tmp')
os.makedirs(OUT, exist_ok=True); os.makedirs(TMP, exist_ok=True)
R = lambda *p: os.path.join(RAW, *p)

SHONAN = ['14205', '14207', '14204', '14208', '14301', '14203', '14321', '14341', '14342', '14206', '14211', '14214']

EN = {
 '14101':'Tsurumi','14102':'Kanagawa','14103':'Nishi','14104':'Naka','14105':'Minami','14106':'Hodogaya','14107':'Isogo',
 '14108':'Kanazawa','14109':'Kohoku','14110':'Totsuka','14111':'Konan','14112':'Asahi','14113':'Midori','14114':'Seya',
 '14115':'Sakae','14116':'Izumi','14117':'Aoba','14118':'Tsuzuki','14131':'Kawasaki','14132':'Saiwai','14133':'Nakahara',
 '14134':'Takatsu','14135':'Tama','14136':'Miyamae','14137':'Asao','14151':'Midori','14152':'Chuo','14153':'Minami',
 '14201':'Yokosuka','14203':'Hiratsuka','14204':'Kamakura','14205':'Fujisawa','14206':'Odawara','14207':'Chigasaki',
 '14208':'Zushi','14210':'Miura','14211':'Hadano','14212':'Atsugi','14213':'Yamato','14214':'Isehara','14215':'Ebina',
 '14216':'Zama','14217':'Minamiashigara','14218':'Ayase','14301':'Hayama','14321':'Samukawa','14341':'Oiso',
 '14342':'Ninomiya','14361':'Nakai','14362':'Oi','14363':'Matsuda','14364':'Yamakita','14366':'Kaisei','14382':'Hakone',
 '14383':'Manazuru','14384':'Yugawara','14401':'Aikawa','14402':'Kiyokawa'}
PARENT_EN = {'14100': 'Yokohama', '14130': 'Kawasaki', '14150': 'Sagamihara'}

from isa_tables import NAT_EN, REGION, GROUPS, ST2G, STATUS_EN  # noqa: E402  (shared with ../japan/build_pref.py)

def num(v):
    if v in (None, '', '-', 'X', '…'): return 0
    try: return int(float(str(v).replace(',', '')))
    except ValueError: return 0

def norm_name(s):
    s = re.sub(r'\s', '', str(s or ''))
    s = re.sub(r'^.*郡', '', s)
    return s.replace('ヶ', 'ケ').replace('ｹ', 'ケ')

# ---------- municipality list from N03 ----------
n03 = json.load(open(R('n03_2026', '14', 'N03-20260101_14.geojson')))
munis = {}
for f in n03['features']:
    p = f['properties']; c = p['N03_007']
    if not c: continue
    munis[c] = {'city': p['N03_004'], 'ward': p['N03_005']}
PCODE = {'横浜市': '14100', '川崎市': '14130', '相模原市': '14150'}

def name_to_code(name, parent):
    n = norm_name(name)
    for c, m in munis.items():
        if m['ward']:
            if parent and norm_name(m['city']) == norm_name(parent) and norm_name(m['ward']) == n: return c
        elif norm_name(m['city']) == n: return c
    return None

def read_table(path, first_numeric_cols=None):
    """Rows of (code, name, values) for a municipality table where wards follow their city."""
    wb = openpyxl.load_workbook(path, data_only=True)
    ws = wb.worksheets[0]
    out = {}; parent = None; header = None
    for r in ws.iter_rows(values_only=True):
        cells = list(r)
        if not any(cells): continue
        name = cells[0] if cells[0] is not None else cells[1]
        if header is None and any(isinstance(c, str) and '全合計' in c for c in cells if c):
            header = cells; continue
        if not isinstance(name, str): continue
        raw = name
        if raw.strip() in PCODE: parent = raw.strip()
        elif not raw.startswith(' ') and not raw.startswith('　') and not raw.strip().endswith('区'): parent = None
        code = '14000' if raw.strip() == '県合計' else name_to_code(raw, parent)
        if code: out[code] = (header, cells)
    return out

# ---------- population 2026-01-01 ----------
pop26 = {}
wb = openpyxl.load_workbook(R('pop_2026_01.xlsx'), data_only=True); parent = None
for r in wb.worksheets[0].iter_rows(values_only=True):
    i = next((j for j in (0, 1) if isinstance(r[j], str)), None)
    if i is None: continue
    nm = r[i].strip()
    if nm in PCODE: parent = nm; continue
    if not nm.endswith('区'): parent = None
    c = name_to_code(nm, parent)
    hh, pp, dens = r[i + 2], r[i + 3], r[i + 10]
    if c and isinstance(pp, (int, float)):
        pop26[c] = {'pop': int(pp), 'hh': int(hh), 'area': round(pp / dens, 2) if dens else None}
print('pop26', len(pop26), file=sys.stderr)

# ---------- Kanagawa foreign residents by year ----------
trend = {}
top13_2026 = {}
for path in sorted(glob.glob(R('pref', '*.xlsx'))):
    y = int(os.path.basename(path)[:4])
    tab = read_table(path)
    for c, (hdr, cells) in tab.items():
        vals = [v for v in cells[1:] if v is not None]
        if not vals or not isinstance(vals[0], (int, float)): continue
        trend.setdefault(c, {})[y] = int(vals[0])
        if y == 2026:
            names = [h for h in hdr if h]
            nums = [num(v) for v in cells[1:] if v is not None]
            top13_2026[c] = list(zip(names, nums))
print('trend munis', len(trend), 'years', sorted({y for t in trend.values() for y in t}), file=sys.stderr)

# ---------- ISA nationality x status: 2024-06 flat file, 2025-12 extracted from the Power Pivot model ----------
def isa_rows_2406():
    wb = openpyxl.load_workbook(R('isa', '000040228086.xlsx'), read_only=True, data_only=True)
    for i, r in enumerate(wb['令和６年６月末'].iter_rows(values_only=True)):
        if i == 0 or not r[0] or not str(r[0]).startswith('14'): continue
        yield r[0], r[3], r[4], num(r[5])

def isa_rows_csv(path):
    for r in csv.DictReader(open(path, encoding='utf-8')):
        if r['市区町村コード'].startswith('14'):
            yield r['市区町村コード'], r['国籍・地域'], r['在留資格'], num(r['在留外国人数'])

def load_isa(rows):
  isa = {}
  for code, natraw, straw, n in rows:
    reg, nat = natraw.split('：', 1)[0][:2], natraw.split('：', 1)[1]
    st = straw.split('：', 1)[1]
    d = isa.setdefault(code, {'nat': {}, 'st': {}, 'grp': {}, 'reg': {}, 'x': {}, 'total': 0})
    d['total'] += n
    d['nat'][nat] = d['nat'].get(nat, 0) + n
    d['st'][st] = d['st'].get(st, 0) + n
    g = ST2G.get(st, 'other')
    d['grp'][g] = d['grp'].get(g, 0) + n
    rg = REGION.get(reg, 'Other'); d['reg'][rg] = d['reg'].get(rg, 0) + n
    d['x'].setdefault(nat, {}); d['x'][nat][g] = d['x'][nat].get(g, 0) + n
    d.setdefault('natreg', {})[nat] = rg
  return isa

isa = load_isa(isa_rows_2406())
isa_latest = load_isa(isa_rows_csv(R('isa', 'extracted', '000040472266_14.csv')))
print('isa', sum(d['total'] for d in isa.values()), 'isaLatest', sum(d['total'] for d in isa_latest.values()), file=sys.stderr)

def nat_en(n): return NAT_EN.get(n, n)

# ---------- census 2020 small area ----------
rows = list(csv.reader(open(R('census2020_t2_chome.csv'), encoding='cp932')))[5:]
census_city, oaza_stats, leaf = {}, {}, {}
for x in rows:
    city, code, lvl = x[1], x[2], x[3]
    rec = {'pop': num(x[11]), 'for': num(x[14]), 'hh': num(x[15]), 'hidden': x[4] == '秘匿地域',
           'into': x[5], 'merged': x[6], 'oaza': x[9], 'chome': x[10]}
    if lvl == '1': census_city[city] = rec
    if city not in SHONAN: continue
    if lvl in ('2', '3'): oaza_stats[city + code] = rec
    if lvl in ('2', '4'): leaf[city + code.ljust(6, '0')] = rec

# ---------- census 2025 small area (Table 2, published 2026-12-01), joined onto the 2020 outlines ----------
# 2025 boundaries are not published yet, so 2025 figures attach only where the 2020 area code still exists.
r25 = list(csv.reader(open(R('census2025', 't2_14.csv'), encoding='cp932')))[5:]
num25 = lambda v: None if v in ('X', '-', '', None) else int(v)
leaf25, oaza25, city25 = {}, {}, {}
for x in r25:
    city, code, lvl = x[1], x[2], x[3]
    rec = {'pop': num25(x[12]), 'jp': num25(x[15]), 'for': num25(x[18]), 'hh': num25(x[21]), 'hidden': x[4] == '秘匿地域',
           'into': x[5], 'merged': x[6], 'oaza': x[10], 'chome': x[11]}
    if lvl == '1': city25[city] = rec
    if city not in SHONAN: continue
    if lvl in ('2', '3'): oaza25[city + code] = rec
    if lvl in ('2', '4'): leaf25[city + code.ljust(6, '0')] = rec

def resolve25(key):
    """Same hidden-area folding as resolve(), on the 2025 table. Returns (record or None, group keys)."""
    rec = leaf25.get(key)
    if not rec: return None, [key]
    city = key[:5]
    if rec['hidden']:
        tgt = city + rec['into'].ljust(6, '0')
        t = leaf25.get(tgt)
        if not t: return None, [key]
        return t, [tgt] + [city + m.ljust(6, '0') for m in t['merged'].split(',') if m]
    return rec, [key] + [city + m.ljust(6, '0') for m in rec['merged'].split(',') if m]

# ---------- boundaries -> raw geojson ----------
feats = []; areas = {}
for city in SHONAN:
    shp = glob.glob(R('bound', city, '*.shp'))[0]
    rd = shapefile.Reader(shp, encoding='cp932')
    for sr in rd.iterShapeRecords():
        rec = sr.record.as_dict()
        if rec['HCODE'] == 8154: continue  # water
        key = '14' + rec['CITY'] + rec['S_AREA']
        areas[key] = areas.get(key, 0) + rec['AREA']
        feats.append({'type': 'Feature', 'properties': {'k': key, 'o': key[:9]}, 'geometry': sr.shape.__geo_interface__})
json.dump({'type': 'FeatureCollection', 'features': feats}, open(os.path.join(TMP, 'chome_raw.json'), 'w'))

kfeats = [{'type': 'Feature', 'properties': {'c': f['properties']['N03_007']}, 'geometry': f['geometry']}
          for f in n03['features'] if f['properties']['N03_007']]
json.dump({'type': 'FeatureCollection', 'features': kfeats}, open(os.path.join(TMP, 'kana_raw.json'), 'w'))

def ms(*args):
    cmd = ['npx', '-y', 'mapshaper@0.6.121', '-quiet'] + list(args)
    subprocess.run(cmd, check=True)

T = lambda n: os.path.join(TMP, n)
ms('-i', T('kana_raw.json'), '-dissolve', 'c', '-simplify', '6%', 'keep-shapes', '-o', 'precision=0.00001', T('kana.json'))
ms('-i', T('chome_raw.json'), '-dissolve', 'k', 'copy-fields=o', '-simplify', '22%', 'keep-shapes', '-o', 'precision=0.00001', T('chome.json'))
ms('-i', T('chome.json'), '-dissolve', 'o', '-o', 'precision=0.00001', T('oaza.json'))
# neighbouring prefectures as plain land
nb = []
for p in ('13', '19', '22'):
    g = json.load(open(R('n03_2026', p, f'N03-20260101_{p}.geojson')))
    nb += [{'type': 'Feature', 'properties': {'p': p}, 'geometry': f['geometry']} for f in g['features']]
json.dump({'type': 'FeatureCollection', 'features': nb}, open(T('nb_raw.json'), 'w'))
ms('-i', T('nb_raw.json'), '-clip', 'bbox=138.7,34.85,139.95,35.85', '-dissolve', 'p', '-simplify', '3%', 'keep-shapes', '-o', 'precision=0.0001', T('nb.json'))
# railways
BB = 'bbox=138.95,35.1,139.8,35.65'
ms('-i', R('n02_25', 'N02-25_GML', 'UTF-8', 'N02-25_RailroadSection.geojson'), '-clip', BB, '-filter-fields', 'N02_002,N02_003,N02_004',
   '-simplify', '30%', '-o', 'precision=0.00001', T('rail.json'))
ms('-i', R('n02_25', 'N02-25_GML', 'UTF-8', 'N02-25_Station.geojson'), '-clip', BB, '-points', 'inner', '-filter-fields', 'N02_003,N02_004,N02_005',
   '-o', 'precision=0.00001', T('stations.json'))

# ---------- assemble ----------
def muni_name(c):
    m = munis[c]
    if m['ward']:
        pc = PCODE[m['city']]
        return {'ja': m['city'] + m['ward'], 'en': f"{PARENT_EN[pc]} {EN[c]} Ward"}
    kind = 'Town' if m['city'].endswith('町') else ('Village' if m['city'].endswith('村') else 'City')
    return {'ja': m['city'], 'en': f"{EN[c]}" + ('' if kind == 'City' else f' ({kind})')}

def isa_summary(c, src=None):
    d = (isa if src is None else src).get(c)
    if not d: return None
    nats = sorted(d['nat'].items(), key=lambda kv: -kv[1])
    return {
        'total': d['total'],
        'nat': [[nat_en(n), v, d['natreg'][n], n] for n, v in nats if v > 0],
        'grp': {g: d['grp'].get(g, 0) for g, _, _ in GROUPS},
        'st': sorted([[STATUS_EN.get(s, s), v, ST2G.get(s, 'other')] for s, v in d['st'].items() if v > 0], key=lambda r: -r[1]),
        'reg': d['reg'],
        'x': {nat_en(n): {g: v for g, v in d['x'][n].items() if v} for n, _ in nats[:8]},
    }

kana = json.load(open(T('kana.json')))
for f in kana['features']:
    c = f['properties']['c']
    p = pop26.get(c, {}); t = trend.get(c, {})
    nm = muni_name(c)
    f['properties'] = {
        'c': c, 'ja': nm['ja'], 'en': nm['en'], 'shonan': c in SHONAN,
        'pop': p.get('pop'), 'hh': p.get('hh'), 'area': p.get('area'),
        'for': t.get(2026), 'trend': t,
        'top13': top13_2026.get(c),
        'census': {'pop': census_city.get(c, {}).get('pop'), 'for': census_city.get(c, {}).get('for')},
        'isa': isa_summary(c),
        'isaLatest': isa_summary(c, isa_latest),
    }
json.dump(kana, open(os.path.join(OUT, 'kanagawa.json'), 'w'), ensure_ascii=False, separators=(',', ':'))

def resolve(key):
    """Census hides tiny chome by folding them into a neighbour; return the group of keys that share one figure."""
    rec = leaf.get(key)
    if not rec: return None, [key]
    city = key[:5]
    if rec['hidden']:
        tgt = city + rec['into'].ljust(6, '0')
        return leaf.get(tgt), [tgt] + [city + m.ljust(6, '0') for m in leaf.get(tgt, {}).get('merged', '').split(',') if m] if leaf.get(tgt) else [key]
    group = [key] + [city + m.ljust(6, '0') for m in rec['merged'].split(',') if m and rec['merged']]
    return rec, group

chome = json.load(open(T('chome.json')))
missing = 0
for f in chome['features']:
    k = f['properties']['k']
    rec, group = resolve(k)
    a = sum(areas.get(g, 0) for g in group) / 1e6
    own = leaf.get(k, {})
    if rec is None: missing += 1
    f['properties'] = {
        'k': k, 'c': k[:5], 'o': k[:9],
        'ja': (own.get('oaza', '') + own.get('chome', '')) or '(unnamed)',
        'oz': own.get('oaza', ''),
        'pop': rec['pop'] if rec else None, 'for': rec['for'] if rec else None, 'hh': rec['hh'] if rec else None,
        'area': round(areas.get(k, 0) / 1e6, 4), 'garea': round(a, 4),
        'grp': len(group) > 1, 'gname': [leaf.get(g, {}).get('oaza', '') + leaf.get(g, {}).get('chome', '') for g in group] if len(group) > 1 else None,
    }
    r5, g5 = resolve25(k)
    f['properties'].update({'pop25': r5['pop'] if r5 else None, 'jp25': r5['jp'] if r5 else None,
                            'for25': r5['for'] if r5 else None, 'hh25': r5['hh'] if r5 else None,
                            'grp25': g5 if r5 and len(g5) > 1 else None})
print('chome features', len(chome['features']), 'without census row', missing, file=sys.stderr)
chome_keys = {f['properties']['k'] for f in chome['features']}
unmatched25 = {k: [r['oaza'] + (r['chome'] if r['chome'] != '-' else ''), r['pop'], r['for']]
               for k, r in leaf25.items() if k not in chome_keys}
matched25 = sum(1 for f in chome['features'] if f['properties']['k'] in leaf25)
gone25 = sum(1 for f in chome['features'] if f['properties']['k'] not in leaf25)
print('census2025 leaf areas', len(leaf25), 'matched to 2020 chome', matched25, '2020 chome with no 2025 code', gone25,
      '2025 codes with no 2020 outline', len(unmatched25), file=sys.stderr)
json.dump(chome, open(os.path.join(OUT, 'chome.json'), 'w'), ensure_ascii=False, separators=(',', ':'))

oaza = json.load(open(T('oaza.json')))
for f in oaza['features']:
    o = f['properties']['o']
    rec = oaza_stats.get(o, {})
    a = sum(v for k, v in areas.items() if k[:9] == o) / 1e6
    f['properties'] = {'o': o, 'c': o[:5], 'ja': rec.get('oaza', '(unnamed)'), 'pop': rec.get('pop'), 'for': rec.get('for'),
                       'hh': rec.get('hh'), 'area': round(a, 4)}
    r5 = oaza25.get(o)
    f['properties'].update({'pop25': r5['pop'] if r5 else None, 'jp25': r5['jp'] if r5 else None,
                            'for25': r5['for'] if r5 else None, 'hh25': r5['hh'] if r5 else None})
json.dump(oaza, open(os.path.join(OUT, 'oaza.json'), 'w'), ensure_ascii=False, separators=(',', ':'))

nbj = json.load(open(T('nb.json')))
json.dump(nbj, open(os.path.join(OUT, 'neighbours.json'), 'w'), separators=(',', ':'))
rail = json.load(open(T('rail.json')))
for f in rail['features']:
    p = f['properties']; f['properties'] = {'t': p['N02_002'], 'l': p['N02_003'], 'op': p['N02_004']}
json.dump(rail, open(os.path.join(OUT, 'rail.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
st = json.load(open(T('stations.json'))); seen = {}
for f in st['features']:
    p = f['properties']; n = p['N02_005']
    if n in seen: continue
    seen[n] = [round(f['geometry']['coordinates'][0], 5), round(f['geometry']['coordinates'][1], 5), n]
json.dump(list(seen.values()), open(os.path.join(OUT, 'stations.json'), 'w'), ensure_ascii=False, separators=(',', ':'))

meta = {
    'groups': [[g, label] for g, label, _ in GROUPS],
    'kanaTrend': trend.get('14000', {}),
    'isaPeriod': {'isa': '2024-06-30', 'isaLatest': '2025-12-31'},
    'census2025': {'date': '2025-10-01', 'published': '2026-12-01', 'table': '令和7年国勢調査 小地域集計 第2表 (e-Stat statInfId 000040527785)',
                   'note': '2025 figures joined onto 2020 small-area outlines by code; 2025 boundaries not yet published',
                   'matched': matched25, 'gone': gone25, 'unmatched': unmatched25,
                   'city': {c: {'pop': city25[c]['pop'], 'for': city25[c]['for']} for c in SHONAN if c in city25}},
}
json.dump(meta, open(os.path.join(OUT, 'meta.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
for fn in sorted(os.listdir(OUT)):
    print(fn, os.path.getsize(os.path.join(OUT, fn)) // 1024, 'KB', file=sys.stderr)
