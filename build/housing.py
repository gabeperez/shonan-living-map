"""Build site/data/housing.json (buy prices, land prices, rents) from ../raw/housing.

Run:  python3 -I build/housing.py      (needs openpyxl, shapely)

Inputs (all under raw/housing/, downloaded 2026-12-04, treated as untrusted data):
  reinfolib/x/Kanagawa Prefecture_20213_20262.csv
      MLIT 不動産情報ライブラリ, 不動産価格（取引価格・成約価格）情報, Kanagawa, 2021Q3-2026Q2, all kinds.
      Fetched with the site's own CSV-download endpoint (the request the 「ダウンロード」 button makes).
  ksj/L01-26/.../L01-26_14.geojson   国土数値情報 地価公示 2026 (1 Jan 2026), Kanagawa
  ksj/L02-26/L02-26_14.geojson       国土数値情報 都道府県地価調査 2026 (1 Jul 2026), Kanagawa
  estat_hls2023/t112-2, t112-3, t113, t122-4 *.xlsx
      総務省 令和5年住宅・土地統計調査 住宅及び世帯に関する基本集計 (Oct 2023), e-Stat toukei 00200522
  suumo/soba.jsonl                   SUUMO 家賃相場 pages (NON-OFFICIAL), fetched by build/scrapers/suumo_soba.py
"""
import csv, io, json, math, os, re, statistics, sys, unicodedata
from collections import Counter, defaultdict
import openpyxl
from shapely.geometry import shape, Point
from shapely.strtree import STRtree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
RAW = os.path.join(ROOT, 'raw', 'housing')
SITE = os.path.join(ROOT, 'site', 'data')
OUT = os.path.join(SITE, 'housing.json')

SHONAN = ['14205', '14207', '14204', '14208', '14301', '14203', '14321', '14341', '14342', '14206', '14211', '14214']
SALES_CSV = os.path.join(RAW, 'reinfolib', 'x', 'Kanagawa Prefecture_20213_20262.csv')

TYPE = {'中古マンション等': 'condo', '宅地(土地と建物)': 'house', '宅地(土地)': 'land'}
SRC = {'不動産取引価格情報': 't', '成約価格情報': 'c'}
# 取引の事情等 flags that mark non-market deals; rows carrying any of them are dropped.
BAD_CIRCUMSTANCES = {'調停・競売等', '関係者間取引', '隣地の購入', 'その他事情有り', '瑕疵有りの可能性', '他の権利・負担付き'}
NON_RES = ('事務所', '店舗', '倉庫', '工場', '駐車場', 'その他')
RATIO_HI, RATIO_LO = 5.0, 0.2   # unit-price outlier band vs. city x type median


def nfkc(s):
    return unicodedata.normalize('NFKC', s or '').strip()


def norm_name(s):
    s = nfkc(s).replace(' ', '').replace('　', '')
    s = s.replace('ヶ', 'ケ').replace('ヵ', 'ケ').replace('が', 'ケ').replace('ガ', 'ケ')
    s = s.replace('之', 'ノ').replace('の', 'ノ')
    return s


def num(s):
    s = nfkc(s).replace(',', '')
    try:
        return float(s)
    except ValueError:
        return None


# ---------------------------------------------------------------- oaza lookup
def load_oaza():
    oz = json.load(open(os.path.join(SITE, 'oaza.json'), encoding='utf-8'))['features']
    ch = json.load(open(os.path.join(SITE, 'chome.json'), encoding='utf-8'))['features']
    by = defaultdict(list)   # (c, normname) -> [(hh, o)]
    for f in oz:
        p = f['properties']
        parts = p['ja'].split('・') if '・' in p['ja'] else []
        base = re.sub(r'（.*?）', '', p['ja'])
        for nm in {p['ja'], base, *parts}:
            by[(p['c'], norm_name(nm))].append((p.get('hh') or 0, p['o'], p['ja']))
    return oz, ch, by


