# MEBUS — Dashboard Information Architecture

**Document Owner:** Sally (UX/UI Designer)  
**Date:** 2026-12-19

## 1. Visual & Structural Audit of Legacy Dashboard
- **Legacy Shell:** `RedditNavShell.tsx` used a Reddit-inspired sidebar mixing corridor analytics, crew, fleet, stations, and OTA channels into two flat routes (`/` and `/management`) with no workspace separation, no tenant/role switcher, and no compliance, reconciliation, parcel, or spare-parts inventory views.
- **Reference Guidance:**
  - *Bus Operations Conceptual Reference:* Workspace switching, operational insights KPIs, active transit, fleet capacity, compliance alerts, financial visibility, notifications.
  - *Parcel UI Conceptual Reference:* Vertical sidebar, route list, map visibility, route/manifest cards, driver/vehicle suggestions, parcel movement & exception tracking.
  - *Note:* Reference screenshot files were not present in the current workspace attachment (`download (16).jpg` was an unrelated image), so the new UI is designed from first principles guided by the conceptual requirements in Section 7 of the prompt.

## 2. Top-Level Shell & Workspace Switcher
- **Top Bar:**
  - Brand mark: **MEBUS** (`Operations Platform`)
  - **Workspace Switcher:** `[ Transport Operations ]` `[ Parcel Operations ]`
  - **Organisation & Branch Context Pill:** e.g., `Sugama Demo Transport · Bangalore HQ`
  - **Demo Role Switcher / Session Badge:** Shows active user & role (`Company Owner`, `Office Staff`, `Ground Staff`, `Super Admin`) backed by real `/api/auth/login` tokens for testing RBAC.
  - **Alert / Notification Bell:** Surfaces expiring compliance documents, flagged booking discrepancies, and open parcel exceptions.

## 3. Navigation Architecture

### Transport Operations Workspace
1. **Overview** — Live KPIs (Active Trips, Available Vehicles, Compliance Alerts, Flagged Reconciliation), Active Transit summary, Pending Tasks, Demo Settlement Summary.
2. **Routes & Trips** — Corridor Feasibility Analyzer + Trip Dispatch (Smart Crew Advisor) + Active Transit Lifecycle (Depart / Verified Arrival / Cancel) + Map.
3. **Bookings** — Canonical booking records (`Bitla` adapter / `CSV Import` / `Direct`) with clear "Demo / Adapter Data" indicator.
4. **Reconciliation** — Expected vs. Received settlement matching table, variance column, `Flagged` / `Under Review` / `Approved` workflow.
5. **Fleet** — Shared vehicle inventory & status management.
6. **Compliance** — Shared FC, Permit, Insurance, PUC expiry tracker.
7. **Maintenance** — Shared service schedules, workshop logs, issue tracking.
8. **Tasks** — Shared operational task board.
9. **Reports** — Operational & financial summary (clearly marked synthetic/demo where applicable).

### Parcel Operations Workspace
- **When NOT activated:** Shows clean activation gate (`Do you also offer parcel transportation services?` + `Enable Parcel Operations` / `Not right now`).
- **When activated:**
  1. **Overview** — Registered parcels, in transit, awaiting loading, awaiting unloading, delivered, open exceptions.
  2. **Parcels** — Register parcel + QR code preview/print payload + filterable parcel registry.
  3. **Scan & Movement** — Quick QR/ID scan action (`Loaded`, `In Transit`, `Unloaded`, `Branch Transfer`, `Delivered`) + full custody timeline + exception logging.
  4. **Route & Loading** — Route/vehicle parcel manifest assignment & loading/unloading confirmation.
  5. **Branch Transfers** — Inter-branch parcel transfer tracking.
  6. **Fleet** — Shared vehicle view (filtered/annotated for parcel-carrying or dedicated parcel vehicles).
  7. **Inventory** — Shared **Spare-Parts Inventory** (strictly separated from parcels: branch stock, Mangaluru ↔ Kundapura transfers, low-stock alerts).
  8. **Tasks** — Shared operational task board.
  9. **Reports** — Parcel & inventory operational summary.
