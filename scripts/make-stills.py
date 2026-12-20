"""Write a static `*-still.webp` (its first frame) next to each animated WebP.

The site swaps these in (via <picture>) when the visitor prefers reduced
motion. Screen recordings are MP4s (LoopVideo) whose `*-still.webp` sits
beside them; scripts/record-demos.mjs writes the Can I Fish This? ones.
Re-run after adding or replacing an animated WebP:

    python3 scripts/make-stills.py
"""
from pathlib import Path

from PIL import Image

ASSETS = Path(__file__).resolve().parent.parent / "public" / "assets"

def main() -> None:
    for path in sorted(ASSETS.rglob("*.webp")):
        if path.stem.endswith("-still"):
            continue
        with Image.open(path) as im:
            if getattr(im, "n_frames", 1) < 2:
                continue
            im.seek(0)
            still = path.with_name(f"{path.stem}-still.webp")
            im.convert("RGBA").save(still, "WEBP", quality=85, method=6)
            print(f"{still.relative_to(ASSETS.parent)}  {still.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