def match_oaza(c, district, by, amb_log):
    cands = by.get((c, norm_name(district)))
    if not cands:
        return None, 'unmatched'
    names = {x[2] for x in cands}
    exact = [x for x in cands if norm_name(x[2]) == norm_name(district)]
    pool = exact or cands
    # different oaza share the base name (e.g. 台 / 台（玉縄地域）): the CSV cannot tell them apart
    if len({x[2] for x in pool}) > 1 or any('（' in n for n in names if n not in {x[2] for x in exact}):
        amb_log[(c, district)] = sorted(names)
        return None, 'ambiguous'
    # same name, several census codes: take the one with most households
    return max(pool)[1], 'ok'


# ---------------------------------------------------------------- sales
def build_sales(by):
    rows, dropped, unmatched, amb = [], Counter(), defaultdict(Counter), {}
    match_n = defaultdict(Counter)
    recs = []
    raw = open(SALES_CSV, 'rb').read()
    try:   # web download is cp932; the API converter (scrapers/reinfolib_api.py --csv) writes UTF-8
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        text = raw.decode('cp932')
    with io.StringIO(text, newline='') as fh:
        for x in csv.DictReader(fh):
            t = TYPE.get(x['種類'])
            if not t:
                dropped['kind:' + x['種類']] += 1; continue
            circ = set(filter(None, x['取引の事情等'].split('、')))
            if circ & BAD_CIRCUMSTANCES:
                dropped['circumstances'] += 1; continue
            use = x['用途']
            if t == 'condo' and use and '住宅' not in use:
                dropped['non-residential use'] += 1; continue
            if t == 'house' and use and ('共同住宅' in use or ('住宅' not in use and any(k in use for k in NON_RES))):
                dropped['apartment block / non-residential building'] += 1; continue
            price = num(x['取引価格（総額）'])
            if not price:
                dropped['no price'] += 1; continue
            land = num(x['面積（㎡）'])
            floor = num(x['延床面積（㎡）'])
            area = land if t in ('condo', 'land') else floor
            lay = nfkc(x['間取り']) or None
            by_ = x['建築年']
            built = int(by_[:4]) if by_[:4].isdigit() else None
            m = re.match(r'(\d{4})年第(\d)四半期', x['取引時期'])
            period = f'{m.group(1)}Q{m.group(2)}'
            c = x['市区町村コード']
            o = None
            if c in SHONAN:
                o, st = match_oaza(c, x['地区名'], by, amb)
                match_n[c][st] += 1
                if st == 'unmatched':
                    unmatched[c][x['地区名']] += 1
            recs.append([c, o, t, int(price), area, lay, built, period, SRC[x['価格情報区分']],
                         land if t == 'house' else None, nfkc(x['最寄駅：名称']) or None])
    # unit-price outliers relative to the city x type median
    unit = defaultdict(list)
    for r in recs:
        if r[4]:
            unit[(r[0], r[2])].append(r[3] / r[4])
    med = {k: statistics.median(v) for k, v in unit.items() if len(v) >= 5}
    for r in recs:
        md = med.get((r[0], r[2]))
        if r[4] and md:
            q = (r[3] / r[4]) / md
            if q > RATIO_HI or q < RATIO_LO:
                dropped['unit-price outlier (>5x or <0.2x city-type median)'] += 1
                dropped['  outlier ' + r[2] + (' high' if q > 1 else ' low')] += 1; continue
        rows.append(r)
    return rows, dropped, unmatched, amb, match_n


