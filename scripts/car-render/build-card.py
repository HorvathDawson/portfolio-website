"""Rebuilds the Garage card in one go: packs the current A40 parts, renders the loop, writes the sprite sheets,
their meta file and a preview GIF, and points the card at them.

    python3 scripts/car-render/build-card.py <parts dir> <scan dir> <seat.npz> --version 7 [--gif /tmp/a40-card.gif]

<parts dir> holds core.json, susp.json and drive.json from the A40 master model page (car/), <scan dir> the cleaned
scan STLs. Use a new version number each time: files in public/ aren't hashed, so browsers keep the old sheet.
Which parts move together is set in pack-current.py; where and when each unit moves is `explodes.layouts` in
a40.config.json."""
import argparse, json, re, subprocess, sys, tempfile
from pathlib import Path
from PIL import Image

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
for a in ('parts', 'scan', 'seat'): ap.add_argument(a)
ap.add_argument('--version', type=int, required=True)
ap.add_argument('--gif')
ap.add_argument('--skip-pack', action='store_true')
o = ap.parse_args()
root = Path(__file__).resolve().parents[2]
SHOT, COLS, OUT, LOOP = 'threequarterRight', 8, 40, 86   # 40 frames out; the way back replays them in reverse
cfg = json.loads((root / 'scripts/car-render/a40.config.json').read_text())
W, H = cfg['frameWidth'], cfg['frameHeight']

if not o.skip_pack:
    out = root / cfg['dir']
    for f in out.glob('*.stl'): f.unlink()
    subprocess.run([sys.executable, root / 'scripts/car-render/pack-current.py', o.parts, o.scan, o.seat, out], check=True)

tmp = Path(tempfile.mkdtemp())
subprocess.run(['node', 'scripts/render-car.mjs', '--mode', 'exploded', '--variant', 'layouts', '--frames', str(LOOP), '--only', str(OUT),
                '--cols', str(COLS), '--shot', SHOT, '--out', str(tmp)], cwd=root, check=True, stdout=subprocess.DEVNULL)

art = root / 'public/assets/projects/a40-render'
sheets = {k: Image.open(tmp / f'a40-exploded-layouts-{SHOT}-{k}.png').convert('RGBA') for k in ('colored', 'outline')}
for old in art.glob('a40-exploded-*-v*.webp'): old.unlink()
for k, q in (('colored', 80), ('outline', 78)):
    f = art / f'a40-exploded-{k}-v{o.version}.webp'
    sheets[k].save(f, quality=q, method=6)
    print(f.name, f.stat().st_size // 1000, 'kB', sheets[k].size)

last = OUT - 1
back = [round(last - last * i / 29) for i in range(1, 30)]
seq = list(range(OUT)) + [last] * 13 + back + [0] * 5
fps = 12
meta = dict(frames=OUT, cols=COLS, rows=-(-OUT // COLS), frameWidth=W, frameHeight=H, mode='exploded', shot=SHOT, fps=fps,
            durationSeconds=round(len(seq) / fps, 2), restFrame=0,
            note="frames 0-39 = assembled to fully exploded, seen from the car's right side; the sequence plays out, holds, and back",
            sequence=seq)
(root / 'src/components/visuals/a40-exploded.meta.json').write_text(json.dumps(meta, indent=2) + '\n')
tsx = root / 'src/components/visuals/A40Exploded.tsx'
tsx.write_text(re.sub(r'(a40-exploded-(?:colored|outline)-v)\d+', rf'\g<1>{o.version}', tsx.read_text()))

if o.gif:
    frames = []
    for i in range(OUT):
        x, y = i % COLS * W, i // COLS * H
        c = sheets['colored'].crop((x, y, x + W, y + H)); b = Image.new('RGB', (W, H), (16, 20, 34)); b.paste(c, (0, 0), c); frames.append(b)
    pal = frames[last].quantize(128)
    g = [f.quantize(palette=pal, dither=0) for f in frames]; g = [g[i] for i in seq]
    g[0].save(o.gif, save_all=True, append_images=g[1:], duration=1000 // fps, loop=0)
