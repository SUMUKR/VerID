from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from pydantic import BaseModel
from typing import Any

from app.quality_ocr import analyze_quality_and_ocr, validate_extracted_fields
from app.fraud_face import analyze_fraud_and_qr

app = FastAPI(
    title="VeriID AI & Computer Vision Service",
    version="1.0.0",
    description="OpenCV & Tesseract service for image quality, OCR, tampering signals, and face matching.",
)


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "service": "verid-ai-service",
        "modules": ["quality-ocr"],
    }


@app.post("/analyze/quality-ocr")
async def quality_and_ocr_endpoint(
    document: UploadFile = File(...),
    doc_type: str = Form("SAMPLE_NATIONAL_ID"),
):
    try:
        content = await document.read()
        if not content:
            raise HTTPException(status_code=400, detail="Empty document file")
        return analyze_quality_and_ocr(content, doc_type)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"AI processing failed: {exc}")


class RecheckRequest(BaseModel):
    fields: dict[str, Any]
    doc_type: str = "SAMPLE_NATIONAL_ID"


@app.post("/analyze/recheck-fields")
def recheck_fields_endpoint(payload: RecheckRequest):
    return validate_extracted_fields(payload.fields, payload.doc_type)


@app.post("/analyze/fraud-face")
async def fraud_face_endpoint(
    document: UploadFile = File(...),
    selfie: UploadFile | None = File(None),
    doc_type: str = Form("SAMPLE_NATIONAL_ID"),
):
    try:
        doc_bytes = await document.read()
        selfie_bytes = await selfie.read() if selfie else None
        if not doc_bytes:
            raise HTTPException(status_code=400, detail="Document file is required")
        return analyze_fraud_and_qr(doc_bytes, selfie_bytes, doc_type)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Fraud analysis failed: {exc}")
