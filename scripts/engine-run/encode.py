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

# Half-size copies of the running layers for stacked (phone and tablet) layouts.
half = (size[0] // 2, size[1] // 2)
static.resize(half, Image.LANCZOS).save(dest / 'section-static-half.webp', quality=82, method=6)
small = [f.resize(half, Image.LANCZOS) for f in frames]
small[0].save(dest / f"{out['name']}-half.webp", save_all=True, append_images=small[1:], duration=ms, loop=0,
              quality=out.get('quality', 70), alpha_quality=60, method=4, kmin=len(small) - 1, kmax=len(small))

# Coming apart (render-engine-run.mjs --explode): frame 0 apart, last frame assembled.
exploded = sorted(frames_dir.glob('explode-*.png'))
if exploded:
    ex = cfg['explode']
    n = len(exploded)
    cx, cy = cfg['view']['crankPx']
    side_full = Image.open(HERE / 'side-lines.webp').convert('RGBA')

    def zoomed_side(z):
        """The gearbox line art, scaled about the crank like the camera (it stays with the case)."""
        return side_full.transform(size, Image.AFFINE, (1 / z, 0, cx - cx / z, 0, 1 / z, cy - cy / z), Image.BICUBIC)

    def zoom_at(i):
        t = i / (n - 1)
        e = 1 - t * t * (3 - 2 * t)
        return ex['zoomApart'] + (1 - ex['zoomApart']) * (1 - e)

    cols = 4
    rows = -(-n // cols)
    sheet = Image.new('RGBA', (size[0] * cols, size[1] * rows))
    for i, path in enumerate(exploded):
        f = zoomed_side(zoom_at(i))
        f.alpha_composite(Image.open(path).convert('RGBA').resize(size, Image.LANCZOS))
        sheet.paste(f, ((i % cols) * size[0], (i // cols) * size[1]))
    sheet.save(dest / 'assemble-sprite.webp', quality=72, alpha_quality=70, method=6)
    sheet.resize((sheet.width // 2, sheet.height // 2), Image.LANCZOS).save(dest / 'assemble-sprite-half.webp', quality=72, alpha_quality=70, method=6)

    # Line art of the engine apart, for the card at rest: edges of the coloured render.
    import numpy as np
    src = np.asarray(Image.open(exploded[0]).convert('RGBA')).astype(np.float32) / 255
    feat = np.concatenate([src[..., :3] * src[..., 3:4], src[..., 3:4]], -1)
    gx = np.zeros_like(feat)
    gy = np.zeros_like(feat)
    gx[:, 1:-1] = feat[:, 2:] - feat[:, :-2]
    gy[1:-1] = feat[2:] - feat[:-2]
    g = np.sqrt((gx ** 2 + gy ** 2).sum(-1))
    lines = np.zeros(src.shape[:2] + (4,), np.uint8)
    lines[..., :3] = 255
    lines[..., 3] = (np.clip((g - 0.25) / 0.15, 0, 1) * 255).astype(np.uint8)
    outline = zoomed_side(zoom_at(0))
    outline.alpha_composite(Image.fromarray(lines).resize(size, Image.LANCZOS))
    outline.save(dest / 'outline-exploded.webp', quality=85, alpha_quality=80, method=6)
    meta = dict(frames=n, cols=cols, rows=rows)
    (ROOT / 'src/components/visuals/buell-assemble.meta.json').write_text(json.dumps(meta) + '\n')
    for name in ('assemble-sprite.webp', 'assemble-sprite-half.webp', 'outline-exploded.webp', 'section-static-half.webp', f"{out['name']}-half.webp"):
        print(f'{name}: {(dest / name).stat().st_size // 1024} KB')
