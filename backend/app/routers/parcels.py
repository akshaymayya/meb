import uuid
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..core.auth import AuthUser, require_parcel_enabled, require_roles
from ..db.database import get_db_connection, immediate_transaction
from ..services.vehicle_documents import generate_qr_svg

router = APIRouter()


class ParcelCreate(BaseModel):
    sender_name: str
    sender_phone: str
    receiver_name: str
    receiver_phone: str
    origin_branch_id: str
    destination_branch_id: str
    category: str = "General"
    weight_kg: float = 1.0
    handling_instructions: Optional[str] = None


class ParcelScanRequest(BaseModel):
    event_type: str  # Awaiting Loading | Loaded | In Transit | Unloaded | Branch Transfer | Out for Delivery | Delivered
    branch_id: Optional[str] = None
    bus_id: Optional[str] = None
    notes: Optional[str] = None


class ParcelExceptionCreate(BaseModel):
    exception_type: str  # Incorrect Destination | Missing Scan | Delayed Movement | Unconfirmed Handover | Loading Discrepancy
    description: str
    owner: Optional[str] = None


class ParcelExceptionUpdate(BaseModel):
    status: str  # Open | Investigating | Resolved
    resolution_notes: Optional[str] = None


@router.get("")
def list_parcels(user: AuthUser = Depends(require_parcel_enabled)):
    conn = get_db_connection()
    try:
        rows = conn.execute(
            """
            SELECT p.*,
                   ob.name AS origin_branch_name,
                   db.name AS destination_branch_name,
                   cb.name AS current_branch_name,
                   b.plate_number AS assigned_bus_plate
            FROM parcels p
            LEFT JOIN branches ob ON ob.id = p.origin_branch_id
            LEFT JOIN branches db ON db.id = p.destination_branch_id
            LEFT JOIN branches cb ON cb.id = p.current_branch_id
            LEFT JOIN buses b ON b.id = p.assigned_bus_id
            WHERE p.organisation_id = ?
            ORDER BY p.created_at DESC
            """,
            (user.organisation_id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.post("")
def register_parcel(
    payload: ParcelCreate,
    user: AuthUser = Depends(require_parcel_enabled),
):
    if user.role not in ("Super Admin", "Company Owner", "Office Staff"):
        raise HTTPException(status_code=403, detail="Only Office Staff, Company Owner, or Super Admin can register parcels")

    parcel_id = f"PCL-{uuid.uuid4().hex[:6].upper()}"
    tracking_code = f"PKT-{uuid.uuid4().hex[:6].upper()}"
    qr_payload = f"MEBUS:PARCEL:{tracking_code}"
    now_str = datetime.now().isoformat()

    conn = get_db_connection()
    try:
        with immediate_transaction(conn) as cursor:
            cursor.execute(
                """
                INSERT INTO parcels (
                    id, organisation_id, tracking_code, qr_payload,
                    sender_name, sender_phone, receiver_name, receiver_phone,
                    origin_branch_id, destination_branch_id, current_branch_id,
                    category, weight_kg, handling_instructions, status, created_by, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Registered', ?, ?)
                """,
                (
                    parcel_id,
                    user.organisation_id,
                    tracking_code,
                    qr_payload,
                    payload.sender_name.strip(),
                    payload.sender_phone.strip(),
                    payload.receiver_name.strip(),
                    payload.receiver_phone.strip(),
                    payload.origin_branch_id,
                    payload.destination_branch_id,
                    payload.origin_branch_id,
                    payload.category,
                    payload.weight_kg,
                    payload.handling_instructions,
                    user.name,
                    now_str,
                ),
            )
            cursor.execute(
                """
                INSERT INTO parcel_scan_events (organisation_id, parcel_id, event_type, branch_id, bus_id, scanned_by, notes, timestamp)
                VALUES (?, ?, 'Registered', ?, NULL, ?, 'Parcel registered at origin branch', ?)
                """,
                (user.organisation_id, parcel_id, payload.origin_branch_id, user.name, now_str),
            )
        row = conn.execute("SELECT * FROM parcels WHERE id = ?", (parcel_id,)).fetchone()
        return dict(row)
    finally:
        conn.close()


@router.get("/{parcel_id}")
def get_parcel_detail(parcel_id: str, user: AuthUser = Depends(require_parcel_enabled)):
    conn = get_db_connection()
    try:
        parcel = conn.execute(
            """
            SELECT p.*, ob.name AS origin_branch_name, db.name AS destination_branch_name,
                   cb.name AS current_branch_name, b.plate_number AS assigned_bus_plate
            FROM parcels p
            LEFT JOIN branches ob ON ob.id = p.origin_branch_id
            LEFT JOIN branches db ON db.id = p.destination_branch_id
            LEFT JOIN branches cb ON cb.id = p.current_branch_id
            LEFT JOIN buses b ON b.id = p.assigned_bus_id
            WHERE (p.id = ? OR p.tracking_code = ?) AND p.organisation_id = ?
            """,
            (parcel_id, parcel_id, user.organisation_id),
        ).fetchone()
        if not parcel:
            raise HTTPException(status_code=404, detail="Parcel not found")
        scans = conn.execute(
            """
            SELECT s.*, br.name AS branch_name, b.plate_number AS bus_plate
            FROM parcel_scan_events s
            LEFT JOIN branches br ON br.id = s.branch_id
            LEFT JOIN buses b ON b.id = s.bus_id
            WHERE s.parcel_id = ?
            ORDER BY s.id DESC
            """,
            (parcel["id"],),
        ).fetchall()
        exceptions = conn.execute(
            "SELECT * FROM parcel_exceptions WHERE parcel_id = ? ORDER BY created_at DESC",
            (parcel["id"],),
        ).fetchall()
        return {
            "parcel": dict(parcel),
            "scan_history": [dict(s) for s in scans],
            "exceptions": [dict(e) for e in exceptions],
            "qr_svg": generate_qr_svg(parcel["qr_payload"]),
        }
    finally:
        conn.close()


@router.get("/{parcel_id}/qr")
def get_parcel_qr(parcel_id: str, user: AuthUser = Depends(require_parcel_enabled)):
    conn = get_db_connection()
    try:
        parcel = conn.execute(
            "SELECT id, tracking_code, qr_payload FROM parcels WHERE (id = ? OR tracking_code = ?) AND organisation_id = ?",
            (parcel_id, parcel_id, user.organisation_id),
        ).fetchone()
        if not parcel:
            raise HTTPException(status_code=404, detail="Parcel not found")
        return {
            "parcel_id": parcel["id"],
            "tracking_code": parcel["tracking_code"],
            "qr_payload": parcel["qr_payload"],
            "svg": generate_qr_svg(parcel["qr_payload"]),
        }
    finally:
        conn.close()


@router.post("/{parcel_id}/scan")
def record_parcel_scan(
    parcel_id: str,
    payload: ParcelScanRequest,
    user: AuthUser = Depends(require_parcel_enabled),
):
    now_str = datetime.now().isoformat()
    conn = get_db_connection()
    try:
        with immediate_transaction(conn) as cursor:
            parcel = cursor.execute(
                "SELECT * FROM parcels WHERE (id = ? OR tracking_code = ?) AND organisation_id = ?",
                (parcel_id, parcel_id, user.organisation_id),
            ).fetchone()
            if not parcel:
                raise HTTPException(status_code=404, detail="Parcel not found")

            new_branch_id = payload.branch_id or parcel["current_branch_id"] or user.branch_id
            new_bus_id = payload.bus_id if payload.bus_id is not None else parcel["assigned_bus_id"]

            cursor.execute(
                """
                INSERT INTO parcel_scan_events (organisation_id, parcel_id, event_type, branch_id, bus_id, scanned_by, notes, timestamp)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (user.organisation_id, parcel["id"], payload.event_type, new_branch_id, new_bus_id, user.name, payload.notes, now_str),
            )
            cursor.execute(
                "UPDATE parcels SET status = ?, current_branch_id = ?, assigned_bus_id = ? WHERE id = ?",
                (payload.event_type, new_branch_id, new_bus_id, parcel["id"]),
            )
        return {"parcel_id": parcel["id"], "tracking_code": parcel["tracking_code"], "status": payload.event_type}
    finally:
        conn.close()


@router.get("/exceptions/list")
def list_parcel_exceptions(user: AuthUser = Depends(require_parcel_enabled)):
    conn = get_db_connection()
    try:
        rows = conn.execute(
            """
            SELECT e.*, p.tracking_code, p.receiver_name
            FROM parcel_exceptions e
            JOIN parcels p ON p.id = e.parcel_id
            WHERE e.organisation_id = ?
            ORDER BY e.created_at DESC
            """,
            (user.organisation_id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.post("/{parcel_id}/exceptions")
def create_parcel_exception(
    parcel_id: str,
    payload: ParcelExceptionCreate,
    user: AuthUser = Depends(require_parcel_enabled),
):
    exc_id = f"EXC-{uuid.uuid4().hex[:6].upper()}"
    now_str = datetime.now().isoformat()
    conn = get_db_connection()
    try:
        parcel = conn.execute(
            "SELECT * FROM parcels WHERE (id = ? OR tracking_code = ?) AND organisation_id = ?",
            (parcel_id, parcel_id, user.organisation_id),
        ).fetchone()
        if not parcel:
            raise HTTPException(status_code=404, detail="Parcel not found")
        with immediate_transaction(conn) as cursor:
            cursor.execute(
                """
                INSERT INTO parcel_exceptions (id, organisation_id, parcel_id, exception_type, description, owner, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, 'Open', ?)
                """,
                (exc_id, user.organisation_id, parcel["id"], payload.exception_type, payload.description, payload.owner or user.name, now_str),
            )
            cursor.execute("UPDATE parcels SET status = 'Exception' WHERE id = ?", (parcel["id"],))
        return {"id": exc_id, "status": "Open"}
    finally:
        conn.close()


@router.patch("/exceptions/{exc_id}")
def update_parcel_exception(
    exc_id: str,
    payload: ParcelExceptionUpdate,
    user: AuthUser = Depends(require_parcel_enabled),
):
    conn = get_db_connection()
    try:
        row = conn.execute(
            "SELECT * FROM parcel_exceptions WHERE id = ? AND organisation_id = ?",
            (exc_id, user.organisation_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Exception not found")
        with immediate_transaction(conn) as cursor:
            cursor.execute(
                "UPDATE parcel_exceptions SET status = ?, resolution_notes = ? WHERE id = ?",
                (payload.status, payload.resolution_notes, exc_id),
            )
        return {"id": exc_id, "status": payload.status}
    finally:
        conn.close()
