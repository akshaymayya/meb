"use client";

import React, { useState } from "react";
import { apiFetch } from "@/lib/api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import BookingsIngestionView from "./BookingsIngestionView";

interface BookingsAndReconViewProps {
  mode: "bookings" | "reconciliation";
  token: string;
  userRole: string;
  bookings: any[];
  reconciliations: any[];
  onRefresh: () => void;
}

export default function BookingsAndReconView({
  mode,
  token,
  userRole,
  reconciliations,
  onRefresh,
}: BookingsAndReconViewProps) {
  const [error, setError] = useState<string | null>(null);

  if (mode === "bookings") {
    return (
      <BookingsIngestionView
        token={token}
        userRole={userRole}
        onRefreshParent={onRefresh}
      />
    );
  }

  const handleReconReview = async (recId: string, status: string) => {
    setError(null);
    try {
      await apiFetch(
        `/api/reconciliation/${recId}/review`,
        {
          method: "PATCH",
          body: JSON.stringify({
            status,
            reviewer_notes: `Marked ${status} by ${userRole}`,
          }),
        },
        token
      );
      onRefresh();
    } catch (e: any) {
      setError(e.message);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Finance & Settlement Reconciliation
          </h1>
          <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 text-[10px]">
            DEMO DATA
          </Badge>
        </div>
        <p className="text-xs text-slate-500 mt-0.5">
          Compare expected booking totals against received platform settlements. Discrepancies require human review and approval.
        </p>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription className="text-xs">{error}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardContent className="pt-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cycle / Provider</TableHead>
                <TableHead>Route</TableHead>
                <TableHead>Expected</TableHead>
                <TableHead>Received</TableHead>
                <TableHead>Variance</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Review</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {reconciliations.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-semibold">
                    {r.period_label}
                    <div className="text-[10px] text-slate-400 font-normal">{r.provider}</div>
                  </TableCell>
                  <TableCell>{r.route_name}</TableCell>
                  <TableCell className="font-mono">₹{Number(r.expected_amount).toLocaleString("en-IN")}</TableCell>
                  <TableCell className="font-mono">₹{Number(r.received_amount).toLocaleString("en-IN")}</TableCell>
                  <TableCell className={`font-mono font-bold ${r.variance_amount < 0 ? "text-rose-600" : "text-emerald-700"}`}>
                    ₹{Number(r.variance_amount).toLocaleString("en-IN")}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={
                        r.status === "Discrepancy Flagged"
                          ? "bg-amber-50 text-amber-800 border-amber-200 text-[10px]"
                          : r.status === "Approved" || r.status === "Matched"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                          : "bg-blue-50 text-blue-700 border-blue-200 text-[10px]"
                      }
                    >
                      {r.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="space-x-1.5">
                    {r.status === "Discrepancy Flagged" && (
                      <Button size="xs" onClick={() => handleReconReview(r.id, "Under Review")} className="bg-blue-600 hover:bg-blue-700 text-white">
                        Mark Under Review
                      </Button>
                    )}
                    {(r.status === "Discrepancy Flagged" || r.status === "Under Review") && (
                      <Button size="xs" onClick={() => handleReconReview(r.id, "Approved")} className="bg-emerald-600 hover:bg-emerald-700 text-white">
                        Owner Approve
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
