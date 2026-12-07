"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Check,
  Clock,
  MapPin,
  Navigation,
  Sparkles,
  Star,
  Utensils,
  X,
} from "lucide-react";
import {
  DIETARY_LABELS,
  FOOD_TYPE_LABELS,
  getFoodIcon,
} from "@/lib/food-icons";
import type { DietaryType, FoodType, MenuItem, Profile } from "@/lib/types";
import type { StopWithDetails } from "@/components/TourMap";

interface CandyRouteMapProps {
  stops: StopWithDetails[];
  menuItems: MenuItem[];
  selectedStopId: string | null;
  onSelectStop: (stopId: string) => void;
  onOpenGpsMap: () => void;
}

interface StageMenuPreview {
  id: string;
  name: string;
  food_type: FoodType;
  dietary: DietaryType;
  icon_key: string;
}

const DEMO_STAGES: Array<{
  id: string;
  day_number: number;
  title: string;
  time: string;
  status: "completed" | "current" | "upcoming";
  initials: string;
  foods: Array<{
    name: string;
    food_type: FoodType;
    dietary: DietaryType;
    icon_key: string;
  }>;
}> = [
  {
    id: "demo-1",
    day_number: 1,
    title: "Starting Point • Campus Gate",
    time: "08:30 AM",
    status: "completed",
    initials: "GO",
    foods: [
      { name: "Masala Chai", food_type: "drink", dietary: "beverage", icon_key: "chai" },
      { name: "Hot Samosa", food_type: "snack", dietary: "veg", icon_key: "samosa" },
    ],
  },
  {
    id: "demo-2",
    day_number: 1,
    title: "Arjun's House (Sample)",
    time: "09:45 AM",
    status: "completed",
    initials: "AR",
    foods: [
      { name: "Ghee Roast Dosa", food_type: "breakfast", dietary: "veg", icon_key: "dosa" },
      { name: "Filter Coffee", food_type: "drink", dietary: "beverage", icon_key: "coffee" },
    ],
  },
  {
    id: "demo-3",
    day_number: 1,
    title: "Fathima & Diya's Joined House",
    time: "12:30 PM",
    status: "current",
    initials: "FD",
    foods: [
      { name: "Malabar Biryani", food_type: "lunch", dietary: "non_veg", icon_key: "biryani" },
      { name: "Chicken 65", food_type: "lunch", dietary: "non_veg", icon_key: "chicken" },
      { name: "Vermicelli Payasam", food_type: "dessert", dietary: "veg", icon_key: "payasam" },
    ],
  },
  {
    id: "demo-4",
    day_number: 2,
    title: "Rohan's Villa (Sample)",
    time: "04:15 PM",
    status: "upcoming",
    initials: "RO",
    foods: [
      { name: "Loaded Burger", food_type: "snack", dietary: "non_veg", icon_key: "burger" },
      { name: "Watermelon Juice", food_type: "drink", dietary: "beverage", icon_key: "juice" },
    ],
  },
  {
    id: "demo-5",
    day_number: 2,
    title: "Karthik's Home Finale",
    time: "07:30 PM",
    status: "upcoming",
    initials: "KA",
    foods: [
      { name: "Kerala Parotta", food_type: "dinner", dietary: "veg", icon_key: "parotta" },
      { name: "Vanilla Ice Cream", food_type: "dessert", dietary: "veg", icon_key: "icecream" },
    ],
  },
];

const DAY_THEMES = [
  {
    badge: "bg-sky-500 text-white",
    node: "from-sky-400 to-blue-600 border-blue-800",
    glow: "shadow-sky-500/35",
  },
  {
    badge: "bg-violet-500 text-white",
    node: "from-fuchsia-400 to-violet-600 border-violet-800",
    glow: "shadow-violet-500/35",
  },
  {
    badge: "bg-amber-500 text-white",
    node: "from-amber-400 to-orange-500 border-orange-700",
    glow: "shadow-amber-500/35",
  },
  {
    badge: "bg-rose-500 text-white",
    node: "from-rose-400 to-pink-600 border-pink-800",
    glow: "shadow-rose-500/35",
  },
];

