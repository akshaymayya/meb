# MEBUS — Business Discovery & Operational Analysis

**Document Owner:** Mary (Business Analyst)  
**Project:** MEBUS (evolving from MeFleet / BUSS PROGRAM)  
**Date:** 2026-12-19  
**Source Inputs:** Existing codebase audit (`backend/`, `frontend/`), Sugama Tourist partner discovery notes, MEBUS product vision.

---

## 1. Existing Codebase Audit Summary

### 1.1 Working Backend Capabilities (`backend/`)
- **Framework:** FastAPI (`backend/main.py`) with 4 routers:
  - `/api/routes/analyze` — Corridor profitability & feasibility analysis (`RouteGISAdapter` + `CorridorFeasibilityCalculator` in `app/services/intelligence.py`).
  - `/api/fleet` — Bus inventory CRUD, status updates (`Available`, `On Route`, `Maintenance`), stats.
  - `/api/employees` — Driver/Helper CRUD, availability, smart recommendations (`crew_advisor.py`), dispatch assignment, manual override with audit log.
  - `/api/trips` — Trip creation, active trips, departure verification, **verified-arrival location lifecycle** (employee `current_location` updates only upon destination verification), cancellation, history.
- **Database:** SQLite (`mefleet.db`, WAL mode, `busy_timeout=5000ms`, `BEGIN IMMEDIATE` transactions) with tables: `buses`, `employees`, `trip_assignments`, `employee_locations`, `employee_trip_history`, `audit_logs`.
- **Gap vs. MEBUS Vision:**
  - Single-tenant (`company_id = 'CMP-001'` hardcoded default, no `organisations` or `branches` table).
  - No authentication or backend RBAC enforcement.
  - No Ticketing/Bookings or Financial Reconciliation module.
  - No Vehicle Compliance (FC, permit, insurance, PUC) or Maintenance/Workshop module.
  - No Parcel Operations workspace, QR/barcode tracking, or organisation-level service activation.
  - No Spare-Parts Inventory module.
  - No Workflow/Task management module.

### 1.2 Existing Frontend Capabilities (`frontend/`)
- **Framework:** Next.js 16.1.1, React 19, TypeScript, Tailwind CSS v4, Leaflet (`react-leaflet`).
- **Routes:** `/` (Corridor Insights, Corridor Evaluator, Active Transit, Fleet Capacity) and `/management` (Drivers & Helpers, Smart Trip Assignment, Fleet Inventory, Station Network, OTA Channels, Depot Settings).
- **Gaps & Technical Debt:**
  - `OfficeManager.tsx` (branches) and `DigitalPresence.tsx` (OTA/redBus) use hardcoded client-side mock state without backend persistence.
  - `frontend/app/management/page.tsx` still has 2 hardcoded `http://localhost:8000` fetch calls instead of `apiUrl()`.
  - Single-workspace layout (`RedditNavShell`) with no Transport vs. Parcel workspace switching, no compliance/reconciliation/inventory/task views, and no RBAC context.

---

## 2. Market & Partner Discovery Findings (Sugama Tourist)

### 2.1 Market Reality
- Acquiring a bus via financing has low barriers to entry; sustaining a profitable, compliant regional operation is hard.
- Long-term operational success depends on route selection, consistent dispatch, crew coordination, vehicle uptime, regulatory compliance, and financial visibility.
- Operators already use **Bitla** (or similar GDS/ticketing platforms) for seat inventory and passenger ticketing. **MEBUS must integrate with, not replace, existing ticketing systems.**

