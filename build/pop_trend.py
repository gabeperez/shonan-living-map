#!/usr/bin/env python3
"""Build site/data/popTrend.json: population history + IPSS projections per Kanagawa municipality.

Inputs (all under raw/poptrend/, fetched from official free sources):
  estat/mic_YYYY_{old,tot,jp,for}.xls[x]  MIC 住民基本台帳に基づく人口、人口動態及び世帯数 (e-Stat toukei 00200241), 市区町村別
  census/census_ts6_14.xlsx                国勢調査 時系列データ 第6表 (神奈川県), census totals 1980-2020
  census/major_results_{2020,2025}.xlsx    国勢調査 都道府県・市区町村別の主な結果 (total, 日本人, 外国人)
  ipss/ipss_14.xlsx                        IPSS 日本の地域別将来推計人口（令和5(2023)年推計）神奈川県

Needs openpyxl, plus xlrd for the pre-2021 MIC .xls files.
Values are copied as published. Nothing is interpolated; gaps are null.
"""
import glob, json, os, re, sys

import openpyxl
import xlrd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'raw', 'poptrend')
OUT = os.path.join(ROOT, 'site', 'data', 'popTrend.json')

kana = json.load(open(os.path.join(ROOT, 'site', 'data', 'kanagawa.json'), encoding='utf-8'))
MUNI = [f['properties']['c'] for f in kana['features']]
# Designated-city totals are not features in kanagawa.json but are handy for the app.
CITY = ['14100', '14130', '14150']
PREF = '14000'
CODES = MUNI + CITY + [PREF]


def rows(path):
    if path.endswith('.xls'):
        s = xlrd.open_workbook(path).sheet_by_index(0)
        return [s.row_values(i) for i in range(s.nrows)]
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    return [list(r) for r in wb.worksheets[0].iter_rows(values_only=True)]


def as_int(v):
    if isinstance(v, (int, float)):
        return int(round(v))
    return None


# ---------------- MIC resident register ----------------
# key: (year, kind) -> {code5: population 計}
mic = {}
for path in sorted(glob.glob(os.path.join(RAW, 'estat', 'mic_*'))):
    m = re.match(r'mic_(\d{4})_(old|tot|jp|for)\.', os.path.basename(path))
    if not m:
        continue
    y, kind = int(m.group(1)), m.group(2)
    d = {}
    for r in rows(path):
        c6 = str(r[0]).strip()
        if not re.fullmatch(r'14\d{4}', c6):
            continue
        v = as_int(r[5])  # column 5 = 人口 計 in every vintage
        if v is None:
            continue
        c = c6[:5]
        # Sagamihara was code 14209 until it became a designated city (2010-04-01).
        # Its boundary matches today's from the 2007-03-11 Tsukui mergers onward.
        if c == '14209':
            if y >= 2007:  # 31 Mar 2007 is the first register date after the 2007-03-11 merger
                d['14150'] = v
            continue
        d[c] = v
    mic[(y, kind)] = d

YEARS = sorted({y for y, _ in mic})


def mic_series(code):
    tot, jp, fo = [], [], []
    for y in YEARS:
        if (y, 'tot') in mic:
            tot.append(mic[(y, 'tot')].get(code))
            jp.append(mic[(y, 'jp')].get(code))
            fo.append(mic[(y, 'for')].get(code))
        else:  # 2000-2012: register covered Japanese nationals only
            tot.append(None)
            jp.append(mic[(y, 'old')].get(code))
            fo.append(None)
    return {'years': YEARS, 'total': tot, 'jp': jp, 'for': fo}


# ---------------- Census ----------------
census = {c: {} for c in CODES}  # code -> year -> dict
wb = openpyxl.load_workbook(os.path.join(RAW, 'census', 'census_ts6_14.xlsx'), read_only=True, data_only=True)
TS_SHEETS = {'平成12年': 2000, '平成17年': 2005, '平成22年': 2010, '平成27年_原数値': 2015}
for name, y in TS_SHEETS.items():
    for r in wb[name].iter_rows(values_only=True):
        code = str(r[2]).strip() if r[2] is not None else ''
        if not re.fullmatch(r'14\d{3}', code):
            continue
        if code == '14209':
            continue  # pre-designation Sagamihara on its old (pre-2006/07 merger) boundary: not comparable
        v = as_int(r[4])
        if v is not None and code in census:
            census[code][y] = {'total': v}

