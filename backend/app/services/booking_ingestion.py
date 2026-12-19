"""
MEBUS Integration Domain — Multi-Source Booking Data Ingestion & Fallback Workflow

Components:
- TicketingProviderAdapter: External provider API client (never fabricates live responses)
- BookingFileParser: Validates and parses .xlsx, .xls, and .csv uploads
- BookingFieldMapper: Auto-detects & applies canonical field mappings
- BookingValidator: Validates mandatory canonical booking fields
- BookingDeduplicationService: Tenant-scoped duplicate detection & safe update rules
- BookingImportHistoryService: Batch tracking & audit trail
- BookingImportService: Orchestrates API sync, file preview/confirm, retry, and manual entry
"""

import csv
import io
import json
import os
import re
import uuid
from datetime import datetime, date
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx
import openpyxl
import xlrd

from ..db.database import get_db_connection, immediate_transaction

TMP_UPLOAD_DIR = Path(__file__).resolve().parent.parent.parent / "tmp_uploads"
TMP_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB

CANONICAL_FIELDS = [
    "external_pnr",
    "provider",
    "booking_date",
    "seats_booked",
    "route_name",
    "travel_date",
    "seat_numbers",
    "gross_amount",
    "booking_status",
    "payment_ref",
]

FIELD_SYNONYMS: Dict[str, List[str]] = {
    "external_pnr": ["pnr", "external_pnr", "ticket no", "ticket_no", "ticket number", "booking id", "booking_id", "reference", "ref"],
    "provider": ["provider", "channel", "source", "ota", "platform", "vendor", "agent"],
    "booking_date": ["booking date", "booking_date", "booked on", "created date"],
    "seats_booked": ["seats", "seats_booked", "seat count", "passengers", "passenger count", "pax", "qty"],
    "route_name": ["route", "route_name", "corridor", "sector", "from-to", "origin-destination"],
    "travel_date": ["journey date", "travel date", "travel_date", "doj", "departure date", "date of journey"],
    "seat_numbers": ["seat numbers", "seat_numbers", "seat nos", "seat_nos", "berths"],
    "gross_amount": ["gross amount", "gross_amount", "amount", "fare", "total fare", "total", "price", "revenue"],
    "booking_status": ["status", "booking status", "booking_status", "state"],
    "payment_ref": ["payment ref", "payment_ref", "settlement ref", "utr", "transaction id", "txn id"],
}


