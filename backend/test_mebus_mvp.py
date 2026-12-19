"""
MEBUS MVP End-to-End QA & RBAC Verification Suite
Uses FastAPI TestClient (in-process) so all multi-tenant, RBAC, Parcel activation,
Inventory transfer, Reconciliation, and legacy MeFleet workflows are verified deterministically.
"""

import os
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient
from main import app
from app.db.database import get_db_connection

client = TestClient(app)


def login(email: str) -> str:
    res = client.post("/api/auth/login", json={"email": email, "password": "demo123"})
    assert res.status_code == 200, f"Login failed for {email}: {res.text}"
    return res.json()["access_token"]


def reset_parcel_config_for_test():
    conn = get_db_connection()
    conn.execute("UPDATE organisation_service_configs SET parcel_enabled = 0, onboarding_completed = 0")
    conn.commit()
    conn.close()


def run_qa_suite():
    print("=== MEBUS QA VERIFICATION SUITE ===")
    reset_parcel_config_for_test()

    # 1. Auth & RBAC tokens
    owner_tok = login("owner@sugamademo.in")
    office_tok = login("office@sugamademo.in")
    ground_tok = login("ground@sugamademo.in")
    org2_tok = login("owner@coastaldemo.in")

    owner_hdr = {"Authorization": f"Bearer {owner_tok}"}
    office_hdr = {"Authorization": f"Bearer {office_tok}"}
    ground_hdr = {"Authorization": f"Bearer {ground_tok}"}
    org2_hdr = {"Authorization": f"Bearer {org2_tok}"}

    # 2. Transport-only gate: Parcel endpoints blocked when disabled
    r = client.get("/api/parcels", headers=owner_hdr)
    assert r.status_code == 403, f"Expected 403 when parcel disabled, got {r.status_code}"
    print("[PASS] 1. Transport-only org blocks /api/parcels (403)")

    # 3. RBAC: Non-owner cannot activate Parcel Operations
    activation_payload = {
        "parcel_service_type": "both",
        "parcel_branch_ids": ["BR-001", "BR-002", "BR-003"],
        "branch_to_branch_enabled": True,
        "doorstep_enabled": False,
        "qr_scanning_practice": "Mobile camera QR scanning",
        "track_every_transfer": True,
        "responsible_department": "Parcel & Branch Desk",
    }
    r = client.post("/api/tenancy/services/parcel/activate", json=activation_payload, headers=office_hdr)
    assert r.status_code == 403, f"Expected 403 for Office Staff activation, got {r.status_code}"

    r = client.post("/api/tenancy/services/parcel/activate", json=activation_payload, headers=owner_hdr)
    assert r.status_code == 200 and r.json()["parcel_enabled"] is True
    print("[PASS] 2. RBAC & Parcel Onboarding persistence verified")

    # 4. Tenant Isolation: ORG-002 still has parcel_enabled=False
    r_org2 = client.get("/api/tenancy/services/parcel", headers=org2_hdr)
    assert r_org2.status_code == 200 and r_org2.json()["parcel_enabled"] is False
    r_org2_parcels = client.get("/api/parcels", headers=org2_hdr)
    assert r_org2_parcels.status_code == 403
    print("[PASS] 3. Multi-tenant isolation verified (ORG-002 isolated from ORG-001)")

    # 5. Parcel Registration, QR Scan Movement & Exception Workflow
    r_reg = client.post(
        "/api/parcels",
        json={
            "sender_name": "Raghavendra Traders",
            "sender_phone": "9845011223",
            "receiver_name": "Kundapura Hardware",
            "receiver_phone": "9845099887",
            "origin_branch_id": "BR-001",
            "destination_branch_id": "BR-003",
            "weight_kg": 12.5,
            "handling_instructions": "Keep dry",
        },
        headers=office_hdr,
    )
    assert r_reg.status_code == 200, r_reg.text
    parcel = r_reg.json()
    assert parcel["tracking_code"].startswith("PKT-")
    assert "MEBUS:PARCEL:" in parcel["qr_payload"]

    # Ground staff scans parcel onto bus B1
    r_scan = client.post(
        f"/api/parcels/{parcel['id']}/scan",
        json={"event_type": "Loaded", "branch_id": "BR-001", "bus_id": "B1", "notes": "Loaded bay 2"},
        headers=ground_hdr,
    )
    assert r_scan.status_code == 200 and r_scan.json()["status"] == "Loaded"

    # Log and resolve exception
    r_exc = client.post(
        f"/api/parcels/{parcel['id']}/exceptions",
        json={"exception_type": "Delayed Movement", "description": "Ghat traffic delay"},
        headers=ground_hdr,
    )
    assert r_exc.status_code == 200
    exc_id = r_exc.json()["id"]
    r_exc_upd = client.patch(
        f"/api/parcels/exceptions/{exc_id}",
        json={"status": "Resolved", "resolution_notes": "Cleared at Kundapura"},
        headers=office_hdr,
    )
    assert r_exc_upd.status_code == 200 and r_exc_upd.json()["status"] == "Resolved"
    print("[PASS] 4. Parcel registration, QR scan custody & exception resolution verified")

    # 6. Spare-Parts Inventory Transfer (Kundapura BR-003 -> Mangaluru BR-002)
    r_parts_before = client.get("/api/inventory/parts", headers=office_hdr).json()
    prt1_before = next(p for p in r_parts_before if p["id"] == "PRT-1")
    mgl_before = next(s["quantity"] for s in prt1_before["branch_stocks"] if s["branch_id"] == "BR-002")

    r_tr = client.post(
        "/api/inventory/transfers",
        json={"part_id": "PRT-1", "from_branch_id": "BR-003", "to_branch_id": "BR-002", "quantity": 1},
        headers=office_hdr,
    )
    assert r_tr.status_code == 200, r_tr.text
    tr_id = r_tr.json()["id"]
    r_recv = client.patch(f"/api/inventory/transfers/{tr_id}/status", json={"status": "Received"}, headers=ground_hdr)
    assert r_recv.status_code == 200

    r_parts_after = client.get("/api/inventory/parts", headers=office_hdr).json()
    prt1_after = next(p for p in r_parts_after if p["id"] == "PRT-1")
    mgl_after = next(s["quantity"] for s in prt1_after["branch_stocks"] if s["branch_id"] == "BR-002")
    assert mgl_after == mgl_before + 1
    print("[PASS] 5. Spare-parts branch stock transfer verified (separate from parcels)")

    # 7. Reconciliation RBAC (Office Staff -> Under Review OK, Approved 403; Owner -> Approved 200)
    r_rec_rev = client.patch(
        "/api/reconciliation/REC-DEMO-2/review",
        json={"status": "Under Review", "reviewer_notes": "Checking cancellation"},
        headers=office_hdr,
    )
    assert r_rec_rev.status_code == 200
    r_rec_app_deny = client.patch(
        "/api/reconciliation/REC-DEMO-2/review",
        json={"status": "Approved"},
        headers=office_hdr,
    )
    assert r_rec_app_deny.status_code == 403
    r_rec_app_ok = client.patch(
        "/api/reconciliation/REC-DEMO-2/review",
        json={"status": "Approved", "reviewer_notes": "Verified with operator"},
        headers=owner_hdr,
    )
    assert r_rec_app_ok.status_code == 200
    print("[PASS] 6. Booking reconciliation RBAC & review workflow verified")

    # 8. Preserved MeFleet Corridor Analysis
    r_route = client.post(
        "/api/routes/analyze",
        json={"source": "Bangalore", "destination": "Mangalore", "travel_date": "2026-12-25", "bus_type": "Volvo"},
    )
    assert r_route.status_code == 200 and "estimated_profit" in r_route.json()
    print("[PASS] 7. Preserved MeFleet Route Intelligence verified")
    print("=== ALL 7 QA SUITES PASSED ===")


if __name__ == "__main__":
    run_qa_suite()
