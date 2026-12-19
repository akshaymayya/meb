"use client";

import React, { useState } from "react";
import { apiFetch } from "@/lib/api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface RoutesAndTripsViewProps {
  token: string;
  buses: any[];
  trips: any[];
  employees: any[];
  onRefresh: () => void;
}

export default function RoutesAndTripsView({
  token,
  buses,
  trips,
  employees,
  onRefresh,
}: RoutesAndTripsViewProps) {
  const [source, setSource] = useState("Bangalore");
  const [destination, setDestination] = useState("Mangalore");
  const [travelDate, setTravelDate] = useState(new Date().toISOString().slice(0, 10));
  const [analysis, setAnalysis] = useState<any>(null);
  const [analyzing, setAnalyzing] = useState(false);

  const [busId, setBusId] = useState(buses.find((b) => b.status === "Available")?.id || "B1");
  const [driverId, setDriverId] = useState(
    employees.find((e) => e.role === "Driver" && e.status === "Available")?.id || "E1"
  );
  const [helperId, setHelperId] = useState(
    employees.find((e) => e.role === "Helper" && e.status === "Available")?.id || "E4"
  );
  const [depTime, setDepTime] = useState("21:30");
  const [recommendations, setRecommendations] = useState<any>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runRouteAnalysis = async () => {
    setAnalyzing(true);
    setError(null);
    try {
      const res = await apiFetch(
        "/api/routes/analyze",
        {
          method: "POST",
          body: JSON.stringify({ source, destination, travel_date: travelDate, bus_type: "Volvo" }),
        },
        token
      );
      setAnalysis(res);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setAnalyzing(false);
    }
  };

  const fetchSmartCrew = async () => {
    setError(null);
    try {
      const res = await apiFetch(
        "/api/employees/recommend",
        {
          method: "POST",
          body: JSON.stringify({
            source,
            destination,
            travel_date: travelDate,
            departure_time: depTime,
            bus_type: "Standard",
          }),
        },
        token
      );
      setRecommendations(res);
      if (res.recommended_drivers?.[0]) setDriverId(res.recommended_drivers[0].employee.id);
      if (res.recommended_helpers?.[0]) setHelperId(res.recommended_helpers[0].employee.id);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleAssignTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch(
        "/api/trips/assign",
        {
          method: "POST",
          body: JSON.stringify({
            route_source: source,
            route_destination: destination,
            bus_id: busId,
            driver_id: driverId,
            helper_1_id: helperId,
            travel_date: travelDate,
            departure_time: depTime,
          }),
        },
        token
      );
      setFeedback(`Trip ${res.id} scheduled (${source} → ${destination}).`);
      onRefresh();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleTripAction = async (tripId: string, action: "depart" | "verify-arrival" | "cancel") => {
    setError(null);
    setFeedback(null);
    try {
      const body =
        action === "depart"
          ? { verified_by: "Depot Dispatcher" }
          : action === "verify-arrival"
          ? { verified_by: "Destination Supervisor", trigger_rest: true }
          : undefined;
      await apiFetch(
        `/api/trips/${tripId}/${action}`,
        {
          method: "POST",
          body: body ? JSON.stringify(body) : undefined,
        },
        token
      );
      setFeedback(
        action === "verify-arrival"
          ? `Arrival verified for ${tripId}. Crew location updated to destination.`
          : `Trip ${tripId} updated (${action}).`
      );
      onRefresh();
    } catch (e: any) {
      setError(e.message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Routes, Corridor Intelligence & Trips
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Deterministic corridor feasibility, smart crew matching, and verified-arrival trip lifecycle.
        </p>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription className="text-xs">{error}</AlertDescription>
        </Alert>
      )}
      {feedback && (
        <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900">
          <AlertDescription className="text-xs">{feedback}</AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Corridor Feasibility Analyzer</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <Input value={source} onChange={(e) => setSource(e.target.value)} placeholder="Origin" className="text-xs" />
              <Input value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Destination" className="text-xs" />
              <Input type="date" value={travelDate} onChange={(e) => setTravelDate(e.target.value)} className="text-xs" />
            </div>
            <div className="flex gap-2">
              <Button size="sm" onClick={runRouteAnalysis} disabled={analyzing}>
                {analyzing ? "Analyzing..." : "Analyze Corridor"}
              </Button>
              <Button size="sm" variant="outline" onClick={fetchSmartCrew} className="border-emerald-600 text-emerald-700 hover:bg-emerald-50">
                Smart Crew Match
              </Button>
            </div>

            {analysis && (
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">
                    {analysis.source} → {analysis.destination}
                  </span>
                  <Badge className="bg-emerald-100 text-emerald-800 text-[10px]">
                    {analysis.recommendation}
                  </Badge>
                </div>
                <div className="grid grid-cols-3 gap-2 font-mono tabular-nums pt-1">
                  <div>Est. Rev: ₹{Math.round(analysis.estimated_revenue).toLocaleString("en-IN")}</div>
                  <div>Est. Cost: ₹{Math.round(analysis.estimated_cost).toLocaleString("en-IN")}</div>
                  <div className="font-bold text-emerald-700">
                    Profit: ₹{Math.round(analysis.estimated_profit).toLocaleString("en-IN")}
                  </div>
                </div>
                <div className="text-[11px] text-slate-600">
                  Demand: {analysis.demand_level} · Weather: {analysis.weather_report} · {analysis.reason}
                </div>
              </div>
            )}

            {recommendations && (
              <div className="p-3 rounded-lg bg-emerald-50/50 border border-emerald-200 text-xs space-y-1">
                <div className="font-semibold text-emerald-900">Smart Crew Advisor Suggestions</div>
                <div>
                  Top Driver:{" "}
                  <strong>{recommendations.recommended_drivers?.[0]?.employee?.name || "None"}</strong> (
                  {recommendations.recommended_drivers?.[0]?.match_reason || "N/A"})
                </div>
                <div>
                  Top Helper:{" "}
                  <strong>{recommendations.recommended_helpers?.[0]?.employee?.name || "None"}</strong>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Schedule & Dispatch Trip</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAssignTrip} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-slate-600 font-medium mb-1">Vehicle</label>
                  <select
                    value={busId}
                    onChange={(e) => setBusId(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
                  >
                    {buses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.plate_number} ({b.type}) — {b.status}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 font-medium mb-1">Departure Time</label>
                  <Input type="time" value={depTime} onChange={(e) => setDepTime(e.target.value)} />
                </div>
                <div>
                  <label className="block text-slate-600 font-medium mb-1">Driver</label>
                  <select
                    value={driverId}
                    onChange={(e) => setDriverId(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
                  >
                    {employees
                      .filter((e) => e.role === "Driver")
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.current_location} · {d.status})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 font-medium mb-1">Helper</label>
                  <select
                    value={helperId}
                    onChange={(e) => setHelperId(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
                  >
                    {employees
                      .filter((e) => e.role === "Helper")
                      .map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name} ({h.current_location} · {h.status})
                        </option>
                      ))}
                  </select>
                </div>
              </div>
              <Button type="submit" className="w-full bg-emerald-600 hover:bg-emerald-700 text-white">
                Assign Trip & Lock Vehicle
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Trip Operations Log</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Trip</TableHead>
                <TableHead>Corridor</TableHead>
                <TableHead>Vehicle & Crew</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Lifecycle Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {trips.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-mono text-[11px]">{t.id}</TableCell>
                  <TableCell className="font-semibold">
                    {t.route_source} → {t.route_destination}
                    <div className="text-[10px] text-slate-400 font-normal">
                      {t.travel_date} · {t.departure_time}
                    </div>
                  </TableCell>
                  <TableCell>
                    {t.bus_plate || t.bus_id} · {t.driver_name || t.driver_id}
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary" className="text-[10px]">
                      {t.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="space-x-1.5">
                    {t.status === "Scheduled" && (
                      <Button size="xs" onClick={() => handleTripAction(t.id, "depart")} className="bg-blue-600 hover:bg-blue-700 text-white">
                        Verify Departure
                      </Button>
                    )}
                    {t.status === "En Route" && (
                      <Button size="xs" onClick={() => handleTripAction(t.id, "verify-arrival")} className="bg-emerald-600 hover:bg-emerald-700 text-white">
                        Verify Arrival
                      </Button>
                    )}
                    {(t.status === "Scheduled" || t.status === "En Route") && (
                      <Button size="xs" variant="destructive" onClick={() => handleTripAction(t.id, "cancel")}>
                        Cancel
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {trips.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-6 text-center text-slate-400">
                    No trips recorded yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
