"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowDownRight,
  ArrowUp,
  ArrowUpDown,
  ArrowUpLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Copy,
  CornerUpLeft,
  CornerUpRight,
  ExternalLink,
  Eye,
  Flag,
  Gauge,
  Loader2,
  LocateFixed,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  RotateCw,
  Route,
  Undo2,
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
  buildGoogleMapsMultiStopUrl,
  buildGoogleMapsRouteUrl,
  buildGoogleMapsStreetViewUrl,
  buildGoogleMapsViewUrl,
  estimateArrivalClock,
  formatDistance,
  formatDurationMinutes,
  formatHeadingCardinal,
  haversineKm,
} from "@/lib/map-utils";
import type { PersistentMyGpsState } from "@/lib/use-persistent-gps";
import { getStopIcon } from "@/lib/stop-icons";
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
  personalGps?: PersistentMyGpsState;
}

interface DirectionStep {
  instruction: string;
  roadName: string;
  maneuverType: string;
  modifier: string;
  distanceMeters: number;
  durationSeconds: number;
  location: [number, number] | null; // [lat, lng]
}

interface RouteOption {
  summary: string;
  coords: [number, number][];
  distanceKm: number;
  durationMin: number;
  steps: DirectionStep[];
  isFallback: boolean;
}

interface OsrmApiStep {
  name?: string;
  distance?: number;
  duration?: number;
  maneuver?: {
    type?: string;
    modifier?: string;
    location?: [number, number]; // [lng, lat]
  };
}

interface OsrmApiRoute {
  distance: number;
  duration: number;
  geometry: { coordinates: [number, number][] };
  legs?: Array<{
    summary?: string;
    steps?: OsrmApiStep[];
  }>;
}

