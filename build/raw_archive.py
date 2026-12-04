"""Back up the downloaded source files that git ignores (raw/ and japan/raw/) as assets of the GitHub release
`raw-backup`, so nothing has to be fetched from the original sites again and no build depends on one machine.

  python3 -I build/raw_archive.py push            # pack, upload changed parts, update raw/RAW_ARCHIVE.json
  python3 -I build/raw_archive.py pull [entry...] # download, check sha256, unpack (skips entries already on disk)

Each entry (a folder or file) is streamed into an uncompressed tar (the sources are mostly zip already) cut into
1.9 GB parts, the release asset limit being 2 GB. Asset names are the path with / as __ plus .tar.NN.
Market-rent scrapes (SUUMO, CHINTAI) are left out: those figures were removed and their terms limit reuse.
"""
import hashlib, json, os, subprocess, sys, tarfile, tempfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
REPO = 'gabeperez/shonan-living-map'
TAG = 'raw-backup'
MANIFEST = os.path.join(ROOT, 'raw', 'RAW_ARCHIVE.json')
PART = 1900 * 1024 * 1024
SKIP = {'raw/housing/suumo', 'raw/housing/chintai'}
SPLIT = {'japan/raw', 'japan/raw/hazard'}  # big folders backed up child by child, so one can be restored alone


def gh(*args, **kw):
    return subprocess.run(['gh', *args], cwd=ROOT, check=True, capture_output=True, text=True, **kw).stdout


def entries():
    out = subprocess.run(
        ['git', 'ls-files', '--others', '--ignored', '--exclude-standard', '--directory', 'raw', 'japan/raw'],
        cwd=ROOT, capture_output=True, text=True, check=True).stdout.split('\n')
    todo, found = [p.rstrip('/') for p in out if p], []
    while todo:
        p = todo.pop()
        if p in SKIP or p.endswith('RAW_ARCHIVE.json') or '__pycache__' in p: continue
        if p in SPLIT and os.path.isdir(os.path.join(ROOT, p)):
            todo += [f'{p}/{c}' for c in os.listdir(os.path.join(ROOT, p)) if not c.startswith('.')]
        else: found.append(p)
    # folders that are just an unzipped copy of a zip kept elsewhere are left out (the builds unzip again)
    zips = {f[:-4] for d, _, fs in os.walk(ROOT) if 'node_modules' not in d for f in fs if f.endswith('.zip')}
    def unzipped(p):
        b = os.path.basename(p); b = b[2:] if b.startswith('x_') else b
        return os.path.isdir(os.path.join(ROOT, p)) and bool({b, b + '_GML', b + '_GEOJSON'} & zips)
    return sorted(p for p in found if not unzipped(p))


class Parts:
    """File-like sink: cuts the tar stream into PART-sized files and uploads each one as it fills."""
    def __init__(self, rel, old, tmp):
        self.rel, self.old, self.tmp, self.parts, self.buf, self.h, self.n = rel, old, tmp, [], None, None, 0
    def _open(self):
        self.path = os.path.join(self.tmp, f'{self.rel.replace("/", "__")}.tar.{len(self.parts):02d}')
        self.buf, self.h, self.n = open(self.path, 'wb'), hashlib.sha256(), 0
    def write(self, b):
        b = memoryview(b)
        while len(b):
            if self.buf is None: self._open()
            k = min(len(b), PART - self.n)
            self.buf.write(b[:k]); self.h.update(b[:k]); self.n += k; b = b[k:]
            if self.n == PART: self._close()
        return len(b)
    def _close(self):
        self.buf.close()
        i, sha, name = len(self.parts), self.h.hexdigest(), os.path.basename(self.path)
        if not (i < len(self.old) and self.old[i]['sha256'] == sha and self.old[i]['asset'] == name):
            gh('release', 'upload', TAG, self.path, '--clobber', '-R', REPO)
        os.remove(self.path)
        self.parts.append({'asset': name, 'bytes': self.n, 'sha256': sha})
        self.buf = None
    def finish(self):
        if self.buf is not None: self._close()
        return self.parts


def push():
    man = json.load(open(MANIFEST)) if os.path.exists(MANIFEST) else {}
    try: gh('release', 'view', TAG, '-R', REPO)
    except subprocess.CalledProcessError:
        gh('release', 'create', TAG, '-R', REPO, '--title', 'Raw source backup', '--latest=false', '--notes',
           'Downloaded source files that git ignores (raw/ and japan/raw/), as tar parts. Restore with '
           '`python3 -I build/raw_archive.py pull`; raw/RAW_ARCHIVE.json lists every part and its sha256. '
           'Each source keeps its publisher\'s terms; see README.md for sources.')
    for rel in entries():
        with tempfile.TemporaryDirectory() as tmp:
            sink = Parts(rel, man.get(rel, {}).get('parts', []), tmp)
            with tarfile.open(fileobj=sink, mode='w|') as t: t.add(os.path.join(ROOT, rel), arcname=rel)
            parts = sink.finish()
        for p in man.get(rel, {}).get('parts', [])[len(parts):]:
            gh('release', 'delete-asset', TAG, p['asset'], '-y', '-R', REPO)
        man[rel] = {'parts': parts}
        json.dump(man, open(MANIFEST, 'w'), indent=1, sort_keys=True)
        print(f'{rel}: {len(parts)} part(s), {sum(p["bytes"] for p in parts) / 1e6:.0f} MB', flush=True)


def pull():
    man, only = json.load(open(MANIFEST)), set(sys.argv[2:])
    for rel, e in sorted(man.items()):
        if only and rel not in only: continue
        if os.path.exists(os.path.join(ROOT, rel)): print(f'{rel}: present, skipped'); continue
        with tempfile.TemporaryDirectory() as tmp:
            for p in e['parts']:
                gh('release', 'download', TAG, '-R', REPO, '-p', p['asset'], '-D', tmp)
                h = hashlib.sha256()
                with open(os.path.join(tmp, p['asset']), 'rb') as f:
                    while b := f.read(1 << 20): h.update(b)
                if h.hexdigest() != p['sha256']: sys.exit(f'{rel}: checksum mismatch on {p["asset"]}')
            cat = subprocess.Popen(['cat', *[os.path.join(tmp, p['asset']) for p in e['parts']]], stdout=subprocess.PIPE)
            with tarfile.open(fileobj=cat.stdout, mode='r|') as t: t.extractall(ROOT, filter='data')
            cat.wait()
        print(f'{rel}: restored', flush=True)


if __name__ == '__main__':
    {'push': push, 'pull': pull}[sys.argv[1] if len(sys.argv) > 1 else 'push']()
