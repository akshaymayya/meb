"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import {
  AlertTriangle,
  ArrowRight,
  Bus,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileWarning,
  Plus,
  RefreshCw,
  ShieldCheck,
  Ticket,
  Wrench,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import CorridorRevenueChart from "./CorridorRevenueChart";

interface TransportOverviewProps {
  userRole: string;
  organisationName: string;
  branchName?: string;
  buses: any[];
  trips: any[];
  compliance: any[];
  maintenance: any[];
  reconciliations: any[];
  tasks: any[];
  bookings: any[];
  onRefresh: () => void;
  onNavigate: (tab: string) => void;
}

interface AttentionItem {
  id: string;
  title: string;
  entity: string;
  priority: "Critical" | "High" | "Medium" | "Resolved";
  status: string;
  assignedTo: string;
  date: string;
  actionLabel: string;
  targetTab: string;
  resolved: boolean;
}

export default function TransportOverview({
  userRole,
  organisationName,
  branchName,
  buses,
  trips,
  compliance,
  maintenance,
  reconciliations,
  tasks,
  bookings,
  onRefresh,
  onNavigate,
}: TransportOverviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dateFilter, setDateFilter] = useState<"all" | "today">("all");
  const [attentionFilter, setAttentionFilter] = useState<"All" | "Critical" | "Pending" | "Resolved">("All");
  const [tripStatusFilter, setTripStatusFilter] = useState<string>("All");
  const [routeSearch, setRouteSearch] = useState<string>("");
  const [lastUpdated, setLastUpdated] = useState<string>(() =>
    new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  );

  const isGroundStaff = userRole === "Ground Staff";
  const todayIso = new Date().toISOString().slice(0, 10);

  // Filtered trips
  const visibleTrips = useMemo(() => {
    return trips.filter((t) => {
      if (dateFilter === "today" && t.travel_date !== todayIso) return false;
      if (tripStatusFilter !== "All" && t.status !== tripStatusFilter) return false;
      if (routeSearch.trim()) {
        const q = routeSearch.toLowerCase();
        const match =
          `${t.route_source} ${t.route_destination} ${t.bus_plate || ""} ${t.driver_name || ""}`
            .toLowerCase()
            .includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [trips, dateFilter, tripStatusFilter, routeSearch, todayIso]);

  // Operational metrics
  const inProgressTrips = trips.filter((t) => t.status === "En Route").length;
  const awaitingDispatchTrips = trips.filter((t) => t.status === "Scheduled").length;
  const completedTrips = trips.filter((t) => t.status === "Completed").length;

  const availableBuses = buses.filter((b) => b.status === "Available").length;
  const assignedBuses = buses.filter((b) => b.status === "On Route").length;
  const maintenanceBuses = buses.filter((b) => b.status === "Maintenance").length;

  const expiredDocs = compliance.filter((c) => c.status === "Expired").length;
  const expiringSoonDocs = compliance.filter((c) => c.status === "Expiring Soon").length;

  const matchedRecon = reconciliations.filter((r) => r.status === "Matched" || r.status === "Approved").length;
  const flaggedRecon = reconciliations.filter((r) => r.status === "Discrepancy Flagged" || r.status === "Under Review").length;
  const demoBookingTotal = bookings.reduce((acc, b) => acc + (b.gross_amount || 0), 0);

  // Unified "Needs Attention" Operational Centre
  const attentionItems: AttentionItem[] = useMemo(() => {
    const items: AttentionItem[] = [];

    compliance
      .filter((c) => c.status === "Expired" || c.status === "Expiring Soon")
      .forEach((c) => {
        items.push({
          id: `comp-${c.id}`,
          title: `${c.doc_type} ${c.status}`,
          entity: `${c.plate_number} (${c.document_number})`,
          priority: c.status === "Expired" ? "Critical" : "High",
          status: c.status,
          assignedTo: "Compliance Desk",
          date: c.expiry_date,
          actionLabel: "Review Document",
          targetTab: "bus-compliance",
          resolved: false,
        });
      });

    if (!isGroundStaff) {
      reconciliations
        .filter((r) => r.status === "Discrepancy Flagged" || r.status === "Under Review")
        .forEach((r) => {
          items.push({
            id: `recon-${r.id}`,
            title: `Settlement variance (₹${Math.abs(r.variance_amount).toLocaleString("en-IN")})`,
            entity: `${r.route_name} · ${r.period_label}`,
            priority: "High",
            status: r.status,
            assignedTo: "Finance / Owner",
            date: r.created_at?.slice(0, 10) || todayIso,
            actionLabel: "Open Reconciliation",
            targetTab: "reconciliation",
            resolved: false,
          });
        });
    }

    maintenance
      .filter((m) => m.status !== "Completed")
      .forEach((m) => {
        items.push({
          id: `mnt-${m.id}`,
          title: `${m.service_type} (${m.status})`,
          entity: `${m.plate_number} · ${m.branch_name || "Workshop"}`,
          priority: m.status === "In Progress" ? "High" : "Medium",
          status: m.status,
          assignedTo: "Workshop Team",
          date: m.scheduled_date,
          actionLabel: "View Maintenance",
          targetTab: "bus-maintenance",
          resolved: false,
        });
      });

    trips
      .filter((t) => t.status === "Scheduled")
      .forEach((t) => {
        items.push({
          id: `trip-${t.id}`,
          title: `Trip awaiting departure confirmation`,
          entity: `${t.route_source} → ${t.route_destination} (${t.bus_plate || t.bus_id})`,
          priority: "Medium",
          status: "Scheduled",
          assignedTo: t.driver_name || "Depot Staff",
          date: t.travel_date,
          actionLabel: "Manage Trip",
          targetTab: "routes-trips",
          resolved: false,
        });
      });

    tasks.forEach((tsk) => {
      const isResolved = tsk.status === "Resolved";
      items.push({
        id: `task-${tsk.id}`,
        title: tsk.title,
        entity: tsk.category,
        priority: isResolved ? "Resolved" : (tsk.priority as any) || "Medium",
        status: tsk.status,
        assignedTo: tsk.assigned_to || "Unassigned",
        date: tsk.due_date || todayIso,
        actionLabel: isResolved ? "View Log" : "Open Task",
        targetTab: "tasks",
        resolved: isResolved,
      });
    });

    return items;
  }, [compliance, reconciliations, maintenance, trips, tasks, isGroundStaff, todayIso]);

  const filteredAttention = useMemo(() => {
    return attentionItems.filter((item) => {
      if (attentionFilter === "Critical") return !item.resolved && item.priority === "Critical";
      if (attentionFilter === "Pending") return !item.resolved;
      if (attentionFilter === "Resolved") return item.resolved;
      return !item.resolved; // Default "All" shows active/unresolved operational items first
    });
  }, [attentionItems, attentionFilter]);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from(".ops-summary-card", {
        y: 8,
        opacity: 0,
        duration: 0.35,
        stagger: 0.05,
        ease: "power2.out",
        clearProps: "transform,opacity",
      });
    }, containerRef);
    return () => ctx.revert();
  }, []);

  const handleRefresh = () => {
    onRefresh();
    setLastUpdated(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
  };

  return (
    <div ref={containerRef} className="space-y-6">
      {/* A. Operational Dashboard Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-2 border-b border-[#ececee]">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[11px] font-medium uppercase tracking-wider text-[#747474]">
              {organisationName} {branchName ? `· ${branchName}` : ""}
            </span>
            <Badge variant="outline" className="text-[10px] bg-[#f4f4f5] text-[#646871]">
              {userRole}
            </Badge>
          </div>
          <h1 className="text-[24px] font-medium tracking-[-0.02em] text-[#202020] leading-tight">
            Bus Operations
          </h1>
          <p className="text-[14px] text-[#747474] mt-1">
            Your operational overview across bus routes, trips, passenger fleet and business performance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="h-9 px-2.5 rounded-[9px] bg-white shadow-[inset_0_0_0_1px_#e8e8e8] flex items-center gap-1.5 text-xs text-[#6c6c6c]">
            <Calendar className="w-3.5 h-3.5 text-[#8b8b8b]" />
            <select
              aria-label="Date filter"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value as any)}
              className="bg-transparent focus:outline-none cursor-pointer font-medium text-[#202020]"
            >
              <option value="all">All Active Dates</option>
              <option value="today">Today ({todayIso})</option>
            </select>
          </div>

          <button
            onClick={handleRefresh}
            className="h-9 px-3 rounded-[9px] bg-white shadow-[inset_0_0_0_1px_#e8e8e8] hover:bg-[#f4f4f5] flex items-center gap-1.5 text-xs font-medium text-[#4d4d52] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Updated {lastUpdated}</span>
          </button>

          {!isGroundStaff && (
            <button
              onClick={() => onNavigate("routes-trips")}
              className="h-9 px-4 rounded-full bg-[#fd4b23] hover:bg-[#e43f1a] text-white flex items-center gap-1.5 text-xs font-medium transition cursor-pointer shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Dispatch Trip</span>
            </button>
          )}
        </div>
      </div>

      {/* Role-Specific Shift Note for Ground Staff */}
      {isGroundStaff && (
        <div className="rounded-[14px] bg-[#f4f4f5] border border-[#e8e8eb] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-[#202020]">
              Ground Staff Operations View
            </div>
            <div className="text-xs text-[#646871] mt-0.5">
              Focused on trip departure/arrival confirmations, vehicle readiness, and assigned depot tasks. Financial reconciliation is restricted to office & owner roles.
            </div>
          </div>
          <Button size="sm" onClick={() => onNavigate("routes-trips")} className="bg-[#202020] text-white shrink-0">
            Verify Departures & Arrivals
          </Button>
        </div>
      )}

      {/* B. Operational Summary Cards (2 balanced rows, not squeezed into 1) */}
      <div className="space-y-4">
        {/* Primary Row: Core Operations */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Active Trips */}
          <div
            onClick={() => onNavigate("routes-trips")}
            className="ops-summary-card rounded-[14px] bg-[#f4f4f5] shadow-[inset_0_0_0_1px_#e8e8eb] p-[4px] cursor-pointer hover:shadow-[inset_0_0_0_1px_#fd4b23] transition"
          >
            <div className="flex items-center justify-between px-3 py-2 text-[#7d818c] text-xs font-medium">
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#fd4b23]" />
                Active Trips
              </span>
              <span className="text-[11px] text-[#202020] font-mono">{trips.length} total</span>
            </div>
            <div className="rounded-[10px] bg-white p-3.5 grid grid-cols-3 gap-2 text-center shadow-[0_0_1px_rgba(0,0,0,0.12)]">
              <div>
                <div className="text-lg font-medium font-mono text-[#202020]">{inProgressTrips}</div>
                <div className="text-[11px] text-[#747474]">In Progress</div>
              </div>
              <div>
                <div className="text-lg font-medium font-mono text-[#fd4b23]">{awaitingDispatchTrips}</div>
                <div className="text-[11px] text-[#747474]">Awaiting</div>
              </div>
              <div>
                <div className="text-lg font-medium font-mono text-[#18b170]">{completedTrips}</div>
                <div className="text-[11px] text-[#747474]">Completed</div>
              </div>
            </div>
          </div>

          {/* Fleet Readiness */}
          <div
            onClick={() => onNavigate("bus-fleet")}
            className="ops-summary-card rounded-[14px] bg-[#f4f4f5] shadow-[inset_0_0_0_1px_#e8e8eb] p-[4px] cursor-pointer hover:shadow-[inset_0_0_0_1px_#18b170] transition"
          >
            <div className="flex items-center justify-between px-3 py-2 text-[#7d818c] text-xs font-medium">
              <span className="flex items-center gap-1.5">
                <Bus className="w-3.5 h-3.5 text-[#18b170]" />
                Fleet Readiness
              </span>
              <span className="text-[11px] text-[#202020] font-mono">{buses.length} vehicles</span>
            </div>
            <div className="rounded-[10px] bg-white p-3.5 grid grid-cols-3 gap-2 text-center shadow-[0_0_1px_rgba(0,0,0,0.12)]">
              <div>
                <div className="text-lg font-medium font-mono text-[#18b170]">{availableBuses}</div>
                <div className="text-[11px] text-[#747474]">Available</div>
              </div>
              <div>
                <div className="text-lg font-medium font-mono text-blue-600">{assignedBuses}</div>
                <div className="text-[11px] text-[#747474]">On Route</div>
              </div>
              <div>
                <div className="text-lg font-medium font-mono text-rose-600">{maintenanceBuses}</div>
                <div className="text-[11px] text-[#747474]">Maintenance</div>
              </div>
            </div>
          </div>

          {/* Compliance Health */}
          <div
            onClick={() => onNavigate("bus-compliance")}
            className="ops-summary-card rounded-[14px] bg-[#f4f4f5] shadow-[inset_0_0_0_1px_#e8e8eb] p-[4px] cursor-pointer hover:shadow-[inset_0_0_0_1px_#f3c83d] transition"
          >
            <div className="flex items-center justify-between px-3 py-2 text-[#7d818c] text-xs font-medium">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                Compliance Health
              </span>
              <span className="text-[11px] text-[#202020] font-mono">{compliance.length} docs</span>
            </div>
            <div className="rounded-[10px] bg-white p-3.5 grid grid-cols-3 gap-2 text-center shadow-[0_0_1px_rgba(0,0,0,0.12)]">
              <div>
                <div className="text-lg font-medium font-mono text-rose-600">{expiredDocs}</div>
                <div className="text-[11px] text-[#747474]">Expired</div>
              </div>
              <div>
                <div className="text-lg font-medium font-mono text-amber-600">{expiringSoonDocs}</div>
                <div className="text-[11px] text-[#747474]">Expiring Soon</div>
              </div>
              <div>
                <div className="text-lg font-medium font-mono text-[#18b170]">
                  {compliance.length - expiredDocs - expiringSoonDocs}
                </div>
                <div className="text-[11px] text-[#747474]">Valid</div>
              </div>
            </div>
          </div>
        </div>

        {/* Secondary Row: Bookings & Reconciliation (Hidden for Ground Staff) */}
        {!isGroundStaff && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div
              onClick={() => onNavigate("bookings")}
              className="ops-summary-card rounded-[14px] bg-white shadow-[inset_0_0_0_1px_#eaeaea] p-4 flex items-center justify-between cursor-pointer hover:border-[#fd4b23] transition"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Ticket className="w-4 h-4 text-[#7d818c]" />
                  <span className="text-xs font-medium text-[#7d818c]">Booking Overview</span>
                  <Badge variant="outline" className="text-[9px] bg-amber-50 text-amber-800 border-amber-200">
                    DEMO / ADAPTER
                  </Badge>
                </div>
                <div className="text-xl font-medium font-mono text-[#202020]">
                  {bookings.length} records · ₹{demoBookingTotal.toLocaleString("en-IN")}
                </div>
                <div className="text-[11.5px] text-[#747474]">
                  Sources: Bitla Adapter (Sample), CSV Import · Synced
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#a6a6a6]" />
            </div>

            <div
              onClick={() => onNavigate("reconciliation")}
              className="ops-summary-card rounded-[14px] bg-white shadow-[inset_0_0_0_1px_#eaeaea] p-4 flex items-center justify-between cursor-pointer hover:border-[#fd4b23] transition"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-[#7d818c]" />
                  <span className="text-xs font-medium text-[#7d818c]">Financial Reconciliation</span>
                  <Badge variant="outline" className="text-[9px] bg-amber-50 text-amber-800 border-amber-200">
                    DEMO DATA
                  </Badge>
                </div>
                <div className="text-xl font-medium font-mono text-[#202020]">
                  {flaggedRecon} awaiting review · {matchedRecon} matched
                </div>
                <div className="text-[11.5px] text-[#747474]">
                  Discrepancies require authorised staff verification before approval
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#a6a6a6]" />
            </div>
          </div>
        )}
      </div>

      {/* C. Operational Attention Centre ("Needs Attention") */}
      <div className="rounded-[20px] bg-[#fefefe] shadow-[inset_0_0_0_1.1px_#eaeaea] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[17px] font-medium text-[#141417] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#fd4b23]" />
              Needs Attention
            </h2>
            <p className="text-xs text-[#6b6b70] mt-0.5">
              Actionable operational issues, compliance expiries, pending dispatches, and settlement reviews.
            </p>
          </div>

          <div className="flex items-center gap-1 bg-[#f4f4f5] p-1 rounded-[9px]">
            {(["All", "Critical", "Pending", "Resolved"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setAttentionFilter(f)}
                className={`px-2.5 py-1 rounded-[6px] text-xs font-medium transition cursor-pointer ${
                  attentionFilter === f
                    ? "bg-white text-[#202020] shadow-2xs"
                    : "text-[#646871] hover:text-[#202020]"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        {filteredAttention.length === 0 ? (
          <div className="py-8 text-center rounded-[12px] bg-[#f8f9fa] border border-dashed border-[#e2e2e5]">
            <CheckCircle2 className="w-6 h-6 text-[#18b170] mx-auto mb-2" />
            <div className="text-sm font-medium text-[#202020]">
              No {attentionFilter.toLowerCase()} operational issues
            </div>
            <div className="text-xs text-[#747474] mt-0.5">
              Everything in this queue is clear right now.
            </div>
          </div>
        ) : (
          <div className="divide-y divide-[#f0f0f2] border border-[#ececee] rounded-[12px] overflow-hidden">
            {filteredAttention.map((item) => (
              <div
                key={item.id}
                className="p-3.5 bg-white hover:bg-[#fafafa] flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant="outline"
                      className={
                        item.priority === "Critical"
                          ? "bg-rose-50 text-rose-700 border-rose-200 text-[10px]"
                          : item.priority === "High"
                          ? "bg-amber-50 text-amber-800 border-amber-200 text-[10px]"
                          : item.resolved
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                          : "bg-slate-100 text-slate-700 text-[10px]"
                      }
                    >
                      {item.priority}
                    </Badge>
                    <span className="text-[13.5px] font-medium text-[#202020]">{item.title}</span>
                  </div>
                  <div className="text-xs text-[#6b6b70]">
                    {item.entity} · Owner: {item.assignedTo} · Date: <span className="font-mono">{item.date}</span>
                  </div>
                </div>

                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => onNavigate(item.targetTab)}
                  className="shrink-0 self-start sm:self-auto"
                >
                  {item.actionLabel}
                  <ArrowRight className="w-3 h-3" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* D. Routes and Trip Activity */}
      <div className="rounded-[20px] bg-[#fefefe] shadow-[inset_0_0_0_1.1px_#eaeaea] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[17px] font-medium text-[#141417]">Routes & Trip Activity</h2>
            <p className="text-xs text-[#6b6b70]">
              Scheduled departures, active transit, and completed trips with vehicle assignments.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={routeSearch}
              onChange={(e) => setRouteSearch(e.target.value)}
              placeholder="Filter route or vehicle..."
              className="w-44 h-8 text-xs"
            />
            <select
              value={tripStatusFilter}
              onChange={(e) => setTripStatusFilter(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
            >
              <option value="All">All Statuses</option>
              <option value="Scheduled">Scheduled</option>
              <option value="En Route">En Route</option>
              <option value="Completed">Completed</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Route</TableHead>
              <TableHead>Schedule</TableHead>
              <TableHead>Vehicle & Crew</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleTrips.slice(0, 6).map((t) => (
              <TableRow key={t.id}>
                <TableCell className="font-medium text-[#202020]">
                  {t.route_source} → {t.route_destination}
                </TableCell>
                <TableCell className="font-mono text-xs text-[#6b6b70]">
                  {t.travel_date} · {t.departure_time}
                </TableCell>
                <TableCell className="text-xs">
                  {t.bus_plate || t.bus_id} · {t.driver_name || t.driver_id}
                </TableCell>
                <TableCell>
                  <Badge variant="outline" className="text-[10px]">
                    {t.status}
                  </Badge>
                </TableCell>
                <TableCell>
                  <Button size="xs" variant="ghost" onClick={() => onNavigate("routes-trips")}>
                    Inspect <ArrowRight className="w-3 h-3" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {visibleTrips.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-6 text-center text-xs text-[#747474]">
                  No trips match the selected filters. Dispatch a trip from Routes & Trips.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* F. Compact Fleet & Compliance Shared-Services Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-[18px] bg-white shadow-[inset_0_0_0_1px_#eaeaea] p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#f4f4f5] flex items-center justify-center">
              <Wrench className="w-4 h-4 text-[#202020]" />
            </div>
            <div>
              <div className="text-sm font-medium text-[#202020]">Fleet & Maintenance</div>
              <div className="text-xs text-[#6b6b70]">
                {availableBuses} available · {maintenanceBuses} in workshop · {maintenance.filter((m) => m.status !== "Completed").length} active jobs
              </div>
            </div>
          </div>
          <Button size="xs" variant="outline" onClick={() => onNavigate("bus-maintenance")}>
            Open
          </Button>
        </div>

        <div className="rounded-[18px] bg-white shadow-[inset_0_0_0_1px_#eaeaea] p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#f4f4f5] flex items-center justify-center">
              <FileWarning className="w-4 h-4 text-[#fd4b23]" />
            </div>
            <div>
              <div className="text-sm font-medium text-[#202020]">Compliance Documents</div>
              <div className="text-xs text-[#6b6b70]">
                {expiredDocs} expired · {expiringSoonDocs} expiring within 30 days
              </div>
            </div>
          </div>
          <Button size="xs" variant="outline" onClick={() => onNavigate("bus-compliance")}>
            Open
          </Button>
        </div>
      </div>

      {/* G. Business Insights (Moved BELOW Immediate Operational Sections) */}
      {!isGroundStaff && (
        <div className="pt-2 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[16px] font-medium text-[#202020]">Business Insights</h2>
              <p className="text-xs text-[#747474]">
                Secondary trend preview (synthetic demo series; use Bookings & Reconciliation for audited figures).
              </p>
            </div>
          </div>
          <CorridorRevenueChart demoBookingTotal={demoBookingTotal} />
        </div>
      )}
    </div>
  );
}
