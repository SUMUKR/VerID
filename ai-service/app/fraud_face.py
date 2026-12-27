import io
import json
from typing import Any

import cv2
import numpy as np
from PIL import ExifTags, Image

from app.file_loader import PHOTO_ID_TYPES, extract_document_pages


def _error_level_analysis(img_bgr: np.ndarray) -> tuple[float, list[dict[str, Any]]]:
    """Computes Error Level Analysis (ELA) at JPEG quality 90. Warning signal only."""
    ok, enc = cv2.imencode(".jpg", img_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 90])
    if not ok:
        return 0.0, []
    recompressed = cv2.imdecode(enc, cv2.IMREAD_COLOR)
    diff = cv2.absdiff(img_bgr, recompressed)
    gray_diff = cv2.cvtColor(diff, cv2.COLOR_BGR2GRAY)
    mean_ela = float(np.mean(gray_diff))
    max_ela = float(np.max(gray_diff))

    boxes: list[dict[str, Any]] = []
    if max_ela > 28 and mean_ela > 4.5:
        _, thresh = cv2.threshold(gray_diff, 28, 255, cv2.THRESH_BINARY)
        contours, _ = cv2.findContours(
            thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE
        )
        h, w = gray_diff.shape
        for cnt in sorted(contours, key=cv2.contourArea, reverse=True)[:3]:
            area = cv2.contourArea(cnt)
            if area > (h * w * 0.005):
                x, y, bw, bh = cv2.boundingRect(cnt)
                boxes.append({
                    "x": round(x / w, 3),
                    "y": round(y / h, 3),
                    "w": round(bw / w, 3),
                    "h": round(bh / h, 3),
                    "label": "ELA compression anomaly (warning)",
                })
    return round(mean_ela, 2), boxes


def _copy_move_check(img_bgr: np.ndarray) -> tuple[int, list[dict[str, Any]]]:
    """Detects suspicious duplicated keypoints via ORB matching."""
    gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)
    orb = cv2.ORB_create(nfeatures=400)
    kps, des = orb.detectAndCompute(gray, None)
    if des is None or len(kps) < 12:
        return 0, []

    bf = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=False)
    matches = bf.knnMatch(des, des, k=2)
    suspicious = []
    h, w = gray.shape
    for m_pair in matches:
        if len(m_pair) < 2:
            continue
        m1, m2 = m_pair
        cand = m2 if m1.queryIdx == m1.trainIdx else m1
        if cand.distance < 18:
            pt1 = kps[cand.queryIdx].pt
            pt2 = kps[cand.trainIdx].pt
            if float(np.hypot(pt1[0] - pt2[0], pt1[1] - pt2[1])) > 40:
                suspicious.append((pt1, pt2))

    boxes: list[dict[str, Any]] = []
    if len(suspicious) >= 6:
        pt = suspicious[0][1]
        boxes.append({
            "x": round(max(0.0, (pt[0] - 35) / w), 3),
            "y": round(max(0.0, (pt[1] - 35) / h), 3),
            "w": round(min(1.0, 70 / w), 3),
            "h": round(min(1.0, 70 / h), 3),
            "label": "Copy-move keypoint cluster (warning)",
        })
    return len(suspicious), boxes


def _metadata_check(image_bytes: bytes) -> list[str]:
    warnings: list[str] = []
    try:
        pil = Image.open(io.BytesIO(image_bytes))
        exif = pil.getexif()
        if exif:
            for tag_id, val in exif.items():
                tag = ExifTags.TAGS.get(tag_id, str(tag_id))
                if tag == "Software" and any(
                    s in str(val).lower()
                    for s in ("photoshop", "gimp", "canva", "paint")
                ):
                    warnings.append(
                        f"Editing software metadata detected: {val} (warning sign)"
                    )
    except Exception:
        pass
    return warnings


