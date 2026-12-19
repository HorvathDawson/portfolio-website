"""Turns the PNG frames from render-engine-run.mjs into the Buell card's animated WebP.

    python3 -I scripts/engine-run/encode.py /tmp/engine-frames [--gif /tmp/buell-running.gif]

Each frame is scaled down from the supersampled render, laid over the cam-chest and gearbox line
art kept from the old section view (side-lines.webp, where the render leaves it uncovered), and
written to section-view.webp (plus its reduced-motion still) in the config's output folder.
--gif also writes a preview GIF on the site's background colour.
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageFilter

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
cfg = json.loads((HERE / 'engine.config.json').read_text())
out = cfg['output']
frames_dir = Path(sys.argv[1])
gif = sys.argv[sys.argv.index('--gif') + 1] if '--gif' in sys.argv else None

size = (out['width'], out['height'])
side = Image.open(HERE / 'side-lines.webp').convert('RGBA')
frames = []
for path in sorted(frames_dir.glob('frame-*.png')):
    im = Image.open(path).convert('RGBA').resize(size, Image.LANCZOS)
    # the old line art shows only where the render (plus a small margin) leaves the canvas empty
    covered = im.getchannel('A').point(lambda a: 255 if a > 8 else 0).filter(ImageFilter.MaxFilter(5))
    under = side.copy()
    under.putalpha(Image.composite(Image.new('L', size, 0), side.getchannel('A'), covered))
    under.alpha_composite(im)
    frames.append(under)

dest = ROOT / out['dir']
ms = round(1000 / out['fps'])
anim = dest / f"{out['name']}.webp"
frames[0].save(anim, save_all=True, append_images=frames[1:], duration=ms, loop=0, quality=out.get('quality', 70), alpha_quality=60, method=4, kmin=len(frames) - 1, kmax=len(frames))
frames[0].save(dest / f"{out['name']}-still.webp", quality=85, method=6)
print(f'{anim.relative_to(ROOT)}: {len(frames)} frames, {anim.stat().st_size // 1024} KB')

if gif:
    bg = (15, 23, 42, 255)  # --dark-blue
    flat = []
    for f in frames:
        b = Image.new('RGBA', size, bg)
        b.alpha_composite(f)
        flat.append(b.convert('RGB').quantize(colors=255, method=Image.MEDIANCUT, dither=Image.Dither.NONE))
    flat[0].save(gif, save_all=True, append_images=flat[1:], duration=ms, loop=0, optimize=False, disposal=1)
    print(f'{gif}: {Path(gif).stat().st_size // 1024} KB')
