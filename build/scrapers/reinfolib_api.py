"""Fetch MLIT 不動産情報ライブラリ XIT001 (取引価格 + 成約価格) with your own free API key.

Key: env REINFOLIB_KEY, or the first line of ~/.config/reinfolib/key (chmod 600). Never commit it.
Docs: https://www.reinfolib.mlit.go.jp/help/apiManual/xit001/
  GET https://www.reinfolib.mlit.go.jp/ex-api/external/XIT001?year=YYYY&quarter=N&area=NN[&priceClassification=01|02]
  header Ocp-Apim-Subscription-Key; response is gzip JSON {"status":"OK","data":[...]}.
  Omitting priceClassification returns both 取引価格 and 成約価格 (成約 exists from 2021).

  python3 -I build/scrapers/reinfolib_api.py --from 2021Q3 --to 2026Q2 14            # Kanagawa
  python3 -I build/scrapers/reinfolib_api.py --from 2021Q3 --to 2026Q2 all           # all 47 (940 calls)
  python3 -I build/scrapers/reinfolib_api.py --csv 14 > raw/housing/reinfolib/api_14.csv
      (--csv writes the same columns as the web CSV download, UTF-8, so build/housing.py can read it)

Raw responses: raw/housing/reinfolib_api/<NN>/<YYYY>Q<N>.json.gz. Resumable; 1 call per second.
NOTE: written 2026-12-04 from the API manual; not yet run against the live API (no key at the time).
"""
import argparse, csv, glob, gzip, json, os, sys, time, urllib.request

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
OUT = os.path.join(ROOT, 'raw', 'housing', 'reinfolib_api')
URL = 'https://www.reinfolib.mlit.go.jp/ex-api/external/XIT001'

# API field -> web-CSV column (build/housing.py reads these names). The API has no nearest-station fields.
CSV_COLS = [('Type', '種類'), ('PriceCategory', '価格情報区分'), ('Region', '地域'), ('MunicipalityCode', '市区町村コード'),
            ('Prefecture', '都道府県名'), ('Municipality', '市区町村名'), ('DistrictName', '地区名'), (None, '最寄駅：名称'),
            (None, '最寄駅：距離（分）'), ('TradePrice', '取引価格（総額）'), ('PricePerUnit', '坪単価'), ('FloorPlan', '間取り'),
            ('Area', '面積（㎡）'), ('UnitPrice', '取引価格（㎡単価）'), ('LandShape', '土地の形状'), ('Frontage', '間口'),
            ('TotalFloorArea', '延床面積（㎡）'), ('BuildingYear', '建築年'), ('Structure', '建物の構造'), ('Use', '用途'),
            ('Purpose', '今後の利用目的'), ('Direction', '前面道路：方位'), ('Classification', '前面道路：種類'),
            ('Breadth', '前面道路：幅員（ｍ）'), ('CityPlanning', '都市計画'), ('CoverageRatio', '建ぺい率（％）'),
            ('FloorAreaRatio', '容積率（％）'), ('Period', '取引時期'), ('Renovation', '改装'), ('Remarks', '取引の事情等'),
            ('DistrictCode', '地区コード')]


def key():
    k = os.environ.get('REINFOLIB_KEY')
    if not k:
        p = os.path.expanduser('~/.config/reinfolib/key')
        if os.path.exists(p):
            k = open(p).readline().strip()
    if not k:
        sys.exit('set REINFOLIB_KEY or write the key to ~/.config/reinfolib/key')
    return k


def quarters(a, b):
    y, q = int(a[:4]), int(a[-1]); y2, q2 = int(b[:4]), int(b[-1])
    while (y, q) <= (y2, q2):
        yield y, q
        q += 1
        if q == 5: y, q = y + 1, 1


def fetch(k, pref, y, q):
    req = urllib.request.Request(f'{URL}?year={y}&quarter={q}&area={pref}&language=ja',
                                 headers={'Ocp-Apim-Subscription-Key': k, 'Accept-Encoding': 'gzip'})
    with urllib.request.urlopen(req, timeout=120) as r:
        raw = r.read()
    if raw[:2] == b'\x1f\x8b':
        raw = gzip.decompress(raw)
    return json.loads(raw)


def to_csv(pref):
    w = csv.writer(sys.stdout)
    w.writerow([c for _, c in CSV_COLS])
    for f in sorted(glob.glob(os.path.join(OUT, pref, '*.json.gz'))):
        for d in json.load(gzip.open(f, 'rt', encoding='utf-8')).get('data', []):
            w.writerow(['' if a is None else d.get(a, '') for a, _ in CSV_COLS])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('prefs', nargs='+', help='2-digit codes, or "all"')
    ap.add_argument('--from', dest='frm', default='2021Q3')
    ap.add_argument('--to', default='2026Q2')
    ap.add_argument('--csv', action='store_true')
    a = ap.parse_args()
    prefs = [f'{i:02d}' for i in range(1, 48)] if a.prefs == ['all'] else [p.zfill(2) for p in a.prefs]
    if a.csv:
        for p in prefs: to_csv(p)
        return
    k = key()
    for p in prefs:
        os.makedirs(os.path.join(OUT, p), exist_ok=True)
        for y, q in quarters(a.frm, a.to):
            path = os.path.join(OUT, p, f'{y}Q{q}.json.gz')
            if os.path.exists(path): continue
            try:
                d = fetch(k, p, y, q)
            except Exception as e:
                print('ERR', p, y, q, e, file=sys.stderr, flush=True); time.sleep(5); continue
            with gzip.open(path, 'wt', encoding='utf-8') as f:
                json.dump(d, f, ensure_ascii=False)
            print(p, f'{y}Q{q}', d.get('status'), len(d.get('data', [])), flush=True)
            time.sleep(1)


if __name__ == '__main__':
    main()
