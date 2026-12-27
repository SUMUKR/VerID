"""
Generates genuine and fake synthetic SAMPLE documents to test every authentication,
mock registry, tampering, and unsigned-hold case.
Saved to sample_docs/auth_cases/.
"""

import base64
import json
from pathlib import Path

import qrcode
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
PRIV_KEY_PATH = ROOT / "backend" / "keys" / "issuer_private.pem"
OUT_DIR = ROOT / "sample_docs" / "auth_cases"


def _load_issuer_key() -> Ed25519PrivateKey:
    return serialization.load_pem_private_key(PRIV_KEY_PATH.read_bytes(), password=None)


def _draw_card(
    filename: str,
    printed_name: str,
    printed_id: str,
    printed_dob: str,
    printed_exp: str,
    qr_data: str | None = None,
    subtitle: str = "SYNTHETIC SAMPLE",
):
    w, h = 1000, 600
    img = Image.new("RGB", (w, h), (242, 246, 252))
    draw = ImageDraw.Draw(img)
    draw.rectangle((36, 36, w - 36, h - 36), fill=(236, 241, 248), outline=(11, 31, 58), width=4)
    draw.rectangle((36, 36, w - 36, 116), fill=(11, 31, 58))

    font_lg = ImageFont.load_default(size=28)
    font_md = ImageFont.load_default(size=22)
    font_sm = ImageFont.load_default(size=16)

    draw.text((64, 60), "REPUBLIC OF VERID — SAMPLE ID CARD", fill=(255, 255, 255), font=font_lg)

    # Photo box with synthetic avatar
    draw.rectangle((64, 148, 250, 380), fill=(230, 238, 250), outline=(30, 58, 138), width=2)
    cx, cy = 157, 240
    draw.ellipse((cx - 40, cy - 40, cx + 40, cy + 40), fill=(210, 180, 150), outline=(40, 60, 90), width=2)
    draw.ellipse((cx - 15, cy - 10, cx - 7, cy - 2), fill=(30, 40, 60))
    draw.ellipse((cx + 7, cy - 10, cx + 15, cy - 2), fill=(30, 40, 60))
    draw.arc((cx - 14, cy + 5, cx + 14, cy + 20), start=10, end=170, fill=(60, 40, 40), width=2)
    draw.rectangle((cx - 32, cy + 44, cx + 32, cy + 84), fill=(30, 64, 140))
    draw.text((116, 352), "SAMPLE", fill=(180, 30, 30), font=font_sm)

    y = 158
    for line in [
        f"NAME: {printed_name}",
        f"ID NO: {printed_id}",
        f"DOB: {printed_dob}",
        f"EXP: {printed_exp}",
    ]:
        draw.text((280, y), line, fill=(15, 23, 42), font=font_md)
        y += 56

    if qr_data:
        qr = qrcode.QRCode(
            version=None,
            error_correction=qrcode.constants.ERROR_CORRECT_M,
            box_size=5,
            border=2,
        )
        qr.add_data(qr_data)
        qr.make(fit=True)
        qr_img = qr.make_image(fill_color="black", back_color="white").convert("RGB")
        qr_img = qr_img.resize((240, 240), Image.Resampling.NEAREST)
        img.paste(qr_img, (700, 160))
        draw.text((712, 412), "SIGNED QR", fill=(30, 58, 138), font=font_sm)

    draw.text((280, 490), subtitle, fill=(100, 40, 40), font=font_sm)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / filename
    img.save(out)
    return out


def _sign_qr(priv: Ed25519PrivateKey, payload: dict) -> str:
    canonical = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    sig = base64.b64encode(priv.sign(canonical)).decode("ascii")
    return json.dumps({"payload": payload, "sig": sig}, separators=(",", ":"))


def main():
    priv = _load_issuer_key()

    # 1. Genuine signed document (Active in Mock Registry)
    p_genuine = {
        "doc_id": "SMP-901245",
        "full_name": "ALEX MORGAN",
        "dob": "1995-04-12",
        "exp": "2032-12-31",
        "issuer": "VeriID-Sample-Authority",
        "sample": True,
    }
    _draw_card(
        "01_genuine_signed.png",
        "ALEX MORGAN",
        "SMP-901245",
        "1995-04-12",
        "2032-12-31",
        qr_data=_sign_qr(priv, p_genuine),
        subtitle="GENUINE SIGNED SAMPLE",
    )

    # 2. Fake: Forged signature (signed with a random attacker key)
    attacker_key = Ed25519PrivateKey.generate()
    _draw_card(
        "02_fake_forged_sig.png",
        "ALEX MORGAN",
        "SMP-901245",
        "1995-04-12",
        "2032-12-31",
        qr_data=_sign_qr(attacker_key, p_genuine),
        subtitle="FAKE: FORGED SIGNATURE",
    )

    # 3. Fake: Altered printed text (valid QR for SMP-901245, printed text changed)
    _draw_card(
        "03_fake_altered_text.png",
        "FAKE PERSON",
        "SMP-999999",
        "1995-04-12",
        "2032-12-31",
        qr_data=_sign_qr(priv, p_genuine),
        subtitle="FAKE: ALTERED PRINTED TEXT",
    )

    # 4. Fake: Revoked in Mock Registry
    p_revoked = {
        "doc_id": "SMP-REV001",
        "full_name": "CHRIS TAYLOR",
        "dob": "1992-07-19",
        "exp": "2031-06-30",
        "issuer": "VeriID-Sample-Authority",
        "sample": True,
    }
    _draw_card(
        "04_fake_revoked.png",
        "CHRIS TAYLOR",
        "SMP-REV001",
        "1992-07-19",
        "2031-06-30",
        qr_data=_sign_qr(priv, p_revoked),
        subtitle="ILLEGAL: REVOKED SAMPLE",
    )

    # 5. Fake: Stolen in Mock Registry
    p_stolen = {
        "doc_id": "SMP-STL002",
        "full_name": "PAT JORDAN",
        "dob": "1990-11-03",
        "exp": "2031-09-15",
        "issuer": "VeriID-Sample-Authority",
        "sample": True,
    }
    _draw_card(
        "05_fake_stolen.png",
        "PAT JORDAN",
        "SMP-STL002",
        "1990-11-03",
        "2031-09-15",
        qr_data=_sign_qr(priv, p_stolen),
        subtitle="ILLEGAL: STOLEN SAMPLE",
    )

    # 6. Fake: Expired in Mock Registry
    p_expired = {
        "doc_id": "SMP-EXP003",
        "full_name": "SAM RILEY",
        "dob": "1988-02-25",
        "exp": "2021-01-01",
        "issuer": "VeriID-Sample-Authority",
        "sample": True,
    }
    _draw_card(
        "06_fake_expired.png",
        "SAM RILEY",
        "SMP-EXP003",
        "1988-02-25",
        "2021-01-01",
        qr_data=_sign_qr(priv, p_expired),
        subtitle="EXPIRED SAMPLE",
    )

    # 7. Unsigned scan matching Active Mock Registry (must hold for Admin review)
    _draw_card(
        "07_unsigned_registry_match.png",
        "ALEX MORGAN",
        "SMP-901245",
        "1995-04-12",
        "2032-12-31",
        qr_data=None,
        subtitle="UNSIGNED SCAN (REGISTRY MATCH)",
    )

    print(f"Generated 7 auth test samples in {OUT_DIR}")


if __name__ == "__main__":
    main()