for y in (2020, 2025):
    for r in rows(os.path.join(RAW, 'census', f'major_results_{y}.xlsx')):
        m = re.match(r'(14\d{3})_', str(r[1] or ''))
        if not m or m.group(1) not in census:
            continue
        census[m.group(1)][y] = {'total': as_int(r[4]), 'jp': as_int(r[33]), 'for': as_int(r[34])}

CENSUS_YEARS = [2000, 2005, 2010, 2015, 2020, 2025]


def census_series(code):
    d = census.get(code, {})
    return {
        'years': CENSUS_YEARS,
        'total': [d.get(y, {}).get('total') for y in CENSUS_YEARS],
        'jp': [d.get(y, {}).get('jp') for y in CENSUS_YEARS],
        'for': [d.get(y, {}).get('for') for y in CENSUS_YEARS],
    }


# ---------------- IPSS 2023 projections ----------------
ipss = {}
wb = openpyxl.load_workbook(os.path.join(RAW, 'ipss', 'ipss_14.xlsx'), read_only=True, data_only=True)
for ws in wb.worksheets:
    code = ws.title.split('_')[0]
    rr = [list(r) for r in ws.iter_rows(values_only=True)]
    hdr = next(r for r in rr if r[0] == '男女計')
    years = [int(str(h).rstrip('年')) for h in hdr[1:8]]
    total = None
    g = {'0_14': [0] * 7, '15_64': [0] * 7, '65p': [0] * 7}
    for r in rr:
        lab = r[0]
        if not isinstance(lab, str):
            continue
        vals = [as_int(v) for v in r[1:8]]
        if lab == '総数':
            total = vals
            continue
        m = re.match(r'(\d+)', lab)
        if not m or '歳' not in lab:
            continue
        a = int(m.group(1))
        k = '0_14' if a < 15 else '15_64' if a < 65 else '65p'
        g[k] = [x + v for x, v in zip(g[k], vals)]
    sums = [sum(g[k][i] for k in g) for i in range(7)]
    if sums != total:
        print('IPSS age sum mismatch', code, sums, total, file=sys.stderr)
    ipss[code] = {
        'years': years,
        'total': total,
        # shares in % of total, 1 decimal
        'age': {k: [round(100 * v / t, 1) for v, t in zip(g[k], total)] for k in g},
    }

missing_ipss = [c for c in MUNI if c not in ipss]

# ---------------- assemble ----------------
hist = {}
for c in MUNI + CITY:
    h = mic_series(c)
    h['census'] = census_series(c)
    hist[c] = h

