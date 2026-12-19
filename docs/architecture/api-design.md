# MEBUS — API Design Specification

**Document Owner:** Winston (System Architect)  
**Base URL:** `/api` (OpenAPI auto-generated at `/docs`)  
**Auth Context:** Bearer token (or demo role/org session header `Authorization: Bearer <token>`) enforced server-side.

## 1. Preserved Legacy Endpoints (Backward-Compatible)
- `GET /api/fleet`, `POST /api/fleet`, `PATCH /api/fleet/{id}/status`, `GET /api/fleet/stats`
- `GET /api/employees`, `POST /api/employees`, `POST /api/employees/recommend`, `POST /api/employees/override`, `GET /api/employees/stats`
- `GET /api/trips`, `GET /api/trips/active`, `POST /api/trips/assign`, `POST /api/trips/{id}/depart`, `POST /api/trips/{id}/verify-arrival`, `POST /api/trips/{id}/cancel`
- `POST /api/routes/analyze`

## 2. New Platform & Workspace Endpoints
- **Auth & Context:**
  - `POST /api/auth/login` — Authenticate user & issue session token
  - `GET /api/auth/me` — Current user, role, organisation, branch, and enabled services
  - `GET /api/auth/demo-users` — List demo personas for operator testing (non-production)
- **Tenancy & Service Activation:**
  - `GET /api/tenancy/branches`, `POST /api/tenancy/branches`
  - `GET /api/tenancy/services/parcel`, `POST /api/tenancy/services/parcel/activate`, `PUT /api/tenancy/services/parcel/config`
- **Transport (Bookings & Reconciliation):**
  - `GET /api/bookings`, `POST /api/bookings/import` (CSV/JSON canonical adapter)
  - `GET /api/reconciliation`, `POST /api/reconciliation/run`, `PATCH /api/reconciliation/{id}/review`
- **Shared Services:**
  - `GET /api/compliance`, `POST /api/compliance`
  - `GET /api/maintenance`, `POST /api/maintenance`, `PATCH /api/maintenance/{id}`
  - `GET /api/inventory/parts`, `POST /api/inventory/parts`, `GET /api/inventory/transfers`, `POST /api/inventory/transfers`, `PATCH /api/inventory/transfers/{id}/status`
  - `GET /api/tasks`, `POST /api/tasks`, `PATCH /api/tasks/{id}`
- **Parcel Operations (Gated by `parcel_enabled`):**
  - `GET /api/parcels`, `POST /api/parcels`
  - `GET /api/parcels/{id}`, `POST /api/parcels/{id}/scan`
  - `GET /api/parcels/exceptions/list`, `POST /api/parcels/{id}/exceptions`, `PATCH /api/parcels/exceptions/{exc_id}`

## 3. Product Redesign Endpoints (Vehicles, Document Intelligence, QR & Company Profile)
- **Vertical-Scoped Vehicle Management (`/api/vehicles`):**
  - `GET /api/vehicles?vertical=bus|parcel` — List vehicles scoped to operational vertical
  - `POST /api/vehicles/register` — Complete multi-section vehicle registration (identification, specs, insurance, permit, documents)
  - `GET /api/vehicles/{bus_id}` — Detailed vehicle profile, documents, and vertical assignment history
  - `GET /api/vehicles/{bus_id}/qr` — Real SVG QR code (`MEBUS:VEHICLE:{id}:{plate_number}`)
  - `POST /api/vehicles/{bus_id}/assign-vertical` — Explicit auditable vertical assignment/reassignment
  - `POST /api/vehicles/documents/validate` — Multipart document upload + PDF/text extraction + Indian registration number mismatch, category, and expiry validation
  - `GET /api/vehicles/checklists/config`, `PUT /api/vehicles/checklists/config` — Configurable RTO document checklists
  - `POST /api/vehicles/batches`, `GET /api/vehicles/batches`, `GET /api/vehicles/batches/{batch_id}`, `PUT /api/vehicles/batches/{batch_id}/forms/{form_number}`, `POST /api/vehicles/batches/{batch_id}/submit` — Sequential `Form 1 of N` bulk vehicle registration with draft resume & per-form error reporting
- **Company Profile (`/api/company`):**
  - `GET /api/company/profile` — Organisation-wide aggregation of enabled verticals (`Bus Operations`, `Parcel Operations` if enabled), deduplicated employees, branches, and role-gated traceable reconciliation totals
- **Inventory & Parcel QR Extensions:**
  - `GET /api/inventory/movements` — Spare-parts stock movement audit history
  - `GET /api/parcels/{id}/qr` — Real SVG QR code (`MEBUS:PARCEL:{tracking_code}`)
