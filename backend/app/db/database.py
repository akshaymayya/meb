import sqlite3
import os
import hashlib
from datetime import datetime, date, timedelta
from contextlib import contextmanager

try:
    from ..core.config import settings
    DB_FILE = settings.DATABASE_PATH
    BUSY_TIMEOUT_MS = settings.SQLITE_BUSY_TIMEOUT_MS
except Exception:
    DB_FILE = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "mefleet.db")
    BUSY_TIMEOUT_MS = 5000


def _hash_pw(password: str) -> str:
    return hashlib.sha256(f"mebus-salt:{password}".encode("utf-8")).hexdigest()


def get_db_connection() -> sqlite3.Connection:
    """
    Returns a SQLite connection configured for high-concurrency enterprise use:
    - Dict-like row access (sqlite3.Row)
    - Foreign keys enforced
    - Write-Ahead Logging (WAL) enabled for concurrent reads while writing
    - Busy timeout set to 5000ms to eliminate 'database is locked' errors
    """
    conn = sqlite3.connect(DB_FILE, check_same_thread=False, timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute(f"PRAGMA busy_timeout = {BUSY_TIMEOUT_MS};")
    return conn


@contextmanager
def immediate_transaction(conn: sqlite3.Connection):
    """
    Context manager for SQLite immediate transactions (BEGIN IMMEDIATE).
    Acquires an immediate reserved write lock to prevent TOCTOU race conditions
    during dispatch, assignment, stock transfer, and status updates.
    """
    cursor = conn.cursor()
    cursor.execute("BEGIN IMMEDIATE;")
    try:
        yield cursor
        conn.commit()
    except Exception:
        conn.rollback()
        raise


def _ensure_column(cursor: sqlite3.Cursor, table: str, column: str, definition: str) -> None:
    cols = {row[1] for row in cursor.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in cols:
        cursor.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def init_db():
    """Initializes database schema, runs safe additive migrations, and populates seed data if empty."""
    conn = get_db_connection()
    cursor = conn.cursor()

    # 1. Core Legacy + Multi-Tenant Schema
    cursor.executescript("""
    CREATE TABLE IF NOT EXISTS organisations (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        code TEXT NOT NULL UNIQUE,
        headquarters_city TEXT NOT NULL,
        is_demo INTEGER DEFAULT 1,
        created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS branches (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL,
        name TEXT NOT NULL,
        city TEXT NOT NULL,
        branch_type TEXT NOT NULL DEFAULT 'Branch',
        address TEXT,
        contact_phone TEXT,
        handles_parcels INTEGER DEFAULT 0,
        has_workshop INTEGER DEFAULT 0,
        is_active INTEGER DEFAULT 1,
        created_at TEXT NOT NULL,
        FOREIGN KEY(organisation_id) REFERENCES organisations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS organisation_service_configs (
        organisation_id TEXT PRIMARY KEY,
        parcel_enabled INTEGER NOT NULL DEFAULT 0,
        parcel_service_type TEXT,
        parcel_branch_ids TEXT DEFAULT '[]',
        branch_to_branch_enabled INTEGER DEFAULT 1,
        doorstep_enabled INTEGER DEFAULT 0,
        qr_scanning_practice TEXT,
        track_every_transfer INTEGER DEFAULT 1,
        responsible_department TEXT,
        onboarding_completed INTEGER DEFAULT 0,
        updated_by TEXT,
        updated_at TEXT NOT NULL,
        FOREIGN KEY(organisation_id) REFERENCES organisations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL,
        branch_id TEXT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        role TEXT NOT NULL CHECK(role IN ('Super Admin', 'Company Owner', 'Office Staff', 'Ground Staff')),
        password_hash TEXT NOT NULL,
        is_active INTEGER DEFAULT 1,
        created_at TEXT NOT NULL,
        FOREIGN KEY(organisation_id) REFERENCES organisations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS buses (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL DEFAULT 'ORG-001',
        plate_number TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL,
        vehicle_category TEXT NOT NULL DEFAULT 'Passenger Bus',
        capacity INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'Available' CHECK(status IN ('Available', 'On Route', 'Maintenance')),
        assigned_route TEXT,
        assigned_date TEXT,
        assigned_driver_id TEXT,
        assigned_helper_ids TEXT,
        last_maintenance_date TEXT,
        created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS employees (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL DEFAULT 'ORG-001',
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('Driver', 'Helper')),
        phone TEXT NOT NULL,
        email TEXT,
        licence_number TEXT,
        licence_type TEXT DEFAULT 'Heavy Commercial Vehicle (HCV)',
        licence_expiry TEXT,
        is_licence_verified INTEGER DEFAULT 1,
        current_location TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Available' CHECK(status IN ('Available', 'Assigned', 'En Route', 'On Duty', 'Resting', 'On Leave', 'Unavailable')),
        joined_date TEXT NOT NULL,
        total_duty_hours REAL DEFAULT 0.0,
        max_daily_duty_hours REAL DEFAULT 10.0,
        min_rest_hours REAL DEFAULT 8.0,
        last_trip_completed_at TEXT,
        rest_ends_at TEXT,
        company_id TEXT DEFAULT 'CMP-001',
        created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS trip_assignments (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL DEFAULT 'ORG-001',
        company_id TEXT DEFAULT 'CMP-001',
        bus_id TEXT NOT NULL,
        route_source TEXT NOT NULL,
        route_destination TEXT NOT NULL,
        travel_date TEXT NOT NULL,
        departure_time TEXT NOT NULL,
        driver_id TEXT NOT NULL,
        helper_ids TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Scheduled' CHECK(status IN ('Scheduled', 'En Route', 'Completed', 'Cancelled')),
        verified_departure_at TEXT,
        verified_arrival_at TEXT,
        verified_by TEXT,
        notes TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY(driver_id) REFERENCES employees(id),
        FOREIGN KEY(bus_id) REFERENCES buses(id)
    );

    CREATE TABLE IF NOT EXISTS employee_locations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        employee_id TEXT NOT NULL,
        old_location TEXT,
        new_location TEXT NOT NULL,
        reason TEXT NOT NULL,
        trip_id TEXT,
        updated_by TEXT DEFAULT 'System',
        timestamp TEXT NOT NULL,
        FOREIGN KEY(employee_id) REFERENCES employees(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS employee_trip_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        employee_id TEXT NOT NULL,
        trip_id TEXT NOT NULL,
        role TEXT NOT NULL,
        route TEXT NOT NULL,
        departure_time TEXT,
        arrival_time TEXT,
        duty_hours REAL DEFAULT 0.0,
        status TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        FOREIGN KEY(employee_id) REFERENCES employees(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        organisation_id TEXT NOT NULL DEFAULT 'ORG-001',
        timestamp TEXT NOT NULL,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        user_role TEXT DEFAULT 'Management Staff',
        details TEXT NOT NULL,
        company_id TEXT DEFAULT 'CMP-001'
    );

    -- 2. Shared Services: Compliance, Maintenance, Inventory, Workflow
    CREATE TABLE IF NOT EXISTS compliance_documents (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL,
        bus_id TEXT NOT NULL,
        doc_type TEXT NOT NULL CHECK(doc_type IN ('Fitness Certificate', 'Permit', 'Insurance', 'PUC', 'Road Tax')),
        document_number TEXT NOT NULL,
        issued_date TEXT NOT NULL,
        expiry_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Valid',
        notes TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY(bus_id) REFERENCES buses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS maintenance_records (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL,
        bus_id TEXT NOT NULL,
        branch_id TEXT,
        service_type TEXT NOT NULL,
        description TEXT NOT NULL,
        cost REAL DEFAULT 0.0,
        status TEXT NOT NULL DEFAULT 'Scheduled' CHECK(status IN ('Scheduled', 'In Progress', 'Completed')),
        scheduled_date TEXT NOT NULL,
        completed_date TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY(bus_id) REFERENCES buses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS spare_parts (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL,
        sku TEXT NOT NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        unit TEXT NOT NULL DEFAULT 'pcs',
        reorder_level INTEGER NOT NULL DEFAULT 3,
        created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS branch_stock (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        organisation_id TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        part_id TEXT NOT NULL,
        quantity INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        UNIQUE(branch_id, part_id),
        FOREIGN KEY(part_id) REFERENCES spare_parts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS stock_transfers (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL,
        part_id TEXT NOT NULL,
        from_branch_id TEXT NOT NULL,
        to_branch_id TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'Requested' CHECK(status IN ('Requested', 'In Transit', 'Received', 'Cancelled')),
        requested_by TEXT NOT NULL,
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY(part_id) REFERENCES spare_parts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS operational_tasks (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL,
        workspace TEXT NOT NULL DEFAULT 'transport' CHECK(workspace IN ('transport', 'parcel', 'shared')),
        title TEXT NOT NULL,
        description TEXT,
        category TEXT NOT NULL DEFAULT 'Operations',
        priority TEXT NOT NULL DEFAULT 'Medium' CHECK(priority IN ('Low', 'Medium', 'High', 'Critical')),
        status TEXT NOT NULL DEFAULT 'Open' CHECK(status IN ('Open', 'In Progress', 'Pending Approval', 'Resolved')),
        assigned_to TEXT,
        due_date TEXT,
        related_entity_type TEXT,
        related_entity_id TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL
    );

    -- 3. Transport Bookings & Reconciliation (Adapter / Demo Contract)
    CREATE TABLE IF NOT EXISTS ticketing_integrations (
        organisation_id TEXT PRIMARY KEY,
        provider_name TEXT NOT NULL DEFAULT 'Bitla',
        api_base_url TEXT,
        api_key_configured INTEGER NOT NULL DEFAULT 0,
        is_configured INTEGER NOT NULL DEFAULT 0,
        connection_status TEXT NOT NULL DEFAULT 'Not Configured',
        last_sync_at TEXT,
        last_error_category TEXT,
        last_error_message TEXT,
        updated_at TEXT NOT NULL,
        FOREIGN KEY(organisation_id) REFERENCES organisations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS booking_import_batches (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL,
        import_source TEXT NOT NULL,
        provider TEXT NOT NULL,
        source_file_ref TEXT,
        status TEXT NOT NULL,
        total_rows INTEGER NOT NULL DEFAULT 0,
        received_count INTEGER NOT NULL DEFAULT 0,
        imported_count INTEGER NOT NULL DEFAULT 0,
        updated_count INTEGER NOT NULL DEFAULT 0,
        skipped_duplicates INTEGER NOT NULL DEFAULT 0,
        invalid_count INTEGER NOT NULL DEFAULT 0,
        needs_review_count INTEGER NOT NULL DEFAULT 0,
        error_summary TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS booking_records (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL,
        provider TEXT NOT NULL DEFAULT 'Bitla Adapter (Demo)',
        external_pnr TEXT NOT NULL,
        external_record_id TEXT,
        route_name TEXT NOT NULL,
        booking_date TEXT,
        travel_date TEXT NOT NULL,
        seats_booked INTEGER NOT NULL,
        seat_numbers TEXT,
        gross_amount REAL NOT NULL,
        booking_status TEXT NOT NULL DEFAULT 'Confirmed',
        payment_ref TEXT,
        channel TEXT NOT NULL DEFAULT 'redBus',
        import_source TEXT NOT NULL DEFAULT 'Manual Entry',
        import_batch_id TEXT,
        source_file_ref TEXT,
        sync_status TEXT NOT NULL DEFAULT 'Synced',
        is_manually_corrected INTEGER DEFAULT 0,
        is_demo INTEGER DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS reconciliation_records (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        period_label TEXT NOT NULL,
        route_name TEXT NOT NULL,
        expected_amount REAL NOT NULL,
        received_amount REAL NOT NULL,
        variance_amount REAL NOT NULL,
        status TEXT NOT NULL DEFAULT 'Matched' CHECK(status IN ('Matched', 'Discrepancy Flagged', 'Under Review', 'Approved')),
        reviewer_notes TEXT,
        reviewed_by TEXT,
        is_demo INTEGER DEFAULT 1,
        created_at TEXT NOT NULL
    );

    -- 4. Parcel Operations Domain (Strictly separated from Spare Parts Inventory)
    CREATE TABLE IF NOT EXISTS parcels (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL,
        tracking_code TEXT NOT NULL UNIQUE,
        qr_payload TEXT NOT NULL,
        sender_name TEXT NOT NULL,
        sender_phone TEXT NOT NULL,
        receiver_name TEXT NOT NULL,
        receiver_phone TEXT NOT NULL,
        origin_branch_id TEXT NOT NULL,
        destination_branch_id TEXT NOT NULL,
        current_branch_id TEXT,
        assigned_bus_id TEXT,
        category TEXT NOT NULL DEFAULT 'General',
        weight_kg REAL NOT NULL DEFAULT 1.0,
        handling_instructions TEXT,
        status TEXT NOT NULL DEFAULT 'Registered' CHECK(status IN ('Registered', 'Awaiting Loading', 'Loaded', 'In Transit', 'Unloaded', 'Branch Transfer', 'Out for Delivery', 'Delivered', 'Exception')),
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS parcel_scan_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        organisation_id TEXT NOT NULL,
        parcel_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        branch_id TEXT,
        bus_id TEXT,
        scanned_by TEXT NOT NULL,
        notes TEXT,
        timestamp TEXT NOT NULL,
        FOREIGN KEY(parcel_id) REFERENCES parcels(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS parcel_exceptions (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL,
        parcel_id TEXT NOT NULL,
        exception_type TEXT NOT NULL,
        description TEXT NOT NULL,
        owner TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Open' CHECK(status IN ('Open', 'Investigating', 'Resolved')),
        resolution_notes TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY(parcel_id) REFERENCES parcels(id) ON DELETE CASCADE
    );

    -- 5. Vehicle Documents, Vertical Assignment History & Bulk Onboarding
    CREATE TABLE IF NOT EXISTS vehicle_documents (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL,
        bus_id TEXT NOT NULL,
        operational_vertical TEXT NOT NULL DEFAULT 'bus',
        doc_category TEXT NOT NULL,
        file_name TEXT NOT NULL,
        file_size INTEGER NOT NULL DEFAULT 0,
        extracted_reg_number TEXT,
        extracted_doc_number TEXT,
        extracted_expiry_date TEXT,
        extracted_fields_json TEXT,
        validation_status TEXT NOT NULL DEFAULT 'Pending Review',
        mismatch_details TEXT,
        verification_status TEXT NOT NULL DEFAULT 'Unverified',
        uploaded_by TEXT NOT NULL,
        created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vehicle_vertical_assignments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        organisation_id TEXT NOT NULL,
        bus_id TEXT NOT NULL,
        old_vertical TEXT,
        new_vertical TEXT NOT NULL,
        reason TEXT NOT NULL,
        authorized_by TEXT NOT NULL,
        timestamp TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vehicle_registration_batches (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL,
        operational_vertical TEXT NOT NULL DEFAULT 'bus',
        total_forms INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'Draft',
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vehicle_registration_forms (
        id TEXT PRIMARY KEY,
        batch_id TEXT NOT NULL,
        organisation_id TEXT NOT NULL,
        form_number INTEGER NOT NULL,
        plate_number TEXT,
        payload_json TEXT NOT NULL,
        documents_json TEXT NOT NULL DEFAULT '[]',
        validation_status TEXT NOT NULL DEFAULT 'Not Started',
        completion_status TEXT NOT NULL DEFAULT 'Not Started',
        errors_json TEXT NOT NULL DEFAULT '[]',
        created_bus_id TEXT,
        updated_at TEXT NOT NULL,
        FOREIGN KEY(batch_id) REFERENCES vehicle_registration_batches(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS document_checklist_configs (
        id TEXT PRIMARY KEY,
        organisation_id TEXT NOT NULL,
        operational_vertical TEXT NOT NULL,
        vehicle_category TEXT NOT NULL,
        required_doc_categories TEXT NOT NULL,
        rto_state TEXT DEFAULT 'Karnataka',
        updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        organisation_id TEXT NOT NULL,
        part_id TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        movement_type TEXT NOT NULL,
        quantity_delta INTEGER NOT NULL,
        reference_id TEXT,
        performed_by TEXT NOT NULL,
        notes TEXT,
        timestamp TEXT NOT NULL
    );
    """)

    # Safe additive column migrations for pre-existing databases
    _ensure_column(cursor, "buses", "organisation_id", "TEXT NOT NULL DEFAULT 'ORG-001'")
    _ensure_column(cursor, "buses", "vehicle_category", "TEXT NOT NULL DEFAULT 'Passenger Bus'")
    _ensure_column(cursor, "buses", "operational_vertical", "TEXT NOT NULL DEFAULT 'bus'")
    _ensure_column(cursor, "buses", "vehicle_usage", "TEXT DEFAULT 'Intercity Stage Carriage'")
    _ensure_column(cursor, "buses", "registration_date", "TEXT")
    _ensure_column(cursor, "buses", "rto_state", "TEXT DEFAULT 'Karnataka'")
    _ensure_column(cursor, "buses", "manufacturer", "TEXT")
    _ensure_column(cursor, "buses", "chassis_manufacturer", "TEXT")
    _ensure_column(cursor, "buses", "body_manufacturer", "TEXT")
    _ensure_column(cursor, "buses", "chassis_number", "TEXT")
    _ensure_column(cursor, "buses", "vin", "TEXT")
    _ensure_column(cursor, "buses", "engine_number", "TEXT")
    _ensure_column(cursor, "buses", "body_code", "TEXT")
    _ensure_column(cursor, "buses", "seater_count", "INTEGER")
    _ensure_column(cursor, "buses", "sleeper_berth_count", "INTEGER DEFAULT 0")
    _ensure_column(cursor, "buses", "fuel_type", "TEXT DEFAULT 'Diesel'")
    _ensure_column(cursor, "buses", "gross_weight_kg", "REAL")
    _ensure_column(cursor, "buses", "payload_capacity_kg", "REAL")
    _ensure_column(cursor, "buses", "dimensions", "TEXT")
    _ensure_column(cursor, "buses", "body_configuration", "TEXT")
    _ensure_column(cursor, "buses", "axle_count", "INTEGER DEFAULT 2")
    _ensure_column(cursor, "buses", "vehicle_qr_code", "TEXT")

    _ensure_column(cursor, "compliance_documents", "operational_vertical", "TEXT NOT NULL DEFAULT 'bus'")
    _ensure_column(cursor, "maintenance_records", "operational_vertical", "TEXT NOT NULL DEFAULT 'bus'")
    _ensure_column(cursor, "spare_parts", "operational_vertical", "TEXT NOT NULL DEFAULT 'bus'")
    _ensure_column(cursor, "spare_parts", "manufacturer", "TEXT DEFAULT 'Ashok Leyland'")
    _ensure_column(cursor, "spare_parts", "part_number", "TEXT")
    _ensure_column(cursor, "spare_parts", "description", "TEXT")
    _ensure_column(cursor, "spare_parts", "compatible_models", "TEXT")
    _ensure_column(cursor, "employees", "operational_vertical", "TEXT NOT NULL DEFAULT 'bus'")
    _ensure_column(cursor, "employees", "organisation_id", "TEXT NOT NULL DEFAULT 'ORG-001'")
    _ensure_column(cursor, "trip_assignments", "organisation_id", "TEXT NOT NULL DEFAULT 'ORG-001'")
    _ensure_column(cursor, "audit_logs", "organisation_id", "TEXT NOT NULL DEFAULT 'ORG-001'")
    _ensure_column(cursor, "booking_records", "external_record_id", "TEXT")
    _ensure_column(cursor, "booking_records", "booking_date", "TEXT")
    _ensure_column(cursor, "booking_records", "seat_numbers", "TEXT")
    _ensure_column(cursor, "booking_records", "booking_status", "TEXT NOT NULL DEFAULT 'Confirmed'")
    _ensure_column(cursor, "booking_records", "payment_ref", "TEXT")
    _ensure_column(cursor, "booking_records", "import_source", "TEXT NOT NULL DEFAULT 'Manual Entry'")
    _ensure_column(cursor, "booking_records", "import_batch_id", "TEXT")
    _ensure_column(cursor, "booking_records", "source_file_ref", "TEXT")
    _ensure_column(cursor, "booking_records", "is_manually_corrected", "INTEGER DEFAULT 0")
    _ensure_column(cursor, "booking_records", "updated_at", "TEXT")
    cursor.execute("""
        CREATE UNIQUE INDEX IF NOT EXISTS idx_booking_org_provider_pnr
        ON booking_records(organisation_id, LOWER(provider), LOWER(external_pnr))
    """)

    now_str = datetime.now().isoformat()

    # Seed organisations
    cursor.execute("SELECT COUNT(*) FROM organisations")
    if cursor.fetchone()[0] == 0:
        cursor.executemany(
            "INSERT INTO organisations (id, name, code, headquarters_city, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            [
                ("ORG-001", "Sugama Demo Transport", "SUGAMA-DEMO", "Bangalore", 1, now_str),
                ("ORG-002", "Coastal Express Demo", "COASTAL-DEMO", "Mysore", 1, now_str),
            ],
        )

    # Seed service activation configs (parcel_enabled = 0 by default!)
    cursor.execute("SELECT COUNT(*) FROM organisation_service_configs")
    if cursor.fetchone()[0] == 0:
        cursor.executemany(
            "INSERT INTO organisation_service_configs (organisation_id, parcel_enabled, updated_at) VALUES (?, ?, ?)",
            [
                ("ORG-001", 0, now_str),
                ("ORG-002", 0, now_str),
            ],
        )

    # Seed branches
    cursor.execute("SELECT COUNT(*) FROM branches")
    if cursor.fetchone()[0] == 0:
        cursor.executemany(
            """INSERT INTO branches (id, organisation_id, name, city, branch_type, address, contact_phone, handles_parcels, has_workshop, is_active, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            [
                ("BR-001", "ORG-001", "Bangalore HQ", "Bangalore", "Head Office", "Kalasipalyam Main Road", "+91 9988776655", 1, 1, 1, now_str),
                ("BR-002", "ORG-001", "Mangaluru Workshop", "Mangalore", "Branch", "PVS Circle", "+91 9988776644", 1, 1, 1, now_str),
                ("BR-003", "ORG-001", "Kundapura Depot", "Kundapura", "Branch", "NH-66 Shastri Circle", "+91 9988776633", 1, 1, 1, now_str),
                ("BR-004", "ORG-001", "Udupi Hub", "Udupi", "Booking Point", "Service Bus Stand", "+91 9988776622", 1, 0, 1, now_str),
                ("BR-101", "ORG-002", "Mysuru Central", "Mysore", "Head Office", "Suburban Bus Stand", "+91 9811223344", 0, 1, 1, now_str),
            ],
        )

    # Seed demo RBAC users
    cursor.execute("SELECT COUNT(*) FROM users")
    if cursor.fetchone()[0] == 0:
        demo_pw = _hash_pw("demo123")
        cursor.executemany(
            "INSERT INTO users (id, organisation_id, branch_id, name, email, role, password_hash, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)",
            [
                ("USR-OWNER", "ORG-001", "BR-001", "Aravind Kamath", "owner@sugamademo.in", "Company Owner", demo_pw, now_str),
                ("USR-OFFICE", "ORG-001", "BR-001", "Deepak Rao", "office@sugamademo.in", "Office Staff", demo_pw, now_str),
                ("USR-GROUND", "ORG-001", "BR-002", "Kiran Poojary", "ground@sugamademo.in", "Ground Staff", demo_pw, now_str),
                ("USR-SUPER", "ORG-001", "BR-001", "Platform Admin", "admin@mebus.in", "Super Admin", demo_pw, now_str),
                ("USR-ORG2", "ORG-002", "BR-101", "Harish Gowda", "owner@coastaldemo.in", "Company Owner", demo_pw, now_str),
            ],
        )

    # Seed buses if empty
    cursor.execute("SELECT COUNT(*) FROM buses")
    if cursor.fetchone()[0] == 0:
        initial_buses = [
            ("B1", "ORG-001", "KA-19-AB-1234", "Multi-Axle Volvo", "Passenger Bus", 40, "Available", None, None, None, None, "2025-12-15", now_str),
            ("B2", "ORG-001", "KA-01-F-9999", "Non-AC Seater", "Passenger Bus", 50, "Available", None, None, None, None, "2025-11-20", now_str),
            ("B3", "ORG-001", "KA-51-Z-5678", "Sleeper AC", "Passenger Bus", 30, "Maintenance", None, None, None, None, "2026-01-10", now_str),
            ("B4", "ORG-001", "KA-19-XY-4567", "Semi-Sleeper", "Passenger Bus", 45, "Available", None, None, None, None, "2025-10-05", now_str),
        ]
        cursor.executemany("""
        INSERT INTO buses (
            id, organisation_id, plate_number, type, vehicle_category, capacity, status,
            assigned_route, assigned_date, assigned_driver_id,
            assigned_helper_ids, last_maintenance_date, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, initial_buses)

    # Seed employees if empty
    cursor.execute("SELECT COUNT(*) FROM employees")
    if cursor.fetchone()[0] == 0:
        initial_employees = [
            ("E1", "ORG-001", "Ramesh Kumar", "Driver", "+91 9876543210", "ramesh.k@mefleet.com", "KA04-2018-00912", "Heavy Commercial Vehicle (HCV)", "2028-05-14", 1, "Bangalore", "Available", "2022-03-15", 340.0, 10.0, 8.0, None, None, "CMP-001", now_str),
            ("E2", "ORG-001", "Suresh Babu", "Driver", "+91 9876543211", "suresh.b@mefleet.com", "KA05-2019-01445", "Heavy Commercial Vehicle (HCV)", "2027-11-20", 1, "Bangalore", "Available", "2021-06-10", 410.5, 10.0, 8.0, None, None, "CMP-001", now_str),
            ("E3", "ORG-001", "Mahesh Shetty", "Driver", "+91 9876543212", "mahesh.s@mefleet.com", "KA19-2020-05882", "Heavy Commercial Vehicle (HCV)", "2029-01-30", 1, "Mangalore", "Available", "2023-01-05", 215.0, 10.0, 8.0, None, None, "CMP-001", now_str),
            ("E9", "ORG-001", "Anand Poojary", "Driver", "+91 9876543213", "anand.p@mefleet.com", "KA20-2017-03319", "Heavy Commercial Vehicle (HCV)", "2027-09-12", 1, "Manipal", "Available", "2022-08-11", 280.0, 10.0, 8.0, None, None, "CMP-001", now_str),
            ("E11", "ORG-001", "Sunil Naik", "Driver", "+91 9876543214", "sunil.n@mefleet.com", "KA09-2021-08112", "Heavy Commercial Vehicle (HCV)", "2026-12-15", 1, "Mysore", "Available", "2023-03-01", 190.0, 10.0, 8.0, None, None, "CMP-001", now_str),
            ("E4", "ORG-001", "Ganesh", "Helper", "+91 9988776655", "ganesh@mefleet.com", None, None, None, 1, "Bangalore", "Available", "2023-02-20", 180.0, 12.0, 8.0, None, None, "CMP-001", now_str),
            ("E5", "ORG-001", "Vinesh", "Helper", "+91 9988776644", "vinesh@mefleet.com", None, None, None, 1, "Bangalore", "Available", "2023-04-10", 160.0, 12.0, 8.0, None, None, "CMP-001", now_str),
            ("E6", "ORG-001", "Raju", "Helper", "+91 9988776633", "raju@mefleet.com", None, None, None, 1, "Bangalore", "Available", "2022-11-15", 220.0, 12.0, 8.0, None, None, "CMP-001", now_str),
            ("E7", "ORG-001", "Satish", "Helper", "+91 9988776622", "satish@mefleet.com", None, None, None, 1, "Mangalore", "Available", "2023-05-01", 140.0, 12.0, 8.0, None, None, "CMP-001", now_str),
            ("E8", "ORG-001", "Kumar", "Helper", "+91 9988776611", "kumar@mefleet.com", None, None, None, 1, "Mangalore", "Available", "2023-06-01", 130.0, 12.0, 8.0, None, None, "CMP-001", now_str),
            ("E10", "ORG-001", "Praveen Rai", "Helper", "+91 9988776600", "praveen.r@mefleet.com", None, None, None, 1, "Manipal", "Available", "2023-07-15", 110.0, 12.0, 8.0, None, None, "CMP-001", now_str),
        ]
        cursor.executemany("""
        INSERT INTO employees (
            id, organisation_id, name, role, phone, email, licence_number, licence_type, licence_expiry,
            is_licence_verified, current_location, status, joined_date, total_duty_hours,
            max_daily_duty_hours, min_rest_hours, last_trip_completed_at, rest_ends_at,
            company_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, initial_employees)

        for emp in initial_employees:
            cursor.execute("""
            INSERT INTO employee_locations (employee_id, old_location, new_location, reason, trip_id, updated_by, timestamp)
            VALUES (?, NULL, ?, 'Initial Depot Assignment', NULL, 'System Admin', ?)
            """, (emp[0], emp[10], now_str))

    # Seed compliance documents if empty
    cursor.execute("SELECT COUNT(*) FROM compliance_documents")
    if cursor.fetchone()[0] == 0:
        today = date.today()
        cursor.executemany(
            """INSERT INTO compliance_documents (id, organisation_id, bus_id, doc_type, document_number, issued_date, expiry_date, status, notes, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            [
                ("CMP-DOC-1", "ORG-001", "B1", "Fitness Certificate", "FC-KA19-8821", (today - timedelta(days=340)).isoformat(), (today + timedelta(days=25)).isoformat(), "Expiring Soon", "Annual RTO inspection due", now_str),
                ("CMP-DOC-2", "ORG-001", "B1", "Insurance", "INS-99102-A", (today - timedelta(days=120)).isoformat(), (today + timedelta(days=245)).isoformat(), "Valid", "Comprehensive fleet policy", now_str),
                ("CMP-DOC-3", "ORG-001", "B2", "Permit", "PRM-ST-4410", (today - timedelta(days=400)).isoformat(), (today - timedelta(days=5)).isoformat(), "Expired", "Intercity stage carriage renewal required", now_str),
                ("CMP-DOC-4", "ORG-001", "B4", "PUC", "PUC-KA19-301", (today - timedelta(days=90)).isoformat(), (today + timedelta(days=90)).isoformat(), "Valid", "Emission test verified", now_str),
            ],
        )

    # Seed maintenance records if empty
    cursor.execute("SELECT COUNT(*) FROM maintenance_records")
    if cursor.fetchone()[0] == 0:
        today = date.today()
        cursor.executemany(
            """INSERT INTO maintenance_records (id, organisation_id, bus_id, branch_id, service_type, description, cost, status, scheduled_date, completed_date, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            [
                ("MNT-1", "ORG-001", "B3", "BR-002", "Brake Overhaul", "Air brake valve & pad replacement at Mangaluru Workshop", 18500.0, "In Progress", today.isoformat(), None, now_str),
                ("MNT-2", "ORG-001", "B1", "BR-001", "10,000 km Service", "Engine oil, filters & suspension check", 12200.0, "Completed", (today - timedelta(days=12)).isoformat(), (today - timedelta(days=11)).isoformat(), now_str),
            ],
        )

    # Seed spare parts & branch stock (Mangaluru 0 vs Kundapura 6!)
    cursor.execute("SELECT COUNT(*) FROM spare_parts")
    if cursor.fetchone()[0] == 0:
        cursor.executemany(
            "INSERT INTO spare_parts (id, organisation_id, sku, name, category, unit, reorder_level, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            [
                ("PRT-1", "ORG-001", "BRK-VALVE-09", "Air Brake Relay Valve", "Braking System", "pcs", 2, now_str),
                ("PRT-2", "ORG-001", "FLT-DSL-22", "Primary Diesel Filter", "Engine", "pcs", 5, now_str),
                ("PRT-3", "ORG-001", "ALT-BELT-14", "Volvo Multi-Rib Alternator Belt", "Electrical", "pcs", 3, now_str),
            ],
        )
        cursor.executemany(
            "INSERT INTO branch_stock (organisation_id, branch_id, part_id, quantity, updated_at) VALUES (?, ?, ?, ?, ?)",
            [
                ("ORG-001", "BR-002", "PRT-1", 0, now_str),  # Mangaluru Workshop: 0
                ("ORG-001", "BR-003", "PRT-1", 6, now_str),  # Kundapura Depot: 6
                ("ORG-001", "BR-001", "PRT-2", 14, now_str), # Bangalore HQ: 14
                ("ORG-001", "BR-002", "PRT-2", 4, now_str),
                ("ORG-001", "BR-001", "PRT-3", 5, now_str),
            ],
        )

    # Seed demo booking & reconciliation records (explicitly marked is_demo=1)
    cursor.execute("SELECT COUNT(*) FROM booking_records")
    if cursor.fetchone()[0] == 0:
        today_str = date.today().isoformat()
        cursor.executemany(
            """INSERT INTO booking_records (id, organisation_id, provider, external_pnr, route_name, travel_date, seats_booked, gross_amount, channel, sync_status, is_demo, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)""",
            [
                ("BKG-DEMO-1", "ORG-001", "Bitla Adapter (Demo)", "BTL-90821", "Bangalore → Mangalore", today_str, 34, 40800.0, "redBus", "Synced", now_str),
                ("BKG-DEMO-2", "ORG-001", "Bitla Adapter (Demo)", "BTL-90822", "Bangalore → Kundapura", today_str, 28, 36400.0, "Direct Counter", "Synced", now_str),
                ("BKG-DEMO-3", "ORG-001", "CSV Import (Demo)", "CSV-44102", "Mangalore → Bangalore", today_str, 40, 48000.0, "AbhiBus", "Synced", now_str),
            ],
        )

    cursor.execute("SELECT COUNT(*) FROM reconciliation_records")
    if cursor.fetchone()[0] == 0:
        cursor.executemany(
            """INSERT INTO reconciliation_records (id, organisation_id, provider, period_label, route_name, expected_amount, received_amount, variance_amount, status, reviewer_notes, reviewed_by, is_demo, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)""",
            [
                ("REC-DEMO-1", "ORG-001", "Bitla / redBus (Demo)", "Cycle #412", "Bangalore → Mangalore", 40800.0, 40800.0, 0.0, "Matched", "Auto-matched settlement", "System", now_str),
                ("REC-DEMO-2", "ORG-001", "Bitla / AbhiBus (Demo)", "Cycle #412", "Mangalore → Bangalore", 48000.0, 45200.0, -2800.0, "Discrepancy Flagged", "Pending gateway payout verification (2 seat cancellations)", None, now_str),
            ],
        )

    # Seed operational tasks if empty
    cursor.execute("SELECT COUNT(*) FROM operational_tasks")
    if cursor.fetchone()[0] == 0:
        today_str = date.today().isoformat()
        cursor.executemany(
            """INSERT INTO operational_tasks (id, organisation_id, workspace, title, description, category, priority, status, assigned_to, due_date, related_entity_type, related_entity_id, created_by, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            [
                ("TSK-1", "ORG-001", "transport", "Renew Permit for KA-01-F-9999", "Stage carriage permit expired; submit RTO renewal docs", "Compliance", "Critical", "Open", "Deepak Rao", today_str, "bus", "B2", "Aravind Kamath", now_str),
                ("TSK-2", "ORG-001", "transport", "Verify AbhiBus ₹2,800 settlement variance", "Check Cycle #412 cancellation adjustment before approval", "Reconciliation", "High", "Pending Approval", "Aravind Kamath", today_str, "reconciliation", "REC-DEMO-2", "Deepak Rao", now_str),
                ("TSK-3", "ORG-001", "shared", "Transfer Air Brake Valve to Mangaluru", "Mangaluru Workshop has 0 stock; Kundapura has 6 units", "Inventory", "High", "Open", "Kiran Poojary", today_str, "spare_part", "PRT-1", "Deepak Rao", now_str),
            ],
        )

    conn.commit()
    conn.close()


# Auto-initialize database on import
init_db()
