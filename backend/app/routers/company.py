from fastapi import APIRouter, Depends
from ..core.auth import AuthUser, get_current_user, require_roles
from ..db.database import get_db_connection

router = APIRouter()


@router.get("/profile")
def get_company_profile(user: AuthUser = Depends(get_current_user)):
    """
    Organisation-wide Company Profile aggregating enabled verticals (Bus Operations & Parcel Operations),
    deduplicated employees, branches, and traceable financial reconciliation figures.
    """
    conn = get_db_connection()
    try:
        org = conn.execute("SELECT * FROM organisations WHERE id = ?", (user.organisation_id,)).fetchone()
        svc = conn.execute(
            "SELECT * FROM organisation_service_configs WHERE organisation_id = ?",
            (user.organisation_id,),
        ).fetchone()
        parcel_enabled = bool(svc["parcel_enabled"]) if svc else False

        branches = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM branches WHERE organisation_id = ? AND is_active = 1",
                (user.organisation_id,),
            ).fetchall()
        ]

        # Bus Operations aggregation
        bus_vehicles = conn.execute(
            "SELECT status FROM buses WHERE organisation_id = ? AND operational_vertical IN ('bus', 'both')",
            (user.organisation_id,),
        ).fetchall()
        bus_trips = conn.execute(
            "SELECT status, route_source, route_destination FROM trip_assignments WHERE organisation_id = ?",
            (user.organisation_id,),
        ).fetchall()
        distinct_routes = len({(t["route_source"], t["route_destination"]) for t in bus_trips})

        bus_summary = {
            "enabled": True,
            "registered_buses": len(bus_vehicles),
            "available_buses": sum(1 for v in bus_vehicles if v["status"] == "Available"),
            "active_trips": sum(1 for t in bus_trips if t["status"] in ("Scheduled", "En Route")),
            "completed_trips": sum(1 for t in bus_trips if t["status"] == "Completed"),
            "routes_count": distinct_routes,
        }

        # Parcel Operations aggregation (only if enabled!)
        parcel_summary = None
        if parcel_enabled:
            parcel_vehicles = conn.execute(
                "SELECT status FROM buses WHERE organisation_id = ? AND operational_vertical IN ('parcel', 'both')",
                (user.organisation_id,),
            ).fetchall()
            parcels = conn.execute(
                "SELECT status FROM parcels WHERE organisation_id = ?",
                (user.organisation_id,),
            ).fetchall()
            parcel_branches = sum(1 for b in branches if b.get("handles_parcels"))
            parcel_summary = {
                "enabled": True,
                "service_type": svc["parcel_service_type"] if svc else None,
                "registered_parcel_vehicles": len(parcel_vehicles),
                "parcels_handled": len(parcels),
                "active_parcel_movements": sum(1 for p in parcels if p["status"] in ("Loaded", "In Transit", "Branch Transfer")),
                "delivered_parcels": sum(1 for p in parcels if p["status"] == "Delivered"),
                "branch_coverage": parcel_branches,
            }

        # Employee overview (deduplicated across verticals!)
        employees = conn.execute(
            "SELECT id, role, status, operational_vertical FROM employees WHERE organisation_id = ?",
            (user.organisation_id,),
        ).fetchall()
        users = conn.execute(
            "SELECT id, role, is_active FROM users WHERE organisation_id = ?",
            (user.organisation_id,),
        ).fetchall()

        role_counts = {}
        for e in employees:
            role_counts[e["role"]] = role_counts.get(e["role"], 0) + 1
        for u in users:
            role_counts[u["role"]] = role_counts.get(u["role"], 0) + 1

        employee_summary = {
            "total_crew": len(employees),
            "total_staff_accounts": len(users),
            "total_organisation_headcount": len(employees) + len(users),
            "bus_operations_crew": sum(1 for e in employees if e["operational_vertical"] in ("bus", "both")),
            "parcel_operations_crew": sum(1 for e in employees if e["operational_vertical"] in ("parcel", "both")) if parcel_enabled else 0,
            "active_crew": sum(1 for e in employees if e["status"] in ("Available", "Assigned", "En Route", "On Duty")),
            "by_role": role_counts,
        }

        # Financial overview — strictly role-gated (Owner / Super Admin / Office Staff)
        financial_summary = None
        if user.role in ("Super Admin", "Company Owner", "Office Staff"):
            bookings = conn.execute(
                "SELECT gross_amount, is_demo FROM booking_records WHERE organisation_id = ?",
                (user.organisation_id,),
            ).fetchall()
            recons = conn.execute(
                "SELECT expected_amount, received_amount, variance_amount, status, is_demo FROM reconciliation_records WHERE organisation_id = ?",
                (user.organisation_id,),
            ).fetchall()
            maint_costs = conn.execute(
                "SELECT cost FROM maintenance_records WHERE organisation_id = ?",
                (user.organisation_id,),
            ).fetchall()

            total_booking_rev = sum(float(b["gross_amount"] or 0) for b in bookings)
            total_expenses = sum(float(m["cost"] or 0) for m in maint_costs)
            total_expected = sum(float(r["expected_amount"] or 0) for r in recons)
            total_received = sum(float(r["received_amount"] or 0) for r in recons)

            discrepancy_detected = sum(
                abs(float(r["variance_amount"] or 0))
                for r in recons
                if r["status"] == "Discrepancy Flagged"
            )
            discrepancy_under_review = sum(
                abs(float(r["variance_amount"] or 0))
                for r in recons
                if r["status"] == "Under Review"
            )
            amount_reconciled = sum(
                float(r["received_amount"] or 0)
                for r in recons
                if r["status"] in ("Matched", "Approved")
            )
            has_demo = any(b["is_demo"] for b in bookings) or any(r["is_demo"] for r in recons)

            financial_summary = {
                "has_sufficient_data": len(bookings) > 0 or len(recons) > 0,
                "contains_demo_data": has_demo,
                "total_recorded_booking_revenue": total_booking_rev,
                "recorded_maintenance_expenses": total_expenses,
                "settlement_expected_total": total_expected,
                "settlement_received_total": total_received,
                "discrepancy_detected_amount": discrepancy_detected,
                "discrepancy_under_review_amount": discrepancy_under_review,
                "confirmed_outstanding_amount": discrepancy_detected + discrepancy_under_review,
                "amount_reconciled": amount_reconciled,
                "note": "Discrepancies flagged or under review are not counted as recovered until verified and approved.",
            }

        # Profile completion calculation
        completion_checks = [
            bool(org and org["name"]),
            len(branches) > 0,
            len(bus_vehicles) > 0,
            len(employees) > 0,
            svc is not None,
        ]
        completion_pct = int((sum(1 for c in completion_checks if c) / len(completion_checks)) * 100)

        return {
            "organisation": dict(org) if org else {"id": user.organisation_id, "name": user.organisation_name},
            "profile_completion_pct": completion_pct,
            "enabled_verticals": {
                "bus_operations": True,
                "parcel_operations": parcel_enabled,
            },
            "branches": branches,
            "bus_operations": bus_summary,
            "parcel_operations": parcel_summary,
            "employees": employee_summary,
            "financial_overview": financial_summary,
        }
    finally:
        conn.close()
