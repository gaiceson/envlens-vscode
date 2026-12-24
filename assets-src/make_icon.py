#!/usr/bin/env python3
"""Generate the 128x128 EnvLens extension icon (4x supersampled)."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
ASSETS.mkdir(parents=True, exist_ok=True)
FONTS = Path("/workspace/.fonts")

EXTRA = str(FONTS / "Pretendard-ExtraBold.ttf")
BOLD = str(FONTS / "Pretendard-Bold.ttf")


def font(path, size):
    return ImageFont.truetype(path, size)


def make_icon(size=128, scale=4):
    S = size * scale
    grad = Image.new("RGBA", (S, S), (0, 0, 0, 255))
    px = grad.load()
    top = (14, 24, 44)
    bottom = (13, 74, 96)
    for y in range(S):
        t = y / max(1, S - 1)
        r = int(top[0] + (bottom[0] - top[0]) * t)
        g = int(top[1] + (bottom[1] - top[1]) * t)
        b = int(top[2] + (bottom[2] - top[2]) * t)
        for x in range(S):
            px[x, y] = (r, g, b, 255)

    mask = Image.new("L", (S, S), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle((0, 0, S - 1, S - 1), radius=int(S * 0.22), fill=255)
    canvas = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    canvas.paste(grad, (0, 0), mask)

    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse((S * 0.48, -S * 0.25, S * 1.35, S * 0.55), fill=(56, 189, 248, 120))
    gd.ellipse((-S * 0.30, S * 0.55, S * 0.52, S * 1.35), fill=(45, 212, 191, 90))
    glow = glow.filter(ImageFilter.GaussianBlur(S * 0.08))
    canvas.alpha_composite(Image.composite(glow, Image.new("RGBA", (S, S), (0, 0, 0, 0)), mask))

    draw = ImageDraw.Draw(canvas)

    # Document card (.env)
    card = (S * 0.16, S * 0.20, S * 0.72, S * 0.86)
    draw.rounded_rectangle(card, radius=int(S * 0.09), fill=(248, 250, 252, 250))
    # Code lines on the card
    draw.rounded_rectangle((S * 0.25, S * 0.32, S * 0.46, S * 0.375), radius=int(S * 0.03), fill=(15, 23, 42, 235))
    draw.rounded_rectangle((S * 0.25, S * 0.44, S * 0.62, S * 0.48), radius=int(S * 0.02), fill=(100, 116, 139, 220))
    draw.rounded_rectangle((S * 0.25, S * 0.53, S * 0.55, S * 0.57), radius=int(S * 0.02), fill=(100, 116, 139, 220))
    draw.rounded_rectangle((S * 0.25, S * 0.62, S * 0.60, S * 0.66), radius=int(S * 0.02), fill=(100, 116, 139, 220))
    draw.rounded_rectangle((S * 0.25, S * 0.71, S * 0.42, S * 0.75), radius=int(S * 0.02), fill=(45, 212, 191, 235))

    # Lens ring with a check mark (the "Lens" in EnvLens)
    cx, cy, r = S * 0.70, S * 0.68, S * 0.25
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(14, 116, 144, 255))
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(248, 250, 252, 255), width=int(S * 0.055))
    # Check mark
    draw.line(
        [(cx - r * 0.42, cy + r * 0.02), (cx - r * 0.08, cy + r * 0.34), (cx + r * 0.46, cy - r * 0.30)],
        fill=(52, 211, 153, 255),
        width=int(S * 0.075),
        joint="curve",
    )

    icon = canvas.resize((size, size), Image.LANCZOS)
    path = ASSETS / "icon.png"
    icon.save(path, "PNG", optimize=True)
    print("wrote", path, path.stat().st_size, "bytes")
    return icon


if __name__ == "__main__":
    make_icon()
