"""Life indicators per municipality, prefecture and Japan -> site/data/life.json.

Input: raw/estat_life/*.json from build/scrapers/estat_life.py (社会・人口統計体系 市区町村データ, e-Stat).
Designated-city wards have no taxable-income row; they get their city's figure and a flag.
"""
import json, os

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, '..', 'raw', 'estat_life')
OUT = os.path.join(HERE, '..', 'site', 'data', 'life.json')

R = {}
for f in os.listdir(RAW):
    if f.endswith('.json'): R.update(json.load(open(os.path.join(RAW, f))))

IND_JA = {"inc": "納税義務者1人あたり課税対象所得", "clin": "人口1万人あたり一般診療所数", "hosp": "人口10万人あたり病院数", "dent": "人口1万人あたり歯科診療所数", "nurs": "15歳未満人口1万人あたり保育所等数", "ppt": "小学校教員1人あたり児童数", "kids": "15歳未満人口の割合", "old": "65歳以上人口の割合", "avgAge": "平均年齢", "alone": "単身世帯の割合", "famKids": "夫婦と子供の世帯の割合", "own": "持ち家世帯の割合", "detached": "一戸建に住む世帯の割合", "tall": "11階建以上の共同住宅に住む世帯の割合", "lifeF": "平均寿命（女性）", "lifeM": "平均寿命（男性）", "schools": "小学校・中学校の数"}
IND = [  # key, label, unit, decimals
    ('inc', 'Income per taxpayer', 'yen a year', 0),
    ('clin', 'Clinics per 10,000 residents', 'per 10k', 1),
    ('hosp', 'Hospitals per 100,000 residents', 'per 100k', 1),
    ('dent', 'Dentists per 10,000 residents', 'per 10k', 1),
    ('nurs', 'Nurseries per 10,000 children under 15', 'per 10k', 0),
    ('ppt', 'Pupils per elementary-school teacher', 'pupils', 1),
    ('kids', 'Children under 15, share of residents', '%', 1),
    ('old', 'Residents 65 and over, share', '%', 1),
    ('avgAge', 'Average age', 'years', 1),
    ('alone', 'Living alone, share of households', '%', 1),
    ('famKids', 'Couples with children, share of households', '%', 1),
    ('own', 'Homeowners, share of households', '%', 1),
    ('detached', 'Detached houses, share of households', '%', 1),
    ('tall', 'High-rise flats (11+ floors), share of households', '%', 1),
    ('lifeF', 'Life expectancy at birth, women', 'years', 1),
    ('lifeM', 'Life expectancy at birth, men', 'years', 1),
    ('schools', 'Elementary and junior high schools', 'schools', 0),
]


def g(code, a):
    x = R.get(a, {}).get(code)
    return x[1] if x else None


def div(a, b, k=1.0):
    return round(a / b * k, 3) if a is not None and b else None


INC = R['C120110']


def parent(code):
    # designated-city ward -> its city: the nearest lower code in the same block that ends in 0 and has its own income row
    c = [p for p in INC if p[:3] == code[:3] and p < code and p.endswith('0') and code[2] == '1']
    return max(c) if c else None


def row(code):
    pop, kids = g(code, 'A1101'), g(code, 'A1301')
    ward = False
    inc = div(g(code, 'C120110'), g(code, 'C120120'), 1000)
    if inc is None and parent(code):
        pc = parent(code); inc = div(g(pc, 'C120110'), g(pc, 'C120120'), 1000); ward = inc is not None
    e1, e2 = g(code, 'E2101'), g(code, 'E3101')
    v = {'inc': round(inc) if inc else None, 'clin': div(g(code, 'I5102'), pop, 1e4), 'hosp': div(g(code, 'I5101'), pop, 1e5),
         'dent': div(g(code, 'I5103'), pop, 1e4), 'nurs': div(g(code, 'J250302'), kids, 1e4), 'ppt': div(g(code, 'E2501'), g(code, 'E2401')),
         'kids': div(kids, pop, 100), 'old': div(g(code, 'A1303'), pop, 100), 'lifeF': g(code, 'I1102'), 'lifeM': g(code, 'I1101'),
         'schools': (e1 or 0) + (e2 or 0) if e1 is not None or e2 is not None else None}
    v.update({k: x for k, x in census([code]).items() if x is not None})
    for k in CENSUS: v.setdefault(k, None)
    if not pop and all(x is None for x in v.values()): return None
    return [v[k] for k, *_ in IND] + [1 if ward else 0]


