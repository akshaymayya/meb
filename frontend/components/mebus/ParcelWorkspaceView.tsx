"use client";

import React, { useState } from "react";
import { AlertTriangle, Boxes, CheckCircle2, Package, QrCode, Truck } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface ParcelWorkspaceViewProps {
  section: string;
  token: string;
  userRole: string;
  parcelConfig: any;
  parcels: any[];
  exceptions: any[];
  branches: any[];
  buses: any[];
  onRefresh: () => void;
  onDeactivated: () => void;
  onNavigate?: (tab: string) => void;
}

export default function ParcelWorkspaceView({
  section,
  token,
  userRole,
  parcelConfig,
  parcels,
  exceptions,
  branches,
  buses,
  onRefresh,
  onDeactivated,
  onNavigate,
}: ParcelWorkspaceViewProps) {
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [senderName, setSenderName] = useState("");
  const [senderPhone, setSenderPhone] = useState("");
  const [receiverName, setReceiverName] = useState("");
  const [receiverPhone, setReceiverPhone] = useState("");
  const [originBranch, setOriginBranch] = useState(branches[0]?.id || "BR-001");
  const [destBranch, setDestBranch] = useState(branches[1]?.id || "BR-002");
  const [weightKg, setWeightKg] = useState(3.5);
  const [instructions, setInstructions] = useState("Handle with care");

  const [scanParcelId, setScanParcelId] = useState("");
  const [scanEvent, setScanEvent] = useState("Loaded");
  const [scanBusId, setScanBusId] = useState(buses[0]?.id || "B1");
  const [scanBranchId, setScanBranchId] = useState(branches[0]?.id || "BR-001");
  const [selectedDetail, setSelectedDetail] = useState<any>(null);

  const isGroundStaff = userRole === "Ground Staff";

  const registerParcel = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch(
        "/api/parcels",
        {
          method: "POST",
          body: JSON.stringify({
            sender_name: senderName,
            sender_phone: senderPhone,
            receiver_name: receiverName,
            receiver_phone: receiverPhone,
            origin_branch_id: originBranch,
            destination_branch_id: destBranch,
            weight_kg: Number(weightKg),
            handling_instructions: instructions,
          }),
        },
        token
      );
      setFeedback(`Registered parcel ${res.tracking_code} · QR: ${res.qr_payload}`);
      setSenderName("");
      setReceiverName("");
      setScanParcelId(res.tracking_code);
      onRefresh();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const recordScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanParcelId) return;
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch(
        `/api/parcels/${encodeURIComponent(scanParcelId)}/scan`,
        {
          method: "POST",
          body: JSON.stringify({
            event_type: scanEvent,
            branch_id: scanBranchId,
            bus_id: scanEvent === "Loaded" || scanEvent === "In Transit" ? scanBusId : null,
            notes: `Scanned as ${scanEvent}`,
          }),
        },
        token
      );
      setFeedback(`Recorded '${res.status}' scan for ${res.tracking_code}`);
      onRefresh();
      loadDetail(res.parcel_id);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const resolveException = async (excId: string) => {
    setError(null);
    try {
      await apiFetch(
        `/api/parcels/exceptions/${excId}`,
        {
          method: "PATCH",
          body: JSON.stringify({ status: "Resolved", resolution_notes: `Resolved by ${userRole}` }),
        },
        token
      );
      onRefresh();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const loadDetail = async (id: string) => {
    try {
      const detail = await apiFetch(`/api/parcels/${encodeURIComponent(id)}`, {}, token);
      setSelectedDetail(detail);
    } catch {
      // ignore
    }
  };

  const deactivateParcel = async () => {
    try {
      await apiFetch("/api/tenancy/services/parcel/deactivate", { method: "POST" }, token);
      onDeactivated();
    } catch (e: any) {
      setError(e.message);
    }
  };

  if (section === "parcel-settings") {
    return (
      <div className="space-y-5 max-w-2xl">
        <h1 className="text-2xl font-medium tracking-tight text-[#202020]">
          Parcel Operations Configuration
        </h1>
        <Card>
          <CardContent className="pt-4 space-y-2 text-xs">
            <div><strong>Service Type:</strong> {parcelConfig?.parcel_service_type}</div>
            <div><strong>Branch-to-Branch Transfers:</strong> {parcelConfig?.branch_to_branch_enabled ? "Enabled" : "Disabled"}</div>
            <div><strong>Doorstep Pickup/Delivery:</strong> {parcelConfig?.doorstep_enabled ? "Enabled" : "Disabled"}</div>
            <div><strong>QR/Barcode Practice:</strong> {parcelConfig?.qr_scanning_practice}</div>
            <div><strong>Responsible Department:</strong> {parcelConfig?.responsible_department}</div>
          </CardContent>
        </Card>
        {(userRole === "Company Owner" || userRole === "Super Admin") && (
          <Button variant="destructive" size="sm" onClick={deactivateParcel}>
            Disable Parcel Operations for Organisation
          </Button>
        )}
      </div>
    );
  }

  const awaitingDispatch = parcels.filter((p) => p.status === "Registered" || p.status === "Awaiting Loading").length;
  const inTransit = parcels.filter((p) => p.status === "Loaded" || p.status === "In Transit").length;
  const awaitingUnloading = parcels.filter((p) => p.status === "Unloaded" || p.status === "Branch Transfer").length;
  const delivered = parcels.filter((p) => p.status === "Delivered").length;
  const openExceptions = exceptions.filter((e) => e.status !== "Resolved");

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-2 border-b border-[#ececee]">
        <div>
          <h1 className="text-[24px] font-medium tracking-[-0.02em] text-[#202020] flex items-center gap-2">
            <Package className="w-5 h-5 text-[#fd4b23]" />
            Parcel Operations
          </h1>
          <p className="text-[13.5px] text-[#747474] mt-0.5">
            Mode: <span className="font-medium text-[#202020]">{parcelConfig?.parcel_service_type || "Configured"}</span> · QR custody tracking, vehicle loading & branch handovers.
          </p>
        </div>
        {onNavigate && (
          <Button variant="outline" size="sm" onClick={() => onNavigate("parcel-inventory")}>
            <Boxes className="w-3.5 h-3.5" />
            Parcel & Workshop Inventory
          </Button>
        )}
      </div>

      {error && <Alert variant="destructive"><AlertDescription className="text-xs">{error}</AlertDescription></Alert>}
      {feedback && <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900"><AlertDescription className="text-xs">{feedback}</AlertDescription></Alert>}

      {/* A. Parcel Summary (6 Operational States) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: "Total Registered", value: parcels.length, color: "text-[#202020]" },
          { label: "Awaiting Dispatch", value: awaitingDispatch, color: "text-amber-700" },
          { label: "In Transit", value: inTransit, color: "text-blue-700" },
          { label: "Branch / Unloading", value: awaitingUnloading, color: "text-indigo-700" },
          { label: "Delivered", value: delivered, color: "text-[#18b170]" },
          { label: "Exceptions", value: openExceptions.length, color: "text-[#fd4b23]" },
        ].map((stat) => (
          <Card key={stat.label}>
            <CardHeader className="p-3.5 pb-1">
              <CardDescription className="text-[11px]">{stat.label}</CardDescription>
              <CardTitle className={`text-xl font-mono ${stat.color}`}>{stat.value}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>

      {/* C. Scan & Loading Operations + Registration */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Ground Staff & Office Scan Panel */}
        <Card className="border-[#e8e8eb] bg-[#fefefe]">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-1.5">
              <QrCode className="w-4 h-4 text-[#fd4b23]" />
              Scan, Loading & Handover Actions
            </CardTitle>
            <CardDescription className="text-xs">
              Scan a parcel ID to confirm loading, unloading, branch transfer, or delivery.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={recordScan} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <Input
                  required
                  value={scanParcelId}
                  onChange={(e) => setScanParcelId(e.target.value)}
                  placeholder="Parcel ID (e.g. PKT-XXXXXX)"
                  className="font-mono"
                />
                <select value={scanEvent} onChange={(e) => setScanEvent(e.target.value)} className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white">
                  <option>Awaiting Loading</option>
                  <option>Loaded</option>
                  <option>In Transit</option>
                  <option>Unloaded</option>
                  <option>Branch Transfer</option>
                  <option>Delivered</option>
                </select>
                <select value={scanBranchId} onChange={(e) => setScanBranchId(e.target.value)} className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white">
                  {branches.map((b) => <option key={b.id} value={b.id}>Branch: {b.name}</option>)}
                </select>
                <select value={scanBusId} onChange={(e) => setScanBusId(e.target.value)} className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white">
                  {buses.map((b) => <option key={b.id} value={b.id}>Vehicle: {b.plate_number}</option>)}
                </select>
              </div>
              <Button type="submit" className="w-full bg-[#202020] hover:bg-black text-white">
                Confirm Scan Event
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Office/Owner Parcel Registration */}
        {!isGroundStaff ? (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Register Parcel & Generate QR</CardTitle>
              <CardDescription className="text-xs">
                Creates unique tracking ID and custody QR payload at origin branch.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={registerParcel} className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <Input required value={senderName} onChange={(e) => setSenderName(e.target.value)} placeholder="Sender Name" />
                  <Input required value={senderPhone} onChange={(e) => setSenderPhone(e.target.value)} placeholder="Sender Phone" />
                  <Input required value={receiverName} onChange={(e) => setReceiverName(e.target.value)} placeholder="Receiver Name" />
                  <Input required value={receiverPhone} onChange={(e) => setReceiverPhone(e.target.value)} placeholder="Receiver Phone" />
                  <select value={originBranch} onChange={(e) => setOriginBranch(e.target.value)} className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white">
                    {branches.map((b) => <option key={b.id} value={b.id}>Origin: {b.name}</option>)}
                  </select>
                  <select value={destBranch} onChange={(e) => setDestBranch(e.target.value)} className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white">
                    {branches.map((b) => <option key={b.id} value={b.id}>Dest: {b.name}</option>)}
                  </select>
                  <Input type="number" step="0.5" value={weightKg} onChange={(e) => setWeightKg(Number(e.target.value))} placeholder="Weight (kg)" />
                  <Input value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Handling Notes" />
                </div>
                <Button type="submit" className="w-full bg-[#fd4b23] hover:bg-[#e43f1a] text-white">
                  Register Parcel & Generate QR
                </Button>
              </form>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-1.5">
                <Truck className="w-4 h-4" />
                Vehicle Loading Queue
              </CardTitle>
              <CardDescription className="text-xs">
                Click any parcel below to populate its tracking code for scanning.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-xs text-[#646871]">
              {awaitingDispatch} parcels awaiting loading · {inTransit} currently loaded in vehicles.
            </CardContent>
          </Card>
        )}
      </div>

      {/* B. Parcel Movement Overview Table */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Parcel Movement & Traceability</CardTitle>
          <CardDescription className="text-xs">
            Click a row to inspect full QR scan custody history.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Parcel ID & QR</TableHead>
                <TableHead>Origin → Destination</TableHead>
                <TableHead>Assigned Vehicle</TableHead>
                <TableHead>Last Recorded Location</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {parcels.map((p) => (
                <TableRow
                  key={p.id}
                  onClick={() => {
                    setScanParcelId(p.tracking_code);
                    loadDetail(p.id);
                  }}
                  className="cursor-pointer"
                >
                  <TableCell className="font-mono font-semibold text-[#fd4b23]">
                    {p.tracking_code}
                    <div className="text-[10px] text-[#747474] font-normal">{p.qr_payload}</div>
                  </TableCell>
                  <TableCell>{p.origin_branch_name} → {p.destination_branch_name}</TableCell>
                  <TableCell className="font-mono">{p.assigned_bus_plate || "Unassigned"}</TableCell>
                  <TableCell>{p.current_branch_name || p.origin_branch_name}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 text-[10px]">{p.status}</Badge>
                  </TableCell>
                </TableRow>
              ))}
              {parcels.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-6 text-center text-xs text-[#747474]">
                    No parcels registered yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {selectedDetail && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center justify-between">
              <span>Parcel Tracking & QR Custody: {selectedDetail.parcel.tracking_code}</span>
              <Badge variant="outline" className="text-[10px]">{selectedDetail.parcel.status}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-[150px_1fr] gap-4 items-start">
              <div className="p-2 bg-white rounded-lg border border-slate-200 flex flex-col items-center">
                {selectedDetail.qr_svg ? (
                  <div
                    className="w-[120px] h-[120px] [&>svg]:w-full [&>svg]:h-full"
                    dangerouslySetInnerHTML={{ __html: selectedDetail.qr_svg }}
                  />
                ) : (
                  <QrCode className="w-12 h-12 text-slate-400 my-6" />
                )}
                <span className="font-mono text-[10px] text-slate-500 mt-1 text-center break-all">
                  {selectedDetail.parcel.qr_payload}
                </span>
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div>
                    <div className="text-[10px] text-slate-500">Origin → Destination</div>
                    <div className="font-semibold">
                      {selectedDetail.parcel.origin_branch_name} → {selectedDetail.parcel.destination_branch_name}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Assigned Vehicle</div>
                    <div className="font-mono font-semibold">
                      {selectedDetail.parcel.assigned_bus_plate || "Unassigned"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Current Location</div>
                    <div className="font-semibold">
                      {selectedDetail.parcel.current_branch_name || selectedDetail.parcel.origin_branch_name}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-700">Movement History</div>
                  {selectedDetail.scan_history.map((s: any) => (
                    <div key={s.id} className="flex items-center justify-between py-1.5 border-b border-slate-100">
                      <span>
                        <strong>{s.event_type}</strong> at {s.branch_name || "Branch"} {s.bus_plate ? `(${s.bus_plate})` : ""} — by {s.scanned_by}
                      </span>
                      <span className="font-mono text-slate-400">{s.timestamp.slice(0, 19)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* E. Exceptions & Follow-ups */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-[#fd4b23]" />
            Parcel Exceptions & Follow-Ups
          </CardTitle>
        </CardHeader>
        <CardContent>
          {exceptions.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#747474] flex flex-col items-center gap-1.5">
              <CheckCircle2 className="w-5 h-5 text-[#18b170]" />
              No parcel exceptions reported.
            </div>
          ) : (
            <div className="space-y-2">
              {exceptions.map((exc) => (
                <div key={exc.id} className="p-3 rounded-lg border border-[#ececee] flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold">{exc.tracking_code} · {exc.exception_type}</div>
                    <div className="text-[#6b6b70]">{exc.description} · Owner: {exc.owner}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="text-[10px]">{exc.status}</Badge>
                    {exc.status !== "Resolved" && (
                      <Button size="xs" onClick={() => resolveException(exc.id)}>Resolve</Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
