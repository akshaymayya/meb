# MEBUS — Design System & Tokens

**Document Owner:** Sally (UX/UI Designer)  
**Date:** 2026-12-19

## 1. Visual Direction
Clean, high-contrast operational console built for Indian transport dispatchers and branch staff—dense enough for real operational tables and timelines, calm enough for 12-hour depot shifts.

## 2. Color Tokens
- **Canvas Background:** `#f4f5f7` (`bg-slate-50`)
- **Surface Card:** `#ffffff` with `1px solid #e2e8f0` (`border-slate-200`)
- **Primary Brand Accent (Operations Indigo/Slate):** `#0f172a` (primary dark chrome) & `#059669` (emerald operational active/verified state)
- **Workspace Accent:**
  - Transport Operations: Emerald `#059669`
  - Parcel Operations: Amber/Orange `#d97706`
- **Semantic Status Badges:**
  - `Available` / `Valid` / `Matched` / `Delivered`: Emerald (`bg-emerald-50 text-emerald-700 border-emerald-200`)
  - `En Route` / `In Transit` / `Under Review`: Blue (`bg-blue-50 text-blue-700 border-blue-200`)
  - `Expiring Soon` / `Discrepancy Flagged` / `Awaiting Loading`: Amber (`bg-amber-50 text-amber-700 border-amber-200`)
  - `Maintenance` / `Expired` / `Exception`: Rose (`bg-rose-50 text-rose-700 border-rose-200`)

## 3. Typography & Layout
- **Sans:** `Geist Sans` / system sans for labels and headings.
- **Mono (`tabular-nums`):** `Geist Mono` for vehicle plates (`KA-19-AB-1234`), parcel IDs (`PKT-1042`), currency (`₹`), timestamps, and variances.
- **Responsive Breakpoints:** Collapsible mobile drawer sidebar (`< lg`), persistent `240px` left workspace navigation (`lg+`), `max-w-7xl` fluid content grid.
- **Demo Data Labelling:** Any synthetic/adapter data (e.g., Bitla/redBus simulated bookings, demo settlements) must render an explicit `DEMO DATA` or `ADAPTER PREVIEW` pill.
