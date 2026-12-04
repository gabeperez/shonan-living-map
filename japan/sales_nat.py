"""Sale prices for the national page, from MLIT 不動産情報ライブラリ (XIT001: 取引価格 + 成約価格).
NOT RUN YET: needs the free API key (expected around 11 Dec 2026). Steps once it exists:

  python3 -I ../build/scrapers/reinfolib_api.py --from 2021Q3 --to 2026Q2 all     # 47 x 20 calls, 1 a second, resumable
  python3 sales_nat.py [pp ...]                                                   # adds `sales` to web/l/<pp>.json
  python3 build_national.py && (cd ../cf && npm run deploy)

The page switches a prefecture from "sale prices coming soon" to real medians as soon as its l/<pp>.json has
`sales` (the same columns and dictionaries as site/data/housing.json, so the Kanagawa code path is reused).
Filters follow build/housing.py: the three residential types, no related-party or otherwise non-market deals,
residential use only; neighbourhood = the transaction's 地区名 matched to a Census neighbourhood name in its town.
Kanagawa (14) keeps site/data/housing.json and is skipped here.
"""
import glob, gzip, json, os, re, statistics, sys, unicodedata
from collections import Counter, defaultdict
HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)
WEB = os.path.join(HERE, 'web')
API = os.path.join(PROJ, 'raw', 'housing', 'reinfolib_api')
src = open(os.path.join(PROJ, 'build', 'housing.py')).read()
ns = {'__name__': 'housing_helpers', '__file__': os.path.join(PROJ, 'build', 'housing.py')}
exec(compile(src.split('# ---------------------------------------------------------------- main')[0], 'housing.py', 'exec'), ns)
TYPE, BAD, NON_RES = ns['TYPE'], ns['BAD_CIRCUMSTANCES'], ns['NON_RES']
nfkc = lambda s: unicodedata.normalize('NFKC', s or '')
SRC = {'01': 't', '02': 'c'}


def num(v):
    try: return float(str(v).replace(',', ''))
    except (TypeError, ValueError): return None


def oaza_names(pp):
    """town code -> {neighbourhood name: oaza code}, from the per-town files build_pref.py wrote."""
    out = {}
    for f in glob.glob(os.path.join(WEB, 'c', f'{pp}*.json')):
        t = json.load(open(f)); c = os.path.basename(f)[:5]
        out[c] = {nfkc(v['ja']): o for o, v in (t.get('oaza') or {}).items()}
    return out


def build(pp):
    files = sorted(glob.glob(os.path.join(API, pp, '*.json.gz')))
    if not files: print(pp, 'no API downloads yet', file=sys.stderr); return
    names = oaza_names(pp)
    recs, dropped, matched = [], Counter(), Counter()
    for f in files:
        for x in json.load(gzip.open(f, 'rt', encoding='utf-8')).get('data', []):
            t = TYPE.get(x.get('Type'))
            if not t: dropped['type'] += 1; continue
            if set(filter(None, (x.get('Remarks') or '').split('、'))) & BAD: dropped['circumstances'] += 1; continue
            use = x.get('Use') or ''
            if t == 'condo' and use and '住宅' not in use: dropped['use'] += 1; continue
            if t == 'house' and use and ('共同住宅' in use or ('住宅' not in use and any(k in use for k in NON_RES))): dropped['use'] += 1; continue
            price = num(x.get('TradePrice'))
            if not price: dropped['price'] += 1; continue
            area = num(x.get('Area')) if t in ('condo', 'land') else num(x.get('TotalFloorArea'))
            by_ = str(x.get('BuildingYear') or '')
            m = re.match(r'(\d{4})年第(\d)四半期', x.get('Period') or '')
            if not m: dropped['period'] += 1; continue
            c = str(x.get('MunicipalityCode') or '').zfill(5); dn = nfkc(x.get('DistrictName'))
            o = names.get(c, {}).get(dn) or names.get(c, {}).get(re.sub(r'[一二三四五六七八九十\d]+丁目$', '', dn))
            matched['ok' if o else 'unmatched'] += 1
            recs.append([c, o, t, int(price), area, nfkc(x.get('FloorPlan')) or None, int(by_[:4]) if by_[:4].isdigit() else None,
                         f'{m.group(1)}Q{m.group(2)}', SRC.get(x.get('PriceCategory'), 't'), num(x.get('Area')) if t == 'house' else None])
    # drop unit-price outliers: under a fifth or over five times the town x type median (towns with 5+ priced sales)
    unit = defaultdict(list)
    for r in recs:
        if r[4]: unit[(r[0], r[2])].append(r[3] / r[4])
    med = {k: statistics.median(v) for k, v in unit.items() if len(v) >= 5}
    keep = []
    for r in recs:
        md = med.get((r[0], r[2]))
        if r[4] and md and not (md / 5 <= r[3] / r[4] <= md * 5): dropped['outlier'] += 1; continue
        keep.append(r)
    D = {'c': sorted({r[0] for r in keep}), 'type': ['condo', 'house', 'land'],
         'layout': sorted({r[5] for r in keep if r[5]}, key=lambda s: (re.sub(r'\D', '', s)[:1] or '9', len(s), s)),
         'period': sorted({r[7] for r in keep}), 'src': ['t', 'c']}
    ix = {k: {x: i for i, x in enumerate(v)} for k, v in D.items()}
    enc = lambda k, x: None if x is None else ix[k][x]
    rows = [[enc('c', c), o, enc('type', t), p, a, enc('layout', l), b, enc('period', q), enc('src', s), land] for c, o, t, p, a, l, b, q, s, land in keep]
    # Kanagawa's page keeps site/data/housing.json; its national rows go to a side file the Ask index reads
    path = os.path.join(HERE, 'out', 'ask', 'sales14.json') if pp == '14' else os.path.join(WEB, 'l', f'{pp}.json')
    out = json.load(open(path)) if os.path.exists(path) else {}
    out['dicts'] = D
    out['sales'] = {'cols': ['c', 'o', 'type', 'price', 'area', 'layout', 'built', 'period', 'src', 'land'], 'dictCols': ['c', 'type', 'layout', 'period', 'src'], 'rows': rows}
    out['salesAgg'] = {'cols': ['c', 'type', 'layout', 'areaBin', 'builtBin', 'n', 'sumPrice', 'sumArea', 'nArea'], 'rows': []}
    out['salesMeta'] = {'source': 'MLIT 不動産情報ライブラリ XIT001 (取引価格 + 成約価格)', 'period': f"{D['period'][0]}-{D['period'][-1]}", 'dropped': dict(dropped), 'oazaMatch': dict(matched)}
    json.dump(out, open(path, 'w'), ensure_ascii=False, separators=(',', ':'))
    print(pp, 'sales', len(rows), 'dropped', dict(dropped), 'neighbourhood match', dict(matched), file=sys.stderr)


if __name__ == '__main__':
    for pp in (sys.argv[1:] or [f'{i:02d}' for i in range(1, 48)]):
        build(pp.zfill(2))
