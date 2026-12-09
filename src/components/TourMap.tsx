"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { Compass, Layers, LocateFixed, Navigation } from "lucide-react";
import type { Car, CarLocation, Profile, Stop } from "@/lib/types";
import { getStopIcon } from "@/lib/stop-icons";
import {
  estimateArrivalClock,
  formatDistance,
  formatDurationMinutes,
  haversineKm,
} from "@/lib/map-utils";

export interface StopWithDetails extends Stop {
  hosts: Profile[];
}

interface TourMapProps {
  stops: StopWithDetails[];
  cars: Car[];
  carLocations: Record<string, CarLocation>;
  profilesById: Record<string, Profile>;
  selectedStopId: string | null;
  focusedCarId?: string | null;
  directionsOrigin?: { lat: number; lng: number; label: string } | null;
  directionsDest?: { lat: number; lng: number; label: string } | null;
  directionsCoords?: [number, number][] | null;
  focusedStepPoint?: { lat: number; lng: number; label: string } | null;
  myLocation?: { lat: number; lng: number } | null;
  onSelectStop: (stopId: string) => void;
  onRouteMetrics?: (metrics: {
    totalDistanceKm: number;
    totalDurationMin: number;
    legToSelected?: { distanceKm: number; durationMin: number; fromLabel: string };
  }) => void;
}

type TileStyle = "street" | "satellite" | "terrain";

