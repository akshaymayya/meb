"""
MEBUS Authentication, Multi-Tenancy & RBAC Guard
Pure Python stdlib HMAC-SHA256 tokens (no extra native dependencies).
Enforces organisation isolation, role permissions, and service activation in the backend.
"""

import base64
import hashlib
import hmac
import json
import os
import time
from dataclasses import dataclass
from typing import Iterable, Optional

from fastapi import Depends, Header, HTTPException, status
from ..db.database import get_db_connection

# Ephemeral fallback secret for local dev if MEBUS_AUTH_SECRET is not set
_AUTH_SECRET = os.environ.get("MEBUS_AUTH_SECRET", "mebus-dev-local-secret-change-in-prod").encode("utf-8")
TOKEN_TTL_SECONDS = 60 * 60 * 24  # 24 hours

ROLES = ("Super Admin", "Company Owner", "Office Staff", "Ground Staff")


@dataclass
class AuthUser:
    id: str
    organisation_id: str
    branch_id: Optional[str]
    name: str
    email: str
    role: str
    organisation_name: str = ""
    branch_name: Optional[str] = None


def hash_password(password: str) -> str:
    return hashlib.sha256(f"mebus-salt:{password}".encode("utf-8")).hexdigest()


def create_access_token(user_id: str, organisation_id: str, role: str) -> str:
    payload = {
        "sub": user_id,
        "org": organisation_id,
        "role": role,
        "exp": int(time.time()) + TOKEN_TTL_SECONDS,
    }
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(_AUTH_SECRET, b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def decode_access_token(token: str) -> dict:
    try:
        b64, sig = token.split(".", 1)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed token")

    expected_sig = hmac.new(_AUTH_SECRET, b64.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected_sig):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token signature")

    padded = b64 + "=" * (-len(b64) % 4)
    try:
        payload = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token payload")

    if payload.get("exp", 0) < int(time.time()):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token expired")
    return payload


def _load_user_by_id(user_id: str) -> Optional[AuthUser]:
    conn = get_db_connection()
    try:
        row = conn.execute(
            """
            SELECT u.id, u.organisation_id, u.branch_id, u.name, u.email, u.role, u.is_active,
                   o.name AS org_name, b.name AS branch_name
            FROM users u
            JOIN organisations o ON o.id = u.organisation_id
            LEFT JOIN branches b ON b.id = u.branch_id
            WHERE u.id = ?
            """,
            (user_id,),
        ).fetchone()
        if not row or not row["is_active"]:
            return None
        return AuthUser(
            id=row["id"],
            organisation_id=row["organisation_id"],
            branch_id=row["branch_id"],
            name=row["name"],
            email=row["email"],
            role=row["role"],
            organisation_name=row["org_name"],
            branch_name=row["branch_name"],
        )
    finally:
        conn.close()


def get_current_user(authorization: Optional[str] = Header(default=None)) -> AuthUser:
    """Strict bearer authentication for all MEBUS platform endpoints."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required (Bearer token missing)",
        )
    token = authorization.split(" ", 1)[1].strip()
    payload = decode_access_token(token)
    user = _load_user_by_id(payload.get("sub", ""))
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found or inactive")
    return user


def get_optional_user_or_default(authorization: Optional[str] = Header(default=None)) -> AuthUser:
    """
    Backward-compatible dependency for legacy MeFleet endpoints (/api/fleet, /api/employees, /api/trips):
    - If Bearer token is provided, enforces real authenticated user & org scoping.
    - If omitted (e.g. legacy regression script), defaults to ORG-001 Office Staff context.
    """
    if authorization and authorization.startswith("Bearer "):
        return get_current_user(authorization)
    return AuthUser(
        id="USR-LEGACY",
        organisation_id="ORG-001",
        branch_id="BR-001",
        name="Legacy System Caller",
        email="system@mefleet.local",
        role="Office Staff",
        organisation_name="Sugama Demo Transport",
        branch_name="Bangalore HQ",
    )


def require_roles(*allowed_roles: str):
    def _checker(user: AuthUser = Depends(get_current_user)) -> AuthUser:
        if user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{user.role}' is not permitted for this action. Required: {', '.join(allowed_roles)}",
            )
        return user

    return _checker


def require_parcel_enabled(user: AuthUser = Depends(get_current_user)) -> AuthUser:
    """Backend guard ensuring Parcel Operations endpoints are blocked until activated for the org."""
    conn = get_db_connection()
    try:
        row = conn.execute(
            "SELECT parcel_enabled FROM organisation_service_configs WHERE organisation_id = ?",
            (user.organisation_id,),
        ).fetchone()
        if not row or not bool(row["parcel_enabled"]):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Parcel Operations is not enabled for this organisation. Activate it in Parcel Workspace.",
            )
        return user
    finally:
        conn.close()
