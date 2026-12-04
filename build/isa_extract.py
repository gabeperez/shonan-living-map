"""Read an ISA 在留外国人統計 municipality table stored as an Excel Power Pivot data model (2024-12 onward)
and write the Kanagawa rows as a flat CSV: municipality x nationality x status (age and sex summed).

The workbook's visible pivot only holds municipality totals; the detail lives in xl/model/item.data.
openpyxl cannot read that; pbixray can. pbixray's xpress9 dependency does not build on Python 3.15, so run
this with Python 3.13 in its own venv:

  python3.13 -m venv /tmp/pbx && /tmp/pbx/bin/pip install pbixray
  /tmp/pbx/bin/python build/isa_extract.py raw/isa/000040472266.xlsx raw/isa/extracted/000040472266_14.csv

Check: the per-municipality sums are compared with the workbook's own cached pivot totals.
"""
import collections, re, sys, zipfile
import xml.etree.ElementTree as ET

import pbixray.meta.xml_source as xs
from pbixray.meta.xml_source import XMObjectDocument


def _tbl_metadata(self):
    # Upstream regex ^([^H$R$]...) also drops real tables whose name starts with 'R' (ISA's 'R712 ...').
    self._load_xml_collection(re.compile(r'^(?!H\$)(?!R\$\w)([^$]*?)\.(\d+)\.tbl\.xml$'),
                              lambda s: XMObjectDocument.from_xml_string(s).root_object, self._tbl_objects, 'table')


xs.XmlMetadataSource._extract_tbl_metadata = _tbl_metadata
from pbixray import PBIXRay  # noqa: E402

src, out = sys.argv[1], sys.argv[2]
pref = sys.argv[3] if len(sys.argv) > 3 else '14'
m = PBIXRay(src)
table = m.tables[0]
df = m.get_table(table)
df['在留外国人数'] = df['在留外国人数'].fillna(0).astype(int)
nat_total = collections.Counter(dict(df.groupby('市区町村コード')['在留外国人数'].sum()))

# cached pivot totals (sheet with 市区町村コード / 合計 columns) for a cross-check
z = zipfile.ZipFile(src)
ns = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
shared = [''.join(t.itertext()) for t in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si', ns)]
checked = bad = 0
for name in z.namelist():
    if not re.match(r'xl/worksheets/sheet\d+\.xml$', name): continue
    for row in ET.fromstring(z.read(name)).iter('{%s}row' % ns['m']):
        vals = []
        for c in row.findall('m:c', ns):
            v = c.find('m:v', ns)
            if v is None: vals.append(None); continue
            vals.append(shared[int(v.text)] if c.get('t') == 's' else v.text)
        if len(vals) >= 5 and vals[0] and re.fullmatch(r'\d{5}', str(vals[0])) and vals[4] and re.fullmatch(r'\d+', str(vals[4])):
            checked += 1
            if nat_total[vals[0]] != int(vals[4]): bad += 1
print(f'{table}: {len(df)} rows, total {int(df["在留外国人数"].sum())}; pivot cross-check {checked} municipalities, {bad} mismatches',
      file=sys.stderr)

k = df[df['市区町村コード'].astype(str).str.startswith(pref)]
g = k.groupby(['市区町村コード', '市区町村', '国籍・地域', '在留資格'], as_index=False)['在留外国人数'].sum()
g = g[g['在留外国人数'] > 0]
g.to_csv(out, index=False)
print(f'wrote {out}: {len(g)} rows, prefecture {pref} total {int(g["在留外国人数"].sum())}', file=sys.stderr)
