"""Check that japan/web has every file the national page loads, for every prefecture. Usage: python3 check_web.py [--json out.json]

Per prefecture: p/<pp>.json, a/<pp>.json, h/<pp>.json, l/<pp>.json, w/<pp>.json; c/<code>.json for every municipality
p/<pp>.json marks `small`; n/<code>.json for municipalities the 2025 Census neighbourhood tables cover. Exits 1 on a
missing file. Prints row counts so two builds can be compared (see README).
"""
import glob, json, os, sys
WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'web')
missing, stats = [], {}
for i in range(1, 48):
    pp = f'{i:02d}'
    for d in 'pahlw':
        if not os.path.exists(os.path.join(WEB, d, f'{pp}.json')): missing.append(f'{d}/{pp}.json')
    if not os.path.exists(os.path.join(WEB, 'p', f'{pp}.json')): continue
    P = json.load(open(os.path.join(WEB, 'p', f'{pp}.json')))
    small = [f['properties']['c'] for f in P['features'] if f['properties'].get('small')]
    missing += [f'c/{c}.json' for c in small if not os.path.exists(os.path.join(WEB, 'c', f'{c}.json'))]
    n = [c for c in small if os.path.exists(os.path.join(WEB, 'n', f'{c}.json'))]
    if not n: missing.append(f'n/{pp}*.json (none)')
    H = json.load(open(os.path.join(WEB, 'h', f'{pp}.json'))) if os.path.exists(os.path.join(WEB, 'h', f'{pp}.json')) else {}
    L = json.load(open(os.path.join(WEB, 'l', f'{pp}.json'))) if os.path.exists(os.path.join(WEB, 'l', f'{pp}.json')) else {}
    A = json.load(open(os.path.join(WEB, 'a', f'{pp}.json'))) if os.path.exists(os.path.join(WEB, 'a', f'{pp}.json')) else {}
    chome = 0
    for c in small:
        fp = os.path.join(WEB, 'c', f'{c}.json')
        if os.path.exists(fp): chome += len(json.load(open(fp))['objects']['chome']['geometries'])
    stats[pp] = {'munis': len(P['features']), 'small': len(small), 'chome': chome, 'n': len(n), 'addr': len(A.get('rows', [])),
                 'hzChome': len(H.get('k', {})), 'hzFull': not H.get('eqOnly'), 'land': len(L.get('landPrice', {}).get('rows', [])),
                 'sales': len((L.get('sales') or {}).get('rows', [])),
                 'pop': P.get('census2020', {}).get('pop'), 'files': len(glob.glob(os.path.join(WEB, 'c', f'{pp}*.json')))}
tot = {k: sum(s[k] for s in stats.values() if isinstance(s[k], int) and not isinstance(s[k], bool)) for k in ('munis', 'small', 'chome', 'n', 'addr', 'hzChome', 'land', 'sales', 'files')}
tot['hzFull'] = sum(1 for s in stats.values() if s['hzFull'])
print(json.dumps(tot))
for pp in ('01', '13', '14'):
    if pp in stats: print(pp, json.dumps(stats[pp]))
if '--json' in sys.argv: json.dump(stats, open(sys.argv[sys.argv.index('--json') + 1], 'w'), indent=1)
if missing:
    print('MISSING', len(missing), missing[:40], file=sys.stderr); sys.exit(1)
print('all 47 prefectures complete')
