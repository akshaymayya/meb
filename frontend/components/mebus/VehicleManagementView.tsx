"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Bus,
  CheckCircle2,
  FileText,
  Layers,
  Plus,
  QrCode,
  Truck,
  Upload,
} from "lucide-react";
import { apiFetch, apiUrl } from "@/lib/api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";

interface VehicleManagementViewProps {
  vertical: "bus" | "parcel";
  token: string;
  userRole: string;
  onRefreshParent: () => void;
}

const BUS_CATEGORIES = [
  "AC seater",
  "Non-AC seater",
  "Sleeper AC",
  "Non-AC sleeper",
  "Semi-sleeper",
  "Multi-Axle Volvo",
  "Other",
];

const PARCEL_CATEGORIES = [
  "Light commercial vehicle",
  "Medium commercial vehicle",
  "Heavy commercial vehicle",
  "Container truck",
  "Closed-body truck",
  "Open-body truck",
  "Other",
];

function emptyVehicleForm(vertical: "bus" | "parcel") {
  return {
    operational_vertical: vertical,
    plate_number: "",
    vehicle_category: vertical === "bus" ? "AC seater" : "Light commercial vehicle",
    type: vertical === "bus" ? "AC seater" : "Light commercial vehicle",
    vehicle_usage: vertical === "bus" ? "Intercity Stage Carriage" : "Parcel Cargo Linehaul",
    registration_date: "",
    rto_state: "Karnataka",
    manufacturer: "Ashok Leyland",
    chassis_manufacturer: "Ashok Leyland",
    body_manufacturer: "",
    chassis_number: "",
    vin: "",
    engine_number: "",
    body_code: "",
    seater_count: vertical === "bus" ? 40 : 0,
    sleeper_berth_count: 0,
    fuel_type: "Diesel",
    gross_weight_kg: vertical === "parcel" ? 7500 : 16200,
    payload_capacity_kg: vertical === "parcel" ? 3500 : 0,
    dimensions: "",
    body_configuration: vertical === "bus" ? "2+2 Pushback" : "Closed Container",
    axle_count: 2,
    insurance_provider: "",
    insurance_policy_number: "",
    insurance_type: "Comprehensive",
    insurance_start_date: "",
    insurance_expiry_date: "",
    insurance_idv: "",
    permit_type: vertical === "bus" ? "Stage Carriage" : "National Goods Permit",
    permit_number: "",
    permit_authority: "Karnataka STA",
    permit_start_date: "",
    permit_expiry_date: "",
    permit_region: "",
  };
}

