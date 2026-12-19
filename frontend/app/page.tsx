"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import MebusShell, { DemoUserOption, NavItem, WorkspaceType } from "../components/mebus/MebusShell";
import ParcelActivationGate from "../components/mebus/ParcelActivationGate";
import TransportOverview from "../components/mebus/TransportOverview";
import RoutesAndTripsView from "../components/mebus/RoutesAndTripsView";
import BookingsAndReconView from "../components/mebus/BookingsAndReconView";
import SharedServicesViews from "../components/mebus/SharedServicesViews";
import ParcelWorkspaceView from "../components/mebus/ParcelWorkspaceView";
import CompanyProfileView from "../components/mebus/CompanyProfileView";
import VehicleManagementView from "../components/mebus/VehicleManagementView";
import { apiFetch } from "../lib/api";

const BUS_NAV_FULL: NavItem[] = [
  { id: "overview", label: "Overview" },
  { id: "routes-trips", label: "Routes & Trips" },
  { id: "bookings", label: "Bookings" },
  { id: "reconciliation", label: "Reconciliation" },
  { id: "bus-fleet", label: "Bus Fleet" },
  { id: "bus-compliance", label: "Bus Compliance" },
  { id: "bus-maintenance", label: "Bus Maintenance" },
  { id: "bus-inventory", label: "Bus Inventory" },
  { id: "tasks", label: "Tasks" },
  { id: "reports", label: "Reports" },
];

const BUS_NAV_GROUND: NavItem[] = [
  { id: "overview", label: "Overview" },
  { id: "routes-trips", label: "Routes & Trips" },
  { id: "bus-fleet", label: "Bus Fleet" },
  { id: "bus-maintenance", label: "Bus Maintenance" },
  { id: "tasks", label: "Tasks" },
];

const PARCEL_NAV_FULL: NavItem[] = [
  { id: "parcel-overview", label: "Overview" },
  { id: "parcel-list", label: "Parcels" },
  { id: "parcel-tracking", label: "Parcel Tracking" },
  { id: "parcel-scan", label: "QR / Barcode Scanning" },
  { id: "parcel-loading", label: "Route & Loading" },
  { id: "parcel-transfers", label: "Branch Transfers" },
  { id: "parcel-fleet", label: "Parcel Fleet" },
  { id: "parcel-compliance", label: "Vehicle Compliance" },
  { id: "parcel-maintenance", label: "Vehicle Maintenance" },
  { id: "parcel-inventory", label: "Inventory" },
  { id: "tasks", label: "Tasks" },
  { id: "reports", label: "Reports" },
  { id: "parcel-settings", label: "Parcel Settings" },
];

const PARCEL_NAV_GROUND: NavItem[] = [
  { id: "parcel-overview", label: "Overview" },
  { id: "parcel-scan", label: "QR / Barcode Scanning" },
  { id: "parcel-loading", label: "Route & Loading" },
  { id: "parcel-transfers", label: "Branch Transfers" },
  { id: "parcel-inventory", label: "Inventory" },
  { id: "tasks", label: "Tasks" },
];