def area_bin(a):
    if a is None:
        return None
    return min(int(a // 10) * 10, 200)


def built_bin(b):
    return None if b is None else b // 10 * 10


# ---------------------------------------------------------------- land price
USE = {'000': 'residential', '003': 'prospective', '005': 'commercial', '007': 'semi-industrial',
       '009': 'industrial', '010': 'urbanization-control', '013': 'forest'}


def build_land(oz, ch):
    shon = set(SHONAN)
    og = [(f['properties']['o'], shape(f['geometry'])) for f in oz if f['properties']['c'] in shon]
    cg = [(f['properties']['k'], f['properties']['o'], shape(f['geometry'])) for f in ch if f['properties']['c'] in shon]
    ot = STRtree([g for _, g in og]); ct = STRtree([g for *_, g in cg])
    out = []
    srcs = [
        ('L01', os.path.join(RAW, 'ksj', 'L01-26', 'L01-26_14_GML', 'L01-26_14.geojson'),
         dict(c='L01_001', use='L01_002', year='L01_007', price='L01_008', addr='L01_025')),
        ('L02', os.path.join(RAW, 'ksj', 'L02-26', 'L02-26_14.geojson'),
         dict(c='L02_020', use='L02_001', year='L02_005', price='L02_006', addr='L02_022')),
    ]
    for kind, path, k in srcs:
        for f in json.load(open(path, encoding='utf-8'))['features']:
            p = f['properties']
            lon, lat = f['geometry']['coordinates'][:2]
            c = p[k['c']]
            addr = nfkc(re.sub(r'^神奈川県[\s　]*', '', p[k['addr']] or ''))
            o = kk = None
            if c in shon:
                pt = Point(lon, lat)
                for i in ct.query(pt, predicate='intersects'):
                    kk, o = cg[i][0], cg[i][1]; break
                if o is None:
                    for i in ot.query(pt, predicate='intersects'):
                        o = og[i][0]; break
            out.append([round(lon, 5), round(lat, 5), int(p[k['price']]), int(p[k['year']]), addr, c, o, kk,
                        USE.get(p[k['use']], p[k['use']]), kind])
    return out


# ---------------------------------------------------------------- official rent
def xl_rows(name, code_re=r'14\d{3}'):
    path = next(os.path.join(RAW, 'estat_hls2023', f) for f in os.listdir(os.path.join(RAW, 'estat_hls2023')) if f.startswith(name + '_'))
    ws = openpyxl.load_workbook(path, read_only=True).worksheets[0]
    for r in ws.iter_rows(values_only=True):
        if r[1] and re.match(code_re + '_', str(r[1])):
            yield str(r[1])[:5], str(r[2]), r


def v(x):
    return x if isinstance(x, (int, float)) else None


TENURE = {'0_総数': 'all', '11_公営の借家': 'public', '12_都市再生機構(UR)・公社の借家': 'ur', '13_民営借家': 'private', '14_給与住宅': 'company',
          '1_公営の借家': 'public', '2_都市再生機構(UR)・公社の借家': 'ur', '3_民営借家': 'private', '4_給与住宅': 'company'}


def build_rent_official(code_re=r'14\d{3}'):
    rec = {}

    def row(c, ten, rooms):
        return rec.setdefault((c, ten, rooms), {'units': None, 'avgRent': None, 'avgRentIncl0': None, 'avgFee': None, 'yenPerM2': None, 'table': []})

    # 112-2: tenure, 市区 (no towns). cols: 3 total units, 15 incl0, 16 excl0, 17 fee incl0, 18 fee excl0
    for c, lab, r in xl_rows('t112-2', code_re):
        ten = TENURE.get(lab)
        if not ten: continue
        d = row(c, ten, 'all'); d.update(units=v(r[3]), avgRentIncl0=v(r[15]), avgRent=v(r[16]), avgFee=v(r[18])); d['table'].append('112-2')
    # 112-3: 専用住宅 total, 市区町村 (fills towns)
    for c, lab, r in xl_rows('t112-3', code_re):
        if lab != '1_専用住宅': continue
        d = row(c, 'all', 'all')
        if d['avgRent'] is None:
            d.update(units=v(r[3]), avgRentIncl0=v(r[15]), avgRent=v(r[16]), avgFee=v(r[18])); d['table'].append('112-3')
    # 113: rooms (all tenures), 市区
    for c, lab, r in xl_rows('t113', code_re):
        m = re.match(r'(\d)_', lab)
        rooms = 'all' if lab.startswith('0_') else ('7+' if lab.startswith('7_') else m.group(1))
        if rooms == 'all': continue
        d = row(c, 'all', rooms); d.update(units=v(r[3]), avgRentIncl0=v(r[15]), avgRent=v(r[16])); d['table'].append('113')
    # 122-4: rent per m2 of floor area by tenure, 市区町村. cols 15 incl0, 16 excl0
    for c, lab, r in xl_rows('t122-4', code_re):
        ten = TENURE.get(lab)
        if not ten: continue
        d = row(c, ten, 'all'); d['yenPerM2'] = v(r[16])
        if d['units'] is None: d['units'] = v(r[3])
        d['table'].append('122-4')
    cols = ['c', 'tenure', 'rooms', 'units', 'avgRent', 'avgRentIncl0', 'avgFee', 'yenPerM2', 'tables']
    rows = [[c, t, rm, d['units'], d['avgRent'], d['avgRentIncl0'], d['avgFee'], d['yenPerM2'], '+'.join(d['table'])]
            for (c, t, rm), d in sorted(rec.items())]
    return cols, rows


# ---------------------------------------------------------------- SUUMO market rent
# SUUMO publishes towns only per county (郡): sc = county code. 中郡 pools Oiso + Ninomiya, so both get the pooled rows.
SUUMO_GUN = {'14300': (['14301'], '葉山町'), '14320': (['14321'], '高座郡'), '14340': (['14341', '14342'], '中郡')}
SUOMO_TOWNS_VIA_GUN = {'14301', '14321', '14341', '14342'}   # direct town-code requests return SUUMO's error page


def build_rent_market():
    path = os.path.join(RAW, 'suumo', 'soba.jsonl')
    if not os.path.exists(path):
        return None
    BT = {'1': 'mansion', '2': 'apart'}
    rows, seen, dates, bad = [], set(), set(), 0
    kj = {f['properties']['c']: f['properties']['ja'] for f in json.load(open(os.path.join(SITE, 'kanagawa.json'), encoding='utf-8'))['features']}
    for line in open(path, encoding='utf-8'):
        d = json.loads(line)
        key = (d['c'], d['ts'], d['et'], d['cn'])
        if key in seen: continue
        seen.add(key)
        # guard: page must echo the requested filters, else it is a fallback/error page
        if d['c'] in SUUMO_GUN:
            targets, city = SUUMO_GUN[d['c']]
        else:
            targets, city = [d['c']], re.sub(r'^.*郡', '', kj.get(d['c'], '?'))
        if (d['selected'] != [d['et'], d['cn']] or d['tsChecked'] != [d['ts']] or not d['rows']
                or norm_name(city) not in norm_name(d['title'])):
            if d['c'] not in SUOMO_TOWNS_VIA_GUN: bad += 1   # town codes are fetched via their 郡 page instead
            continue
        if d['updated']: dates.add(d['updated'])
        for lay, man in d['rows']:
            if man is None: continue
            lay = {'ワンルーム': '1R', '5K以上': '5K+'}.get(lay, lay)
            for c in targets:
                rows.append([c, BT[d['ts']], int(d['et']), int(d['cn']), lay, int(round(man * 10000))])
    ok = sum(1 for k in seen if k[0] not in SUOMO_TOWNS_VIA_GUN) - bad
    return {'cols': ['c', 'building', 'walkMaxMin', 'ageMaxYears', 'layout', 'rent'], 'rows': rows,
            'pagesOk': ok, 'pagesRejected': bad, 'updated': sorted(dates)}


# ---------------------------------------------------------------- price trends
TREND_FROM, TREND_TO = 2005, 2026
L01_PATH = os.path.join(RAW, 'ksj', 'L01-26', 'L01-26_14_GML', 'L01-26_14.geojson')
PPI_XLSX = os.path.join(RAW, 'mlit_ppi', 'ppi_residential.xlsx')
MIN_PTS = 2


def l01_price(p, y):            # L01_062 = 1983 ... L01_105 = 2026; 0 = not surveyed
    v_ = p.get(f'L01_{62 + y - 1983:03d}') or 0
    return v_ if isinstance(v_, (int, float)) and v_ > 0 else None


def l01_status(p, y):           # 属性移動 for year y (L01_106 = 1984 ... L01_148 = 2026); 1st digit = 選定状況
    f = p.get(f'L01_{106 + y - 1984:03d}') or ''
    return f[:1]


def trend_series(pts):
    """pts: list of L01 property dicts. Chain-linked index (2026 = 100) from same-point year-on-year ratios."""
    years = list(range(TREND_FROM, TREND_TO + 1))
    med, n, npair, ratio = [], [], [], {}
    for y in years:
        vals = [l01_price(p, y) for p in pts]
        vals = [x for x in vals if x]
        n.append(len(vals))
        med.append(int(statistics.median(vals)) if len(vals) >= MIN_PTS else None)
        if y > TREND_FROM:
            logs = []
            for p in pts:
                a, b = l01_price(p, y - 1), l01_price(p, y)
                # same site in both years: 選定状況 1 (継続) or 2 (番号変更); 4 = new/replacement site breaks the chain
                if a and b and l01_status(p, y) in ('1', '2'):
                    logs.append(math.log(b / a))
            npair.append(len(logs))
            ratio[y] = math.exp(sum(logs) / len(logs)) if len(logs) >= MIN_PTS else None
        else:
            npair.append(None)
    idx = [None] * len(years)
    idx[-1] = 100.0
    for i in range(len(years) - 1, 0, -1):          # walk back from 2026; a year without enough pairs ends the chain
        r = ratio[years[i]]
        if idx[i] is None or r is None:
            break
        idx[i - 1] = idx[i] / r
    return {'years': years, 'index': [None if x is None else round(x, 2) for x in idx], 'median': med, 'n': n, 'nPairs': npair}


def build_land_trend(oz):
    feats = [f for f in json.load(open(L01_PATH, encoding='utf-8'))['features'] if f['properties']['L01_002'] == '000']
    shon = set(SHONAN)
    og = [(f['properties']['o'], shape(f['geometry'])) for f in oz if f['properties']['c'] in shon]
    tree = STRtree([g for _, g in og])
    by_m, by_o = defaultdict(list), defaultdict(list)
    for f in feats:
        p = f['properties']
        by_m[p['L01_001']].append(p)
        if p['L01_001'] in shon:
            for i in tree.query(Point(*f['geometry']['coordinates'][:2]), predicate='intersects'):
                by_o[og[i][0]].append(p); break
    return {
        'pref': trend_series([f['properties'] for f in feats]),
        'm': {c: trend_series(v_) for c, v_ in sorted(by_m.items())},
        'o': {o: trend_series(v_) for o, v_ in sorted(by_o.items()) if len(v_) >= MIN_PTS},
    }


def build_ppi():
    import datetime
    wb = openpyxl.load_workbook(PPI_XLSX, read_only=True)
    out = {}
    for key, sheet in [('minamiKanto', '南関東圏Tokyo including'), ('kanto', '関東地方Kanto')]:
        for adj, suffix in [('sa', '季節調整'), ('raw', '原系列')]:
            rows = [r for r in wb[sheet + suffix].iter_rows(values_only=True) if isinstance(r[0], datetime.datetime)]
            ser = {'months': [r[0].strftime('%Y-%m') for r in rows]}
            for name, col in [('all', 1), ('land', 4), ('house', 7), ('condo', 10)]:
                ser[name] = [None if r[col] is None else round(r[col], 2) for r in rows]
                ser[name + 'N'] = [r[col + 2] for r in rows]
            out.setdefault(key, {})[adj] = ser
    return out


# ---------------------------------------------------------------- main
def main():
    oz, ch, by = load_oaza()
    sales, dropped, unmatched, amb, match_n = build_sales(by)
    shon = set(SHONAN)
    periods = sorted({r[7] for r in sales})
    layouts = sorted({r[5] for r in sales if r[5]}, key=lambda s: (re.sub(r'\D', '', s)[:1] or '9', len(s), s))
    cities = sorted({r[0] for r in sales})
    D = {'c': cities, 'type': ['condo', 'house', 'land'], 'layout': layouts, 'period': periods, 'src': ['t', 'c']}
    ix = {k: {x: i for i, x in enumerate(v)} for k, v in D.items()}
    enc = lambda k, x: None if x is None else ix[k][x]

    srows = [[enc('c', c), o, enc('type', t), price, area, enc('layout', lay), built, enc('period', per), enc('src', src), land]
             for c, o, t, price, area, lay, built, per, src, land, st in sales if c in shon]

    # city-level pre-aggregate for every municipality/ward outside the 12 (those 12 ship as records above)
    agg = defaultdict(lambda: [0, 0, 0.0, 0])
    for c, o, t, price, area, lay, built, period, src, land, st in sales:
        if c in shon: continue
        k = (enc('c', c), enc('type', t), enc('layout', lay), area_bin(area), built_bin(built))
        a = agg[k]; a[0] += 1; a[1] += price
        if area: a[2] += area; a[3] += 1
    arows = [[*k, n, sp, int(round(sa)), na] for k, (n, sp, sa, na) in sorted(agg.items(), key=lambda kv: tuple(-1 if x is None else x for x in kv[0]))]

    land = build_land(oz, ch)
    rcols, rrows = build_rent_official()
    # SUUMO market rents were removed from the site on 2026-12-05; pass --market to build them again (see archive/market-rent)
    market = build_rent_market() if '--market' in sys.argv else None

    match_rate = {}
    for c in SHONAN:
        n = match_n[c]; tot = sum(n.values())
        match_rate[c] = {'rows': tot, 'matched': n['ok'], 'rate': round(n['ok'] / tot, 4) if tot else None,
                         'unmatched': dict(unmatched[c]), 'ambiguous': {k[1]: v for k, v in amb.items() if k[0] == c}}

    out = {
        'meta': {
            'built': '2026-12-04',
            'sources': [
                {'name': 'MLIT 不動産情報ライブラリ: 不動産取引価格情報 + 成約価格情報 (Kanagawa CSV)', 'url': 'https://www.reinfolib.mlit.go.jp/realEstatePrices/',
                 'period': f'{periods[0]}-{periods[-1]}', 'note': '取引価格 = MLIT buyer survey of registry transfers; 成約価格 = REINS closed listings. The two can contain the same deal; column src says which (t/c).'},
                {'name': '国土数値情報 地価公示 L01 (2026)', 'url': 'https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-L01-2026.html', 'period': '2026-01-01', 'note': 'standard land price, yen/m2'},
                {'name': '国土数値情報 都道府県地価調査 L02 (2026)', 'url': 'https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-L02-2026.html', 'period': '2026-07-01', 'note': 'prefectural land price survey, yen/m2'},
                {'name': '総務省 令和5年住宅・土地統計調査 基本集計 tables 112-2, 112-3, 113, 122-4', 'url': 'https://www.e-stat.go.jp/stat-search/files?toukei=00200522&tstat=000001207800', 'period': '2023-10-01',
                 'note': 'average monthly rent paid by all current renter households (stock, incl. long-standing leases); sample survey, municipal figures rounded'},
            ] + ([{'name': 'SUUMO 家賃相場 (NON-OFFICIAL, listing-portal market rate)', 'url': 'https://suumo.jp/chintai/soba/kanagawa/',
                   'period': 'page dates ' + ', '.join(market['updated']), 'note': 'fetched 2026-12-04 via build/scrapers/suumo_soba.py; SUUMO computes these from its own listings with an undisclosed method'}] if market else []),
            'notes': [
                'Japanese data records 間取り (room layout), not bedrooms. "2 bed" ~ 2LDK / 2DK / 2K (2 rooms + living/dining/kitchen). +S = extra storage/service room (納戸), often used as a small 3rd room; it is kept as a separate layout value.',
                'sales.area: condo = unit floor area (面積); house = building floor area (延床面積); land = lot area. sales.land = lot area for houses.',
                'Encoding: columns listed in dictCols hold an index into the top-level dicts (e.g. type 0 = dicts.type[0] = "condo"; period 5 = dicts.period[5]). null stays null. o is the full 9-char oaza code; price is yen.',
                'sales = one row per transaction for the 12 Shonan municipalities (oaza views, browser filters). salesAgg = the same cleaned data pre-aggregated for every OTHER Kanagawa municipality/ward; for the prefecture view add the 12 cities from sales rows.',
                'salesAgg: areaBin = floor(area/10)*10 (200 = 200 m2 and up, null = no area), builtBin = decade start (null = unknown/pre-war), all 20 quarters pooled (no period split); n, sumPrice, sumArea, nArea (rows with an area). Mean price = sumPrice/n; mean area = sumArea/nArea.',
                'Dropped before output: rows flagged 調停・競売等 / 関係者間取引 / 隣地の購入 / その他事情有り / 瑕疵有りの可能性 / 他の権利・負担付き; condos with non-residential use; house rows that are whole apartment blocks (共同住宅) or non-residential; unit price > 5x or < 0.2x the city x type median.',
                'sales.o is matched from 地区名 by name (NFKC, ヶ/ケ/が, の/ノ). The CSV has no chome, so sales do not reach chome level; landPrice points are placed in chome/oaza polygons by coordinates.',
                'Where two census oaza share a name (e.g. 渡内, 柄沢), sales go to the one with more households. Names that map to two different oaza (Kamakura 台 vs 台（玉縄地域）) are left with o = null.',
                'built: 建築年 year; "戦前" (pre-war) and blanks are null.',
                'rent (official) is municipal only. rooms = 居住室数 (living rooms incl. LDK/DK, excluding kitchen-only/bath): 2LDK and 2DK count as 3 rooms, 2K as 2. Room breakdown (table 113) is published for cities/wards only, not towns; tenure breakdown (112-2) likewise; towns get the total (112-3) and yen/m2 by tenure (122-4).',
                'rent.avgRent excludes zero-rent households; avgRentIncl0 includes them. Stock averages run well below current asking rents.',
            ] + ([
                'rentMarket (SUUMO) is NOT official: city level, by building type x walk-time band x building-age band x layout, values are SUUMO 相場 (yen/month, rent only). walkMaxMin/ageMaxYears are band upper bounds (walk 5 = 1-5 min; age 0 = new build, 5 = 0-5 yrs, 30 = 20-30 yrs). SUUMO terms: personal use only without Recruit\'s consent.',
                'SUUMO has no town-level pages: Hayama = 三浦郡 (sole town), Samukawa = 高座郡 (sole town); Oiso and Ninomiya share the pooled 中郡 figures (identical rows under both codes).',
            ] if market else []),
            'layouts': layouts,
            'periods': periods,
            'years': [int(periods[0][:4]), int(periods[-1][:4])],
            'dropped': dict(dropped),
            'oazaMatch': match_rate,
        },
        'dicts': D,
        'sales': {'cols': ['c', 'o', 'type', 'price', 'area', 'layout', 'built', 'period', 'src', 'land'], 'dictCols': ['c', 'type', 'layout', 'period', 'src'], 'rows': srows},
        'salesAgg': {'cols': ['c', 'type', 'layout', 'areaBin', 'builtBin', 'n', 'sumPrice', 'sumArea', 'nArea'], 'dictCols': ['c', 'type', 'layout'], 'rows': arows},
        'landPrice': {'cols': ['lon', 'lat', 'yenPerM2', 'year', 'address', 'c', 'o', 'k', 'use', 'survey'], 'rows': land,
                      'note': 'survey L01 = 地価公示 (1 Jan), L02 = 都道府県地価調査 (1 Jul). o/k only for the 12 Shonan municipalities.'},
        'rent': {'cols': rcols, 'rows': rrows, 'level': 'city', 'official': True,
                 'source': '総務省 令和5年住宅・土地統計調査 (2023) tables 112-2/112-3/113/122-4, e-Stat'},
    }
    lt = build_land_trend(oz)
    out['priceTrend'] = {
        'meta': {
            'sources': [
                {'name': '国土数値情報 地価公示 L01 (2026 edition)', 'url': 'https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-L01-2026.html',
                 'period': f'{TREND_FROM}-{TREND_TO} (1 Jan each year)', 'note': 'per-point price history columns L01_062-L01_105 and 属性移動 flags L01_106-L01_148'},
                {'name': 'MLIT 不動産価格指数（住宅）', 'url': 'https://www.mlit.go.jp/totikensangyo/totikensangyo_tk5_000085.html',
                 'period': 'monthly 2008-04 to 2026-04 (released 2026-11-30)', 'note': 'file https://www.mlit.go.jp/totikensangyo/content/001473668.xlsx; 2010 average = 100'},
            ],
            'notes': [
                'land: 地価公示 residential points only (用途 000 住宅地; 市街化調整区域内宅地 excluded).',
                'land.index: chain-linked, 2026 = 100. Each year-on-year step is the geometric mean of same-point price ratios over points priced in both years whose 選定状況 that year is 1 (continuing) or 2 (renumbered); 4 (new/replacement site) is never chained. Points entering or leaving therefore cause no jumps.',
                f'A step needs >= {MIN_PTS} same-point pairs; the first year (walking back from 2026) without enough pairs ends the chain and every earlier year is null. No gap is filled.',
                f'land.median: median yen/m2 of the points priced that year (null if fewer than {MIN_PTS}); n = points priced that year, nPairs = same-point pairs behind that year\'s step (in from the year before).',
                'Sample = points still in the 2026 公示 (the 2026 file carries the history of its own points only). Points discontinued before 2026 are absent, so early-year medians describe today\'s survivors and n shrinks going back; the index is less exposed to this than the medians.',
                'Municipality = the point\'s 2026 code (wards for Yokohama/Kawasaki/Sagamihara). Oaza = the 2026 point location inside a Shonan oaza polygon; only oaza with >= 2 residential points are listed.',
                'ppi: MLIT 不動産価格指数（住宅）. No Kanagawa series is published (prefecture series exist only for Tokyo, Aichi, Osaka); minamiKanto = 南関東圏 (Saitama, Chiba, Tokyo, Kanagawa), kanto = 関東地方. sa = seasonally adjusted, raw = original series; all/land/house/condo = 住宅総合/住宅地/戸建住宅/マンション（区分所有）, *N = sample count.',
            ],
        },
        'land': lt,
        'ppi': build_ppi(),
    }
    if market:
        out['rentMarket'] = {'cols': market['cols'], 'rows': market['rows'], 'level': 'city', 'official': False,
                             'source': 'SUUMO 家賃相場 https://suumo.jp/chintai/soba/kanagawa/ (fetched 2026-12-04)',
                             'pagesOk': market['pagesOk'], 'pagesRejected': market['pagesRejected']}
    s = json.dumps(out, ensure_ascii=False, separators=(',', ':'))
    s = re.sub(r'(\d)\.0([,\]])', r'\1\2', s)
    open(OUT, 'w', encoding='utf-8').write(s)
    print('wrote', OUT, len(s.encode()), 'bytes')
    print('sales rows', len(srows), 'agg rows', len(arows), 'land', len(land), 'rent', len(rrows), 'market', market and len(market['rows']))
    print('dropped', dict(dropped))
    for c in SHONAN:
        m = match_rate[c]; print(c, m['rows'], m['rate'], m['unmatched'], m['ambiguous'])


if __name__ == '__main__':
    main()
