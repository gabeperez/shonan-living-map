"""Nationwide municipal resident series from MIC 住民基本台帳 (fetch with ./fetch_sources.sh mic).

Replaces Kanagawa's own yearly nationality files for the trend line: every municipality (and every
designated-city ward) gets total, Japanese and foreign residents for 1 Jan 2014..2026.

  out/national/mic.json  {"years": [...], "m": {"<5-digit code>": [[total, foreign], ...]}, "names": {...}}

Codes: MIC uses 6-digit 団体コード (last digit is a check digit); we keep the first 5, which is what N03,
the census and ISA use. Prefecture rows become "<pp>000", the national row "00000". 郡 and 島しょ subtotal rows
are dropped. Designated-city totals (e.g. 22130 浜松市) are kept alongside their wards; the client must not
add the two together.

.xlsx files (2021+) need openpyxl; .xls files (2014-2020) need xlrd (pure Python; `pip install xlrd`). If xlrd
is missing those years are skipped and reported.
"""
import glob, json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'raw', 'mic')
OUT = os.path.join(HERE, 'out', 'national'); os.makedirs(OUT, exist_ok=True)
log = lambda *a: print(*a, file=sys.stderr, flush=True)

def rows_of(path):
    if path.endswith('.xlsx'):
        import openpyxl
        ws = openpyxl.load_workbook(path, read_only=True, data_only=True).worksheets[0]
        return [list(r) for r in ws.iter_rows(values_only=True)]
    import xlrd
    sh = xlrd.open_workbook(path).sheet_by_index(0)
    return [sh.row_values(i) for i in range(sh.nrows)]

def parse(path):
    rows = rows_of(path)
    # population total column: the first header cell reading 計 with 人口 above it (layout shifts by year)
    col = None
    for i in range(min(8, len(rows))):
        for j, v in enumerate(rows[i]):
            if str(v or '').strip() == '計' and any('人口' in str(rows[k][j] or '') for k in range(i)):
                col = j; break
        if col is not None: break
    if col is None: col = 5
    out, names = {}, {}
    for r in rows:
        code = str(r[0] or '').strip()
        if code.endswith('.0'): code = code[:-2]
        name = str(r[2] or '').strip()
        if code == '-' and str(r[1]).strip() == '合計': code = '000000'
        if not re.fullmatch(r'\d{5,6}', code): continue
        code = code.zfill(6)[:5]
        if name.endswith('郡') or name == '島しょ': continue
        v = r[col]
        if isinstance(v, str): v = int(v.replace(',', '')) if v.strip().replace(',', '').isdigit() else None
        out[code] = int(v) if v is not None else None
        names[code] = (str(r[1] or '').strip(), name if name not in ('-', '') else '')
    return out, names, col

series, names, years, skipped = {}, {}, [], []
for path in sorted(glob.glob(os.path.join(RAW, '*_total.xls*'))):
    y = int(os.path.basename(path)[:4])
    fpath = glob.glob(os.path.join(RAW, f'{y}_foreign.xls*'))
    if not fpath: continue
    try:
        tot, nm, c1 = parse(path); fo, _, c2 = parse(fpath[0])
    except ImportError as e:
        skipped.append(y); continue
    years.append(y); names.update(nm)
    for code in set(tot) | set(fo):
        series.setdefault(code, {})[y] = [tot.get(code), fo.get(code)]
    log(y, 'rows', len(tot), len(fo), 'cols', c1, c2, 'Japan total', tot.get('00000'), 'foreign', fo.get('00000'))
years.sort()
# older .xls files have no usable national row: the national figure is the sum of the 47 prefecture rows
for y in years:
    nat = series.setdefault('00000', {})
    if not (nat.get(y) and nat[y][0]):
        prefs = [series[f'{p:02d}000'][y] for p in range(1, 48) if series.get(f'{p:02d}000', {}).get(y)]
        nat[y] = [sum(v[0] for v in prefs), sum(v[1] for v in prefs)] if len(prefs) == 47 else None
# Northern Territories villages: the register lists them with 0 residents. The map shows them as "no data",
# so they are left out rather than drawn as zero.
for c in ('01695', '01696', '01697', '01698', '01699', '01700'): series.pop(c, None)
m = {c: [s.get(y) for y in years] for c, s in sorted(series.items())}
json.dump({'years': years, 'cols': ['total', 'foreign'], 'm': m, 'names': names}, open(os.path.join(OUT, 'mic.json'), 'w'),
          ensure_ascii=False, separators=(',', ':'))
log('years', years, 'skipped (no xlrd)', skipped, 'codes', len(m), 'KB', os.path.getsize(os.path.join(OUT, 'mic.json')) // 1024)
