# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["rembg[cpu]>=2.0.60", "numpy", "scipy", "pillow", "pymatting", "opencv-python-headless"]
# ///
"""The menu's cups: the photos, cut out, on one shared canvas.

    npm run assets:menu                          (uv fetches the packages; the first run also downloads
                                                  the cut-out model, ~930 MB. All of it runs on this machine)
    uv run scripts/menu-cutouts.py --check DIR   also writes contact sheets on maroon, to look at the edges

public/assets/ichi-menu/_gemini-originals/<slug>-480-ichi.*  →  public/assets/menu/<slug>.webp (480 × 800)
source-assets/drinks/hot-chocolate.png (the 3D still)            and <slug>@2x.webp (768 × 1280)

The large one is twice the widest a cup is ever shown (src/menu.css: 20rem, × 1.2 for the bestseller). The small
one is what a phone needs, so it is not half of it: the browser picks by width (srcset in menu.tsx).

The originals are only read. Every cup stands on the canvas's bottom edge, its body centred and its rim the
same width, so the shelves need no per-drink numbers (src/menu.css). Masks are kept in the temp folder:
delete them to cut again.
"""

import argparse
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
PHOTOS = ROOT / "public/assets/ichi-menu/_gemini-originals"
STILLS = {"hot-chocolate": ROOT / "source-assets/drinks/hot-chocolate.png"}
OUT = ROOT / "public/assets/menu"
MASKS = Path(tempfile.gettempdir()) / "ichi-menu-masks"

CANVAS = (768, 1280)
SMALL = (480, 800)
RIM = 640  # the rim's width on it: room beside it for what hangs over (a biscuit, a chocolate bar)
BUDGET = 60 * 1024
MAROON = (142, 63, 48)
# the print of another café's cup still showed through the back wall here: x0, y0, x1, y1 in the photo
REMNANTS = {"blueberry-mojito": (540, 285, 890, 555)}


def predicted(slug: str, photo: Image.Image, session: list) -> np.ndarray:
    """The model's mask, 0..1."""
    kept = MASKS / f"{slug}.png"
    if not kept.exists():
        from rembg import new_session, remove

        if not session:
            session.append(new_session("birefnet-general"))
        MASKS.mkdir(parents=True, exist_ok=True)
        remove(photo, session=session[0], only_mask=True).save(kept)
    return np.asarray(Image.open(kept).convert("L"), np.float64) / 255


def clean(photo: Image.Image, box: tuple[int, int, int, int]) -> Image.Image:
    """Paints the strong blue ink inside the box over with what is around it."""
    import cv2

    rgb = np.array(photo)
    ink = np.zeros(rgb.shape[:2], bool)
    part = np.s_[box[1] : box[3], box[0] : box[2]]
    r, b = rgb[..., 0].astype(int), rgb[..., 2].astype(int)
    ink[part] = (b - r)[part] > 38
    ink = ndimage.binary_dilation(ndimage.binary_opening(ink), iterations=7)
    return Image.fromarray(cv2.inpaint(rgb, ink.astype(np.uint8), 9, cv2.INPAINT_TELEA))


def biggest(mask: np.ndarray) -> np.ndarray:
    labels, n = ndimage.label(mask)
    if n < 2:
        return mask
    return labels == 1 + np.argmax(ndimage.sum_labels(mask, labels, range(1, n + 1)))


def cut(photo: Image.Image, alpha: np.ndarray) -> np.ndarray:
    """RGBA 0..1: one solid cup, its edge pulled in past the beige, the edge's colour taken from the cup."""
    from pymatting import estimate_foreground_ml

    rgb = np.asarray(photo.convert("RGB"), np.float64) / 255
    solid = ndimage.binary_fill_holes(biggest(alpha > 0.5))
    # a clear cup is see-through, not full of holes: everything inside the outline stays
    # (padded: where the photo itself cuts the rim, that is an edge like any other)
    inside = ndimage.distance_transform_edt(np.pad(solid, 1))[1:-1, 1:-1]
    # 2 px in (of ~1600), then 3 px of softness: less than one pixel of the shipped picture
    soft = np.clip((inside - 2) / 3, 0, 1)
    colour = estimate_foreground_ml(rgb, soft)
    # the outermost ring still mixes in the backdrop: give it the colour just inside it
    core = inside > 9
    nearest = ndimage.distance_transform_edt(~core, return_distances=False, return_indices=True)
    inner = ndimage.gaussian_filter(colour, (1.5, 1.5, 0))[tuple(nearest)]
    mix = np.clip((9 - inside) / 6, 0, 1)[..., None]
    colour = colour * (1 - mix) + inner * mix
    return np.dstack([np.clip(colour, 0, 1), soft])


