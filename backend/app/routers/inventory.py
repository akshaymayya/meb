import uuid
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from ..core.auth import AuthUser, get_current_user, require_roles
from ..db.database import get_db_connection, immediate_transaction

router = APIRouter()


class SparePartCreate(BaseModel):
    sku: str
    name: str
    category: str
    manufacturer: str = "Ashok Leyland"
    part_number: Optional[str] = None
    description: Optional[str] = None
    operational_vertical: str = "bus"
    compatible_models: Optional[str] = None
    unit: str = "pcs"
    reorder_level: int = 3
    initial_branch_id: Optional[str] = None
    initial_quantity: int = 0


class StockTransferCreate(BaseModel):
    part_id: str
    from_branch_id: str
    to_branch_id: str
    quantity: int
    notes: Optional[str] = None


class StockTransferStatusUpdate(BaseModel):
    status: str  # In Transit | Received | Cancelled


@router.get("/parts")
def list_parts_with_stock(
    vertical: Optional[str] = Query(None),
    user: AuthUser = Depends(get_current_user),
):
    conn = get_db_connection()
    try:
        if vertical in ("bus", "parcel"):
            parts = conn.execute(
                "SELECT * FROM spare_parts WHERE organisation_id = ? AND operational_vertical IN (?, 'both') ORDER BY name",
                (user.organisation_id, vertical),
            ).fetchall()
        else:
            parts = conn.execute(
                "SELECT * FROM spare_parts WHERE organisation_id = ? ORDER BY name",
                (user.organisation_id,),
            ).fetchall()
        stocks = conn.execute(
            """
            SELECT bs.part_id, bs.branch_id, bs.quantity, b.name AS branch_name, b.city
            FROM branch_stock bs
            JOIN branches b ON b.id = bs.branch_id
            WHERE bs.organisation_id = ?
            """,
            (user.organisation_id,),
        ).fetchall()
        by_part = {}
        for s in stocks:
            by_part.setdefault(s["part_id"], []).append(dict(s))
        result = []
        for p in parts:
            d = dict(p)
            d["branch_stocks"] = by_part.get(p["id"], [])
            d["total_quantity"] = sum(item["quantity"] for item in d["branch_stocks"])
            d["low_stock_branches"] = [
                item["branch_name"] for item in d["branch_stocks"] if item["quantity"] <= p["reorder_level"]
            ]
            d["out_of_stock_branches"] = [
                item["branch_name"] for item in d["branch_stocks"] if item["quantity"] == 0
            ]
            result.append(d)
        return result
    finally:
        conn.close()


