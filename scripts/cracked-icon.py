#!/usr/bin/env python3
"""Draws the cracked launcher icon from the whole one.

    python3 scripts/cracked-icon.py

The cracked stone is the launcher icon until the day's session is finished. It is
derived rather than drawn by hand, so changing the whole icon only takes a rerun.
Needs Pillow. Reads and writes android/app/src/main/res/mipmap-*.
"""

from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

RES = Path(__file__).resolve().parent.parent / "android/app/src/main/res"
DENSITIES = ("mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi")
FAMILIES = ("ic_launcher", "ic_launcher_round", "ic_launcher_foreground")

SUPERSAMPLE = 4
BACKGROUND = (7, 5, 12, 255)  # ic_launcher_background
EDGE_LIGHT = (226, 210, 255, 150)
STONE_BRIGHTNESS = 45  # the backdrop stays below this, the stone above it

# Everything below is in fractions of the stone's own bounding box.
SPLIT = [
    (0.50, -0.10), (0.57, 0.11), (0.43, 0.23), (0.59, 0.37), (0.45, 0.51),
    (0.63, 0.63), (0.50, 0.77), (0.62, 0.89), (0.56, 1.10),
]  # fmt: skip
GAP = 0.055
# Kept per half, and each starts just past the split: the overshoot falls on the
# other half, where it is not drawn, so the crack opens cleanly out of the gap.
LEFT_BRANCHES = [
    [(0.47, 0.23), (0.30, 0.27), (0.25, 0.36), (0.12, 0.39)],
    [(0.49, 0.51), (0.31, 0.57), (0.27, 0.68), (0.13, 0.72)],
]
RIGHT_BRANCHES = [
    [(0.55, 0.37), (0.73, 0.35), (0.79, 0.26)],
    [(0.59, 0.63), (0.77, 0.66), (0.83, 0.77), (0.94, 0.79)],
]
BRANCH_WIDTH = 0.05


def stone_box(image):
    flat = Image.new("RGBA", image.size, BACKGROUND)
    flat.alpha_composite(image)
    return flat.convert("L").point(lambda v: 255 if v > STONE_BRIGHTNESS else 0).getbbox()


def crack(whole):
    size = whole.size
    image = whole.resize((size[0] * SUPERSAMPLE, size[1] * SUPERSAMPLE), Image.Resampling.LANCZOS)
    left, top, right, bottom = stone_box(image)
    width, height = right - left, bottom - top

    def at(point):
        return (left + point[0] * width, top + point[1] * height)

    # The two halves, pulled apart along the split, over bare background.
    shift = round(GAP * width / 2)
    half = Image.new("L", image.size, 0)
    ImageDraw.Draw(half).polygon([(0, 0), *map(at, SPLIT), (0, image.height)], fill=255)
    cracked = Image.new("RGBA", image.size, BACKGROUND)
    for mask, dx, branches in (
        (half, -shift, LEFT_BRANCHES),
        (ImageChops.invert(half), shift, RIGHT_BRANCHES),
    ):
        branched = image.copy()
        for branch in branches:
            draw_branch(branched, [at(point) for point in branch], BRANCH_WIDTH * width)
        piece = Image.new("RGBA", image.size, (0, 0, 0, 0))
        piece.paste(branched, (0, 0), mask)
        moved = Image.new("RGBA", image.size, (0, 0, 0, 0))
        moved.paste(piece, (dx, 0))
        cracked.alpha_composite(moved)

    # Same silhouette as the original: round stays round. The foreground is only
    # a cut-out over the same background colour, so it may be filled entirely.
    if whole.getpixel((size[0] // 2, 0))[3] or whole.getpixel((size[0] // 2, size[1] // 8))[3]:
        cracked.putalpha(image.getchannel("A"))
    return cracked


def draw_branch(image, points, width):
    """A crack that tapers to nothing, with light catching its lower edge."""
    layer = Image.new("RGBA", image.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    for offset, colour in ((width * 0.22, EDGE_LIGHT), (0, BACKGROUND)):
        upper, lower = [], []
        for i, (x, y) in enumerate(points):
            reach = width / 2 * (1 - i / (len(points) - 1))
            upper.append((x, y - reach + offset))
            lower.append((x, y + reach + offset))
        draw.polygon(upper + lower[::-1], fill=colour)
    image.alpha_composite(layer)


for family in FAMILIES:
    source = Image.open(RES / f"mipmap-xxxhdpi/{family}.png").convert("RGBA")
    result = crack(source)
    name = family.replace("ic_launcher", "ic_launcher_cracked")
    for density in DENSITIES:
        target = Image.open(RES / f"mipmap-{density}/{family}.png").size
        result.resize(target, Image.Resampling.LANCZOS).save(
            RES / f"mipmap-{density}/{name}.png", optimize=True
        )