export default function MebusPlatformPage() {
  const [workspace, setWorkspace] = useState<WorkspaceType>("bus");
  const [activeNav, setActiveNav] = useState<string>("overview");
  const [token, setToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<DemoUserOption | null>(null);
  const [demoUsers, setDemoUsers] = useState<DemoUserOption[]>([]);
  const [parcelConfig, setParcelConfig] = useState<any>({ parcel_enabled: false });
  const [loading, setLoading] = useState(true);

  const [buses, setBuses] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [trips, setTrips] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [compliance, setCompliance] = useState<any[]>([]);
  const [maintenance, setMaintenance] = useState<any[]>([]);
  const [parts, setParts] = useState<any[]>([]);
  const [transfers, setTransfers] = useState<any[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [bookings, setBookings] = useState<any[]>([]);
  const [reconciliations, setReconciliations] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [parcels, setParcels] = useState<any[]>([]);
  const [parcelExceptions, setParcelExceptions] = useState<any[]>([]);

  const loginAs = useCallback(async (email: string) => {
    const res = await apiFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password: "demo123" }),
    });
    setToken(res.access_token);
    setCurrentUser(res.user);
    return res.access_token as string;
  }, []);

  const loadAllData = useCallback(async (authToken: string) => {
    const [
      pCfg,
      brList,
      busList,
      empList,
      tripList,
      compList,
      mntList,
      partList,
      trList,
      mvList,
      bkgList,
      recList,
      tskList,
    ] = await Promise.all([
      apiFetch("/api/tenancy/services/parcel", {}, authToken),
      apiFetch("/api/tenancy/branches", {}, authToken),
      apiFetch("/api/fleet", {}, authToken),
      apiFetch("/api/employees", {}, authToken),
      apiFetch("/api/trips", {}, authToken),
      apiFetch("/api/compliance", {}, authToken),
      apiFetch("/api/maintenance", {}, authToken),
      apiFetch("/api/inventory/parts", {}, authToken),
      apiFetch("/api/inventory/transfers", {}, authToken),
      apiFetch("/api/inventory/movements", {}, authToken),
      apiFetch("/api/bookings", {}, authToken),
      apiFetch("/api/reconciliation", {}, authToken),
      apiFetch("/api/tasks", {}, authToken),
    ]);

    setParcelConfig(pCfg);
    setBranches(brList);
    setBuses(busList);
    setEmployees(empList);
    setTrips(tripList);
    setCompliance(compList);
    setMaintenance(mntList);
    setParts(partList);
    setTransfers(trList);
    setMovements(Array.isArray(mvList) ? mvList : []);
    setBookings(Array.isArray(bkgList) ? bkgList : bkgList.items || []);
    setReconciliations(recList);
    setTasks(tskList);

    if (pCfg?.parcel_enabled) {
      const [pclList, excList] = await Promise.all([
        apiFetch("/api/parcels", {}, authToken),
        apiFetch("/api/parcels/exceptions/list", {}, authToken),
      ]);
      setParcels(pclList);
      setParcelExceptions(excList);
    } else {
      setParcels([]);
      setParcelExceptions([]);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const users = await apiFetch<DemoUserOption[]>("/api/auth/demo-users");
        setDemoUsers(users);
        const defaultEmail = users[0]?.email || "owner@sugamademo.in";
        const tok = await loginAs(defaultEmail);
        await loadAllData(tok);
      } catch (e) {
        console.error("Failed to initialize MEBUS platform:", e);
      } finally {
        setLoading(false);
      }
    })();
  }, [loginAs, loadAllData]);

  const handleSwitchUser = async (email: string) => {
    setLoading(true);
    try {
      const tok = await loginAs(email);
      await loadAllData(tok);
      if (workspace === "bus") setActiveNav("overview");
      else if (workspace === "parcel") setActiveNav("parcel-overview");
      else setActiveNav("company-profile");
    } finally {
      setLoading(false);
    }
  };

  const handleWorkspaceChange = (ws: WorkspaceType) => {
    setWorkspace(ws);
    if (ws === "bus") setActiveNav("overview");
    else if (ws === "parcel") setActiveNav("parcel-overview");
    else setActiveNav("company-profile");
  };

  const alertCount =
    compliance.filter((c) => c.status === "Expired" || c.status === "Expiring Soon").length +
    reconciliations.filter((r) => r.status === "Discrepancy Flagged").length +
    parcelExceptions.filter((e) => e.status !== "Resolved").length;

  const navItems = useMemo(() => {
    const isGround = currentUser?.role === "Ground Staff";
    if (workspace === "company") {
      return [{ id: "company-profile", label: "Company Profile" }];
    }
    if (workspace === "bus") {
      return isGround ? BUS_NAV_GROUND : BUS_NAV_FULL;
    }
    if (!parcelConfig?.parcel_enabled) return [];
    return isGround ? PARCEL_NAV_GROUND : PARCEL_NAV_FULL;
  }, [workspace, currentUser?.role, parcelConfig?.parcel_enabled]);

  if (loading && !token) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f5f5f5] text-xs font-mono text-[#747474]">
        Initializing MeBus Operations Platform...
      </div>
    );
  }

  return (
    <MebusShell
      workspace={workspace}
      onWorkspaceChange={handleWorkspaceChange}
      activeNav={activeNav}
      onNavChange={setActiveNav}
      navItems={navItems}
      currentUser={currentUser}
      demoUsers={demoUsers}
      onSwitchUser={handleSwitchUser}
      parcelEnabled={Boolean(parcelConfig?.parcel_enabled)}
      alertCount={alertCount}
    >
      {workspace === "company" ? (
        <CompanyProfileView
          token={token!}
          userRole={currentUser?.role || "Office Staff"}
          onOpenWorkspace={(ws) => handleWorkspaceChange(ws)}
        />
      ) : workspace === "parcel" && !parcelConfig?.parcel_enabled ? (
        <ParcelActivationGate
          token={token!}
          userRole={currentUser?.role || "Office Staff"}
          branches={branches}
          onActivated={async () => {
            await loadAllData(token!);
            setActiveNav("parcel-overview");
          }}
          onCancel={() => handleWorkspaceChange("bus")}
        />
      ) : activeNav === "bus-fleet" || activeNav === "parcel-fleet" ? (
        <VehicleManagementView
          vertical={activeNav === "parcel-fleet" ? "parcel" : "bus"}
          token={token!}
          userRole={currentUser?.role || "Office Staff"}
          onRefreshParent={() => loadAllData(token!)}
        />
      ) : activeNav === "overview" ? (
        <TransportOverview
          userRole={currentUser?.role || "Office Staff"}
          organisationName={currentUser?.organisation_name || "Organisation"}
          branchName={currentUser?.branch_name}
          buses={buses}
          trips={trips}
          compliance={compliance}
          maintenance={maintenance}
          reconciliations={reconciliations}
          tasks={tasks}
          bookings={bookings}
          onRefresh={() => loadAllData(token!)}
          onNavigate={setActiveNav}
        />
      ) : activeNav === "routes-trips" ? (
        <RoutesAndTripsView
          token={token!}
          buses={buses}
          trips={trips}
          employees={employees}
          onRefresh={() => loadAllData(token!)}
        />
      ) : activeNav === "bookings" || activeNav === "reconciliation" ? (
        <BookingsAndReconView
          mode={activeNav}
          token={token!}
          userRole={currentUser?.role || "Office Staff"}
          bookings={bookings}
          reconciliations={reconciliations}
          onRefresh={() => loadAllData(token!)}
        />
      ) : activeNav === "bus-compliance" ||
        activeNav === "parcel-compliance" ||
        activeNav === "bus-maintenance" ||
        activeNav === "parcel-maintenance" ||
        activeNav === "bus-inventory" ||
        activeNav === "parcel-inventory" ||
        activeNav === "tasks" ||
        activeNav === "reports" ? (
        <SharedServicesViews
          section={
            activeNav === "bus-compliance" || activeNav === "parcel-compliance"
              ? "compliance"
              : activeNav === "bus-maintenance" || activeNav === "parcel-maintenance"
              ? "maintenance"
              : activeNav === "bus-inventory" || activeNav === "parcel-inventory"
              ? "inventory"
              : activeNav
          }
          vertical={workspace === "parcel" ? "parcel" : "bus"}
          token={token!}
          buses={buses}
          branches={branches}
          compliance={compliance}
          maintenance={maintenance}
          parts={parts}
          transfers={transfers}
          movements={movements}
          tasks={tasks}
          trips={trips}
          onRefresh={() => loadAllData(token!)}
        />
      ) : (
        <ParcelWorkspaceView
          section={activeNav}
          token={token!}
          userRole={currentUser?.role || "Office Staff"}
          parcelConfig={parcelConfig}
          parcels={parcels}
          exceptions={parcelExceptions}
          branches={branches}
          buses={buses}
          onRefresh={() => loadAllData(token!)}
          onDeactivated={async () => {
            await loadAllData(token!);
            handleWorkspaceChange("bus");
          }}
          onNavigate={setActiveNav}
        />
      )}
    </MebusShell>
  );
}
