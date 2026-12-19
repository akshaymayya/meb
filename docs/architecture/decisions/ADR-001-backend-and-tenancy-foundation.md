# ADR-001: Backend Stack & Tenancy Foundation for MVP Prototype

**Status:** Accepted  
**Author:** Winston (System Architect)  
**Date:** 2026-12-19

## Context
Section 6 of the MEBUS Master Prompt recommends Next.js + TypeScript + Tailwind/shadcn on the frontend and NestJS + PostgreSQL + Prisma + Redis + BullMQ on the backend for cloud production. However, the existing working repository (`BUSS PROGRAM`) runs:
- **Backend:** FastAPI (Python 3.14) + SQLite (WAL mode) with working route intelligence (`intelligence.py`), smart crew advisor (`crew_advisor.py`), and verified-arrival trip lifecycle (`trips.py`).
- **Frontend:** Next.js 16.1.1 + TypeScript + Tailwind CSS v4.
- **Local Environment:** Windows developer workstation without Docker, PostgreSQL, or Redis services running.

## Decision
1. **Preserve FastAPI + Python 3.14 + SQLite (WAL)** for the local MVP prototype, refactored into clear domain modules (`tenancy`, `auth`, `fleet`, `compliance`, `maintenance`, `inventory`, `workflow`, `bookings`, `reconciliation`, `parcels`) with strict `organisation_id` tenant scoping and backend RBAC enforcement.
2. **Keep Next.js 16 + TypeScript + Tailwind CSS v4** and build a completely redesigned, independent dashboard UI with a clean component design system (`frontend/components/ui/`) modeled on shadcn/ui patterns without unnecessary heavy dependencies.
3. **Document PostgreSQL + RLS + Redis/BullMQ + OIDC** as the target production infrastructure once deployed to managed cloud, enabled by keeping SQL queries and service boundaries clean and modular.

## Consequences
- **Positive:** Zero regression of working Python route/crew algorithms; immediate local execution on Windows with zero external database daemons; fast iteration for operator testing.
- **Trade-off:** Multi-node horizontal scaling and PostgreSQL RLS require a future migration script from SQLite to PostgreSQL when moving from single-node pilot to cloud production.