class BookingFileParser:
    ALLOWED_EXTENSIONS = {".csv", ".xlsx", ".xls"}

    @classmethod
    def validate_and_parse(cls, filename: str, content: bytes) -> Tuple[str, List[str], List[Dict[str, Any]]]:
        if not filename:
            raise ValueError("Missing filename.")
        ext = os.path.splitext(filename)[1].lower()
        if ext not in cls.ALLOWED_EXTENSIONS:
            raise ValueError(
                f"Unsupported file format '{ext or 'unknown'}'. Supported formats: .xlsx, .xls, .csv."
            )
        if not content or len(content) == 0:
            raise ValueError("The uploaded file is empty.")
        if len(content) > MAX_UPLOAD_BYTES:
            raise ValueError("File exceeds maximum allowed size of 5 MB.")

        if ext == ".csv":
            return "CSV Import", *cls._parse_csv(content)
        if ext == ".xlsx":
            return "Excel Import", *cls._parse_xlsx(content)
        return "Excel Import", *cls._parse_xls(content)

    @staticmethod
    def _parse_csv(content: bytes) -> Tuple[List[str], List[Dict[str, Any]]]:
        try:
            text = content.decode("utf-8-sig")
        except UnicodeDecodeError:
            try:
                text = content.decode("latin-1")
            except Exception:
                raise ValueError("Corrupted or unreadable CSV encoding.")
        reader = csv.DictReader(io.StringIO(text))
        if not reader.fieldnames:
            raise ValueError("CSV file has no header row.")
        headers = [str(h).strip() for h in reader.fieldnames if h is not None and str(h).strip()]
        rows = []
        for row in reader:
            cleaned = {str(k).strip(): ("" if v is None else str(v).strip()) for k, v in row.items() if k is not None}
            if any(cleaned.values()):
                rows.append(cleaned)
        if not rows:
            raise ValueError("CSV file contains headers but no data rows.")
        return headers, rows

    @staticmethod
    def _parse_xlsx(content: bytes) -> Tuple[List[str], List[Dict[str, Any]]]:
        try:
            wb = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
            ws = wb.active
            all_rows = list(ws.iter_rows(values_only=True))
        except Exception:
            raise ValueError("Corrupted or invalid .xlsx workbook.")
        if not all_rows:
            raise ValueError("Excel workbook is empty.")
        headers = [str(c).strip() if c is not None else "" for c in all_rows[0]]
        headers = [h for h in headers if h]
        if not headers:
            raise ValueError("Excel workbook is missing column headers in row 1.")
        rows = []
        for raw in all_rows[1:]:
            row_dict = {}
            for idx, h in enumerate(headers):
                val = raw[idx] if idx < len(raw) else ""
                if isinstance(val, (datetime, date)):
                    row_dict[h] = val.isoformat()[:10]
                else:
                    row_dict[h] = "" if val is None else str(val).strip()
            if any(row_dict.values()):
                rows.append(row_dict)
        if not rows:
            raise ValueError("Excel workbook contains headers but no data rows.")
        return headers, rows

    @staticmethod
    def _parse_xls(content: bytes) -> Tuple[List[str], List[Dict[str, Any]]]:
        try:
            wb = xlrd.open_workbook(file_contents=content)
            ws = wb.sheet_by_index(0)
        except Exception:
            raise ValueError("Corrupted or invalid .xls workbook.")
        if ws.nrows < 2:
            raise ValueError("Legacy .xls file must contain headers and at least one data row.")
        headers = [str(ws.cell_value(0, c)).strip() for c in range(ws.ncols) if str(ws.cell_value(0, c)).strip()]
        rows = []
        for r in range(1, ws.nrows):
            row_dict = {}
            for c, h in enumerate(headers):
                val = ws.cell_value(r, c)
                row_dict[h] = "" if val is None else str(val).strip()
            if any(row_dict.values()):
                rows.append(row_dict)
        return headers, rows


class BookingFieldMapper:
    @staticmethod
    def detect_mapping(columns: List[str]) -> Dict[str, str]:
        """Returns {canonical_field: source_column_name}."""
        mapping: Dict[str, str] = {}
        normalized_cols = {col: re.sub(r"[^a-z0-9]+", " ", col.lower()).strip() for col in columns}
        for canonical, synonyms in FIELD_SYNONYMS.items():
            for col, norm in normalized_cols.items():
                if norm in synonyms or any(syn == norm for syn in synonyms):
                    mapping[canonical] = col
                    break
            if canonical not in mapping:
                for col, norm in normalized_cols.items():
                    if any(syn in norm for syn in synonyms) and col not in mapping.values():
                        mapping[canonical] = col
                        break
        return mapping

    @staticmethod
    def apply_mapping(raw_row: Dict[str, Any], mapping: Dict[str, str], default_provider: str = "File Import") -> Dict[str, Any]:
        def pick(field: str, fallback: Any = "") -> Any:
            col = mapping.get(field)
            if col and col in raw_row:
                return raw_row[col]
            return fallback

        raw_seats = str(pick("seats_booked", "")).strip()
        raw_seat_nums = str(pick("seat_numbers", "")).strip()
        seats_int = 0
        if raw_seats:
            try:
                seats_int = int(float(raw_seats))
            except ValueError:
                seats_int = 0
        elif raw_seat_nums:
            seats_int = len([s for s in raw_seat_nums.split(",") if s.strip()])

        raw_amt = str(pick("gross_amount", "")).replace(",", "").replace("₹", "").strip()
        try:
            gross_float = round(float(raw_amt), 2) if raw_amt else None
        except ValueError:
            gross_float = None

        return {
            "external_pnr": str(pick("external_pnr", "")).strip(),
            "provider": str(pick("provider", "")).strip() or default_provider,
            "booking_date": str(pick("booking_date", "")).strip() or None,
            "seats_booked": seats_int,
            "seat_numbers": raw_seat_nums or None,
            "route_name": str(pick("route_name", "")).strip(),
            "travel_date": str(pick("travel_date", "")).strip(),
            "gross_amount": gross_float,
            "booking_status": str(pick("booking_status", "Confirmed")).strip() or "Confirmed",
            "payment_ref": str(pick("payment_ref", "")).strip() or None,
        }