@router.post("/parts")
def create_spare_part(
    payload: SparePartCreate,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    part_id = f"PRT-{uuid.uuid4().hex[:6].upper()}"
    now_str = datetime.now().isoformat()
    conn = get_db_connection()
    try:
        with immediate_transaction(conn) as cursor:
            cursor.execute(
                """
                INSERT INTO spare_parts (
                    id, organisation_id, sku, name, category, manufacturer, part_number,
                    description, operational_vertical, compatible_models, unit, reorder_level, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    part_id, user.organisation_id, payload.sku.strip(), payload.name.strip(),
                    payload.category, payload.manufacturer, payload.part_number,
                    payload.description, payload.operational_vertical, payload.compatible_models,
                    payload.unit, payload.reorder_level, now_str,
                ),
            )
            if payload.initial_branch_id:
                cursor.execute(
                    """
                    INSERT INTO branch_stock (organisation_id, branch_id, part_id, quantity, updated_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (user.organisation_id, payload.initial_branch_id, part_id, payload.initial_quantity, now_str),
                )
                cursor.execute(
                    """
                    INSERT INTO stock_movements (organisation_id, part_id, branch_id, movement_type, quantity_delta, reference_id, performed_by, notes, timestamp)
                    VALUES (?, ?, ?, 'Initial Stock', ?, ?, ?, 'Initial catalogue stock', ?)
                    """,
                    (user.organisation_id, part_id, payload.initial_branch_id, payload.initial_quantity, part_id, user.name, now_str),
                )
        return {"id": part_id, "name": payload.name}
    finally:
        conn.close()


@router.get("/movements")
def list_stock_movements(user: AuthUser = Depends(get_current_user)):
    conn = get_db_connection()
    try:
        rows = conn.execute(
            """
            SELECT m.*, sp.name AS part_name, sp.sku, br.name AS branch_name
            FROM stock_movements m
            JOIN spare_parts sp ON sp.id = m.part_id
            LEFT JOIN branches br ON br.id = m.branch_id
            WHERE m.organisation_id = ?
            ORDER BY m.id DESC LIMIT 30
            """,
            (user.organisation_id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.get("/transfers")
def list_stock_transfers(user: AuthUser = Depends(get_current_user)):
    conn = get_db_connection()
    try:
        rows = conn.execute(
            """
            SELECT st.*, sp.name AS part_name, sp.sku,
                   fb.name AS from_branch_name, tb.name AS to_branch_name
            FROM stock_transfers st
            JOIN spare_parts sp ON sp.id = st.part_id
            JOIN branches fb ON fb.id = st.from_branch_id
            JOIN branches tb ON tb.id = st.to_branch_id
            WHERE st.organisation_id = ?
            ORDER BY st.created_at DESC
            """,
            (user.organisation_id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.post("/transfers")
def create_stock_transfer(
    payload: StockTransferCreate,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff", "Ground Staff")),
):
    if payload.from_branch_id == payload.to_branch_id:
        raise HTTPException(status_code=400, detail="Source and destination branches must differ")
    if payload.quantity <= 0:
        raise HTTPException(status_code=400, detail="Transfer quantity must be positive")

    transfer_id = f"STR-{uuid.uuid4().hex[:6].upper()}"
    now_str = datetime.now().isoformat()
    conn = get_db_connection()
    try:
        with immediate_transaction(conn) as cursor:
            stock_row = cursor.execute(
                "SELECT quantity FROM branch_stock WHERE organisation_id = ? AND branch_id = ? AND part_id = ?",
                (user.organisation_id, payload.from_branch_id, payload.part_id),
            ).fetchone()
            available = stock_row["quantity"] if stock_row else 0
            if available < payload.quantity:
                raise HTTPException(status_code=400, detail=f"Insufficient stock at source branch (available: {available})")

            cursor.execute(
                """
                INSERT INTO stock_transfers (id, organisation_id, part_id, from_branch_id, to_branch_id, quantity, status, requested_by, notes, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, 'Requested', ?, ?, ?, ?)
                """,
                (transfer_id, user.organisation_id, payload.part_id, payload.from_branch_id, payload.to_branch_id, payload.quantity, user.name, payload.notes, now_str, now_str),
            )
        return {"id": transfer_id, "status": "Requested"}
    finally:
        conn.close()


@router.patch("/transfers/{transfer_id}/status")
def update_stock_transfer_status(
    transfer_id: str,
    payload: StockTransferStatusUpdate,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff", "Ground Staff")),
):
    now_str = datetime.now().isoformat()
    conn = get_db_connection()
    try:
        with immediate_transaction(conn) as cursor:
            tr = cursor.execute(
                "SELECT * FROM stock_transfers WHERE id = ? AND organisation_id = ?",
                (transfer_id, user.organisation_id),
            ).fetchone()
            if not tr:
                raise HTTPException(status_code=404, detail="Stock transfer not found")
            if tr["status"] in ("Received", "Cancelled"):
                raise HTTPException(status_code=400, detail=f"Transfer already {tr['status']}")

            if payload.status == "Received":
                src = cursor.execute(
                    "SELECT quantity FROM branch_stock WHERE organisation_id = ? AND branch_id = ? AND part_id = ?",
                    (user.organisation_id, tr["from_branch_id"], tr["part_id"]),
                ).fetchone()
                if not src or src["quantity"] < tr["quantity"]:
                    raise HTTPException(status_code=400, detail="Insufficient source stock to complete receipt")
                cursor.execute(
                    "UPDATE branch_stock SET quantity = quantity - ?, updated_at = ? WHERE organisation_id = ? AND branch_id = ? AND part_id = ?",
                    (tr["quantity"], now_str, user.organisation_id, tr["from_branch_id"], tr["part_id"]),
                )
                cursor.execute(
                    """
                    INSERT INTO branch_stock (organisation_id, branch_id, part_id, quantity, updated_at)
                    VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(branch_id, part_id) DO UPDATE SET
                        quantity = branch_stock.quantity + excluded.quantity,
                        updated_at = excluded.updated_at
                    """,
                    (user.organisation_id, tr["to_branch_id"], tr["part_id"], tr["quantity"], now_str),
                )
                cursor.execute(
                    """
                    INSERT INTO stock_movements (organisation_id, part_id, branch_id, movement_type, quantity_delta, reference_id, performed_by, notes, timestamp)
                    VALUES (?, ?, ?, 'Transfer Out', ?, ?, ?, 'Inter-branch stock transfer', ?)
                    """,
                    (user.organisation_id, tr["part_id"], tr["from_branch_id"], -tr["quantity"], transfer_id, user.name, now_str),
                )
                cursor.execute(
                    """
                    INSERT INTO stock_movements (organisation_id, part_id, branch_id, movement_type, quantity_delta, reference_id, performed_by, notes, timestamp)
                    VALUES (?, ?, ?, 'Transfer In', ?, ?, ?, 'Inter-branch stock transfer received', ?)
                    """,
                    (user.organisation_id, tr["part_id"], tr["to_branch_id"], tr["quantity"], transfer_id, user.name, now_str),
                )

            cursor.execute(
                "UPDATE stock_transfers SET status = ?, updated_at = ? WHERE id = ?",
                (payload.status, now_str, transfer_id),
            )
        return {"id": transfer_id, "status": payload.status}
    finally:
        conn.close()
