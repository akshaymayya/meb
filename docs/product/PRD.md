# MEBUS — Product Requirements Document (PRD)

**Document Owner:** John (Product Manager)  
**Version:** 1.0 (MVP Redesign)  
**Date:** 2026-12-19  
**Source of Truth for:** Product scope, workspaces, user journeys, service activation, and acceptance criteria.

---

## 1. Product Vision & Positioning

**MEBUS** is an intelligent, connected operations platform for Indian bus and transport businesses. It unifies passenger bus operations, optional parcel logistics, fleet compliance, maintenance, spare-parts inventory, and booking-settlement reconciliation in one multi-tenant platform—preparing the operational data foundation for future AI-assisted and voice-driven workflows.

---

## 2. Target User Roles & Permissions (Backend-Enforced)

| Role | Scope | Key Capabilities |
|---|---|---|
| **Super Admin** | Platform-wide | Manage tenant organisations, platform diagnostics |
| **Company Owner / Admin** | Organisation-wide | Enable/disable Parcel Operations, manage branches & users, view financial reconciliation, approve sensitive overrides |
| **Office Staff** | Assigned branch(es) | Manage routes/trips, dispatch crew & vehicles, register parcels, review reconciliation, create/assign tasks |
| **Ground Staff** | Assigned branch / vehicle | Scan parcels, confirm loading/unloading, verify trip arrival/departure, view & update assigned tasks |

---

## 3. Primary Workspaces & MVP Scope

### 3.1 Workspace Switcher
Top-level workspace switcher: `[ Transport Operations ]` `[ Parcel Operations ]`

### 3.2 Transport Operations Workspace (Always Enabled)
1. **Overview:** Active trips, upcoming departures, vehicle availability, pending operational tasks, demo booking & settlement summaries, compliance expiry alerts.
2. **Routes & Trips:** Route corridor analyzer (preserved from MeFleet), trip scheduling, vehicle & smart crew assignment, departure & verified-arrival lifecycle, trip history.
3. **Bookings:** Canonical booking records view with provider source (`Bitla`, `redBus`, `Direct`, `CSV Import`), seat inventory summary, and manual/CSV sync trigger (clearly labelled as adapter/demo data where live vendor API is absent).
4. **Reconciliation:** Expected booking totals vs. received settlements, variance calculation, status workflow (`Matched`, `Discrepancy Flagged`, `Under Review`, `Approved`), human review notes.
5. **Fleet (Shared):** Vehicle inventory, status (`Available`, `On Route`, `Maintenance`), type (Bus / Parcel Van), capacity, assignment history.
6. **Compliance (Shared):** Fitness Certificate (FC), Permit, Insurance, PUC tracking with expiry alerts (`Valid`, `Expiring Soon`, `Expired`).
7. **Maintenance (Shared):** Service schedules, workshop/repair logs, vehicle issue reporting.
8. **Tasks (Shared):** Operational task board (delays, breakdowns, compliance renewals, reconciliation follow-ups) with owner, priority, due date, status.
9. **Reports:** Operational summary metrics (clearly marked synthetic/demo where applicable).

### 3.3 Parcel Operations Workspace (Optional, Org-Activated)
1. **Unactivated Gate:** If not enabled for the organisation:
   - Shows prompt: **"Do you also offer parcel transportation services?"**
   - Supporting text: *"Enable Parcel Operations to manage parcel bookings, vehicle loading, branch transfers and parcel tracking alongside your existing transport operations."*
   - Actions: `Enable Parcel Operations` (Owner/Admin) or `Not right now`. Non-owners see an informational notice to contact their Company Owner/Admin.
2. **Onboarding Configuration Wizard (7 Steps, optional steps skippable):**
   1. Parcel service type (`passenger_buses`, `dedicated_parcel_vehicles`, `both`, `other`).
   2. Branches/locations handling parcels.
   3. Branch-to-branch parcel transport availability (Yes/No).
   4. Doorstep pickup or delivery offered (Yes/No).
   5. Existing QR/barcode scanning practices.
   6. Track parcel movement at each branch & vehicle transfer (Yes/No).
   7. Responsible employees/departments.
   - Persisted in backend `organisation_service_configs` table; editable later in Parcel Settings.
3. **Active Parcel Modules (Adapted to Configuration):**
   - **Overview:** Total parcels, in transit, awaiting loading, awaiting unloading, pending delivery, delayed/exceptions.
   - **Parcels:** Register parcel (auto-generated unique tracking code `PKT-XXXX` + QR payload), sender/receiver, origin/destination branch, category, weight, handling instructions.
   - **Scan & Movement:** QR/code scan timeline (`Registered`, `Loaded`, `In Transit`, `Unloaded`, `Branch Transfer`, `Delivered`), vehicle linkage, custody branch, exception flagging.
   - **Route & Loading:** Vehicle/route parcel manifests, loading & unloading confirmation.
   - **Branch Transfers:** Inter-branch handovers and transfer status.
   - **Fleet & Inventory (Shared):** Shared vehicle view + Spare-parts catalogue, branch stock levels (e.g., Mangaluru vs. Kundapura), stock transfer requests & movement history, low-stock replenishment alerts.
   - **Tasks & Reports (Shared).**

---

## 4. MVP vs. Future Scope

| In MVP | Deferred (Post-MVP) |
|---|---|
| Multi-tenant org/branch data scoping + backend RBAC | External OIDC SSO & PostgreSQL RLS deployment |
| Transport Operations full workspace + MeFleet preserved logic | Live Bitla / redBus production API credentials |
| Optional Parcel Operations activation + 7-step persisted wizard | Native mobile scanner app & thermal label hardware drivers |
| Parcel registration, QR code generation, scan custody timeline & exceptions | Automated GST e-way bill & customer SMS/WhatsApp gateway |
| Shared Fleet, Compliance, Maintenance, Spare-Parts Inventory, Workflow Tasks | BullMQ/Redis async workers & S3 document binary storage |
| Booking & Settlement Reconciliation (CSV/Adapter + human review) | Groq / LiteLLM AI Copilot & Wispr-style voice commands |

---

## 5. Key Acceptance Criteria (Summary)
- **AC-1:** Transport-only org sees Transport Operations; clicking Parcel Operations shows activation gate without leaking parcel data.
- **AC-2:** Enabling Parcel Operations runs the wizard, persists config in backend DB, and adapts the Parcel workspace on reload.
- **AC-3:** Registering a parcel generates a unique ID & QR code; scanning updates custody location & vehicle link; exceptions track owner & resolution.
- **AC-4:** Spare-parts inventory tracks stock per branch independently of parcels and supports branch-to-branch stock transfers.
- **AC-5:** Existing MeFleet routes, smart crew advisor, and verified-arrival trip lifecycle continue working without regression.
- **AC-6:** Backend enforces role (`Super Admin`, `Owner`, `Office Staff`, `Ground Staff`) and `organisation_id` isolation on every protected endpoint.
