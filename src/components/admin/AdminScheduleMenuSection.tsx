"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Reorder, useDragControls } from "framer-motion";
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Home,
  Link2,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  Trash2,
  UserPlus,
  Utensils,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  DIETARY_LABELS,
  FOOD_ICONS,
  FOOD_TYPE_LABELS,
  getFoodIcon,
} from "@/lib/food-icons";
import type {
  DietaryType,
  FoodType,
  MenuItem,
  Profile,
  Stop,
  StopHost,
  TripSettings,
} from "@/lib/types";
import { TimePicker12h } from "./TimePicker12h";

interface AdminScheduleMenuSectionProps {
  profiles: Profile[];
  stops: Stop[];
  stopHosts: StopHost[];
  menuItems: MenuItem[];
  settings: TripSettings;
  isMaximized: boolean;
  onToggleMaximize: () => void;
  onRefresh: () => void;
}

interface DraggableStopCardProps {
  stop: Stop;
  dayIndex: number;
  profiles: Profile[];
  profilesById: Record<string, Profile>;
  stopHosts: StopHost[];
  menuItems: MenuItem[];
  totalDays: number;
  onMoveStep: (stop: Stop, dir: -1 | 1) => void;
  onDragFinished: () => void;
  onUpdateStop: (stopId: string, patch: Partial<Stop>) => Promise<void>;
  onDeleteStop: (stopId: string) => Promise<void>;
  onAddHostToStop: (stopId: string, userId: string) => Promise<void>;
  onRemoveHostFromStop: (stopId: string, userId: string) => Promise<void>;
  onOpenDishModal: (stopId: string) => void;
  onDeleteDish: (dishId: string) => Promise<void>;
}