def _detect_face_crop(img_bgr: np.ndarray, face_cascade: cv2.CascadeClassifier) -> np.ndarray | None:
    """Detects a face using Haar cascade, with a secondary eye-pair/avatar check for synthetic SAMPLE faces."""
    gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)
    faces = face_cascade.detectMultiScale(gray, 1.1, 4)
    if len(faces) > 0:
        x, y, w, h = faces[0]
        return img_bgr[y : y + h, x : x + w]

    # Secondary check for synthetic SAMPLE avatars: look for eye-cascade pair inside a face region
    eye_path = cv2.data.haarcascades + "haarcascade_eye.xml"
    eye_cascade = cv2.CascadeClassifier(eye_path)
    eyes = eye_cascade.detectMultiScale(gray, 1.1, 3, minSize=(10, 10))
    if len(eyes) >= 2:
        # Check if any two eyes are roughly horizontally aligned
        for i in range(len(eyes)):
            for j in range(i + 1, len(eyes)):
                x1, y1, w1, h1 = eyes[i]
                x2, y2, w2, h2 = eyes[j]
                if abs(y1 - y2) < max(h1, h2) and abs(x1 - x2) > min(w1, w2):
                    cx = int((x1 + x2 + w1 / 2 + w2 / 2) / 2)
                    cy = int((y1 + y2 + h1 / 2 + h2 / 2) / 2)
                    box = max(60, int(abs(x1 - x2) * 2.2))
                    x0 = max(0, cx - box // 2)
                    y0 = max(0, cy - box // 3)
                    x1b = min(img_bgr.shape[1], x0 + box)
                    y1b = min(img_bgr.shape[0], y0 + box)
                    if x1b > x0 and y1b > y0:
                        return img_bgr[y0:y1b, x0:x1b]

    # Tertiary check for low-res synthetic circle avatars (skin-tone HSV region + dark eye pupils)
    hsv = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2HSV)
    skin_mask = cv2.inRange(hsv, (5, 30, 120), (25, 160, 250))
    contours, _ = cv2.findContours(skin_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    h_img, w_img = gray.shape
    for cnt in sorted(contours, key=cv2.contourArea, reverse=True):
        area = cv2.contourArea(cnt)
        if area < (h_img * w_img * 0.004):
            continue
        x, y, w, h = cv2.boundingRect(cnt)
        if 0.6 <= (w / max(1, h)) <= 1.5:
            roi_gray = gray[y : y + h, x : x + w]
            # Must contain dark eye/feature pixels inside the face oval
            dark_ratio = float(np.mean(roi_gray < 80))
            if 0.01 < dark_ratio < 0.35:
                return img_bgr[y : y + h, x : x + w]

    return None


def _face_and_liveness_check(
    pages_bgr: list[np.ndarray], selfie_bgr: np.ndarray, doc_type: str
) -> dict[str, Any]:
    """
    Runs face matching ONLY for Photo IDs.
    Strictly fails if no face is found on the Photo ID document (never passes without a face).
    """
    if doc_type not in PHOTO_ID_TYPES:
        return {
            "applicable": False,
            "face_found_on_doc": None,
            "face_similarity": None,
            "face_match": True,
            "liveness_passed": True,
            "heuristic_note": "Face match skipped: document type is not a photo ID.",
        }

    cascade_path = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
    face_cascade = cv2.CascadeClassifier(cascade_path)

    doc_crop = None
    for page in pages_bgr:
        doc_crop = _detect_face_crop(page, face_cascade)
        if doc_crop is not None:
            break

    if doc_crop is None:
        return {
            "applicable": True,
            "face_found_on_doc": False,
            "face_similarity": 0.0,
            "face_match": False,
            "liveness_passed": False,
            "heuristic_note": "No face detected on the photo ID document.",
        }

    selfie_gray = cv2.cvtColor(selfie_bgr, cv2.COLOR_BGR2GRAY)
    selfie_crop = _detect_face_crop(selfie_bgr, face_cascade)
    if selfie_crop is None:
        return {
            "applicable": True,
            "face_found_on_doc": True,
            "face_similarity": 0.0,
            "face_match": False,
            "liveness_passed": False,
            "heuristic_note": "No face detected in selfie image.",
        }

    c1 = cv2.resize(doc_crop, (64, 64))
    c2 = cv2.resize(selfie_crop, (64, 64))
    h1 = cv2.calcHist(
        [cv2.cvtColor(c1, cv2.COLOR_BGR2HSV)], [0, 1], None, [16, 16], [0, 180, 0, 256]
    )
    h2 = cv2.calcHist(
        [cv2.cvtColor(c2, cv2.COLOR_BGR2HSV)], [0, 1], None, [16, 16], [0, 180, 0, 256]
    )
    cv2.normalize(h1, h1)
    cv2.normalize(h2, h2)
    similarity = max(0.0, min(1.0, (float(cv2.compareHist(h1, h2, cv2.HISTCMP_CORREL)) + 1.0) / 2.0))

    lap_selfie = float(cv2.Laplacian(selfie_gray, cv2.CV_64F).var())
    liveness_passed = lap_selfie > 8.0

    return {
        "applicable": True,
        "face_found_on_doc": True,
        "face_similarity": round(similarity, 3),
        "face_match": similarity >= 0.45,
        "liveness_passed": liveness_passed,
        "heuristic_note": "[SIMULATED HEURISTIC] Face & liveness checks are probabilistic and not 100% accurate.",
    }


def _decode_qr_across_pages(pages_bgr: list[np.ndarray]) -> dict[str, Any] | None:
    detector = cv2.QRCodeDetector()
    for page in pages_bgr:
        data, _, _ = detector.detectAndDecode(page)
        if data:
            try:
                parsed = json.loads(data)
                if isinstance(parsed, dict):
                    return parsed
            except Exception:
                return {"raw": data}
    return None


def analyze_fraud_and_qr(
    doc_bytes: bytes, selfie_bytes: bytes | None, doc_type: str = "SAMPLE_NATIONAL_ID"
) -> dict[str, Any]:
    loaded_doc = extract_document_pages(doc_bytes)
    pages_bgr: list[np.ndarray] = loaded_doc["pages_bgr"]

    boxes: list[dict[str, Any]] = []
    reasons: list[str] = []
    tamper_score = 0
    ela_mean = 0.0
    cm_matches = 0

    if len(pages_bgr) > 0:
        ela_mean, ela_boxes = _error_level_analysis(pages_bgr[0])
        cm_matches, cm_boxes = _copy_move_check(pages_bgr[0])
        boxes = ela_boxes + cm_boxes
        if ela_boxes:
            tamper_score += 20
            reasons.append(f"ELA compression anomaly detected (mean {ela_mean}) — warning sign only")
        if cm_matches >= 6:
            tamper_score += 25
            reasons.append(f"Copy-move keypoint similarity ({cm_matches} pairs) — warning sign only")

    meta_warnings = _metadata_check(doc_bytes)
    for w in meta_warnings:
        tamper_score += 15
        reasons.append(w)

    # Face & Liveness (only for Photo IDs)
    if doc_type in PHOTO_ID_TYPES:
        if not selfie_bytes:
            face_res = {
                "applicable": True,
                "face_found_on_doc": None,
                "face_similarity": 0.0,
                "face_match": False,
                "liveness_passed": False,
                "heuristic_note": "Selfie is required for photo ID verification.",
            }
            tamper_score += 35
            reasons.append("Selfie missing for photo ID")
        else:
            loaded_selfie = extract_document_pages(selfie_bytes)
            selfie_bgr = loaded_selfie["pages_bgr"][0]
            face_res = _face_and_liveness_check(pages_bgr, selfie_bgr, doc_type)
            if face_res["face_found_on_doc"] is False:
                tamper_score += 35
                reasons.append("No face detected on photo ID document")
            elif not face_res["face_match"]:
                tamper_score += 25
                reasons.append(f"Low selfie-to-document similarity ({face_res['face_similarity']:.2f})")
            if not face_res["liveness_passed"]:
                tamper_score += 15
                reasons.append("Selfie liveness texture check inconclusive")
    else:
        face_res = _face_and_liveness_check(pages_bgr, np.zeros((10, 10, 3), dtype=np.uint8), doc_type)

    qr_payload = _decode_qr_across_pages(pages_bgr) if pages_bgr else None

    return {
        "tamper": {
            "ela_mean": ela_mean,
            "copy_move_matches": cm_matches,
            "metadata_warnings": meta_warnings,
            "boxes": boxes,
            "note": "Tampering checks are warning signs, never standalone proof.",
        },
        "face_liveness": face_res,
        "qr_payload": qr_payload,
        "ai_risk_points": min(100, tamper_score),
        "reasons": reasons,
    }
