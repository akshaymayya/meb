"""
MEBUS Vehicle Document Intelligence, Validation & QR Code Service
- Extracts text from uploaded PDF/text documents
- Detects document category, Indian vehicle registration numbers, policy/permit numbers, and expiry dates
- Flags registration mismatches, expired documents, wrong categories, or extraction failures honestly
- Generates SVG QR codes for parcels and vehicles without embedding sensitive personal data
"""

import io
import os
import re
from datetime import date, datetime
from typing import Any, Dict, List, Optional, Tuple

import qrcode
import qrcode.image.svg
from pypdf import PdfReader

ALLOWED_DOC_EXTENSIONS = {".pdf", ".txt", ".csv", ".json", ".png", ".jpg", ".jpeg"}
MAX_DOC_BYTES = 10 * 1024 * 1024  # 10 MB

REG_PATTERN = re.compile(r"\b([A-Z]{2})[-\s]?(\d{1,2})[-\s]?([A-Z]{1,3})[-\s]?(\d{1,4})\b", re.IGNORECASE)
ISO_DATE_PATTERN = re.compile(r"\b(20\d{2})[-/](\d{2})[-/](\d{2})\b")
DMY_DATE_PATTERN = re.compile(r"\b(\d{2})[-/](\d{2})[-/](20\d{2})\b")
POLICY_PATTERN = re.compile(r"(?:policy|permit|fc|rc|certificate|doc(?:ument)?)\s*(?:no|number|#|:)?\s*[:\-]?\s*([A-Z0-9\-\/]{5,24})", re.IGNORECASE)


def generate_qr_svg(payload: str) -> str:
    """Generates a compact inline SVG QR code for internal parcel or vehicle identifiers."""
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=2,
    )
    qr.add_data(payload)
    qr.make(fit=True)
    img = qr.make_image(image_factory=qrcode.image.svg.SvgPathImage)
    buf = io.BytesIO()
    img.save(buf)
    return buf.getvalue().decode("utf-8")


