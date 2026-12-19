from datetime import datetime, date
from typing import Dict, Optional
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel

from ..core.auth import AuthUser, get_current_user, require_roles
from ..db.database import get_db_connection, immediate_transaction
from ..services.booking_ingestion import (
    BookingDeduplicationService,
    BookingFieldMapper,
    BookingFileParser,
    BookingImportService,
    CANONICAL_FIELDS,
    TicketingProviderAdapter,
)

router = APIRouter()


class IntegrationConfigUpdate(BaseModel):
    provider_name: str = "Bitla"
    api_base_url: Optional[str] = None
    api_key_configured: bool = False
    is_configured: bool = False


class ReEvaluatePreviewRequest(BaseModel):
    upload_token: str
    mapping: Dict[str, str]


class ConfirmImportRequest(BaseModel):
    upload_token: str
    mapping: Dict[str, str]


class ManualBookingCreate(BaseModel):
    external_pnr: str
    provider: str = "Direct Counter"
    route_name: str
    travel_date: Optional[str] = None
    seats_booked: int
    seat_numbers: Optional[str] = None
    gross_amount: float
    booking_status: str = "Confirmed"
    payment_ref: Optional[str] = None


@router.get("")
def list_bookings(
    search: Optional[str] = None,
    provider: Optional[str] = None,
    booking_status: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    user: AuthUser = Depends(get_current_user),
):
    conn = get_db_connection()
    try:
        clauses = ["organisation_id = ?"]
        params: list = [user.organisation_id]
        if search and search.strip():
            q = f"%{search.strip()}%"
            clauses.append("(external_pnr LIKE ? OR route_name LIKE ? OR provider LIKE ?)")
            params.extend([q, q, q])
        if provider and provider != "All":
            clauses.append("provider = ?")
            params.append(provider)
        if booking_status and booking_status != "All":
            clauses.append("booking_status = ?")
            params.append(booking_status)
        if date_from:
            clauses.append("travel_date >= ?")
            params.append(date_from)
        if date_to:
            clauses.append("travel_date <= ?")
            params.append(date_to)

        where_sql = " AND ".join(clauses)
        total = conn.execute(f"SELECT COUNT(*) FROM booking_records WHERE {where_sql}", params).fetchone()[0]
        offset = (page - 1) * page_size
        rows = conn.execute(
            f"SELECT * FROM booking_records WHERE {where_sql} ORDER BY created_at DESC LIMIT ? OFFSET ?",
            [*params, page_size, offset],
        ).fetchall()

        providers = [
            r[0]
            for r in conn.execute(
                "SELECT DISTINCT provider FROM booking_records WHERE organisation_id = ? ORDER BY provider",
                (user.organisation_id,),
            ).fetchall()
        ]
        return {
            "items": [dict(r) for r in rows],
            "total": total,
            "page": page,
            "page_size": page_size,
            "providers": providers,
        }
    finally:
        conn.close()


@router.get("/integration")
def get_integration_status(user: AuthUser = Depends(get_current_user)):
    return TicketingProviderAdapter.get_integration(user.organisation_id)


@router.put("/integration")
def update_integration_config(
    payload: IntegrationConfigUpdate,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner")),
):
    now_str = datetime.now().isoformat()
    status_val = "Configured" if (payload.is_configured and payload.api_base_url) else "Not Configured"
    conn = get_db_connection()
    try:
        with immediate_transaction(conn) as cursor:
            cursor.execute(
                """
                INSERT INTO ticketing_integrations (
                    organisation_id, provider_name, api_base_url, api_key_configured,
                    is_configured, connection_status, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(organisation_id) DO UPDATE SET
                    provider_name = excluded.provider_name,
                    api_base_url = excluded.api_base_url,
                    api_key_configured = excluded.api_key_configured,
                    is_configured = excluded.is_configured,
                    connection_status = excluded.connection_status,
                    updated_at = excluded.updated_at
                """,
                (
                    user.organisation_id,
                    payload.provider_name.strip(),
                    payload.api_base_url.strip() if payload.api_base_url else None,
                    1 if payload.api_key_configured else 0,
                    1 if (payload.is_configured and payload.api_base_url) else 0,
                    status_val,
                    now_str,
                ),
            )
        return TicketingProviderAdapter.get_integration(user.organisation_id)
    finally:
        conn.close()


