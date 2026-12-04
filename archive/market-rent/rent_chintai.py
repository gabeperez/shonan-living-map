"""CHINTAI market rent (NON-OFFICIAL) for every municipality with enough listings -> site/data/rent_chintai.json

Input: the latest raw/housing/chintai/<date>/rent.jsonl from build/scrapers/chintai_rent.py.
CHINTAI's site policy forbids unauthorised reuse/republication of its content: personal analysis only
unless CHINTAI agrees.
Run: python3 -I build/rent_chintai.py
"""
import glob, json, os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'site', 'data', 'rent_chintai.json')


def main():
    run = sorted(glob.glob(os.path.join(ROOT, 'raw', 'housing', 'chintai', '*', 'rent.jsonl')))[-1]
    date = os.path.basename(os.path.dirname(run))
    rows, names, prefs, seen = [], {}, set(), set()
    for line in open(run, encoding='utf-8'):
        d = json.loads(line)
        if (d['pref'], d['shubetsu'], d['madori']) in seen: continue
        seen.add((d['pref'], d['shubetsu'], d['madori'])); prefs.add(d['pref'])
        for c, name, rent in d['rows']:
            names[c] = name
            rows.append([c, d['building'], d['layout'], rent])
    rows.sort()
    out = {
        'meta': {
            'source': 'CHINTAI 家賃相場 (prefecture pages, https://www.chintai.net/<pref>/)', 'official': False,
            'fetched': date, 'level': 'municipality', 'prefectures': len(prefs), 'pages': len(seen),
            'notes': [
                'NON-OFFICIAL listing-portal market rate: CHINTAI computes it from all listings on its site located in the municipality and within 20 min walk of a station; recomputed daily; method otherwise undisclosed.',
                'rent = yen/month (CHINTAI shows 0.1 man-yen). Municipalities with too few listings for a building x layout combination are absent, not zero.',
                'layout groups are CHINTAI\'s own: 1R, 1K/1DK, 1LDK/2K/2DK, 2LDK/3K/3DK (no larger group). A "2-bedroom" filter is the 2LDK/3K/3DK group; 2K/2DK fall in the 1LDK/2K/2DK group.',
                'building: mansion = マンション, apart = アパート, house = 一戸建て・その他.',
                'CHINTAI site policy: no unauthorised use/reproduction/republication of its content.',
            ],
        },
        'names': names,
        'cols': ['c', 'building', 'layout', 'rent'],
        'rows': rows,
    }
    s = json.dumps(out, ensure_ascii=False, separators=(',', ':'))
    open(OUT, 'w', encoding='utf-8').write(s)
    print('wrote', OUT, len(s.encode()), 'bytes;', len(rows), 'rows;', len(names), 'municipalities;', len(prefs), 'prefectures')


if __name__ == '__main__':
    main()
