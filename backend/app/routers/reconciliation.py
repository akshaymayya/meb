import uuid
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..core.auth import AuthUser, get_current_user, require_roles
from ..db.database import get_db_connection, immediate_transaction

router = APIRouter()


class ReconciliationCreate(BaseModel):
    provider: str = "Bitla Adapter (Demo)"
    period_label: str
    route_name: str
    expected_amount: float
    received_amount: float
    reviewer_notes: Optional[str] = None


class ReconciliationReviewUpdate(BaseModel):
    status: str  # Under Review | Approved | Discrepancy Flagged | Matched
    reviewer_notes: Optional[str] = None


@router.get("")
def list_reconciliations(user: AuthUser = Depends(get_current_user)):
    conn = get_db_connection()
    try:
        rows = conn.execute(
            "SELECT * FROM reconciliation_records WHERE organisation_id = ? ORDER BY created_at DESC",
            (user.organisation_id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.post("")
def create_reconciliation(
    payload: ReconciliationCreate,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    rec_id = f"REC-{uuid.uuid4().hex[:6].upper()}"
    now_str = datetime.now().isoformat()
    variance = round(payload.received_amount - payload.expected_amount, 2)
    status_val = "Matched" if abs(variance) < 0.01 else "Discrepancy Flagged"
    conn = get_db_connection()
    try:
        with immediate_transaction(conn) as cursor:
            cursor.execute(
                """
                INSERT INTO reconciliation_records (id, organisation_id, provider, period_label, route_name, expected_amount, received_amount, variance_amount, status, reviewer_notes, reviewed_by, is_demo, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1, ?)
                """,
                (
                    rec_id,
                    user.organisation_id,
                    payload.provider,
                    payload.period_label,
                    payload.route_name,
                    payload.expected_amount,
                    payload.received_amount,
                    variance,
                    status_val,
                    payload.reviewer_notes,
                    now_str,
                ),
            )
        return {"id": rec_id, "variance_amount": variance, "status": status_val}
    finally:
        conn.close()


@router.patch("/{rec_id}/review")
def review_reconciliation(
    rec_id: str,
    payload: ReconciliationReviewUpdate,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    if payload.status == "Approved" and user.role not in ("Super Admin", "Company Owner"):
        raise HTTPException(status_code=403, detail="Only Company Owner or Super Admin can approve reconciliation settlements")
    conn = get_db_connection()
    try:
        row = conn.execute(
            "SELECT * FROM reconciliation_records WHERE id = ? AND organisation_id = ?",
            (rec_id, user.organisation_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Reconciliation record not found")
        with immediate_transaction(conn) as cursor:
            cursor.execute(
                "UPDATE reconciliation_records SET status = ?, reviewer_notes = ?, reviewed_by = ? WHERE id = ?",
                (payload.status, payload.reviewer_notes or row["reviewer_notes"], user.name, rec_id),
            )
        return {"id": rec_id, "status": payload.status, "reviewed_by": user.name}
    finally:
        conn.close()
