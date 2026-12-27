"""
Generates synthetic SAMPLE identity documents and a synthetic selfie for testing.
All images are strictly synthetic and clearly watermarked "SAMPLE".
"""

from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = Path(__file__).resolve().parent.parent / "sample_docs"


def _draw_synthetic_face(draw: ImageDraw.ImageDraw, cx: int, cy: int, scale: int = 1):
    # Synthetic geometric avatar (never a real person)
    r = 42 * scale
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(210, 180, 150), outline=(40, 60, 90), width=2)
    draw.ellipse((cx - 16 * scale, cy - 12 * scale, cx - 8 * scale, cy - 4 * scale), fill=(30, 40, 60))
    draw.ellipse((cx + 8 * scale, cy - 12 * scale, cx + 16 * scale, cy - 4 * scale), fill=(30, 40, 60))
    draw.arc((cx - 15 * scale, cy + 4 * scale, cx + 15 * scale, cy + 22 * scale), start=10, end=170, fill=(60, 40, 40), width=2)
    draw.rectangle((cx - 35 * scale, cy + r + 4, cx + 35 * scale, cy + r + 44 * scale), fill=(30, 64, 140))


def _create_id_card(filename: str, name: str, id_no: str, dob: str, exp: str, blur: bool = False):
    w, h = 900, 560
    img = Image.new("RGB", (w, h), (242, 246, 252))
    draw = ImageDraw.Draw(img)

    # Outer card border (off-white card stock so clean background isn't flagged as glare)
    draw.rectangle((36, 36, w - 36, h - 36), fill=(236, 241, 248), outline=(11, 31, 58), width=4)
    # Header bar
    draw.rectangle((36, 36, w - 36, 116), fill=(11, 31, 58))

    font_lg = ImageFont.load_default(size=32)
    font_md = ImageFont.load_default(size=24)
    font_sm = ImageFont.load_default(size=18)

    draw.text((64, 60), "REPUBLIC OF VERID — SAMPLE ID CARD", fill=(255, 255, 255), font=font_lg)

    # Photo box
    draw.rectangle((64, 148, 260, 390), fill=(230, 238, 250), outline=(30, 58, 138), width=2)
    _draw_synthetic_face(draw, 162, 245)
    draw.text((112, 360), "SAMPLE", fill=(180, 30, 30), font=font_sm)

    # Text fields
    y = 160
    for line in [
        f"NAME: {name}",
        f"ID NO: {id_no}",
        f"DOB: {dob}",
        f"EXP: {exp}",
    ]:
        draw.text((300, y), line, fill=(15, 23, 42), font=font_md)
        y += 58

    # Diagonal SAMPLE watermark
    draw.text((330, 440), "SYNTHETIC SAMPLE DOCUMENT — NOT REAL", fill=(180, 40, 40), font=font_sm)

    out_path = OUT_DIR / filename
    if blur:
        arr = cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)
        arr = cv2.GaussianBlur(arr, (29, 29), 9.0)
        cv2.imwrite(str(out_path), arr)
    else:
        img.save(out_path)
    return out_path


def _create_selfie(filename: str):
    w, h = 480, 480
    img = Image.new("RGB", (w, h), (235, 242, 252))
    draw = ImageDraw.Draw(img)
    _draw_synthetic_face(draw, w // 2, h // 2 - 20, scale=2)
    font_sm = ImageFont.load_default(size=20)
    draw.text((130, 420), "SAMPLE SELFIE", fill=(30, 58, 138), font=font_sm)
    out_path = OUT_DIR / filename
    img.save(out_path)
    return out_path


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    paths = [
        _create_id_card("sample_clear.png", "ALEX MORGAN", "SMP-482910", "1995-04-12", "2030-12-31", blur=False),
        _create_id_card("sample_blurred.png", "ALEX MORGAN", "SMP-482910", "1995-04-12", "2030-12-31", blur=True),
        _create_id_card("sample_mismatched.png", "JORDAN LEE", "BAD", "2025-01-01", "2020-01-01", blur=False),
        _create_selfie("sample_selfie.png"),
    ]
    for p in paths:
        print(f"Generated: {p}")


if __name__ == "__main__":
    main()
