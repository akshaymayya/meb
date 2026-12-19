import uuid
from datetime import datetime, date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from ..core.auth import AuthUser, get_current_user, require_roles
from ..db.database import get_db_connection, immediate_transaction

router = APIRouter()


class ComplianceCreate(BaseModel):
    bus_id: str
    operational_vertical: Optional[str] = None
    doc_type: str  # Fitness Certificate | Permit | Insurance | PUC | Road Tax
    document_number: str
    issued_date: str
    expiry_date: str
    notes: Optional[str] = None


def _compute_status(expiry_str: str) -> str:
    try:
        exp = date.fromisoformat(expiry_str)
        days = (exp - date.today()).days
        if days < 0:
            return "Expired"
        if days <= 30:
            return "Expiring Soon"
        return "Valid"
    except ValueError:
        return "Valid"


@router.get("")
def list_compliance_docs(
    vertical: Optional[str] = Query(None),
    user: AuthUser = Depends(get_current_user),
):
    conn = get_db_connection()
    try:
        if vertical in ("bus", "parcel"):
            rows = conn.execute(
                """
                SELECT c.*, b.plate_number, b.type AS bus_type, b.operational_vertical AS vehicle_vertical
                FROM compliance_documents c
                JOIN buses b ON b.id = c.bus_id
                WHERE c.organisation_id = ?
                  AND (c.operational_vertical = ? OR b.operational_vertical IN (?, 'both'))
                ORDER BY c.expiry_date ASC
                """,
                (user.organisation_id, vertical, vertical),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT c.*, b.plate_number, b.type AS bus_type, b.operational_vertical AS vehicle_vertical
                FROM compliance_documents c
                JOIN buses b ON b.id = c.bus_id
                WHERE c.organisation_id = ?
                ORDER BY c.expiry_date ASC
                """,
                (user.organisation_id,),
            ).fetchall()
        items = []
        for r in rows:
            d = dict(r)
            d["status"] = _compute_status(d["expiry_date"])
            items.append(d)
        return items
    finally:
        conn.close()


@router.post("")
def create_compliance_doc(
    payload: ComplianceCreate,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    doc_id = f"CMP-{uuid.uuid4().hex[:6].upper()}"
    now_str = datetime.now().isoformat()
    status_val = _compute_status(payload.expiry_date)
    conn = get_db_connection()
    try:
        bus = conn.execute(
            "SELECT id, operational_vertical FROM buses WHERE id = ? AND organisation_id = ?",
            (payload.bus_id, user.organisation_id),
        ).fetchone()
        if not bus:
            raise HTTPException(status_code=404, detail="Vehicle not found in your organisation")
        vert = payload.operational_vertical or bus["operational_vertical"] or "bus"
        with immediate_transaction(conn) as cursor:
            cursor.execute(
                """
                INSERT INTO compliance_documents (id, organisation_id, bus_id, operational_vertical, doc_type, document_number, issued_date, expiry_date, status, notes, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    doc_id,
                    user.organisation_id,
                    payload.bus_id,
                    vert,
                    payload.doc_type,
                    payload.document_number.strip(),
                    payload.issued_date,
                    payload.expiry_date,
                    status_val,
                    payload.notes,
                    now_str,
                ),
            )
        return {"id": doc_id, "status": status_val, "operational_vertical": vert}
    finally:
        conn.close()