export default function TourMap({
  stops,
  cars,
  carLocations,
  profilesById,
  selectedStopId,
  focusedCarId,
  directionsOrigin,
  directionsDest,
  directionsCoords,
  focusedStepPoint,
  myLocation,
  onSelectStop,
  onRouteMetrics,
}: TourMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const layersRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const directionLayerRef = useRef<L.LayerGroup | null>(null);
  const carMarkersRef = useRef<L.LayerGroup | null>(null);
  const [tileStyle, setTileStyle] = useState<TileStyle>("street");
  const [routeSummary, setRouteSummary] = useState<{
    distanceKm: number;
    durationMin: number;
  } | null>(null);

  const mappableStops = stops.filter(
    (s) => typeof s.lat === "number" && typeof s.lng === "number"
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [10.8505, 76.2711],
      zoom: 11,
      zoomControl: false,
    });

    const baseTiles = L.tileLayer(
      "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        attribution: "&copy; OpenStreetMap",
        maxZoom: 19,
      }
    ).addTo(map);
    tileLayerRef.current = baseTiles;

    L.control.zoom({ position: "bottomright" }).addTo(map);

    routeLayerRef.current = L.layerGroup().addTo(map);
    directionLayerRef.current = L.layerGroup().addTo(map);
    layersRef.current = L.layerGroup().addTo(map);
    carMarkersRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
    };
  }, []);

  // Switch tile layer cleanly (Street / Satellite / Terrain like Google Maps)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    const tileUrls: Record<TileStyle, { url: string; attribution: string }> = {
      street: {
        url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
        attribution: "&copy; OpenStreetMap",
      },
      satellite: {
        url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        attribution: "&copy; Esri Satellite",
      },
      terrain: {
        url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
        attribution: "&copy; OpenTopoMap",
      },
    };

    const spec = tileUrls[tileStyle];
    tileLayerRef.current = L.tileLayer(spec.url, {
      attribution: spec.attribution,
      maxZoom: 19,
    }).addTo(map);
    tileLayerRef.current.bringToBack();
  }, [tileStyle]);

  // Render stops & OSRM route whenever stops or selection changes
  useEffect(() => {
    const map = mapRef.current;
    const layers = layersRef.current;
    const routeLayer = routeLayerRef.current;
    if (!map || !layers || !routeLayer) return;

    layers.clearLayers();
    routeLayer.clearLayers();

    mappableStops.forEach((stop, index) => {
      const isSelected = stop.id === selectedStopId;
      const isCurrent = stop.status === "current";
      const isDone = stop.status === "completed";

      const bg = isCurrent
        ? "#10b981"
        : isDone
        ? "#64748b"
        : isSelected
        ? "#2563eb"
        : "#0f172a";

      const stopIcon = getStopIcon(stop.icon_key);
      const hostNames =
        stop.title ||
        stop.hosts.map((h) => h.display_name).join(" & ") ||
        `${stopIcon.label} ${index + 1}`;

      const icon = L.divIcon({
        className: "custom-stop-pin",
        html: `<div style="
          display:flex;align-items:center;justify-content:center;
          width:${isSelected ? 36 : 30}px;height:${isSelected ? 36 : 30}px;
          border-radius:9999px;background:${bg};color:#fff;
          font-weight:700;font-size:${isSelected ? 13 : 11}px;
          border:3px solid #fff;
          box-shadow:0 6px 14px rgba(15,23,42,0.35);
          transform:translate(-50%,-50%);
        ">${stop.icon_key && stop.icon_key !== "house" ? stopIcon.emoji : index + 1}</div>`,
        iconSize: [0, 0],
      });

      const marker = L.marker([stop.lat!, stop.lng!], { icon }).addTo(layers);
      marker.bindTooltip(
        `<div style="font-weight:600">${stopIcon.emoji} Day ${stop.day_number} • ${hostNames}</div>`,
        { direction: "top", offset: [0, -16] }
      );
      marker.on("click", () => onSelectStop(stop.id));
    });

    // Fetch OSRM driving route if >= 2 stops
    let cancelled = false;
    async function loadRoute() {
      if (mappableStops.length < 2) {
        setRouteSummary(null);
        return;
      }

      const coordsStr = mappableStops
        .map((s) => `${s.lng},${s.lat}`)
        .join(";");

      try {
        const res = await fetch(
          `https://router.project-osrm.org/route/v1/driving/${coordsStr}?overview=full&geometries=geojson`
        );
        if (!res.ok) throw new Error("OSRM failed");
        const data = await res.json();
        if (cancelled || !data.routes?.[0]) return;

        const route = data.routes[0];
        const latLngs: [number, number][] = route.geometry.coordinates.map(
          ([lng, lat]: [number, number]) => [lat, lng]
        );
        L.polyline(latLngs, {
          color: "#2563eb",
          weight: 4.5,
          opacity: 0.85,
        }).addTo(routeLayer!);

        const distanceKm = route.distance / 1000;
        const durationMin = route.duration / 60;
        setRouteSummary({ distanceKm, durationMin });
        onRouteMetrics?.({
          totalDistanceKm: distanceKm,
          totalDurationMin: durationMin,
        });
      } catch {
        // Fallback straight dashed line + haversine ETA
        if (cancelled) return;
        const pts: [number, number][] = mappableStops.map((s) => [
          s.lat!,
          s.lng!,
        ]);
        L.polyline(pts, {
          color: "#2563eb",
          weight: 3.5,
          dashArray: "6 8",
          opacity: 0.75,
        }).addTo(routeLayer!);

        let totalKm = 0;
        for (let i = 1; i < pts.length; i++) {
          totalKm += haversineKm(
            pts[i - 1][0],
            pts[i - 1][1],
            pts[i][0],
            pts[i][1]
          );
        }
        const durationMin = (totalKm / 35) * 60;
        setRouteSummary({ distanceKm: totalKm, durationMin });
        onRouteMetrics?.({
          totalDistanceKm: totalKm,
          totalDurationMin: durationMin,
        });
      }
    }

    loadRoute();

    return () => {
      cancelled = true;
    };
  }, [mappableStops.map((s) => `${s.id}:${s.lat}:${s.lng}:${s.status}`).join("|"), selectedStopId]);

  // Fit bounds when stops change initially
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const points: [number, number][] = mappableStops.map((s) => [s.lat!, s.lng!]);
    Object.values(carLocations).forEach((loc) => {
      if (loc.is_tracking && loc.lat && loc.lng) {
        points.push([loc.lat, loc.lng]);
      }
    });

    if (points.length === 1) {
      map.setView(points[0], 14, { animate: true });
    } else if (points.length > 1) {
      map.fitBounds(points, { padding: [44, 44], maxZoom: 15 });
    }
  }, [mappableStops.length]);

  // Pan to selected stop when tapped from list
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedStopId) return;
    const stop = mappableStops.find((s) => s.id === selectedStopId);
    if (stop) {
      map.panTo([stop.lat!, stop.lng!], { animate: true });
    }
  }, [selectedStopId]);

  // Render active Directions route & user GPS dot
  useEffect(() => {
    const map = mapRef.current;
    const dirLayer = directionLayerRef.current;
    if (!map || !dirLayer) return;
    dirLayer.clearLayers();

    if (myLocation) {
      const meIcon = L.divIcon({
        className: "my-gps-dot",
        html: `<div style="transform:translate(-50%,-50%);position:relative;">
          <div style="width:16px;height:16px;border-radius:9999px;background:#2563eb;border:3px solid #fff;box-shadow:0 0 0 8px rgba(37,99,235,0.28);"></div>
        </div>`,
        iconSize: [0, 0],
      });
      L.marker([myLocation.lat, myLocation.lng], { icon: meIcon })
        .bindTooltip("Your GPS Location", { direction: "top", offset: [0, -10] })
        .addTo(dirLayer);
    }

    if (directionsCoords && directionsCoords.length >= 2) {
      // Dark outer casing for crisp mobile contrast
      L.polyline(directionsCoords, {
        color: "#064e3b",
        weight: 8,
        opacity: 0.75,
        lineCap: "round",
        lineJoin: "round",
      }).addTo(dirLayer);

      // Bright emerald inner navigation ribbon
      L.polyline(directionsCoords, {
        color: "#10b981",
        weight: 4.5,
        opacity: 0.98,
        lineCap: "round",
        lineJoin: "round",
      }).addTo(dirLayer);

      if (directionsOrigin) {
        const startIcon = L.divIcon({
          className: "dir-start-pin",
          html: `<div style="transform:translate(-50%,-50%);background:#0f172a;color:#fff;padding:3px 7px;border-radius:9999px;font-size:10px;font-weight:800;border:2px solid #fff;white-space:nowrap;box-shadow:0 4px 10px rgba(0,0,0,0.3);">START</div>`,
          iconSize: [0, 0],
        });
        L.marker([directionsOrigin.lat, directionsOrigin.lng], {
          icon: startIcon,
        })
          .bindTooltip(directionsOrigin.label)
          .addTo(dirLayer);
      }

      if (directionsDest) {
        const destIcon = L.divIcon({
          className: "dir-dest-pin",
          html: `<div style="transform:translate(-50%,-120%);background:#e11d48;color:#fff;padding:3px 8px;border-radius:9999px;font-size:10px;font-weight:800;border:2px solid #fff;white-space:nowrap;box-shadow:0 4px 10px rgba(0,0,0,0.35);">🏁 DEST</div>`,
          iconSize: [0, 0],
        });
        L.marker([directionsDest.lat, directionsDest.lng], {
          icon: destIcon,
        })
          .bindTooltip(directionsDest.label)
          .addTo(dirLayer);
      }

      map.fitBounds(directionsCoords, { padding: [46, 46], maxZoom: 15 });
    }

    if (focusedStepPoint) {
      const stepIcon = L.divIcon({
        className: "dir-step-focus-pin",
        html: `<div style="transform:translate(-50%,-50%);background:#f59e0b;color:#fff;width:18px;height:18px;border-radius:9999px;border:3px solid #fff;box-shadow:0 0 0 6px rgba(245,158,11,0.35);"></div>`,
        iconSize: [0, 0],
      });
      L.marker([focusedStepPoint.lat, focusedStepPoint.lng], {
        icon: stepIcon,
      })
        .bindTooltip(focusedStepPoint.label, {
          direction: "top",
          permanent: true,
        })
        .addTo(dirLayer);
      map.setView([focusedStepPoint.lat, focusedStepPoint.lng], 16, {
        animate: true,
      });
    }
  }, [directionsCoords, directionsOrigin, directionsDest, myLocation, focusedStepPoint]);

  // Pan to focused car when tapped from convoy strip
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusedCarId) return;
    const loc = carLocations[focusedCarId];
    if (loc && loc.lat != null && loc.lng != null) {
      map.setView([loc.lat, loc.lng], 15, { animate: true });
    }
  }, [focusedCarId, carLocations]);

  // Render live & last-known Car Head GPS markers
  useEffect(() => {
    const carMarkers = carMarkersRef.current;
    if (!carMarkers) return;
    carMarkers.clearLayers();

    cars.forEach((car) => {
      const loc = carLocations[car.id];
      if (!loc || loc.lat == null || loc.lng == null) return;

      const isLive = Boolean(loc.is_tracking);
      const headName = car.head_user_id
        ? profilesById[car.head_user_id]?.display_name || "Head"
        : "Head";

      const carIcon = L.divIcon({
        className: "car-head-pin",
        html: `<div style="transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;">
          <div style="
            background:${car.color};color:#fff;padding:4px 9px;border-radius:9999px;
            font-size:11px;font-weight:700;white-space:nowrap;
            border:2px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,0.35);
            display:flex;align-items:center;gap:4px;opacity:${isLive ? 1 : 0.82};
          ">
            <span>🚗</span><span>${car.name}</span>
            <span style="font-size:9px;background:${isLive ? "#10b981" : "#64748b"};padding:1px 5px;border-radius:9999px;">${isLive ? "LIVE" : "PIN"}</span>
          </div>
          <div style="
            margin-top:2px;width:10px;height:10px;border-radius:9999px;
            background:${car.color};border:2px solid #fff;
            box-shadow:0 0 0 6px ${car.color}${isLive ? "55" : "22"};
          "></div>
        </div>`,
        iconSize: [0, 0],
      });

      const marker = L.marker([loc.lat, loc.lng], { icon: carIcon }).addTo(
        carMarkers
      );
      const speedKmh = loc.speed ? Math.round(loc.speed * 3.6) : 0;
      marker.bindPopup(
        `<div style="font-size:12px">
          <strong>🚗 ${car.name}</strong> (${isLive ? "Live GPS" : "Last Known"})<br/>
          Head: ${headName}<br/>
          Speed: ${speedKmh} km/h<br/>
          Updated: ${new Date(loc.updated_at).toLocaleTimeString()}
        </div>`
      );
      if (car.id === focusedCarId) {
        marker.openPopup();
      }
    });
  }, [cars, carLocations, profilesById, focusedCarId]);

  function fitAll() {
    const map = mapRef.current;
    if (!map) return;
    const points: [number, number][] = mappableStops.map((s) => [s.lat!, s.lng!]);
    Object.values(carLocations).forEach((loc) => {
      if (loc.lat != null && loc.lng != null) points.push([loc.lat, loc.lng]);
    });
    if (points.length === 1) map.setView(points[0], 14);
    else if (points.length > 1) map.fitBounds(points, { padding: [40, 40], maxZoom: 15 });
  }

  function centerOnActiveCar() {
    const map = mapRef.current;
    if (!map) return;
    const active =
      Object.values(carLocations).find(
        (l) => l.is_tracking && l.lat != null && l.lng != null
      ) || Object.values(carLocations).find((l) => l.lat != null && l.lng != null);
    if (active) {
      map.setView([active.lat!, active.lng!], 15, { animate: true });
    }
  }

  const activeCarsCount = Object.values(carLocations).filter(
    (l) => l.lat != null && l.lng != null
  ).length;

  return (
    <div className="relative w-full h-full rounded-3xl overflow-hidden border border-slate-200 bg-slate-100 shadow-sm">
      <div ref={containerRef} className="w-full h-full min-h-[260px]" />

      {/* Top floating route summary pill */}
      {routeSummary && (
        <div className="pointer-events-none absolute top-3 left-3 z-[400] flex flex-wrap items-center gap-1.5">
          <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-slate-950/85 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur-md shadow-lg">
            <Navigation className="h-3.5 w-3.5 text-emerald-400" />
            <span>{formatDistance(routeSummary.distanceKm)}</span>
            <span className="text-slate-400">•</span>
            <span>{formatDurationMinutes(routeSummary.durationMin)}</span>
            <span className="text-slate-400">•</span>
            <span className="text-emerald-300">
              ETA {estimateArrivalClock(routeSummary.durationMin)}
            </span>
          </div>
        </div>
      )}

      {/* Map action buttons (Fit, Convoy, Street/Satellite/Terrain layers) */}
      <div className="absolute top-3 right-3 z-[400] flex flex-col gap-2">
        <button
          type="button"
          onClick={() =>
            setTileStyle((cur) =>
              cur === "street"
                ? "satellite"
                : cur === "satellite"
                ? "terrain"
                : "street"
            )
          }
          className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-slate-800 shadow-md border border-slate-200 active:scale-95"
          title={`Map View: ${tileStyle} (Tap to switch Street / Satellite / Terrain)`}
        >
          <Layers className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={fitAll}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-slate-800 shadow-md border border-slate-200 active:scale-95"
          title="Fit all stops"
        >
          <Compass className="h-4 w-4" />
        </button>
        {activeCarsCount > 0 && (
          <button
            type="button"
            onClick={centerOnActiveCar}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600 text-white shadow-md active:scale-95"
            title="Center on live convoy"
          >
            <LocateFixed className="h-4 w-4" />
          </button>
        )}
      </div>

      {mappableStops.length === 0 && activeCarsCount === 0 && (
        <div className="pointer-events-none absolute inset-0 z-[350] flex items-center justify-center bg-slate-900/10 backdrop-blur-[1px]">
          <div className="rounded-2xl bg-white/95 px-4 py-3 text-center shadow-lg border border-slate-200 max-w-xs mx-4">
            <p className="text-xs font-semibold text-slate-800">
              No map pins added yet
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Ask Admin to add or approve house location links to see the trip route here.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}