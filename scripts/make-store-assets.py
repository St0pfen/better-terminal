#!/usr/bin/env python3
"""Generate the Google Play store graphics under docs/play/ from the real app
icon and device screenshots.

Outputs:
  docs/play/icon-512.png                512x512, 32-bit PNG with alpha
  docs/play/feature-graphic-1024x500.png  1024x500, 24-bit PNG (no alpha)
  docs/play/screenshots/*.png              copies of real device screenshots
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "play"
ICON_SRC = ROOT / "icon-src" / "app-icon.png"
SHOTS_DIR = ROOT / "docs" / "screenshots"
FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FONT_MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"

BG = (10, 15, 30, 255)
TEAL = (45, 212, 191, 255)
MUTED = (148, 163, 184, 255)

# 1. 512x512 store icon, 32-bit PNG with alpha
icon = Image.open(ICON_SRC).convert("RGBA").resize((512, 512), Image.LANCZOS)
OUT.mkdir(parents=True, exist_ok=True)
icon.save(OUT / "icon-512.png", optimize=True)
icon.save(OUT / "icon-512.png")


# 2. 1024x500 feature graphic (RGB, no alpha)
def feature_graphic() -> Image.Image:
    img = Image.new("RGB", (1024, 500), BG[:3])
    # soft ambient glow behind the icon (blue + teal), like the app background
    glow = Image.new("RGB", (1024, 500), (0, 0, 0))
    g = ImageDraw.Draw(glow)
    g.ellipse((-140, -160, 480, 460), fill=(28, 52, 120))
    g.ellipse((60, 170, 560, 670), fill=(14, 80, 76))
    glow = glow.filter(ImageFilter.GaussianBlur(120))
    img = Image.blend(img, Image.new("RGB", (1024, 500), BG[:3]), 1.0)
    img = Image.composite(glow, img, Image.linear_gradient("L").resize((1024, 500)))

    # icon on the left, vertically centred
    big = Image.open(ICON_SRC).convert("RGBA").resize((320, 320), Image.LANCZOS)
    img.paste(big, (72, 90), big)

    d = ImageDraw.Draw(img)
    title = ImageFont.truetype(FONT_BOLD, 54)
    sub = ImageFont.truetype(FONT_MONO, 26)
    small = ImageFont.truetype(FONT_MONO, 21)

    x = 440
    d.text((x, 168), "Better Terminal", font=title, fill=(241, 245, 249))
    d.text((x, 248), "SSH  ·  SFTP  ·  Editor", font=sub, fill=TEAL)
    # thin rule
    d.line((x, 290, 960, 290), fill=(51, 65, 85), width=2)
    d.text((x, 306), "Keine Cloud · Keine Konten", font=small, fill=(203, 213, 225))
    return img


fg = feature_graphic()
fg = Image.eval(fg, lambda v: v)  # keep RGB
fg_rgba = fg.convert("RGB")
fg_rgba.save(OUT / "feature-graphic-1024x500.png", optimize=True)

# 3. real device screenshots (no frames, no added text)
shots_out = OUT / "screenshots"
shots_out.mkdir(exist_ok=True)
PICK = [
    "terminal.png",
    "terminal-keys.png",
    "sftp.png",
    "editor.png",
    "copy-sheet.png",
    "settings.png",
]
for name in PICK:
    src = SHOTS_DIR / name
    dst = shots_out / name
    if src.exists():
        dst.write_bytes(src.read_bytes())

print("icon:", Image.open(OUT / "icon-512.png").size, Image.open(OUT / "icon-512.png").mode)
print("feature:", Image.open(OUT / "feature-graphic-1024x500.png").size,
      Image.open(OUT / "feature-graphic-1024x500.png").mode)
print("screenshots:", sorted(p.name for p in shots_out.glob("*.png")))
