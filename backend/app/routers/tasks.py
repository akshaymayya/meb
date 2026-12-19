import uuid
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..core.auth import AuthUser, get_current_user, require_roles
from ..db.database import get_db_connection, immediate_transaction

router = APIRouter()


class TaskCreate(BaseModel):
    workspace: str = "transport"
    title: str
    description: Optional[str] = None
    category: str = "Operations"
    priority: str = "Medium"
    assigned_to: Optional[str] = None
    due_date: Optional[str] = None


class TaskUpdate(BaseModel):
    status: str  # Open | In Progress | Pending Approval | Resolved


@router.get("")
def list_tasks(workspace: Optional[str] = None, user: AuthUser = Depends(get_current_user)):
    conn = get_db_connection()
    try:
        if workspace:
            rows = conn.execute(
                "SELECT * FROM operational_tasks WHERE organisation_id = ? AND (workspace = ? OR workspace = 'shared') ORDER BY created_at DESC",
                (user.organisation_id, workspace),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM operational_tasks WHERE organisation_id = ? ORDER BY created_at DESC",
                (user.organisation_id,),
            ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.post("")
def create_task(
    payload: TaskCreate,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff", "Ground Staff")),
):
    task_id = f"TSK-{uuid.uuid4().hex[:6].upper()}"
    now_str = datetime.now().isoformat()
    conn = get_db_connection()
    try:
        with immediate_transaction(conn) as cursor:
            cursor.execute(
                """
                INSERT INTO operational_tasks (id, organisation_id, workspace, title, description, category, priority, status, assigned_to, due_date, created_by, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'Open', ?, ?, ?, ?)
                """,
                (
                    task_id,
                    user.organisation_id,
                    payload.workspace,
                    payload.title.strip(),
                    payload.description,
                    payload.category,
                    payload.priority,
                    payload.assigned_to,
                    payload.due_date,
                    user.name,
                    now_str,
                ),
            )
        return {"id": task_id, "status": "Open"}
    finally:
        conn.close()


@router.patch("/{task_id}")
def update_task_status(
    task_id: str,
    payload: TaskUpdate,
    user: AuthUser = Depends(get_current_user),
):
    conn = get_db_connection()
    try:
        row = conn.execute(
            "SELECT * FROM operational_tasks WHERE id = ? AND organisation_id = ?",
            (task_id, user.organisation_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Task not found")
        with immediate_transaction(conn) as cursor:
            cursor.execute(
                "UPDATE operational_tasks SET status = ? WHERE id = ?",
                (payload.status, task_id),
            )
        return {"id": task_id, "status": payload.status}
    finally:
        conn.close()
