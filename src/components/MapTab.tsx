"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Compass,
  CornerUpRight,
  ExternalLink,
  Loader2,
  LocateFixed,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Route,
} from "lucide-react";
import type {
  Car,
  CarLocation,
  Profile,
  Stop,
  StopHost,
  TripSettings,
} from "@/lib/types";
import {
  buildGoogleMapsRouteUrl,
  buildGoogleMapsViewUrl,
  estimateArrivalClock,
  formatDistance,
  formatDurationMinutes,
  haversineKm,
} from "@/lib/map-utils";
import type { StopWithDetails } from "@/components/TourMap";

const TourMap = dynamic(() => import("@/components/TourMap"), {
  ssr: false,
  loading: () => (
    <div className="h-full w-full min-h-[280px] rounded-3xl bg-slate-200 animate-pulse flex items-center justify-center text-xs text-slate-500">
      Loading real map...
    </div>
  ),
});

interface MapTabProps {
  profiles: Profile[];
  stops: Stop[];
  stopHosts: StopHost[];
  cars: Car[];
  carLocations: Record<string, CarLocation>;
  settings: TripSettings;
  initialFocusedCarId?: string | null;
  initialTargetStopId?: string | null;
}

interface DirectionStep {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
}

interface ActiveRouteResult {
  coords: [number, number][];
  distanceKm: number;
  durationMin: number;
  steps: DirectionStep[];
  isFallback: boolean;
}

function formatOsrmInstruction(step: {
  name?: string;
  maneuver?: { type?: string; modifier?: string };
}): string {
  const type = step.maneuver?.type || "continue";
  const mod = step.maneuver?.modifier
    ? ` ${step.maneuver.modifier.replace(/_/g, " ")}`
    : "";
  const road = step.name ? ` onto ${step.name}` : "";

  if (type === "depart") return `Start${mod}${road}`;
  if (type === "arrive") return "Arrive at destination";
  if (type === "roundabout" || type === "rotary") {
    return `Enter roundabout${road}`;
  }
  if (type === "merge") return `Merge${mod}${road}`;
  if (type === "fork") return `Keep${mod}${road}`;
  if (type === "turn" || type === "end of road") {
    return `Turn${mod}${road}`;
  }
  return `Continue${mod}${road}`;
}

