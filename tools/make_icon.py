"""Build multi-size assets/icon.ico from assets/icon.png using nearest-neighbor scaling."""
from pathlib import Path
from PIL import Image

ASSETS_DIR = Path(__file__).resolve().parent.parent / "assets"
SRC = ASSETS_DIR / "icon.png"
OUT = ASSETS_DIR / "icon.ico"
ICO_SIZES = [(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)]


def build_ico(src_path=SRC, out_path=OUT):
    """Save a crisp square multi-resolution ICO from *src_path* to *out_path*."""
    with Image.open(src_path) as im:
        rgba = im.convert("RGBA")
        w, h = rgba.size
        side = max(w, h)
        if w != h:
            square = Image.new("RGBA", (side, side), rgba.getpixel((0, 0)))
            square.paste(rgba, ((side - w) // 2, (side - h) // 2))
            rgba = square
        icons = [rgba.resize(sz, Image.Resampling.NEAREST) for sz in ICO_SIZES]
        icons[0].save(out_path, format="ICO", sizes=ICO_SIZES)
    return out_path


if __name__ == "__main__":
    print(f"Generated {build_ico()}")
