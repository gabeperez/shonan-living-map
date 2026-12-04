"""2025 Census neighbourhood profiles -> japan/web/n/<city>.json, site/data/nb14.json, japan/out/nb_muni.json.

Input: raw/census2025_nb/<pp>_<table>.csv (build/scrapers/census25_nb.py). Keys follow build_pref.py:
neighbourhood (oaza) = city + 4-digit code, chome = city + code padded to 6. Areas the Census suppresses (秘匿) are left out.
Row per area: [pop, avgAge, kids%, old%, hh, alone%, pph, famKids%, own%, privRent%, detached%, tall%]
"""
import csv, glob, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, '..', 'raw', 'census2025_nb')
WEB = os.path.join(HERE, 'web', 'n')
COLS = ['pop', 'avgAge', 'kids', 'old', 'hh', 'alone', 'pph', 'famKids', 'own', 'privRent', 'detached', 'tall']
# counts summed for town, prefecture and Japan figures (shares are recomputed from these)
COUNT = ['pop', 'ageSum', 'u15', 'o65', 'hh', 'one', 'hhPersons', 'famKidsN', 'mainHh', 'ownN', 'privN', 'detN', 'tallN']


def num(x):
    if x == '-': return 0.0  # the Census prints zero as '-'
    try: return float(x.replace(',', ''))
    except (ValueError, AttributeError): return None


def table(pp, t):
    p = os.path.join(RAW, f'{pp}_{t}.csv')
    if not os.path.exists(p): return None, None
    R = list(csv.reader(open(p, encoding='cp932')))
    h = next(i for i, r in enumerate(R) if '市区町村コード' in r)
    hdr = R[h]; lab = [R[h][i] if R[h][i] not in ('-', '') else R[h - 1][i] for i in range(len(hdr))]
    return lab, R[h + 1:]


def rows(pp, t, first=None):
    lab, R = table(pp, t)
    if lab is None: return {}
    ic = lab.index('市区町村コード'); out = {}
    for r in R:
        if len(r) <= ic + 5 or not r[ic].isdigit(): continue
        if first is not None and r[ic - 1] != first: continue
        city, code, lvl = r[ic], r[ic + 1], r[ic + 2]
        if r[ic + 3] == '秘匿地域': continue
        d = dict(zip(lab, r))
        keys = []
        if lvl == '1': keys.append(('m', city))
        if lvl in ('2', '3'): keys.append(('o', city + code))
        if lvl in ('2', '4'): keys.append(('k', city + code.ljust(6, '0')))
        for k in keys: out[k] = d
    return out


def share(a, b): return round(a / b * 100, 1) if a is not None and b else None


def build(pp):
    T3, T52, T61, T71, T81 = rows(pp, '3', '総数'), rows(pp, '5-2'), rows(pp, '6-1', '総数'), rows(pp, '7-1'), rows(pp, '8-1')
    if not T3: return {}, {}
    area, counts = {}, {}
    for key in T3:
        a, b, c, d, e = T3.get(key, {}), T52.get(key, {}), T61.get(key, {}), T71.get(key, {}), T81.get(key, {})
        pop, avg = num(a.get('総数')), num(a.get('平均年齢'))
        u15, o65 = num(a.get('（再掲）15歳未満')), num(a.get('（再掲）65歳以上'))
        hh, one, pph = num(b.get('総数')), num(b.get('世帯人員が1人')), num(b.get('一般世帯の1世帯当たり人員'))
        fk, hh6 = num(c.get('うち夫婦と子供から成る世帯')), num(c.get('総数'))
        main, own, priv = num(d.get('主世帯')), num(d.get('持ち家')), num(d.get('民営の借家'))
        main8, det, tall = num(e.get('うち主世帯')), num(e.get('一戸建')), num(e.get('共同住宅（11階建以上）'))
        if not pop: continue
        area[key] = [int(pop), round(avg, 1) if avg else None, share(u15, pop), share(o65, pop), int(hh) if hh else None, share(one, hh), round(pph, 2) if pph else None,
                     share(fk, hh6), share(own, main), share(priv, main), share(det, main8), share(tall, main8)]
        if key[0] == 'm':
            counts[key[1]] = dict(zip(COUNT, [pop, (avg or 0) * pop, u15, o65, hh, one, (pph or 0) * (hh or 0), fk, main, own, priv, det, tall]))
    return area, counts


if __name__ == '__main__':
    os.makedirs(WEB, exist_ok=True)
    pps = sorted({os.path.basename(p)[:2] for p in glob.glob(os.path.join(RAW, '*_3.csv'))})
    if len(pps) < 47:
        # without all the raw tables this would overwrite good outputs with partial ones
        sys.exit(f'build_nb: raw tables for {len(pps)} of 47 prefectures in {RAW}; run build/scrapers/census25_nb.py first')
    allc, n_areas = {}, 0
    for pp in pps:
        area, counts = build(pp)
        allc.update(counts)
        by = {}
        for (kind, key), r in area.items():
            if kind == 'm': continue
            by.setdefault(key[:5], {'o': {}, 'k': {}})[kind][key] = r
        for city, d in by.items():
            json.dump(d, open(os.path.join(WEB, f'{city}.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
        if pp == '14':
            json.dump({'cols': COLS, **{c: d for c, d in by.items()}}, open(os.path.join(HERE, '..', 'site', 'data', 'nb14.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
        n_areas += len(area)
        print(pp, len(area), 'areas', len(by), 'towns', file=sys.stderr)
    json.dump({'cols': COLS, 'count': COUNT, 'm': allc}, open(os.path.join(HERE, 'out', 'nb_muni.json'), 'w'), separators=(',', ':'))
    print('prefectures', len(pps), 'areas', n_areas, 'towns with counts', len(allc), file=sys.stderr)
