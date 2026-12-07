"use client";

import { useState } from "react";
import {
  CalendarDays,
  Car as CarIcon,
  MapPin,
  Users,
  Utensils,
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
import { AdminUsersSection } from "./admin/AdminUsersSection";
import { AdminLocationsSection } from "./admin/AdminLocationsSection";
import { AdminScheduleSection } from "./admin/AdminScheduleSection";
import { AdminMenuSection } from "./admin/AdminMenuSection";
import { AdminCarsSection } from "./admin/AdminCarsSection";

type AdminSectionKey = "users" | "locations" | "schedule" | "menu" | "cars";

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
  onRefresh,
}: AdminTabProps) {
  const [section, setSection] = useState<AdminSectionKey>("users");
  const pendingCount = locationRequests.filter(
    (r) => r.status === "pending"
  ).length;

  const sections: Array<{
    key: AdminSectionKey;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { key: "users", label: "Users", icon: <Users className="h-3.5 w-3.5" /> },
    {
      key: "locations",
      label: "Locations",
      icon: <MapPin className="h-3.5 w-3.5" />,
      badge: pendingCount,
    },
    {
      key: "schedule",
      label: "Schedule & Join",
      icon: <CalendarDays className="h-3.5 w-3.5" />,
    },
    { key: "menu", label: "Menu", icon: <Utensils className="h-3.5 w-3.5" /> },
    { key: "cars", label: "Cars", icon: <CarIcon className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="space-y-4 pb-6">
      <div className="rounded-3xl bg-slate-950 text-white p-4 shadow-md space-y-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
            Admin Control Center
          </p>
          <h2 className="text-base font-bold">Manage Batch, Houses &amp; Cars</h2>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {sections.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setSection(s.key)}
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                section === s.key
                  ? "bg-white text-slate-950"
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

      {section === "users" && (
        <AdminUsersSection
          profiles={profiles}
          cars={cars}
          onRefresh={onRefresh}
        />
      )}

      {section === "locations" && (
        <AdminLocationsSection
          currentAdminId={currentUser.id}
          profiles={profiles}
          stopHosts={stopHosts}
          locationRequests={locationRequests}
          onRefresh={onRefresh}
        />
      )}

      {section === "schedule" && (
        <AdminScheduleSection
          profiles={profiles}
          stops={stops}
          stopHosts={stopHosts}
          settings={settings}
          onRefresh={onRefresh}
        />
      )}

      {section === "menu" && (
        <AdminMenuSection
          profiles={profiles}
          stops={stops}
          stopHosts={stopHosts}
          menuItems={menuItems}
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
