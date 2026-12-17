#!/usr/bin/env python3
"""Uygulama simgelerini üretir: mipmap PNG'leri + uyarlanabilir ikon ön planı."""
import math
import os

from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(__file__), "..", "android", "app", "src", "main", "res")

NAVY = (18, 38, 92)
BLUE = (45, 92, 220)


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient(size):
    img = Image.new("RGB", (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * size)
            px[x, y] = lerp(NAVY, BLUE, t)
    return img


def draw_glyph(d, cx, cy, s, color=(255, 255, 255)):
    """Yükselen çubuklar + ok — s: çizim ölçeği (çubuk yüksekliği birimi)."""
    # çubuklar
    bars = [(0.0, 0.35), (0.34, 0.6), (0.68, 0.95)]
    bw = s * 0.2
    for i, (y0, y1) in enumerate(bars):
        x = cx - s * 0.62 + i * (bw + s * 0.14)
        top = cy + s * 0.55 - y1 * s * 1.1
        bottom = cy + s * 0.55 - y0 * s * 1.1
        d.rounded_rectangle([x, top, x + bw, bottom], radius=max(2, int(bw * 0.18)), fill=color)
    # ok çizgisi: (cx-0.62s, cy+0.1s) -> (cx+0.55s, cy-0.55s)
    x1, y1 = cx - s * 0.72, cy - s * 0.05
    x2, y2 = cx + s * 0.72, cy - s * 0.72
    d.line([x1, y1, x2, y2], fill=color, width=max(3, int(s * 0.14)))
    # ok ucu
    ang = math.atan2(y2 - y1, x2 - x1)
    hl = s * 0.34
    for da in (math.pi * 0.82, -math.pi * 0.82):
        d.line(
            [x2, y2, x2 + hl * math.cos(ang + da), y2 + hl * math.sin(ang + da)],
            fill=color,
            width=max(3, int(s * 0.14)),
        )


def rounded_mask(size, radius_frac=0.22):
    mask = Image.new("L", (size, size), 0)
    md = ImageDraw.Draw(mask)
    r = int(size * radius_frac)
    md.rounded_rectangle([0, 0, size - 1, size - 1], radius=r, fill=255)
    return mask


def launcher_png(size):
    base = gradient(size)
    mask = rounded_mask(size)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(base, (0, 0), mask)
    d = ImageDraw.Draw(out)
    s = size * 0.24
    draw_glyph(d, size / 2, size * 0.54, s)
    return out


def foreground_png(size=432):
    """Uyarlanabilir ikon için şeffaf ön plan (güvenli alan içinde)."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    s = size * 0.22
    draw_glyph(d, size / 2, size * 0.55, s)
    return img


def main():
    densities = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    for name, px in densities.items():
        folder = os.path.join(ROOT, "mipmap-" + name)
        os.makedirs(folder, exist_ok=True)
        launcher_png(px).save(os.path.join(folder, "ic_launcher.png"))
        print("yazildi:", os.path.join("mipmap-" + name, "ic_launcher.png"), px)

    drawable = os.path.join(ROOT, "drawable")
    os.makedirs(drawable, exist_ok=True)
    foreground_png().save(os.path.join(drawable, "ic_launcher_foreground.png"))
    print("yazildi: drawable/ic_launcher_foreground.png")

    anydpi = os.path.join(ROOT, "mipmap-anydpi-v26")
    os.makedirs(anydpi, exist_ok=True)
    xml = """<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_bg" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
"""
    with open(os.path.join(anydpi, "ic_launcher.xml"), "w") as f:
        f.write(xml)
    print("yazildi: mipmap-anydpi-v26/ic_launcher.xml")


if __name__ == "__main__":
    main()
