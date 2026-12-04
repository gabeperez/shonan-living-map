"""Polite fetch of CHINTAI 家賃相場 tables for every prefecture (NON-OFFICIAL source).

One HTMX endpoint per prefecture returns the market rent of every municipality that has
enough listings, for one building type x layout group:
  POST https://www.chintai.net/api/rent/change/pref/   prefKey=<slug>&shubetsu=<1..3>&madori=<1..4>
  shubetsu: 2 マンション, 1 アパート, 3 一戸建て・その他
  madori:   1 ワンルーム, 2 1K/1DK, 3 1LDK/2K/2DK, 4 2LDK/3K/3DK
CHINTAI: computed from all current listings within 20 min walk of a station; recomputed daily.
robots.txt (checked 2026-12-04) disallows only /inquiry/. 47 x 12 = 564 requests, >=3 s apart.

Usage: python3 -I build/scrapers/chintai_rent.py [pref-slug ...]     (default: all 47)
Writes raw/housing/chintai/<date>/<slug>_<shubetsu>_<madori>.html and rent.jsonl. Resumable.
"""
import json, os, re, sys, time, urllib.parse, urllib.request

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
DATE = time.strftime('%Y-%m-%d')
OUT = os.path.join(ROOT, 'raw', 'housing', 'chintai', DATE)
PREFS = ['hokkaido', 'aomori', 'iwate', 'miyagi', 'akita', 'yamagata', 'fukushima', 'ibaraki', 'tochigi', 'gunma',
         'saitama', 'chiba', 'tokyo', 'kanagawa', 'niigata', 'toyama', 'ishikawa', 'fukui', 'yamanashi', 'nagano',
         'gifu', 'shizuoka', 'aichi', 'mie', 'shiga', 'kyoto', 'osaka', 'hyogo', 'nara', 'wakayama', 'tottori',
         'shimane', 'okayama', 'hiroshima', 'yamaguchi', 'tokushima', 'kagawa', 'ehime', 'kochi', 'fukuoka', 'saga',
         'nagasaki', 'kumamoto', 'oita', 'miyazaki', 'kagoshima', 'okinawa']
SHUBETSU = {'2': 'mansion', '1': 'apart', '3': 'house'}
MADORI = {'1': '1R', '2': '1K/1DK', '3': '1LDK/2K/2DK', '4': '2LDK/3K/3DK'}
DELAY = 3.0
UA = 'Mozilla/5.0 (personal research map; ~1 req/3s)'


def post(slug, sh, md):
    data = urllib.parse.urlencode({'prefKey': slug, 'shubetsu': sh, 'madori': md}).encode()
    req = urllib.request.Request('https://www.chintai.net/api/rent/change/pref/', data=data, method='POST',
                                 headers={'User-Agent': UA, 'HX-Request': 'true', 'Referer': f'https://www.chintai.net/{slug}/',
                                          'Content-Type': 'application/x-www-form-urlencoded'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode('utf-8', 'replace')


def parse(s):
    rows = re.findall(r'href="/list/area/[a-z]+/(\d{5})/"[^>]*>([^<]+)</a>\s*</td>\s*<td[^>]*>.*?'
                      r'class="c-rent-price__price">([\d.]+)万円', s, re.S)
    return [[c, name.strip(), int(round(float(v) * 10000))] for c, name, v in rows]


def main():
    prefs = sys.argv[1:] or PREFS
    os.makedirs(OUT, exist_ok=True)
    jl = os.path.join(OUT, 'rent.jsonl')
    done = set()
    if os.path.exists(jl):
        for line in open(jl, encoding='utf-8'):
            d = json.loads(line); done.add((d['pref'], d['shubetsu'], d['madori']))
    with open(jl, 'a', encoding='utf-8') as f:
        for slug in prefs:
            for sh in SHUBETSU:
                for md in MADORI:
                    if (slug, sh, md) in done: continue
                    try:
                        s = post(slug, sh, md)
                    except Exception as e:
                        print('ERR', slug, sh, md, e, file=sys.stderr, flush=True); time.sleep(DELAY * 3); continue
                    open(os.path.join(OUT, f'{slug}_{sh}_{md}.html'), 'w', encoding='utf-8').write(s)
                    rows = parse(s)
                    nodata = 'データが不足' in s
                    f.write(json.dumps({'pref': slug, 'shubetsu': sh, 'madori': md, 'building': SHUBETSU[sh],
                                        'layout': MADORI[md], 'fetched': DATE, 'rows': rows, 'nodata': nodata},
                                       ensure_ascii=False) + '\n'); f.flush()
                    print(slug, sh, md, len(rows), flush=True)
                    time.sleep(DELAY)


if __name__ == '__main__':
    main()
