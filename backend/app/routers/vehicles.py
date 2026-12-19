import json
import uuid
from datetime import date, datetime
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel

from ..core.auth import AuthUser, get_current_user, require_roles
from ..db.database import get_db_connection, immediate_transaction
from ..services.vehicle_documents import analyze_vehicle_document, generate_qr_svg

router = APIRouter()


class DetailedVehicleRegister(BaseModel):
    operational_vertical: str = "bus"  # bus | parcel
    plate_number: str
    vehicle_category: str
    type: str
    vehicle_usage: Optional[str] = "Intercity Stage Carriage"
    registration_date: Optional[str] = None
    rto_state: Optional[str] = "Karnataka"
    manufacturer: Optional[str] = None
    chassis_manufacturer: Optional[str] = None
    body_manufacturer: Optional[str] = None
    chassis_number: Optional[str] = None
    vin: Optional[str] = None
    engine_number: Optional[str] = None
    body_code: Optional[str] = None
    seater_count: Optional[int] = None
    sleeper_berth_count: Optional[int] = 0
    fuel_type: Optional[str] = "Diesel"
    gross_weight_kg: Optional[float] = None
    payload_capacity_kg: Optional[float] = None
    dimensions: Optional[str] = None
    body_configuration: Optional[str] = None
    axle_count: Optional[int] = 2
    status: str = "Available"
    # Optional Insurance & Permit records created atomically
    insurance_provider: Optional[str] = None
    insurance_policy_number: Optional[str] = None
    insurance_type: Optional[str] = "Comprehensive"
    insurance_start_date: Optional[str] = None
    insurance_expiry_date: Optional[str] = None
    insurance_idv: Optional[float] = None
    permit_type: Optional[str] = None
    permit_number: Optional[str] = None
    permit_authority: Optional[str] = None
    permit_start_date: Optional[str] = None
    permit_expiry_date: Optional[str] = None
    permit_region: Optional[str] = None
    documents: List[Dict[str, Any]] = []


class VerticalReassignRequest(BaseModel):
    new_vertical: str  # bus | parcel | both
    reason: str


class BulkBatchCreate(BaseModel):
    operational_vertical: str = "bus"
    total_forms: int


class BulkFormSave(BaseModel):
    payload: Dict[str, Any]
    documents: List[Dict[str, Any]] = []


class ChecklistUpdate(BaseModel):
    operational_vertical: str
    vehicle_category: str
    required_doc_categories: List[str]
    rto_state: str = "Karnataka"


def _validate_vehicle_payload(p: Dict[str, Any]) -> List[str]:
    errs = []
    if not str(p.get("plate_number") or "").strip():
        errs.append("Vehicle registration number is required.")
    if not str(p.get("vehicle_category") or "").strip():
        errs.append("Vehicle category is required.")
    vert = p.get("operational_vertical", "bus")
    if vert == "bus":
        seaters = int(p.get("seater_count") or 0)
        berths = int(p.get("sleeper_berth_count") or 0)
        if seaters <= 0 and berths <= 0:
            errs.append("Bus must have seater_count > 0 or sleeper_berth_count > 0.")
    elif vert == "parcel":
        if not p.get("payload_capacity_kg") or float(p.get("payload_capacity_kg") or 0) <= 0:
            errs.append("Parcel vehicle must specify payload_capacity_kg > 0.")
    return errs


