"""Address index for search: every town / chome in Kanagawa with kana, romaji and a representative point.
Source: geolonia/japanese-addresses (MIT), built from the Digital Agency address registry and MLIT location reference data."""
import csv, json, os
ROOT = os.path.join(os.path.dirname(__file__), '..')
rows, seen = [], set()
for r in csv.DictReader(open(os.path.join(ROOT, 'raw/post/latest.csv'), encoding='utf-8')):
    if r['都道府県コード'] != '14': continue
    c = r['市区町村コード']
    key = (c, r['大字町丁目名'])
    if key in seen or not r['経度']: continue
    seen.add(key)
    rows.append([c, r['大字町丁目名'], r['大字町丁目名カナ'].replace(' ', ''), r['大字町丁目名ローマ字'].lower(), round(float(r['経度']), 5), round(float(r['緯度']), 5)])
munis = {}
for r in csv.DictReader(open(os.path.join(ROOT, 'raw/post/latest.csv'), encoding='utf-8')):
    if r['都道府県コード'] == '14': munis[r['市区町村コード']] = [r['市区町村名'], r['市区町村名カナ'], r['市区町村名ローマ字'].lower()]
json.dump({'cols': ['c', 'ja', 'kana', 'roma', 'lon', 'lat'], 'rows': rows, 'munis': munis}, open(os.path.join(ROOT, 'site/data/addr.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(rows), 'towns', len(munis), 'munis', os.path.getsize(os.path.join(ROOT, 'site/data/addr.json')) // 1024, 'KB')
