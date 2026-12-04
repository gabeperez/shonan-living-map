"""Official rent for every municipality in Japan -> site/data/rent_japan.json

Source: 総務省 令和5年住宅・土地統計調査 (Oct 2023), 住宅及び世帯に関する基本集計, tables 112-2 / 112-3 / 113 / 122-4
(the same national Excel files build/housing.py reads; see build/scrapers/fetch_official.sh).
Coverage: the survey tabulates all 市区 plus 町村 with population >= 15,000; smaller towns/villages are not published.
Run: python3 -I build/rent_national.py
"""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from housing import build_rent_official, xl_rows, SITE  # noqa: E402

OUT = os.path.join(SITE, 'rent_japan.json')


def main():
    cols, rows = build_rent_official(r'\d{5}')
    names = {}
    for c, lab, r in xl_rows('t112-3', r'\d{5}'):
        names[c] = str(r[1])[6:]
    out = {
        'meta': {
            'source': '総務省 令和5年住宅・土地統計調査 基本集計 tables 112-2, 112-3, 113, 122-4 (e-Stat toukei 00200522)',
            'url': 'https://www.e-stat.go.jp/stat-search/files?toukei=00200522&tstat=000001207800',
            'period': '2023-10-01', 'official': True, 'level': 'municipality (plus prefecture xx000 and national 00000)',
            'notes': [
                'Average monthly rent actually paid by current renter households (stock), not asking rent for new leases.',
                'avgRent excludes zero-rent households; avgRentIncl0 includes them; avgFee = 共益費・管理費 excl. zero.',
                'tenure: all / private (民営借家) / public (公営) / ur (UR・公社) / company (給与住宅). Tenure split (112-2) and room split (113) exist for 市区 only; 町村 get totals (112-3) and yen/m2 by tenure (122-4).',
                'rooms = 居住室数 (2LDK and 2DK = 3 rooms, 2K = 2).',
                'Sample survey: figures for small municipalities rest on few households and are rounded; the survey only publishes 町村 with >= 15,000 people.',
                'Ordinance-designated cities appear both as the city (e.g. 14100 Yokohama) and per ward.',
            ],
        },
        'names': names,
        'cols': cols, 'rows': rows,
    }
    s = json.dumps(out, ensure_ascii=False, separators=(',', ':'))
    open(OUT, 'w', encoding='utf-8').write(s)
    print('wrote', OUT, len(s.encode()), 'bytes;', len(rows), 'rows;', len({r[0] for r in rows}), 'areas')


if __name__ == '__main__':
    main()
