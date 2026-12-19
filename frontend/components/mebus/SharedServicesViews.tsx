"use client";

import React, { useState } from "react";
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

interface SharedServicesViewsProps {
  section: "fleet" | "compliance" | "maintenance" | "inventory" | "tasks" | "reports";
  vertical?: "bus" | "parcel";
  token: string;
  buses: any[];
  branches: any[];
  compliance: any[];
  maintenance: any[];
  parts: any[];
  transfers: any[];
  movements?: any[];
  tasks: any[];
  trips: any[];
  onRefresh: () => void;
}

export default function SharedServicesViews({
  section,
  vertical,
  token,
  buses,
  branches,
  compliance,
  maintenance,
  parts,
  transfers,
  movements = [],
  tasks,
  trips,
  onRefresh,
}: SharedServicesViewsProps) {
  const isParcelVertical = vertical === "parcel";
  const scopedCompliance = vertical
    ? compliance.filter((c) => !c.operational_vertical || c.operational_vertical === vertical)
    : compliance;
  const scopedMaintenance = vertical
    ? maintenance.filter((m) => !m.operational_vertical || m.operational_vertical === vertical)
    : maintenance;
  const scopedParts = vertical
    ? parts.filter((p) => !p.operational_vertical || p.operational_vertical === vertical || p.operational_vertical === "shared")
    : parts;
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [plate, setPlate] = useState("");
  const [busType, setBusType] = useState("Sleeper AC");
  const [capacity, setCapacity] = useState(36);

  const [trPartId, setTrPartId] = useState(parts[0]?.id || "PRT-1");
  const [trFrom, setTrFrom] = useState("BR-003");
  const [trTo, setTrTo] = useState("BR-002");
  const [trQty, setTrQty] = useState(2);

  const [taskTitle, setTaskTitle] = useState("");
  const [taskPriority, setTaskPriority] = useState("High");

  const updateBusStatus = async (id: string, status: string) => {
    setError(null);
    try {
      await apiFetch(`/api/fleet/${id}/status?status=${encodeURIComponent(status)}`, { method: "PATCH" }, token);
      onRefresh();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const addBus = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch(
        "/api/fleet",
        { method: "POST", body: JSON.stringify({ plate_number: plate, type: busType, capacity: Number(capacity), status: "Available" }) },
        token
      );
      setPlate("");
      onRefresh();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const requestStockTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(
        "/api/inventory/transfers",
        { method: "POST", body: JSON.stringify({ part_id: trPartId, from_branch_id: trFrom, to_branch_id: trTo, quantity: Number(trQty), notes: "Workshop replenishment request" }) },
        token
      );
      setFeedback("Stock transfer requested.");
      onRefresh();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const advanceTransfer = async (id: string, status: string) => {
    setError(null);
    try {
      await apiFetch(`/api/inventory/transfers/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }, token);
      onRefresh();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const createTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    setError(null);
    try {
      await apiFetch("/api/tasks", { method: "POST", body: JSON.stringify({ workspace: "shared", title: taskTitle, priority: taskPriority }) }, token);
      setTaskTitle("");
      onRefresh();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const updateTask = async (id: string, status: string) => {
    setError(null);
    try {
      await apiFetch(`/api/tasks/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }, token);
      onRefresh();
    } catch (e: any) {
      setError(e.message);
    }
  };

  if (section === "fleet") {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Shared Fleet Management</h1>
          <p className="text-xs text-slate-500 mt-0.5">Vehicles shared across Transport Operations and Parcel Operations.</p>
        </div>
        {error && <Alert variant="destructive"><AlertDescription className="text-xs">{error}</AlertDescription></Alert>}
        <Card>
          <CardContent className="pt-4">
            <form onSubmit={addBus} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end text-xs">
              <div>
                <label className="block text-slate-600 font-medium mb-1">Registration Plate</label>
                <Input required value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="KA-19-MN-7788" />
              </div>
              <div>
                <label className="block text-slate-600 font-medium mb-1">Vehicle Type</label>
                <Input value={busType} onChange={(e) => setBusType(e.target.value)} />
              </div>
              <div>
                <label className="block text-slate-600 font-medium mb-1">Capacity</label>
                <Input type="number" value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} />
              </div>
              <Button type="submit" className="bg-emerald-600 hover:bg-emerald-700 text-white">+ Add Vehicle</Button>
            </form>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {buses.map((b) => (
            <Card key={b.id}>
              <CardContent className="pt-4 flex items-center justify-between">
                <div>
                  <div className="font-mono font-bold text-sm text-slate-900">{b.plate_number}</div>
                  <div className="text-xs text-slate-500">{b.type} · {b.capacity} seats</div>
                  {b.assigned_route && <div className="text-[11px] text-blue-700 mt-1">Assigned: {b.assigned_route}</div>}
                </div>
                <div className="flex flex-col items-end gap-2">
                  <Badge variant="outline" className={
                    b.status === "Available" ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                    : b.status === "On Route" ? "bg-blue-50 text-blue-700 border-blue-200 text-[10px]"
                    : "bg-rose-50 text-rose-700 border-rose-200 text-[10px]"
                  }>{b.status}</Badge>
                  {b.status !== "On Route" && (
                    <Button variant="link" size="xs" onClick={() => updateBusStatus(b.id, b.status === "Maintenance" ? "Available" : "Maintenance")}>
                      {b.status === "Maintenance" ? "Mark Available" : "Send to Maintenance"}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (section === "compliance") {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {isParcelVertical ? "Vehicle Compliance & Documents" : "Bus Compliance & Documents"}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Track {isParcelVertical ? "parcel fleet" : "passenger bus"} Fitness Certificates (FC), Permits, Insurance, and PUC renewals.
          </p>
        </div>
        <Card>
          <CardContent className="pt-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Vehicle</TableHead>
                  <TableHead>Document</TableHead>
                  <TableHead>Doc Number</TableHead>
                  <TableHead>Expiry</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {scopedCompliance.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-xs text-slate-500 py-6">
                      No compliance documents recorded for {isParcelVertical ? "Parcel Operations" : "Bus Operations"} yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  scopedCompliance.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-mono font-semibold">{c.plate_number}</TableCell>
                      <TableCell className="font-semibold">{c.doc_type}</TableCell>
                      <TableCell className="font-mono">{c.document_number}</TableCell>
                      <TableCell className="font-mono">{c.expiry_date}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={
                          c.status === "Expired" ? "bg-rose-50 text-rose-700 border-rose-200 text-[10px]"
                          : c.status === "Expiring Soon" ? "bg-amber-50 text-amber-800 border-amber-200 text-[10px]"
                          : "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                        }>{c.status}</Badge>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (section === "maintenance") {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {isParcelVertical ? "Vehicle Maintenance & Workshop Logs" : "Bus Maintenance & Workshop Logs"}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Service schedules, workshop repairs, and vehicle uptime tracking for {isParcelVertical ? "Parcel Operations" : "Bus Operations"}.
          </p>
        </div>
        <Card>
          <CardContent className="pt-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Vehicle</TableHead>
                  <TableHead>Workshop</TableHead>
                  <TableHead>Service</TableHead>
                  <TableHead>Cost</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {scopedMaintenance.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-xs text-slate-500 py-6">
                      No maintenance records logged for {isParcelVertical ? "Parcel Operations" : "Bus Operations"} yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  scopedMaintenance.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell className="font-mono font-semibold">{m.plate_number}</TableCell>
                      <TableCell>{m.branch_name || "Main Workshop"}</TableCell>
                      <TableCell>
                        <div className="font-semibold">{m.service_type}</div>
                        <div className="text-[11px] text-slate-500">{m.description}</div>
                      </TableCell>
                      <TableCell className="font-mono">₹{Number(m.cost).toLocaleString("en-IN")}</TableCell>
                      <TableCell><Badge variant="secondary" className="text-[10px]">{m.status}</Badge></TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (section === "inventory") {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {isParcelVertical ? "Inventory & Workshop Spare Parts" : "Bus Inventory & Spare Parts"}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Branch-level workshop parts visibility, stock transfers, and movement audit history (strictly separate from customer Parcel Logistics).
          </p>
        </div>

        {error && <Alert variant="destructive"><AlertDescription className="text-xs">{error}</AlertDescription></Alert>}
        {feedback && <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900"><AlertDescription className="text-xs">{feedback}</AlertDescription></Alert>}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Branch Stock Catalogue ({scopedParts.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {scopedParts.map((p) => (
                <div key={p.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{p.name}</span>
                    <span className="font-mono text-[11px] text-slate-500">{p.sku}{p.part_number ? ` · ${p.part_number}` : ""}</span>
                  </div>
                  {(p.manufacturer || p.compatible_models || p.category) && (
                    <div className="mt-1 text-[11px] text-slate-500">
                      {[p.category, p.manufacturer, p.compatible_models].filter(Boolean).join(" · ")}
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {p.branch_stocks?.map((bs: any) => (
                      <Badge
                        key={bs.branch_id}
                        variant="outline"
                        className={`font-mono text-[11px] ${
                          bs.quantity === 0
                            ? "bg-rose-50 text-rose-700 border-rose-200 font-bold"
                            : bs.quantity <= (bs.min_threshold || 2)
                            ? "bg-amber-50 text-amber-800 border-amber-200 font-semibold"
                            : "bg-white text-slate-700"
                        }`}
                      >
                        {bs.branch_name}: {bs.quantity} {p.unit}
                        {bs.quantity === 0 ? " (Out)" : bs.quantity <= (bs.min_threshold || 2) ? " (Low)" : ""}
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Inter-Branch Stock Transfer</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={requestStockTransfer} className="space-y-3 text-xs">
                <select value={trPartId} onChange={(e) => setTrPartId(e.target.value)} className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white">
                  {parts.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
                </select>
                <div className="grid grid-cols-3 gap-2">
                  <select value={trFrom} onChange={(e) => setTrFrom(e.target.value)} className="h-8 px-2 rounded-lg border border-slate-300 bg-white">
                    {branches.map((b) => <option key={b.id} value={b.id}>From: {b.name}</option>)}
                  </select>
                  <select value={trTo} onChange={(e) => setTrTo(e.target.value)} className="h-8 px-2 rounded-lg border border-slate-300 bg-white">
                    {branches.map((b) => <option key={b.id} value={b.id}>To: {b.name}</option>)}
                  </select>
                  <Input type="number" min={1} value={trQty} onChange={(e) => setTrQty(Number(e.target.value))} />
                </div>
                <Button type="submit" className="w-full">Request Stock Transfer</Button>
              </form>

              <div className="space-y-2 pt-2 border-t border-slate-200">
                {transfers.map((tr) => (
                  <div key={tr.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold">{tr.part_name} × {tr.quantity}</div>
                      <div className="text-[11px] text-slate-500">{tr.from_branch_name} → {tr.to_branch_name}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary" className="text-[10px]">{tr.status}</Badge>
                      {tr.status === "Requested" && (
                        <Button size="xs" onClick={() => advanceTransfer(tr.id, "In Transit")} className="bg-blue-600 text-white">Dispatch</Button>
                      )}
                      {(tr.status === "Requested" || tr.status === "In Transit") && (
                        <Button size="xs" onClick={() => advanceTransfer(tr.id, "Received")} className="bg-emerald-600 text-white">Receive</Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Inventory Movement History ({movements.length})</CardTitle>
          </CardHeader>
          <CardContent>
            {movements.length === 0 ? (
              <p className="text-xs text-slate-500">No stock movements recorded yet. Dispatch or receive a transfer to create an audit trail.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Part</TableHead>
                    <TableHead>Branch</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Delta</TableHead>
                    <TableHead>Notes</TableHead>
                    <TableHead>Time</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {movements.slice(0, 15).map((mv: any) => (
                    <TableRow key={mv.id}>
                      <TableCell className="text-xs font-medium">{mv.part_name || mv.part_id}</TableCell>
                      <TableCell className="text-xs">{mv.branch_name || mv.branch_id}</TableCell>
                      <TableCell><Badge variant="outline" className="text-[10px]">{mv.movement_type}</Badge></TableCell>
                      <TableCell className="font-mono text-xs">{mv.quantity_delta > 0 ? `+${mv.quantity_delta}` : mv.quantity_delta}</TableCell>
                      <TableCell className="text-xs text-slate-500">{mv.notes || "—"}</TableCell>
                      <TableCell className="font-mono text-[11px] text-slate-500">{mv.created_at?.slice(0, 16).replace("T", " ")}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  if (section === "tasks") {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Operational Tasks & Follow-Ups</h1>
          <p className="text-xs text-slate-500 mt-0.5">Delays, compliance renewals, reconciliation reviews, and workshop actions.</p>
        </div>
        <Card>
          <CardContent className="pt-4">
            <form onSubmit={createTask} className="flex flex-wrap gap-2 text-xs">
              <Input value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} placeholder="New operational task..." className="flex-1 min-w-[200px]" />
              <select value={taskPriority} onChange={(e) => setTaskPriority(e.target.value)} className="h-8 px-3 rounded-lg border border-slate-300 bg-white">
                <option>Low</option>
                <option>Medium</option>
                <option>High</option>
                <option>Critical</option>
              </select>
              <Button type="submit" className="bg-emerald-600 hover:bg-emerald-700 text-white">Add Task</Button>
            </form>
          </CardContent>
        </Card>
        <div className="space-y-2.5">
          {tasks.map((t) => (
            <Card key={t.id}>
              <CardContent className="pt-4 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-bold text-slate-900">{t.title}</div>
                  <div className="text-slate-500 mt-0.5">{t.category} · {t.priority} · Assigned: {t.assigned_to || "Unassigned"}</div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className="text-[10px]">{t.status}</Badge>
                  {t.status !== "Resolved" && (
                    <Button size="xs" onClick={() => updateTask(t.id, "Resolved")} className="bg-emerald-600 hover:bg-emerald-700 text-white">
                      Resolve
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Operational Reports</h1>
        <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 text-[10px]">DEMO SUMMARY</Badge>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card><CardHeader className="pb-2"><CardDescription className="text-xs">Total Recorded Trips</CardDescription><CardTitle className="text-2xl font-mono">{trips.length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription className="text-xs">Fleet Units</CardDescription><CardTitle className="text-2xl font-mono">{buses.length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription className="text-xs">Compliance Documents Tracked</CardDescription><CardTitle className="text-2xl font-mono">{compliance.length}</CardTitle></CardHeader></Card>
      </div>
    </div>
  );
}