# 2025 Census town counts (japan/build_nb.py); they replace the 2020 age shares where present
_nb = os.path.join(HERE, 'out', 'nb_muni.json')
NB = json.load(open(_nb))['m'] if os.path.exists(_nb) else {}
CENSUS = ('kids', 'old', 'avgAge', 'alone', 'famKids', 'own', 'detached', 'tall')


def census(codes):
    t = {}
    for c in codes:
        for k, v in (NB.get(c) or {}).items(): t[k] = t.get(k, 0) + (v or 0)
    if not t.get('pop'): return {}
    sh = lambda a, b: round(t[a] / t[b] * 100, 3) if t.get(b) else None
    return {'kids': sh('u15', 'pop'), 'old': sh('o65', 'pop'), 'avgAge': round(t['ageSum'] / t['pop'], 2), 'alone': sh('one', 'hh'),
            'famKids': sh('famKidsN', 'hh'), 'own': sh('ownN', 'mainHh'), 'detached': sh('detN', 'mainHh'), 'tall': sh('tallN', 'mainHh')}


UNITS = [m['c'] for m in json.load(open(os.path.join(HERE, 'out', 'ask', 'ask.json')))['munis']]


def agg(codes):
    # sums counts over map units; income uses each ward's city once
    S = lambda a, cs: sum(g(c, a) or 0 for c in cs)
    pop, kids = S('A1101', codes), S('A1301', codes)
    ic = sorted({c if g(c, 'C120110') is not None else parent(c) for c in codes} - {None})
    w = [(g(c, 'A1101') or 0, g(c, 'I1102'), g(c, 'I1101')) for c in codes]
    le = lambda i: round(sum(x[0] * x[i] for x in w if x[i]) / sum(x[0] for x in w if x[i]), 1) if any(x[i] for x in w) else None
    v = {'inc': round(div(S('C120110', ic), S('C120120', ic), 1000) or 0) or None, 'clin': div(S('I5102', codes), pop, 1e4), 'hosp': div(S('I5101', codes), pop, 1e5),
         'dent': div(S('I5103', codes), pop, 1e4), 'nurs': div(S('J250302', codes), kids, 1e4), 'ppt': div(S('E2501', codes), S('E2401', codes)),
         'kids': div(kids, pop, 100), 'old': div(S('A1303', codes), pop, 100), 'lifeF': le(1), 'lifeM': le(2), 'schools': S('E2101', codes) + S('E3101', codes)}
    v.update({k: x for k, x in census(codes).items() if x is not None})
    for k in CENSUS: v.setdefault(k, None)
    return [v[k] for k, *_ in IND] + [0]


areas = set()
for a in R.values(): areas |= set(a)
out = {'cols': [k for k, *_ in IND] + ['wardIncome'], 'ind': [{'k': k, 'label': l, 'ja': IND_JA[k], 'unit': u, 'dp': d} for k, l, u, d in IND],
       'm': {}, 'p': {pp: agg([c for c in UNITS if c[:2] == pp]) for pp in sorted({c[:2] for c in UNITS})}, 'j': agg(UNITS),
       'years': {k: max(y for y, *_ in R[k].values()) for k in R},
       'source': '総務省統計局「社会・人口統計体系 市区町村データ」(e-Stat 00200502): 課税状況調, 学校基本調査, 医療施設調査, 社会福祉施設等調査, 市区町村別生命表; age, households and housing: 令和7年国勢調査 小地域集計 (1 Oct 2025)', 'sourceJa': '総務省統計局「社会・人口統計体系 市区町村データ」（e-Stat 00200502）：課税状況等の調、学校基本調査、医療施設調査、社会福祉施設等調査、市区町村別生命表。年齢・世帯・住宅：令和7年国勢調査 小地域集計（2025年10月1日）', 'census2025': bool(NB)}
for c in UNITS:
    r = row(c)
    if r: out['m'][c] = r
json.dump(out, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
print('life.json', os.path.getsize(OUT) // 1024, 'KB', len(out['m']), 'municipalities', len(out['p']), 'prefectures', out['years'])