function DraggableStopCard({
  stop,
  dayIndex,
  profiles,
  profilesById,
  stopHosts,
  menuItems,
  totalDays,
  onMoveStep,
  onDragFinished,
  onUpdateStop,
  onDeleteStop,
  onAddHostToStop,
  onRemoveHostFromStop,
  onOpenDishModal,
  onDeleteDish,
}: DraggableStopCardProps) {
  const dragControls = useDragControls();
  const [joinUserId, setJoinUserId] = useState("");
  const [showJoinPicker, setShowJoinPicker] = useState(false);

  const hosts = useMemo(
    () =>
      stopHosts
        .filter((h) => h.stop_id === stop.id)
        .map((h) => profilesById[h.user_id])
        .filter(Boolean),
    [stopHosts, stop.id, profilesById]
  );

  const hostIdSet = useMemo(() => new Set(hosts.map((h) => h.id)), [hosts]);
  const stopMenu = useMemo(
    () =>
      menuItems
        .filter((m) => m.stop_id === stop.id)
        .sort((a, b) => a.sort_order - b.sort_order),
    [menuItems, stop.id]
  );

  const availableToJoin = useMemo(
    () => profiles.filter((p) => !hostIdSet.has(p.id)),
    [profiles, hostIdSet]
  );

  return (
    <Reorder.Item
      value={stop}
      dragListener={false}
      dragControls={dragControls}
      onDragEnd={onDragFinished}
      className="rounded-3xl border border-slate-200 bg-white p-3.5 shadow-xs space-y-3 select-none"
    >
      {/* Top Drag Handle + Stop Identity + Quick Controls */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <button
            type="button"
            onPointerDown={(e) => dragControls.start(e)}
            style={{ touchAction: "none" }}
            className="mt-0.5 flex h-8 w-7 shrink-0 cursor-grab active:cursor-grabbing items-center justify-center rounded-xl bg-slate-100 text-slate-500 hover:bg-indigo-50 hover:text-indigo-600"
            title="Drag to reorder"
            aria-label="Drag stop to reorder"
          >
            <GripVertical className="h-4 w-4" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-slate-950 px-1.5 text-[10px] font-black text-amber-300">
                #{dayIndex + 1}
              </span>
              <p className="text-xs font-extrabold text-slate-900 truncate">
                {hosts.map((h) => h.display_name).join(" & ") ||
                  stop.title ||
                  "House Stop"}
              </p>
              {stop.lat ? (
                <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[9px] font-bold text-emerald-700">
                  📍 Pin Ready
                </span>
              ) : (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-semibold text-slate-500">
                  No Pin
                </span>
              )}
            </div>
            {stop.title && hosts.length > 0 && (
              <p className="text-[11px] font-medium text-slate-500 truncate mt-0.5">
                🏠 {stop.title}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onMoveStep(stop, -1)}
            className="rounded-lg bg-slate-50 border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
            title="Move up"
          >
            <ArrowUp className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => onMoveStep(stop, 1)}
            className="rounded-lg bg-slate-50 border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
            title="Move down"
          >
            <ArrowDown className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => onDeleteStop(stop.id)}
            className="rounded-lg bg-rose-50 border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-100"
            title="Delete stop"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Inline Time (Hr:Min AM/PM), Day, Status & Duration Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
        <div className="sm:col-span-5">
          <TimePicker12h
            compact
            value={stop.planned_time_label || ""}
            onChange={(formatted) =>
              onUpdateStop(stop.id, {
                planned_time_label: formatted || null,
              })
            }
          />
        </div>

        <div className="grid grid-cols-3 gap-1.5 sm:col-span-7">
          <select
            value={stop.day_number}
            onChange={(e) =>
              onUpdateStop(stop.id, { day_number: Number(e.target.value) })
            }
            className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-bold text-slate-800"
          >
            {Array.from({ length: Math.max(totalDays, 3) }, (_, i) => i + 1).map(
              (d) => (
                <option key={d} value={d}>
                  Day {d}
                </option>
              )
            )}
          </select>

          <select
            value={stop.status}
            onChange={(e) =>
              onUpdateStop(stop.id, {
                status: e.target.value as Stop["status"],
              })
            }
            className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-bold text-slate-800"
          >
            <option value="upcoming">Upcoming</option>
            <option value="current">Live Now</option>
            <option value="completed">Done</option>
            <option value="skipped">Skipped</option>
          </select>

          <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 px-2 py-1">
            <input
              type="number"
              min={5}
              max={480}
              defaultValue={stop.duration_minutes}
              onBlur={(e) => {
                const mins = Math.max(5, Number(e.target.value) || 45);
                if (mins !== stop.duration_minutes) {
                  onUpdateStop(stop.id, { duration_minutes: mins });
                }
              }}
              className="w-full bg-transparent text-[11px] font-bold text-slate-800 focus:outline-none"
            />
            <span className="text-[9px] font-semibold text-slate-500">m</span>
          </div>
        </div>
      </div>

      {/* Inline Joined Houses (Co-Hosts) */}
      <div className="rounded-2xl bg-slate-50/80 border border-slate-100 p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-indigo-700">
              <Link2 className="h-3 w-3" /> Hosts ({hosts.length}):
            </span>
            {hosts.map((h) => (
              <span
                key={h.id}
                className="inline-flex items-center gap-1 rounded-full bg-white border border-slate-200 pl-2 pr-1 py-0.5 text-[11px] font-semibold text-slate-800"
              >
                {h.display_name}
                <button
                  type="button"
                  onClick={() => onRemoveHostFromStop(stop.id, h.id)}
                  className="rounded-full p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  title="Unlink host from this stop"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowJoinPicker((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full bg-indigo-100 hover:bg-indigo-200 px-2.5 py-0.5 text-[10px] font-bold text-indigo-800 transition"
          >
            <UserPlus className="h-3 w-3" />
            Join Student
          </button>
        </div>

        {showJoinPicker && (
          <div className="flex items-center gap-1.5 pt-1">
            <select
              value={joinUserId}
              onChange={(e) => setJoinUserId(e.target.value)}
              className="flex-1 rounded-xl border border-indigo-200 bg-white px-2.5 py-1.5 text-[11px] font-medium"
            >
              <option value="">Select student to join into this house...</option>
              {availableToJoin.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.display_name} (@{p.username})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!joinUserId}
              onClick={async () => {
                if (!joinUserId) return;
                await onAddHostToStop(stop.id, joinUserId);
                setJoinUserId("");
                setShowJoinPicker(false);
              }}
              className="rounded-xl bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-40"
            >
              Join
            </button>
          </div>
        )}
      </div>

      {/* Inline Dish Menu Section */}
      <div className="rounded-2xl bg-amber-50/50 border border-amber-200/60 p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-amber-800">
            <Utensils className="h-3 w-3" /> Menu ({stopMenu.length})
          </span>
          <button
            type="button"
            onClick={() => onOpenDishModal(stop.id)}
            className="inline-flex items-center gap-1 rounded-full bg-amber-500 hover:bg-amber-600 px-2.5 py-1 text-[10px] font-bold text-white shadow-2xs active:scale-95 transition"
          >
            <Plus className="h-3 w-3" /> Add Dish
          </button>
        </div>

        {stopMenu.length === 0 ? (
          <p className="text-[11px] text-amber-800/70">
            No food items yet — tap &ldquo;+ Add Dish&rdquo; to attach menu &amp; icons.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {stopMenu.map((dish) => {
              const icon = getFoodIcon(dish.icon_key);
              const diet = DIETARY_LABELS[dish.dietary];
              return (
                <div
                  key={dish.id}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white border border-amber-200/80 pl-2 pr-1 py-1 shadow-2xs"
                >
                  <span className="text-sm leading-none">{icon.emoji}</span>
                  <span className="text-[11px] font-bold text-slate-800">
                    {dish.name}
                  </span>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${diet.dotClass}`}
                    title={diet.label}
                  />
                  <button
                    type="button"
                    onClick={() => onDeleteDish(dish.id)}
                    className="rounded-full p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Delete dish"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Reorder.Item>
  );
}

export function AdminScheduleMenuSection({
  profiles,
  stops,
  stopHosts,
  menuItems,
  settings,
  isMaximized,
  onToggleMaximize,
  onRefresh,
}: AdminScheduleMenuSectionProps) {
  // Collapsible Trip Settings
  const [showSettings, setShowSettings] = useState(false);
  const [batchName, setBatchName] = useState(settings.batch_name);
  const [totalDays, setTotalDays] = useState(settings.total_days);
  const [announcement, setAnnouncement] = useState(settings.announcement || "");
  const [savingSettings, setSavingSettings] = useState(false);

  // Collapsible Create Stop (+ Join Houses)
  const [showCreateStop, setShowCreateStop] = useState(false);
  const [selectedHostIds, setSelectedHostIds] = useState<string[]>([]);
  const [stopTitle, setStopTitle] = useState("");
  const [dayNumber, setDayNumber] = useState(1);
  const [timeLabel, setTimeLabel] = useState("09:00 AM");
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [notes, setNotes] = useState("");
  const [creatingStop, setCreatingStop] = useState(false);

  // Day filter in Schedule Board
  const [boardDayFilter, setBoardDayFilter] = useState<number | "all">("all");

  // Optimistic local stops list for buttery 60fps Drag & Drop
  const [localStops, setLocalStops] = useState<Stop[]>(stops);
  const draggingRef = useRef(false);
  useEffect(() => {
    if (!draggingRef.current) {
      setLocalStops(stops);
    }
  }, [stops]);

  // Inline / Modal Dish Builder pre-bound to clicked stop
  const [dishTargetStopId, setDishTargetStopId] = useState<string | null>(null);
  const [foodName, setFoodName] = useState("");
  const [foodType, setFoodType] = useState<FoodType>("lunch");
  const [dietary, setDietary] = useState<DietaryType>("veg");
  const [iconKey, setIconKey] = useState("biryani");
  const [addingDish, setAddingDish] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const profilesById = useMemo(
    () => Object.fromEntries(profiles.map((p) => [p.id, p])),
    [profiles]
  );

  const assignedHostUserIds = useMemo(
    () => new Set(stopHosts.map((h) => h.user_id)),
    [stopHosts]
  );

  const unassignedStudents = useMemo(
    () => profiles.filter((p) => !assignedHostUserIds.has(p.id)),
    [profiles, assignedHostUserIds]
  );

  const dayNumbersList = useMemo(() => {
    const maxStopDay = localStops.reduce((m, s) => Math.max(m, s.day_number), 1);
    const total = Math.max(settings.total_days || 1, maxStopDay);
    return Array.from({ length: total }, (_, i) => i + 1);
  }, [localStops, settings.total_days]);

  const orderedByDay = useMemo(() => {
    const daysToShow =
      boardDayFilter === "all" ? dayNumbersList : [boardDayFilter];
    return daysToShow.map((d) => ({
      day: d,
      items: localStops
        .filter((s) => s.day_number === d)
        .slice()
        .sort((a, b) => a.sort_order - b.sort_order),
    }));
  }, [localStops, dayNumbersList, boardDayFilter]);

  function toggleHostSelection(id: string) {
    setSelectedHostIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function saveTripSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setFeedback(null);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("trip_settings")
        .update({
          batch_name: batchName.trim() || "Home Tour",
          total_days: Math.max(1, Math.min(30, totalDays)),
          announcement: announcement.trim() || null,
        })
        .eq("id", 1);
      if (error) throw error;
      setFeedback({ type: "ok", text: "Trip settings updated!" });
      setShowSettings(false);
      onRefresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to save settings",
      });
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleCreateStop(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (selectedHostIds.length === 0 && !stopTitle.trim()) {
      setFeedback({
        type: "err",
        text: "Select at least 1 student (or 2+ to join their house) or enter a stop label.",
      });
      return;
    }

    setCreatingStop(true);
    try {
      const supabase = createClient();
      const dayStops = localStops.filter((s) => s.day_number === dayNumber);
      const nextOrder =
        dayStops.reduce((m, s) => Math.max(m, s.sort_order), 0) + 1;

      const hostWithCoords = selectedHostIds
        .map((id) => profilesById[id])
        .find((p) => p?.approved_lat != null && p?.approved_lng != null);

      const { data: createdStop, error: sErr } = await supabase
        .from("stops")
        .insert({
          title: stopTitle.trim() || null,
          day_number: dayNumber,
          sort_order: nextOrder,
          map_url: hostWithCoords?.approved_map_url ?? null,
          lat: hostWithCoords?.approved_lat ?? null,
          lng: hostWithCoords?.approved_lng ?? null,
          planned_time_label: timeLabel.trim() || null,
          duration_minutes: durationMinutes || 45,
          notes: notes.trim() || null,
        })
        .select("*")
        .single();

      if (sErr || !createdStop) throw sErr;

      if (selectedHostIds.length > 0) {
        await supabase
          .from("stop_hosts")
          .delete()
          .in("user_id", selectedHostIds);

        const { error: hErr } = await supabase.from("stop_hosts").insert(
          selectedHostIds.map((uid) => ({
            stop_id: createdStop.id,
            user_id: uid,
          }))
        );
        if (hErr) throw hErr;
      }

      setSelectedHostIds([]);
      setStopTitle("");
      setNotes("");
      setShowCreateStop(false);
      setFeedback({
        type: "ok",
        text:
          selectedHostIds.length > 1
            ? "Joined house stop added to schedule!"
            : "House stop added to schedule!",
      });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to create stop",
      });
    } finally {
      setCreatingStop(false);
    }
  }

  function handleDayReorder(day: number, reorderedDayStops: Stop[]) {
    draggingRef.current = true;
    const withUpdatedOrder = reorderedDayStops.map((s, index) => ({
      ...s,
      sort_order: index + 1,
    }));
    setLocalStops((prev) => {
      const others = prev.filter((s) => s.day_number !== day);
      return [...others, ...withUpdatedOrder];
    });
  }

  async function persistDayOrder(day: number) {
    draggingRef.current = false;
    const dayStops = localStops
      .filter((s) => s.day_number === day)
      .slice()
      .sort((a, b) => a.sort_order - b.sort_order);

    const supabase = createClient();
    await Promise.all(
      dayStops.map((st, idx) =>
        supabase
          .from("stops")
          .update({ sort_order: idx + 1 })
          .eq("id", st.id)
      )
    );
    onRefresh();
  }

  async function moveStopStep(stop: Stop, direction: -1 | 1) {
    const sameDay = localStops
      .filter((s) => s.day_number === stop.day_number)
      .slice()
      .sort((a, b) => a.sort_order - b.sort_order);
    const idx = sameDay.findIndex((s) => s.id === stop.id);
    const swapIdx = idx + direction;
    if (swapIdx < 0 || swapIdx >= sameDay.length) return;

    const reordered = sameDay.slice();
    const [item] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, item);

    handleDayReorder(stop.day_number, reordered);
    draggingRef.current = false;

    const supabase = createClient();
    await Promise.all(
      reordered.map((st, orderIdx) =>
        supabase
          .from("stops")
          .update({ sort_order: orderIdx + 1 })
          .eq("id", st.id)
      )
    );
    onRefresh();
  }

  async function updateStopField(stopId: string, patch: Partial<Stop>) {
    setLocalStops((prev) =>
      prev.map((s) => (s.id === stopId ? { ...s, ...patch } : s))
    );
    const supabase = createClient();
    await supabase.from("stops").update(patch).eq("id", stopId);
    onRefresh();
  }

  async function deleteStop(stopId: string) {
    const supabase = createClient();
    await supabase.from("stops").delete().eq("id", stopId);
    onRefresh();
  }

  async function addHostToStop(stopId: string, userId: string) {
    const supabase = createClient();
    await supabase.from("stop_hosts").delete().eq("user_id", userId);
    await supabase
      .from("stop_hosts")
      .insert({ stop_id: stopId, user_id: userId });

    // If the stop doesn't have GPS coords yet and the newly joined user does, sync coords
    const targetStop = localStops.find((s) => s.id === stopId);
    const hostProf = profilesById[userId];
    if (
      targetStop &&
      targetStop.lat == null &&
      hostProf?.approved_lat != null &&
      hostProf?.approved_lng != null
    ) {
      await supabase
        .from("stops")
        .update({
          lat: hostProf.approved_lat,
          lng: hostProf.approved_lng,
          map_url: hostProf.approved_map_url,
        })
        .eq("id", stopId);
    }

    setFeedback({ type: "ok", text: "Student joined into house stop!" });
    onRefresh();
  }

  async function removeHostFromStop(stopId: string, userId: string) {
    const supabase = createClient();
    await supabase
      .from("stop_hosts")
      .delete()
      .eq("stop_id", stopId)
      .eq("user_id", userId);
    onRefresh();
  }

  async function handleAddDish(e: React.FormEvent) {
    e.preventDefault();
    if (!dishTargetStopId || !foodName.trim()) return;
    setAddingDish(true);
    try {
      const stopDishes = menuItems.filter((m) => m.stop_id === dishTargetStopId);
      const supabase = createClient();
      const { error } = await supabase.from("menu_items").insert({
        stop_id: dishTargetStopId,
        name: foodName.trim(),
        food_type: foodType,
        dietary,
        icon_key: iconKey,
        sort_order: stopDishes.length + 1,
      });
      if (error) throw error;
      setFoodName("");
      setDishTargetStopId(null);
      setFeedback({ type: "ok", text: "Dish added to house menu!" });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to add dish",
      });
    } finally {
      setAddingDish(false);
    }
  }

  async function deleteDish(dishId: string) {
    const supabase = createClient();
    await supabase.from("menu_items").delete().eq("id", dishId);
    onRefresh();
  }

  const dishStopLabel = useMemo(() => {
    if (!dishTargetStopId) return "";
    const st = localStops.find((s) => s.id === dishTargetStopId);
    if (!st) return "";
    const hostNames = stopHosts
      .filter((h) => h.stop_id === st.id)
      .map((h) => profilesById[h.user_id]?.display_name)
      .filter(Boolean)
      .join(" & ");
    return `Day ${st.day_number} • ${hostNames || st.title || "House"}`;
  }, [dishTargetStopId, localStops, stopHosts, profilesById]);

  return (
    <div className="space-y-3.5">
      {feedback && (
        <div
          className={`rounded-2xl px-4 py-2.5 text-xs font-medium border flex items-center justify-between gap-2 ${
            feedback.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Top Action Strip: Maximize Workspace + Trip Settings + Add House Stop */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setShowCreateStop((v) => !v);
            setShowSettings(false);
          }}
          className={`inline-flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-bold shadow-xs transition ${
            showCreateStop
              ? "bg-blue-700 text-white"
              : "bg-blue-600 text-white hover:bg-blue-700"
          }`}
        >
          <Plus className="h-3.5 w-3.5" />
          Add / Join House Stop
        </button>

        <button
          type="button"
          onClick={() => {
            setShowSettings((v) => !v);
            setShowCreateStop(false);
          }}
          className={`inline-flex items-center gap-1.5 rounded-2xl border px-3 py-2 text-xs font-semibold transition ${
            showSettings
              ? "bg-slate-950 text-white border-slate-950"
              : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
          }`}
        >
          <CalendarDays className="h-3.5 w-3.5 text-emerald-600" />
          Trip &amp; Days ({settings.total_days}d)
          {showSettings ? (
            <ChevronUp className="h-3 w-3" />
          ) : (
            <ChevronDown className="h-3 w-3" />
          )}
        </button>

        <button
          type="button"
          onClick={onToggleMaximize}
          className={`ml-auto inline-flex items-center gap-1.5 rounded-2xl border px-3 py-2 text-xs font-semibold transition ${
            isMaximized
              ? "bg-indigo-600 text-white border-indigo-600"
              : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
          }`}
          title="Maximize schedule workspace width"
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
      </div>

      {/* Collapsible Trip Settings & Announcement */}
      {showSettings && (
        <form
          onSubmit={saveTripSettings}
          className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Trip Days &amp; Live Announcement
            </h3>
            <button
              type="button"
              onClick={() => setShowSettings(false)}
              className="text-slate-400 p-1"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              value={batchName}
              onChange={(e) => setBatchName(e.target.value)}
              placeholder="Batch Title"
              className="col-span-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />
            <input
              type="number"
              min={1}
              max={30}
              value={totalDays}
              onChange={(e) => setTotalDays(Number(e.target.value))}
              placeholder="Days"
              className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />
          </div>
          <input
            type="text"
            value={announcement}
            onChange={(e) => setAnnouncement(e.target.value)}
            placeholder="Live trip announcement banner (optional)"
            className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={savingSettings}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-2xl bg-slate-950 py-2.5 text-xs font-semibold text-white"
          >
            <Check className="h-3.5 w-3.5" />
            {savingSettings ? "Saving..." : "Save Trip Settings"}
          </button>
        </form>
      )}

      {/* Collapsible Add House Stop / Join Houses Card with Hr/Min/AM-PM Picker */}
      {showCreateStop && (
        <form
          onSubmit={handleCreateStop}
          className="rounded-3xl bg-white border-2 border-blue-200 p-4 shadow-sm space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <Home className="h-4 w-4 text-blue-600" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Add House Stop / Join Houses
                </h3>
                <p className="text-[11px] text-slate-500">
                  Tap 1 student, or tap 2+ students to join their house as one
                  stop.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowCreateStop(false)}
              className="text-slate-400 p-1"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1 rounded-2xl bg-slate-50 border border-slate-100">
            {(unassignedStudents.length > 0
              ? unassignedStudents
              : profiles
            ).map((u) => {
              const active = selectedHostIds.includes(u.id);
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => toggleHostSelection(u.id)}
                  className={`rounded-full px-3 py-1.5 text-[11px] font-semibold border transition ${
                    active
                      ? "bg-blue-600 text-white border-blue-600 shadow-2xs"
                      : "bg-white text-slate-700 border-slate-200"
                  }`}
                >
                  {u.display_name}
                  {u.approved_lat ? " 📍" : ""}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              value={dayNumber}
              onChange={(e) => setDayNumber(Number(e.target.value))}
              className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
            >
              {Array.from(
                { length: Math.max(settings.total_days, 3) },
                (_, i) => i + 1
              ).map((d) => (
                <option key={d} value={d}>
                  Day {d}
                </option>
              ))}
            </select>

            <TimePicker12h value={timeLabel} onChange={setTimeLabel} />

            <input
              type="text"
              value={stopTitle}
              onChange={(e) => setStopTitle(e.target.value)}
              placeholder="House label (optional)"
              className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            />
            <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="text-[11px] font-semibold text-slate-500">
                Stay:
              </span>
              <input
                type="number"
                min={5}
                max={480}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full bg-transparent text-xs font-bold text-slate-800 focus:outline-none"
              />
              <span className="text-[11px] text-slate-500">mins</span>
            </div>
          </div>

          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes (parking, landmark, etc.)"
            className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
          />

          <button
            type="submit"
            disabled={creatingStop}
            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 py-2.5 text-xs font-semibold text-white"
          >
            {creatingStop ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <Plus className="h-4 w-4" />
                {selectedHostIds.length > 1
                  ? `Create Joined House (${selectedHostIds.length} Hosts)`
                  : "Add to Drag & Drop Schedule"}
              </>
            )}
          </button>
        </form>
      )}

      {/* Day Filter Chips for Schedule & Menu Board */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
          <button
            type="button"
            onClick={() => setBoardDayFilter("all")}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold transition ${
              boardDayFilter === "all"
                ? "bg-slate-950 text-white"
                : "bg-white text-slate-600 border border-slate-200"
            }`}
          >
            All Days ({localStops.length})
          </button>
          {dayNumbersList.map((d) => {
            const count = localStops.filter((s) => s.day_number === d).length;
            return (
              <button
                key={d}
                type="button"
                onClick={() => setBoardDayFilter(d)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold transition ${
                  boardDayFilter === d
                    ? "bg-emerald-600 text-white"
                    : "bg-white text-slate-600 border border-slate-200"
                }`}
              >
                Day {d} ({count})
              </button>
            );
          })}
        </div>
        <span className="text-[11px] font-medium text-slate-500">
          Drag <GripVertical className="inline h-3.5 w-3.5" /> handle to
          reorder
        </span>
      </div>

      {/* Drag & Drop Schedule + Inline Join + Inline Menu Groups */}
      <div
        className={`grid gap-4 ${
          isMaximized && boardDayFilter === "all" && orderedByDay.length > 1
            ? "grid-cols-1 lg:grid-cols-2"
            : "grid-cols-1"
        }`}
      >
        {orderedByDay.map(({ day, items }) => (
          <div
            key={day}
            className="rounded-3xl bg-slate-100/80 border border-slate-200/80 p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between px-1">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-950 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wide text-white">
                Day {day}
              </span>
              <span className="text-[11px] font-semibold text-slate-500">
                {items.length} house{items.length === 1 ? "" : "s"}
              </span>
            </div>

            {items.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-6 text-center text-xs text-slate-500">
                No stops in Day {day} yet.
              </div>
            ) : (
              <Reorder.Group
                axis="y"
                values={items}
                onReorder={(newItems) => handleDayReorder(day, newItems)}
                className="space-y-2.5"
              >
                {items.map((stop, idx) => (
                  <DraggableStopCard
                    key={stop.id}
                    stop={stop}
                    dayIndex={idx}
                    profiles={profiles}
                    profilesById={profilesById}
                    stopHosts={stopHosts}
                    menuItems={menuItems}
                    totalDays={dayNumbersList.length}
                    onMoveStep={moveStopStep}
                    onDragFinished={() => persistDayOrder(day)}
                    onUpdateStop={updateStopField}
                    onDeleteStop={deleteStop}
                    onAddHostToStop={addHostToStop}
                    onRemoveHostFromStop={removeHostFromStop}
                    onOpenDishModal={(sid) => setDishTargetStopId(sid)}
                    onDeleteDish={deleteDish}
                  />
                ))}
              </Reorder.Group>
            )}
          </div>
        ))}
      </div>

      {/* Add Dish Modal Pre-Bound to Selected House Stop */}
      {dishTargetStopId && (
        <div
          className="fixed inset-0 z-[1000] bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setDishTargetStopId(null)}
        >
          <form
            onSubmit={handleAddDish}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 space-y-3 pb-safe max-h-[88dvh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <Utensils className="h-4 w-4 text-amber-600" />
                  <h4 className="text-sm font-bold text-slate-900">
                    Add Dish to Menu
                  </h4>
                </div>
                <p className="text-[11px] font-medium text-amber-700 mt-0.5">
                  {dishStopLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDishTargetStopId(null)}
                className="p-1 text-slate-400"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <input
              type="text"
              value={foodName}
              onChange={(e) => setFoodName(e.target.value)}
              placeholder="Dish name (e.g. Thalassery Biryani, Sulaimani Tea)"
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-amber-500 focus:bg-white focus:outline-none"
              required
              autoFocus
            />

            <div className="grid grid-cols-2 gap-2">
              <select
                value={foodType}
                onChange={(e) => setFoodType(e.target.value as FoodType)}
                className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
              >
                {Object.entries(FOOD_TYPE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>

              <select
                value={dietary}
                onChange={(e) => setDietary(e.target.value as DietaryType)}
                className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
              >
                {Object.entries(DIETARY_LABELS).map(([k, d]) => (
                  <option key={k} value={k}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Pick Food Icon ({getFoodIcon(iconKey).label})
              </p>
              <div className="grid grid-cols-7 gap-1.5 max-h-40 overflow-y-auto p-1.5 rounded-2xl bg-slate-50 border border-slate-100">
                {FOOD_ICONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setIconKey(opt.key);
                      setFoodType(opt.defaultType);
                    }}
                    title={opt.label}
                    className={`flex h-10 items-center justify-center rounded-xl text-xl transition ${
                      iconKey === opt.key
                        ? "bg-amber-500/20 ring-2 ring-amber-500 scale-105"
                        : "bg-white hover:bg-slate-100"
                    }`}
                  >
                    {opt.emoji}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={addingDish}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-950 py-3 text-xs font-semibold text-white"
            >
              {addingDish ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <Plus className="h-4 w-4" /> Add Dish to House Menu
                </>
              )}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
