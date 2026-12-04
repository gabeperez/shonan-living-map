"""Fetch J-SHIS probabilistic seismic hazard (2024 edition, average case, all earthquakes) for each chome
centroid and municipality centroid. Cached and resumable; ~0.35 s between requests."""
import json, os, time, urllib.request
from shapely.geometry import shape
ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'raw', 'hazard', 'jshis_points.json')
cache = json.load(open(OUT)) if os.path.exists(OUT) else {}
pts = {}
for f in json.load(open(os.path.join(ROOT, 'site', 'data', 'chome.json')))['features']:
    p = shape(f['geometry']).representative_point(); pts['k' + f['properties']['k']] = (p.x, p.y)
for f in json.load(open(os.path.join(ROOT, 'site', 'data', 'kanagawa.json')))['features']:
    p = shape(f['geometry']).representative_point(); pts['m' + f['properties']['c']] = (p.x, p.y)
todo = [k for k in pts if k not in cache]
print(len(pts), 'points,', len(todo), 'to fetch', flush=True)
for i, k in enumerate(todo):
    x, y = pts[k]
    url = f'https://www.j-shis.bosai.go.jp/map/api/pshm/Y2024/AVR/TTL_MTTL/meshinfo.geojson?position={x:.6f},{y:.6f}&epsg=4326'
    for attempt in range(3):
        try:
            d = json.load(urllib.request.urlopen(url, timeout=20))
            props = d['features'][0].get('properties', {}) if d.get('status') == 'Success' else {}
            cache[k] = {'mesh': d.get('metaData', {}).get('meshcode'), **{a: props.get(a) for a in ('T30_I45_PS', 'T30_I50_PS', 'T30_I55_PS', 'T30_I60_PS')}}
            break
        except Exception as e:
            time.sleep(2 + attempt * 3)
    if i % 50 == 0:
        json.dump(cache, open(OUT, 'w')); print(i, k, cache.get(k), flush=True)
    time.sleep(0.35)
json.dump(cache, open(OUT, 'w')); print('done', len(cache))
