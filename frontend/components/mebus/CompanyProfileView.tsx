"use client";

import React, { useEffect, useState } from "react";
import { ArrowRight, Building2, Bus, MapPin, Package, Users, Wallet } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";

interface CompanyProfileViewProps {
  token: string;
  userRole: string;
  onOpenWorkspace: (ws: "bus" | "parcel", tab?: string) => void;
}

export default function CompanyProfileView({
  token,
  userRole,
  onOpenWorkspace,
}: CompanyProfileViewProps) {
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    apiFetch("/api/company/profile", {}, token)
      .then(setProfile)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [token]);

  if (loading || !profile) {
    return (
      <div className="py-12 text-center text-xs font-mono text-[#747474]">
        Loading organisation-wide Company Profile...
      </div>
    );
  }

  const org = profile.organisation;
  const busOps = profile.bus_operations;
  const parcelOps = profile.parcel_operations;
  const emp = profile.employees;
  const fin = profile.financial_overview;

  return (
    <div className="space-y-6">
      {/* A. Company Overview Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#ececee]">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-[#202020] text-white flex items-center justify-center shrink-0">
            <Building2 className="w-6 h-6 text-[#fd4b23]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[24px] font-medium tracking-[-0.02em] text-[#202020]">
                {org.name}
              </h1>
              <Badge variant="outline" className="font-mono text-[11px]">
                {org.id}
              </Badge>
              {org.is_demo ? (
                <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 text-[10px]">
                  DEMO ORGANISATION
                </Badge>
              ) : null}
            </div>
            <p className="text-xs text-[#747474] mt-1">
              HQ: {org.headquarters_city || "Karnataka"} · Branches: {profile.branches.length} · Enabled Verticals:{" "}
              <strong>Bus Operations</strong>
              {parcelOps ? " & Parcel Operations" : " only"}
            </p>
          </div>
        </div>

        <div className="w-full lg:w-64 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#747474]">Company Profile Completion</span>
            <span className="font-mono font-semibold">{profile.profile_completion_pct}%</span>
          </div>
          <Progress value={profile.profile_completion_pct} />
        </div>
      </div>

      {/* B. Business Operations Overview (Adapts strictly to enabled verticals) */}
      <div className="space-y-3">
        <h2 className="text-base font-medium text-[#202020]">Business Operations</h2>
        <div className={`grid grid-cols-1 ${parcelOps ? "lg:grid-cols-2" : ""} gap-4`}>
          <Card>
            <CardHeader className="pb-3 flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm flex items-center gap-2">
                  <Bus className="w-4 h-4 text-[#fd4b23]" />
                  Bus Operations
                </CardTitle>
                <CardDescription className="text-xs">Passenger fleet, routes, and trip execution</CardDescription>
              </div>
              <Button size="xs" variant="outline" onClick={() => onOpenWorkspace("bus", "overview")}>
                Open Workspace <ArrowRight className="w-3 h-3" />
              </Button>
            </CardHeader>
            <CardContent className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="p-2.5 rounded-lg bg-[#f4f4f5]">
                <div className="text-lg font-mono font-semibold">{busOps.registered_buses}</div>
                <div className="text-[11px] text-[#747474]">Registered Buses</div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#f4f4f5]">
                <div className="text-lg font-mono font-semibold text-[#18b170]">{busOps.available_buses}</div>
                <div className="text-[11px] text-[#747474]">Available</div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#f4f4f5]">
                <div className="text-lg font-mono font-semibold">{busOps.active_trips}</div>
                <div className="text-[11px] text-[#747474]">Active Trips</div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#f4f4f5]">
                <div className="text-lg font-mono font-semibold">{busOps.routes_count}</div>
                <div className="text-[11px] text-[#747474]">Active Routes</div>
              </div>
            </CardContent>
          </Card>

          {parcelOps && (
            <Card>
              <CardHeader className="pb-3 flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Package className="w-4 h-4 text-[#fd4b23]" />
                    Parcel Operations
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Service mode: {parcelOps.service_type || "Configured"}
                  </CardDescription>
                </div>
                <Button size="xs" variant="outline" onClick={() => onOpenWorkspace("parcel", "parcel-overview")}>
                  Open Workspace <ArrowRight className="w-3 h-3" />
                </Button>
              </CardHeader>
              <CardContent className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                <div className="p-2.5 rounded-lg bg-[#f4f4f5]">
                  <div className="text-lg font-mono font-semibold">{parcelOps.registered_parcel_vehicles}</div>
                  <div className="text-[11px] text-[#747474]">Parcel Vehicles</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#f4f4f5]">
                  <div className="text-lg font-mono font-semibold">{parcelOps.parcels_handled}</div>
                  <div className="text-[11px] text-[#747474]">Parcels Handled</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#f4f4f5]">
                  <div className="text-lg font-mono font-semibold text-blue-600">{parcelOps.active_parcel_movements}</div>
                  <div className="text-[11px] text-[#747474]">In Transit</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#f4f4f5]">
                  <div className="text-lg font-mono font-semibold">{parcelOps.branch_coverage}</div>
                  <div className="text-[11px] text-[#747474]">Parcel Branches</div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* C. Company Financial Overview (Role-gated, traceable, honest) */}
      {fin ? (
        <Card>
          <CardHeader className="pb-3 flex-row items-center justify-between">
            <div>
              <CardTitle className="text-sm flex items-center gap-2">
                <Wallet className="w-4 h-4 text-[#fd4b23]" />
                Company Financial Overview
                {fin.contains_demo_data && (
                  <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 text-[10px]">
                    INCLUDES DEMO RECORDS
                  </Badge>
                )}
              </CardTitle>
              <CardDescription className="text-xs">{fin.note}</CardDescription>
            </div>
            <Button size="xs" variant="outline" onClick={() => onOpenWorkspace("bus", "reconciliation")}>
              Drill into Reconciliation →
            </Button>
          </CardHeader>
          <CardContent>
            {!fin.has_sufficient_data ? (
              <div className="py-6 text-center text-xs text-[#747474]">
                Insufficient financial data recorded for this organisation yet.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-[#f4f4f5]">
                  <div className="text-[#747474]">Booking Revenue</div>
                  <div className="text-base font-mono font-semibold mt-1">
                    ₹{Number(fin.total_recorded_booking_revenue).toLocaleString("en-IN")}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#f4f4f5]">
                  <div className="text-[#747474]">Workshop Expenses</div>
                  <div className="text-base font-mono font-semibold mt-1">
                    ₹{Number(fin.recorded_maintenance_expenses).toLocaleString("en-IN")}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-emerald-50">
                  <div className="text-emerald-700">Reconciled / Matched</div>
                  <div className="text-base font-mono font-semibold text-emerald-800 mt-1">
                    ₹{Number(fin.amount_reconciled).toLocaleString("en-IN")}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-rose-50">
                  <div className="text-rose-700">Discrepancy Detected</div>
                  <div className="text-base font-mono font-semibold text-rose-800 mt-1">
                    ₹{Number(fin.discrepancy_detected_amount).toLocaleString("en-IN")}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-amber-50">
                  <div className="text-amber-700">Under Review</div>
                  <div className="text-base font-mono font-semibold text-amber-800 mt-1">
                    ₹{Number(fin.discrepancy_under_review_amount).toLocaleString("en-IN")}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-100">
                  <div className="text-slate-600">Confirmed Outstanding</div>
                  <div className="text-base font-mono font-semibold mt-1">
                    ₹{Number(fin.confirmed_outstanding_amount).toLocaleString("en-IN")}
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="py-4 text-xs text-[#747474]">
            Company-wide financial reporting is restricted for role <strong>{userRole}</strong>.
          </CardContent>
        </Card>
      )}

      {/* D & E. Employee Overview (Deduplicated) & Branches */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <Users className="w-4 h-4 text-[#fd4b23]" />
              Employee Overview (Deduplicated)
            </CardTitle>
            <CardDescription className="text-xs">
              Organisation-wide headcount without double-counting shared staff
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded-lg bg-[#f4f4f5]">
                <div className="text-lg font-mono font-semibold">{emp.total_organisation_headcount}</div>
                <div className="text-[11px] text-[#747474]">Total Headcount</div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#f4f4f5]">
                <div className="text-lg font-mono font-semibold">{emp.bus_operations_crew}</div>
                <div className="text-[11px] text-[#747474]">Bus Crew</div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#f4f4f5]">
                <div className="text-lg font-mono font-semibold">{emp.parcel_operations_crew}</div>
                <div className="text-[11px] text-[#747474]">Parcel Crew</div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {Object.entries(emp.by_role || {}).map(([role, count]: any) => (
                <Badge key={role} variant="secondary" className="text-[11px]">
                  {role}: {count}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#fd4b23]" />
              Branch & Workshop Network ({profile.branches.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {profile.branches.map((b: any) => (
              <div key={b.id} className="p-2.5 rounded-lg bg-[#f4f4f5] flex items-center justify-between">
                <div>
                  <div className="font-medium text-[#202020]">{b.name} ({b.city})</div>
                  <div className="text-[11px] text-[#747474]">{b.branch_type} · {b.address || b.contact_phone}</div>
                </div>
                <div className="flex gap-1">
                  {b.has_workshop ? <Badge variant="outline" className="text-[10px]">Workshop</Badge> : null}
                  {b.handles_parcels ? <Badge variant="outline" className="text-[10px]">Parcel</Badge> : null}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
