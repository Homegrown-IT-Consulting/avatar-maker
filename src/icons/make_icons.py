"""Render the PNG app icons from the same geometry as src/icons/icon.svg (Pillow only).

Usage: python3 src/icons/make_icons.py src/icons
Rounded corners for the 'any' icons; full-bleed squares for apple-touch-icon and maskable
(the OS applies its own mask). The glyph is scaled to sit inside the 80% maskable safe zone there.
"""
import sys, pathlib
from PIL import Image, ImageDraw

out = pathlib.Path(sys.argv[1])
S = 2048
u = S / 32
BLUE, WHITE = (11, 128, 184), (255, 255, 255)


def render(rounded, glyph_scale=1.0):
    bg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(bg)
    if rounded:
        d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(7 * u), fill=BLUE + (255,))
    else:
        d.rectangle([0, 0, S, S], fill=BLUE + (255,))
    k = glyph_scale

    def pt(x, y):  # scale around the centre (16, 16)
        return ((16 + (x - 16) * k) * u, (16 + (y - 16) * k) * u)

    cx, cy, r = 16, 12.5, 4.6
    (x0, y0), (x1, y1) = pt(cx - r, cy - r), pt(cx + r, cy + r)
    d.ellipse([x0, y0, x1, y1], fill=WHITE + (255,))
    # shoulders: half ellipse approximating the SVG path (M7 25.5 c0-5 4-7.6 9-7.6 s9 2.6 9 7.6 z)
    (a0, b0), (a1, b1) = pt(7, 25.5 - 7.6), pt(25, 25.5 + 7.6)
    shoulders = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(shoulders).ellipse([a0, b0, a1, b1], fill=WHITE + (255,))
    clip = Image.new("L", (S, S), 0)
    ImageDraw.Draw(clip).rectangle([0, int(pt(0, 17.9)[1]), S, int(pt(0, 25.5)[1])], fill=255)
    bg.paste(shoulders, (0, 0), Image.composite(shoulders.split()[3], Image.new("L", (S, S), 0), clip))
    return bg


r, s, m = render(True), render(False).convert("RGB"), render(False, 0.8).convert("RGB")
for name, im, size in [("icon-192.png", r, 192), ("icon-512.png", r, 512),
                       ("icon-maskable-512.png", m, 512), ("apple-touch-icon.png", s, 180)]:
    im.resize((size, size), Image.LANCZOS).save(out / name, optimize=True)
print("icons written to", out)
