"use client";

import { useMemo, useState } from "react";
import { Loader2, Plus, Trash2, Utensils } from "lucide-react";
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
} from "@/lib/types";

interface AdminMenuSectionProps {
  profiles: Profile[];
  stops: Stop[];
  stopHosts: StopHost[];
  menuItems: MenuItem[];
  onRefresh: () => void;
}

export function AdminMenuSection({
  profiles,
  stops,
  stopHosts,
  menuItems,
  onRefresh,
}: AdminMenuSectionProps) {
  const orderedStops = useMemo(
    () =>
      stops
        .slice()
        .sort((a, b) =>
          a.day_number !== b.day_number
            ? a.day_number - b.day_number
            : a.sort_order - b.sort_order
        ),
    [stops]
  );

  const [selectedStopId, setSelectedStopId] = useState(
    orderedStops[0]?.id || ""
  );
  const [foodName, setFoodName] = useState("");
  const [foodType, setFoodType] = useState<FoodType>("lunch");
  const [dietary, setDietary] = useState<DietaryType>("veg");
  const [iconKey, setIconKey] = useState("biryani");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const profilesById = useMemo(
    () => Object.fromEntries(profiles.map((p) => [p.id, p])),
    [profiles]
  );

  const activeStopId =
    orderedStops.some((s) => s.id === selectedStopId)
      ? selectedStopId
      : orderedStops[0]?.id || "";

  const stopMenu = useMemo(
    () =>
      menuItems
        .filter((m) => m.stop_id === activeStopId)
        .sort((a, b) => a.sort_order - b.sort_order),
    [menuItems, activeStopId]
  );

  function stopLabel(s: Stop) {
    const hosts = stopHosts
      .filter((h) => h.stop_id === s.id)
      .map((h) => profilesById[h.user_id]?.display_name)
      .filter(Boolean)
      .join(" & ");
    return `Day ${s.day_number} • ${hosts || s.title || "Stop"}`;
  }

  async function handleAddMenuItem(e: React.FormEvent) {
    e.preventDefault();
    if (!activeStopId || !foodName.trim()) return;
    setError(null);
    setAdding(true);

    try {
      const supabase = createClient();
      const { error: insErr } = await supabase.from("menu_items").insert({
        stop_id: activeStopId,
        name: foodName.trim(),
        food_type: foodType,
        dietary,
        icon_key: iconKey,
        sort_order: stopMenu.length + 1,
      });
      if (insErr) throw insErr;
      setFoodName("");
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add menu item");
    } finally {
      setAdding(false);
    }
  }

  async function handleDeleteItem(id: string) {
    const supabase = createClient();
    await supabase.from("menu_items").delete().eq("id", id);
    onRefresh();
  }

  if (orderedStops.length === 0) {
    return (
      <div className="rounded-3xl bg-white border border-slate-200 p-6 text-center text-xs text-slate-500">
        Create at least one house stop in the Schedule tab before adding food
        menu items.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleAddMenuItem}
        className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3"
      >
        <div className="flex items-center gap-2">
          <Utensils className="h-4 w-4 text-amber-600" />
          <h3 className="text-sm font-bold text-slate-900">
            Add Food &amp; Icons to House Menu
          </h3>
        </div>

        <select
          value={activeStopId}
          onChange={(e) => setSelectedStopId(e.target.value)}
          className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold"
        >
          {orderedStops.map((s) => (
            <option key={s.id} value={s.id}>
              {stopLabel(s)}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={foodName}
          onChange={(e) => setFoodName(e.target.value)}
          placeholder="Dish name (e.g. Thalassery Biryani, Sulaimani Tea)"
          className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm"
          required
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
          <div className="grid grid-cols-7 gap-1.5 max-h-36 overflow-y-auto p-1 rounded-2xl bg-slate-50 border border-slate-100">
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

        {error && (
          <p className="text-xs font-medium text-rose-600">{error}</p>
        )}

        <button
          type="submit"
          disabled={adding}
          className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-950 py-2.5 text-xs font-semibold text-white"
        >
          {adding ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <>
              <Plus className="h-4 w-4" /> Add Dish to Menu
            </>
          )}
        </button>
      </form>

      <div className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-2.5">
        <h3 className="text-sm font-bold text-slate-900">
          Current Dishes ({stopMenu.length})
        </h3>
        {stopMenu.length === 0 ? (
          <p className="text-xs text-slate-500">
            No menu items added for this house yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {stopMenu.map((item) => {
              const icon = getFoodIcon(item.icon_key);
              const diet = DIETARY_LABELS[item.dietary];
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 py-2"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="text-2xl">{icon.emoji}</span>
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        {item.name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {FOOD_TYPE_LABELS[item.food_type]} • {diet.label}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteItem(item.id)}
                    className="rounded-xl p-2 text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