export function MapTab({
  profiles,
  stops,
  stopHosts,
  cars,
  carLocations,
  settings,
  initialFocusedCarId = null,
  initialTargetStopId = null,
}: MapTabProps) {
  const [selectedDay, setSelectedDay] = useState<number | "all">("all");
  const [mapExpanded, setMapExpanded] = useState(false);
  const [userFocusedCarId, setUserFocusedCarId] = useState<string | null>(null);
  const focusedCarId = userFocusedCarId ?? initialFocusedCarId;

  // Origin selection: "my_gps" | "car:<id>" | "stop:<id>"
  const [originKey, setOriginKey] = useState<string>("my_gps");
  const [userDestStopId, setUserDestStopId] = useState<string | null>(null);
  const destStopId = userDestStopId ?? initialTargetStopId;

  const [myGps, setMyGps] = useState<{ lat: number; lng: number } | null>(null);
  const [locatingMe, setLocatingMe] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [routeState, setRouteState] = useState<{
    key: string;
    result: ActiveRouteResult;
  } | null>(null);
  const [showSteps, setShowSteps] = useState(false);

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

  const mappableStops = useMemo(
    () => filteredStops.filter((s) => s.lat != null && s.lng != null),
    [filteredStops]
  );

  const defaultDestStop = useMemo(() => {
    return (
      mappableStops.find((s) => s.status === "current") ??
      mappableStops.find((s) => s.status === "upcoming") ??
      mappableStops[0] ??
      null
    );
  }, [mappableStops]);

  const effectiveDestStop = useMemo(() => {
    if (destStopId) {
      const match =
        mappableStops.find((s) => s.id === destStopId) ||
        enrichedStops.find(
          (s) => s.id === destStopId && s.lat != null && s.lng != null
        );
      if (match) return match;
    }
    return defaultDestStop;
  }, [destStopId, mappableStops, enrichedStops, defaultDestStop]);

  const getStopLabel = useCallback((stop: StopWithDetails) => {
    const names = stop.hosts.map((h) => h.display_name).join(" & ");
    return `Day ${stop.day_number} • ${stop.title || names || "House Stop"}`;
  }, []);

  const carsWithCoords = useMemo(() => {
    return cars.filter((c) => {
      const loc = carLocations[c.id];
      return loc && loc.lat != null && loc.lng != null;
    });
  }, [cars, carLocations]);

  // Auto-select live car as origin if user hasn't acquired GPS yet
  const effectiveOriginKey = useMemo(() => {
    if (originKey === "my_gps" && !myGps) {
      if (carsWithCoords.length > 0) return `car:${carsWithCoords[0].id}`;
      const firstStop = mappableStops.find(
        (s) => s.id !== effectiveDestStop?.id
      );
      if (firstStop) return `stop:${firstStop.id}`;
    }
    return originKey;
  }, [originKey, myGps, carsWithCoords, mappableStops, effectiveDestStop?.id]);

  const resolvedOrigin = useMemo(() => {
    if (effectiveOriginKey === "my_gps") {
      return myGps
        ? { lat: myGps.lat, lng: myGps.lng, label: "My GPS Location" }
        : null;
    }
    if (effectiveOriginKey.startsWith("car:")) {
      const cid = effectiveOriginKey.slice(4);
      const car = cars.find((c) => c.id === cid);
      const loc = carLocations[cid];
      if (car && loc && loc.lat != null && loc.lng != null) {
        return { lat: loc.lat, lng: loc.lng, label: `🚗 ${car.name}` };
      }
      return null;
    }
    if (effectiveOriginKey.startsWith("stop:")) {
      const sid = effectiveOriginKey.slice(5);
      const st = enrichedStops.find((s) => s.id === sid);
      if (st && st.lat != null && st.lng != null) {
        return { lat: st.lat, lng: st.lng, label: getStopLabel(st) };
      }
    }
    return null;
  }, [
    effectiveOriginKey,
    myGps,
    cars,
    carLocations,
    enrichedStops,
    getStopLabel,
  ]);

  const resolvedDest = useMemo(() => {
    if (
      !effectiveDestStop ||
      effectiveDestStop.lat == null ||
      effectiveDestStop.lng == null
    ) {
      return null;
    }
    return {
      lat: effectiveDestStop.lat,
      lng: effectiveDestStop.lng,
      label: getStopLabel(effectiveDestStop),
    };
  }, [effectiveDestStop, getStopLabel]);

  const locateMe = useCallback(() => {
    setGpsError(null);
    if (!("geolocation" in navigator)) {
      setGpsError("GPS is not supported on this browser.");
      return;
    }
    setLocatingMe(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setMyGps({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setOriginKey("my_gps");
        setLocatingMe(false);
      },
      () => {
        // Fallback to coarse geolocation
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            setMyGps({ lat: pos.coords.latitude, lng: pos.coords.longitude });
            setOriginKey("my_gps");
            setLocatingMe(false);
          },
          (err) => {
            setGpsError(
              err.code === 1
                ? "Location access blocked. Enable GPS in browser settings."
                : "Unable to get your current location."
            );
            setLocatingMe(false);
          },
          { enableHighAccuracy: false, timeout: 10000 }
        );
      },
      { enableHighAccuracy: true, timeout: 7000 }
    );
  }, []);

  const routeKey =
    resolvedOrigin && resolvedDest
      ? `${resolvedOrigin.lat.toFixed(5)},${resolvedOrigin.lng.toFixed(5)}->${resolvedDest.lat.toFixed(5)},${resolvedDest.lng.toFixed(5)}`
      : null;

  const routeResult =
    routeKey && routeState?.key === routeKey ? routeState.result : null;
  const loadingRoute = Boolean(
    routeKey && routeState?.key !== routeKey
  );

  // Fetch live turn-by-turn OSRM driving directions whenever origin or destination changes
  useEffect(() => {
    if (!resolvedOrigin || !resolvedDest || !routeKey) {
      return;
    }

    let cancelled = false;
    async function computeDirections() {
      if (!resolvedOrigin || !resolvedDest || !routeKey) return;

      if (
        Math.abs(resolvedOrigin.lat - resolvedDest.lat) < 0.0001 &&
        Math.abs(resolvedOrigin.lng - resolvedDest.lng) < 0.0001
      ) {
        if (!cancelled) {
          setRouteState({
            key: routeKey,
            result: {
              coords: [
                [resolvedOrigin.lat, resolvedOrigin.lng],
                [resolvedDest.lat, resolvedDest.lng],
              ],
              distanceKm: 0,
              durationMin: 0,
              steps: [
                {
                  instruction: "You are already at this location",
                  distanceMeters: 0,
                  durationSeconds: 0,
                },
              ],
              isFallback: false,
            },
          });
        }
        return;
      }

      try {
        const url = `https://router.project-osrm.org/route/v1/driving/${resolvedOrigin.lng},${resolvedOrigin.lat};${resolvedDest.lng},${resolvedDest.lat}?overview=full&geometries=geojson&steps=true`;
        const res = await fetch(url);
        if (!res.ok) throw new Error("OSRM directions unavailable");
        const data = await res.json();
        const route = data?.routes?.[0];
        if (!route || cancelled) return;

        const coords: [number, number][] = route.geometry.coordinates.map(
          ([lng, lat]: [number, number]) => [lat, lng]
        );
        const legSteps: DirectionStep[] = (route.legs?.[0]?.steps || []).map(
          (st: {
            name?: string;
            distance: number;
            duration: number;
            maneuver?: { type?: string; modifier?: string };
          }) => ({
            instruction: formatOsrmInstruction(st),
            distanceMeters: st.distance || 0,
            durationSeconds: st.duration || 0,
          })
        );

        setRouteState({
          key: routeKey,
          result: {
            coords,
            distanceKm: route.distance / 1000,
            durationMin: route.duration / 60,
            steps: legSteps,
            isFallback: false,
          },
        });
      } catch {
        if (cancelled) return;
        const km = haversineKm(
          resolvedOrigin.lat,
          resolvedOrigin.lng,
          resolvedDest.lat,
          resolvedDest.lng
        );
        const mins = Math.max(1, (km / 35) * 60);
        setRouteState({
          key: routeKey,
          result: {
            coords: [
              [resolvedOrigin.lat, resolvedOrigin.lng],
              [resolvedDest.lat, resolvedDest.lng],
            ],
            distanceKm: km,
            durationMin: mins,
            steps: [
              {
                instruction: `Drive towards ${resolvedDest.label}`,
                distanceMeters: km * 1000,
                durationSeconds: mins * 60,
              },
            ],
            isFallback: true,
          },
        });
      }
    }

    computeDirections();
    return () => {
      cancelled = true;
    };
  }, [resolvedOrigin, resolvedDest, routeKey]);

  const googleDirUrl = resolvedDest
    ? buildGoogleMapsRouteUrl(
        resolvedDest.lat,
        resolvedDest.lng,
        resolvedOrigin?.lat,
        resolvedOrigin?.lng
      )
    : null;

  const googleViewUrl = resolvedDest
    ? buildGoogleMapsViewUrl(resolvedDest.lat, resolvedDest.lng)
    : null;

  return (
    <div className="space-y-3.5 pb-6">
      {/* Header Banner */}
      <div className="rounded-3xl bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 px-4 py-3 text-white shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Compass className="h-4 w-4 text-emerald-100 shrink-0" />
              <h2 className="text-sm font-extrabold tracking-tight truncate">
                Real Map &amp; Directions
              </h2>
            </div>
            <p className="text-[11px] text-emerald-100 truncate mt-0.5">
              Live convoy cars, OpenStreetMap pins &amp; turn-by-turn routes
            </p>
          </div>
          <button
            type="button"
            onClick={locateMe}
            disabled={locatingMe}
            className="shrink-0 inline-flex items-center gap-1 rounded-full bg-white text-emerald-800 px-3 py-1.5 text-[11px] font-bold shadow-sm active:scale-95 disabled:opacity-60"
          >
            {locatingMe ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <LocateFixed className="h-3.5 w-3.5" />
            )}
            My GPS
          </button>
        </div>
      </div>

      {/* Day Filter Chips */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
        <button
          type="button"
          onClick={() => setSelectedDay("all")}
          className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
            selectedDay === "all"
              ? "bg-slate-950 text-white shadow-xs"
              : "bg-white text-slate-600 border border-slate-200"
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
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                selectedDay === day
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "bg-white text-slate-600 border border-slate-200"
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
            const hasPin = Boolean(loc?.lat != null && loc?.lng != null);
            const isLive = Boolean(loc?.is_tracking && hasPin);
            return (
              <button
                key={car.id}
                type="button"
                onClick={() => {
                  if (hasPin) {
                    setUserFocusedCarId(car.id);
                    setOriginKey(`car:${car.id}`);
                  }
                }}
                className={`shrink-0 flex items-center gap-2 rounded-2xl bg-white border px-3 py-1.5 shadow-xs text-left transition ${
                  focusedCarId === car.id
                    ? "border-blue-500 ring-2 ring-blue-500/20"
                    : hasPin
                    ? "border-emerald-200 hover:border-emerald-400 active:scale-95"
                    : "border-slate-200 opacity-75"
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
                    {isLive ? "Live GPS" : hasPin ? "Pinned" : "Offline"}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Interactive Real Map Container */}
      <div
        className={`relative transition-[height] duration-300 ${
          mapExpanded ? "h-[64dvh]" : "h-[410px] sm:h-[480px]"
        }`}
      >
        <TourMap
          stops={filteredStops}
          cars={cars}
          carLocations={carLocations}
          profilesById={profilesById}
          selectedStopId={effectiveDestStop?.id ?? null}
          focusedCarId={focusedCarId}
          directionsOrigin={resolvedOrigin}
          directionsDest={resolvedDest}
          directionsCoords={routeResult?.coords ?? null}
          myLocation={myGps}
          onSelectStop={(id) => setUserDestStopId(id)}
        />
        <button
          type="button"
          onClick={() => setMapExpanded((v) => !v)}
          className="absolute bottom-3 left-3 z-[400] inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-[11px] font-semibold text-slate-800 shadow-md border border-slate-200 backdrop-blur active:scale-95"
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

      {/* Turn-by-Turn Directions Panel */}
      <div className="rounded-3xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Route className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Directions &amp; Navigation
            </h3>
          </div>
          {effectiveOriginKey.startsWith("stop:") && effectiveDestStop && (
            <button
              type="button"
              onClick={() => {
                const oldOriginStop = effectiveOriginKey.slice(5);
                setOriginKey(`stop:${effectiveDestStop.id}`);
                setUserDestStopId(oldOriginStop);
              }}
              className="inline-flex items-center gap-1 rounded-full bg-slate-100 hover:bg-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700"
              title="Swap start and destination"
            >
              <ArrowUpDown className="h-3 w-3" /> Swap
            </button>
          )}
        </div>

        {gpsError && (
          <p className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-[11px] font-medium text-rose-700">
            {gpsError}
          </p>
        )}

        {/* Origin & Destination Selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              From (Start Point)
            </label>
            <div className="flex gap-1.5">
              <select
                value={effectiveOriginKey}
                onChange={(e) => {
                  const val = e.target.value;
                  setOriginKey(val);
                  if (val === "my_gps" && !myGps) {
                    locateMe();
                  }
                }}
                className="flex-1 min-w-0 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800"
              >
                <option value="my_gps">
                  {myGps
                    ? "📍 My Current GPS"
                    : "📍 My Current GPS (Tap Locate)"}
                </option>
                {carsWithCoords.map((c) => (
                  <option key={`car:${c.id}`} value={`car:${c.id}`}>
                    🚗 {c.name}
                  </option>
                ))}
                {enrichedStops
                  .filter((s) => s.lat != null && s.lng != null)
                  .map((s) => (
                    <option key={`stop:${s.id}`} value={`stop:${s.id}`}>
                      🏠 {getStopLabel(s)}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={locateMe}
                disabled={locatingMe}
                title="Use my current GPS location"
                className="shrink-0 rounded-2xl border border-emerald-200 bg-emerald-50 px-2.5 text-emerald-700 hover:bg-emerald-100"
              >
                {locatingMe ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <LocateFixed className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              To (House Destination)
            </label>
            <select
              value={effectiveDestStop?.id || ""}
              onChange={(e) => setUserDestStopId(e.target.value)}
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800"
            >
              {mappableStops.length === 0 ? (
                <option value="">No houses with GPS pins yet</option>
              ) : (
                mappableStops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {getStopLabel(s)}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {/* Route Summary + Google Maps Launch */}
        {loadingRoute ? (
          <div className="flex items-center gap-2 rounded-2xl bg-slate-50 px-3.5 py-3 text-xs text-slate-600">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
            Calculating driving directions...
          </div>
        ) : routeResult && resolvedDest ? (
          <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-slate-900">
                  {formatDistance(routeResult.distanceKm)} •{" "}
                  {formatDurationMinutes(routeResult.durationMin)} drive
                </p>
                <p className="text-[11px] font-semibold text-emerald-800">
                  Arriving ~{estimateArrivalClock(routeResult.durationMin)} at{" "}
                  {resolvedDest.label}
                </p>
              </div>

              <div className="flex items-center gap-1.5">
                {googleViewUrl && (
                  <a
                    href={googleViewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-xl bg-white border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <ExternalLink className="h-3 w-3" /> Pin
                  </a>
                )}
                {googleDirUrl && (
                  <a
                    href={googleDirUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-xs hover:bg-blue-700"
                  >
                    <Navigation className="h-3 w-3" /> Google Maps Go
                  </a>
                )}
              </div>
            </div>

            {routeResult.steps.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowSteps((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 hover:underline"
                >
                  <CornerUpRight className="h-3.5 w-3.5" />
                  {showSteps
                    ? "Hide turn-by-turn steps"
                    : `Show ${routeResult.steps.length} turn-by-turn step${
                        routeResult.steps.length === 1 ? "" : "s"
                      }`}
                  {showSteps ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>

                {showSteps && (
                  <ol className="mt-2 max-h-48 overflow-y-auto space-y-1.5 rounded-xl bg-white p-2.5 border border-emerald-100">
                    {routeResult.steps.map((step, i) => (
                      <li
                        key={i}
                        className="flex items-start justify-between gap-2 text-[11px] text-slate-700 border-b last:border-b-0 border-slate-100 pb-1.5 last:pb-0"
                      >
                        <span>
                          <span className="font-bold text-slate-900 mr-1">
                            {i + 1}.
                          </span>
                          {step.instruction}
                        </span>
                        <span className="shrink-0 text-[10px] font-semibold text-slate-500">
                          {step.distanceMeters >= 1000
                            ? `${(step.distanceMeters / 1000).toFixed(1)} km`
                            : `${Math.round(step.distanceMeters)} m`}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 border border-slate-200 p-3">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <MapPin className="h-4 w-4 text-slate-400 shrink-0" />
              <span>
                {!resolvedDest
                  ? "Select a house stop with GPS coordinates to get directions."
                  : "Tap 'My GPS' above or select a start point to draw live directions."}
              </span>
            </div>
            {googleDirUrl && (
              <a
                href={googleDirUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white"
              >
                <Navigation className="h-3 w-3" /> Google Maps Go
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
