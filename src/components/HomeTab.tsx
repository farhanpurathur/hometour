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
}: HomeTabProps) {
  const [selectedDay, setSelectedDay] = useState<number | "all">("all");
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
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

  const selectedStopIndex = useMemo(
    () => filteredStops.findIndex((s) => s.id === effectiveSelectedStopId),
    [filteredStops, effectiveSelectedStopId]
  );

  const selectedStop =
    selectedStopIndex >= 0 ? filteredStops[selectedStopIndex] : null;

  function handleSelectStop(id: string) {
    setSelectedStopId(id);
    requestAnimationFrame(() => {
      const el = document.getElementById("selected-stop-details");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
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

      {/* Live Convoy Cars Strip */}
      {cars.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {cars.map((car) => {
            const loc = carLocations[car.id];
            const head = car.head_user_id
              ? profilesById[car.head_user_id]
              : undefined;
            const isLive = Boolean(loc?.is_tracking && loc?.lat != null);
            return (
              <div
                key={car.id}
                className="shrink-0 flex items-center gap-2 rounded-2xl bg-white border border-slate-200 px-3 py-2 shadow-xs"
              >
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    isLive ? "bg-emerald-500 animate-pulse" : "bg-slate-300"
                  }`}
                />
                <div>
                  <p className="text-[11px] font-bold text-slate-900 leading-tight">
                    {car.name}
                  </p>
                  <p className="text-[10px] text-slate-500 leading-tight">
                    Head: {head?.display_name || "Unassigned"}{" "}
                    {isLive ? "• Live GPS" : "• Offline"}
                  </p>
                </div>
              </div>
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
          selectedStopId={effectiveSelectedStopId}
          activeStopId={defaultActiveStop?.id ?? null}
          onSelectStop={handleSelectStop}
          onOpenGpsMap={() => setMapMode("gps")}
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

      {/* Single Selected / Active Next Stop Details Card Beneath the Map */}
      {!selectedStop ? (
        <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center">
          <MapPin className="h-8 w-8 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-700">
            No stops scheduled for this filter
          </p>
          <p className="text-xs text-slate-500 mt-1">
            The admin can add house stops and day schedules from the Admin tab.
          </p>
        </div>
      ) : (
        (() => {
          const stop = selectedStop;
          const idx = selectedStopIndex;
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
              ? "bg-emerald-100 text-emerald-800 border-emerald-200"
              : stop.status === "completed"
              ? "bg-slate-100 text-slate-600 border-slate-200"
              : stop.status === "skipped"
              ? "bg-amber-100 text-amber-800 border-amber-200"
              : isDefaultTarget
              ? "bg-rose-100 text-rose-800 border-rose-200"
              : "bg-sky-50 text-sky-700 border-sky-200";

          const statusLabel =
            stop.status === "current"
              ? "Live Now"
              : isDefaultTarget && stop.status === "upcoming"
              ? "Next Stop"
              : stop.status;

          return (
            <div
              id="selected-stop-details"
              className="rounded-3xl bg-white p-4 border-2 border-blue-500/80 ring-2 ring-blue-500/10 shadow-md"
            >
              {/* Top meta row */}
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-slate-950 px-2 text-[11px] font-bold text-white">
                    #{idx + 1} / {filteredStops.length}
                  </span>
                  <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                    Day {stop.day_number}
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${statusBadge}`}
                  >
                    {statusLabel}
                  </span>
                </div>

                {stop.planned_time_label && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 shrink-0">
                    <Clock className="h-3 w-3" />
                    {stop.planned_time_label}
                  </span>
                )}
              </div>

              {/* Host student(s) photo & name */}
              <div className="flex flex-wrap items-center gap-3">
                {stop.hosts.length > 0 ? (
                  stop.hosts.map((host) => (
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
                  ))
                ) : (
                  <p className="text-sm font-bold text-slate-900">
                    {stop.title || `Stop #${idx + 1}`}
                  </p>
                )}
              </div>

              {stop.title && stop.hosts.length > 0 && (
                <p className="mt-2 text-xs font-semibold text-slate-700">
                  🏠 {stop.title}
                </p>
              )}

              {/* Distance, Arriving Time (ETA), & Google Maps Buttons */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 p-2.5 border border-slate-100">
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
              <div className="mt-3 pt-3 border-t border-slate-100">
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
                <div className="mt-3 pt-3 border-t border-slate-100">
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
                <p className="mt-2.5 text-[11px] text-slate-500 italic">
                  Note: {stop.notes}
                </p>
              )}
            </div>
          );
        })()
      )}

      {/* Photo Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[1000] bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4"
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
