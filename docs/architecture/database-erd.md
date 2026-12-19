# MEBUS — Database Schema & Entity-Relationship Diagram

**Document Owner:** Winston (System Architect)  
**Date:** 2026-12-19

```mermaid
erDiagram
    ORGANISATIONS ||--o{ BRANCHES : has
    ORGANISATIONS ||--o| ORGANISATION_SERVICE_CONFIGS : configures
    ORGANISATIONS ||--o{ USERS : employs
    ORGANISATIONS ||--o{ BUSES : owns
    ORGANISATIONS ||--o{ EMPLOYEES : manages
    ORGANISATIONS ||--o{ TRIP_ASSIGNMENTS : schedules
    ORGANISATIONS ||--o{ PARCELS : handles
    ORGANISATIONS ||--o{ SPARE_PARTS : catalogues
    ORGANISATIONS ||--o{ OPERATIONAL_TASKS : tracks
    ORGANISATIONS ||--o{ BOOKING_RECORDS : imports
    ORGANISATIONS ||--o{ RECONCILIATION_RECORDS : audits

    BRANCHES ||--o{ BRANCH_STOCK : holds
    BRANCHES ||--o{ PARCELS : originates_or_receives
    BUSES ||--o{ TRIP_ASSIGNMENTS : assigned_to
    BUSES ||--o{ COMPLIANCE_DOCUMENTS : has
    BUSES ||--o{ MAINTENANCE_RECORDS : undergoes
    EMPLOYEES ||--o{ TRIP_ASSIGNMENTS : drives
    PARCELS ||--o{ PARCEL_SCAN_EVENTS : logs
    PARCELS ||--o{ PARCEL_EXCEPTIONS : raises
    SPARE_PARTS ||--o{ BRANCH_STOCK : stocked_in
    SPARE_PARTS ||--o{ STOCK_TRANSFERS : moved_via
```

## Key Tables Added Beyond Legacy `mefleet.db`
- `organisations` (`id`, `name`, `code`, `headquarters_city`, `created_at`)
- `branches` (`id`, `organisation_id`, `name`, `city`, `branch_type`, `address`, `contact_phone`, `handles_parcels`, `has_workshop`, `is_active`)
- `organisation_service_configs` (`organisation_id` PK, `parcel_enabled`, `parcel_service_type`, `parcel_branch_ids`, `branch_to_branch_enabled`, `doorstep_enabled`, `qr_scanning_practice`, `track_every_transfer`, `responsible_department`, `onboarding_completed`, `updated_at`)
- `users` (`id`, `organisation_id`, `branch_id`, `name`, `email`, `role`, `password_hash`, `is_active`)
- `compliance_documents` (`id`, `organisation_id`, `bus_id`, `doc_type`, `document_number`, `issued_date`, `expiry_date`, `status`, `notes`)
- `maintenance_records` (`id`, `organisation_id`, `bus_id`, `branch_id`, `service_type`, `description`, `cost`, `status`, `scheduled_date`, `completed_date`)
- `spare_parts`, `branch_stock`, `stock_transfers` (Inventory domain, strictly separated from `parcels`)
- `parcels`, `parcel_scan_events`, `parcel_exceptions` (Parcel Operations domain)
- `booking_records`, `reconciliation_records` (Ticketing adapter & Finance reconciliation)
- `operational_tasks` (Shared Workflow task board)

## 3. Product Redesign & Vertical-Scoped Schema Extensions
- `buses` extended with `operational_vertical` (`bus` | `parcel`), `vehicle_category`, `vehicle_usage`, `registration_date`, `rto_state`, `manufacturer`, `chassis_manufacturer`, `body_manufacturer`, `chassis_number`, `vin`, `engine_number`, `body_code`, `seater_count`, `sleeper_berth_count`, `fuel_type`, `gross_weight_kg`, `payload_capacity_kg`, `dimensions`, `body_configuration`, `axle_count`, `insurance_provider`, `insurance_policy_number`, `insurance_type`, `insurance_start_date`, `insurance_expiry_date`, `insurance_idv`, `permit_type`, `permit_number`, `permit_authority`, `permit_start_date`, `permit_expiry_date`, `permit_region`, `qr_payload`
- `vehicle_documents` (`id`, `organisation_id`, `bus_id`, `doc_category`, `filename`, `file_size_bytes`, `extraction_status`, `extracted_reg_number`, `extracted_expiry_date`, `validation_status`, `validation_messages_json`, `uploaded_by`, `confirmed_by_user`, `created_at`)
- `vehicle_vertical_assignments` (`id`, `organisation_id`, `bus_id`, `from_vertical`, `to_vertical`, `reason`, `assigned_by`, `created_at`) — auditable vertical reassignment history without duplicating vehicle rows
- `vehicle_registration_batches` & `vehicle_registration_forms` — sequential `Form 1 of N` bulk vehicle registration with draft persistence and per-form validation/submission status
- `document_checklist_configs` — organisation- and category-configurable RTO document requirements
- `stock_movements` (`id`, `organisation_id`, `part_id`, `branch_id`, `movement_type`, `quantity_delta`, `reference_id`, `notes`, `performed_by`, `created_at`) — immutable spare-parts stock movement audit log
- `compliance_documents`, `maintenance_records`, `spare_parts`, `employees` extended with `operational_vertical` (`bus` | `parcel` | `shared`)
