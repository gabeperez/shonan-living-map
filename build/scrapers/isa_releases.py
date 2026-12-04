"""Find, download and extract every release of ISA 在留外国人統計 table t2
(在留外国人統計テーブルデータ（国籍・地域別 在留資格別 市区町村別）, half-yearly since Dec 2023).

  python3 build/scrapers/isa_releases.py           # process releases not in the manifest yet
  python3 build/scrapers/isa_releases.py --force   # reprocess every release

The e-Stat catalog API (statsCode 00250012) lists the files; the database table 0003147283 stops in 2017.
Older releases (07-1 / 07-2 tables) split nationality and status into separate tables, so t2 is the start.
A release is reprocessed when e-Stat changes its release date. Workbooks go to raw/isa/<statInfId>.xlsx
(gitignored); the compact result and the manifest go to raw/isa/extracted/ (committed, see build/isa_t2.py).

Two workbook formats:
  2023-12, 2024-06  plain worksheet, read with openpyxl
  2024-12 onward    Excel Power Pivot data model (xl/model/item.data), read with pbixray. pbixray's xpress9
                    dependency does not build on Python 3.15: use Python 3.13 (`pip install pbixray openpyxl`).
Check: per-municipality sums must equal the workbook's own pivot sheet, and the sum its 総計 row; a release
that fails is not written.

Key: ESTAT_APPID env var or ~/.config/estat/appid (never printed).
With ISA_ARCHIVE_R2=1 (the weekly CI run), each newly processed workbook is also uploaded to the private R2 bucket
japan-living-map-sources as isa/<YYYY-MM>/<statInfId>_t2.xlsx and listed in raw/isa/extracted/SOURCES.md
(needs CLOUDFLARE_API_TOKEN with R2 write; a failed upload is logged and skipped).
"""
import collections, datetime, json, os, re, sys, time, urllib.parse, urllib.request, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..'))
import isa_t2  # noqa: E402

RAW = os.path.join(HERE, '..', '..', 'raw', 'isa')
CATALOG = 'https://api.e-stat.go.jp/rest/3.0/app/json/getDataCatalog'
SEARCH = '市区町村別 国籍・地域別 在留資格'
TITLE = re.compile(r'^(\d\d)-(\d\d)-t2_在留外国人統計テーブルデータ.*国籍・地域別.*在留資格別.*市区町村別')
HDR_CODE, HDR_TOTAL = '市区町村コード', '合計 / 在留外国人数'


def key():
    k = os.environ.get('ESTAT_APPID')
    if not k:
        with open(os.path.expanduser('~/.config/estat/appid')) as f: k = f.read().strip()
    return k


def as_list(x):
    return x if isinstance(x, list) else [] if x is None else [x]


