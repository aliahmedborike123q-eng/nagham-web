import json, os, subprocess, sys, concurrent.futures

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cat = json.load(open(os.path.join(ROOT, 'catalog.json')))
outdir = os.path.join(ROOT, 'audio')
os.makedirs(outdir, exist_ok=True)

def one(t):
    dst = os.path.join(outdir, t['id'] + '.mp3')
    if os.path.exists(dst) and os.path.getsize(dst) > 50000:
        return t['id'], t.get('duration', 0), True
    src = '/tmp/src_%s.mp3' % t['id']
    r = subprocess.run(['curl', '-sL', '-m', '240', '-o', src, t['stream']], capture_output=True)
    if not (os.path.exists(src) and os.path.getsize(src) > 50000):
        print('download failed', t['id'])
        return t['id'], None, False
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', src, '-ac', '1', '-ar', '44100',
                    '-b:a', '48k', '-map_metadata', '-1', dst], capture_output=True)
    dur = t.get('duration', 0)
    p = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration',
                        '-of', 'default=nw=1:nk=1', dst], capture_output=True, text=True)
    try:
        dur = int(float(p.stdout.strip()))
    except Exception:
        pass
    return t['id'], dur, os.path.exists(dst)

durs = {}
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
    for tid, dur, ok in ex.map(one, cat):
        if ok:
            durs[tid] = dur

for t in cat:
    t['archive'] = t['stream']
    if t['id'] in durs:
        t['stream'] = 'audio/%s.mp3' % t['id']
        if durs[t['id']]:
            t['duration'] = durs[t['id']]
    else:
        pass  # keep remote stream if the local file is missing

with open(os.path.join(ROOT, 'catalog.js'), 'w') as f:
    f.write('window.CATALOG = ')
    json.dump(cat, f, ensure_ascii=False)
    f.write(';\n')

total = sum(os.path.getsize(os.path.join(outdir, f)) for f in os.listdir(outdir) if f.endswith('.mp3'))
print('bundled', len(durs), 'tracks,', round(total / 1048576, 1), 'MB')