def _insert_vehicle_tx(cursor, org_id: str, user_name: str, data: Dict[str, Any]) -> str:
    plate = str(data["plate_number"]).strip().upper()
    dup = cursor.execute("SELECT id FROM buses WHERE UPPER(plate_number) = ?", (plate,)).fetchone()
    if dup:
        raise HTTPException(status_code=400, detail=f"Vehicle with registration '{plate}' already exists.")

    bus_id = f"VEH-{uuid.uuid4().hex[:6].upper()}"
    qr_code = f"MEBUS:VEHICLE:{bus_id}"
    now_str = datetime.now().isoformat()
    vert = data.get("operational_vertical", "bus")
    capacity = int(data.get("seater_count") or data.get("sleeper_berth_count") or data.get("payload_capacity_kg") or 0)

    cursor.execute(
        """
        INSERT INTO buses (
            id, organisation_id, plate_number, type, vehicle_category, operational_vertical,
            vehicle_usage, registration_date, rto_state, manufacturer, chassis_manufacturer,
            body_manufacturer, chassis_number, vin, engine_number, body_code,
            seater_count, sleeper_berth_count, fuel_type, gross_weight_kg, payload_capacity_kg,
            dimensions, body_configuration, axle_count, vehicle_qr_code,
            capacity, status, last_maintenance_date, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            bus_id, org_id, plate, data.get("type") or data.get("vehicle_category") or "Standard",
            data.get("vehicle_category") or "Passenger Bus", vert,
            data.get("vehicle_usage"), data.get("registration_date"), data.get("rto_state", "Karnataka"),
            data.get("manufacturer"), data.get("chassis_manufacturer"), data.get("body_manufacturer"),
            data.get("chassis_number"), data.get("vin"), data.get("engine_number"), data.get("body_code"),
            data.get("seater_count"), data.get("sleeper_berth_count", 0), data.get("fuel_type", "Diesel"),
            data.get("gross_weight_kg"), data.get("payload_capacity_kg"), data.get("dimensions"),
            data.get("body_configuration"), data.get("axle_count", 2), qr_code,
            capacity, data.get("status", "Available"), date.today().isoformat(), now_str,
        ),
    )

    cursor.execute(
        """
        INSERT INTO vehicle_vertical_assignments (organisation_id, bus_id, old_vertical, new_vertical, reason, authorized_by, timestamp)
        VALUES (?, ?, NULL, ?, 'Initial Vehicle Registration', ?, ?)
        """,
        (org_id, bus_id, vert, user_name, now_str),
    )

    if data.get("insurance_policy_number") and data.get("insurance_expiry_date"):
        ins_id = f"CMP-{uuid.uuid4().hex[:6].upper()}"
        cursor.execute(
            """
            INSERT INTO compliance_documents (id, organisation_id, bus_id, operational_vertical, doc_type, document_number, issued_date, expiry_date, status, notes, created_at)
            VALUES (?, ?, ?, ?, 'Insurance', ?, ?, ?, 'Valid', ?, ?)
            """,
            (
                ins_id, org_id, bus_id, vert,
                data["insurance_policy_number"],
                data.get("insurance_start_date") or date.today().isoformat(),
                data["insurance_expiry_date"],
                f"Provider: {data.get('insurance_provider', 'N/A')} · IDV: {data.get('insurance_idv', 'N/A')}",
                now_str,
            ),
        )

    if data.get("permit_number") and data.get("permit_expiry_date"):
        prm_id = f"CMP-{uuid.uuid4().hex[:6].upper()}"
        cursor.execute(
            """
            INSERT INTO compliance_documents (id, organisation_id, bus_id, operational_vertical, doc_type, document_number, issued_date, expiry_date, status, notes, created_at)
            VALUES (?, ?, ?, ?, 'Permit', ?, ?, ?, 'Valid', ?, ?)
            """,
            (
                prm_id, org_id, bus_id, vert,
                data["permit_number"],
                data.get("permit_start_date") or date.today().isoformat(),
                data["permit_expiry_date"],
                f"Type: {data.get('permit_type', 'N/A')} · Region: {data.get('permit_region', 'N/A')}",
                now_str,
            ),
        )

    for doc in data.get("documents", []):
        doc_id = f"VDOC-{uuid.uuid4().hex[:6].upper()}"
        cursor.execute(
            """
            INSERT INTO vehicle_documents (
                id, organisation_id, bus_id, operational_vertical, doc_category, file_name, file_size,
                extracted_reg_number, extracted_doc_number, extracted_expiry_date, extracted_fields_json,
                validation_status, mismatch_details, verification_status, uploaded_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                doc_id, org_id, bus_id, vert,
                doc.get("doc_category") or doc.get("detected_category") or "Other",
                doc.get("file_name", "document"),
                int(doc.get("file_size", 0)),
                doc.get("extracted_reg_number"),
                doc.get("extracted_doc_number"),
                doc.get("extracted_expiry_date"),
                json.dumps(doc),
                doc.get("validation_status", "Pending Review"),
                doc.get("mismatch_details"),
                doc.get("verification_status", "Pending Human Confirmation"),
                user_name,
                now_str,
            ),
        )

    return bus_id


