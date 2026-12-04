"""ISA 在留外国人統計 table t2 (municipality x nationality x residence status), every release processed so far.

build/scrapers/isa_releases.py fills raw/isa/extracted/ from e-Stat:
  manifest.json      one entry per release: statInfId, date, title, release date, row count, total, checks
  <statInfId>.csv.gz 市区町村コード, 国籍・地域, 在留資格, 在留外国人数 (age and sex summed, zero cells dropped),
                     names exactly as the workbook writes them (2023-12 has no region or status codes)

Readers use latest() for the current snapshot and releases() for the history.
"""
import csv, gzip, io, json, os

DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'raw', 'isa', 'extracted')
MANIFEST = os.path.join(DIR, 'manifest.json')
COLS = ['市区町村コード', '国籍・地域', '在留資格', '在留外国人数']


def releases():
    """Processed releases, oldest first."""
    if not os.path.exists(MANIFEST): return []
    return sorted(json.load(open(MANIFEST, encoding='utf-8'))['releases'], key=lambda r: r['date'])


def path(sid):
    return os.path.join(DIR, f'{sid}.csv.gz')


def rows(sid):
    """csv.DictReader-style rows of one release, keyed by COLS."""
    with gzip.open(path(sid), 'rt', encoding='utf-8', newline='') as f:
        yield from csv.DictReader(f)


def latest():
    rs = releases()
    if not rs: raise SystemExit(f'no ISA t2 release in {MANIFEST}: run build/scrapers/isa_releases.py')
    return rs[-1]


def write(sid, items):
    """items: ((code, nat, status), n) pairs. Sorted so gzip sees long repeats."""
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator='\n'); w.writerow(COLS)
    for (c, nat, st), n in sorted(items):
        if n > 0: w.writerow([c, nat, st, n])
    tmp = path(sid) + '.tmp'
    # mtime=0 keeps the bytes identical when the content is, so reruns leave git clean
    with open(tmp, 'wb') as raw, gzip.GzipFile(fileobj=raw, mode='wb', compresslevel=9, mtime=0) as g:
        g.write(buf.getvalue().encode('utf-8'))
    os.replace(tmp, path(sid))
