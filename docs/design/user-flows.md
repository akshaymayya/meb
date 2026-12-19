# MEBUS — Key User Flows

**Document Owner:** Sally (UX/UI Designer)  
**Date:** 2026-12-19

## Flow 1: Transport-Only Organisation & Parcel Activation
1. Operator logs in (default `Transport Operations` workspace active).
2. Clicks `[ Parcel Operations ]` in the top workspace switcher.
3. Backend returns `parcel_enabled: false`. UI renders activation gate: *"Do you also offer parcel transportation services?"*
4. If user is `Office Staff` or `Ground Staff`, `Enable Parcel Operations` is disabled/gated with a note to contact Company Owner/Admin.
5. `Company Owner` clicks **Enable Parcel Operations** → 7-step Onboarding Wizard opens:
   - Step 1: Service type (Passenger buses carrying parcels / Dedicated parcel vehicles / Both / Other)
   - Step 2: Branches handling parcels (multi-select from `branches`)
   - Step 3: Branch-to-branch transport (Yes/No)
   - Step 4: Doorstep pickup/delivery (Yes/No)
   - Step 5: Existing QR/barcode scanning practice
   - Step 6: Track movement at every branch & vehicle transfer (Yes/No)
   - Step 7: Responsible employees/department
   *(Steps 3–7 allow "Skip for now")*
6. Submit calls `POST /api/tenancy/services/parcel/activate`. Backend persists config; UI transitions to the Parcel Operations dashboard adapted to the chosen config.

## Flow 2: Parcel Registration, QR Scan & Custody Tracking
1. Staff opens **Parcel Operations → Parcels**, clicks **Register Parcel**.
2. Enters sender, receiver, origin branch, destination branch, category, weight, handling instructions.
3. Backend creates `PKT-XXXXXX` + QR payload (`MEBUS:PARCEL:PKT-XXXXXX:...`) and initial `Registered` scan event.
4. At loading bay, **Ground Staff** opens **Scan & Movement**, enters/scans `PKT-XXXXXX`, selects `Loaded` + Vehicle + Branch → backend appends `ParcelScanEvent` and updates `current_branch_id` and `assigned_bus_id`.
5. If loaded on wrong bus or damaged, staff logs a **Parcel Exception** with owner & follow-up status.

## Flow 3: Spare-Parts Branch Transfer (Mangaluru ↔ Kundapura)
1. Workshop staff opens **Inventory**, searches for a spare part (e.g., *Air Brake Valve*).
2. Sees `Mangaluru Workshop: 0 in stock`, `Kundapura Depot: 6 in stock`.
3. Clicks **Request Stock Transfer** (`Kundapura → Mangaluru`, Qty `2`).
4. Backend creates `StockTransfer` (`Requested` → `In Transit` → `Received`), atomically updating `branch_stock` upon receipt.

## Flow 4: Trip Dispatch & Verified Arrival (Preserved)
1. Dispatcher opens **Transport Operations → Routes & Trips**, evaluates corridor feasibility, selects bus + smart-recommended driver/helper, assigns trip.
2. On departure (`POST /api/trips/{id}/depart`), bus & crew move to `En Route`. **Employee `current_location` does NOT change yet.**
3. On arrival (`POST /api/trips/{id}/verify-arrival`), destination staff verifies arrival → crew `current_location` updates to destination and rest timer starts.
