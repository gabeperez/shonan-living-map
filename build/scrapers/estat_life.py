"""Fetch the 'Life' indicators per municipality from e-Stat (社会・人口統計体系 市区町村データ, statsCode 00200502).

Writes raw/estat_life/<statsDataId>.json: {indicator: {area: [year, value, unit]}} keeping the latest year per area.
Key: ESTAT_APPID env var or ~/.config/estat/appid. Free API; a few calls per table.
"""
import json, os, sys, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, '..', '..', 'raw', 'estat_life')
TABLES = {
    '0000020101': ['A1101', 'A1301', 'A1303'],                       # population, under 15, 65+
    '0000020103': ['C120110', 'C120120'],                             # taxable income, taxpayers
    '0000020105': ['E2101', 'E3101', 'E2401', 'E2501'],              # schools, elementary teachers and pupils
    '0000020109': ['I1101', 'I1102', 'I5101', 'I5102', 'I5103'],     # life expectancy, hospitals, clinics, dentists
    '0000020110': ['J250302'],                                         # nurseries (basic return, 2018+)
}


def key():
    k = os.environ.get('ESTAT_APPID')
    if not k:
        with open(os.path.expanduser('~/.config/estat/appid')) as f: k = f.read().strip()
    return k


def fetch(sid, cats):
    out, start = {c: {} for c in cats}, 1
    while start:
        q = urllib.parse.urlencode({'appId': key(), 'statsDataId': sid, 'cdCat01': ','.join(cats), 'cdTimeFrom': '2015000000', 'limit': 100000, 'startPosition': start})
        d = json.load(urllib.request.urlopen(f'https://api.e-stat.go.jp/rest/3.0/app/json/getStatsData?{q}', timeout=120))['GET_STATS_DATA']
        if d['RESULT']['STATUS'] not in (0, 1): raise SystemExit(f"{sid}: {d['RESULT']['ERROR_MSG']}")
        sd = d['STATISTICAL_DATA']; vals = sd.get('DATA_INF', {}).get('VALUE', [])
        for v in vals if isinstance(vals, list) else [vals]:
            try: x = float(v['$'])
            except (ValueError, KeyError): continue
            yr = int(v['@time'][:4]); cur = out[v['@cat01']].get(v['@area'])
            if not cur or yr > cur[0]: out[v['@cat01']][v['@area']] = [yr, x, v.get('@unit', '')]
        start = sd['RESULT_INF'].get('NEXT_KEY'); time.sleep(1)
    return out


if __name__ == '__main__':
    os.makedirs(RAW, exist_ok=True)
    for sid, cats in TABLES.items():
        d = fetch(sid, cats)
        json.dump(d, open(os.path.join(RAW, sid + '.json'), 'w'), ensure_ascii=False)
        print(sid, {c: (len(v), max((y for y, *_ in v.values()), default=None)) for c, v in d.items()}, file=sys.stderr)
