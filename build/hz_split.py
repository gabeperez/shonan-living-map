"""Split hazard display layers into one small file per Shonan municipality (loaded on demand)."""
import json, os, subprocess
from shapely.geometry import shape
ROOT = os.path.join(os.path.dirname(__file__), '..')
SHONAN = ['14205','14207','14204','14208','14301','14203','14321','14341','14342','14206','14211','14214']
munis = {f['properties']['c']: shape(f['geometry']) for f in json.load(open(os.path.join(ROOT, 'site/data/kanagawa.json')))['features']}
for name, pct in (('tsunami', '30%'), ('flood', '25%'), ('slide', '12%'), ('duration', '25%'), ('collapse', '40%'), ('floodplan', '25%')):
    src = os.path.join(ROOT, 'build/tmp', f'hz_{name}.json')
    for c in SHONAN:
        b = munis[c].buffer(0.004).bounds
        out = os.path.join(ROOT, 'site/data/hz', f'{name}_{c}.json')
        p = float(pct.rstrip('%'))
        while True:  # keep every tile under ~1 MB: tighten simplification for the few dense ones
            r = subprocess.run(['npx', '-y', 'mapshaper@0.6.121', '-i', src, '-clip', 'bbox=' + ','.join(f'{v:.5f}' for v in b),
                                '-simplify', f'{p:g}%', 'keep-shapes', '-filter-slivers', '-o', 'precision=0.00001', out], capture_output=True)
            if r.returncode != 0 or not os.path.exists(out):
                json.dump({'type': 'FeatureCollection', 'features': []}, open(out, 'w')); break
            if os.path.getsize(out) < 950 * 1024 or p <= 5: break
            p = round(p * 0.8, 1)
        print(name, c, os.path.getsize(out) // 1024, 'KB', f'{p:g}%')
