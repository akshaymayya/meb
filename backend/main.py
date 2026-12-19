from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.routers import (
    auth,
    bookings,
    company,
    compliance,
    employees,
    fleet,
    inventory,
    maintenance,
    parcels,
    reconciliation,
    routes,
    tasks,
    tenancy,
    trips,
    vehicles,
)

app = FastAPI(
    title="MEBUS Operations Platform API",
    description="Connected Transport & Parcel Operations Platform for Indian Bus Operators",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Platform Core & Company Profile
app.include_router(auth.router, prefix="/api/auth", tags=["Auth"])
app.include_router(tenancy.router, prefix="/api/tenancy", tags=["Tenancy & Services"])
app.include_router(company.router, prefix="/api/company", tags=["Company Profile"])

# Bus Operations
app.include_router(routes.router, prefix="/api/routes", tags=["Routes"])
app.include_router(fleet.router, prefix="/api/fleet", tags=["Fleet"])
app.include_router(vehicles.router, prefix="/api/vehicles", tags=["Vehicles & Bulk Onboarding"])
app.include_router(employees.router, prefix="/api/employees", tags=["Employees"])
app.include_router(trips.router, prefix="/api/trips", tags=["Trips"])
app.include_router(bookings.router, prefix="/api/bookings", tags=["Bookings"])
app.include_router(reconciliation.router, prefix="/api/reconciliation", tags=["Reconciliation"])

# Vertical-Scoped Supporting Services (Compliance, Maintenance, Inventory, Tasks)
app.include_router(compliance.router, prefix="/api/compliance", tags=["Compliance"])
app.include_router(maintenance.router, prefix="/api/maintenance", tags=["Maintenance"])
app.include_router(inventory.router, prefix="/api/inventory", tags=["Spare Parts Inventory"])
app.include_router(tasks.router, prefix="/api/tasks", tags=["Operational Tasks"])

# Parcel Operations (Org-Activated)
app.include_router(parcels.router, prefix="/api/parcels", tags=["Parcel Operations"])


@app.get("/")
def read_root():
    return {
        "status": "System Operational",
        "module": "MEBUS Operations Platform",
        "version": "2.0.0",
    }