out = {
    'meta': {
        'built': __import__('datetime').date.today().isoformat(),
        'sources': [
            {'id': 'mic', 'name': '総務省「住民基本台帳に基づく人口、人口動態及び世帯数」市区町村別（e-Stat 政府統計コード 00200241）',
             'url': 'https://www.e-stat.go.jp/stat-search/files?toukei=00200241&tstat=000001039591',
             'used_for': 'hist.total / hist.jp / hist.for'},
            {'id': 'census_ts', 'name': '総務省統計局「国勢調査 時系列データ」第6表 神奈川県（昭和55年～令和2年）',
             'url': 'https://www.e-stat.go.jp/stat-search/files?toukei=00200521&tstat=000001011777',
             'used_for': 'hist.*.census.total 2000-2015'},
            {'id': 'census_major', 'name': '総務省統計局「国勢調査 都道府県・市区町村別の主な結果」令和2年・令和7年',
             'url': 'https://www.e-stat.go.jp/stat-search/files?toukei=00200521',
             'used_for': 'hist.*.census total/jp/for 2020 and 2025'},
            {'id': 'ipss', 'name': '国立社会保障・人口問題研究所『日本の地域別将来推計人口（令和5(2023)年推計）』神奈川県 男女・年齢（5歳）階級別推計結果',
             'url': 'https://www.ipss.go.jp/pp-shicyoson/j/shicyoson23/3kekka/Municipalities.asp',
             'used_for': 'ipss.*'},
            {'id': 'ipss_national', 'name': '国立社会保障・人口問題研究所『日本の将来推計人口（令和5年推計）』結果の概要',
             'url': 'https://www.ipss.go.jp/pp-zenkoku/j/zenkoku2023/pp2023_gaiyou.pdf',
             'used_for': 'meta.ipssForeignAssumption'},
        ],
        'histYearSource': {str(y): ('mic: 日本人住民のみ, 3月31日現在' if y <= 2012 else
                                     'mic: 総計/日本人住民/外国人住民, 3月31日現在' if y == 2013 else
                                     'mic: 総計/日本人住民/外国人住民, 1月1日現在') for y in YEARS},
        'notes': [
            'hist years 2000-2012: the resident register covered Japanese nationals only (as of 31 Mar). total and for are null; jp is the register count.',
            'hist 2013: first year foreign residents were in the register (law change 9 Jul 2012); as of 31 Mar 2013. From 2014 the reference date is 1 Jan.',
            'Because of the 31 Mar -> 1 Jan switch, 2013 and 2014 are only 9 months apart.',
            'hist.census is the national census (1 Oct of the census year): a different source and date from the register; do not splice it into the register series without labelling.',
            'census 2000-2015 jp/for are null: only census totals were collected for those years. 2020/2025 jp/for are census nationality counts (原数値; persons of unknown nationality are in total but in neither jp nor for).',
            'Sagamihara (14150, wards 14151-14153): wards exist from 31 Mar 2011 in the register and from the 2010 census. City-level 14150 register values start 2007 (first date after the 2006-03-20 and 2007-03-11 Tsukui-area mergers; earlier code 14209 on a smaller boundary is omitted). Census 14150 is null for 2000/2005 for the same reason.',
            '14100 Yokohama, 14130 Kawasaki and 14150 Sagamihara city totals are included as extra keys; they are not features in kanagawa.json.',
            'ipss.years 2020 is the 2020 census (不詳補完値, base population); 2025-2050 are projections as of 1 Oct, medium-fertility/medium-mortality national assumptions.',
            'ipss.age values are shares of total in %, 1 decimal, computed from the published 5-year age groups (0-14 = 0-4..10-14; 15-64; 65+ = 65-69..90+).',
            'IPSS did not combine any Kanagawa municipalities. The only combined unit nationwide is Fukushima 浜通り地域 (13 municipalities). Designated cities were projected per ward and the ward sum is the city.',
        ],
        'ipssForeignAssumption': {
            'scope': 'IPSS projects total population including foreign nationals (same scope as the census).',
            'regional_method_ja': '原則として、平成17（2005）～22（2010）年、平成22（2010）～27（2015）年、平成27（2015）～令和2（2020）年の3期間に観察された地域別の平均的な人口移動傾向が令和27（2045）～32（2050）年まで継続すると仮定した。…なお、配分率に乗ずる全国の転入数は、「全国推計」による人口から各地域に生残する人口の合計値を引いた値とした。',
            'national_foreign_ja': '直近（2016～2020年）の動向のうち、新型コロナウイルスの世界的流行の影響を受けた2020年を除いた平均値を求め、それを将来に投影することにより2040年までの仮定値とした。…その結果、2022年以降2040年までの将来の外国人の入国超過数は、年間男性81,570人、女性82,221人、合計で163,791人となる…以降これを一定とした（2040年の男女年齢別入国超過率を一定）。',
            'summary_en': 'The regional projection has no separate foreign-resident assumption. Municipal migration rates are the 2005-2020 average observed net movement (Japanese and foreign together), and the municipal totals are constrained to the national projection, which assumes net foreign in-migration of about 163,791 a year to 2040, then a constant rate. Recent foreign growth (2021-2026) is not in the base data.',
            'sources': ['https://www.ipss.go.jp/pp-shicyoson/j/shicyoson23/1kouhyo/gaiyo.pdf (Ⅰ.6 将来の移動率)',
                        'https://www.ipss.go.jp/pp-zenkoku/j/zenkoku2023/pp2023_gaiyou.pdf (外国人の国際人口移動)'],
        },
        'missingIpss': missing_ipss,
    },
    'hist': hist,
    'ipss': {c: ipss[c] for c in MUNI + CITY if c in ipss},
    'pref': {'hist': dict(mic_series(PREF), census=census_series(PREF)), 'ipss': ipss.get(PREF)},
}

with open(OUT, 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
print('wrote', OUT, os.path.getsize(OUT), 'bytes; hist', len(hist), 'ipss', len(out['ipss']), 'years', YEARS[0], '-', YEARS[-1], file=sys.stderr)