export default function VehicleManagementView({
  vertical,
  token,
  userRole,
  onRefreshParent,
}: VehicleManagementViewProps) {
  const isBus = vertical === "bus";
  const canEdit = userRole !== "Ground Staff";

  const [vehicles, setVehicles] = useState<any[]>([]);
  const [checklists, setChecklists] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [mode, setMode] = useState<"list" | "single" | "bulk">("list");
  const [qrPreview, setQrPreview] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Single detailed registration state
  const [form, setForm] = useState<any>(() => emptyVehicleForm(vertical));
  const [docs, setDocs] = useState<any[]>([]);
  const [docCategory, setDocCategory] = useState("Insurance certificate");
  const [validatingDoc, setValidatingDoc] = useState(false);

  // Bulk onboarding state
  const [bulkCount, setBulkCount] = useState(3);
  const [activeBatch, setActiveBatch] = useState<any>(null);
  const [activeFormIdx, setActiveFormIdx] = useState(0);
  const [bulkForm, setBulkForm] = useState<any>(() => emptyVehicleForm(vertical));
  const [bulkDocs, setBulkDocs] = useState<any[]>([]);
  const [bulkReport, setBulkReport] = useState<any>(null);

  const loadVehicles = useCallback(async () => {
    const [vList, chkList, batList] = await Promise.all([
      apiFetch(`/api/vehicles?vertical=${vertical}`, {}, token),
      apiFetch(`/api/vehicles/checklists/config?vertical=${vertical}`, {}, token),
      apiFetch("/api/vehicles/batches", {}, token),
    ]);
    setVehicles(vList);
    setChecklists(chkList);
    setBatches(batList.filter((b: any) => b.operational_vertical === vertical));
  }, [vertical, token]);

  useEffect(() => {
    setForm(emptyVehicleForm(vertical));
    setBulkForm(emptyVehicleForm(vertical));
    setMode("list");
    loadVehicles().catch(console.error);
  }, [vertical, loadVehicles]);

  const handleDocumentValidate = async (
    file: File,
    expectedPlate: string,
    target: "single" | "bulk"
  ) => {
    setValidatingDoc(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("expected_reg_number", expectedPlate);
      fd.append("expected_category", docCategory);
      const res = await fetch(apiUrl("/api/vehicles/documents/validate"), {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Document validation failed");

      const entry = { ...data, doc_category: docCategory };
      if (target === "single") setDocs((prev) => [...prev, entry]);
      else setBulkDocs((prev) => [...prev, entry]);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setValidatingDoc(false);
    }
  };

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const payload = {
        ...form,
        operational_vertical: vertical,
        type: form.vehicle_category,
        seater_count: form.seater_count ? Number(form.seater_count) : null,
        sleeper_berth_count: Number(form.sleeper_berth_count || 0),
        gross_weight_kg: form.gross_weight_kg ? Number(form.gross_weight_kg) : null,
        payload_capacity_kg: form.payload_capacity_kg ? Number(form.payload_capacity_kg) : null,
        axle_count: Number(form.axle_count || 2),
        insurance_idv: form.insurance_idv ? Number(form.insurance_idv) : null,
        documents: docs,
      };
      const created = await apiFetch(
        "/api/vehicles/register",
        { method: "POST", body: JSON.stringify(payload) },
        token
      );
      setFeedback(`Registered ${created.plate_number} under ${isBus ? "Bus Operations" : "Parcel Operations"}.`);
      setDocs([]);
      setForm(emptyVehicleForm(vertical));
      setMode("list");
      await loadVehicles();
      onRefreshParent();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const startBulkBatch = async () => {
    setError(null);
    setBulkReport(null);
    const detail = await apiFetch(
      "/api/vehicles/batches",
      { method: "POST", body: JSON.stringify({ operational_vertical: vertical, total_forms: Number(bulkCount) }) },
      token
    );
    setActiveBatch(detail);
    setActiveFormIdx(0);
    setBulkForm({ ...emptyVehicleForm(vertical), ...detail.forms[0].payload });
    setBulkDocs(detail.forms[0].documents || []);
    setMode("bulk");
  };

  const resumeBulkBatch = async (batchId: string) => {
    const detail = await apiFetch(`/api/vehicles/batches/${batchId}`, {}, token);
    setActiveBatch(detail);
    setActiveFormIdx(0);
    setBulkForm({ ...emptyVehicleForm(vertical), ...detail.forms[0].payload });
    setBulkDocs(detail.forms[0].documents || []);
    setBulkReport(null);
    setMode("bulk");
  };

  const saveBulkFormAndMove = async (nextIdx: number) => {
    if (!activeBatch) return;
    const currentFormNumber = activeBatch.forms[activeFormIdx].form_number;
    const updated = await apiFetch(
      `/api/vehicles/batches/${activeBatch.batch.id}/forms/${currentFormNumber}`,
      {
        method: "PUT",
        body: JSON.stringify({
          payload: { ...bulkForm, operational_vertical: vertical, type: bulkForm.vehicle_category },
          documents: bulkDocs,
        }),
      },
      token
    );
    setActiveBatch(updated);
    const targetIdx = Math.min(updated.forms.length - 1, Math.max(0, nextIdx));
    setActiveFormIdx(targetIdx);
    setBulkForm({ ...emptyVehicleForm(vertical), ...updated.forms[targetIdx].payload });
    setBulkDocs(updated.forms[targetIdx].documents || []);
    await loadVehicles();
  };

  const submitBulkBatch = async () => {
    if (!activeBatch) return;
    await saveBulkFormAndMove(activeFormIdx);
    const res = await apiFetch(
      `/api/vehicles/batches/${activeBatch.batch.id}/submit`,
      { method: "POST" },
      token
    );
    setBulkReport(res);
    if (res.submitted) {
      setFeedback(`Batch submitted: ${res.created_count} vehicles registered.`);
      setMode("list");
      setActiveBatch(null);
      await loadVehicles();
      onRefreshParent();
    }
  };

  const loadVehicleQr = async (busId: string) => {
    const res = await apiFetch(`/api/vehicles/${busId}/qr`, {}, token);
    setQrPreview(res);
  };

  const renderDocUploadSection = (plate: string, docList: any[], target: "single" | "bulk") => (
    <div className="p-4 rounded-xl bg-[#fafafa] border border-[#ececee] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-[#202020]">
            Registration & RTO Document Intelligence
          </div>
          <div className="text-[11px] text-[#747474]">
            Recommended checklist ({checklists[0]?.rto_state || "Configurable"}):{" "}
            {checklists[0]?.required_doc_categories?.join(", ")}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select
          value={docCategory}
          onChange={(e) => setDocCategory(e.target.value)}
          className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
        >
          <option>Registration Certificate (RC)</option>
          <option>Fitness Certificate (FC)</option>
          <option>Permit documentation</option>
          <option>Insurance certificate</option>
          <option>Pollution Under Control certificate (PUC)</option>
          <option>Tax payment records</option>
          <option>Vehicle purchase invoice</option>
          <option>Inspection reports</option>
        </select>

        <label className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg border border-dashed border-slate-400 bg-white hover:bg-slate-50 cursor-pointer font-medium">
          <Upload className="w-3.5 h-3.5 text-[#fd4b23]" />
          <span>{validatingDoc ? "Extracting & Validating..." : "Upload Document"}</span>
          <input
            type="file"
            accept=".pdf,.txt,.csv,.json,.png,.jpg,.jpeg"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleDocumentValidate(f, plate, target);
              e.target.value = "";
            }}
          />
        </label>
      </div>

      {docList.length > 0 && (
        <div className="space-y-2">
          {docList.map((d, idx) => (
            <div key={idx} className="p-2.5 rounded-lg bg-white border border-[#e8e8e8] text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-medium flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#747474]" />
                  {d.file_name} ({d.doc_category})
                </span>
                <Badge
                  variant="outline"
                  className={
                    d.validation_status === "Mismatch" || d.validation_status === "Expired"
                      ? "bg-rose-50 text-rose-700 border-rose-200 text-[10px]"
                      : d.validation_status === "Extraction Failure"
                      ? "bg-amber-50 text-amber-800 border-amber-200 text-[10px]"
                      : "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                  }
                >
                  {d.validation_status}
                </Badge>
              </div>
              {d.extracted_reg_number && (
                <div className="text-[11px] text-[#52525b] font-mono">
                  Extracted Reg: {d.extracted_reg_number} {d.extracted_expiry_date ? `· Expiry: ${d.extracted_expiry_date}` : ""}
                </div>
              )}
              {d.issues?.map((iss: any, iIdx: number) => (
                <div key={iIdx} className="text-[11px] text-rose-700 bg-rose-50 p-2 rounded">
                  <strong>{iss.category}:</strong> {iss.message}
                  {iss.recommended_correction && (
                    <div className="text-[#52525b] mt-0.5">Action: {iss.recommended_correction}</div>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const renderVehicleFormFields = (f: any, setF: (v: any) => void) => (
    <div className="space-y-5 text-xs">
      {/* Section A: Vehicle Identification */}
      <div className="space-y-2.5">
        <div className="font-semibold text-sm text-[#202020]">A. Vehicle Identification</div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <Input required value={f.plate_number} onChange={(e) => setF({ ...f, plate_number: e.target.value.toUpperCase() })} placeholder="Registration No * (e.g. KA-19-MN-7788)" className="font-mono" />
          <select value={f.vehicle_category} onChange={(e) => setF({ ...f, vehicle_category: e.target.value })} className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white">
            {(isBus ? BUS_CATEGORIES : PARCEL_CATEGORIES).map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <Input value={f.vehicle_usage} onChange={(e) => setF({ ...f, vehicle_usage: e.target.value })} placeholder="Vehicle Usage" />
          <Input type="date" value={f.registration_date} onChange={(e) => setF({ ...f, registration_date: e.target.value })} title="Registration Date" />
          <Input value={f.rto_state} onChange={(e) => setF({ ...f, rto_state: e.target.value })} placeholder="RTO / State (e.g. Karnataka)" />
          <Input value={f.manufacturer} onChange={(e) => setF({ ...f, manufacturer: e.target.value })} placeholder="Manufacturer" />
          <Input value={f.chassis_manufacturer} onChange={(e) => setF({ ...f, chassis_manufacturer: e.target.value })} placeholder="Chassis Manufacturer" />
          <Input value={f.body_manufacturer} onChange={(e) => setF({ ...f, body_manufacturer: e.target.value })} placeholder="Body Builder" />
          <Input value={f.chassis_number} onChange={(e) => setF({ ...f, chassis_number: e.target.value })} placeholder="Chassis Number" className="font-mono" />
          <Input value={f.vin} onChange={(e) => setF({ ...f, vin: e.target.value })} placeholder="VIN (where applicable)" className="font-mono" />
          <Input value={f.engine_number} onChange={(e) => setF({ ...f, engine_number: e.target.value })} placeholder="Engine Number" className="font-mono" />
          <Input value={f.body_code} onChange={(e) => setF({ ...f, body_code: e.target.value })} placeholder="Body Code / Ref" />
        </div>
      </div>

      {/* Section B: Conditional Specifications */}
      <div className="space-y-2.5">
        <div className="font-semibold text-sm text-[#202020]">
          B. Vehicle Specifications ({isBus ? "Passenger Bus Config" : "Parcel Cargo Config"})
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
          {isBus ? (
            <>
              <Input type="number" min={0} value={f.seater_count ?? ""} onChange={(e) => setF({ ...f, seater_count: e.target.value })} placeholder="Seater Count *" />
              <Input type="number" min={0} value={f.sleeper_berth_count ?? 0} onChange={(e) => setF({ ...f, sleeper_berth_count: e.target.value })} placeholder="Sleeping Berth Count" />
            </>
          ) : (
            <>
              <Input type="number" min={0} value={f.payload_capacity_kg ?? ""} onChange={(e) => setF({ ...f, payload_capacity_kg: e.target.value })} placeholder="Payload Capacity (kg) *" />
              <Input type="number" min={0} value={f.gross_weight_kg ?? ""} onChange={(e) => setF({ ...f, gross_weight_kg: e.target.value })} placeholder="Gross Weight (kg)" />
            </>
          )}
          <Input value={f.fuel_type} onChange={(e) => setF({ ...f, fuel_type: e.target.value })} placeholder="Fuel Type (Diesel/EV/CNG)" />
          <Input type="number" min={2} value={f.axle_count ?? 2} onChange={(e) => setF({ ...f, axle_count: e.target.value })} placeholder="Axles" />
          <Input value={f.dimensions} onChange={(e) => setF({ ...f, dimensions: e.target.value })} placeholder="Dimensions (L×W×H)" />
          <Input value={f.body_configuration} onChange={(e) => setF({ ...f, body_configuration: e.target.value })} placeholder="Body Configuration" />
        </div>
      </div>

      {/* Section D & E: Insurance & Permit */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-3.5 rounded-xl border border-[#ececee] space-y-2">
          <div className="font-semibold text-[#202020]">D. Insurance Information</div>
          <div className="grid grid-cols-2 gap-2">
            <Input value={f.insurance_provider} onChange={(e) => setF({ ...f, insurance_provider: e.target.value })} placeholder="Insurance Provider" />
            <Input value={f.insurance_policy_number} onChange={(e) => setF({ ...f, insurance_policy_number: e.target.value })} placeholder="Policy Number" />
            <Input type="date" value={f.insurance_start_date} onChange={(e) => setF({ ...f, insurance_start_date: e.target.value })} title="Start Date" />
            <Input type="date" value={f.insurance_expiry_date} onChange={(e) => setF({ ...f, insurance_expiry_date: e.target.value })} title="Expiry Date" />
          </div>
        </div>
        <div className="p-3.5 rounded-xl border border-[#ececee] space-y-2">
          <div className="font-semibold text-[#202020]">E. Permit Information</div>
          <div className="grid grid-cols-2 gap-2">
            <Input value={f.permit_type} onChange={(e) => setF({ ...f, permit_type: e.target.value })} placeholder="Permit Type" />
            <Input value={f.permit_number} onChange={(e) => setF({ ...f, permit_number: e.target.value })} placeholder="Permit Number" />
            <Input value={f.permit_region} onChange={(e) => setF({ ...f, permit_region: e.target.value })} placeholder="Route / Operating Region" />
            <Input type="date" value={f.permit_expiry_date} onChange={(e) => setF({ ...f, permit_expiry_date: e.target.value })} title="Permit Expiry" />
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-2 border-b border-[#ececee]">
        <div>
          <h1 className="text-[24px] font-medium tracking-[-0.02em] text-[#202020] flex items-center gap-2">
            {isBus ? <Bus className="w-5 h-5 text-[#fd4b23]" /> : <Truck className="w-5 h-5 text-[#fd4b23]" />}
            {isBus ? "Bus Fleet Management" : "Parcel Fleet Management"}
          </h1>
          <p className="text-xs text-[#747474] mt-0.5">
            Vertical-owned {isBus ? "passenger buses" : "commercial parcel vehicles"}, RTO documents, and bulk onboarding.
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => setMode(mode === "single" ? "list" : "single")} className="bg-[#fd4b23] hover:bg-[#e43f1a] text-white">
              <Plus className="w-3.5 h-3.5" />
              Add Vehicle
            </Button>
            <div className="flex items-center gap-1.5 bg-[#f4f4f5] p-1 rounded-lg">
              <Input
                type="number"
                min={1}
                max={50}
                value={bulkCount}
                onChange={(e) => setBulkCount(Number(e.target.value))}
                className="w-16 h-7 text-xs bg-white"
                title="Number of vehicles to register"
              />
              <Button size="xs" variant="outline" onClick={startBulkBatch}>
                <Layers className="w-3.5 h-3.5" />
                Add Vehicles (Bulk)
              </Button>
            </div>
          </div>
        )}
      </div>

      {error && <Alert variant="destructive"><AlertDescription className="text-xs">{error}</AlertDescription></Alert>}
      {feedback && <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900"><CheckCircle2 className="w-4 h-4 text-emerald-700" /><AlertDescription className="text-xs">{feedback}</AlertDescription></Alert>}

      {/* Draft Batches Resume Banner */}
      {mode === "list" && batches.filter((b) => b.status === "Draft").length > 0 && (
        <Card className="border-amber-200 bg-amber-50/40">
          <CardContent className="pt-4 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              You have <strong>{batches.filter((b) => b.status === "Draft").length}</strong> incomplete vehicle registration draft batch(es).
            </span>
            <div className="flex gap-2">
              {batches
                .filter((b) => b.status === "Draft")
                .slice(0, 3)
                .map((b) => (
                  <Button key={b.id} size="xs" variant="outline" onClick={() => resumeBulkBatch(b.id)}>
                    Resume {b.id} ({b.total_forms} forms)
                  </Button>
                ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Single Multi-Section Vehicle Registration */}
      {mode === "single" && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              Register {isBus ? "Passenger Bus" : "Parcel Commercial Vehicle"}
            </CardTitle>
            <CardDescription className="text-xs">
              Complete vehicle identification, specifications, insurance, permit, and upload documents for mismatch verification.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSingleSubmit} className="space-y-5">
              {renderVehicleFormFields(form, setForm)}
              {renderDocUploadSection(form.plate_number, docs, "single")}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setMode("list")}>Cancel</Button>
                <Button type="submit" size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white">
                  Save Vehicle Record
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Bulk Sequential Vehicle Registration */}
      {mode === "bulk" && activeBatch && (
        <Card>
          <CardHeader className="border-b border-[#ececee] pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">
                  Vehicle Registration — Form {activeBatch.forms[activeFormIdx].form_number} of {activeBatch.batch.total_forms}
                </CardTitle>
                <CardDescription className="text-xs">
                  Batch {activeBatch.batch.id} · Completed:{" "}
                  {activeBatch.forms.filter((f: any) => f.completion_status === "Completed").length} of {activeBatch.batch.total_forms}
                </CardDescription>
              </div>
              <Button size="xs" variant="ghost" onClick={() => setMode("list")}>
                Save Draft & Exit
              </Button>
            </div>
            <Progress
              value={
                (activeBatch.forms.filter((f: any) => f.completion_status === "Completed").length /
                  activeBatch.batch.total_forms) *
                100
              }
              className="mt-3"
            />
            <div className="flex flex-wrap gap-1.5 pt-3">
              {activeBatch.forms.map((f: any, idx: number) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => saveBulkFormAndMove(idx)}
                  className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                    idx === activeFormIdx
                      ? "bg-[#202020] text-white border-[#202020]"
                      : f.completion_status === "Needs Correction"
                      ? "bg-rose-50 text-rose-700 border-rose-200"
                      : f.completion_status === "Completed"
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-white text-[#646871] border-[#e8e8e8]"
                  }`}
                >
                  #{f.form_number} {f.plate_number || ""}
                </button>
              ))}
            </div>
          </CardHeader>

          <CardContent className="pt-5 space-y-5">
            {bulkReport && !bulkReport.submitted && (
              <Alert variant="destructive">
                <AlertTriangle className="w-4 h-4" />
                <AlertDescription className="text-xs space-y-1">
                  <div className="font-semibold">Batch requires corrections before final submission:</div>
                  {bulkReport.form_errors.map((fe: any) => (
                    <div key={fe.form_number} className="flex items-center justify-between gap-2">
                      <span>
                        <strong>Form {String(fe.form_number).padStart(2, "0")} — {fe.plate_number}:</strong>{" "}
                        {fe.errors.join("; ")}
                      </span>
                      <Button size="xs" variant="outline" onClick={() => saveBulkFormAndMove(fe.form_number - 1)}>
                        Jump to Form
                      </Button>
                    </div>
                  ))}
                </AlertDescription>
              </Alert>
            )}

            {renderVehicleFormFields(bulkForm, setBulkForm)}
            {renderDocUploadSection(bulkForm.plate_number, bulkDocs, "bulk")}

            <div className="flex items-center justify-between pt-3 border-t border-[#ececee]">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={activeFormIdx === 0}
                onClick={() => saveBulkFormAndMove(activeFormIdx - 1)}
              >
                Previous Form
              </Button>

              <div className="flex gap-2">
                {activeFormIdx < activeBatch.forms.length - 1 ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => saveBulkFormAndMove(activeFormIdx + 1)}
                    className="bg-[#fd4b23] hover:bg-[#e43f1a] text-white"
                  >
                    Save & Continue
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    onClick={submitBulkBatch}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    Submit All {activeBatch.batch.total_forms} Vehicles
                  </Button>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Vehicle QR Preview */}
      {qrPreview && (
        <Card>
          <CardHeader className="pb-2 flex-row items-center justify-between">
            <CardTitle className="text-sm">Vehicle QR Identifier: {qrPreview.plate_number}</CardTitle>
            <Button size="xs" variant="ghost" onClick={() => setQrPreview(null)}>Close</Button>
          </CardHeader>
          <CardContent className="flex items-center gap-4 text-xs">
            <div className="w-28 h-28 p-2 bg-white border rounded-lg" dangerouslySetInnerHTML={{ __html: qrPreview.svg }} />
            <div className="space-y-1">
              <div className="font-mono font-semibold">{qrPreview.qr_payload}</div>
              <div className="text-[#747474]">Scan during inspections, maintenance, compliance checks, or handovers.</div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Vehicle Registry Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {vehicles.map((v) => (
          <Card key={v.id}>
            <CardContent className="pt-4 space-y-2.5">
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-mono font-bold text-sm text-[#202020]">{v.plate_number}</div>
                  <div className="text-xs text-[#646871]">
                    {v.vehicle_category || v.type} · {v.manufacturer || "Fleet"} · {v.fuel_type || "Diesel"}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Badge variant="outline" className="text-[10px] uppercase">{v.operational_vertical}</Badge>
                  <Badge variant="secondary" className="text-[10px]">{v.status}</Badge>
                </div>
              </div>
              <div className="text-[11px] text-[#747474] flex flex-wrap gap-3">
                {v.operational_vertical === "parcel" ? (
                  <span>Payload: {v.payload_capacity_kg || v.capacity} kg</span>
                ) : (
                  <span>Seats: {v.seater_count || v.capacity} {v.sleeper_berth_count ? `· Berths: ${v.sleeper_berth_count}` : ""}</span>
                )}
                {v.rto_state && <span>RTO: {v.rto_state}</span>}
              </div>
              <div className="pt-1 flex gap-2">
                <Button size="xs" variant="outline" onClick={() => loadVehicleQr(v.id)}>
                  <QrCode className="w-3 h-3" /> Vehicle QR
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
        {vehicles.length === 0 && (
          <Card className="md:col-span-2">
            <CardContent className="py-8 text-center text-xs text-[#747474]">
              No vehicles registered under {isBus ? "Bus Operations" : "Parcel Operations"} yet. Click <strong>Add Vehicle</strong> to register one.
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
