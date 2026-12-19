"""Turns the PNGs from render-engine-run.mjs into the Buell card's two coloured layers.

    python3 -I scripts/engine-run/encode.py /tmp/engine-frames [--gif /tmp/buell-running.gif]

- section-static.webp: the engine parts that never move (static.png), drawn once, over the
  cam-chest and gearbox line art kept from the old section view (side-lines.webp).
- section-view.webp: the moving parts and gas only (frame-NNN.png), animated, plus its
  reduced-motion still. Keeping the detailed heads out of the animation keeps it small.
--gif also writes a preview GIF of the two stacked on the site's background colour.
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
dest = ROOT / out['dir']

# static layer: the old line art shows only where the engine (plus a small margin) leaves the canvas empty
static = Image.open(frames_dir / 'static.png').convert('RGBA').resize(size, Image.LANCZOS)
side = Image.open(HERE / 'side-lines.webp').convert('RGBA')
covered = static.getchannel('A').point(lambda a: 255 if a > 8 else 0).filter(ImageFilter.MaxFilter(5))
side.putalpha(Image.composite(Image.new('L', size, 0), side.getchannel('A'), covered))
side.alpha_composite(static)
static = side
static.save(dest / 'section-static.webp', quality=82, method=6)

frames = [Image.open(p).convert('RGBA').resize(size, Image.LANCZOS) for p in sorted(frames_dir.glob('frame-*.png'))]
ms = round(1000 / out['fps'])
anim = dest / f"{out['name']}.webp"
frames[0].save(anim, save_all=True, append_images=frames[1:], duration=ms, loop=0,
               quality=out.get('quality', 70), alpha_quality=60, method=4, kmin=len(frames) - 1, kmax=len(frames))
frames[0].save(dest / f"{out['name']}-still.webp", quality=85, method=6)
for f in (dest / 'section-static.webp', anim):
    print(f'{f.relative_to(ROOT)}: {f.stat().st_size // 1024} KB')

if gif:
    bg = Image.new('RGBA', size, (15, 23, 42, 255))  # --dark-blue
    bg.alpha_composite(static)
    flat = []
    for f in frames:
        b = bg.copy()
        b.alpha_composite(f)
        flat.append(b.convert('RGB').quantize(colors=255, method=Image.MEDIANCUT, dither=Image.Dither.NONE))
    flat[0].save(gif, save_all=True, append_images=flat[1:], duration=ms, loop=0, disposal=1)
    print(f'{gif}: {Path(gif).stat().st_size // 1024} KB')
