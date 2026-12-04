"""Cut the all-Japan J-SHIS 2024 250 m mesh CSV once into per-1st-mesh files (CODE + the four 30-year
probability columns), so each prefecture build reads only the meshes it needs. Usage: python3 jshis_split.py"""
import io, os, zipfile
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'raw', 'jshis', 'P-Y2024-MAP-AVR-TTL_MTTL.zip')
OUT = os.path.join(HERE, 'raw', 'jshis', 'split')
os.makedirs(OUT, exist_ok=True)
fh, n = {}, 0
with zipfile.ZipFile(SRC) as z:
    for info in z.infolist():
        if not info.filename.endswith('.csv'): continue
        for line in io.TextIOWrapper(z.open(info), encoding='ascii'):
            if line[0] == '#' or not line[:10].isdigit(): continue
            m = line[:4]
            if m not in fh: fh[m] = open(os.path.join(OUT, m + '.csv'), 'w')
            fh[m].write(','.join(line.split(',')[:5]) + '\n'); n += 1
for f in fh.values(): f.close()
print(n, 'meshes in', len(fh), 'files')