@router.get("")
def list_vehicles(
    vertical: Optional[str] = Query(None),
    user: AuthUser = Depends(get_current_user),
):
    conn = get_db_connection()
    try:
        if vertical and vertical in ("bus", "parcel"):
            rows = conn.execute(
                "SELECT * FROM buses WHERE organisation_id = ? AND (operational_vertical = ? OR operational_vertical = 'both') ORDER BY created_at DESC",
                (user.organisation_id, vertical),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM buses WHERE organisation_id = ? ORDER BY created_at DESC",
                (user.organisation_id,),
            ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.post("/register")
def register_detailed_vehicle(
    payload: DetailedVehicleRegister,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    data = payload.model_dump()
    errs = _validate_vehicle_payload(data)
    if errs:
        raise HTTPException(status_code=400, detail=" ".join(errs))

    conn = get_db_connection()
    try:
        with immediate_transaction(conn) as cursor:
            bus_id = _insert_vehicle_tx(cursor, user.organisation_id, user.name, data)
        row = conn.execute("SELECT * FROM buses WHERE id = ?", (bus_id,)).fetchone()
        return dict(row)
    finally:
        conn.close()


@router.post("/documents/validate")
async def validate_vehicle_document_upload(
    file: UploadFile = File(...),
    expected_reg_number: str = Form(""),
    expected_category: str = Form("Other"),
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    content = await file.read()
    try:
        return analyze_vehicle_document(
            filename=file.filename or "",
            content=content,
            expected_reg_number=expected_reg_number,
            expected_category=expected_category,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/checklists/config")
def get_document_checklists(
    vertical: Optional[str] = None,
    user: AuthUser = Depends(get_current_user),
):
    conn = get_db_connection()
    try:
        if vertical:
            rows = conn.execute(
                "SELECT * FROM document_checklist_configs WHERE organisation_id = ? AND operational_vertical = ?",
                (user.organisation_id, vertical),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM document_checklist_configs WHERE organisation_id = ?",
                (user.organisation_id,),
            ).fetchall()
        items = []
        for r in rows:
            d = dict(r)
            d["required_doc_categories"] = json.loads(d["required_doc_categories"])
            items.append(d)
        if not items:
            # Default configurable baseline suggestions (not hardcoded legal mandate)
            return [
                {
                    "id": "DEFAULT-BUS",
                    "operational_vertical": "bus",
                    "vehicle_category": "Passenger Bus",
                    "required_doc_categories": ["Registration Certificate (RC)", "Fitness Certificate (FC)", "Permit documentation", "Insurance certificate", "Pollution Under Control certificate (PUC)"],
                    "rto_state": "Karnataka",
                },
                {
                    "id": "DEFAULT-PARCEL",
                    "operational_vertical": "parcel",
                    "vehicle_category": "Commercial Truck",
                    "required_doc_categories": ["Registration Certificate (RC)", "Fitness Certificate (FC)", "Goods Permit", "Insurance certificate", "Pollution Under Control certificate (PUC)"],
                    "rto_state": "Karnataka",
                },
            ]
        return items
    finally:
        conn.close()


@router.put("/checklists/config")
def save_document_checklist(
    payload: ChecklistUpdate,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner")),
):
    cfg_id = f"CHK-{user.organisation_id}-{payload.operational_vertical}-{payload.vehicle_category}".replace(" ", "_")
    now_str = datetime.now().isoformat()
    conn = get_db_connection()
    try:
        with immediate_transaction(conn) as cursor:
            cursor.execute(
                """
                INSERT INTO document_checklist_configs (id, organisation_id, operational_vertical, vehicle_category, required_doc_categories, rto_state, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    required_doc_categories = excluded.required_doc_categories,
                    rto_state = excluded.rto_state,
                    updated_at = excluded.updated_at
                """,
                (cfg_id, user.organisation_id, payload.operational_vertical, payload.vehicle_category, json.dumps(payload.required_doc_categories), payload.rto_state, now_str),
            )
        return {"id": cfg_id, "status": "saved"}
    finally:
        conn.close()


@router.post("/batches")
def create_bulk_registration_batch(
    payload: BulkBatchCreate,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    if payload.total_forms < 1 or payload.total_forms > 50:
        raise HTTPException(status_code=400, detail="Batch size must be between 1 and 50 vehicles.")
    batch_id = f"VBAT-{uuid.uuid4().hex[:6].upper()}"
    now_str = datetime.now().isoformat()
    conn = get_db_connection()
    try:
        with immediate_transaction(conn) as cursor:
            cursor.execute(
                """
                INSERT INTO vehicle_registration_batches (id, organisation_id, operational_vertical, total_forms, status, created_by, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'Draft', ?, ?, ?)
                """,
                (batch_id, user.organisation_id, payload.operational_vertical, payload.total_forms, user.name, now_str, now_str),
            )
            for idx in range(1, payload.total_forms + 1):
                form_id = f"VFRM-{uuid.uuid4().hex[:6].upper()}"
                default_payload = {
                    "operational_vertical": payload.operational_vertical,
                    "vehicle_category": "AC seater" if payload.operational_vertical == "bus" else "Light commercial vehicle",
                    "seater_count": 40 if payload.operational_vertical == "bus" else None,
                    "payload_capacity_kg": 1500 if payload.operational_vertical == "parcel" else None,
                    "fuel_type": "Diesel",
                    "rto_state": "Karnataka",
                }
                cursor.execute(
                    """
                    INSERT INTO vehicle_registration_forms (id, batch_id, organisation_id, form_number, plate_number, payload_json, documents_json, validation_status, completion_status, errors_json, updated_at)
                    VALUES (?, ?, ?, ?, NULL, ?, '[]', 'Not Started', 'Not Started', '[]', ?)
                    """,
                    (form_id, batch_id, user.organisation_id, idx, json.dumps(default_payload), now_str),
                )
        return _load_batch_detail(batch_id, user.organisation_id)
    finally:
        conn.close()


@router.get("/batches")
def list_bulk_batches(user: AuthUser = Depends(get_current_user)):
    conn = get_db_connection()
    try:
        rows = conn.execute(
            "SELECT * FROM vehicle_registration_batches WHERE organisation_id = ? ORDER BY created_at DESC",
            (user.organisation_id,),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@router.get("/batches/{batch_id}")
def get_bulk_batch(batch_id: str, user: AuthUser = Depends(get_current_user)):
    return _load_batch_detail(batch_id, user.organisation_id)


def _load_batch_detail(batch_id: str, org_id: str) -> dict:
    conn = get_db_connection()
    try:
        batch = conn.execute(
            "SELECT * FROM vehicle_registration_batches WHERE id = ? AND organisation_id = ?",
            (batch_id, org_id),
        ).fetchone()
        if not batch:
            raise HTTPException(status_code=404, detail="Batch not found")
        forms = conn.execute(
            "SELECT * FROM vehicle_registration_forms WHERE batch_id = ? ORDER BY form_number ASC",
            (batch_id,),
        ).fetchall()
        parsed_forms = []
        for f in forms:
            d = dict(f)
            d["payload"] = json.loads(d.pop("payload_json"))
            d["documents"] = json.loads(d.pop("documents_json"))
            d["errors"] = json.loads(d.pop("errors_json"))
            parsed_forms.append(d)
        return {"batch": dict(batch), "forms": parsed_forms}
    finally:
        conn.close()


@router.put("/batches/{batch_id}/forms/{form_number}")
def save_bulk_form(
    batch_id: str,
    form_number: int,
    body: BulkFormSave,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    now_str = datetime.now().isoformat()
    conn = get_db_connection()
    try:
        form = conn.execute(
            "SELECT * FROM vehicle_registration_forms WHERE batch_id = ? AND form_number = ? AND organisation_id = ?",
            (batch_id, form_number, user.organisation_id),
        ).fetchone()
        if not form:
            raise HTTPException(status_code=404, detail="Form not found in batch")

        errs = _validate_vehicle_payload(body.payload)
        doc_errors = []
        for d in body.documents:
            if d.get("validation_status") in ("Mismatch", "Expired"):
                doc_errors.append(f"{d.get('file_name')}: {d.get('mismatch_details') or d.get('validation_status')}")

        all_errs = errs + doc_errors
        val_status = "Needs Correction" if all_errs else "Valid"
        comp_status = "Needs Correction" if all_errs else "Completed"
        plate = str(body.payload.get("plate_number") or "").strip().upper() or None

        with immediate_transaction(conn) as cursor:
            cursor.execute(
                """
                UPDATE vehicle_registration_forms
                SET plate_number = ?, payload_json = ?, documents_json = ?,
                    validation_status = ?, completion_status = ?, errors_json = ?, updated_at = ?
                WHERE id = ?
                """,
                (plate, json.dumps(body.payload), json.dumps(body.documents), val_status, comp_status, json.dumps(all_errs), now_str, form["id"]),
            )
            cursor.execute("UPDATE vehicle_registration_batches SET updated_at = ? WHERE id = ?", (now_str, batch_id))
        return _load_batch_detail(batch_id, user.organisation_id)
    finally:
        conn.close()


@router.post("/batches/{batch_id}/submit")
def submit_bulk_batch(
    batch_id: str,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    detail = _load_batch_detail(batch_id, user.organisation_id)
    forms = detail["forms"]
    now_str = datetime.now().isoformat()

    report_errors = []
    seen_plates = set()
    conn = get_db_connection()
    try:
        # Pre-check every form before creating records
        for f in forms:
            p = f["payload"]
            plate = str(p.get("plate_number") or "").strip().upper()
            errs = _validate_vehicle_payload(p)
            if plate:
                if plate in seen_plates:
                    errs.append(f"Duplicate registration '{plate}' inside this batch.")
                seen_plates.add(plate)
                dup = conn.execute("SELECT id FROM buses WHERE UPPER(plate_number) = ?", (plate,)).fetchone()
                if dup:
                    errs.append(f"Vehicle '{plate}' already exists in database.")
            for d in f["documents"]:
                if d.get("validation_status") in ("Mismatch", "Expired"):
                    errs.append(f"{d.get('file_name')}: {d.get('mismatch_details') or d.get('validation_status')}")

            if errs:
                report_errors.append({
                    "form_number": f["form_number"],
                    "plate_number": plate or "Unassigned",
                    "errors": errs,
                })

        if report_errors:
            return {
                "submitted": False,
                "status": "Validation Failed",
                "created_count": 0,
                "form_errors": report_errors,
            }

        created_ids = []
        with immediate_transaction(conn) as cursor:
            for f in forms:
                p = dict(f["payload"])
                p["documents"] = f["documents"]
                bus_id = _insert_vehicle_tx(cursor, user.organisation_id, user.name, p)
                created_ids.append(bus_id)
                cursor.execute(
                    "UPDATE vehicle_registration_forms SET created_bus_id = ?, completion_status = 'Submitted', updated_at = ? WHERE id = ?",
                    (bus_id, now_str, f["id"]),
                )
            cursor.execute(
                "UPDATE vehicle_registration_batches SET status = 'Submitted', updated_at = ? WHERE id = ?",
                (now_str, batch_id),
            )

        return {
            "submitted": True,
            "status": "Submitted",
            "created_count": len(created_ids),
            "created_bus_ids": created_ids,
            "form_errors": [],
        }
    finally:
        conn.close()


@router.get("/{bus_id}")
def get_vehicle_detail(bus_id: str, user: AuthUser = Depends(get_current_user)):
    conn = get_db_connection()
    try:
        bus = conn.execute(
            "SELECT * FROM buses WHERE id = ? AND organisation_id = ?",
            (bus_id, user.organisation_id),
        ).fetchone()
        if not bus:
            raise HTTPException(status_code=404, detail="Vehicle not found")
        docs = conn.execute(
            "SELECT * FROM vehicle_documents WHERE bus_id = ? ORDER BY created_at DESC",
            (bus_id,),
        ).fetchall()
        history = conn.execute(
            "SELECT * FROM vehicle_vertical_assignments WHERE bus_id = ? ORDER BY id DESC",
            (bus_id,),
        ).fetchall()
        return {
            "vehicle": dict(bus),
            "documents": [dict(d) for d in docs],
            "vertical_history": [dict(h) for h in history],
        }
    finally:
        conn.close()


@router.get("/{bus_id}/qr")
def get_vehicle_qr(bus_id: str, user: AuthUser = Depends(get_current_user)):
    conn = get_db_connection()
    try:
        bus = conn.execute(
            "SELECT id, plate_number, vehicle_qr_code FROM buses WHERE id = ? AND organisation_id = ?",
            (bus_id, user.organisation_id),
        ).fetchone()
        if not bus:
            raise HTTPException(status_code=404, detail="Vehicle not found")
        qr_code = bus["vehicle_qr_code"] or f"MEBUS:VEHICLE:{bus['id']}"
        return {
            "bus_id": bus["id"],
            "plate_number": bus["plate_number"],
            "qr_payload": qr_code,
            "svg": generate_qr_svg(qr_code),
        }
    finally:
        conn.close()


@router.post("/{bus_id}/assign-vertical")
def assign_vehicle_vertical(
    bus_id: str,
    payload: VerticalReassignRequest,
    user: AuthUser = Depends(require_roles("Super Admin", "Company Owner", "Office Staff")),
):
    if payload.new_vertical not in ("bus", "parcel", "both"):
        raise HTTPException(status_code=400, detail="Vertical must be 'bus', 'parcel', or 'both'.")
    now_str = datetime.now().isoformat()
    conn = get_db_connection()
    try:
        bus = conn.execute(
            "SELECT * FROM buses WHERE id = ? AND organisation_id = ?",
            (bus_id, user.organisation_id),
        ).fetchone()
        if not bus:
            raise HTTPException(status_code=404, detail="Vehicle not found")
        with immediate_transaction(conn) as cursor:
            cursor.execute("UPDATE buses SET operational_vertical = ? WHERE id = ?", (payload.new_vertical, bus_id))
            cursor.execute(
                """
                INSERT INTO vehicle_vertical_assignments (organisation_id, bus_id, old_vertical, new_vertical, reason, authorized_by, timestamp)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (user.organisation_id, bus_id, bus["operational_vertical"], payload.new_vertical, payload.reason, user.name, now_str),
            )
        return {"bus_id": bus_id, "operational_vertical": payload.new_vertical}
    finally:
        conn.close()