class BookingValidator:
    @staticmethod
    def validate_row(canonical: Dict[str, Any]) -> Tuple[bool, List[str], List[str]]:
        errors: List[str] = []
        missing: List[str] = []

        if not canonical.get("external_pnr"):
            missing.append("external_pnr")
            errors.append("Missing External PNR")
        if not canonical.get("route_name"):
            missing.append("route_name")
            errors.append("Missing Route")
        if not canonical.get("travel_date"):
            missing.append("travel_date")
            errors.append("Missing Journey Date")
        if not canonical.get("seats_booked") or canonical["seats_booked"] <= 0:
            missing.append("seats_booked")
            errors.append("Seats must be > 0")
        if canonical.get("gross_amount") is None or canonical["gross_amount"] < 0:
            missing.append("gross_amount")
            errors.append("Invalid or missing Gross Amount")

        return len(errors) == 0, errors, missing


class BookingDeduplicationService:
    @staticmethod
    def evaluate_rows(
        organisation_id: str,
        rows: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        """
        Annotates each mapped row with validation + duplicate/update decision:
        - action: 'import' | 'update' | 'skip_duplicate' | 'needs_review' | 'invalid'
        """
        conn = get_db_connection()
        try:
            existing_rows = conn.execute(
                """
                SELECT id, provider, external_pnr, gross_amount, booking_status, seats_booked, is_manually_corrected
                FROM booking_records
                WHERE organisation_id = ?
                """,
                (organisation_id,),
            ).fetchall()
            existing_map = {
                (r["provider"].lower(), r["external_pnr"].lower()): dict(r)
                for r in existing_rows
            }
        finally:
            conn.close()

        seen_in_batch = set()
        evaluated: List[Dict[str, Any]] = []
        for idx, item in enumerate(rows):
            is_valid, errors, missing = BookingValidator.validate_row(item)
            key = (item.get("provider", "").lower(), item.get("external_pnr", "").lower())

            if not is_valid:
                action = "invalid"
            elif key in seen_in_batch:
                action = "skip_duplicate"
                errors.append("Duplicate PNR within same import batch")
            elif key in existing_map:
                existing = existing_map[key]
                changed = (
                    abs(float(existing["gross_amount"]) - float(item["gross_amount"])) > 0.01
                    or existing["booking_status"] != item["booking_status"]
                    or int(existing["seats_booked"]) != int(item["seats_booked"])
                )
                if existing.get("is_manually_corrected"):
                    action = "needs_review" if changed else "skip_duplicate"
                    if changed:
                        errors.append("Existing record was manually corrected; review before overwriting")
                elif changed:
                    action = "update"
                else:
                    action = "skip_duplicate"
            else:
                action = "import"

            if is_valid:
                seen_in_batch.add(key)

            evaluated.append({
                "row_index": idx + 1,
                "canonical": item,
                "valid": is_valid,
                "action": action,
                "errors": errors,
                "missing_fields": missing,
            })
        return evaluated


class TicketingProviderAdapter:
    @staticmethod
    def get_integration(organisation_id: str) -> dict:
        conn = get_db_connection()
        try:
            row = conn.execute(
                "SELECT * FROM ticketing_integrations WHERE organisation_id = ?",
                (organisation_id,),
            ).fetchone()
            if not row:
                return {
                    "organisation_id": organisation_id,
                    "provider_name": "Bitla / External Ticketing",
                    "api_base_url": None,
                    "api_key_configured": False,
                    "is_configured": False,
                    "connection_status": "Not Configured",
                    "last_sync_at": None,
                    "last_error_category": "API credentials not configured",
                    "last_error_message": "No ticketing provider API URL or credentials configured for this organisation.",
                }
            d = dict(row)
            d["api_key_configured"] = bool(d["api_key_configured"])
            d["is_configured"] = bool(d["is_configured"])
            return d
        finally:
            conn.close()

    @staticmethod
    def fetch_from_provider(integration: dict) -> Tuple[bool, Optional[List[Dict[str, Any]]], Optional[str], Optional[str]]:
        """
        Attempts real HTTP retrieval from configured provider endpoint.
        Never fabricates live API responses when unconfigured or unreachable.
        Returns: (success, normalized_records, error_category, safe_error_message)
        """
        if not integration.get("is_configured") or not integration.get("api_base_url"):
            return (
                False,
                None,
                "API credentials not configured",
                "No ticketing provider API endpoint or credentials are configured for this organisation.",
            )

        url = integration["api_base_url"].strip()
        try:
            with httpx.Client(timeout=5.0) as client:
                resp = client.get(url)
            if resp.status_code == 401:
                return False, None, "Authentication expired", "Provider rejected authentication token (401)."
            if resp.status_code == 403:
                return False, None, "Permission denied", "Access denied by ticketing provider (403)."
            if resp.status_code >= 500:
                return False, None, "Provider service unavailable", f"Ticketing provider returned HTTP {resp.status_code}."
            if resp.status_code != 200:
                return False, None, "Invalid API response", f"Unexpected provider HTTP status {resp.status_code}."

            payload = resp.json()
            raw_list = payload.get("bookings", payload) if isinstance(payload, dict) else payload
            if not isinstance(raw_list, list):
                return False, None, "Invalid API response", "Provider response did not contain a list of booking records."

            normalized = []
            for r in raw_list:
                if not isinstance(r, dict):
                    continue
                normalized.append({
                    "external_pnr": str(r.get("external_pnr") or r.get("pnr") or "").strip(),
                    "provider": str(r.get("provider") or integration.get("provider_name") or "API"),
                    "booking_date": r.get("booking_date"),
                    "seats_booked": int(r.get("seats_booked") or r.get("seats") or 0),
                    "seat_numbers": r.get("seat_numbers"),
                    "route_name": str(r.get("route_name") or r.get("route") or "").strip(),
                    "travel_date": str(r.get("travel_date") or r.get("journey_date") or "").strip(),
                    "gross_amount": float(r.get("gross_amount") or r.get("amount") or 0),
                    "booking_status": str(r.get("booking_status") or r.get("status") or "Confirmed"),
                    "payment_ref": r.get("payment_ref"),
                })
            return True, normalized, None, None
        except httpx.TimeoutException:
            return False, None, "Request timed out", "Ticketing provider did not respond within timeout."
        except httpx.RequestError:
            return False, None, "Connection unavailable", "Unable to reach configured ticketing provider endpoint."
        except Exception:
            return False, None, "Invalid API response", "Failed to parse provider response payload."


class BookingImportService:
    @staticmethod
    def commit_evaluated_rows(
        organisation_id: str,
        evaluated: List[Dict[str, Any]],
        import_source: str,
        provider_label: str,
        created_by: str,
        source_file_ref: Optional[str] = None,
    ) -> dict:
        batch_id = f"BAT-{uuid.uuid4().hex[:6].upper()}"
        now_str = datetime.now().isoformat()

        imported_count = 0
        updated_count = 0
        skipped_duplicates = 0
        invalid_count = 0
        needs_review_count = 0

        conn = get_db_connection()
        try:
            with immediate_transaction(conn) as cursor:
                for row in evaluated:
                    action = row["action"]
                    c = row["canonical"]
                    if action == "invalid":
                        invalid_count += 1
                        continue
                    if action == "skip_duplicate":
                        skipped_duplicates += 1
                        continue
                    if action == "needs_review":
                        needs_review_count += 1
                        continue

                    if action == "update":
                        cursor.execute(
                            """
                            UPDATE booking_records
                            SET seats_booked = ?, seat_numbers = ?, gross_amount = ?,
                                booking_status = ?, payment_ref = ?, import_source = ?,
                                import_batch_id = ?, source_file_ref = ?, sync_status = 'Updated',
                                updated_at = ?
                            WHERE organisation_id = ? AND LOWER(provider) = LOWER(?) AND LOWER(external_pnr) = LOWER(?)
                            """,
                            (
                                c["seats_booked"],
                                c.get("seat_numbers"),
                                c["gross_amount"],
                                c.get("booking_status", "Confirmed"),
                                c.get("payment_ref"),
                                import_source,
                                batch_id,
                                source_file_ref,
                                now_str,
                                organisation_id,
                                c["provider"],
                                c["external_pnr"],
                            ),
                        )
                        updated_count += 1
                    elif action == "import":
                        rec_id = f"BKG-{uuid.uuid4().hex[:6].upper()}"
                        is_manual = 1 if import_source == "Manual Entry" else 0
                        cursor.execute(
                            """
                            INSERT INTO booking_records (
                                id, organisation_id, provider, external_pnr, external_record_id,
                                route_name, booking_date, travel_date, seats_booked, seat_numbers,
                                gross_amount, booking_status, payment_ref, channel,
                                import_source, import_batch_id, source_file_ref, sync_status,
                                is_manually_corrected, is_demo, created_at, updated_at
                            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Synced', ?, 0, ?, ?)
                            """,
                            (
                                rec_id,
                                organisation_id,
                                c["provider"],
                                c["external_pnr"],
                                c["external_pnr"],
                                c["route_name"],
                                c.get("booking_date") or now_str[:10],
                                c["travel_date"],
                                c["seats_booked"],
                                c.get("seat_numbers"),
                                c["gross_amount"],
                                c.get("booking_status", "Confirmed"),
                                c.get("payment_ref"),
                                c["provider"],
                                import_source,
                                batch_id,
                                source_file_ref,
                                is_manual,
                                now_str,
                                now_str,
                            ),
                        )
                        imported_count += 1

                batch_status = (
                    "Import completed with warnings"
                    if (invalid_count > 0 or needs_review_count > 0)
                    else "Import completed"
                )
                cursor.execute(
                    """
                    INSERT INTO booking_import_batches (
                        id, organisation_id, import_source, provider, source_file_ref,
                        status, total_rows, received_count, imported_count, updated_count,
                        skipped_duplicates, invalid_count, needs_review_count,
                        created_by, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        batch_id,
                        organisation_id,
                        import_source,
                        provider_label,
                        source_file_ref,
                        batch_status,
                        len(evaluated),
                        len(evaluated),
                        imported_count,
                        updated_count,
                        skipped_duplicates,
                        invalid_count,
                        needs_review_count,
                        created_by,
                        now_str,
                    ),
                )
        finally:
            conn.close()

        return {
            "batch_id": batch_id,
            "status": batch_status,
            "received_count": len(evaluated),
            "imported_count": imported_count,
            "updated_count": updated_count,
            "skipped_duplicates": skipped_duplicates,
            "invalid_count": invalid_count,
            "needs_review_count": needs_review_count,
            "synced_at": now_str,
        }

    @staticmethod
    def save_temp_upload(organisation_id: str, filename: str, columns: List[str], rows: List[Dict[str, Any]], import_source: str) -> str:
        token = f"UPL-{uuid.uuid4().hex[:8].upper()}"
        path = TMP_UPLOAD_DIR / f"{token}.json"
        payload = {
            "organisation_id": organisation_id,
            "filename": filename,
            "import_source": import_source,
            "columns": columns,
            "rows": rows,
            "created_at": datetime.now().isoformat(),
        }
        path.write_text(json.dumps(payload), encoding="utf-8")
        return token

    @staticmethod
    def load_temp_upload(token: str, organisation_id: str) -> dict:
        if not re.match(r"^UPL-[A-F0-9]+$", token):
            raise ValueError("Invalid upload token.")
        path = TMP_UPLOAD_DIR / f"{token}.json"
        if not path.exists():
            raise ValueError("Upload session expired or not found. Please upload the file again.")
        data = json.loads(path.read_text(encoding="utf-8"))
        if data.get("organisation_id") != organisation_id:
            raise ValueError("Upload session does not belong to your organisation.")
        return data

    @staticmethod
    def delete_temp_upload(token: str) -> None:
        path = TMP_UPLOAD_DIR / f"{token}.json"
        if path.exists():
            try:
                path.unlink()
            except OSError:
                pass
