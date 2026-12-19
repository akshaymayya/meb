"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileSpreadsheet,
  History,
  PenLine,
  RefreshCw,
  Search,
  Settings2,
  Upload,
} from "lucide-react";
import { apiFetch, apiUrl } from "@/lib/api";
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

interface BookingsIngestionViewProps {
  token: string;
  userRole: string;
  onRefreshParent: () => void;
}

type FallbackMode = "none" | "fallback" | "upload" | "manual";

export default function BookingsIngestionView({
  token,
  userRole,
  onRefreshParent,
}: BookingsIngestionViewProps) {
  const isAdmin = userRole === "Company Owner" || userRole === "Super Admin";
  const canImport = userRole !== "Ground Staff";

  // Integration & Sync State
  const [integration, setIntegration] = useState<any>(null);
  const [syncStage, setSyncStage] = useState<string | null>(null);
  const [syncSummary, setSyncSummary] = useState<any>(null);
  const [fallbackMode, setFallbackMode] = useState<FallbackMode>("none");
  const [apiFailure, setApiFailure] = useState<any>(null);
  const [showAdminDiag, setShowAdminDiag] = useState(false);

  // Admin Provider Config Form
  const [cfgProvider, setCfgProvider] = useState("Bitla");
  const [cfgUrl, setCfgUrl] = useState("");
  const [cfgEnabled, setCfgEnabled] = useState(false);

  // File Upload & Preview State
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<any>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [confirmingImport, setConfirmingImport] = useState(false);

  // Manual Entry State
  const [manPnr, setManPnr] = useState("");
  const [manProvider, setManProvider] = useState("Direct Counter");
  const [manRoute, setManRoute] = useState("Bangalore → Mangalore");
  const [manDate, setManDate] = useState(new Date().toISOString().slice(0, 10));
  const [manSeats, setManSeats] = useState(2);
  const [manSeatNums, setManSeatNums] = useState("");
  const [manAmount, setManAmount] = useState(2400);
  const [manStatus, setManStatus] = useState("Confirmed");
  const [manualError, setManualError] = useState<string | null>(null);

  // Bookings Table, Filters & History
  const [activeSubView, setActiveSubView] = useState<"records" | "history">("records");
  const [rows, setRows] = useState<any[]>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [providers, setProviders] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [providerFilter, setProviderFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [dateFrom, setDateFrom] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [selectedRecord, setSelectedRecord] = useState<any>(null);
  const [batches, setBatches] = useState<any[]>([]);

  const loadBookingsTable = useCallback(async () => {
    const params = new URLSearchParams({
      page: String(page),
      page_size: String(pageSize),
    });
    if (search.trim()) params.set("search", search.trim());
    if (providerFilter !== "All") params.set("provider", providerFilter);
    if (statusFilter !== "All") params.set("booking_status", statusFilter);
    if (dateFrom) params.set("date_from", dateFrom);

    const [bkgRes, intRes, batRes] = await Promise.all([
      apiFetch(`/api/bookings?${params.toString()}`, {}, token),
      apiFetch("/api/bookings/integration", {}, token),
      apiFetch("/api/bookings/batches", {}, token),
    ]);

    setRows(bkgRes.items || []);
    setTotalRows(bkgRes.total || 0);
    setProviders(bkgRes.providers || []);
    setIntegration(intRes);
    setCfgProvider(intRes.provider_name || "Bitla");
    setCfgUrl(intRes.api_base_url || "");
    setCfgEnabled(Boolean(intRes.is_configured));
    setBatches(batRes || []);
  }, [token, page, search, providerFilter, statusFilter, dateFrom]);

  useEffect(() => {
    loadBookingsTable().catch(console.error);
  }, [loadBookingsTable]);

  // STEP 1 — Attempt API Import
  const handleImportRecordClick = async (isRetry = false) => {
    setSyncSummary(null);
    setApiFailure(null);
    setUploadError(null);
    setSyncStage("Connecting to your ticketing provider...");
    try {
      await new Promise((r) => setTimeout(r, 250));
      setSyncStage("Fetching booking information...");
      const endpoint = isRetry ? "/api/bookings/retry" : "/api/bookings/sync";
      const res = await apiFetch(endpoint, { method: "POST" }, token);

      if (res.success) {
        setSyncStage("Validating and importing records...");
        await new Promise((r) => setTimeout(r, 200));
        setSyncStage(null);
        setFallbackMode("none");
        setSyncSummary({
          title: "Booking information successfully synchronised.",
          ...res,
        });
        await loadBookingsTable();
        onRefreshParent();
      } else {
        setSyncStage(null);
        setApiFailure(res);
        setFallbackMode("fallback");
        await loadBookingsTable();
      }
    } catch (err: any) {
      setSyncStage(null);
      setApiFailure({
        error_category: "Connection unavailable",
        message: err.message || "Unable to reach booking synchronisation service.",
      });
      setFallbackMode("fallback");
    }
  };

  const handleSaveIntegrationConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated = await apiFetch(
      "/api/bookings/integration",
      {
        method: "PUT",
        body: JSON.stringify({
          provider_name: cfgProvider,
          api_base_url: cfgUrl || null,
          api_key_configured: Boolean(cfgUrl),
          is_configured: cfgEnabled && Boolean(cfgUrl),
        }),
      },
      token
    );
    setIntegration(updated);
    setShowAdminDiag(false);
  };

  // Document Upload Workflow
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setPreviewData(null);

    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    if (!["xlsx", "xls", "csv"].includes(ext)) {
      setUploadError(`Unsupported file '.${ext}'. Please upload a .xlsx, .xls, or .csv export.`);
      return;
    }
    if (file.size === 0) {
      setUploadError("The selected file is empty.");
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(apiUrl("/api/bookings/upload-preview"), {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "Failed to parse booking file.");
      }
      setPreviewData(data);
      setMapping(data.mapping || {});
    } catch (err: any) {
      setUploadError(err.message);
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleReEvaluateMapping = async () => {
    if (!previewData) return;
    setUploadError(null);
    try {
      const res = await apiFetch(
        "/api/bookings/re-evaluate-preview",
        {
          method: "POST",
          body: JSON.stringify({
            upload_token: previewData.upload_token,
            mapping,
          }),
        },
        token
      );
      setPreviewData(res);
    } catch (err: any) {
      setUploadError(err.message);
    }
  };

  const handleConfirmFileImport = async () => {
    if (!previewData) return;
    setConfirmingImport(true);
    setUploadError(null);
    try {
      const res = await apiFetch(
        "/api/bookings/confirm-import",
        {
          method: "POST",
          body: JSON.stringify({
            upload_token: previewData.upload_token,
            mapping,
          }),
        },
        token
      );
      setPreviewData(null);
      setFallbackMode("none");
      setSyncSummary({
        title:
          res.invalid_count > 0
            ? "Import completed with warnings (invalid rows were skipped)."
            : "Booking file successfully imported.",
        provider_name: previewData.import_source,
        ...res,
      });
      await loadBookingsTable();
      onRefreshParent();
    } catch (err: any) {
      setUploadError(err.message);
    } finally {
      setConfirmingImport(false);
    }
  };

  // Manual Entry Workflow
  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualError(null);
    try {
      const res = await apiFetch(
        "/api/bookings/manual",
        {
          method: "POST",
          body: JSON.stringify({
            external_pnr: manPnr,
            provider: manProvider,
            route_name: manRoute,
            travel_date: manDate,
            seats_booked: Number(manSeats),
            seat_numbers: manSeatNums || null,
            gross_amount: Number(manAmount),
            booking_status: manStatus,
          }),
        },
        token
      );
      setManPnr("");
      setManSeatNums("");
      setFallbackMode("none");
      setSyncSummary({
        title: "Manual booking entry saved.",
        provider_name: manProvider,
        ...res,
      });
      await loadBookingsTable();
      onRefreshParent();
    } catch (err: any) {
      setManualError(err.message);
    }
  };

  const visualStatus = syncStage
    ? "Syncing"
    : previewData
    ? previewData.summary.invalid_count > 0
      ? "Validation required"
      : "File uploaded"
    : syncSummary
    ? syncSummary.invalid_count > 0
      ? "Import completed with warnings"
      : "Import completed"
    : integration?.connection_status || "Not Configured";

  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-2 border-b border-[#ececee]">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[24px] font-medium tracking-[-0.02em] text-[#202020]">
              Ticketing & Bookings
            </h1>
            <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 text-[10px]">
              DEMO / ADAPTER RECORDS
            </Badge>
            <Badge
              variant="outline"
              className={
                visualStatus === "Connected" || visualStatus === "Import completed"
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                  : visualStatus === "Connection issue" || visualStatus === "Not Configured"
                  ? "bg-amber-50 text-amber-800 border-amber-200 text-[10px]"
                  : "bg-blue-50 text-blue-700 border-blue-200 text-[10px]"
              }
            >
              {visualStatus}
            </Badge>
          </div>
          <p className="text-xs text-[#747474] mt-1">
            API-first booking ingestion with Excel/CSV fallback and manual entry. Provider:{" "}
            <strong>{integration?.provider_name || "Bitla / External"}</strong>
            {integration?.last_sync_at && (
              <> · Last sync: <span className="font-mono">{integration.last_sync_at.slice(0, 19)}</span></>
            )}
          </p>
        </div>

        {canImport && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() => handleImportRecordClick(false)}
              disabled={Boolean(syncStage)}
              className="bg-[#fd4b23] hover:bg-[#e43f1a] text-white"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncStage ? "animate-spin" : ""}`} />
              Import Record
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setFallbackMode(fallbackMode === "upload" ? "none" : "upload")}
            >
              <Upload className="w-3.5 h-3.5" />
              Upload File
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setFallbackMode(fallbackMode === "manual" ? "none" : "manual")}
            >
              <PenLine className="w-3.5 h-3.5" />
              Manual Entry
            </Button>
          </div>
        )}
      </div>

      {/* STEP 1 Loading Feedback */}
      {syncStage && (
        <Alert className="border-blue-200 bg-blue-50 text-blue-900">
          <RefreshCw className="w-4 h-4 animate-spin" />
          <AlertDescription className="text-xs font-medium">{syncStage}</AlertDescription>
        </Alert>
      )}

      {/* STEP 2 Sync / Import Summary */}
      {syncSummary && (
        <Alert className="border-emerald-200 bg-emerald-50 text-emerald-950">
          <CheckCircle2 className="w-4 h-4 text-emerald-700" />
          <AlertDescription className="text-xs space-y-1.5">
            <div className="font-semibold">{syncSummary.title}</div>
            <div className="flex flex-wrap gap-3 font-mono text-[11px]">
              <span>Received: {syncSummary.received_count}</span>
              <span>Imported: {syncSummary.imported_count}</span>
              <span>Updated: {syncSummary.updated_count}</span>
              <span>Duplicates skipped: {syncSummary.skipped_duplicates}</span>
              <span>Needs review: {syncSummary.needs_review_count}</span>
              <span>Invalid skipped: {syncSummary.invalid_count}</span>
            </div>
          </AlertDescription>
        </Alert>
      )}

      {/* STEP 3 API Failure Fallback Card */}
      {fallbackMode === "fallback" && apiFailure && (
        <Card className="border-amber-200 bg-amber-50/40">
          <CardHeader className="pb-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <CardTitle className="text-base flex items-center gap-2 text-[#202020]">
                  <AlertTriangle className="w-4 h-4 text-[#fd4b23]" />
                  Unable to retrieve booking information
                </CardTitle>
                <CardDescription className="text-xs mt-1 text-[#52525b]">
                  We couldn&apos;t fetch booking records from your connected ticketing provider. You can upload an exported booking file or try connecting again.
                </CardDescription>
              </div>
              <Badge variant="outline" className="bg-white text-amber-900 border-amber-300 text-[10px] shrink-0">
                {apiFailure.error_category || "Connection issue"}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2.5">
              <Button size="sm" onClick={() => setFallbackMode("upload")} className="bg-[#202020] text-white">
                <Upload className="w-3.5 h-3.5" />
                Upload Booking File
              </Button>
              <Button size="sm" variant="outline" onClick={() => handleImportRecordClick(true)}>
                <RefreshCw className="w-3.5 h-3.5" />
                Retry Connection
              </Button>
              <Button size="sm" variant="outline" onClick={() => setFallbackMode("manual")}>
                <PenLine className="w-3.5 h-3.5" />
                Enter Booking Manually
              </Button>
              {isAdmin && (
                <Button size="sm" variant="ghost" onClick={() => setShowAdminDiag(!showAdminDiag)}>
                  <Settings2 className="w-3.5 h-3.5" />
                  Admin Provider Setup
                </Button>
              )}
            </div>

            {isAdmin && showAdminDiag && (
              <form onSubmit={handleSaveIntegrationConfig} className="p-3.5 rounded-lg bg-white border border-[#e8e8e8] space-y-2.5 text-xs">
                <div className="font-semibold text-[#202020]">Administrator Connection Diagnostics & Endpoint Config</div>
                <div className="text-[11px] text-[#747474]">
                  Last failure: {apiFailure.message}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <Input value={cfgProvider} onChange={(e) => setCfgProvider(e.target.value)} placeholder="Provider Name (e.g. Bitla)" />
                  <Input value={cfgUrl} onChange={(e) => setCfgUrl(e.target.value)} placeholder="API URL (http://...)" className="sm:col-span-2" />
                </div>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={cfgEnabled} onChange={(e) => setCfgEnabled(e.target.checked)} />
                  Enable provider API synchronisation
                </label>
                <Button type="submit" size="xs">Save Provider Config</Button>
              </form>
            )}
          </CardContent>
        </Card>
      )}

      {/* Document Upload & Mapping Preview Workflow */}
      {fallbackMode === "upload" && (
        <Card className="border-[#e8e8eb]">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#fd4b23]" />
              Import bookings from a file
            </CardTitle>
            <CardDescription className="text-xs">
              Upload an export from your ticketing or booking platform (.xlsx, .xls, or .csv). MeBus will validate the file and prepare the booking records for import.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-dashed border-[#d4d4d8] bg-[#fafafa] hover:bg-[#f4f4f5] cursor-pointer text-xs font-medium">
                <Upload className="w-4 h-4 text-[#fd4b23]" />
                <span>{uploading ? "Validating & parsing file..." : "Choose .xlsx, .xls, or .csv file"}</span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
              <Button variant="ghost" size="xs" onClick={() => { setFallbackMode("none"); setPreviewData(null); }}>
                Close
              </Button>
            </div>

            {uploadError && (
              <Alert variant="destructive">
                <AlertDescription className="text-xs">{uploadError}</AlertDescription>
              </Alert>
            )}

            {previewData && (
              <div className="space-y-4 pt-2 border-t border-[#ececee]">
                {/* Summary Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                  <div className="p-2.5 rounded-lg bg-[#f4f4f5]">
                    <div className="text-[#747474]">Total Rows</div>
                    <div className="text-base font-mono font-semibold">{previewData.summary.total_rows}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-emerald-50">
                    <div className="text-emerald-700">Valid</div>
                    <div className="text-base font-mono font-semibold text-emerald-800">{previewData.summary.valid_count}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-rose-50">
                    <div className="text-rose-700">Invalid</div>
                    <div className="text-base font-mono font-semibold text-rose-800">{previewData.summary.invalid_count}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-amber-50">
                    <div className="text-amber-700">Duplicates</div>
                    <div className="text-base font-mono font-semibold text-amber-800">{previewData.summary.duplicate_count}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-100">
                    <div className="text-slate-600">Missing Info</div>
                    <div className="text-base font-mono font-semibold">{previewData.summary.missing_info_count}</div>
                  </div>
                </div>

                {/* Column Mapping Editor */}
                <div className="p-3.5 rounded-lg bg-[#fafafa] border border-[#ececee] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-semibold text-[#202020]">Detected Field Mappings</div>
                    <Button size="xs" variant="outline" onClick={handleReEvaluateMapping}>
                      Re-check Mapping
                    </Button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                    {previewData.canonical_fields.map((field: string) => (
                      <div key={field} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded border border-[#e8e8e8]">
                        <span className="font-mono text-[11px] text-[#52525b]">{field}</span>
                        <select
                          value={mapping[field] || ""}
                          onChange={(e) => setMapping({ ...mapping, [field]: e.target.value })}
                          className="text-xs border-none bg-transparent focus:outline-none max-w-[130px]"
                        >
                          <option value="">-- Unmapped --</option>
                          {previewData.columns.map((col: string) => (
                            <option key={col} value={col}>{col}</option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Preview Table */}
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Row</TableHead>
                      <TableHead>PNR</TableHead>
                      <TableHead>Route</TableHead>
                      <TableHead>Journey Date</TableHead>
                      <TableHead>Seats</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Validation / Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {previewData.preview_rows.slice(0, 15).map((r: any) => (
                      <TableRow key={r.row_index}>
                        <TableCell className="font-mono text-xs">{r.row_index}</TableCell>
                        <TableCell className="font-mono text-xs">{r.canonical.external_pnr || "—"}</TableCell>
                        <TableCell className="text-xs">{r.canonical.route_name || "—"}</TableCell>
                        <TableCell className="font-mono text-xs">{r.canonical.travel_date || "—"}</TableCell>
                        <TableCell className="font-mono text-xs">{r.canonical.seats_booked}</TableCell>
                        <TableCell className="font-mono text-xs">
                          {r.canonical.gross_amount !== null ? `₹${r.canonical.gross_amount}` : "—"}
                        </TableCell>
                        <TableCell className="text-xs">
                          <Badge
                            variant="outline"
                            className={
                              r.action === "import" || r.action === "update"
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                                : r.action === "skip_duplicate"
                                ? "bg-amber-50 text-amber-800 border-amber-200 text-[10px]"
                                : "bg-rose-50 text-rose-700 border-rose-200 text-[10px]"
                            }
                          >
                            {r.action}
                          </Badge>
                          {r.errors?.length > 0 && (
                            <div className="text-[10px] text-rose-600 mt-0.5">{r.errors.join("; ")}</div>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>

                <div className="flex items-center justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={() => setPreviewData(null)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={confirmingImport || previewData.summary.valid_count === 0}
                    onClick={handleConfirmFileImport}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    {confirmingImport ? "Importing..." : "Confirm Import"}
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Manual Entry Alternative */}
      {fallbackMode === "manual" && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Enter Booking Manually</CardTitle>
            <CardDescription className="text-xs">
              Records entered here are tagged as <strong>Manual Entry</strong> and protected from silent external overwrites.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {manualError && (
              <Alert variant="destructive" className="mb-3">
                <AlertDescription className="text-xs">{manualError}</AlertDescription>
              </Alert>
            )}
            <form onSubmit={handleManualSubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <Input required value={manPnr} onChange={(e) => setManPnr(e.target.value)} placeholder="External PNR *" />
              <Input required value={manProvider} onChange={(e) => setManProvider(e.target.value)} placeholder="Provider / Channel *" />
              <Input required value={manRoute} onChange={(e) => setManRoute(e.target.value)} placeholder="Route *" />
              <Input required type="date" value={manDate} onChange={(e) => setManDate(e.target.value)} />
              <Input required type="number" min={1} value={manSeats} onChange={(e) => setManSeats(Number(e.target.value))} placeholder="Seats *" />
              <Input value={manSeatNums} onChange={(e) => setManSeatNums(e.target.value)} placeholder="Seat Nos (e.g. L1, L2)" />
              <Input required type="number" min={0} value={manAmount} onChange={(e) => setManAmount(Number(e.target.value))} placeholder="Gross Amount (₹) *" />
              <select value={manStatus} onChange={(e) => setManStatus(e.target.value)} className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white">
                <option>Confirmed</option>
                <option>Pending</option>
                <option>Cancelled</option>
              </select>
              <div className="sm:col-span-4 flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setFallbackMode("none")}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" className="bg-[#202020] text-white">
                  Save Manual Booking
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Records vs Import History Tabs */}
      <div className="flex items-center gap-2">
        <Button
          size="xs"
          variant={activeSubView === "records" ? "default" : "outline"}
          onClick={() => setActiveSubView("records")}
        >
          Booking Records ({totalRows})
        </Button>
        <Button
          size="xs"
          variant={activeSubView === "history" ? "default" : "outline"}
          onClick={() => setActiveSubView("history")}
        >
          <History className="w-3.5 h-3.5" />
          Import History ({batches.length})
        </Button>
      </div>

      {activeSubView === "records" ? (
        <Card>
          <CardContent className="pt-4 space-y-4">
            {/* Search & Filters */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8b8b8b] absolute left-2.5 top-2.5" />
                <Input
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  placeholder="Search PNR, route, provider..."
                  className="pl-8"
                />
              </div>
              <select
                value={providerFilter}
                onChange={(e) => { setProviderFilter(e.target.value); setPage(1); }}
                className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
              >
                <option value="All">All Providers</option>
                {providers.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
              >
                <option value="All">All Booking Statuses</option>
                <option value="Confirmed">Confirmed</option>
                <option value="Pending">Pending</option>
                <option value="Cancelled">Cancelled</option>
              </select>
              <Input
                type="date"
                value={dateFrom}
                onChange={(e) => { setDateFrom(e.target.value); setPage(1); }}
                title="Filter from journey date"
              />
            </div>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>PNR</TableHead>
                  <TableHead>Provider</TableHead>
                  <TableHead>Route</TableHead>
                  <TableHead>Journey Date</TableHead>
                  <TableHead>Seats</TableHead>
                  <TableHead>Gross Amount</TableHead>
                  <TableHead>Booking Status</TableHead>
                  <TableHead>Import Source</TableHead>
                  <TableHead>Imported At</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((b) => (
                  <TableRow
                    key={b.id}
                    onClick={() => setSelectedRecord(b)}
                    className="cursor-pointer"
                  >
                    <TableCell className="font-mono font-semibold">{b.external_pnr}</TableCell>
                    <TableCell className="text-xs">{b.provider}</TableCell>
                    <TableCell className="text-xs">{b.route_name}</TableCell>
                    <TableCell className="font-mono text-xs">{b.travel_date}</TableCell>
                    <TableCell className="font-mono text-xs">
                      {b.seats_booked} {b.seat_numbers ? `(${b.seat_numbers})` : ""}
                    </TableCell>
                    <TableCell className="font-mono font-semibold text-xs">
                      ₹{Number(b.gross_amount).toLocaleString("en-IN")}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[10px]">
                        {b.booking_status || "Confirmed"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary" className="text-[10px]">
                        {b.import_source || (b.is_demo ? "Demo Seed" : "Manual Entry")}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-[11px] text-[#747474]">
                      {b.created_at?.slice(0, 16).replace("T", " ")}
                    </TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={9} className="py-8 text-center text-xs text-[#747474]">
                      No booking records found. Click <strong>Import Record</strong> to sync from your ticketing provider or upload an export file.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>

            {/* Pagination */}
            <div className="flex items-center justify-between text-xs text-[#747474]">
              <span>Page {page} of {totalPages} ({totalRows} records)</span>
              <div className="flex items-center gap-1.5">
                <Button size="xs" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  <ChevronLeft className="w-3.5 h-3.5" /> Prev
                </Button>
                <Button size="xs" variant="outline" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                  Next <ChevronRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="pt-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Batch ID</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Provider / File</TableHead>
                  <TableHead>Imported / Updated / Skipped</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>By</TableHead>
                  <TableHead>Timestamp</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {batches.map((bat) => (
                  <TableRow key={bat.id}>
                    <TableCell className="font-mono text-xs">{bat.id}</TableCell>
                    <TableCell className="text-xs">{bat.import_source}</TableCell>
                    <TableCell className="text-xs">{bat.source_file_ref || bat.provider}</TableCell>
                    <TableCell className="font-mono text-xs">
                      +{bat.imported_count} / ↻{bat.updated_count} / ⊘{bat.skipped_duplicates} (err: {bat.invalid_count})
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[10px]">{bat.status}</Badge>
                    </TableCell>
                    <TableCell className="text-xs">{bat.created_by}</TableCell>
                    <TableCell className="font-mono text-[11px] text-[#747474]">
                      {bat.created_at?.slice(0, 16).replace("T", " ")}
                    </TableCell>
                  </TableRow>
                ))}
                {batches.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="py-6 text-center text-xs text-[#747474]">
                      No import batches recorded yet.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Selected Record Detail */}
      {selectedRecord && (
        <Card>
          <CardHeader className="pb-2 flex-row items-center justify-between">
            <CardTitle className="text-sm">Booking Record Details: {selectedRecord.external_pnr}</CardTitle>
            <Button size="xs" variant="ghost" onClick={() => setSelectedRecord(null)}>Close</Button>
          </CardHeader>
          <CardContent className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div><span className="text-[#747474]">Batch ID:</span> <span className="font-mono">{selectedRecord.import_batch_id || "Seed"}</span></div>
            <div><span className="text-[#747474]">Source File:</span> {selectedRecord.source_file_ref || "N/A"}</div>
            <div><span className="text-[#747474]">Payment Ref:</span> <span className="font-mono">{selectedRecord.payment_ref || "N/A"}</span></div>
            <div><span className="text-[#747474]">Sync Status:</span> {selectedRecord.sync_status}</div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
