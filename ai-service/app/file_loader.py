import io
from typing import Any

import cv2
import fitz  # PyMuPDF
import numpy as np
from docx import Document as DocxDocument
from PIL import Image
from pillow_heif import register_heif_opener

register_heif_opener()

PHOTO_ID_TYPES = {
    "SAMPLE_AADHAAR",
    "SAMPLE_PAN",
    "SAMPLE_NATIONAL_ID",
    "SAMPLE_PASSPORT",
    "SAMPLE_DRIVER_LICENSE",
}


def detect_real_mime(data: bytes) -> str | None:
    """Inspects file magic bytes and container headers."""
    if len(data) < 12:
        return None
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:2] == b"BM":
        return "image/bmp"
    if data[:4] in (b"II*\x00", b"MM\x00*"):
        return "image/tiff"
    if data[4:8] == b"ftyp" and data[8:12] in (
        b"heic",
        b"heix",
        b"hevc",
        b"hevx",
        b"mif1",
        b"msf1",
    ):
        return "image/heic"
    if data[:5] == b"%PDF-":
        return "application/pdf"
    if data[:4] == b"PK\x03\x04":
        return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    return None


def _cap_size(img_bgr: np.ndarray, max_dim: int = 1600) -> np.ndarray:
    h, w = img_bgr.shape[:2]
    if max(h, w) > max_dim:
        scale = max_dim / float(max(h, w))
        return cv2.resize(
            img_bgr, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA
        )
    return img_bgr


def extract_document_pages(file_bytes: bytes) -> dict[str, Any]:
    """
    Decodes JPG, PNG, WEBP, BMP, TIFF, HEIC, multi-page PDF, or DOCX into
    a list of BGR page images plus any native embedded text (for PDF/DOCX).
    """
    mime = detect_real_mime(file_bytes)
    if not mime:
        raise ValueError("Unsupported or corrupted file content (magic bytes mismatch)")

    pages_bgr: list[np.ndarray] = []
    native_text_parts: list[str] = []

    if mime == "application/pdf":
        doc = fitz.open(stream=file_bytes, filetype="pdf")
        if doc.page_count == 0:
            raise ValueError("PDF has no pages")
        for page in doc:
            native_text_parts.append(page.get_text("text"))
            pix = page.get_pixmap(dpi=150)
            arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(
                pix.height, pix.width, pix.n
            )
            if pix.n == 4:
                bgr = cv2.cvtColor(arr, cv2.COLOR_RGBA2BGR)
            elif pix.n == 1:
                bgr = cv2.cvtColor(arr, cv2.COLOR_GRAY2BGR)
            else:
                bgr = cv2.cvtColor(arr, cv2.COLOR_RGB2BGR)
            pages_bgr.append(_cap_size(bgr))
        return {
            "mime": mime,
            "page_count": doc.page_count,
            "pages_bgr": pages_bgr,
            "native_text": "\n".join(native_text_parts).strip(),
            "is_digital_doc": True,
        }

    if (
        mime
        == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ):
        try:
            docx = DocxDocument(io.BytesIO(file_bytes))
        except Exception as exc:
            raise ValueError(f"Invalid DOCX structure: {exc}")

        for p in docx.paragraphs:
            if p.text.strip():
                native_text_parts.append(p.text.strip())
        for table in docx.tables:
            for row in table.rows:
                native_text_parts.append(
                    " ".join(c.text.strip() for c in row.cells if c.text.strip())
                )

        # Extract embedded images if present
        for rel in docx.part.rels.values():
            if "image" in rel.reltype:
                img_bytes = rel.target_part.blob
                arr = np.frombuffer(img_bytes, dtype=np.uint8)
                decoded = cv2.imdecode(arr, cv2.IMREAD_COLOR)
                if decoded is not None:
                    pages_bgr.append(_cap_size(decoded))

        return {
            "mime": mime,
            "page_count": max(1, len(pages_bgr)),
            "pages_bgr": pages_bgr,
            "native_text": "\n".join(native_text_parts).strip(),
            "is_digital_doc": True,
        }

    # Image formats (JPG, PNG, WEBP, BMP, TIFF, HEIC)
    try:
        pil = Image.open(io.BytesIO(file_bytes)).convert("RGB")
        rgb = np.array(pil)
        bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
        pages_bgr.append(_cap_size(bgr))
    except Exception as exc:
        raise ValueError(f"Failed to decode image ({mime}): {exc}")

    return {
        "mime": mime,
        "page_count": 1,
        "pages_bgr": pages_bgr,
        "native_text": "",
        "is_digital_doc": False,
    }
