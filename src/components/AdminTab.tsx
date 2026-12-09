"use client";

import { useState } from "react";
import {
  CalendarDays,
  Car as CarIcon,
  Inbox,
  Maximize2,
  Minimize2,
  Users,
} from "lucide-react";
import type {
  Car,
  CarLocation,
  LocationRequest,
  MenuItem,
  Profile,
  Stop,
  StopHost,
  TripSettings,
} from "@/lib/types";
import { AdminUsersLocationsSection } from "./admin/AdminUsersLocationsSection";
import { AdminRequestsSection } from "./admin/AdminRequestsSection";
import { AdminScheduleMenuSection } from "./admin/AdminScheduleMenuSection";
import { AdminCarsSection } from "./admin/AdminCarsSection";

type AdminSectionKey =
  | "users_locations"
  | "requests"
  | "schedule_menu"
  | "cars";

interface AdminTabProps {
  currentUser: Profile;
  profiles: Profile[];
  stops: Stop[];
  stopHosts: StopHost[];
  menuItems: MenuItem[];
  cars: Car[];
  carLocations: Record<string, CarLocation>;
  locationRequests: LocationRequest[];
  settings: TripSettings;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
  onRefresh: () => void;
}

export function AdminTab({
  currentUser,
  profiles,
  stops,
  stopHosts,
  menuItems,
  cars,
  carLocations,
  locationRequests,
  settings,
  isMaximized = false,
  onToggleMaximize,
  onRefresh,
}: AdminTabProps) {
  const [section, setSection] = useState<AdminSectionKey>("users_locations");
  const pendingCount = locationRequests.filter(
    (r) => r.status === "pending"
  ).length;
  const liveCarCount = Object.values(carLocations).filter(
    (l) => l.is_tracking && l.lat != null
  ).length;

  const sections: Array<{
    key: AdminSectionKey;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      key: "users_locations",
      label: "Users & Locations",
      icon: <Users className="h-3.5 w-3.5" />,
    },
    {
      key: "requests",
      label: "Requests",
      icon: <Inbox className="h-3.5 w-3.5" />,
      badge: pendingCount,
    },
    {
      key: "schedule_menu",
      label: "Schedule, Join & Menu",
      icon: <CalendarDays className="h-3.5 w-3.5" />,
    },
    {
      key: "cars",
      label: "Cars & GPS",
      icon: <CarIcon className="h-3.5 w-3.5" />,
      badge: liveCarCount,
    },
  ];

  return (
    <div className="space-y-4 pb-6">
      {/* Admin Header & Merged Sub-Tabs */}
      <div className="rounded-3xl bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 text-white p-4 shadow-md space-y-3 border border-white/10">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
              Admin Control Center
            </p>
            <h2 className="text-base font-bold">
              Manage Batch, Houses, Menus &amp; Cars
            </h2>
          </div>
          {onToggleMaximize && (
            <button
              type="button"
              onClick={onToggleMaximize}
              className="hidden sm:inline-flex items-center gap-1 rounded-full bg-white/15 hover:bg-white/25 px-3 py-1.5 text-[11px] font-semibold text-white transition"
            >
              {isMaximized ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" /> Compact
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" /> Maximize
                </>
              )}
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {sections.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setSection(s.key)}
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition ${
                section === s.key
                  ? "bg-white text-slate-950 shadow-sm"
                  : "bg-white/10 text-slate-200 hover:bg-white/20"
              }`}
            >
              {s.icon}
              <span>{s.label}</span>
              {s.badge ? (
                <span className="rounded-full bg-rose-500 px-1.5 py-0.2 text-[10px] font-bold text-white">
                  {s.badge}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </div>

      {section === "users_locations" && (
        <AdminUsersLocationsSection
          currentAdminId={currentUser.id}
          profiles={profiles}
          cars={cars}
          stopHosts={stopHosts}
          locationRequests={locationRequests}
          onOpenRequests={() => setSection("requests")}
          onRefresh={onRefresh}
        />
      )}

      {section === "requests" && (
        <AdminRequestsSection
          currentAdminId={currentUser.id}
          profiles={profiles}
          stopHosts={stopHosts}
          locationRequests={locationRequests}
          onRefresh={onRefresh}
        />
      )}

      {section === "schedule_menu" && (
        <AdminScheduleMenuSection
          profiles={profiles}
          stops={stops}
          stopHosts={stopHosts}
          menuItems={menuItems}
          settings={settings}
          isMaximized={isMaximized}
          onToggleMaximize={onToggleMaximize || (() => {})}
          onRefresh={onRefresh}
        />
      )}

      {section === "cars" && (
        <AdminCarsSection
          profiles={profiles}
          cars={cars}
          carLocations={carLocations}
          onRefresh={onRefresh}
        />
      )}
    </div>
  );
}