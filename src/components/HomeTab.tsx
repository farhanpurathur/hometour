"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import {
  Camera,
  Clock,
  ExternalLink,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Sparkles,
  Utensils,
  X,
} from "lucide-react";
import type {
  Car,
  CarLocation,
  MenuItem,
  PhotoItem,
  Profile,
  Stop,
  StopHost,
  TripSettings,
} from "@/lib/types";
import {
  DIETARY_LABELS,
  FOOD_TYPE_LABELS,
  getFoodIcon,
} from "@/lib/food-icons";
import {
  buildGoogleMapsDirUrl,
  buildGoogleMapsViewUrl,
  estimateArrivalClock,
  formatDistance,
  formatDurationMinutes,
  haversineKm,
} from "@/lib/map-utils";
import { CarHeadTracker } from "@/components/CarHeadTracker";
import { CandyRouteMap } from "@/components/CandyRouteMap";
import type { StopWithDetails } from "@/components/TourMap";

const TourMap = dynamic(() => import("@/components/TourMap"), {
  ssr: false,
  loading: () => (
    <div className="h-full w-full min-h-[260px] rounded-3xl bg-slate-200 animate-pulse flex items-center justify-center text-xs text-slate-500">
      Loading live map...
    </div>
  ),
});

interface HomeTabProps {
  currentUser: Profile;
  profiles: Profile[];
  stops: Stop[];
  stopHosts: StopHost[];
  menuItems: MenuItem[];
  photos: PhotoItem[];
  cars: Car[];
  carLocations: Record<string, CarLocation>;
  settings: TripSettings;
  onCarLocationUpdated?: (loc: CarLocation) => void;
}

