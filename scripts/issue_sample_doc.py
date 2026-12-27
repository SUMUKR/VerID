"""
Simulates a trusted Document Issuer:
1. Ensures an Ed25519 keypair exists in backend/keys/
2. Issues a synthetic "SAMPLE" ID card (sample_docs/sample_signed.png) with an
   embedded Ed25519-signed QR code. Only documents with a valid signature from
   this trusted key can achieve VERIFIED status.
"""

import base64
import json
from pathlib import Path
import qrcode
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
KEYS_DIR = ROOT / "backend" / "keys"
OUT_DIR = ROOT / "sample_docs"


def ensure_keypair() -> Ed25519PrivateKey:
    KEYS_DIR.mkdir(parents=True, exist_ok=True)
    priv_path = KEYS_DIR / "issuer_private.pem"
    pub_path = KEYS_DIR / "issuer_public.pem"

    if priv_path.exists():
        return serialization.load_pem_private_key(priv_path.read_bytes(), password=None)

    priv = Ed25519PrivateKey.generate()
    pub = priv.public_key()

    priv_path.write_bytes(
        priv.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.PKCS8,
            encryption_algorithm=serialization.NoEncryption(),
        )
    )
    pub_path.write_bytes(
        pub.public_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        )
    )
    return priv


def issue_signed_sample():
    priv = ensure_keypair()
    payload = {
        "doc_id": "SMP-901245",
        "full_name": "ALEX MORGAN",
        "dob": "1995-04-12",
        "exp": "2032-12-31",
        "issuer": "VeriID-Sample-Authority",
        "sample": True,
    }
    canonical = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    sig_b64 = base64.b64encode(priv.sign(canonical)).decode("ascii")

    qr_obj = json.dumps({"payload": payload, "sig": sig_b64}, separators=(",", ":"))
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=5,
        border=2,
    )
    qr.add_data(qr_obj)
    qr.make(fit=True)
    qr_img = qr.make_image(fill_color="black", back_color="white").convert("RGB")
    qr_img = qr_img.resize((240, 240), Image.Resampling.NEAREST)

    w, h = 1000, 600
    img = Image.new("RGB", (w, h), (242, 246, 252))
    draw = ImageDraw.Draw(img)
    draw.rectangle((36, 36, w - 36, h - 36), fill=(236, 241, 248), outline=(11, 31, 58), width=4)
    draw.rectangle((36, 36, w - 36, 116), fill=(11, 31, 58))

    font_lg = ImageFont.load_default(size=30)
    font_md = ImageFont.load_default(size=22)
    font_sm = ImageFont.load_default(size=16)

    draw.text((64, 60), "REPUBLIC OF VERID — SIGNED SAMPLE ID", fill=(255, 255, 255), font=font_lg)

    # Synthetic avatar
    draw.rectangle((64, 148, 250, 380), fill=(230, 238, 250), outline=(30, 58, 138), width=2)
    cx, cy = 157, 240
    draw.ellipse((cx - 40, cy - 40, cx + 40, cy + 40), fill=(210, 180, 150), outline=(40, 60, 90), width=2)
    draw.ellipse((cx - 15, cy - 10, cx - 7, cy - 2), fill=(30, 40, 60))
    draw.ellipse((cx + 7, cy - 10, cx + 15, cy - 2), fill=(30, 40, 60))
    draw.arc((cx - 14, cy + 5, cx + 14, cy + 20), start=10, end=170, fill=(60, 40, 40), width=2)
    draw.rectangle((cx - 32, cy + 44, cx + 32, cy + 84), fill=(30, 64, 140))
    draw.text((116, 352), "SAMPLE", fill=(180, 30, 30), font=font_sm)

    # Text fields
    y = 158
    for line in [
        f"NAME: {payload['full_name']}",
        f"ID NO: {payload['doc_id']}",
        f"DOB: {payload['dob']}",
        f"EXP: {payload['exp']}",
        "SIGNED: ED25519 QR",
    ]:
        draw.text((280, y), line, fill=(15, 23, 42), font=font_md)
        y += 52

    # Paste high-contrast signed QR on right
    img.paste(qr_img, (700, 160))
    draw.text((712, 412), "ED25519 SIGNED QR", fill=(30, 58, 138), font=font_sm)
    draw.text((280, 490), "SYNTHETIC SAMPLE DOCUMENT — CRYPTOGRAPHICALLY SIGNED", fill=(22, 101, 52), font=font_sm)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUT_DIR / "sample_signed.png"
    img.save(out_path)
    print(f"Generated signed sample: {out_path}")
    print(f"Issuer public key: {KEYS_DIR / 'issuer_public.pem'}")


if __name__ == "__main__":
    issue_signed_sample()
