#!/usr/bin/env python3
"""Render the Better Terminal app icon sources (`icon-src/`).

Design: dark indigo squircle with the app's glass look — blue + teal ambient
glow, a frosted glass pane with a diagonal specular sheen — and a mint `>_`
terminal prompt.

Outputs (1024 px, rendered at 2048 and downsampled):
  icon-src/app-icon.png      rounded squircle: background + glass + glyph
  icon-src/app-icon-bg.png   full-bleed background + glass (Android adaptive bg)
  icon-src/app-icon-fg.png   transparent, glyph only   (Android adaptive fg)
  icon-src/icon.json         manifest for `cargo tauri icon`

Then: cargo tauri icon icon-src/icon.json
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

S = 2048  # supersampled canvas; everything below is in 0..1 units
OUT = Path(__file__).resolve().parent.parent / "icon-src"

BASE_TOP = (10, 15, 30)
BASE_BOTTOM = (20, 30, 62)
BLUE = (59, 107, 255)
TEAL = (23, 195, 162)
MINT_TOP = (140, 250, 226)
MINT_BOTTOM = (45, 212, 191)


def radial_glow(size: int, cx: float, cy: float, radius: float, color, strength: float) -> np.ndarray:
    """Additive radial glow as an RGB float array (size, size, 3), 0..255."""
    ys, xs = np.mgrid[0:size, 0:size].astype(np.float32) / (size - 1)
    d = np.sqrt((xs - cx) ** 2 + (ys - cy) ** 2) / radius
    fall = np.clip(1.0 - d, 0.0, 1.0) ** 2.2
    out = np.zeros((size, size, 3), np.float32)
    for c in range(3):
        out[..., c] = fall * strength * color[c]
    return out


def background(size: int) -> Image.Image:
    ys = np.linspace(0.0, 1.0, size, dtype=np.float32)[:, None, None]
    top = np.array(BASE_TOP, np.float32)
    bot = np.array(BASE_BOTTOM, np.float32)
    img = top * (1.0 - ys) + bot * ys  # linear vertical gradient
    img = np.broadcast_to(img, (size, size, 3)).copy()
    img += radial_glow(size, 0.10, 0.06, 1.25, BLUE, 0.62)
    img += radial_glow(size, 0.94, 0.96, 1.15, TEAL, 0.52)
    img += radial_glow(size, 0.62, 0.30, 0.75, (120, 90, 255), 0.30)
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB").convert("RGBA")


def rrect_mask(size: int, box, radius: float) -> Image.Image:
    m = Image.new("L", (size * 2, size * 2), 0)
    d = ImageDraw.Draw(m)
    x0, y0, x1, y1 = [int(v * size * 2) for v in box]
    d.rounded_rectangle((x0, y0, x1, y1), radius=int(radius * size * 2), fill=255)
    return m.resize((size, size), Image.LANCZOS)


def glass_panel(base: Image.Image) -> Image.Image:
    """Frosted pane: blurred backdrop, a white veil and a diagonal specular sheen."""
    size = base.size[0]
    box = (0.12, 0.12, 0.88, 0.88)
    rad = 0.13
    mask = rrect_mask(size, box, rad)

    blurred = base.filter(ImageFilter.GaussianBlur(size * 0.035)).convert("RGBA")
    arr = np.asarray(blurred).astype(np.float32)[..., :3]

    # white veil (frost) + diagonal sheen from the top-left corner
    ys, xs = np.mgrid[0:size, 0:size].astype(np.float32) / (size - 1)
    sheen = np.clip(1.0 - (xs * 0.45 + ys * 0.70) / 1.05, 0.0, 1.0) ** 2.4 * 46.0
    arr = arr * 0.85 + 255.0 * 0.10 + sheen[..., None] * 0.75
    content = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB").convert("RGBA")

    clear = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    panel = Image.composite(content, clear, mask)

    # rim: bright glass edge
    rim = Image.new("RGBA", (size * 2, size * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(rim)
    x0, y0, x1, y1 = [int(v * size * 2) for v in box]
    w = max(2, int(size * 0.0055 * 2))
    d.rounded_rectangle((x0, y0, x1, y1), radius=int(rad * size * 2), outline=(255, 255, 255, 110), width=w)
    rim = rim.resize((size, size), Image.LANCZOS)
    panel = Image.alpha_composite(panel, rim)

    return Image.alpha_composite(base, panel)


def glyph_layer(size: int) -> Image.Image:
    """The `>_` prompt in mint, on transparency, with a soft glow beneath."""
    W = size * 2
    g = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(g)
    stroke = int(0.082 * W)
    pts = [(0.30 * W, 0.34 * W), (0.495 * W, 0.50 * W), (0.30 * W, 0.66 * W)]
    d.line(pts, fill=(94, 234, 212, 255), width=stroke, joint="curve")
    for x, y in pts:
        r = stroke / 2
        d.ellipse((x - r, y - r, x + r, y + r), fill=(94, 234, 212, 255))
    bx0, by0, bx1, by1 = 0.545 * W, 0.617 * W, 0.745 * W, 0.682 * W
    d.rounded_rectangle((bx0, by0, bx1, by1), radius=int(0.020 * W), fill=(94, 234, 212, 255))

    # vertical mint gradient inside the glyph
    grad = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    for y in range(W):
        t = y / (W - 1)
        col = tuple(int(MINT_TOP[i] * (1 - t) + MINT_BOTTOM[i] * t) for i in range(3))
        gd.line((0, y, W, y), fill=col + (255,))
    grad.putalpha(g.getchannel("A"))
    g = grad

    # glow
    glow = g.filter(ImageFilter.GaussianBlur(W * 0.012))
    glow.putalpha(glow.getchannel("A").point(lambda v: int(v * 0.38)))
    out = Image.alpha_composite(glow, g)
    return out.resize((size, size), Image.LANCZOS)


def rounded_icon(img: Image.Image, radius: float = 0.225) -> Image.Image:
    size = img.size[0]
    mask = rrect_mask(size, (0.0, 0.0, 1.0, 1.0), radius)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    bg = glass_panel(background(S))          # background + glass pane, full bleed
    fg = glyph_layer(S)                       # transparent + glyph
    icon = rounded_icon(Image.alpha_composite(bg, fg))

    small = (1024, 1024)
    icon.resize(small, Image.LANCZOS).save(OUT / "app-icon.png")
    bg.resize(small, Image.LANCZOS).convert("RGB").save(OUT / "app-icon-bg.png")
    fg.resize(small, Image.LANCZOS).save(OUT / "app-icon-fg.png")
    manifest = {
        "default": "app-icon.png",
        "bg_color": "#0A0F1E",
        "android_bg": "app-icon-bg.png",
        "android_fg": "app-icon-fg.png",
        "android_fg_scale": 92,
    }
    (OUT / "icon.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print("wrote", sorted(p.name for p in OUT.iterdir()))


if __name__ == "__main__":
    main()