"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Check,
  Clock,
  LocateFixed,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Sparkles,
  Star,
  Utensils,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  DIETARY_LABELS,
  FOOD_TYPE_LABELS,
  getFoodIcon,
} from "@/lib/food-icons";
import { getStopIcon } from "@/lib/stop-icons";
import { optimizeCloudinaryImageUrl } from "@/lib/cloudinary-client";
import type {
  Car,
  CarLocation,
  DietaryType,
  FoodType,
  MenuItem,
  Profile,
} from "@/lib/types";
import { haversineKm } from "@/lib/map-utils";
import type { StopWithDetails } from "@/components/TourMap";

interface CandyRouteMapProps {
  stops: StopWithDetails[];
  menuItems: MenuItem[];
  cars?: Car[];
  carLocations?: Record<string, CarLocation>;
  profilesById?: Record<string, Profile>;
  selectedStopId: string | null;
  activeStopId: string | null;
  onSelectStop: (stopId: string) => void;
  onOpenGpsMap: (carId?: string) => void;
  mapExpanded: boolean;
  onToggleMapSize: () => void;
}

interface StageMenuPreview {
  id: string;
  name: string;
  food_type: FoodType;
  dietary: DietaryType;
  icon_key: string;
}

const DAY_THEMES = [
  {
    badge: "bg-sky-600 text-white",
    node: "from-sky-400 to-blue-600 border-blue-800",
    glow: "shadow-sky-500/35",
  },
  {
    badge: "bg-violet-600 text-white",
    node: "from-fuchsia-400 to-violet-600 border-violet-800",
    glow: "shadow-violet-500/35",
  },
  {
    badge: "bg-amber-600 text-white",
    node: "from-amber-400 to-orange-500 border-orange-700",
    glow: "shadow-amber-500/35",
  },
  {
    badge: "bg-rose-600 text-white",
    node: "from-rose-400 to-pink-600 border-pink-800",
    glow: "shadow-rose-500/35",
  },
];

