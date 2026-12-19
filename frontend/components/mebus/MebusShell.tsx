"use client";

import React, { useState } from "react";
import { Bell, Building2, Bus, ChevronRight, LayoutGrid, Menu, Package, UserCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export type WorkspaceType = "bus" | "parcel" | "company";

export interface DemoUserOption {
  id: string;
  name: string;
  email: string;
  role: string;
  organisation_id: string;
  organisation_name: string;
  branch_id?: string;
  branch_name?: string;
}

export interface NavItem {
  id: string;
  label: string;
  badge?: string | number | null;
}

interface MebusShellProps {
  workspace: WorkspaceType;
  onWorkspaceChange: (ws: WorkspaceType) => void;
  activeNav: string;
  onNavChange: (id: string) => void;
  navItems: NavItem[];
  currentUser: DemoUserOption | null;
  demoUsers: DemoUserOption[];
  onSwitchUser: (email: string) => void;
  parcelEnabled: boolean;
  alertCount: number;
  children: React.ReactNode;
}

export default function MebusShell({
  workspace,
  onWorkspaceChange,
  activeNav,
  onNavChange,
  navItems,
  currentUser,
  demoUsers,
  onSwitchUser,
  parcelEnabled,
  alertCount,
  children,
}: MebusShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const isParcel = workspace === "parcel";
  const isCompany = workspace === "company";

  const currentNavLabel = isCompany
    ? "Company Profile"
    : navItems.find((n) => n.id === activeNav)?.label ||
      (isParcel ? "Parcel Activation" : "Overview");

  const coreIds = new Set([
    "overview",
    "routes-trips",
    "bookings",
    "reconciliation",
    "parcel-overview",
    "parcel-list",
    "parcel-tracking",
    "parcel-scan",
    "parcel-loading",
    "parcel-transfers",
  ]);
  const assetIds = new Set([
    "bus-fleet",
    "bus-compliance",
    "bus-maintenance",
    "bus-inventory",
    "parcel-fleet",
    "parcel-compliance",
    "parcel-maintenance",
    "parcel-inventory",
  ]);
  const opsIds = new Set(["tasks", "reports", "parcel-settings", "company-profile"]);

  const coreItems = navItems.filter((n) => coreIds.has(n.id));
  const assetItems = navItems.filter((n) => assetIds.has(n.id));
  const opsItems = navItems.filter((n) => opsIds.has(n.id));

  const renderNavGroup = (title: string, items: NavItem[]) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-1">
        <div className="px-2.5 pt-2 pb-1 text-[11px] font-medium tracking-wider uppercase text-[#a6a6a6]">
          {title}
        </div>
        {items.map((item) => {
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                onNavChange(item.id);
                setMobileOpen(false);
              }}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-[8px] text-[13.5px] font-medium transition cursor-pointer ${
                active
                  ? "bg-[#ececed] text-black shadow-[inset_0_0_0_1.1px_#e8e8e8]"
                  : "text-[#646871] hover:bg-[#ececed]/60 hover:text-[#202020]"
              }`}
            >
              <span>{item.label}</span>
              {item.badge !== undefined && item.badge !== null && (
                <span className="px-1.5 py-0.5 rounded-[5.5px] text-[11px] font-normal text-white bg-gradient-to-b from-[#fd4b23] to-[#ff8e74] shadow-2xs">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="min-h-screen flex bg-[#f5f5f5] text-[#202020]">
      {/* Left Sidebar (Vertical-Scoped — no generic Shared Services) */}
      <aside
        className={`${
          mobileOpen ? "fixed inset-y-0 left-0 z-50 flex shadow-2xl" : "hidden"
        } lg:flex w-[256px] shrink-0 bg-[#f5f5f5] flex-col px-4 py-5 select-none`}
      >
        <div className="flex items-center justify-between px-1.5 mb-7">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-[6px] bg-[#fd4b23] flex items-center justify-center shadow-xs relative overflow-hidden">
              <div className="absolute inset-0 bg-gradient-to-b from-white/15 to-transparent" />
              <span className="text-white font-bold text-xs relative">M</span>
            </div>
            <span className="font-bold tracking-tight text-[15px] text-black">MeBus</span>
          </div>
          {currentUser && (
            <Badge variant="outline" className="text-[10px] font-mono bg-white border-[#e8e8e8] text-[#646871]">
              {currentUser.organisation_id}
            </Badge>
          )}
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto">
          {isCompany ? (
            renderNavGroup("ORGANISATION", [
              { id: "company-profile", label: "Company Profile" },
            ])
          ) : (
            <>
              {renderNavGroup(isParcel ? "PARCEL OPERATIONS" : "BUS OPERATIONS", coreItems)}
              {assetItems.length > 0 && (
                <>
                  <div className="h-px bg-[#e8e8e8] mx-1" />
                  {renderNavGroup(
                    isParcel ? "PARCEL FLEET & INVENTORY" : "BUS FLEET & INVENTORY",
                    assetItems
                  )}
                </>
              )}
              {opsItems.length > 0 && (
                <>
                  <div className="h-px bg-[#e8e8e8] mx-1" />
                  {renderNavGroup("WORKFLOW & REPORTS", opsItems)}
                </>
              )}
            </>
          )}
        </nav>

        {currentUser && (
          <button
            onClick={() => onWorkspaceChange("company")}
            className="mt-4 pt-3 border-t border-[#e8e8e8] px-2 text-left text-[11px] text-[#747474] space-y-0.5 hover:text-[#202020] cursor-pointer"
          >
            <div className="font-medium text-[#202020]">{currentUser.name}</div>
            <div>{currentUser.role}</div>
            <div className="text-[10px] text-[#fd4b23] font-medium">
              View Company Profile →
            </div>
          </button>
        )}
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col pr-0 lg:pr-5 pb-5">
        <header className="h-[68px] px-4 lg:px-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setMobileOpen(!mobileOpen)}
              className="lg:hidden text-[#646871]"
              aria-label="Toggle navigation"
            >
              <Menu className="w-4 h-4" />
            </Button>

            {/* Breadcrumb */}
            <div className="hidden xl:flex items-center gap-1.5 text-[13.5px]">
              <LayoutGrid className="w-3.5 h-3.5 text-[#b3b3b3]" />
              <span className="text-[#b3b3b3] font-medium">
                {isCompany
                  ? "Organisation"
                  : isParcel
                  ? "Parcel Operations"
                  : "Bus Operations"}
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-[#b3b3b3]" />
              <span className="text-[#666d80] font-medium truncate">{currentNavLabel}</span>
            </div>

            {/* Workspace Switcher: [ Bus Operations ] [ Parcel Operations ] */}
            <div className="flex items-center bg-white rounded-[9px] p-1 shadow-[inset_0_0_0_1px_#e8e8e8] ml-1 xl:ml-3 gap-1">
              <button
                onClick={() => onWorkspaceChange("bus")}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-xs font-medium transition cursor-pointer whitespace-nowrap ${
                  workspace === "bus"
                    ? "bg-[#ececed] text-black shadow-[inset_0_0_0_1px_#e8e8e8]"
                    : "text-[#646871] hover:text-black"
                }`}
              >
                <Bus className="w-3.5 h-3.5 text-[#fd4b23]" />
                <span>Bus Operations</span>
              </button>
              <button
                onClick={() => onWorkspaceChange("parcel")}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-xs font-medium transition cursor-pointer whitespace-nowrap ${
                  workspace === "parcel"
                    ? "bg-[#ececed] text-black shadow-[inset_0_0_0_1px_#e8e8e8]"
                    : "text-[#646871] hover:text-black"
                }`}
              >
                <Package className="w-3.5 h-3.5 text-[#fd4b23]" />
                <span>Parcel Operations</span>
                {!parcelEnabled && (
                  <span className="px-1 rounded text-[9px] bg-[#f4f4f5] text-[#747474]">OFF</span>
                )}
              </button>
            </div>
          </div>

          {/* Right Controls: Company Profile Link, Role/Org Switcher & Notifications */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => onWorkspaceChange("company")}
              className={`hidden md:flex items-center gap-1.5 px-2.5 h-9 rounded-[9px] text-xs font-medium transition cursor-pointer ${
                isCompany
                  ? "bg-[#202020] text-white"
                  : "bg-white text-[#202020] shadow-[inset_0_0_0_1px_#e8e8e8] hover:bg-[#f4f4f5]"
              }`}
              title="Open Organisation-Wide Company Profile"
            >
              <Building2 className="w-3.5 h-3.5 text-[#fd4b23]" />
              <span>{currentUser?.organisation_name || "Company Profile"}</span>
            </button>

            <div className="hidden sm:flex items-center gap-1.5 bg-white rounded-[9px] px-2.5 h-9 shadow-[inset_0_0_0_1px_#e8e8e8]">
              <UserCheck className="w-3.5 h-3.5 text-[#8b8b8b]" />
              <select
                aria-label="Switch Organisation and Role"
                value={currentUser?.email || ""}
                onChange={(e) => onSwitchUser(e.target.value)}
                className="bg-transparent text-xs font-medium text-[#4d4d52] focus:outline-none cursor-pointer pr-1 max-w-[210px]"
              >
                {demoUsers.map((u) => (
                  <option key={u.id} value={u.email}>
                    {u.role} — {u.name} ({u.organisation_id})
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={() => {
                onWorkspaceChange("bus");
                onNavChange("overview");
              }}
              className="relative w-9 h-9 rounded-[8px] bg-white shadow-[inset_0_0_0_1px_#e8e8e8] flex items-center justify-center text-[#686765] hover:text-black transition cursor-pointer"
              title="Operational Alerts"
            >
              <Bell className="w-4 h-4" />
              {alertCount > 0 && (
                <span className="absolute -top-1 -right-1 px-1 min-w-[16px] h-4 rounded-full bg-[#fd4b23] text-[10px] font-bold flex items-center justify-center text-white">
                  {alertCount}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Main Content Sheet */}
        <main className="flex-1 bg-white rounded-none lg:rounded-[18px] shadow-[inset_0_0_0_1.1px_#ececee] p-5 sm:p-6 min-w-0">
          {children}
        </main>
      </div>
    </div>
  );
}