def _execute_api_sync(user: AuthUser) -> dict:
    integration = TicketingProviderAdapter.get_integration(user.organisation_id)
    ok, records, err_cat, err_msg = TicketingProviderAdapter.fetch_from_provider(integration)
    now_str = datetime.now().isoformat()

    conn = get_db_connection()
    try:
        with immediate_transaction(conn) as cursor:
            if not ok:
                cursor.execute(
                    """
                    INSERT INTO ticketing_integrations (
                        organisation_id, provider_name, api_base_url, api_key_configured,
                        is_configured, connection_status, last_error_category, last_error_message, updated_at
                    ) VALUES (?, ?, ?, ?, ?, 'Connection issue', ?, ?, ?)
                    ON CONFLICT(organisation_id) DO UPDATE SET
                        connection_status = 'Connection issue',
                        last_error_category = excluded.last_error_category,
                        last_error_message = excluded.last_error_message,
                        updated_at = excluded.updated_at
                    """,
                    (
                        user.organisation_id,
                        integration.get("provider_name", "Bitla"),
                        integration.get("api_base_url"),
                        1 if integration.get("api_key_configured") else 0,
                        1 if integration.get("is_configured") else 0,
                        err_cat,
                        err_msg,
                        now_str,
                    ),
                )
                return {
                    "success": False,
                    "fallback_required": True,
                    "provider_name": integration.get("provider_name", "Bitla"),
                    "connection_status": "Connection issue",
                    "error_category": err_cat,
                    "message": err_msg,
                }
    finally:
        conn.close()

    evaluated = BookingDeduplicationService.evaluate_rows(user.organisation_id, records or [])
    summary = BookingImportService.commit_evaluated_rows(
        organisation_id=user.organisation_id,
        evaluated=evaluated,
        import_source="API",
        provider_label=integration.get("provider_name", "API"),
        created_by=user.name,
    )

    conn = get_db_connection()
    try:
        with immediate_transaction(conn) as cursor:
            cursor.execute(
                """
                UPDATE ticketing_integrations
                SET connection_status = 'Connected', last_sync_at = ?,
                    last_error_category = NULL, last_error_message = NULL, updated_at = ?
                WHERE organisation_id = ?
                """,
                (now_str, now_str, user.organisation_id),
            )
    finally:
        conn.close()

    return {
        "success": True,
        "fallback_required": False,
        "provider_name": integration.get("provider_name", "API"),
        "connection_status": "Connected",
        **summary,
    }