export function CandyRouteMap({
  stops,
  menuItems,
  cars = [],
  carLocations = {},
  profilesById = {},
  selectedStopId,
  activeStopId,
  onSelectStop,
  onOpenGpsMap,
  mapExpanded,
  onToggleMapSize,
}: CandyRouteMapProps) {
  const [menuStageId, setMenuStageId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const carsByNearestStopId = useMemo(() => {
    const map: Record<string, Array<{ car: Car; isLive: boolean; headName: string }>> = {};
    const mappable = stops.filter((s) => s.lat != null && s.lng != null);

    cars.forEach((car) => {
      const loc = carLocations[car.id];
      if (!loc || loc.lat == null || loc.lng == null) return;
      const headName = car.head_user_id
        ? profilesById[car.head_user_id]?.display_name || "Head"
        : "Head";

      let targetStopId = activeStopId ?? stops[0]?.id;
      if (mappable.length > 0) {
        let bestKm = Infinity;
        for (const st of mappable) {
          const d = haversineKm(loc.lat, loc.lng, st.lat!, st.lng!);
          if (d < bestKm) {
            bestKm = d;
            targetStopId = st.id;
          }
        }
      }
      if (!targetStopId) return;
      if (!map[targetStopId]) map[targetStopId] = [];
      map[targetStopId].push({
        car,
        isLive: Boolean(loc.is_tracking),
        headName,
      });
    });

    return map;
  }, [cars, carLocations, profilesById, stops, activeStopId]);

  const stages = useMemo(() => {
    return stops.map((s, idx) => {
      const hostNames = s.hosts.map((h) => h.display_name).join(" & ");
      const label = s.title || hostNames || `Stop #${idx + 1}`;
      const stopMenu: StageMenuPreview[] = menuItems
        .filter((m) => m.stop_id === s.id)
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((m) => ({
          id: m.id,
          name: m.name,
          food_type: m.food_type,
          dietary: m.dietary,
          icon_key: m.icon_key,
        }));

      return {
        id: s.id,
        index: idx + 1,
        day_number: s.day_number,
        label,
        iconKey: s.icon_key || "house",
        stopIcon: getStopIcon(s.icon_key),
        time: s.planned_time_label || `${s.duration_minutes}m stop`,
        status: s.status,
        hosts: s.hosts as Profile[],
        initials: (hostNames || s.title || `S${idx + 1}`)
          .slice(0, 2)
          .toUpperCase(),
        menuList: stopMenu,
      };
    });
  }, [stops, menuItems]);

  const activeMenuStage = useMemo(
    () => stages.find((s) => s.id === menuStageId) ?? null,
    [stages, menuStageId]
  );

  const completedCount = stages.filter((s) => s.status === "completed").length;
  const progressPct =
    stages.length > 0 ? Math.round((completedCount / stages.length) * 100) : 0;

  // Dynamic layout with dedicated Day header gaps so "Day 1", "Day 2", etc. never overlap cards
  const { nodePositions, dayHeaders, svgHeight } = useMemo(() => {
    const xPattern = [78, 282, 86, 274];
    const positions: Array<{ x: number; y: number }> = [];
    const headers: Array<{ day_number: number; y: number }> = [];

    let cursorY = 54;
    for (let i = 0; i < stages.length; i++) {
      const prevDay = i > 0 ? stages[i - 1].day_number : null;
      if (prevDay !== stages[i].day_number) {
        headers.push({
          day_number: stages[i].day_number,
          y: cursorY - 26,
        });
        cursorY += 54;
      }

      positions.push({
        x: xPattern[i % xPattern.length],
        y: cursorY,
      });

      cursorY += 132;
    }

    return {
      nodePositions: positions,
      dayHeaders: headers,
      svgHeight: Math.max(360, cursorY + 12),
    };
  }, [stages]);

  const centerOnStop = useCallback(
    (targetId: string | null, behavior: ScrollBehavior = "smooth") => {
      const container = viewportRef.current;
      if (!container || !targetId) return;
      const idx = stages.findIndex((s) => s.id === targetId);
      if (idx === -1 || !nodePositions[idx]) return;

      const node = nodePositions[idx];
      const targetTop = Math.max(
        0,
        node.y * zoom - container.clientHeight / 2
      );
      const scaledWidth =
        zoom > 1 ? container.clientWidth * zoom : container.clientWidth;
      const nodeX = (node.x / 360) * scaledWidth;
      const targetLeft =
        zoom > 1 ? Math.max(0, nodeX - container.clientWidth / 2) : 0;

      container.scrollTo({
        top: targetTop,
        left: targetLeft,
        behavior,
      });
    },
    [stages, nodePositions, zoom]
  );

  // Actively center & keep the next/current stop visible by default on load or filter change
  useEffect(() => {
    const targetId = activeStopId ?? stages[0]?.id ?? null;
    if (!targetId) return;
    const raf = requestAnimationFrame(() => {
      centerOnStop(targetId, "auto");
    });
    return () => cancelAnimationFrame(raf);
  }, [activeStopId, stages.length, centerOnStop]);

  // Build smooth SVG cubic path connecting all nodes
  const roadPath = useMemo(() => {
    if (nodePositions.length === 0) return "";
    if (nodePositions.length === 1) {
      const p = nodePositions[0];
      return `M ${p.x} ${Math.max(20, p.y - 36)} L ${p.x} ${p.y + 36}`;
    }
    let d = `M ${nodePositions[0].x} ${nodePositions[0].y}`;
    for (let i = 1; i < nodePositions.length; i++) {
      const prev = nodePositions[i - 1];
      const curr = nodePositions[i];
      const midY = (prev.y + curr.y) / 2;
      d += ` C ${prev.x} ${midY}, ${curr.x} ${midY}, ${curr.x} ${curr.y}`;
    }
    return d;
  }, [nodePositions]);

  const completedPath = useMemo(() => {
    const activeIdx = stages.findIndex(
      (s) => s.id === activeStopId || s.status === "current"
    );
    const lastDoneIdx =
      activeIdx !== -1
        ? activeIdx
        : stages.reduce((acc, s, i) => (s.status === "completed" ? i : acc), -1);

    if (lastDoneIdx <= 0 || nodePositions.length === 0) return "";
    let d = `M ${nodePositions[0].x} ${nodePositions[0].y}`;
    for (let i = 1; i <= lastDoneIdx; i++) {
      const prev = nodePositions[i - 1];
      const curr = nodePositions[i];
      const midY = (prev.y + curr.y) / 2;
      d += ` C ${prev.x} ${midY}, ${curr.x} ${midY}, ${curr.x} ${curr.y}`;
    }
    return d;
  }, [stages, nodePositions, activeStopId]);

  const activeStageObj = useMemo(
    () =>
      stages.find((s) => s.id === (selectedStopId ?? activeStopId)) ??
      stages[0] ??
      null,
    [stages, selectedStopId, activeStopId]
  );

  return (
    <div className="relative overflow-hidden rounded-3xl border border-emerald-200/80 bg-gradient-to-b from-sky-100 via-emerald-50 to-amber-50 shadow-md">
      {/* Candy-Crush-Style Header Banner */}
      <div className="relative z-10 bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 px-4 py-3 text-white shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Sparkles className="h-4 w-4 text-amber-300 shrink-0" />
              <h3 className="text-sm font-extrabold tracking-tight">
                Tour Stage Map
              </h3>
              {activeStageObj && (
                <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black text-slate-950 shadow-2xs">
                  Day {activeStageObj.day_number}
                </span>
              )}
            </div>
            <p className="text-[11px] text-indigo-100 mt-0.5 truncate">
              Tap any profile on the path to view details
            </p>
          </div>

          <button
            type="button"
            onClick={() => onOpenGpsMap()}
            className="shrink-0 inline-flex items-center gap-1 rounded-full bg-white text-indigo-700 px-2.5 py-1.5 text-[11px] font-bold shadow-sm active:scale-95 transition"
          >
            <Navigation className="h-3 w-3" />
            Live GPS
          </button>
        </div>

        {/* Stage Progress Bar */}
        <div className="mt-2.5 flex items-center gap-2">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-black/25">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(8, progressPct)}%` }}
              transition={{ duration: 0.7, ease: "easeOut" }}
              className="h-full rounded-full bg-gradient-to-r from-amber-300 via-yellow-300 to-emerald-300"
            />
          </div>
          <span className="text-[10px] font-bold text-amber-200 shrink-0">
            {completedCount}/{stages.length} Done
          </span>
        </div>
      </div>

      {/* Fixed-Height Scrollable & Zoomable Trail Canvas */}
      <div className="relative">
        <div
          ref={viewportRef}
          className={`relative w-full overflow-auto overscroll-contain transition-[height] duration-300 ${
            mapExpanded ? "h-[560px] sm:h-[600px]" : "h-[400px] sm:h-[440px]"
          }`}
        >
          {stages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center p-6 text-center text-slate-600">
              <MapPin className="h-8 w-8 text-slate-400 mb-2" />
              <p className="text-xs font-bold text-slate-700">
                No house stops for this day filter yet.
              </p>
            </div>
          ) : (
            <div
              className="relative mx-auto"
              style={{
                width: zoom > 1 ? `${zoom * 100}%` : "100%",
                height: `${svgHeight * zoom}px`,
              }}
            >
              <div
                className="relative"
                style={{
                  width: zoom > 1 ? `${100 / zoom}%` : "100%",
                  height: `${svgHeight}px`,
                  transform: `scale(${zoom})`,
                  transformOrigin: zoom < 1 ? "top center" : "top left",
                }}
              >
                {/* Decorative Scenery SVG Layer */}
                <svg
                  viewBox={`0 0 360 ${svgHeight}`}
                  preserveAspectRatio="none"
                  className="absolute inset-0 h-full w-full pointer-events-none"
                >
                  <defs>
                    <linearGradient id="candyMeadow" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#bae6fd" stopOpacity="0.65" />
                      <stop offset="35%" stopColor="#bbf7d0" stopOpacity="0.55" />
                      <stop offset="70%" stopColor="#fef08a" stopOpacity="0.45" />
                      <stop offset="100%" stopColor="#fed7aa" stopOpacity="0.65" />
                    </linearGradient>
                    <linearGradient id="activeTrail" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#10b981" />
                      <stop offset="100%" stopColor="#f59e0b" />
                    </linearGradient>
                  </defs>

                  <rect width="360" height={svgHeight} fill="url(#candyMeadow)" />

                  {/* Soft rolling hills & clouds */}
                  <ellipse
                    cx="45"
                    cy="34"
                    rx="52"
                    ry="16"
                    fill="#ffffff"
                    opacity="0.6"
                  />
                  <ellipse
                    cx="305"
                    cy="58"
                    rx="44"
                    ry="14"
                    fill="#ffffff"
                    opacity="0.55"
                  />

                  {nodePositions.map((pos, i) => {
                    const treeX = i % 2 === 0 ? 324 : 30;
                    return (
                      <g key={`scenery-${i}`} opacity="0.72">
                        <circle cx={treeX} cy={pos.y - 16} r="13" fill="#34d399" />
                        <circle cx={treeX - 7} cy={pos.y - 10} r="9" fill="#10b981" />
                        <rect
                          x={treeX - 2.5}
                          y={pos.y - 4}
                          width="5"
                          height="13"
                          rx="2"
                          fill="#92400e"
                        />
                        <circle
                          cx={i % 2 === 0 ? 38 : 322}
                          cy={pos.y + 36}
                          r="3.5"
                          fill="#fbbf24"
                          opacity="0.5"
                        />
                      </g>
                    );
                  })}

                  {/* Road shadow */}
                  {roadPath && (
                    <path
                      d={roadPath}
                      fill="none"
                      stroke="#0f172a"
                      strokeOpacity="0.14"
                      strokeWidth="34"
                      strokeLinecap="round"
                      transform="translate(0, 5)"
                    />
                  )}

                  {/* Outer cream road border */}
                  {roadPath && (
                    <path
                      d={roadPath}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth="30"
                      strokeLinecap="round"
                    />
                  )}

                  {/* Main candy-road asphalt */}
                  {roadPath && (
                    <path
                      d={roadPath}
                      fill="none"
                      stroke="#475569"
                      strokeWidth="22"
                      strokeLinecap="round"
                    />
                  )}

                  {/* Completed illuminated progress road */}
                  {completedPath && (
                    <path
                      d={completedPath}
                      fill="none"
                      stroke="url(#activeTrail)"
                      strokeWidth="22"
                      strokeLinecap="round"
                      opacity="0.92"
                    />
                  )}

                  {/* Center dashed lane line */}
                  {roadPath && (
                    <path
                      d={roadPath}
                      fill="none"
                      stroke="#fef08a"
                      strokeWidth="3"
                      strokeDasharray="10 10"
                      strokeLinecap="round"
                      opacity="0.95"
                    />
                  )}
                </svg>

                {/* Dedicated Non-Overlapping Day Banners ("Day 1", "Day 2", ...) */}
                {dayHeaders.map((dh) => {
                  const dayTheme =
                    DAY_THEMES[(dh.day_number - 1) % DAY_THEMES.length];
                  return (
                    <div
                      key={`day-header-${dh.day_number}`}
                      style={{ top: `${Math.max(8, dh.y)}px` }}
                      className="absolute inset-x-3 z-30 flex items-center gap-2 pointer-events-none"
                    >
                      <div className="h-px flex-1 bg-slate-900/15" />
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1 text-[11px] font-black uppercase tracking-wider shadow-md border-2 border-white ${dayTheme.badge}`}
                      >
                        Day {dh.day_number}
                      </span>
                      <div className="h-px flex-1 bg-slate-900/15" />
                    </div>
                  );
                })}

                {/* Interactive Stage Nodes */}
                {stages.map((stage, i) => {
                  const pos = nodePositions[i];
                  const xPct = (pos.x / 360) * 100;
                  const isLeft = pos.x < 180;
                  const isSelected = stage.id === selectedStopId;
                  const isCurrent = stage.status === "current";
                  const isActiveTarget = stage.id === activeStopId;
                  const isDone = stage.status === "completed";
                  const dayTheme =
                    DAY_THEMES[(stage.day_number - 1) % DAY_THEMES.length];

                  return (
                    <motion.div
                      key={stage.id}
                      initial={{ scale: 0.9, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{
                        delay: Math.min(i * 0.04, 0.25),
                        type: "spring",
                        stiffness: 260,
                      }}
                      style={{
                        left: `${xPct}%`,
                        top: `${pos.y}px`,
                      }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 z-20"
                    >
                      {/* Pulsing target halo around current/next active stop */}
                      {isActiveTarget && (
                        <span className="pointer-events-none absolute -inset-2 rounded-full bg-rose-500/25 animate-ping" />
                      )}

                      {/* Live / Next Stop Marker bouncing above the active stop */}
                      {(isCurrent || isActiveTarget) && (
                        <motion.div
                          animate={{ y: [0, -5, 0] }}
                          transition={{ repeat: Infinity, duration: 1.3 }}
                          className={`absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-extrabold text-white shadow-lg border-2 border-white flex items-center gap-1 z-30 ${
                            isCurrent ? "bg-emerald-600" : "bg-rose-600"
                          }`}
                        >
                          <span>🚗</span>
                          <span>{isCurrent ? "LIVE NOW" : "NEXT STOP"}</span>
                        </motion.div>
                      )}

                      <button
                        type="button"
                        onClick={() => onSelectStop(stage.id)}
                        className={`group relative flex h-16 w-16 items-center justify-center rounded-full border-4 bg-gradient-to-b shadow-xl transition active:scale-95 ${
                          isCurrent
                            ? "from-emerald-400 to-emerald-600 border-white ring-4 ring-emerald-400/55 shadow-emerald-500/40"
                            : isActiveTarget
                            ? "from-rose-400 to-rose-600 border-white ring-4 ring-rose-400/55 shadow-rose-500/40"
                            : isSelected
                            ? "from-blue-400 to-blue-600 border-white ring-4 ring-blue-400/50"
                            : isDone
                            ? "from-emerald-400 to-emerald-600 border-white ring-2 ring-emerald-300 shadow-emerald-500/30"
                            : `${dayTheme.node} border-white ${dayTheme.glow}`
                        }`}
                      >
                        {/* Glossy highlight */}
                        <span className="pointer-events-none absolute top-1 left-2.5 right-2.5 h-3 rounded-full bg-white/35" />

                        {/* Host Avatar or Custom Stop Icon (Shop, Cafe, Hotel, Tour Place, Swim, etc.) */}
                        {stage.hosts.length > 0 && stage.hosts[0].avatar_url ? (
                          <img
                            src={optimizeCloudinaryImageUrl(
                              stage.hosts[0].avatar_url,
                              160
                            )}
                            alt={stage.label}
                            loading="lazy"
                            decoding="async"
                            className="h-12 w-12 rounded-full object-cover border-2 border-white/90"
                          />
                        ) : (
                          <span className="text-2xl leading-none drop-shadow-xs">
                            {stage.stopIcon.emoji}
                          </span>
                        )}

                        {/* Stop Type Mini-Badge when Avatar is shown */}
                        {stage.hosts.length > 0 && stage.hosts[0].avatar_url && (
                          <span
                            className="absolute -bottom-1 -left-1 flex h-5 w-5 items-center justify-center rounded-full bg-white text-[11px] leading-none border border-slate-200 shadow"
                            title={stage.stopIcon.label}
                          >
                            {stage.stopIcon.emoji}
                          </span>
                        )}

                        {/* Stage Number Badge */}
                        <span className="absolute -top-1.5 -left-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-slate-950 text-[11px] font-black text-amber-300 border-2 border-white shadow">
                          {stage.index}
                        </span>

                        {/* Completed Check */}
                        {isDone && (
                          <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-amber-400 text-slate-950 border-2 border-white shadow">
                            <Check className="h-3.5 w-3.5 stroke-[3]" />
                          </span>
                        )}
                      </button>

                      {/* Live / Pinned Convoy Cars near this stage */}
                      {(carsByNearestStopId[stage.id] || []).length > 0 && (
                        <div className="mt-1 flex flex-wrap justify-center gap-1">
                          {(carsByNearestStopId[stage.id] || []).map(
                            ({ car, isLive, headName }) => (
                              <button
                                key={car.id}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenGpsMap(car.id);
                                }}
                                title={`${car.name} • Head: ${headName}`}
                                style={{ backgroundColor: car.color }}
                                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-extrabold text-white shadow border border-white active:scale-95"
                              >
                                <span>🚗</span>
                                <span className="max-w-[64px] truncate">
                                  {car.name}
                                </span>
                                {isLive && (
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-300 animate-ping" />
                                )}
                              </button>
                            )
                          )}
                        </div>
                      )}

                      {/* Stars under completed stage */}
                      {isDone && (
                        <div className="mt-0.5 flex items-center justify-center gap-0.5">
                          <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500 -mt-0.5" />
                          <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                        </div>
                      )}

                      {/* Stage Floating Info Card beside the medallion */}
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelectStop(stage.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onSelectStop(stage.id);
                          }
                        }}
                        className={`absolute top-1/2 -translate-y-1/2 w-36 sm:w-44 rounded-2xl bg-white/95 backdrop-blur-xs border p-2 text-left shadow-md transition hover:scale-[1.02] cursor-pointer ${
                          isSelected
                            ? "border-blue-600 ring-2 ring-blue-500/30"
                            : isActiveTarget
                            ? "border-rose-400 ring-2 ring-rose-400/20"
                            : "border-white"
                        } ${isLeft ? "left-18" : "right-18"}`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-[11px] font-extrabold text-slate-900 truncate">
                            {stage.stopIcon.emoji} {stage.label}
                          </p>
                          <span
                            className={`shrink-0 rounded-full px-1.5 py-0.2 text-[9px] font-extrabold ${dayTheme.badge}`}
                          >
                            D{stage.day_number}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1 text-[10px] font-medium text-slate-500">
                          <Clock className="h-2.5 w-2.5 shrink-0 text-indigo-500" />
                          <span className="truncate">{stage.time}</span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuStageId(stage.id);
                          }}
                          className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-amber-100 hover:bg-amber-200 px-2.5 py-1 text-[10px] font-bold text-amber-900 border border-amber-300/80 active:scale-95 transition"
                        >
                          <Utensils className="h-2.5 w-2.5 text-amber-700" />
                          <span>Menu</span>
                          {stage.menuList.length > 0 && (
                            <span className="rounded-full bg-amber-600 px-1.5 py-0.2 text-[9px] text-white">
                              {stage.menuList.length}
                            </span>
                          )}
                        </button>
                      </div>
                    </motion.div>
                  );
                })}

                {/* Finish Trophy Flag at the bottom of the trail */}
                <div
                  style={{ top: `${svgHeight - 28}px` }}
                  className="absolute left-1/2 -translate-x-1/2 z-10"
                >
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-950/90 px-3 py-1 text-[10px] font-bold text-amber-300 shadow-md border border-white/20 whitespace-nowrap">
                    <MapPin className="h-3 w-3 text-emerald-400" />
                    Tour Finish Line 🏆
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Floating Map Controls: Size Change (Bottom Left) + Zoom & Center Next Stop (Bottom Right) */}
        <button
          type="button"
          onClick={onToggleMapSize}
          className="absolute bottom-3 left-3 z-40 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-[11px] font-semibold text-slate-800 shadow-md border border-slate-200 backdrop-blur active:scale-95 transition"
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

        <div className="absolute bottom-3 right-3 z-40 flex items-center gap-1 rounded-full bg-white/95 p-1 shadow-md border border-slate-200 backdrop-blur">
          <button
            type="button"
            onClick={() => centerOnStop(activeStopId ?? selectedStopId ?? null)}
            title="Focus active / next stop"
            className="flex h-7 w-7 items-center justify-center rounded-full text-rose-600 hover:bg-rose-50 active:scale-95 transition"
            aria-label="Center on next stop"
          >
            <LocateFixed className="h-3.5 w-3.5" />
          </button>
          <span className="h-4 w-px bg-slate-200" />
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
            disabled={zoom <= 0.75}
            className="flex h-7 w-7 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100 disabled:opacity-35 active:scale-95 transition"
            aria-label="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="px-1.5 text-[10px] font-bold text-slate-700 hover:text-slate-950"
            title="Reset zoom"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.75, +(z + 0.25).toFixed(2)))}
            disabled={zoom >= 1.75}
            className="flex h-7 w-7 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100 disabled:opacity-35 active:scale-95 transition"
            aria-label="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* On-Demand Stage Menu Sheet (shown only when Menu button is clicked) */}
      {activeMenuStage && (
        <div
          className="fixed inset-0 z-[1000] bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setMenuStageId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl overflow-hidden pb-safe"
          >
            <div className="flex items-center justify-between gap-2 bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-3.5 text-white">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Utensils className="h-4 w-4 shrink-0" />
                  <h4 className="text-sm font-extrabold truncate">
                    {activeMenuStage.stopIcon.emoji} Menu •{" "}
                    {activeMenuStage.label}
                  </h4>
                </div>
                <p className="text-[11px] text-amber-100">
                  Stage #{activeMenuStage.index} • Day{" "}
                  {activeMenuStage.day_number} • {activeMenuStage.time}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMenuStageId(null)}
                className="rounded-full bg-white/20 p-1.5 text-white hover:bg-white/30"
                aria-label="Close menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[55dvh] overflow-y-auto p-4 space-y-2.5">
              {activeMenuStage.menuList.length === 0 ? (
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-6 text-center text-xs text-slate-500">
                  No menu items added for this house yet.
                </div>
              ) : (
                activeMenuStage.menuList.map((item) => {
                  const icon = getFoodIcon(item.icon_key);
                  const diet = DIETARY_LABELS[item.dietary];
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-2xl leading-none shrink-0">
                          {icon.emoji}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {item.name}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {FOOD_TYPE_LABELS[item.food_type]}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${diet.badgeClass}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${diet.dotClass}`}
                        />
                        {diet.label}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center gap-2 border-t border-slate-100 px-4 py-3 bg-slate-50">
              <button
                type="button"
                onClick={() => {
                  const id = activeMenuStage.id;
                  setMenuStageId(null);
                  onSelectStop(id);
                }}
                className="flex-1 rounded-2xl bg-slate-950 py-2.5 text-xs font-semibold text-white"
              >
                View House Details &amp; Directions
              </button>
              <button
                type="button"
                onClick={() => setMenuStageId(null)}
                className="px-4 rounded-2xl border border-slate-200 bg-white py-2.5 text-xs font-semibold text-slate-700"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}