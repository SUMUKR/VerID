"""
Tests all supported formats (JPG, PNG, WEBP, BMP, TIFF, HEIC, multi-page PDF, DOCX),
spoofed-extension rejection, faceless Photo ID rejection, and non-photo Marksheet handling.
"""

import io
import os
import sys
from pathlib import Path

import fitz
from docx import Document as DocxDocument
from PIL import Image, ImageDraw, ImageFont
from pillow_heif import register_heif_opener

register_heif_opener()

ROOT = Path(os.environ.get("VERID_TEST_ROOT", Path(__file__).resolve().parent.parent))
if (ROOT / "ai-service").exists():
    sys.path.insert(0, str(ROOT / "ai-service"))

from app.file_loader import detect_real_mime
from app.quality_ocr import analyze_quality_and_ocr
from app.fraud_face import analyze_fraud_and_qr


def _make_sample_card_pil(text_lines: list[str]) -> Image.Image:
    img = Image.new("RGB", (900, 560), (236, 241, 248))
    draw = ImageDraw.Draw(img)
    draw.rectangle((36, 36, 864, 524), fill=(236, 241, 248), outline=(11, 31, 58), width=4)
    draw.rectangle((36, 36, 864, 110), fill=(11, 31, 58))
    font = ImageFont.load_default(size=24)
    draw.text((60, 58), "VERID SAMPLE DOCUMENT", fill=(255, 255, 255), font=font)
    y = 150
    for ln in text_lines:
        draw.text((60, y), ln, fill=(15, 23, 42), font=font)
        y += 55
    return img


def main():
    out = ROOT / "sample_docs" / "formats"
    out.mkdir(parents=True, exist_ok=True)

    card = _make_sample_card_pil([
        "NAME: ALEX MORGAN",
        "ID NO: ABCDE1234F",
        "DOB: 1995-04-12",
        "EXP: 2032-12-31",
    ])

    # 1. Test all 6 raster formats
    for ext, fmt in [
        ("jpg", "JPEG"),
        ("png", "PNG"),
        ("webp", "WEBP"),
        ("bmp", "BMP"),
        ("tiff", "TIFF"),
        ("heic", "HEIF"),
    ]:
        p = out / f"sample.{ext}"
        card.save(p, format=fmt)
        raw = p.read_bytes()
        mime = detect_real_mime(raw)
        res = analyze_quality_and_ocr(raw, "SAMPLE_PAN")
        assert mime is not None, f"MIME failed for {ext}"
        assert res["quality"]["passed"], f"Quality failed for {ext}: {res['quality']}"
        assert res["ocr"]["fields"]["id_number"]["value"] == "ABCDE1234F", (
            f"OCR PAN mismatch for {ext}: {res['ocr']['fields']}"
        )
        print(f"[PASS] {ext.upper():5s} | mime={mime} | id={res['ocr']['fields']['id_number']['value']}")

    # 2. Multi-page PDF (2 pages)
    pdf_path = out / "sample_multipage.pdf"
    pdf = fitz.open()
    for page_num in (1, 2):
        page = pdf.new_page(width=600, height=400)
        if page_num == 1:
            page.insert_text((50, 80), "VERID SAMPLE MARKSHEET\nNAME: ALEX MORGAN\nROLL NO: MK-202601\nYEAR: 2026", fontsize=16)
        else:
            page.insert_text((50, 80), "PAGE 2: GRADE SUMMARY - ALL PASS", fontsize=16)
    pdf.save(pdf_path)
    pdf_raw = pdf_path.read_bytes()
    assert detect_real_mime(pdf_raw) == "application/pdf"
    pdf_res = analyze_quality_and_ocr(pdf_raw, "SAMPLE_MARKSHEET")
    assert pdf_res["quality"]["page_count"] == 2
    assert pdf_res["ocr"]["fields"]["id_number"]["value"] == "MK-202601"
    print(f"[PASS] PDF   | pages={pdf_res['quality']['page_count']} | id={pdf_res['ocr']['fields']['id_number']['value']}")

    # 3. DOCX
    docx_path = out / "sample.docx"
    d = DocxDocument()
    d.add_paragraph("VERID SAMPLE DEGREE CERTIFICATE")
    d.add_paragraph("NAME: ALEX MORGAN")
    d.add_paragraph("CERT NO: DEG-884210")
    d.add_paragraph("YEAR: 2026")
    d.save(docx_path)
    docx_raw = docx_path.read_bytes()
    assert "wordprocessingml" in (detect_real_mime(docx_raw) or "")
    docx_res = analyze_quality_and_ocr(docx_raw, "SAMPLE_DEGREE_CERT")
    assert docx_res["ocr"]["fields"]["id_number"]["value"] == "DEG-884210"
    print(f"[PASS] DOCX  | id={docx_res['ocr']['fields']['id_number']['value']}")

    # 4. Spoofed extension test
    spoof_bytes = b"This is plain text pretending to be a PNG!"
    assert detect_real_mime(spoof_bytes) is None
    print("[PASS] SPOOF | rejected invalid magic bytes")

    # 5. Faceless Photo ID must NEVER pass face check
    faceless_fraud = analyze_fraud_and_qr(
        (out / "sample.png").read_bytes(),
        (ROOT / "sample_docs" / "sample_selfie.png").read_bytes(),
        "SAMPLE_AADHAAR",
    )
    assert faceless_fraud["face_liveness"]["face_found_on_doc"] is False
    assert faceless_fraud["face_liveness"]["face_match"] is False
    print("[PASS] FACE  | faceless Photo ID strictly rejected")

    # 6. Non-photo Marksheet skips face match
    marksheet_fraud = analyze_fraud_and_qr(pdf_raw, None, "SAMPLE_MARKSHEET")
    assert marksheet_fraud["face_liveness"]["applicable"] is False
    print("[PASS] TYPE  | Marksheet skips face match")


if __name__ == "__main__":
    main()
