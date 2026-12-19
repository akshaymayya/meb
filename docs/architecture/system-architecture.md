# MEBUS — System Architecture

**Document Owner:** Winston (System Architect)  
**Version:** 1.0  
**Date:** 2026-12-19  
**Architectural Style:** Modular Monolith with Domain Boundaries & Provider Adapters

---

## 1. Architectural Overview

MEBUS is structured as a **modular monolith** separating presentation (`frontend/` Next.js + TypeScript + Tailwind CSS) from business logic and persistence (`backend/` FastAPI + Python 3.14 + SQLite WAL for local MVP, with a documented migration path to PostgreSQL + RLS + Redis/BullMQ for multi-node production — see [ADR-001](decisions/ADR-001-backend-and-tenancy-foundation.md)).

```mermaid
flowchart TB
    subgraph Client["Frontend (Next.js 16 + TypeScript + Tailwind CSS v4)"]
        WS[Workspace Switcher]
        TO[Transport Operations Workspace]
        PO[Parcel Operations Workspace + Onboarding]
        SH[Shared Views: Fleet, Compliance, Maintenance, Inventory, Tasks]
    end

    subgraph API["FastAPI Modular Monolith (backend/app)"]
        AUTH[Auth & RBAC Guard]
        TEN[Tenancy & Service Activation]
        TRN[Transport: Routes, Trips, Bookings, Reconciliation]
        PRL[Parcel: Registration, QR Scan, Manifests, Exceptions]
        SHR[Shared Services: Fleet, Compliance, Maintenance, Inventory, Workflow]
        INT[Integration Adapters: Bitla/CSV, ORS GIS, Weather]
        AUD[Audit Log Service]
        AI[Future AI Tool Boundary - Read-Only First]
    end

    subgraph DB["Persistence (SQLite WAL -> Target PostgreSQL + RLS)"]
        DATA[(Multi-Tenant Tables scoped by organisation_id)]
    end

    Client -->|REST + Bearer/Header Context| AUTH
    AUTH --> TEN & TRN & PRL & SHR
    TRN --> INT & SHR & AUD
    PRL --> SHR & AUD
    AI -.->|Typed Service Calls Only| TRN & PRL & SHR
    TEN & TRN & PRL & SHR & AUD --> DATA
```

---

## 2. Domain & Module Boundaries

| Module | Router / Service | Owns Data | Depends On |
|---|---|---|---|
| **Identity & Access** | `auth` | `users`, `sessions` | `tenancy` |
| **Tenancy & Config** | `tenancy` | `organisations`, `branches`, `organisation_service_configs` | `audit` |
| **Fleet (Shared)** | `fleet` | `buses` (vehicles) | `tenancy`, `audit` |
| **Compliance (Shared)** | `compliance` | `compliance_documents` | `fleet`, `tenancy` |
| **Maintenance (Shared)** | `maintenance` | `maintenance_records` | `fleet`, `tenancy` |
| **Inventory (Shared)** | `inventory` | `spare_parts`, `branch_stock`, `stock_transfers` | `tenancy`, `audit` |
| **Workflow (Shared)** | `workflow` | `operational_tasks` | `tenancy`, `auth` |
| **Transport** | `routes`, `employees`, `trips`, `bookings`, `reconciliation` | `employees`, `trip_assignments`, `booking_records`, `reconciliation_batches` | `fleet`, `tenancy`, `integration` |
| **Parcel** | `parcels` | `parcels`, `parcel_scan_events`, `parcel_manifests`, `parcel_exceptions` | `tenancy`, `fleet`, `workflow`, `audit` |
| **Integration** | `integrations` | `integration_sync_logs` | `tenancy` |

---

## 3. Multi-Tenancy & RBAC Enforcement

1. **Organisation Isolation:** Every tenant-owned table carries `organisation_id` (mapped from legacy `company_id = 'CMP-001'`). All repository/router queries filter by the authenticated user's `organisation_id` (unless `Super Admin` explicitly scopes to a target org).
2. **Backend RBAC:** Every endpoint enforces role permissions via FastAPI `Depends(require_roles(...))`. Frontend navigation hiding is purely UX; authorisation is always checked server-side.
3. **Service Activation Gate:** Parcel endpoints check `organisation_service_configs.parcel_enabled == True` and return `403` if Parcel Operations is not activated for that organisation.

---

## 4. Integration & Future AI Boundaries

- **Ticketing Adapter (`Bitla` / `redBus` / `CSV`):** Canonical `BookingRecord` contract decouples MEBUS from vendor-specific schemas. Unverified external APIs default to `CSV_IMPORT` or `SIMULATED_ADAPTER` mode with explicit status badges.
- **AI Extension Point:** Future Groq / LiteLLM agents will invoke typed service methods (e.g., `get_expiring_compliance()`, `list_flagged_reconciliations()`) through a permission-checked tool layer—never raw SQL or unapproved dispatch mutations.