def normalize_reg_number(reg: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", (reg or "").upper())


def _extract_text(filename: str, content: bytes) -> Tuple[str, Optional[str]]:
    ext = os.path.splitext(filename)[1].lower()
    if ext == ".pdf":
        try:
            reader = PdfReader(io.BytesIO(content))
            text = "\n".join(page.extract_text() or "" for page in reader.pages).strip()
            if not text:
                return "", "PDF contains no extractable text (scanned image PDF requires human verification)."
            return text, None
        except Exception:
            return "", "Unreadable or corrupted PDF file."
    if ext in (".txt", ".csv", ".json"):
        try:
            return content.decode("utf-8-sig"), None
        except UnicodeDecodeError:
            return content.decode("latin-1", errors="replace"), None
    # Image formats (.png, .jpg, .jpeg)
    return "", "Image OCR engine is not enabled locally; document queued for human verification."


def _detect_category(text: str) -> str:
    lower = text.lower()
    if "insurance" in lower or "policy" in lower or "idv" in lower:
        return "Insurance certificate"
    if "fitness" in lower or "form 38" in lower:
        return "Fitness Certificate (FC)"
    if "permit" in lower or "stage carriage" in lower or "goods carriage" in lower:
        return "Permit documentation"
    if "pollution" in lower or "puc" in lower or "emission" in lower:
        return "Pollution Under Control certificate (PUC)"
    if "registration certificate" in lower or "chassis" in lower or "rto" in lower:
        return "Registration Certificate (RC)"
    if "road tax" in lower or "tax receipt" in lower:
        return "Tax payment records"
    return "Other"


def _extract_expiry_date(text: str) -> Optional[str]:
    candidates: List[date] = []
    for y, m, d in ISO_DATE_PATTERN.findall(text):
        try:
            candidates.append(date(int(y), int(m), int(d)))
        except ValueError:
            pass
    for d, m, y in DMY_DATE_PATTERN.findall(text):
        try:
            candidates.append(date(int(y), int(m), int(d)))
        except ValueError:
            pass
    if not candidates:
        return None
    # Pick the latest date in document text as likely expiry/validity date
    return max(candidates).isoformat()


def analyze_vehicle_document(
    filename: str,
    content: bytes,
    expected_reg_number: str,
    expected_category: str,
) -> Dict[str, Any]:
    if not filename:
        raise ValueError("Missing document filename.")
    ext = os.path.splitext(filename)[1].lower()
    if ext not in ALLOWED_DOC_EXTENSIONS:
        raise ValueError(f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(ALLOWED_DOC_EXTENSIONS))}.")
    if not content or len(content) == 0:
        raise ValueError("Uploaded document file is empty.")
    if len(content) > MAX_DOC_BYTES:
        raise ValueError("Document exceeds maximum allowed size of 10 MB.")

    text, extraction_warning = _extract_text(filename, content)
    if extraction_warning:
        return {
            "file_name": filename,
            "file_size": len(content),
            "detected_category": expected_category,
            "extracted_reg_number": None,
            "extracted_doc_number": None,
            "extracted_expiry_date": None,
            "validation_status": "Extraction Failure",
            "verification_status": "Pending Human Review",
            "mismatch_details": extraction_warning,
            "issues": [
                {
                    "category": "Extraction failure",
                    "field": "document",
                    "message": extraction_warning,
                    "recommended_correction": "Verify fields manually or upload a text-selectable PDF.",
                }
            ],
        }

    detected_category = _detect_category(text)
    reg_matches = REG_PATTERN.findall(text)
    extracted_reg = "-".join(p.upper() for p in reg_matches[0]) if reg_matches else None
    doc_match = POLICY_PATTERN.search(text)
    extracted_doc_no = doc_match.group(1).strip() if doc_match else None
    extracted_expiry = _extract_expiry_date(text)

    issues: List[Dict[str, str]] = []

    # 1. Vehicle registration mismatch check
    if expected_reg_number and extracted_reg:
        if normalize_reg_number(expected_reg_number) != normalize_reg_number(extracted_reg):
            issues.append({
                "category": "Vehicle registration mismatch",
                "field": "plate_number",
                "message": (
                    f"The registration number detected in '{filename}' ({extracted_reg}) "
                    f"does not match the entered vehicle registration number ({expected_reg_number})."
                ),
                "entered_reg": expected_reg_number,
                "extracted_reg": extracted_reg,
                "recommended_correction": "Upload the correct document for this vehicle or fix the registration number.",
            })
    elif expected_reg_number and not extracted_reg:
        issues.append({
            "category": "Missing information",
            "field": "plate_number",
            "message": f"No vehicle registration number was detected in '{filename}'.",
            "recommended_correction": "Confirm manually that this document belongs to the vehicle.",
        })

    # 2. Wrong document category check
    if expected_category and detected_category != "Other":
        exp_norm = expected_category.lower()
        det_norm = detected_category.lower()
        if exp_norm.split()[0] not in det_norm and det_norm.split()[0] not in exp_norm:
            issues.append({
                "category": "Wrong document category",
                "field": "doc_category",
                "message": f"Uploaded file appears to be '{detected_category}' instead of '{expected_category}'.",
                "recommended_correction": f"Upload a valid {expected_category} document or change the category.",
            })

    # 3. Expiry check
    if extracted_expiry:
        try:
            if date.fromisoformat(extracted_expiry) < date.today():
                issues.append({
                    "category": "Expired document",
                    "field": "expiry_date",
                    "message": f"Document expiry date ({extracted_expiry}) is in the past.",
                    "recommended_correction": "Upload a renewed, valid document.",
                })
        except ValueError:
            pass

    if issues:
        primary_cat = issues[0]["category"]
        validation_status = (
            "Mismatch"
            if primary_cat in ("Vehicle registration mismatch", "Wrong document category")
            else "Expired"
            if primary_cat == "Expired document"
            else "Needs Review"
        )
    else:
        validation_status = "Extracted — Awaiting Confirmation"

    return {
        "file_name": filename,
        "file_size": len(content),
        "detected_category": detected_category,
        "extracted_reg_number": extracted_reg,
        "extracted_doc_number": extracted_doc_no,
        "extracted_expiry_date": extracted_expiry,
        "validation_status": validation_status,
        "verification_status": "Pending Human Confirmation",
        "mismatch_details": issues[0]["message"] if issues else None,
        "issues": issues,
    }