function formatOsrmInstruction(step: OsrmApiStep): string {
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

function StepManeuverIcon({
  maneuverType,
  modifier,
}: {
  maneuverType: string;
  modifier: string;
}) {
  if (maneuverType === "depart") {
    return <Navigation className="h-3.5 w-3.5 text-emerald-600" />;
  }
  if (maneuverType === "arrive") {
    return <Flag className="h-3.5 w-3.5 text-rose-600" />;
  }
  if (maneuverType === "roundabout" || maneuverType === "rotary") {
    return <RotateCw className="h-3.5 w-3.5 text-indigo-600" />;
  }
  if (modifier.includes("uturn")) {
    return <Undo2 className="h-3.5 w-3.5 text-amber-600" />;
  }
  if (modifier.includes("sharp left")) {
    return <ArrowDownLeft className="h-3.5 w-3.5 text-blue-600" />;
  }
  if (modifier.includes("sharp right")) {
    return <ArrowDownRight className="h-3.5 w-3.5 text-blue-600" />;
  }
  if (modifier.includes("slight left") || modifier === "left") {
    return maneuverType === "fork" ? (
      <ArrowUpLeft className="h-3.5 w-3.5 text-blue-600" />
    ) : (
      <CornerUpLeft className="h-3.5 w-3.5 text-blue-600" />
    );
  }
  if (modifier.includes("slight right") || modifier === "right") {
    return maneuverType === "fork" ? (
      <ArrowUpRight className="h-3.5 w-3.5 text-blue-600" />
    ) : (
      <CornerUpRight className="h-3.5 w-3.5 text-blue-600" />
    );
  }
  return <ArrowUp className="h-3.5 w-3.5 text-slate-600" />;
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
  personalGps,
}: MapTabProps) {
  const [selectedDay, setSelectedDay] = useState<number | "all">("all");
  const [mapExpanded, setMapExpanded] = useState(false);
  const [userFocusedCarId, setUserFocusedCarId] = useState<string | null>(null);
  const focusedCarId = userFocusedCarId ?? initialFocusedCarId;

  // Origin selection: "my_gps" | "car:<id>" | "stop:<id>"
  const [originKey, setOriginKey] = useState<string>("my_gps");
  const [userDestStopId, setUserDestStopId] = useState<string | null>(null);
  const destStopId = userDestStopId ?? initialTargetStopId;

  // Fallback local GPS state if parent didn't pass personalGps
  const [localMyGps, setLocalMyGps] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [localLocatingMe, setLocalLocatingMe] = useState(false);
  const [localGpsError, setLocalGpsError] = useState<string | null>(null);

  const myGps = personalGps ? personalGps.myGps : localMyGps;
  const myGpsActive = personalGps ? personalGps.myGpsActive : Boolean(localMyGps);
  const locatingMe = personalGps ? personalGps.locatingMe : localLocatingMe;
  const gpsError = personalGps ? personalGps.gpsError : localGpsError;

  const [routeState, setRouteState] = useState<{
    key: string;
    routes: RouteOption[];
  } | null>(null);
  const [selectedRouteIdx, setSelectedRouteIdx] = useState(0);
  const [showSteps, setShowSteps] = useState(true);
  const [showItinerary, setShowItinerary] = useState(true);
  const [focusedStepPoint, setFocusedStepPoint] = useState<{
    lat: number;
    lng: number;
    label: string;
  } | null>(null);
  const [copiedStopId, setCopiedStopId] = useState<string | null>(null);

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
    const icon = getStopIcon(stop.icon_key);
    const names = stop.hosts.map((h) => h.display_name).join(" & ");
    return `${icon.emoji} Day ${stop.day_number} • ${stop.title || names || `${icon.label} Stop`}`;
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

  const selectedOriginCarLoc = useMemo(() => {
    if (!effectiveOriginKey.startsWith("car:")) return null;
    const cid = effectiveOriginKey.slice(4);
    return carLocations[cid] || null;
  }, [effectiveOriginKey, carLocations]);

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

  const locateMe = useCallback(async () => {
    if (personalGps) {
      await personalGps.enableMyGps();
      setOriginKey("my_gps");
      return;
    }

    setLocalGpsError(null);
    if (!("geolocation" in navigator)) {
      setLocalGpsError("GPS is not supported on this browser.");
      return;
    }
    setLocalLocatingMe(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocalMyGps({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setOriginKey("my_gps");
        setLocalLocatingMe(false);
      },
      () => {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            setLocalMyGps({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
            });
            setOriginKey("my_gps");
            setLocalLocatingMe(false);
          },
          (err) => {
            setLocalGpsError(
              err.code === 1
                ? "Location access blocked. Enable GPS in browser settings."
                : "Unable to get your current location."
            );
            setLocalLocatingMe(false);
          },
          { enableHighAccuracy: false, timeout: 10000 }
        );
      },
      { enableHighAccuracy: true, timeout: 7000 }
    );
  }, [personalGps]);

  const routeKey =
    resolvedOrigin && resolvedDest
      ? `${resolvedOrigin.lat.toFixed(5)},${resolvedOrigin.lng.toFixed(5)}->${resolvedDest.lat.toFixed(5)},${resolvedDest.lng.toFixed(5)}`
      : null;

  const availableRoutes = useMemo(() => {
    if (!routeKey || routeState?.key !== routeKey) return [];
    return routeState.routes;
  }, [routeKey, routeState]);

  const activeRoute =
    availableRoutes[selectedRouteIdx] ?? availableRoutes[0] ?? null;
  const loadingRoute = Boolean(
    routeKey && routeState?.key !== routeKey
  );

  // Fetch live OSRM driving directions + alternative routes whenever origin or destination changes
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
          setSelectedRouteIdx(0);
          setFocusedStepPoint(null);
          setRouteState({
            key: routeKey,
            routes: [
              {
                summary: "At destination",
                coords: [
                  [resolvedOrigin.lat, resolvedOrigin.lng],
                  [resolvedDest.lat, resolvedDest.lng],
                ],
                distanceKm: 0,
                durationMin: 0,
                steps: [
                  {
                    instruction: "You are already at this location",
                    roadName: "",
                    maneuverType: "arrive",
                    modifier: "",
                    distanceMeters: 0,
                    durationSeconds: 0,
                    location: [resolvedDest.lat, resolvedDest.lng],
                  },
                ],
                isFallback: false,
              },
            ],
          });
        }
        return;
      }

      try {
        const url = `https://router.project-osrm.org/route/v1/driving/${resolvedOrigin.lng},${resolvedOrigin.lat};${resolvedDest.lng},${resolvedDest.lat}?overview=full&geometries=geojson&steps=true&alternatives=true`;
        const res = await fetch(url);
        if (!res.ok) throw new Error("OSRM directions unavailable");
        const data = await res.json();
        const rawRoutes: OsrmApiRoute[] = data?.routes || [];
        if (rawRoutes.length === 0 || cancelled) return;

        const mappedRoutes: RouteOption[] = rawRoutes.map((route, idx) => {
          const coords: [number, number][] = route.geometry.coordinates.map(
            ([lng, lat]) => [lat, lng]
          );
          const leg = route.legs?.[0];
          const legSteps: DirectionStep[] = (leg?.steps || []).map((st) => ({
            instruction: formatOsrmInstruction(st),
            roadName: st.name || "",
            maneuverType: st.maneuver?.type || "continue",
            modifier: st.maneuver?.modifier || "",
            distanceMeters: st.distance || 0,
            durationSeconds: st.duration || 0,
            location: st.maneuver?.location
              ? [st.maneuver.location[1], st.maneuver.location[0]]
              : null,
          }));

          return {
            summary: leg?.summary?.trim() || `Route ${idx + 1}`,
            coords,
            distanceKm: route.distance / 1000,
            durationMin: route.duration / 60,
            steps: legSteps,
            isFallback: false,
          };
        });

        setSelectedRouteIdx(0);
        setFocusedStepPoint(null);
        setRouteState({
          key: routeKey,
          routes: mappedRoutes,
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
        setSelectedRouteIdx(0);
        setFocusedStepPoint(null);
        setRouteState({
          key: routeKey,
          routes: [
            {
              summary: "Direct route estimate",
              coords: [
                [resolvedOrigin.lat, resolvedOrigin.lng],
                [resolvedDest.lat, resolvedDest.lng],
              ],
              distanceKm: km,
              durationMin: mins,
              steps: [
                {
                  instruction: `Drive towards ${resolvedDest.label}`,
                  roadName: "",
                  maneuverType: "depart",
                  modifier: "",
                  distanceMeters: km * 1000,
                  durationSeconds: mins * 60,
                  location: [resolvedOrigin.lat, resolvedOrigin.lng],
                },
              ],
              isFallback: true,
            },
          ],
        });
      }
    }

    computeDirections();
    return () => {
      cancelled = true;
    };
  }, [resolvedOrigin, resolvedDest, routeKey]);

  // Multi-stop full tour journey calculation (just like Google Maps multi-stop summary)
  const journeyLegs = useMemo(() => {
    const legs: Array<{
      stop: StopWithDetails;
      idx: number;
      legKm: number;
      legDriveMins: number;
      cumulativeKm: number;
      arrivalOffsetMins: number;
    }> = [];
    let runningKm = 0;
    let runningDriveMins = 0;
    let runningStayMins = 0;

    for (let idx = 0; idx < mappableStops.length; idx++) {
      const stop = mappableStops[idx];
      let legKm = 0;
      if (idx === 0 && resolvedOrigin) {
        legKm = haversineKm(
          resolvedOrigin.lat,
          resolvedOrigin.lng,
          stop.lat!,
          stop.lng!
        );
      } else if (idx > 0) {
        const prev = mappableStops[idx - 1];
        legKm = haversineKm(prev.lat!, prev.lng!, stop.lat!, stop.lng!);
      }
      const legDriveMins = legKm > 0.05 ? Math.max(1, (legKm / 35) * 60) : 0;
      runningKm += legKm;
      runningDriveMins += legDriveMins;
      const arrivalOffsetMins = runningDriveMins + runningStayMins;
      runningStayMins += stop.duration_minutes || 45;

      legs.push({
        stop,
        idx,
        legKm,
        legDriveMins,
        cumulativeKm: runningKm,
        arrivalOffsetMins,
      });
    }
    return legs;
  }, [mappableStops, resolvedOrigin]);

  const journeyTotals = useMemo(() => {
    if (journeyLegs.length === 0) return null;
    const last = journeyLegs[journeyLegs.length - 1];
    const totalVisitMins = mappableStops.reduce(
      (sum, s) => sum + (s.duration_minutes || 45),
      0
    );
    const totalDriveMins = journeyLegs.reduce(
      (sum, l) => sum + l.legDriveMins,
      0
    );
    return {
      totalKm: last.cumulativeKm,
      totalDriveMins,
      totalVisitMins,
      totalDurationMins: totalDriveMins + totalVisitMins,
      stopCount: mappableStops.length,
    };
  }, [journeyLegs, mappableStops]);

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

  const googleStreetViewUrl = resolvedDest
    ? buildGoogleMapsStreetViewUrl(resolvedDest.lat, resolvedDest.lng)
    : null;

  const googleMultiStopUrl = useMemo(() => {
    const pts = mappableStops.map((s) => ({ lat: s.lat!, lng: s.lng! }));
    return buildGoogleMapsMultiStopUrl(pts, resolvedOrigin);
  }, [mappableStops, resolvedOrigin]);

  function copyCoords(id: string, lat: number, lng: number) {
    navigator.clipboard?.writeText(`${lat.toFixed(6)}, ${lng.toFixed(6)}`).catch(() => null);
    setCopiedStopId(id);
    setTimeout(() => setCopiedStopId(null), 1800);
  }

  return (
    <div className="space-y-3.5 pb-6">
      {/* Header Banner with Persistent My GPS Toggle */}
      <div className="rounded-3xl bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 px-4 py-3 text-white shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Compass className="h-4 w-4 text-emerald-100 shrink-0" />
              <h2 className="text-sm font-extrabold tracking-tight truncate">
                Real Map &amp; Journey Navigator
              </h2>
            </div>
            <p className="text-[11px] text-emerald-100 truncate mt-0.5">
              Live GPS, alternate routes, turn-by-turn steps &amp; Street View
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (myGpsActive && personalGps) {
                  personalGps.disableMyGps();
                } else {
                  void locateMe();
                }
              }}
              disabled={locatingMe}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold shadow-sm active:scale-95 disabled:opacity-60 ${
                myGpsActive
                  ? "bg-slate-950 text-emerald-300 border border-emerald-400/50"
                  : "bg-white text-emerald-800"
              }`}
              title={
                myGpsActive
                  ? "Persistent My GPS is ON across all tabs (tap to turn off)"
                  : "Enable My GPS continuously"
              }
            >
              {locatingMe ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <LocateFixed className="h-3.5 w-3.5" />
              )}
              {myGpsActive ? "GPS Active" : "My GPS"}
            </button>
          </div>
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
          directionsCoords={activeRoute?.coords ?? null}
          focusedStepPoint={focusedStepPoint}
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

      {/* Google Maps-Style Route & Turn-by-Turn Journey Card */}
      <div className="rounded-3xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Route className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Google Maps Route &amp; Journey Info
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            {googleMultiStopUrl && (
              <a
                href={googleMultiStopUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
              >
                <ExternalLink className="h-3 w-3" /> Full Multi-Stop Route
              </a>
            )}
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
                    void locateMe();
                  }
                }}
                className="flex-1 min-w-0 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800"
              >
                <option value="my_gps">
                  {myGps
                    ? "📍 My Live GPS"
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
                      {getStopLabel(s)}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={() => void locateMe()}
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

        {/* Route Alternatives Tabs (if OSRM returned >1 route) */}
        {availableRoutes.length > 1 && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            {availableRoutes.map((rt, idx) => (
              <button
                key={`${rt.summary}-${idx}`}
                type="button"
                onClick={() => {
                  setSelectedRouteIdx(idx);
                  setFocusedStepPoint(null);
                }}
                className={`shrink-0 rounded-2xl border px-3 py-1.5 text-left transition ${
                  idx === selectedRouteIdx
                    ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                }`}
              >
                <p className="text-[11px] font-bold leading-tight">
                  {idx === 0 ? "Fastest" : `Alt ${idx}`} • via {rt.summary}
                </p>
                <p
                  className={`text-[10px] ${
                    idx === selectedRouteIdx
                      ? "text-emerald-100"
                      : "text-slate-500"
                  }`}
                >
                  {formatDistance(rt.distanceKm)} •{" "}
                  {formatDurationMinutes(rt.durationMin)}
                </p>
              </button>
            ))}
          </div>
        )}

        {/* Active Route Details + Google Maps Deep Links */}
        {loadingRoute ? (
          <div className="flex items-center gap-2 rounded-2xl bg-slate-50 px-3.5 py-3 text-xs text-slate-600">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
            Calculating road routes, steps &amp; journey details...
          </div>
        ) : activeRoute && resolvedDest ? (
          <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-3 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-base font-black text-slate-900">
                    {formatDurationMinutes(activeRoute.durationMin)}
                  </span>
                  <span className="text-xs font-bold text-slate-600">
                    ({formatDistance(activeRoute.distanceKm)})
                  </span>
                  {activeRoute.durationMin > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 border border-emerald-200">
                      <Gauge className="h-3 w-3 text-emerald-600" />
                      {Math.round(
                        activeRoute.distanceKm / (activeRoute.durationMin / 60)
                      )}{" "}
                      km/h avg
                    </span>
                  )}
                </div>
                <p className="text-[11px] font-semibold text-emerald-800">
                  ETA ~{estimateArrivalClock(activeRoute.durationMin)} • via{" "}
                  {activeRoute.summary}
                </p>
                <p className="text-[10px] text-slate-500">
                  Destination Pin: {resolvedDest.lat.toFixed(5)},{" "}
                  {resolvedDest.lng.toFixed(5)}
                </p>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {googleStreetViewUrl && (
                  <a
                    href={googleStreetViewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-xl bg-white border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    title="Open Street View in Google Maps"
                  >
                    <Eye className="h-3 w-3 text-amber-600" /> Street View
                  </a>
                )}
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

            {/* Live Convoy Telemetry if tracking a Car */}
            {selectedOriginCarLoc && (
              <div className="grid grid-cols-3 gap-2 rounded-xl bg-white/90 border border-emerald-100 p-2 text-[10px]">
                <div>
                  <span className="text-slate-400 block">Live Speed</span>
                  <span className="font-bold text-slate-900">
                    {selectedOriginCarLoc.speed
                      ? `${Math.round(selectedOriginCarLoc.speed * 3.6)} km/h`
                      : "0 km/h"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Heading / Acc</span>
                  <span className="font-bold text-slate-900">
                    {formatHeadingCardinal(selectedOriginCarLoc.heading) ||
                      "—"}{" "}
                    • ±
                    {selectedOriginCarLoc.accuracy
                      ? Math.round(selectedOriginCarLoc.accuracy)
                      : 0}
                    m
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Last Ping</span>
                  <span className="font-bold text-slate-900">
                    {new Date(selectedOriginCarLoc.updated_at).toLocaleTimeString(
                      [],
                      { hour: "2-digit", minute: "2-digit", second: "2-digit" }
                    )}
                  </span>
                </div>
              </div>
            )}

            {/* Turn-by-Turn Steps with Maneuver Icons (Tap any step to zoom on Map) */}
            {activeRoute.steps.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowSteps((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 hover:underline"
                >
                  <CornerUpRight className="h-3.5 w-3.5" />
                  {showSteps
                    ? "Hide turn-by-turn steps"
                    : `Show ${activeRoute.steps.length} turn-by-turn step${
                        activeRoute.steps.length === 1 ? "" : "s"
                      }`}
                  {showSteps ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>

                {showSteps && (
                  <ol className="mt-2 max-h-60 overflow-y-auto space-y-1.5 rounded-xl bg-white p-2.5 border border-emerald-100">
                    {activeRoute.steps.map((step, i) => (
                      <li key={i}>
                        <button
                          type="button"
                          onClick={() => {
                            if (step.location) {
                              setFocusedStepPoint({
                                lat: step.location[0],
                                lng: step.location[1],
                                label: `${i + 1}. ${step.instruction}`,
                              });
                            }
                          }}
                          className="w-full flex items-start justify-between gap-2 text-left text-[11px] text-slate-700 hover:bg-emerald-50/70 rounded-lg px-1.5 py-1.5 border-b last:border-b-0 border-slate-100 transition"
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100">
                              <StepManeuverIcon
                                maneuverType={step.maneuverType}
                                modifier={step.modifier}
                              />
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 leading-snug">
                                {i + 1}. {step.instruction}
                              </p>
                              {step.durationSeconds > 0 && (
                                <p className="text-[10px] text-slate-400">
                                  ~{Math.max(1, Math.round(step.durationSeconds / 60))}{" "}
                                  min drive
                                </p>
                              )}
                            </div>
                          </div>
                          <span className="shrink-0 text-[10px] font-bold text-slate-600 mt-0.5">
                            {step.distanceMeters >= 1000
                              ? `${(step.distanceMeters / 1000).toFixed(1)} km`
                              : `${Math.round(step.distanceMeters)} m`}
                          </span>
                        </button>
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

      {/* Full Journey Overview & Stop-by-Stop Breakdown */}
      {journeyTotals && (
        <div className="rounded-3xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
          <button
            type="button"
            onClick={() => setShowItinerary((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-left"
          >
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Full Tour Journey Details ({journeyTotals.stopCount} stops)
              </h3>
              <p className="text-[11px] text-slate-500">
                {formatDistance(journeyTotals.totalKm)} road trip •{" "}
                {formatDurationMinutes(journeyTotals.totalDriveMins)} driving •{" "}
                {formatDurationMinutes(journeyTotals.totalVisitMins)} house
                stays
              </p>
            </div>
            {showItinerary ? (
              <ChevronUp className="h-4 w-4 text-slate-500 shrink-0" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-500 shrink-0" />
            )}
          </button>

          {showItinerary && (
            <div className="space-y-2.5 pt-1">
              {journeyLegs.map(
                ({
                  stop,
                  idx,
                  legKm,
                  legDriveMins,
                  cumulativeKm,
                  arrivalOffsetMins,
                }) => {
                  const isDest = effectiveDestStop?.id === stop.id;
                  const stopIcon = getStopIcon(stop.icon_key);
                  const hostNames =
                    stop.title ||
                    stop.hosts.map((h) => h.display_name).join(" & ") ||
                    `${stopIcon.label} #${idx + 1}`;
                  const stopStreetUrl = buildGoogleMapsStreetViewUrl(
                    stop.lat!,
                    stop.lng!
                  );
                  const stopMapsUrl = buildGoogleMapsDirUrlFallback(
                    stop.lat!,
                    stop.lng!
                  );

                  return (
                    <div
                      key={stop.id}
                      className={`rounded-2xl border p-3 transition ${
                        isDest
                          ? "border-emerald-400 bg-emerald-50/40"
                          : "border-slate-200 bg-slate-50/60"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-black text-white ${
                              stop.status === "current"
                                ? "bg-emerald-600"
                                : stop.status === "completed"
                                ? "bg-slate-500"
                                : isDest
                                ? "bg-blue-600"
                                : "bg-slate-900"
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="text-xs font-bold text-slate-900 truncate">
                                {stopIcon.emoji} {hostNames}
                              </p>
                              <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[9px] font-bold text-indigo-800">
                                Day {stop.day_number}
                              </span>
                              <span className="rounded-full bg-white border border-slate-200 px-1.5 py-0.5 text-[9px] font-semibold capitalize text-slate-600">
                                {stop.status}
                              </span>
                            </div>

                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-600">
                              <span>
                                Leg: <strong>{formatDistance(legKm)}</strong> (
                                {formatDurationMinutes(legDriveMins)})
                              </span>
                              <span>•</span>
                              <span>
                                Total: {formatDistance(cumulativeKm)}
                              </span>
                              <span>•</span>
                              <span className="font-semibold text-emerald-700">
                                ETA ~{estimateArrivalClock(arrivalOffsetMins)}
                              </span>
                            </div>

                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                              {stop.planned_time_label && (
                                <span className="inline-flex items-center gap-0.5">
                                  <Clock className="h-2.5 w-2.5" />
                                  {stop.planned_time_label}
                                </span>
                              )}
                              <span>• Stay: {stop.duration_minutes}m</span>
                              <button
                                type="button"
                                onClick={() =>
                                  copyCoords(stop.id, stop.lat!, stop.lng!)
                                }
                                className="inline-flex items-center gap-0.5 text-slate-500 hover:text-slate-900"
                                title="Copy coordinates"
                              >
                                {copiedStopId === stop.id ? (
                                  <>
                                    <Check className="h-2.5 w-2.5 text-emerald-600" />
                                    <span className="text-emerald-700 font-semibold">
                                      Copied
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-2.5 w-2.5" />
                                    {stop.lat!.toFixed(4)}, {stop.lng!.toFixed(4)}
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setUserDestStopId(stop.id)}
                            className={`rounded-xl px-2.5 py-1 text-[10px] font-bold transition ${
                              isDest
                                ? "bg-emerald-600 text-white"
                                : "bg-slate-950 text-white hover:bg-slate-800"
                            }`}
                          >
                            {isDest ? "Selected" : "Route Here"}
                          </button>
                          <div className="flex items-center gap-1 justify-end">
                            <a
                              href={stopStreetUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded-lg bg-white border border-slate-200 p-1 text-amber-600 hover:bg-amber-50"
                              title="Street View"
                            >
                              <Eye className="h-3 w-3" />
                            </a>
                            <a
                              href={stopMapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded-lg bg-white border border-slate-200 p-1 text-blue-600 hover:bg-blue-50"
                              title="Open in Google Maps"
                            >
                              <Navigation className="h-3 w-3" />
                            </a>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                }
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function buildGoogleMapsDirUrlFallback(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
}