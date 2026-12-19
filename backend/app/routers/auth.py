from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from ..core.auth import (
    AuthUser,
    create_access_token,
    get_current_user,
    hash_password,
)
from ..db.database import get_db_connection

router = APIRouter()


class LoginRequest(BaseModel):
    email: str
    password: str = "demo123"


@router.get("/demo-users")
def list_demo_users():
    """Returns seeded demo operator accounts for local prototype role switching."""
    conn = get_db_connection()
    try:
        rows = conn.execute(
            """
            SELECT u.id, u.name, u.email, u.role, u.organisation_id, u.branch_id,
                   o.name AS organisation_name, b.name AS branch_name
            FROM users u
            JOIN organisations o ON o.id = u.organisation_id
            LEFT JOIN branches b ON b.id = u.branch_id
            WHERE u.is_active = 1
            ORDER BY u.organisation_id, u.role
            """
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.post("/login")
def login(payload: LoginRequest):
    conn = get_db_connection()
    try:
        row = conn.execute(
            """
            SELECT u.*, o.name AS organisation_name, b.name AS branch_name
            FROM users u
            JOIN organisations o ON o.id = u.organisation_id
            LEFT JOIN branches b ON b.id = u.branch_id
            WHERE LOWER(u.email) = LOWER(?) AND u.is_active = 1
            """,
            (payload.email.strip(),),
        ).fetchone()
        if not row or row["password_hash"] != hash_password(payload.password):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid email or password",
            )
        token = create_access_token(row["id"], row["organisation_id"], row["role"])
        svc = conn.execute(
            "SELECT * FROM organisation_service_configs WHERE organisation_id = ?",
            (row["organisation_id"],),
        ).fetchone()
        return {
            "access_token": token,
            "token_type": "bearer",
            "user": {
                "id": row["id"],
                "name": row["name"],
                "email": row["email"],
                "role": row["role"],
                "organisation_id": row["organisation_id"],
                "organisation_name": row["organisation_name"],
                "branch_id": row["branch_id"],
                "branch_name": row["branch_name"],
            },
            "services": {
                "parcel_enabled": bool(svc["parcel_enabled"]) if svc else False,
            },
        }
    finally:
        conn.close()


@router.get("/me")
def get_me(user: AuthUser = Depends(get_current_user)):
    conn = get_db_connection()
    try:
        svc = conn.execute(
            "SELECT * FROM organisation_service_configs WHERE organisation_id = ?",
            (user.organisation_id,),
        ).fetchone()
        return {
            "user": {
                "id": user.id,
                "name": user.name,
                "email": user.email,
                "role": user.role,
                "organisation_id": user.organisation_id,
                "organisation_name": user.organisation_name,
                "branch_id": user.branch_id,
                "branch_name": user.branch_name,
            },
            "services": {
                "parcel_enabled": bool(svc["parcel_enabled"]) if svc else False,
            },
        }
    finally:
        conn.close()