def catalog():
    """t2 releases on e-Stat: {statInfId: {date, title, released, url}}."""
    out, start = {}, 1
    while start:
        q = urllib.parse.urlencode({'appId': key(), 'statsCode': '00250012', 'searchWord': SEARCH, 'limit': 100, 'startPosition': start})
        d = json.load(urllib.request.urlopen(f'{CATALOG}?{q}', timeout=120))['GET_DATA_CATALOG']
        if d['RESULT']['STATUS'] not in (0, 1): raise SystemExit(f"catalog: {d['RESULT']['ERROR_MSG']}")
        inf = d.get('DATA_CATALOG_LIST_INF', {})
        for item in as_list(inf.get('DATA_CATALOG_INF')):
            for r in as_list(item.get('RESOURCES', {}).get('RESOURCE')):
                title = r['TITLE']['NAME'] if isinstance(r['TITLE'], dict) else str(r['TITLE'])
                m = TITLE.match(title)
                if not m or r.get('FORMAT') != 'XLS': continue
                sid = urllib.parse.parse_qs(urllib.parse.urlparse(r['URL']).query)['statInfId'][0]
                y, mo = 2000 + int(m[1]), int(m[2])
                end = (datetime.date(y + mo // 12, mo % 12 + 1, 1) - datetime.timedelta(days=1)).isoformat()
                out[sid] = {'date': end, 'title': title, 'released': r.get('RELEASE_DATE', ''), 'url': r['URL']}
        start = inf.get('RESULT_INF', {}).get('NEXT_KEY')
        time.sleep(1)
    return out


def download(url, dest):
    tmp = dest + '.part'
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (data refresh)'})
    with urllib.request.urlopen(req, timeout=600) as r, open(tmp, 'wb') as f:
        while chunk := r.read(1 << 20): f.write(chunk)
    if not zipfile.is_zipfile(tmp): os.remove(tmp); raise SystemExit(f'{url}: not an xlsx')
    os.replace(tmp, dest)


def code5(v):
    s = str(v).strip()
    return s.zfill(5) if s.isdigit() else s


def cell(v):
    return '-' if v is None or v != v or str(v).strip() == '' else str(v).strip()   # v != v: NaN


def read_model(path):
    import pbixray.meta.xml_source as xs
    from pbixray.meta.xml_source import XMObjectDocument

    def tbl_metadata(self):
        # upstream regex ^([^H$R$]...) also drops real tables whose name starts with 'R' (ISA's 'R712 ...')
        self._load_xml_collection(re.compile(r'^(?!H\$)(?!R\$\w)([^$]*?)\.(\d+)\.tbl\.xml$'),
                                  lambda s: XMObjectDocument.from_xml_string(s).root_object, self._tbl_objects, 'table')
    xs.XmlMetadataSource._extract_tbl_metadata = tbl_metadata
    from pbixray import PBIXRay

    m = PBIXRay(path)
    tables = [t for t in m.tables if {'市区町村コード', '国籍・地域', '在留資格', '在留外国人数'} <= set(m.get_table(t).columns)]
    if len(tables) != 1: raise SystemExit(f'{path}: expected one detail table, found {tables}')
    df = m.get_table(tables[0])
    cells = collections.Counter()
    for c, nat, st, n in zip(df['市区町村コード'], df['国籍・地域'], df['在留資格'], df['在留外国人数'].fillna(0)):
        cells[(code5(c), cell(nat), cell(st))] += int(n)
    return cells


def read_sheet(path):
    import openpyxl
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    for ws in wb.worksheets:
        it = ws.iter_rows(values_only=True)
        hdr = [str(h).strip() if h else '' for h in next(it, ())]
        if not {'市区町村コード', '国籍・地域', '在留資格', '在留外国人数'} <= set(hdr): continue
        ic, inat, ist, inum = (hdr.index(k) for k in ('市区町村コード', '国籍・地域', '在留資格', '在留外国人数'))
        cells = collections.Counter()
        for r in it:
            if r[ic] is None: continue
            cells[(code5(r[ic]), cell(r[inat]), cell(r[ist]))] += int(r[inum] or 0)
        return cells
    raise SystemExit(f'{path}: no detail sheet')


def pivot(path):
    """The workbook's own pivot: {code: total} and the 総計 row."""
    import openpyxl
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb['PVT']
    tot, grand, ic, it = {}, None, None, None
    for r in ws.iter_rows(values_only=True):
        if ic is None:
            if HDR_CODE in r and HDR_TOTAL in r: ic, it = r.index(HDR_CODE), r.index(HDR_TOTAL)
            continue
        if r[0] == '総計': grand = int(r[it])
        elif r[ic] is not None and re.fullmatch(r'\d{5}', str(r[ic])) and isinstance(r[it], (int, float)): tot[str(r[ic])] = int(r[it])
    if ic is None: raise SystemExit(f'{path}: pivot header not found')
    return tot, grand


def process(sid, meta, force_download=False):
    xlsx = os.path.join(RAW, f'{sid}.xlsx')
    if force_download or not os.path.exists(xlsx):
        print(f'{sid}: downloading', file=sys.stderr)
        download(meta['url'], xlsx)
    model = 'xl/model/item.data' in zipfile.ZipFile(xlsx).namelist()
    cells = read_model(xlsx) if model else read_sheet(xlsx)
    total = sum(cells.values())
    by_code = collections.Counter()
    for (c, _, _), n in cells.items(): by_code[c] += n
    ptot, grand = pivot(xlsx)
    bad = [c for c, n in ptot.items() if by_code[c] != n]
    missing = sum(n for c, n in by_code.items() if c not in ptot)
    check = {'pivotMunicipalities': len(ptot), 'mismatches': len(bad), 'pivotGrandTotal': grand, 'notInPivot': missing}
    print(f"{sid} {meta['date']}: {len(cells)} cells, total {total:,}; pivot {len(ptot)} municipalities, {len(bad)} mismatches, "
          f"grand total {grand:,}" + (f', {missing:,} people in codes the pivot lists only in its 総計 (その他/未定)' if missing else ''), file=sys.stderr)
    if len(ptot) < 1000 or bad or grand != total:
        raise SystemExit(f'{sid}: cross-check failed ({bad[:5]}, grand {grand} vs {total})')
    isa_t2.write(sid, cells.items())
    return {'id': sid, 'date': meta['date'], 'title': meta['title'], 'released': meta['released'], 'format': 'powerpivot' if model else 'sheet',
            'cells': sum(1 for n in cells.values() if n > 0), 'total': total, 'check': check}


R2_BUCKET = 'japan-living-map-sources'
SOURCES_MD = os.path.join(isa_t2.DIR, 'SOURCES.md')


def archive(sid, rel):
    """Copy a newly processed workbook to the R2 archive and list it in SOURCES.md. Never fatal: e-Stat stays the
    primary source, and a failed upload only means the next run (or a person) has to add it."""
    import hashlib, subprocess
    xlsx = os.path.abspath(os.path.join(RAW, f'{sid}.xlsx'))
    ym = rel['date'][:7]
    key = f'isa/{ym}/{sid}_t2.xlsx'
    try:
        if os.path.exists(SOURCES_MD) and key in open(SOURCES_MD, encoding='utf-8').read():
            print(f'{sid}: already archived as {key}', file=sys.stderr); return
        sha = hashlib.sha256(open(xlsx, 'rb').read()).hexdigest()
        p = subprocess.run(['npx', '-y', 'wrangler@4', 'r2', 'object', 'put', f'{R2_BUCKET}/{key}', '--file', xlsx, '--remote'],
                           cwd=os.path.join(HERE, '..', '..', 'cf'), capture_output=True, text=True, timeout=900)
        if p.returncode:
            print(f'{sid}: R2 upload failed (exit {p.returncode}); not listed in SOURCES.md', file=sys.stderr)
            print('\n'.join((p.stdout + p.stderr).strip().splitlines()[-5:]), file=sys.stderr); return
        lines = open(SOURCES_MD, encoding='utf-8').read().split('\n')
        last = max(i for i, l in enumerate(lines) if l.startswith('| '))  # after the table's last row
        lines.insert(last + 1, f'| {ym} | {key} | t2 | {sha} |')
        open(SOURCES_MD, 'w', encoding='utf-8').write('\n'.join(lines))
        print(f'{sid}: archived as {R2_BUCKET}/{key}', file=sys.stderr)
    except Exception as e:  # noqa: BLE001
        print(f'{sid}: R2 archive skipped ({type(e).__name__}: {e})', file=sys.stderr)


def main():
    force = '--force' in sys.argv
    cat = catalog()
    if not cat: raise SystemExit('catalog lists no t2 release; the search or title pattern needs a look')
    known = {r['id']: r for r in isa_t2.releases()}
    todo = [s for s, m in sorted(cat.items(), key=lambda kv: kv[1]['date'])
            if force or s not in known or known[s].get('released') != m['released'] or not os.path.exists(isa_t2.path(s))]
    print(f"catalog: {len(cat)} t2 releases ({', '.join(m['date'] for m in sorted(cat.values(), key=lambda m: m['date']))}); "
          f'{len(todo)} to process', file=sys.stderr)
    failed = []
    for s in todo:
        try:
            # a changed release date means e-Stat replaced the file, so fetch it again
            known[s] = process(s, cat[s], force_download=s in known and known[s].get('released') != cat[s]['released'])
            if os.environ.get('ISA_ARCHIVE_R2') == '1': archive(s, known[s])
        except SystemExit as e:
            print(e, file=sys.stderr); failed.append(s)
    if todo:
        os.makedirs(isa_t2.DIR, exist_ok=True)
        rel = sorted(known.values(), key=lambda r: r['date'])
        with open(isa_t2.MANIFEST, 'w', encoding='utf-8') as f:
            json.dump({'source': 'ISA 在留外国人統計 t2 via e-Stat (statsCode 00250012)', 'releases': rel}, f, ensure_ascii=False, indent=1)
    if failed: raise SystemExit(f'failed: {failed}')
    print(f"latest: {isa_t2.latest()['id']} ({isa_t2.latest()['date']})", file=sys.stderr)


if __name__ == '__main__':
    main()
