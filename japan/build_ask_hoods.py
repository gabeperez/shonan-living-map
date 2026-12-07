"""Neighbourhood names for the Ask panel: every 大字/町 (oaza) in web/c/<town>.json with its code and romanization.
Usage: python3 japan/build_ask_hoods.py  ->  out/ask/hoods.json  ([[code, ja, ro], ...]; cf/build.mjs splits it into buckets)."""
import glob, json, os
HERE = os.path.dirname(os.path.abspath(__file__))
rows = []
for f in sorted(glob.glob(os.path.join(HERE, 'web', 'c', '*.json'))):
    o = json.load(open(f)).get('oaza') or {}
    for code, p in sorted(o.items()):
        ja = (p.get('ja') or '').strip()
        if len(ja) < 2 or ja.startswith('('):
            continue
        rows.append([code, ja, (p.get('ro') or '').strip().lower()])
os.makedirs(os.path.join(HERE, 'out', 'ask'), exist_ok=True)
json.dump(rows, open(os.path.join(HERE, 'out', 'ask', 'hoods.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(rows), 'neighbourhoods')
