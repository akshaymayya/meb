# MEBUS — MVP QA & Verification Report

**Document Owner:** QA Engineer (`bmad-qa-generate-e2e-tests`)  
**Date:** 2026-12-19  
**Test Suite:** `backend/test_mebus_mvp.py` + `frontend` production build (`npm run build`)

---

## 1. Automated Test Results

### Backend Integration & RBAC Suite (`backend/test_mebus_mvp.py`)
Executed via `.\venv\Scripts\python.exe backend/test_mebus_mvp.py` — **7 / 7 suites PASSED**:

| # | Scenario Tested | Result |
|---|---|---|
| 1 | Transport-only org (`ORG-001`) blocks `/api/parcels` (`403`) before activation | PASS |
| 2 | RBAC: `Office Staff` blocked (`403`) from activating Parcel Operations; `Company Owner` succeeds (`200`) & persists config | PASS |
| 3 | Multi-tenant isolation: `ORG-002` (`Coastal Express Demo`) remains `parcel_enabled=False` and cannot access `ORG-001` parcels | PASS |
| 4 | Parcel registration (`PKT-XXXXXX` + QR payload), `Ground Staff` scan movement (`Loaded`), exception creation & resolution | PASS |
| 5 | Spare-parts branch stock transfer (`BR-003 Kundapura Depot` → `BR-002 Mangaluru Workshop`) atomically updates `branch_stock` on receipt | PASS |
| 6 | Booking reconciliation RBAC: `Office Staff` can mark `Under Review`, blocked (`403`) from `Approved`; `Company Owner` approves (`200`) | PASS |
| 7 | Preserved MeFleet route intelligence (`POST /api/routes/analyze`) | PASS |

### Frontend Build Verification (`frontend/`)
Executed via `npm run build` (Next.js 16.1.1 Turbopack + TypeScript):
- `✓ Compiled successfully in 6.4s`
- `✓ Generating static pages (5/5)` — Routes `/` and `/management` built cleanly with zero TypeScript or bundler errors.

---

## 2. Known Limitations (MVP Prototype)
1. **Local SQLite Persistence:** Currently uses SQLite (WAL mode) rather than PostgreSQL + Row-Level Security (planned cloud production migration per `ADR-001`).
2. **Ticketing & Settlement Adapter:** Bitla/redBus booking & reconciliation records use canonical adapter/CSV import tables with `DEMO DATA` badges; live vendor API credentials are not connected.
3. **Demo Authentication:** Local prototype uses HMAC-SHA256 bearer tokens with a demo role switcher (`demo123`) rather than external OIDC SSO.
4. **AI / Voice Copilot:** Read-only AI tool boundaries are designed in `docs/architecture/system-architecture.md`; Groq/LiteLLM execution is deferred to the next stage.
