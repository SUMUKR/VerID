import re
from datetime import datetime
from typing import Any

import cv2
import numpy as np
import pytesseract
from PIL import Image

from app.file_loader import PHOTO_ID_TYPES, extract_document_pages


def _deskew_image(img: np.ndarray) -> tuple[np.ndarray, float]:
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    edges = cv2.Canny(gray, 50, 150)
    lines = cv2.HoughLinesP(
        edges, 1, np.pi / 180, threshold=100, minLineLength=80, maxLineGap=10
    )
    if lines is None or len(lines) == 0:
        return img, 0.0

    angles = []
    for line in lines[:50]:
        x1, y1, x2, y2 = line[0]
        angle = np.degrees(np.arctan2(y2 - y1, x2 - x1))
        if -15.0 <= angle <= 15.0:
            angles.append(angle)
    if not angles:
        return img, 0.0

    median_angle = float(np.median(angles))
    if abs(median_angle) < 0.5:
        return img, 0.0

    h, w = img.shape[:2]
    mat = cv2.getRotationMatrix2D((w // 2, h // 2), median_angle, 1.0)
    rotated = cv2.warpAffine(
        img, mat, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
    )
    return rotated, round(median_angle, 2)


def _check_quality(img: np.ndarray) -> dict[str, Any]:
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    lap_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    is_blurred = lap_var < 60.0

    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    glare_mask = (hsv[:, :, 2] >= 252) & (hsv[:, :, 1] <= 12)
    glare_ratio = float(np.mean(glare_mask))
    has_glare = glare_ratio > 0.25

    h, w = gray.shape
    border = max(4, int(min(h, w) * 0.02))
    edges = cv2.Canny(gray, 60, 160)
    max_border_density = max(
        float(np.mean(edges[:border, :] > 0)),
        float(np.mean(edges[-border:, :] > 0)),
        float(np.mean(edges[:, :border] > 0)),
        float(np.mean(edges[:, -border:] > 0)),
    )
    is_cropped = max_border_density > 0.25

    reasons = []
    if is_blurred:
        reasons.append(f"Image is too blurry (sharpness score {lap_var:.1f} < 60.0)")
    if has_glare:
        reasons.append(
            f"Excessive glare detected ({glare_ratio * 100:.1f}% overexposed)"
        )
    if is_cropped:
        reasons.append("Document edges appear cropped against the frame border")

    return {
        "passed": len(reasons) == 0,
        "blur_score": round(lap_var, 2),
        "is_blurred": is_blurred,
        "glare_ratio": round(glare_ratio, 4),
        "has_glare": has_glare,
        "border_edge_density": round(max_border_density, 4),
        "is_cropped": is_cropped,
        "retake_reasons": reasons,
    }


def _parse_ocr_fields(
    words: list[dict[str, Any]], full_text: str, doc_type: str
) -> dict[str, Any]:
    lines = [ln.strip() for ln in full_text.splitlines() if ln.strip()]

    def avg_conf_for_substring(substr: str) -> float:
        if not substr:
            return 0.0
        tokens = [t.lower() for t in re.split(r"\s+", substr.strip()) if t]
        matched = [
            w["conf"]
            for w in words
            if w["text"].lower() in tokens and w["conf"] >= 0
        ]
        if not matched:
            valid = [w["conf"] for w in words if w["conf"] >= 0]
            return round(float(np.mean(valid)) if valid else 95.0, 1)
        return round(float(np.mean(matched)), 1)

    name_val = ""
    id_val = ""
    dob_val = ""
    expiry_val = ""

    for ln in lines:
        if not name_val:
            m = re.search(r"(?:NAME|STUDENT|CANDIDATE)\s*[:\-]\s*(.+)", ln, re.I)
            if m:
                name_val = m.group(1).strip()
        if not id_val:
            m = re.search(
                r"(?:ID\s*(?:NO|NUMBER)?|PAN|AADHAAR|ROLL\s*NO|CERT\s*NO|DOC\s*NO)\s*[:\-]\s*([A-Z0-9\-\s]{4,24})",
                ln,
                re.I,
            )
            if m:
                id_val = re.sub(r"\s+", "", m.group(1).strip().upper())
        if not dob_val:
            m = re.search(
                r"(?:DOB|BIRTH\s*DATE|DATE\s*OF\s*BIRTH)\s*[:\-]\s*(\d{4}-\d{2}-\d{2}|\d{2}/\d{2}/\d{4})",
                ln,
                re.I,
            )
            if m:
                dob_val = m.group(1).strip()
        if not expiry_val:
            m = re.search(
                r"(?:EXP|EXPIRY|VALID\s*UNTIL|GRADUATED|YEAR)\s*[:\-]\s*(\d{4}-\d{2}-\d{2}|\d{2}/\d{2}/\d{4}|\d{4})",
                ln,
                re.I,
            )
            if m:
                expiry_val = m.group(1).strip()

    # Type-specific fallback ID patterns
    upper = full_text.upper()
    if not id_val:
        if doc_type == "SAMPLE_PAN":
            m = re.search(r"\b([A-Z]{5}\d{4}[A-Z])\b", upper)
            if m:
                id_val = m.group(1)
        elif doc_type == "SAMPLE_AADHAAR":
            m = re.search(r"\b(\d{4}\s?\d{4}\s?\d{4})\b", upper)
            if m:
                id_val = re.sub(r"\s+", "", m.group(1))
        else:
            m = re.search(r"\b([A-Z]{2,5}-?\d{4,9})\b", upper)
            if m:
                id_val = m.group(1)

    return {
        "full_name": {
            "value": name_val,
            "confidence": avg_conf_for_substring(name_val),
        },
        "id_number": {
            "value": id_val,
            "confidence": avg_conf_for_substring(id_val),
        },
        "date_of_birth": {
            "value": dob_val,
            "confidence": avg_conf_for_substring(dob_val),
        },
        "expiry_date": {
            "value": expiry_val,
            "confidence": avg_conf_for_substring(expiry_val),
        },
    }


def validate_extracted_fields(
    fields: dict[str, Any], doc_type: str = "SAMPLE_NATIONAL_ID"
) -> dict[str, Any]:
    warnings: list[str] = []
    id_val = str(fields.get("id_number", {}).get("value", "")).strip().upper()
    dob_val = str(fields.get("date_of_birth", {}).get("value", "")).strip()
    exp_val = str(fields.get("expiry_date", {}).get("value", "")).strip()
    name_val = str(fields.get("full_name", {}).get("value", "")).strip()

    if not name_val:
        warnings.append("Full name could not be extracted")

    if doc_type == "SAMPLE_PAN":
        if not re.match(r"^[A-Z]{5}\d{4}[A-Z]$", id_val):
            warnings.append("PAN-style ID must match 10-char format (e.g. ABCDE1234F)")
    elif doc_type == "SAMPLE_AADHAAR":
        if not re.match(r"^\d{12}$", id_val):
            warnings.append("Aadhaar-style ID must be 12 digits")
    elif doc_type in PHOTO_ID_TYPES:
        if not id_val or not re.match(r"^[A-Z0-9\-]{6,20}$", id_val):
            warnings.append("ID number missing or invalid format")
    else:
        # Academic / Other
        if not id_val:
            warnings.append("Document/Certificate reference number not found")

    def parse_date(s: str) -> datetime | None:
        for fmt in ("%Y-%m-%d", "%d/%m/%Y"):
            try:
                return datetime.strptime(s, fmt)
            except ValueError:
                continue
        return None

    dob_dt = parse_date(dob_val) if dob_val else None
    exp_dt = parse_date(exp_val) if exp_val else None

    if dob_val and not dob_dt:
        warnings.append("Date of birth format invalid")
    if exp_val and len(exp_val) > 4 and not exp_dt:
        warnings.append("Expiry date format invalid")
    if exp_dt and exp_dt < datetime.utcnow():
        warnings.append("Document appears expired")
    if dob_dt and exp_dt and exp_dt <= dob_dt:
        warnings.append("Expiry date cannot be before date of birth")

    return {"valid": len(warnings) == 0, "warnings": warnings}


def analyze_quality_and_ocr(
    file_bytes: bytes, doc_type: str = "SAMPLE_NATIONAL_ID"
) -> dict[str, Any]:
    loaded = extract_document_pages(file_bytes)
    pages_bgr: list[np.ndarray] = loaded["pages_bgr"]
    native_text: str = loaded["native_text"]
    is_digital_doc: bool = loaded["is_digital_doc"]

    # Text-only DOCX (no embedded images)
    if len(pages_bgr) == 0:
        fields = _parse_ocr_fields([], native_text, doc_type)
        validation = validate_extracted_fields(fields, doc_type)
        return {
            "quality": {
                "passed": True,
                "blur_score": 999.0,
                "is_blurred": False,
                "glare_ratio": 0.0,
                "has_glare": False,
                "is_cropped": False,
                "skew_angle_deg": 0.0,
                "page_count": loaded["page_count"],
                "mime": loaded["mime"],
                "retake_reasons": [],
            },
            "ocr": {
                "overall_confidence": 95.0,
                "fields": fields,
                "raw_text_preview": native_text[:500],
            },
            "validation": validation,
        }

    # Analyze all pages (for multi-page PDF, check quality on each page & combine OCR text)
    all_words: list[dict[str, Any]] = []
    ocr_texts: list[str] = [native_text] if native_text else []
    worst_quality: dict[str, Any] | None = None

    for page_img in pages_bgr:
        deskewed, skew_angle = _deskew_image(page_img)
        denoised = (
            deskewed
            if is_digital_doc
            else cv2.fastNlMeansDenoisingColored(deskewed, None, 5, 5, 7, 21)
        )
        q = _check_quality(denoised)
        q["skew_angle_deg"] = skew_angle
        q["page_count"] = loaded["page_count"]
        q["mime"] = loaded["mime"]

        if not q["passed"] and not is_digital_doc:
            return {
                "quality": q,
                "ocr": None,
                "validation": {"valid": False, "warnings": q["retake_reasons"]},
            }

        if worst_quality is None or q["blur_score"] < worst_quality["blur_score"]:
            worst_quality = q

        gray = cv2.cvtColor(denoised, cv2.COLOR_BGR2GRAY)
        pil_img = Image.fromarray(gray)
        data = pytesseract.image_to_data(pil_img, output_type=pytesseract.Output.DICT)
        page_text = pytesseract.image_to_string(pil_img)
        ocr_texts.append(page_text)

        for i in range(len(data["text"])):
            txt = data["text"][i].strip()
            conf = float(data["conf"][i]) if data["conf"][i] != "-1" else -1.0
            if txt:
                all_words.append({"text": txt, "conf": conf})

    full_text = "\n".join(ocr_texts).strip()
    valid_confs = [w["conf"] for w in all_words if w["conf"] >= 0]
    overall_conf = round(
        float(np.mean(valid_confs)) if valid_confs else (95.0 if native_text else 0.0),
        1,
    )

    fields = _parse_ocr_fields(all_words, full_text, doc_type)
    validation = validate_extracted_fields(fields, doc_type)

    return {
        "quality": worst_quality,
        "ocr": {
            "overall_confidence": overall_conf,
            "fields": fields,
            "raw_text_preview": full_text[:500],
        },
        "validation": validation,
    }
