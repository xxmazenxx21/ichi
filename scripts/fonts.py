"""Build the shipped web fonts from source-assets/fonts (see the cafe-media skill).

Run: npm run assets:fonts   (needs: pip install fonttools brotli)

Originals and their OFL texts sit side by side in source-assets/fonts. To change a
face: edit FONTS, declare its @font-face (src/index.css, or src/critical.css for the
boot screen's display face, which is inlined) and name the family in the --font-*
tokens and in src/lib/boot-fonts.ts.
"""

from io import BytesIO
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "source-assets" / "fonts"
OUT = ROOT / "public" / "fonts"

LATIN = [
    *range(0x20, 0x7F),
    *range(0xA0, 0x100),
    0x2013, 0x2014, *range(0x2018, 0x2020), 0x2026,
]

# on top of fontTools' default features: lining and tabular figures for prices, and
# brackets that line up with capitals, for "(COFFEE)"
EXTRA_FEATURES = ["lnum", "tnum", "case"]

# (file in source-assets/fonts, shipped name, axes: a number pins one, a (min, max) keeps a range)
Axes = dict[str, float | tuple[float, float]]
FONTS: list[tuple[str, str, Axes | None]] = [
    ("manrope.ttf", "manrope-800.woff2", {"wght": 800}),
    ("inter.ttf", "inter.woff2", {"opsz": 14, "wght": (400, 600)}),
    ("jetbrains-mono.ttf", "jetbrains-mono-500.woff2", {"wght": 500}),
]


def add_nbsp(font: TTFont) -> None:
    """Map U+00A0 to the space glyph when a font lacks it, so "100 egp" stays on one line."""
    for table in font["cmap"].tables:
        if table.isUnicode() and 0x20 in table.cmap and 0xA0 not in table.cmap:
            table.cmap[0xA0] = table.cmap[0x20]


def write_subset(font: TTFont, unicodes: list[int], out: Path) -> None:
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.layout_features = [*opts.layout_features, *EXTRA_FEATURES]
    opts.name_IDs = ["*"]
    opts.notdef_outline = True
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=unicodes)
    sub.subset(font)
    font.flavor = "woff2"
    font.save(out)


def main() -> None:
    if not FONTS:
        print("no fonts configured (see FONTS in scripts/fonts.py)")
        return
    OUT.mkdir(parents=True, exist_ok=True)
    for source, name, axes in FONTS:
        font = TTFont(SRC / source)
        if axes:
            # through bytes: a partly pinned font lists glyphs without variations only once reloaded
            pinned = BytesIO()
            instantiateVariableFont(font, axes).save(pinned)
            pinned.seek(0)
            font = TTFont(pinned)
        add_nbsp(font)
        write_subset(font, LATIN, OUT / name)
        print(f"{name:28} {(OUT / name).stat().st_size:>8}")


if __name__ == "__main__":
    main()
