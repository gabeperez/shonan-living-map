"""Weekly data refresh for the Japan Living Map: fetch what changed, rebuild, deploy if any shipped file changed.

  python3 -I build/refresh.py            # fetch + rebuild + deploy when data changed
  python3 -I build/refresh.py --dry-run  # fetch + rebuild, no deploy
  python3 -I build/refresh.py --ci       # GitHub Actions: fetch + rebuild only; the workflow commits and deploys

Sources it refreshes on its own (all free; keys in ~/.config, never printed):
  e-Stat municipal statistics (Life tab)        build/scrapers/estat_life.py   re-pulled every run
  ISA foreign residents by nationality x status build/scrapers/isa_releases.py  any release not processed yet
                                                (half-yearly; needs pbixray, so Python 3.13 as in CI)
  2025 Census small-area tables (neighbourhoods) build/scrapers/census25_nb.py  any table not yet downloaded
  MLIT Reinfolib sale prices                    build/scrapers/reinfolib_api.py rolling 5-year window; the two newest
                                                quarters are re-fetched each run because MLIT keeps adding records to them
Then: japan/sales_nat.py, build_nb.py, build_life.py, build_who.py, build_ask.py, and `npm run deploy` in cf/.
Runs weekly in GitHub Actions (.github/workflows/site.yml). The 2025 Census small-area step only runs where
raw/census2025_nb exists (its outputs are committed; the Census does not change).
"""
import datetime, glob, hashlib, json, os, subprocess, sys, time, urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
LOG = os.path.join(ROOT, 'logs', 'refresh.log')
STATUS = os.path.join(ROOT, 'logs', 'refresh_status.json')
LIVE = 'https://japan-resident-map.perez-jg22.workers.dev/'
CI = '--ci' in sys.argv
DRY = '--dry-run' in sys.argv or CI


def log(*a):
    line = datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S ') + ' '.join(str(x) for x in a)
    print(line, flush=True)
    with open(LOG, 'a') as f: f.write(line + '\n')


def run(name, cmd, cwd=ROOT, timeout=3 * 3600):
    t = time.time()
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout, shell=isinstance(cmd, str), executable='/bin/zsh' if isinstance(cmd, str) else None)
    tail = (p.stdout + p.stderr).strip().splitlines()[-3:]
    log(f'{name}: exit {p.returncode} in {time.time() - t:.0f}s', '|', ' / '.join(x[:160] for x in tail))
    return p.returncode == 0


def tree_hash():
    h = hashlib.sha256()
    for base in ('site/data', 'japan/web', 'japan/out/ask'):
        for f in sorted(glob.glob(os.path.join(ROOT, base, '**', '*.json'), recursive=True)):
            h.update(f.encode()); h.update(str(os.path.getsize(f)).encode());
            with open(f, 'rb') as fh: h.update(hashlib.md5(fh.read()).digest())
    return h.hexdigest()


def quarter(d, back=0):
    q = (d.month - 1) // 3 + 1 - back
    y = d.year
    while q < 1: q += 4; y -= 1
    return y, q


def main():
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    log('refresh start', '(dry run)' if DRY else '')
    py = [sys.executable, '-I']
    before = tree_hash()
    ok = {}

    ok['estat_life'] = run('e-Stat life', py + ['build/scrapers/estat_life.py'])
    census_raw = os.path.isdir(os.path.join(ROOT, 'raw', 'census2025_nb'))
    if census_raw: ok['census_nb'] = run('census small-area', py + ['build/scrapers/census25_nb.py'])

    # Reinfolib: last full quarter is the one before the current; keep 20 quarters
    today = datetime.date.today()
    hi, lo = quarter(today, 1), quarter(today, 20)
    rdir = os.path.join(ROOT, 'raw', 'housing', 'reinfolib_api')
    for p in glob.glob(os.path.join(rdir, '*', '*.json.gz')):
        y, q = int(os.path.basename(p)[:4]), int(os.path.basename(p)[5])
        if (y, q) < lo or (y, q) >= quarter(today, 2): os.remove(p)
    ok['reinfolib'] = run('reinfolib', py + ['build/scrapers/reinfolib_api.py', '--from', f'{lo[0]}Q{lo[1]}', '--to', f'{hi[0]}Q{hi[1]}', 'all'])

    if ok['reinfolib']:
        ok['sales'] = run('sales_nat', py + ['japan/sales_nat.py'])
        ok['sales14'] = run('sales_nat 14', py + ['japan/sales_nat.py', '14'])
    if census_raw: ok['nb'] = run('build_nb', py + ['japan/build_nb.py'])
    ok['life'] = run('build_life', py + ['japan/build_life.py'])
    # a failed ISA fetch leaves the last processed release in place; build_who still rebuilds from it
    ok['isa'] = run('ISA t2 releases', py + ['build/scrapers/isa_releases.py'])
    ok['who'] = run('build_who', py + ['japan/build_who.py'])
    ok['ask'] = run('build_ask', py + ['japan/build_ask.py'])

    after = tree_hash()
    changed = before != after
    status = {'ran': datetime.datetime.now().isoformat(timespec='seconds'), 'steps': ok, 'dataChanged': changed, 'deployed': False}
    builds_ok = all(ok.get(k, True) for k in ('nb', 'life', 'ask'))
    if changed and builds_ok and not DRY:
        if run('deploy', 'source ~/.nvm/nvm.sh >/dev/null && nvm use 24 >/dev/null && npm run deploy', cwd=os.path.join(ROOT, 'cf'), timeout=1800):
            try:
                code = urllib.request.urlopen(LIVE, timeout=60).status
                log('live check', code); status['deployed'] = code == 200
            except Exception as e:
                log('live check failed', e)
    elif not changed:
        log('no data changed; nothing to deploy')
    elif not builds_ok:
        log('a build step failed; not deploying')
    json.dump(status, open(STATUS, 'w'), indent=1)
    log('refresh done', json.dumps(status))
    if not builds_ok: sys.exit(1)


if __name__ == '__main__':
    main()
