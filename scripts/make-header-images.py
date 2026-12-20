"""Build the derived parallax-header images from public/assets/header/layer-*.webp.

    python3 scripts/make-header-images.py

Writes:
  public/assets/header/layer-N-1500.webp   half-size layers for phones (srcset)
  src/assets/header-placeholder.webp       blurred 300x200 composite with a
                                           transparent sky, inlined into the CSS
                                           as the backdrop while layers decode
  public/assets/og/home.jpg                1200x630 link-preview image

Re-run after changing any header layer.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
HEADER = ROOT / "public" / "assets" / "header"
SKY = (0xFC, 0xF7, 0xF0)  # --warm-white, the daytime sky behind the layers


def layers() -> list[Path]:
    return sorted(HEADER.glob("layer-[0-9].webp"), key=lambda p: int(p.stem.split("-")[1]))


def composite(size: tuple[int, int]) -> Image.Image:
    scene = Image.new("RGBA", size, SKY + (255,))
    for path in layers():
        with Image.open(path) as im:
            scene.alpha_composite(im.convert("RGBA").resize(size, Image.LANCZOS))
    return scene.convert("RGB")


def placeholder(size: tuple[int, int], blur: float) -> Image.Image:
    """The layers blurred, over a transparent sky so the live sky (and its
    day/night colour) shows through. The alpha is shrunk before blurring so
    the soft edge stays inside the sharp silhouettes when both are drawn."""
    scene = Image.new("RGBA", size, (0, 0, 0, 0))
    for path in layers():
        with Image.open(path) as im:
            scene.alpha_composite(im.convert("RGBA").resize(size, Image.LANCZOS))
    rgba = np.asarray(scene, dtype=np.float32) / 255
    alpha = Image.fromarray((rgba[..., 3] * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3))
    a = np.asarray(alpha, dtype=np.float32) / 255
    # Blur premultiplied colour so transparent pixels don't darken the edges.
    def gauss(ch: np.ndarray) -> np.ndarray:
        im = Image.fromarray((ch * 255).round().astype(np.uint8))
        return np.asarray(im.filter(ImageFilter.GaussianBlur(blur)), dtype=np.float32) / 255
    pre = [gauss(rgba[..., c] * a) for c in range(3)]
    ab = gauss(a)
    rgb = np.stack([c / np.maximum(ab, 1e-4) for c in pre], -1)
    out = np.dstack([np.clip(rgb, 0, 1), ab]) * 255
    return Image.fromarray(out.round().astype(np.uint8), "RGBA")


def report(path: Path) -> None:
    print(f"{path.relative_to(ROOT)}  {path.stat().st_size // 1024} KB")


def main() -> None:
    for path in layers():
        with Image.open(path) as im:
            half = im.resize((im.width // 2, im.height // 2), Image.LANCZOS)
            out = path.with_name(f"{path.stem}-1500.webp")
            # Lossy alpha: the silhouettes are where the bytes go, and at phone
            # size the difference is invisible.
            half.save(out, "WEBP", quality=80, alpha_quality=70, method=6)
            report(out)

    out = ROOT / "src" / "assets" / "header-placeholder.webp"
    out.parent.mkdir(exist_ok=True)
    placeholder((300, 200), 1.5).save(out, "WEBP", quality=60, alpha_quality=50, method=6)
    report(out)

    # 3:2 scene at 1200 wide is 800 tall; trim to 630, mostly from the dark
    # foreground at the bottom so the peak keeps its headroom.
    scene = composite((1200, 800))
    top = 20
    og = scene.crop((0, top, 1200, top + 630))
    out = ROOT / "public" / "assets" / "og" / "home.jpg"
    og.save(out, "JPEG", quality=85, optimize=True, progressive=True)
    report(out)


if __name__ == "__main__":
    main()
