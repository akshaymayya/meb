import uuid
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from ..core.auth import AuthUser, get_current_user, require_roles
from ..db.database import get_db_connection, immediate_transaction

router = APIRouter()


class MaintenanceCreate(BaseModel):
    bus_id: str
    operational_vertical: Optional[str] = None
    branch_id: Optional[str] = None
    service_type: str
    description: str
    cost: float = 0.0
    status: str = "Scheduled"
    scheduled_date: str


class MaintenanceStatusUpdate(BaseModel):
    status: str  # Scheduled | In Progress | Completed


@router.get("")
def list_maintenance(
    vertical: Optional[str] = Query(None),
    user: AuthUser = Depends(get_current_user),
):
    conn = get_db_connection()
    try:
        if vertical in ("bus", "parcel"):
            rows = conn.execute(
                """
                SELECT m.*, b.plate_number, b.type AS bus_type, b.operational_vertical AS vehicle_vertical, br.name AS branch_name
                FROM maintenance_records m
                JOIN buses b ON b.id = m.bus_id
                LEFT JOIN branches br ON br.id = m.branch_id
                WHERE m.organisation_id = ?
                  AND (m.operational_vertical = ? OR b.operational_vertical IN (?, 'both'))
                ORDER BY m.scheduled_date DESC
                """,
                (user.organisation_id, vertical, vertical),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT m.*, b.plate_number, b.type AS bus_type, b.operational_vertical AS vehicle_vertical, br.name AS branch_name
                FROM maintenance_records m
                JOIN buses b ON b.id = m.bus_id
                LEFT JOIN branches br ON br.id = m.branch_id
                WHERE m.organisation_id = ?
                ORDER BY m.scheduled_date DESC
                """,
                (user.organisation_id,),
            ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.post("")
def create_maintenance(
    payload: MaintenanceCreate,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    rec_id = f"MNT-{uuid.uuid4().hex[:6].upper()}"
    now_str = datetime.now().isoformat()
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
                INSERT INTO maintenance_records (id, organisation_id, bus_id, operational_vertical, branch_id, service_type, description, cost, status, scheduled_date, completed_date, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
                """,
                (
                    rec_id,
                    user.organisation_id,
                    payload.bus_id,
                    vert,
                    payload.branch_id or user.branch_id,
                    payload.service_type,
                    payload.description,
                    payload.cost,
                    payload.status,
                    payload.scheduled_date,
                    now_str,
                ),
            )
            if payload.status == "In Progress":
                cursor.execute("UPDATE buses SET status = 'Maintenance' WHERE id = ?", (payload.bus_id,))
        return {"id": rec_id, "status": payload.status, "operational_vertical": vert}
    finally:
        conn.close()


@router.patch("/{record_id}")
def update_maintenance_status(
    record_id: str,
    payload: MaintenanceStatusUpdate,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    now_str = datetime.now().isoformat()
    conn = get_db_connection()
    try:
        rec = conn.execute(
            "SELECT * FROM maintenance_records WHERE id = ? AND organisation_id = ?",
            (record_id, user.organisation_id),
        ).fetchone()
        if not rec:
            raise HTTPException(status_code=404, detail="Maintenance record not found")
        completed_date = now_str[:10] if payload.status == "Completed" else None
        with immediate_transaction(conn) as cursor:
            cursor.execute(
                "UPDATE maintenance_records SET status = ?, completed_date = ? WHERE id = ?",
                (payload.status, completed_date, record_id),
            )
            if payload.status == "Completed":
                cursor.execute(
                    "UPDATE buses SET status = 'Available', last_maintenance_date = ? WHERE id = ? AND status = 'Maintenance'",
                    (completed_date, rec["bus_id"]),
                )
        return {"id": record_id, "status": payload.status}
    finally:
        conn.close()
