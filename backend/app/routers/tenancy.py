import json
import uuid
from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..core.auth import AuthUser, get_current_user, require_roles
from ..db.database import get_db_connection, immediate_transaction

router = APIRouter()


class BranchCreate(BaseModel):
    name: str
    city: str
    branch_type: str = "Branch"
    address: Optional[str] = None
    contact_phone: Optional[str] = None
    handles_parcels: bool = False
    has_workshop: bool = False


class ParcelActivationConfig(BaseModel):
    parcel_service_type: str  # passenger_buses | dedicated_parcel_vehicles | both | other
    parcel_branch_ids: List[str] = []
    branch_to_branch_enabled: bool = True
    doorstep_enabled: bool = False
    qr_scanning_practice: Optional[str] = "No existing scanning (use MEBUS QR)"
    track_every_transfer: bool = True
    responsible_department: Optional[str] = "Branch Operations"


@router.get("/branches")
def list_branches(user: AuthUser = Depends(get_current_user)):
    conn = get_db_connection()
    try:
        rows = conn.execute(
            "SELECT * FROM branches WHERE organisation_id = ? AND is_active = 1 ORDER BY branch_type, name",
            (user.organisation_id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.post("/branches")
def create_branch(
    payload: BranchCreate,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    branch_id = f"BR-{uuid.uuid4().hex[:6].upper()}"
    now_str = datetime.now().isoformat()
    conn = get_db_connection()
    try:
        with immediate_transaction(conn) as cursor:
            cursor.execute(
                """
                INSERT INTO branches (id, organisation_id, name, city, branch_type, address, contact_phone, handles_parcels, has_workshop, is_active, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                """,
                (
                    branch_id,
                    user.organisation_id,
                    payload.name.strip(),
                    payload.city.strip(),
                    payload.branch_type,
                    payload.address,
                    payload.contact_phone,
                    1 if payload.handles_parcels else 0,
                    1 if payload.has_workshop else 0,
                    now_str,
                ),
            )
            cursor.execute(
                """
                INSERT INTO audit_logs (organisation_id, timestamp, action, entity_type, entity_id, user_role, details)
                VALUES (?, ?, 'BRANCH_CREATED', 'BRANCH', ?, ?, ?)
                """,
                (user.organisation_id, now_str, branch_id, user.role, f"Created branch {payload.name} ({payload.city})"),
            )
        row = conn.execute("SELECT * FROM branches WHERE id = ?", (branch_id,)).fetchone()
        return dict(row)
    finally:
        conn.close()


def _format_parcel_config(row) -> dict:
    if not row:
        return {
            "parcel_enabled": False,
            "parcel_service_type": None,
            "parcel_branch_ids": [],
            "branch_to_branch_enabled": True,
            "doorstep_enabled": False,
            "qr_scanning_practice": None,
            "track_every_transfer": True,
            "responsible_department": None,
            "onboarding_completed": False,
        }
    return {
        "organisation_id": row["organisation_id"],
        "parcel_enabled": bool(row["parcel_enabled"]),
        "parcel_service_type": row["parcel_service_type"],
        "parcel_branch_ids": json.loads(row["parcel_branch_ids"] or "[]"),
        "branch_to_branch_enabled": bool(row["branch_to_branch_enabled"]),
        "doorstep_enabled": bool(row["doorstep_enabled"]),
        "qr_scanning_practice": row["qr_scanning_practice"],
        "track_every_transfer": bool(row["track_every_transfer"]),
        "responsible_department": row["responsible_department"],
        "onboarding_completed": bool(row["onboarding_completed"]),
        "updated_by": row["updated_by"],
        "updated_at": row["updated_at"],
    }


@router.get("/services/parcel")
def get_parcel_service_config(user: AuthUser = Depends(get_current_user)):
    conn = get_db_connection()
    try:
        row = conn.execute(
            "SELECT * FROM organisation_service_configs WHERE organisation_id = ?",
            (user.organisation_id,),
        ).fetchone()
        return _format_parcel_config(row)
    finally:
        conn.close()


@router.post("/services/parcel/activate")
def activate_parcel_service(
    payload: ParcelActivationConfig,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner")),
):
    now_str = datetime.now().isoformat()
    conn = get_db_connection()
    try:
        with immediate_transaction(conn) as cursor:
            cursor.execute(
                """
                INSERT INTO organisation_service_configs (
                    organisation_id, parcel_enabled, parcel_service_type, parcel_branch_ids,
                    branch_to_branch_enabled, doorstep_enabled, qr_scanning_practice,
                    track_every_transfer, responsible_department, onboarding_completed,
                    updated_by, updated_at
                ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                ON CONFLICT(organisation_id) DO UPDATE SET
                    parcel_enabled = 1,
                    parcel_service_type = excluded.parcel_service_type,
                    parcel_branch_ids = excluded.parcel_branch_ids,
                    branch_to_branch_enabled = excluded.branch_to_branch_enabled,
                    doorstep_enabled = excluded.doorstep_enabled,
                    qr_scanning_practice = excluded.qr_scanning_practice,
                    track_every_transfer = excluded.track_every_transfer,
                    responsible_department = excluded.responsible_department,
                    onboarding_completed = 1,
                    updated_by = excluded.updated_by,
                    updated_at = excluded.updated_at
                """,
                (
                    user.organisation_id,
                    payload.parcel_service_type,
                    json.dumps(payload.parcel_branch_ids),
                    1 if payload.branch_to_branch_enabled else 0,
                    1 if payload.doorstep_enabled else 0,
                    payload.qr_scanning_practice,
                    1 if payload.track_every_transfer else 0,
                    payload.responsible_department,
                    user.name,
                    now_str,
                ),
            )
            cursor.execute(
                """
                INSERT INTO audit_logs (organisation_id, timestamp, action, entity_type, entity_id, user_role, details)
                VALUES (?, ?, 'PARCEL_SERVICE_ACTIVATED', 'ORGANISATION', ?, ?, ?)
                """,
                (
                    user.organisation_id,
                    now_str,
                    user.organisation_id,
                    user.role,
                    f"Activated Parcel Operations ({payload.parcel_service_type})",
                ),
            )
        row = conn.execute(
            "SELECT * FROM organisation_service_configs WHERE organisation_id = ?",
            (user.organisation_id,),
        ).fetchone()
        return _format_parcel_config(row)
    finally:
        conn.close()


@router.put("/services/parcel/config")
def update_parcel_service_config(
    payload: ParcelActivationConfig,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner")),
):
    return activate_parcel_service(payload, user)


@router.post("/services/parcel/deactivate")
def deactivate_parcel_service(
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner")),
):
    now_str = datetime.now().isoformat()
    conn = get_db_connection()
    try:
        with immediate_transaction(conn) as cursor:
            cursor.execute(
                "UPDATE organisation_service_configs SET parcel_enabled = 0, updated_by = ?, updated_at = ? WHERE organisation_id = ?",
                (user.name, now_str, user.organisation_id),
            )
        return {"parcel_enabled": False}
    finally:
        conn.close()
