"""Generate assets/icon.ico for Hchimao Studio V2.0.0."""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "assets" / "icon.ico"
OUT.parent.mkdir(parents=True, exist_ok=True)

SIZE = 256
img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(img)

# Rounded dark slate background
draw.rounded_rectangle((12, 12, 244, 244), radius=48, fill=(12, 15, 19, 255),
                       outline=(110, 231, 196, 255), width=8)

# 3x3 mosaic grid in mint-emerald tones
palette = [
    (110, 231, 196, 255), (36, 148, 122, 255), (110, 231, 196, 220),
    (24, 96, 80, 255),    (110, 231, 196, 255), (48, 180, 148, 255),
    (110, 231, 196, 210), (36, 148, 122, 255), (18, 60, 52, 255),
]
pad = 54
cell = 44
gap = 8
for idx, col in enumerate(palette):
    r, c = divmod(idx, 3)
    x0 = pad + c * (cell + gap)
    y0 = pad + r * (cell + gap)
    draw.rounded_rectangle((x0, y0, x0 + cell, y0 + cell), radius=8, fill=col)

img.save(OUT, format="ICO", sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)])
print(f"Generated {OUT}")