export function HomeTab({
  currentUser,
  profiles,
  stops,
  stopHosts,
  menuItems,
  photos,
  cars,
  carLocations,
  settings,
  onCarLocationUpdated,
}: HomeTabProps) {
  const [selectedDay, setSelectedDay] = useState<number | "all">("all");
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [popupStopId, setPopupStopId] = useState<string | null>(null);
  const [focusedCarId, setFocusedCarId] = useState<string | null>(null);
  const [mapMode, setMapMode] = useState<"candy" | "gps">("candy");
  const [mapExpanded, setMapExpanded] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const profilesById = useMemo(
    () => Object.fromEntries(profiles.map((p) => [p.id, p])),
    [profiles]
  );

  const dayNumbers = useMemo(() => {
    const maxFromStops = stops.reduce((m, s) => Math.max(m, s.day_number), 1);
    const total = Math.max(settings.total_days || 1, maxFromStops);
    return Array.from({ length: total }, (_, i) => i + 1);
  }, [stops, settings.total_days]);

  const enrichedStops: StopWithDetails[] = useMemo(() => {
    return stops
      .slice()
      .sort((a, b) =>
        a.day_number !== b.day_number
          ? a.day_number - b.day_number
          : a.sort_order - b.sort_order
      )
      .map((stop) => {
        const hostUsers = stopHosts
          .filter((h) => h.stop_id === stop.id)
          .map((h) => profilesById[h.user_id])
          .filter(Boolean);

        // If stop doesn't have explicit coords yet, fall back to first host's approved coords
        const hostWithCoords = hostUsers.find(
          (u) => u.approved_lat != null && u.approved_lng != null
        );
        return {
          ...stop,
          lat: stop.lat ?? hostWithCoords?.approved_lat ?? null,
          lng: stop.lng ?? hostWithCoords?.approved_lng ?? null,
          map_url: stop.map_url ?? hostWithCoords?.approved_map_url ?? null,
          hosts: hostUsers,
        };
      });
  }, [stops, stopHosts, profilesById]);

  const filteredStops = useMemo(() => {
    if (selectedDay === "all") return enrichedStops;
    return enrichedStops.filter((s) => s.day_number === selectedDay);
  }, [enrichedStops, selectedDay]);

  const defaultActiveStop = useMemo(() => {
    return (
      filteredStops.find((s) => s.status === "current") ??
      filteredStops.find((s) => s.status === "upcoming") ??
      filteredStops[0] ??
      null
    );
  }, [filteredStops]);

  const effectiveSelectedStopId = useMemo(() => {
    if (
      selectedStopId &&
      filteredStops.some((s) => s.id === selectedStopId)
    ) {
      return selectedStopId;
    }
    return defaultActiveStop?.id ?? null;
  }, [selectedStopId, filteredStops, defaultActiveStop]);

  const popupStopIndex = useMemo(
    () =>
      popupStopId
        ? filteredStops.findIndex((s) => s.id === popupStopId)
        : -1,
    [filteredStops, popupStopId]
  );

  const popupStop =
    popupStopIndex >= 0 ? filteredStops[popupStopIndex] : null;

  function handleSelectStop(id: string) {
    setSelectedStopId(id);
    setPopupStopId(id);
  }

  const activeLeadCarLocation = useMemo(() => {
    return Object.values(carLocations).find(
      (l) => l.is_tracking && l.lat != null && l.lng != null
    );
  }, [carLocations]);

  const myHeadCar = useMemo(() => {
    return cars.find((c) => c.head_user_id === currentUser.id) || null;
  }, [cars, currentUser.id]);

  function getStopEta(stop: StopWithDetails, indexInList: number) {
    if (stop.lat == null || stop.lng == null) return null;

    if (
      activeLeadCarLocation &&
      activeLeadCarLocation.lat != null &&
      activeLeadCarLocation.lng != null
    ) {
      const km = haversineKm(
        activeLeadCarLocation.lat,
        activeLeadCarLocation.lng,
        stop.lat,
        stop.lng
      );
      const mins = Math.max(1, (km / 35) * 60);
      return { km, mins, fromConvoy: true };
    }

    if (indexInList > 0) {
      const prev = filteredStops[indexInList - 1];
      if (prev.lat != null && prev.lng != null) {
        const km = haversineKm(prev.lat, prev.lng, stop.lat, stop.lng);
        const mins = Math.max(1, (km / 35) * 60);
        return { km, mins, fromConvoy: false };
      }
    }
    return null;
  }

  return (
    <div className="space-y-4 pb-6">
      {/* Announcement strip if set */}
      {settings.announcement && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 font-medium">
          📢 {settings.announcement}
        </div>
      )}

      {/* Car Head GPS Broadcaster (only visible to Car Heads) */}
      {myHeadCar && (
        <CarHeadTracker
          car={myHeadCar}
          currentLocation={carLocations[myHeadCar.id]}
          userId={currentUser.id}
          onLocationUpdated={onCarLocationUpdated}
        />
      )}

      {/* Quick Stats Hero Strip */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 p-3 text-white shadow-sm">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-indigo-100">
            Houses
          </p>
          <p className="mt-0.5 text-lg font-extrabold leading-none">
            {enrichedStops.length}
          </p>
          <p className="mt-1 text-[10px] text-indigo-100/90">
            {enrichedStops.filter((s) => s.status === "completed").length} visited
          </p>
        </div>
        <div className="rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 p-3 text-white shadow-sm">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-100">
            Cars
          </p>
          <p className="mt-0.5 text-lg font-extrabold leading-none">
            {cars.length}
          </p>
          <p className="mt-1 text-[10px] text-emerald-100/90">
            {Object.values(carLocations).filter((l) => l.is_tracking).length}{" "}
            live GPS
          </p>
        </div>
        <div className="rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 p-3 text-white shadow-sm">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-100">
            Memories
          </p>
          <p className="mt-0.5 text-lg font-extrabold leading-none">
            {photos.length}
          </p>
          <p className="mt-1 text-[10px] text-amber-100/90">photos shared</p>
        </div>
      </div>

      {/* Day Filter Chips */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
        <button
          type="button"
          onClick={() => setSelectedDay("all")}
          className={`shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition ${
            selectedDay === "all"
              ? "bg-slate-950 text-white shadow-sm"
              : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
          }`}
        >
          All Days ({enrichedStops.length})
        </button>
        {dayNumbers.map((day) => {
          const count = enrichedStops.filter((s) => s.day_number === day).length;
          return (
            <button
              key={day}
              type="button"
              onClick={() => setSelectedDay(day)}
              className={`shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition ${
                selectedDay === day
                  ? "bg-emerald-600 text-white shadow-sm"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
              }`}
            >
              Day {day} ({count})
            </button>
          );
        })}
      </div>

      {/* Live Convoy Cars Strip (Tappable to Locate Car on Map) */}
      {cars.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {cars.map((car) => {
            const loc = carLocations[car.id];
            const head = car.head_user_id
              ? profilesById[car.head_user_id]
              : undefined;
            const hasPin = Boolean(loc?.lat != null && loc?.lng != null);
            const isLive = Boolean(loc?.is_tracking && hasPin);
            const isMyCarHead = car.head_user_id === currentUser.id;
            return (
              <button
                key={car.id}
                type="button"
                onClick={() => {
                  if (hasPin) {
                    setFocusedCarId(car.id);
                    setMapMode("gps");
                  }
                }}
                className={`shrink-0 flex items-center gap-2 rounded-2xl bg-white border px-3 py-2 shadow-xs text-left transition ${
                  focusedCarId === car.id && mapMode === "gps"
                    ? "border-blue-500 ring-2 ring-blue-500/20"
                    : hasPin
                    ? "border-emerald-200 hover:border-emerald-400 active:scale-95"
                    : "border-slate-200"
                }`}
              >
                <span
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] text-white"
                  style={{ backgroundColor: car.color }}
                >
                  🚗
                </span>
                <div>
                  <div className="flex items-center gap-1.5">
                    <p className="text-[11px] font-bold text-slate-900 leading-tight">
                      {car.name}
                    </p>
                    <span
                      className={`h-2 w-2 rounded-full ${
                        isLive
                          ? "bg-emerald-500 animate-pulse"
                          : hasPin
                          ? "bg-amber-400"
                          : "bg-slate-300"
                      }`}
                    />
                  </div>
                  <p className="text-[10px] text-slate-500 leading-tight">
                    Head: {head?.display_name || "Unassigned"} •{" "}
                    {isLive
                      ? "Live GPS (Tap to track)"
                      : hasPin
                      ? "Pinned (Tap to view)"
                      : isMyCarHead
                      ? "Tap Share GPS above ↑"
                      : "Waiting for GPS"}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* View Switcher: Candy Crush Stage Route (Default First View) vs Live GPS Map */}
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-200/80 p-1">
        <button
          type="button"
          onClick={() => setMapMode("candy")}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
            mapMode === "candy"
              ? "bg-white text-indigo-700 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          Stage Route
        </button>
        <button
          type="button"
          onClick={() => setMapMode("gps")}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
            mapMode === "gps"
              ? "bg-white text-emerald-700 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <MapIcon className="h-3.5 w-3.5" />
          Live GPS Map
        </button>
      </div>

      {/* First View: Candy Crush-Style Stage Map */}
      {mapMode === "candy" ? (
        <CandyRouteMap
          stops={filteredStops}
          menuItems={menuItems}
          cars={cars}
          carLocations={carLocations}
          profilesById={profilesById}
          selectedStopId={effectiveSelectedStopId}
          activeStopId={defaultActiveStop?.id ?? null}
          onSelectStop={handleSelectStop}
          onOpenGpsMap={(carId) => {
            if (carId) setFocusedCarId(carId);
            setMapMode("gps");
          }}
          mapExpanded={mapExpanded}
          onToggleMapSize={() => setMapExpanded((v) => !v)}
        />
      ) : (
        <div
          className={`relative transition-[height] duration-300 ${
            mapExpanded
              ? "h-[560px] sm:h-[600px]"
              : "h-[400px] sm:h-[440px]"
          }`}
        >
          <TourMap
            stops={filteredStops}
            cars={cars}
            carLocations={carLocations}
            profilesById={profilesById}
            selectedStopId={effectiveSelectedStopId}
            focusedCarId={focusedCarId}
            onSelectStop={handleSelectStop}
          />
          <button
            type="button"
            onClick={() => setMapExpanded((v) => !v)}
            className="absolute bottom-3 left-3 z-[400] inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-[11px] font-semibold text-slate-800 shadow-md border border-slate-200 backdrop-blur"
          >
            {mapExpanded ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" /> Compact map
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" /> Expand map
              </>
            )}
          </button>
        </div>
      )}

      {/* Compact Next / Active Stop Quick Strip Beneath Map */}
      {!defaultActiveStop ? (
        <div className="rounded-3xl bg-white border border-slate-200 p-6 text-center">
          <MapPin className="h-7 w-7 text-slate-300 mx-auto mb-1.5" />
          <p className="text-sm font-semibold text-slate-700">
            No stops scheduled for this filter
          </p>
          <p className="text-xs text-slate-500 mt-1">
            The admin can add house stops and day schedules from the Admin tab.
          </p>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => handleSelectStop(defaultActiveStop.id)}
          className="w-full flex items-center justify-between gap-3 rounded-2xl bg-white border border-slate-200 px-3.5 py-2.5 text-left shadow-xs hover:border-blue-400 active:scale-[0.99] transition"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-white ${
                defaultActiveStop.status === "current"
                  ? "bg-emerald-600"
                  : "bg-rose-600"
              }`}
            >
              {defaultActiveStop.status === "current"
                ? "🚗 Live Now"
                : "🚗 Next Stop"}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 truncate">
                {defaultActiveStop.title ||
                  defaultActiveStop.hosts.map((h) => h.display_name).join(" & ") ||
                  "Active House"}
              </p>
              <p className="text-[10px] text-slate-500 truncate">
                Day {defaultActiveStop.day_number}
                {defaultActiveStop.planned_time_label
                  ? ` • ${defaultActiveStop.planned_time_label}`
                  : ""}
                {" • Tap any profile on map for details"}
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-xl bg-slate-950 px-2.5 py-1 text-[10px] font-bold text-white">
            Details
          </span>
        </button>
      )}

      {/* House Details Pop-up Modal (opened when tapping a profile/stop on the map) */}
      {popupStop &&
        (() => {
          const stop = popupStop;
          const idx = popupStopIndex;
          const stopMenu = menuItems
            .filter((m) => m.stop_id === stop.id)
            .sort((a, b) => a.sort_order - b.sort_order);

          const hostIds = new Set(stop.hosts.map((h) => h.id));
          const stopPhotos = photos.filter(
            (p) =>
              p.stop_id === stop.id ||
              (p.category === "house" &&
                p.target_user_id &&
                hostIds.has(p.target_user_id))
          );

          const eta = getStopEta(stop, idx);
          const hasCoords = stop.lat != null && stop.lng != null;
          const navUrl = hasCoords
            ? buildGoogleMapsDirUrl(stop.lat!, stop.lng!)
            : stop.map_url;
          const viewUrl = hasCoords
            ? buildGoogleMapsViewUrl(stop.lat!, stop.lng!)
            : stop.map_url;

          const isDefaultTarget = stop.id === defaultActiveStop?.id;
          const statusBadge =
            stop.status === "current"
              ? "bg-emerald-400/20 text-emerald-200 border-emerald-300/40"
              : stop.status === "completed"
              ? "bg-white/15 text-slate-200 border-white/25"
              : stop.status === "skipped"
              ? "bg-amber-400/20 text-amber-200 border-amber-300/40"
              : isDefaultTarget
              ? "bg-rose-500/25 text-rose-100 border-rose-300/40"
              : "bg-sky-400/20 text-sky-100 border-sky-300/40";

          const statusLabel =
            stop.status === "current"
              ? "Live Now"
              : isDefaultTarget && stop.status === "upcoming"
              ? "Next Stop"
              : stop.status;

          const houseHeading =
            stop.title ||
            stop.hosts.map((h) => h.display_name).join(" & ") ||
            `Stop #${idx + 1}`;

          return (
            <div
              className="fixed inset-0 z-[1000] bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
              onClick={() => setPopupStopId(null)}
            >
              <div
                id="selected-stop-details"
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md max-h-[85dvh] rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl flex flex-col overflow-hidden pb-safe"
              >
                {/* Pop-up Header */}
                <div className="flex items-start justify-between gap-2 bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900 px-4 py-3.5 text-white shrink-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-white text-slate-950 px-1.5 text-[10px] font-black">
                        #{idx + 1}/{filteredStops.length}
                      </span>
                      <span className="rounded-full bg-indigo-500/40 border border-indigo-300/30 px-2 py-0.5 text-[10px] font-bold text-indigo-100">
                        Day {stop.day_number}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${statusBadge}`}
                      >
                        {statusLabel}
                      </span>
                    </div>
                    <h4 className="mt-1.5 text-sm font-extrabold truncate">
                      {houseHeading}
                    </h4>
                    {stop.planned_time_label && (
                      <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-slate-300">
                        <Clock className="h-3 w-3" />
                        {stop.planned_time_label}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPopupStopId(null)}
                    className="rounded-full bg-white/15 p-1.5 text-white hover:bg-white/25 shrink-0"
                    aria-label="Close house details"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Scrollable Pop-up Body */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {/* Host student(s) photo & name */}
                  {stop.hosts.length > 0 && (
                    <div className="flex flex-wrap items-center gap-3">
                      {stop.hosts.map((host) => (
                        <div key={host.id} className="flex items-center gap-2.5">
                          {host.avatar_url ? (
                            <img
                              src={host.avatar_url}
                              alt={host.display_name}
                              className="h-12 w-12 rounded-2xl object-cover border border-slate-200 bg-slate-100"
                            />
                          ) : (
                            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white font-bold text-base">
                              {host.display_name.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <p className="text-sm font-bold text-slate-900">
                              {host.display_name}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              @{host.username}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Distance, Arriving Time (ETA), & Google Maps Buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 p-3 border border-slate-100">
                    <div className="text-[11px] text-slate-600">
                      {eta ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900">
                            {formatDistance(eta.km)}
                          </span>
                          <span>•</span>
                          <span>{formatDurationMinutes(eta.mins)} drive</span>
                          <span>•</span>
                          <span className="font-semibold text-emerald-700">
                            Arriving ~{estimateArrivalClock(eta.mins)}
                          </span>
                        </div>
                      ) : hasCoords ? (
                        <span>
                          Pin: {stop.lat!.toFixed(4)}, {stop.lng!.toFixed(4)}
                        </span>
                      ) : (
                        <span>Location coordinates pending</span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {viewUrl && (
                        <a
                          href={viewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-xl bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 border border-slate-200 hover:bg-slate-100"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Maps
                        </a>
                      )}
                      {navUrl && (
                        <a
                          href={navUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white shadow-xs hover:bg-blue-700"
                        >
                          <Navigation className="h-3 w-3" />
                          Directions
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Menu & Type of Foods Served */}
                  <div className="pt-3 border-t border-slate-100">
                    <div className="flex items-center gap-1.5 mb-2">
                      <Utensils className="h-3.5 w-3.5 text-amber-600" />
                      <span className="text-xs font-bold text-slate-800">
                        Menu Served Here
                      </span>
                    </div>
                    {stopMenu.length === 0 ? (
                      <p className="text-[11px] text-slate-400">
                        Menu not added yet by Admin.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {stopMenu.map((item) => {
                          const icon = getFoodIcon(item.icon_key);
                          const diet = DIETARY_LABELS[item.dietary];
                          return (
                            <div
                              key={item.id}
                              className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50/80 px-2.5 py-1.5"
                            >
                              <span className="text-base leading-none">
                                {icon.emoji}
                              </span>
                              <div className="leading-tight">
                                <p className="text-xs font-semibold text-slate-900">
                                  {item.name}
                                </p>
                                <div className="flex items-center gap-1 mt-0.5">
                                  <span
                                    className={`h-1.5 w-1.5 rounded-full ${diet.dotClass}`}
                                  />
                                  <span className="text-[10px] text-slate-500">
                                    {FOOD_TYPE_LABELS[item.food_type]} •{" "}
                                    {diet.label}
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* House Photos Gallery */}
                  {stopPhotos.length > 0 && (
                    <div className="pt-3 border-t border-slate-100">
                      <div className="flex items-center justify-between mb-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                          <Camera className="h-3.5 w-3.5 text-indigo-600" />
                          House Pics ({stopPhotos.length})
                        </span>
                      </div>
                      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                        {stopPhotos.map((photo) => (
                          <button
                            key={photo.id}
                            type="button"
                            onClick={() => setLightboxUrl(photo.cloudinary_url)}
                            className="shrink-0 overflow-hidden rounded-2xl border border-slate-200 h-20 w-24 bg-slate-100 active:scale-95 transition"
                          >
                            <img
                              src={photo.cloudinary_url}
                              alt={photo.caption || "House photo"}
                              className="h-full w-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {stop.notes && (
                    <p className="text-[11px] text-slate-500 italic">
                      Note: {stop.notes}
                    </p>
                  )}
                </div>

                {/* Pop-up Footer */}
                <div className="border-t border-slate-100 px-4 py-3 bg-slate-50 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPopupStopId(null)}
                    className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

      {/* Photo Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[1100] bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 rounded-full bg-white/15 p-2 text-white"
            aria-label="Close preview"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="House preview"
            className="max-h-[85dvh] max-w-full rounded-2xl object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