export function CandyRouteMap({
  stops,
  menuItems,
  selectedStopId,
  onSelectStop,
  onOpenGpsMap,
}: CandyRouteMapProps) {
  const [menuStageId, setMenuStageId] = useState<string | null>(null);
  const isDemo = stops.length === 0;

  const stages = useMemo(() => {
    if (isDemo) {
      return DEMO_STAGES.map((d, idx) => ({
        id: d.id,
        index: idx + 1,
        day_number: d.day_number,
        label: d.title,
        time: d.time,
        status: d.status,
        hosts: [] as Profile[],
        initials: d.initials,
        menuList: d.foods.map((f, fIdx) => ({
          id: `${d.id}-food-${fIdx}`,
          ...f,
        })) as StageMenuPreview[],
        isDemo: true,
      }));
    }

    return stops.map((s, idx) => {
      const hostNames = s.hosts.map((h) => h.display_name).join(" & ");
      const label = s.title || hostNames || `Stop #${idx + 1}`;
      const stopMenu = menuItems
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
        time: s.planned_time_label || `${s.duration_minutes}m stop`,
        status: s.status,
        hosts: s.hosts,
        initials: (hostNames || s.title || `S${idx + 1}`)
          .slice(0, 2)
          .toUpperCase(),
        menuList: stopMenu,
        isDemo: false,
      };
    });
  }, [isDemo, stops, menuItems]);

  const activeMenuStage = useMemo(
    () => stages.find((s) => s.id === menuStageId) ?? null,
    [stages, menuStageId]
  );

  const completedCount = stages.filter((s) => s.status === "completed").length;
  const progressPct =
    stages.length > 0 ? Math.round((completedCount / stages.length) * 100) : 0;

  const rowHeight = 128;
  const topPad = 68;
  const svgHeight = Math.max(260, topPad + stages.length * rowHeight + 36);

  const nodePositions = useMemo(() => {
    const xPattern = [82, 278, 92, 268];
    return stages.map((_, i) => ({
      x: xPattern[i % xPattern.length],
      y: topPad + i * rowHeight,
    }));
  }, [stages]);

  const roadPath = useMemo(() => {
    if (nodePositions.length === 0) return "";
    if (nodePositions.length === 1) {
      const p = nodePositions[0];
      return `M ${p.x} ${p.y - 30} L ${p.x} ${p.y + 30}`;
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
    const activeIdx = stages.findIndex((s) => s.status === "current");
    const lastDoneIdx =
      activeIdx !== -1
        ? activeIdx
        : stages.reduce((acc, s, i) => (s.status === "completed" ? i : acc), -1);

    if (lastDoneIdx <= 0) return "";
    let d = `M ${nodePositions[0].x} ${nodePositions[0].y}`;
    for (let i = 1; i <= lastDoneIdx; i++) {
      const prev = nodePositions[i - 1];
      const curr = nodePositions[i];
      const midY = (prev.y + curr.y) / 2;
      d += ` C ${prev.x} ${midY}, ${curr.x} ${midY}, ${curr.x} ${curr.y}`;
    }
    return d;
  }, [stages, nodePositions]);

  return (
    <div className="relative overflow-hidden rounded-3xl border border-emerald-200/80 bg-gradient-to-b from-sky-100 via-emerald-50 to-amber-50 shadow-md">
      <div className="relative z-10 bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 px-4 py-3 text-white shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Sparkles className="h-4 w-4 text-amber-300 shrink-0" />
              <h3 className="text-sm font-extrabold tracking-tight">
                Tour Stage Map
              </h3>
              <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-semibold text-amber-100 backdrop-blur-xs">
                Student Guide • Unofficial
              </span>
            </div>
            <p className="text-[11px] text-indigo-100 mt-0.5">
              {isDemo
                ? "Sample route preview — add real stops in Admin to customize!"
                : "Tap any stage to inspect host, or tap Menu to view food served"}
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenGpsMap}
            className="shrink-0 inline-flex items-center gap-1 rounded-full bg-white text-indigo-700 px-2.5 py-1.5 text-[11px] font-bold shadow-sm active:scale-95 transition"
          >
            <Navigation className="h-3 w-3" />
            Live GPS
          </button>
        </div>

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

      <div
        className="relative w-full overflow-hidden"
        style={{ height: `${svgHeight}px` }}
      >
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

          <ellipse cx="45" cy="40" rx="52" ry="18" fill="#ffffff" opacity="0.6" />
          <ellipse cx="305" cy="64" rx="44" ry="15" fill="#ffffff" opacity="0.55" />

          {stages.map((_, i) => {
            const y = topPad + i * rowHeight;
            const treeX = i % 2 === 0 ? 318 : 34;
            return (
              <g key={`scenery-${i}`} opacity="0.75">
                <circle cx={treeX} cy={y - 16} r="14" fill="#34d399" />
                <circle cx={treeX - 8} cy={y - 10} r="10" fill="#10b981" />
                <rect
                  x={treeX - 2.5}
                  y={y - 4}
                  width="5"
                  height="14"
                  rx="2"
                  fill="#92400e"
                />
                <circle
                  cx={i % 2 === 0 ? 40 : 322}
                  cy={y + 38}
                  r="4"
                  fill="#fbbf24"
                  opacity="0.5"
                />
              </g>
            );
          })}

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

          {roadPath && (
            <path
              d={roadPath}
              fill="none"
              stroke="#ffffff"
              strokeWidth="30"
              strokeLinecap="round"
            />
          )}

          {roadPath && (
            <path
              d={roadPath}
              fill="none"
              stroke="#475569"
              strokeWidth="22"
              strokeLinecap="round"
            />
          )}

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

        {stages.map((stage, i) => {
          const pos = nodePositions[i];
          const xPct = (pos.x / 360) * 100;
          const isLeft = pos.x < 180;
          const isCenter = pos.x === 180;
          const isSelected = stage.id === selectedStopId;
          const isCurrent = stage.status === "current";
          const isDone = stage.status === "completed";
          const dayTheme = DAY_THEMES[(stage.day_number - 1) % DAY_THEMES.length];

          const prevDay = i > 0 ? stages[i - 1].day_number : null;
          const showDayBanner = prevDay !== stage.day_number;

          return (
            <div key={stage.id}>
              {showDayBanner && (
                <div
                  style={{ top: `${Math.max(8, pos.y - 54)}px` }}
                  className="absolute left-1/2 -translate-x-1/2 z-10 pointer-events-none"
                >
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-wider shadow-sm border border-white/60 ${dayTheme.badge}`}
                  >
                    Day {stage.day_number} World
                  </span>
                </div>
              )}

              <motion.div
                initial={{ scale: 0.85, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: i * 0.06, type: "spring", stiffness: 260 }}
                style={{
                  left: `${xPct}%`,
                  top: `${pos.y}px`,
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2 z-20"
              >
                {isCurrent && (
                  <motion.div
                    animate={{ y: [0, -5, 0] }}
                    transition={{ repeat: Infinity, duration: 1.4 }}
                    className="absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-extrabold text-white shadow-lg border-2 border-white flex items-center gap-1"
                  >
                    <span>🚗</span>
                    <span>WE ARE HERE</span>
                  </motion.div>
                )}

                <button
                  type="button"
                  onClick={() => !stage.isDemo && onSelectStop(stage.id)}
                  className={`group relative flex h-16 w-16 items-center justify-center rounded-full border-4 bg-gradient-to-b shadow-xl transition active:scale-95 ${
                    isCurrent
                      ? "from-rose-400 to-rose-600 border-white ring-4 ring-rose-400/50 shadow-rose-500/40"
                      : isDone
                      ? "from-emerald-400 to-emerald-600 border-white ring-2 ring-emerald-300 shadow-emerald-500/30"
                      : isSelected
                      ? "from-blue-400 to-blue-600 border-white ring-4 ring-blue-400/40"
                      : `${dayTheme.node} border-white ${dayTheme.glow}`
                  }`}
                >
                  <span className="pointer-events-none absolute top-1 left-2.5 right-2.5 h-3 rounded-full bg-white/35" />

                  {stage.hosts.length > 0 && stage.hosts[0].avatar_url ? (
                    <img
                      src={stage.hosts[0].avatar_url}
                      alt={stage.label}
                      className="h-12 w-12 rounded-full object-cover border-2 border-white/90"
                    />
                  ) : (
                    <span className="text-sm font-black text-white drop-shadow-xs">
                      {stage.initials}
                    </span>
                  )}

                  <span className="absolute -top-1.5 -left-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-slate-950 text-[11px] font-black text-amber-300 border-2 border-white shadow">
                    {stage.index}
                  </span>

                  {isDone && (
                    <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-amber-400 text-slate-950 border-2 border-white shadow">
                      <Check className="h-3.5 w-3.5 stroke-[3]" />
                    </span>
                  )}
                </button>

                {isDone && (
                  <div className="mt-0.5 flex items-center justify-center gap-0.5">
                    <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500 -mt-0.5" />
                    <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                  </div>
                )}

                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => !stage.isDemo && onSelectStop(stage.id)}
                  onKeyDown={(e) => {
                    if ((e.key === "Enter" || e.key === " ") && !stage.isDemo) {
                      e.preventDefault();
                      onSelectStop(stage.id);
                    }
                  }}
                  className={`absolute top-1/2 -translate-y-1/2 w-38 sm:w-44 rounded-2xl bg-white/95 backdrop-blur-xs border p-2 text-left shadow-md transition hover:scale-[1.02] cursor-pointer ${
                    isSelected
                      ? "border-blue-500 ring-2 ring-blue-500/20"
                      : "border-white"
                  } ${
                    isLeft
                      ? "left-19"
                      : isCenter
                      ? "left-19"
                      : "right-19"
                  }`}
                >
                  <p className="text-[11px] font-extrabold text-slate-900 truncate">
                    {stage.label}
                  </p>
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
            </div>
          );
        })}

        <div
          style={{ top: `${svgHeight - 28}px` }}
          className="absolute left-1/2 -translate-x-1/2 z-10"
        >
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-950/90 px-3 py-1 text-[10px] font-bold text-amber-300 shadow-md border border-white/20">
            <MapPin className="h-3 w-3 text-emerald-400" />
            {isDemo ? "Sample Tour Finish" : "Tour Finish Line 🏆"}
          </span>
        </div>
      </div>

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
                    Menu • {activeMenuStage.label}
                  </h4>
                </div>
                <p className="text-[11px] text-amber-100">
                  Stage #{activeMenuStage.index} • Day {activeMenuStage.day_number} •{" "}
                  {activeMenuStage.time}
                  {activeMenuStage.isDemo ? " (Sample)" : ""}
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
              {!activeMenuStage.isDemo && (
                <button
                  type="button"
                  onClick={() => {
                    const id = activeMenuStage.id;
                    setMenuStageId(null);
                    onSelectStop(id);
                  }}
                  className="flex-1 rounded-2xl bg-slate-950 py-2.5 text-xs font-semibold text-white"
                >
                  View House Card &amp; Directions
                </button>
              )}
              <button
                type="button"
                onClick={() => setMenuStageId(null)}
                className={`${
                  activeMenuStage.isDemo ? "w-full" : "px-4"
                } rounded-2xl border border-slate-200 bg-white py-2.5 text-xs font-semibold text-slate-700`}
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