### 2.2 Operational Pain Points Identified
1. **Fragmented Operations:** Maintenance, compliance documents (FC, permit, insurance, PUC), crew coordination, and trip issues live in spreadsheets, WhatsApp, or paper registers.
2. **Booking vs. Settlement Reconciliation:** Operators rely on third-party tools connecting to Bitla to compare expected booking totals against actual OTA/gateway settlements. Discrepancies need structured review and approval—not blind auto-write-offs.
3. **Parcel Logistics Blind Spots:**
   - Parcels sorted incorrectly or loaded onto the wrong bus.
   - No real-time recorded custody/location across origin branch → vehicle → transit hub → destination branch.
   - Missing loading/unloading confirmations and difficulty identifying which vehicle carried a parcel.
   - **Opportunity:** Unique parcel ID + QR/barcode scan workflow at every custody handoff.
4. **Spare-Parts Inventory Blind Spots (Separate from Parcels):**
   - Example: A part needed at Mangaluru workshop is sitting in Kundapura stock, but staff have no cross-branch visibility or transfer workflow.
   - Needs branch-level stock ledger, inter-branch stock transfers, adjustments, and replenishment alerts.

---

## 3. Core Business Entities & Domain Boundaries

| Domain | Core Entities | Shared vs. Workspace |
|---|---|---|
| **Tenancy & Access** | `Organisation`, `Branch`, `User`, `Role`, `OrganisationServiceConfig` | Platform Core |
| **Transport Operations** | `Route`, `Trip`, `TicketingSyncBatch`, `BookingRecord`, `SettlementReconciliation` | Transport Workspace |
| **Parcel Operations** | `Parcel`, `ParcelScanEvent`, `ParcelManifest`, `ParcelException` | Parcel Workspace (Optional/Activated) |
| **Fleet (Shared)** | `Vehicle` (Bus / Parcel Van), `VehicleAssignment` | Shared Service |
| **Compliance (Shared)** | `ComplianceDocument` (FC, Permit, Insurance, PUC, Tax), `RenewalReminder` | Shared Service |
| **Maintenance (Shared)** | `MaintenanceRecord`, `VehicleIssue`, `ServiceSchedule` | Shared Service |
| **Inventory (Shared)** | `SparePart`, `BranchStock`, `StockTransfer`, `StockAdjustment` | Shared Service |
| **Workflow & Audit** | `OperationalTask`, `TaskComment`, `AuditLog` | Shared Service |
| **Integration** | `IntegrationProvider`, `IntegrationSyncLog` | Platform Core |

---

## 4. Key Business Rules & Invariants

1. **Verified-Arrival Location Rule (Preserved):** Employee `current_location` updates ONLY when destination arrival is verified by authorised staff (or explicit audited management override).
2. **Double-Booking Prevention:** A vehicle or crew member cannot be concurrently assigned to overlapping active trips; enforced atomically in backend transactions.
3. **Parcel vs. Inventory Separation:** Customer/commercial parcels (`Parcel` domain) and internal workshop spare parts (`Inventory` domain) are strictly separate entities, workflows, and ledgers.
4. **Optional Parcel Activation:** Parcel Operations is disabled by default for new organisations unless explicitly activated and configured by the Company Owner/Admin.
5. **Discrepancy Review Rule:** Financial booking-vs-settlement mismatches are flagged as `Under Review` / `Discrepancy Flagged` for human verification, never auto-marked as confirmed loss.
6. **Deterministic Core:** Dispatch, crew recommendations, route feasibility, and reconciliation matching must work deterministically without any LLM/AI dependency.

---

## 5. Unresolved Assumptions & Open Questions

1. **Bitla API Access:** Partner mentioned an external tool querying Bitla APIs. Official Bitla vendor API credentials, rate limits, and webhook support are **unverified**; MVP must use a canonical provider adapter supporting CSV/JSON import + simulated/mock adapter until vendor credentials are verified.
2. **QR/Barcode Hardware:** Whether ground staff will use mobile camera web-scanning or handheld USB/Bluetooth scanners; MVP will support manual/camera-compatible code entry and printable QR/barcode labels.
3. **Tax/GST Invoicing:** Parcel GST billing and e-way bill integration are deferred to post-MVP unless required by pilot operator.
