"""Download 2025 Census small-area tables (小地域集計) for every prefecture from e-Stat.

Tables: 3 age (5-year) + average age, 5-2 household size, 6-1 family type, 7-1 housing tenure, 8-1 building type.
Writes raw/census2025_nb/<pp>_<table>.csv (cp932, as published). Skips files already present. 1 request per second.
"""
import json, os, re, sys, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, '..', '..', 'raw', 'census2025_nb')
WANT = {'3': '_3_', '5-2': '_5-2_', '6-1': '_6-1_', '7-1': '_7-1_', '8-1': '_8-1_'}


def key():
    k = os.environ.get('ESTAT_APPID')
    if not k:
        with open(os.path.expanduser('~/.config/estat/appid')) as f: k = f.read().strip()
    return k


def catalog():
    out, start = [], 1
    while start:
        q = urllib.parse.urlencode({'appId': key(), 'statsCode': '00200521', 'surveyYears': 2025, 'limit': 100, 'startPosition': start})
        d = json.load(urllib.request.urlopen(f'https://api.e-stat.go.jp/rest/3.0/app/json/getDataCatalog?{q}', timeout=120))['GET_DATA_CATALOG']['DATA_CATALOG_LIST_INF']
        out += d['DATA_CATALOG_INF']; start = d['RESULT_INF'].get('NEXT_KEY'); time.sleep(1)
    return out


if __name__ == '__main__':
    os.makedirs(RAW, exist_ok=True)
    only = set(sys.argv[1:])
    got = 0
    for t in catalog():
        name = t['DATASET']['TITLE']['NAME']
        m = re.search(r'小地域集計.*?_(\d{2})：', name)
        if not m: continue
        pp = m.group(1)
        if only and pp not in only: continue
        R = t['RESOURCES']['RESOURCE']; R = R if isinstance(R, list) else [R]
        for r in R:
            tn = r['TITLE']['NAME'] if isinstance(r['TITLE'], dict) else str(r['TITLE'])
            for tid, pat in WANT.items():
                if pat in tn and '町丁' in tn:
                    path = os.path.join(RAW, f'{pp}_{tid}.csv')
                    if os.path.exists(path) and os.path.getsize(path) > 1000: continue
                    data = urllib.request.urlopen(r['URL'], timeout=300).read()
                    open(path, 'wb').write(data); got += 1; time.sleep(1)
    print('downloaded', got, 'files;', len(os.listdir(RAW)), 'in', RAW, file=sys.stderr)
