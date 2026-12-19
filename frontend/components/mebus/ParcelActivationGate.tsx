"use client";

import React, { useState } from "react";
import { Package } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";

interface Branch {
  id: string;
  name: string;
  city: string;
}

interface ParcelActivationGateProps {
  token: string;
  userRole: string;
  branches: Branch[];
  onActivated: () => void;
  onCancel: () => void;
}

export default function ParcelActivationGate({
  token,
  userRole,
  branches,
  onActivated,
  onCancel,
}: ParcelActivationGateProps) {
  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [serviceType, setServiceType] = useState("passenger_buses");
  const [selectedBranches, setSelectedBranches] = useState<string[]>(
    branches.map((b) => b.id)
  );
  const [branchToBranch, setBranchToBranch] = useState(true);
  const [doorstep, setDoorstep] = useState(false);
  const [qrPractice, setQrPractice] = useState("No existing scanning (use MEBUS QR)");
  const [trackEveryTransfer, setTrackEveryTransfer] = useState(true);
  const [department, setDepartment] = useState("Branch Operations");

  const canActivate = userRole === "Company Owner" || userRole === "Super Admin";

  const toggleBranch = (id: string) => {
    setSelectedBranches((prev) =>
      prev.includes(id) ? prev.filter((b) => b !== id) : [...prev, id]
    );
  };

  const handleFinish = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(
        "/api/tenancy/services/parcel/activate",
        {
          method: "POST",
          body: JSON.stringify({
            parcel_service_type: serviceType,
            parcel_branch_ids: selectedBranches,
            branch_to_branch_enabled: branchToBranch,
            doorstep_enabled: doorstep,
            qr_scanning_practice: qrPractice,
            track_every_transfer: trackEveryTransfer,
            responsible_department: department,
          }),
        },
        token
      );
      onActivated();
    } catch (err: any) {
      setError(err.message || "Failed to activate Parcel Operations");
    } finally {
      setSubmitting(false);
    }
  };

  if (!wizardOpen) {
    return (
      <Card className="max-w-2xl mx-auto mt-8">
        <CardHeader>
          <div className="flex items-center gap-2 mb-2">
            <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200">
              <Package className="w-3 h-3 mr-1" />
              Optional Workspace
            </Badge>
          </div>
          <CardTitle className="text-2xl">
            Do you also offer parcel transportation services?
          </CardTitle>
          <CardDescription className="text-sm leading-relaxed pt-1">
            Enable Parcel Operations to manage parcel bookings, vehicle loading,
            branch transfers and parcel tracking alongside your existing transport
            operations.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!canActivate && (
            <Alert>
              <AlertDescription className="text-xs">
                Your current role is <strong>{userRole}</strong>. Only a{" "}
                <strong>Company Owner</strong> or <strong>Super Admin</strong> can
                enable new workspaces for the organisation.
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
        <CardFooter className="gap-3">
          <Button
            disabled={!canActivate}
            onClick={() => setWizardOpen(true)}
            className="bg-amber-600 hover:bg-amber-700 text-white"
          >
            Enable Parcel Operations
          </Button>
          <Button variant="outline" onClick={onCancel}>
            Not right now
          </Button>
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card className="max-w-2xl mx-auto mt-4">
      <CardHeader className="border-b border-slate-100">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-lg">Parcel Operations Onboarding</CardTitle>
            <CardDescription className="text-xs">
              Step {step} of 7 — Configure how your organisation handles parcels
            </CardDescription>
          </div>
          <Badge variant="outline" className="font-mono text-amber-700 bg-amber-50 border-amber-200">
            {Math.round((step / 7) * 100)}%
          </Badge>
        </div>
        <Progress value={(step / 7) * 100} className="mt-3" />
      </CardHeader>

      <CardContent className="pt-6 min-h-[220px] space-y-4">
        {error && (
          <Alert variant="destructive">
            <AlertDescription className="text-xs">{error}</AlertDescription>
          </Alert>
        )}

        {step === 1 && (
          <div className="space-y-3">
            <label className="block text-sm font-semibold text-slate-800">
              1. What type of parcel service do you operate?
            </label>
            {[
              { id: "passenger_buses", label: "Passenger buses carrying parcels (luggage/cargo bay)" },
              { id: "dedicated_parcel_vehicles", label: "Dedicated parcel vehicles" },
              { id: "both", label: "Both passenger buses & dedicated parcel vehicles" },
              { id: "other", label: "Other arrangement" },
            ].map((opt) => (
              <label
                key={opt.id}
                className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition ${
                  serviceType === opt.id
                    ? "border-amber-500 bg-amber-50/50"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <input
                  type="radio"
                  name="serviceType"
                  checked={serviceType === opt.id}
                  onChange={() => setServiceType(opt.id)}
                />
                <span className="text-sm text-slate-800">{opt.label}</span>
              </label>
            ))}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <label className="block text-sm font-semibold text-slate-800">
              2. Which branches or locations handle parcels?
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {branches.map((b) => (
                <label
                  key={b.id}
                  className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedBranches.includes(b.id)}
                    onChange={() => toggleBranch(b.id)}
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-slate-800">{b.name}</div>
                    <div className="text-slate-500">{b.city}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3">
            <label className="block text-sm font-semibold text-slate-800">
              3. Is branch-to-branch parcel transport available? (Optional)
            </label>
            <div className="flex gap-3">
              <Button
                type="button"
                variant={branchToBranch ? "default" : "outline"}
                onClick={() => setBranchToBranch(true)}
                className={`flex-1 ${branchToBranch ? "bg-amber-600 hover:bg-amber-700" : ""}`}
              >
                Yes — Branch-to-Branch Transfers
              </Button>
              <Button
                type="button"
                variant={!branchToBranch ? "default" : "outline"}
                onClick={() => setBranchToBranch(false)}
                className={`flex-1 ${!branchToBranch ? "bg-amber-600 hover:bg-amber-700" : ""}`}
              >
                No — Direct Only
              </Button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-3">
            <label className="block text-sm font-semibold text-slate-800">
              4. Is doorstep pickup or delivery offered? (Optional)
            </label>
            <div className="flex gap-3">
              <Button
                type="button"
                variant={doorstep ? "default" : "outline"}
                onClick={() => setDoorstep(true)}
                className={`flex-1 ${doorstep ? "bg-amber-600 hover:bg-amber-700" : ""}`}
              >
                Yes — Doorstep Pickup / Delivery
              </Button>
              <Button
                type="button"
                variant={!doorstep ? "default" : "outline"}
                onClick={() => setDoorstep(false)}
                className={`flex-1 ${!doorstep ? "bg-amber-600 hover:bg-amber-700" : ""}`}
              >
                No — Counter / Branch Pickup Only
              </Button>
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-3">
            <label className="block text-sm font-semibold text-slate-800">
              5. Existing QR/barcode scanning practices (Optional)
            </label>
            <select
              value={qrPractice}
              onChange={(e) => setQrPractice(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option>No existing scanning (use MEBUS QR)</option>
              <option>Manual paper waybill + stickers</option>
              <option>Mobile camera QR scanning</option>
              <option>Dedicated handheld barcode scanner</option>
            </select>
          </div>
        )}

        {step === 6 && (
          <div className="space-y-3">
            <label className="block text-sm font-semibold text-slate-800">
              6. Track parcel movement at each branch and vehicle transfer? (Optional)
            </label>
            <div className="flex gap-3">
              <Button
                type="button"
                variant={trackEveryTransfer ? "default" : "outline"}
                onClick={() => setTrackEveryTransfer(true)}
                className={`flex-1 ${trackEveryTransfer ? "bg-amber-600 hover:bg-amber-700" : ""}`}
              >
                Yes — Scan at Every Handoff
              </Button>
              <Button
                type="button"
                variant={!trackEveryTransfer ? "default" : "outline"}
                onClick={() => setTrackEveryTransfer(false)}
                className={`flex-1 ${!trackEveryTransfer ? "bg-amber-600 hover:bg-amber-700" : ""}`}
              >
                Origin & Delivery Only
              </Button>
            </div>
          </div>
        )}

        {step === 7 && (
          <div className="space-y-3">
            <label className="block text-sm font-semibold text-slate-800">
              7. Responsible employees or department (Optional)
            </label>
            <Input
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="e.g., Branch Operations & Parcel Desk"
            />
          </div>
        )}
      </CardContent>

      <CardFooter className="justify-between border-t border-slate-100">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => (step === 1 ? setWizardOpen(false) : setStep(step - 1))}
        >
          {step === 1 ? "Cancel" : "Back"}
        </Button>

        <div className="flex items-center gap-2">
          {step >= 3 && step < 7 && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setStep(step + 1)}>
              Skip
            </Button>
          )}
          {step < 7 ? (
            <Button
              type="button"
              size="sm"
              onClick={() => setStep(step + 1)}
              className="bg-amber-600 hover:bg-amber-700 text-white"
            >
              Continue
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={submitting}
              onClick={handleFinish}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {submitting ? "Activating..." : "Complete & Activate Parcel Workspace"}
            </Button>
          )}
        </div>
      </CardFooter>
    </Card>
  );
}