def body(alpha: np.ndarray) -> tuple[float, float]:
    """The cup's own middle and rim width. Its sides are straight: fitted low on the cup, where nothing hangs over."""
    rows = np.where((alpha > 0.5).any(axis=1))[0]
    top, bottom = rows[0], rows[-1]
    tall = bottom - top
    ys = np.arange(int(top + tall * 0.5), int(top + tall * 0.86))
    left = np.array([np.argmax(alpha[y] > 0.5) for y in ys])
    right = np.array([alpha.shape[1] - 1 - np.argmax(alpha[y][::-1] > 0.5) for y in ys])
    (la, lb), (ra, rb) = np.polyfit(ys, left, 1), np.polyfit(ys, right, 1)
    rim = top + tall * 0.12
    return ((la + ra) * rim + lb + rb) / 2, (ra - la) * rim + rb - lb


def place(rgba: np.ndarray) -> Image.Image:
    """On the shared canvas, premultiplied while it is resized so no colour leaks in from outside."""
    alpha = rgba[..., 3]
    middle, rim = body(alpha)
    ys, xs = np.where(alpha > 0.02)
    foot = ys.max() + 1
    scale = min(RIM / rim, CANVAS[1] / (foot - ys.min()))
    half = CANVAS[0] / 2 / scale
    box = (middle - half, foot - CANVAS[1] / scale, middle + half, foot)
    # something hangs over too far to fit: the cup makes room for it
    shift = min(0, xs.min() - 2 / scale - box[0]) + max(0, xs.max() + 2 / scale - box[2])
    box = (box[0] + shift, box[1], box[2] + shift, box[3])
    pad = int(max(0, -box[0], -box[1], box[2] - alpha.shape[1])) + 2
    pre = np.dstack([rgba[..., :3] * alpha[..., None], alpha])
    pre = np.pad(pre, ((pad, pad), (pad, pad), (0, 0)))
    box = tuple(v + pad for v in box)
    planes = [
        np.asarray(Image.fromarray(pre[..., c].astype(np.float32), "F").resize(CANVAS, Image.Resampling.LANCZOS, box=box))
        for c in range(4)
    ]
    a = np.clip(planes[3], 0, 1)
    a[a < 0.012] = 0
    rgb = np.dstack(planes[:3]) / np.maximum(a, 1e-3)[..., None]
    rgb[a == 0] = 0
    return Image.fromarray((np.clip(np.dstack([rgb, a]), 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")


def save(slug: str, big: Image.Image) -> None:
    small = big.convert("RGBa").resize(SMALL, Image.Resampling.LANCZOS).convert("RGBA")
    sizes = []
    for image, name in ((small, f"{slug}.webp"), (big, f"{slug}@2x.webp")):
        for quality in (82, 76, 70, 62):
            image.save(OUT / name, quality=quality, alpha_quality=90, method=6)
            if (OUT / name).stat().st_size <= BUDGET:
                break
        sizes.append((OUT / name).stat().st_size / 1024)
    print(f"{slug:26s} 480 {sizes[0]:5.1f} KB   768 {sizes[1]:5.1f} KB{'   OVER' if max(sizes) * 1024 > BUDGET else ''}")


def sheets(cups: dict[str, Image.Image], folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    names = sorted(cups)
    for k in range(0, len(names), 6):
        sheet = Image.new("RGBA", (6 * (CANVAS[0] + 20), CANVAS[1] + 40), MAROON)
        for i, name in enumerate(names[k : k + 6]):
            sheet.alpha_composite(cups[name], (i * (CANVAS[0] + 20) + 10, 10))
            ImageDraw.Draw(sheet).text((i * (CANVAS[0] + 20) + 14, CANVAS[1] + 18), name, fill="white")
        sheet.convert("RGB").save(folder / f"cups-{k // 6 + 1}.png")


def main() -> None:
    args = argparse.ArgumentParser()
    args.add_argument("--check", type=Path)
    check = args.parse_args().check
    OUT.mkdir(parents=True, exist_ok=True)
    session: list = []
    cups: dict[str, Image.Image] = {}
    for file in sorted(PHOTOS.iterdir()):
        slug = file.stem.removesuffix("-480-ichi")
        photo = Image.open(file)
        if photo.mode == "RGBA":
            # some were cut already, but roughly: back on a flat beige, and cut like the others
            flat = Image.new("RGBA", photo.size, (235, 230, 219, 255))
            flat.alpha_composite(photo)
            photo = flat
        photo = photo.convert("RGB")
        mask = predicted(slug, photo, session)
        if slug in REMNANTS:
            photo = clean(photo, REMNANTS[slug])
        cups[slug] = place(cut(photo, mask))
        save(slug, cups[slug])
    for slug, file in STILLS.items():
        still = np.asarray(Image.open(file).convert("RGBA"), np.float64) / 255
        # the 3D's own contact shadow is soft: the cup is not
        solid = ndimage.binary_opening(biggest(still[..., 3] > 0.97), iterations=2)
        still[..., 3] *= ndimage.binary_dilation(solid, iterations=1)
        cups[slug] = place(still)
        save(slug, cups[slug])
    if check:
        sheets(cups, check)


if __name__ == "__main__":
    main()