@router.post("/sync")
def sync_bookings_from_api(
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    return _execute_api_sync(user)


@router.post("/retry")
def retry_api_connection(
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    return _execute_api_sync(user)


@router.post("/upload-preview")
async def upload_booking_file_preview(
    file: UploadFile = File(...),
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    content = await file.read()
    try:
        import_source, columns, raw_rows = BookingFileParser.validate_and_parse(file.filename or "", content)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    detected_mapping = BookingFieldMapper.detect_mapping(columns)
    mapped_rows = [
        BookingFieldMapper.apply_mapping(r, detected_mapping, default_provider=import_source)
        for r in raw_rows
    ]
    evaluated = BookingDeduplicationService.evaluate_rows(user.organisation_id, mapped_rows)
    upload_token = BookingImportService.save_temp_upload(
        user.organisation_id, file.filename or "upload", columns, raw_rows, import_source
    )

    return _build_preview_response(
        upload_token=upload_token,
        filename=file.filename or "upload",
        import_source=import_source,
        columns=columns,
        mapping=detected_mapping,
        evaluated=evaluated,
    )


@router.post("/re-evaluate-preview")
def re_evaluate_preview(
    payload: ReEvaluatePreviewRequest,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    try:
        temp = BookingImportService.load_temp_upload(payload.upload_token, user.organisation_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    mapped_rows = [
        BookingFieldMapper.apply_mapping(r, payload.mapping, default_provider=temp["import_source"])
        for r in temp["rows"]
    ]
    evaluated = BookingDeduplicationService.evaluate_rows(user.organisation_id, mapped_rows)
    return _build_preview_response(
        upload_token=payload.upload_token,
        filename=temp["filename"],
        import_source=temp["import_source"],
        columns=temp["columns"],
        mapping=payload.mapping,
        evaluated=evaluated,
    )


@router.post("/confirm-import")
def confirm_file_import(
    payload: ConfirmImportRequest,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    try:
        temp = BookingImportService.load_temp_upload(payload.upload_token, user.organisation_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    mapped_rows = [
        BookingFieldMapper.apply_mapping(r, payload.mapping, default_provider=temp["import_source"])
        for r in temp["rows"]
    ]
    evaluated = BookingDeduplicationService.evaluate_rows(user.organisation_id, mapped_rows)
    summary = BookingImportService.commit_evaluated_rows(
        organisation_id=user.organisation_id,
        evaluated=evaluated,
        import_source=temp["import_source"],
        provider_label=temp["import_source"],
        created_by=user.name,
        source_file_ref=temp["filename"],
    )
    BookingImportService.delete_temp_upload(payload.upload_token)
    return summary


@router.post("/manual")
def create_manual_booking(
    payload: ManualBookingCreate,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    if not payload.external_pnr.strip() or not payload.route_name.strip():
        raise HTTPException(status_code=400, detail="External PNR and Route are required.")
    if payload.seats_booked <= 0:
        raise HTTPException(status_code=400, detail="Seats booked must be greater than 0.")
    if payload.gross_amount < 0:
        raise HTTPException(status_code=400, detail="Gross amount cannot be negative.")

    t_date = payload.travel_date or date.today().isoformat()
    row = {
        "external_pnr": payload.external_pnr.strip(),
        "provider": payload.provider.strip() or "Direct Counter",
        "booking_date": date.today().isoformat(),
        "seats_booked": payload.seats_booked,
        "seat_numbers": payload.seat_numbers,
        "route_name": payload.route_name.strip(),
        "travel_date": t_date,
        "gross_amount": round(payload.gross_amount, 2),
        "booking_status": payload.booking_status,
        "payment_ref": payload.payment_ref,
    }
    evaluated = BookingDeduplicationService.evaluate_rows(user.organisation_id, [row])
    if evaluated[0]["action"] == "skip_duplicate":
        raise HTTPException(
            status_code=409,
            detail=f"Booking PNR '{payload.external_pnr}' for '{payload.provider}' already exists.",
        )

    summary = BookingImportService.commit_evaluated_rows(
        organisation_id=user.organisation_id,
        evaluated=evaluated,
        import_source="Manual Entry",
        provider_label=row["provider"],
        created_by=user.name,
    )
    return summary


@router.get("/batches")
def list_import_batches(user: AuthUser = Depends(get_current_user)):
    conn = get_db_connection()
    try:
        rows = conn.execute(
            "SELECT * FROM booking_import_batches WHERE organisation_id = ? ORDER BY created_at DESC LIMIT 25",
            (user.organisation_id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def _build_preview_response(
    upload_token: str,
    filename: str,
    import_source: str,
    columns: list,
    mapping: dict,
    evaluated: list,
) -> dict:
    valid_count = sum(1 for r in evaluated if r["valid"])
    invalid_count = sum(1 for r in evaluated if not r["valid"])
    duplicate_count = sum(1 for r in evaluated if r["action"] == "skip_duplicate")
    needs_review_count = sum(1 for r in evaluated if r["action"] == "needs_review")
    missing_info_count = sum(1 for r in evaluated if len(r["missing_fields"]) > 0)

    return {
        "upload_token": upload_token,
        "filename": filename,
        "import_source": import_source,
        "columns": columns,
        "canonical_fields": CANONICAL_FIELDS,
        "mapping": mapping,
        "summary": {
            "total_rows": len(evaluated),
            "valid_count": valid_count,
            "invalid_count": invalid_count,
            "duplicate_count": duplicate_count,
            "needs_review_count": needs_review_count,
            "missing_info_count": missing_info_count,
        },
        "preview_rows": evaluated,
    }
