"""Polite fetch of SUUMO 家賃相場 (market-rate) tables, city level. NON-OFFICIAL source.

robots.txt (checked 2026-12-04) does not disallow /chintai/soba/ or /jj/chintai/kensaku/FR301FB035/.
SUUMO terms (Art. 2): content may not be used beyond private use without Recruit's consent, so treat the
output as personal-analysis data; get permission before republishing it.

One page = one city x building type (ts) x walk band (et) x age band (cn), listing all layouts.
  --grid full : ts {1 mansion, 2 apart} x et {5,10,15,20} x cn {0,5,10,15,20,30}  = 48 pages/city
  --grid lite : ts {1, 2} x et {10} x cn {5,15,30}                                   =  6 pages/city
Cities: explicit 5-digit codes, or --from-chintai (every municipality with data in the latest
raw/housing/chintai/<date>/rent.jsonl, i.e. places that actually have rental listings).

  python3 -I build/scrapers/suumo_soba.py 14205 14301            # full grid (the Shonan run)
  python3 -I build/scrapers/suumo_soba.py --grid lite --from-chintai --out raw/housing/suumo_japan

One request every >=3 s, single connection. Resumable (skips pages already in soba.jsonl).
"""
import argparse, glob, gzip, http.cookiejar, json, os, re, sys, time, urllib.request

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
SHONAN = ['14205', '14207', '14204', '14208', '14301', '14203', '14321', '14341', '14342', '14206', '14211', '14214']
# SUUMO prefecture slugs in JIS order 01..47 (note SUUMO spells Gunma "gumma")
SLUG = ['hokkaido', 'aomori', 'iwate', 'miyagi', 'akita', 'yamagata', 'fukushima', 'ibaraki', 'tochigi', 'gumma',
        'saitama', 'chiba', 'tokyo', 'kanagawa', 'niigata', 'toyama', 'ishikawa', 'fukui', 'yamanashi', 'nagano',
        'gifu', 'shizuoka', 'aichi', 'mie', 'shiga', 'kyoto', 'osaka', 'hyogo', 'nara', 'wakayama', 'tottori',
        'shimane', 'okayama', 'hiroshima', 'yamaguchi', 'tokushima', 'kagawa', 'ehime', 'kochi', 'fukuoka', 'saga',
        'nagasaki', 'kumamoto', 'oita', 'miyazaki', 'kagoshima', 'okinawa']
GRIDS = {
    'full': (['1', '2'], ['5', '10', '15', '20'], ['0', '5', '10', '15', '20', '30']),
    'lite': (['1', '2'], ['10'], ['5', '15', '30']),
}
DELAY = 3.0

cj = http.cookiejar.CookieJar()
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))


def get(url, ref):
    op.addheaders = [('User-Agent', 'Mozilla/5.0 (personal research map; ~1 req/3s)'), ('Referer', ref)]
    with op.open(url, timeout=30) as r:
        return r.read().decode('utf-8', 'replace')


def parse(s):
    title = (re.findall(r'<title>(.*?)</title>', s, re.S) or [''])[0]
    rows = re.findall(r'<tr class="[^"]*"(?: data-value="([\d.]+)")?>\s*<td>([^<]+)</td>', s)
    upd = (re.findall(r'(\d{4}年\d+月\d+日)更新', s) or [None])[0]
    sel = re.findall(r'<option value="(\d+)" selected="selected">', s)
    ts = re.findall(r'name="ts" value="(\d)" checked', s)
    return {'title': title, 'updated': upd, 'selected': sel, 'tsChecked': ts,
            'rows': [[lay.strip(), float(v) if v else None] for v, lay in rows]}


def chintai_cities():
    runs = sorted(glob.glob(os.path.join(ROOT, 'raw', 'housing', 'chintai', '*', 'rent.jsonl')))
    if not runs:
        sys.exit('no CHINTAI run found; run build/scrapers/chintai_rent.py first')
    cs = set()
    for line in open(runs[-1], encoding='utf-8'):
        cs.update(r[0] for r in json.loads(line)['rows'])
    return sorted(cs)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cities', nargs='*')
    ap.add_argument('--grid', choices=GRIDS, default='full')
    ap.add_argument('--from-chintai', action='store_true')
    ap.add_argument('--out', default=os.path.join(ROOT, 'raw', 'housing', 'suumo'))
    a = ap.parse_args()
    cities = chintai_cities() if a.from_chintai else (a.cities or SHONAN)
    TS, ET, CN = GRIDS[a.grid]
    os.makedirs(os.path.join(a.out, 'html'), exist_ok=True)
    jl = os.path.join(a.out, 'soba.jsonl')
    done = set()
    if os.path.exists(jl):
        for line in open(jl, encoding='utf-8'):
            d = json.loads(line); done.add((d['c'], d['ts'], d['et'], d['cn']))
    todo = [(c, ts, et, cn) for c in cities for ts in TS for et in ET for cn in CN if (c, ts, et, cn) not in done]
    print(f'{len(cities)} cities, grid {a.grid}: {len(todo)} pages to fetch (~{len(todo) * (DELAY + 1) / 3600:.1f} h)', flush=True)
    ar_cache = {}
    with open(jl, 'a', encoding='utf-8') as f:
        for c, ts, et, cn in todo:
            pref = int(c[:2]); slug = SLUG[pref - 1]
            pref_url = f'https://suumo.jp/chintai/soba/{slug}/'
            if slug not in ar_cache:   # prefecture page: sets the session cookie and tells us SUUMO's region code
                s = get(pref_url, 'https://suumo.jp/chintai/soba/')
                m = re.search(r'name="ar" value="(\d{3})"', s)
                ar_cache[slug] = m.group(1) if m else None
                time.sleep(DELAY)
            if not ar_cache[slug]:
                print('ERR no region code for', slug, file=sys.stderr, flush=True); continue
            url = (f'https://suumo.jp/jj/chintai/kensaku/FR301FB035/?ar={ar_cache[slug]}&bs=040&ta={c[:2]}'
                   f'&sc={c}&ts={ts}&et={et}&cn={cn}')
            try:
                s = get(url, pref_url)
            except Exception as e:
                print('ERR', url, e, file=sys.stderr, flush=True); time.sleep(DELAY * 3); continue
            with gzip.open(os.path.join(a.out, 'html', f'{c}_{ts}_{et}_{cn}.html.gz'), 'wt', encoding='utf-8') as h:
                h.write(s)
            d = {'c': c, 'ts': ts, 'et': et, 'cn': cn, 'url': url, 'fetched': time.strftime('%Y-%m-%d'), **parse(s)}
            f.write(json.dumps(d, ensure_ascii=False) + '\n'); f.flush()
            print(c, ts, et, cn, d['title'][:30], len(d['rows']), flush=True)
            time.sleep(DELAY)


if __name__ == '__main__':
    main()
