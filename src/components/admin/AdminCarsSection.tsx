"use client";

import { useState } from "react";
import {
  Car as CarIcon,
  ExternalLink,
  Loader2,
  MapPin,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { buildGoogleMapsViewUrl } from "@/lib/map-utils";
import type { Car, CarLocation, Profile } from "@/lib/types";

const CAR_COLORS = [
  "#2563eb",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#ec4899",
  "#06b6d4",
  "#0f172a",
];

interface AdminCarsSectionProps {
  profiles: Profile[];
  cars: Car[];
  carLocations: Record<string, CarLocation>;
  onRefresh: () => void;
}

export function AdminCarsSection({
  profiles,
  cars,
  carLocations,
  onRefresh,
}: AdminCarsSectionProps) {
  const [name, setName] = useState("");
  const [plateNumber, setPlateNumber] = useState("");
  const [color, setColor] = useState(CAR_COLORS[0]);
  const [headUserId, setHeadUserId] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreateCar(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const supabase = createClient();
      const { data: car, error: cErr } = await supabase
        .from("cars")
        .insert({
          name: name.trim(),
          plate_number: plateNumber.trim() || null,
          color,
          head_user_id: headUserId || null,
        })
        .select("*")
        .single();
      if (cErr || !car) throw cErr;

      if (headUserId) {
        await supabase
          .from("profiles")
          .update({ car_id: car.id })
          .eq("id", headUserId);
      }

      setName("");
      setPlateNumber("");
      setHeadUserId("");
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create car");
    } finally {
      setCreating(false);
    }
  }

  async function updateCarHead(carId: string, newHeadId: string) {
    const supabase = createClient();
    await supabase
      .from("cars")
      .update({ head_user_id: newHeadId || null })
      .eq("id", carId);
    if (newHeadId) {
      await supabase
        .from("profiles")
        .update({ car_id: carId })
        .eq("id", newHeadId);
    }
    onRefresh();
  }

  async function updateCarColor(carId: string, newColor: string) {
    const supabase = createClient();
    await supabase.from("cars").update({ color: newColor }).eq("id", carId);
    onRefresh();
  }

  async function toggleMemberInCar(userId: string, carId: string, inCar: boolean) {
    const supabase = createClient();
    await supabase
      .from("profiles")
      .update({ car_id: inCar ? null : carId })
      .eq("id", userId);
    onRefresh();
  }

  async function deleteCar(carId: string) {
    const supabase = createClient();
    await supabase.from("cars").delete().eq("id", carId);
    onRefresh();
  }

  async function removeCarPinnedLocation(carId: string) {
    const supabase = createClient();
    await supabase
      .from("car_locations")
      .update({
        lat: null,
        lng: null,
        heading: null,
        speed: null,
        accuracy: null,
        is_tracking: false,
        updated_at: new Date().toISOString(),
      })
      .eq("car_id", carId);
    onRefresh();
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleCreateCar}
        className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3"
      >
        <div className="flex items-center gap-2">
          <CarIcon className="h-4 w-4 text-blue-600" />
          <h3 className="text-sm font-bold text-slate-900">
            Create Car Group &amp; Assign Head
          </h3>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Car name (e.g. Car 1 - Innova)"
            className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
            required
          />
          <input
            type="text"
            value={plateNumber}
            onChange={(e) => setPlateNumber(e.target.value)}
            placeholder="Plate No. (optional)"
            className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
          />
        </div>

        <select
          value={headUserId}
          onChange={(e) => setHeadUserId(e.target.value)}
          className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold"
        >
          <option value="">Select Car Head (shares live GPS)...</option>
          {profiles.map((u) => (
            <option key={u.id} value={u.id}>
              {u.display_name} (@{u.username})
            </option>
          ))}
        </select>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-slate-500">
            Pin color:
          </span>
          {CAR_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              aria-label={`Select car color ${c}`}
              className={`h-6 w-6 rounded-full border-2 transition ${
                color === c ? "border-slate-950 scale-110 ring-2 ring-slate-300" : "border-white"
              }`}
              style={{ backgroundColor: c }}
            />
          ))}
        </div>

        {error && <p className="text-xs text-rose-600">{error}</p>}

        <button
          type="submit"
          disabled={creating}
          className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-950 py-2.5 text-xs font-semibold text-white"
        >
          {creating ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <>
              <Plus className="h-4 w-4" /> Create Car Group
            </>
          )}
        </button>
      </form>

      {/* Car Groups List */}
      <div className="space-y-3">
        {cars.map((car) => {
          const loc = carLocations[car.id];
          const members = profiles.filter((p) => p.car_id === car.id);
          return (
            <div
              key={car.id}
              className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-white font-bold text-xs"
                    style={{ backgroundColor: car.color }}
                  >
                    🚗
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {car.name}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {car.plate_number || "No plate"} •{" "}
                      {loc?.is_tracking && loc?.lat != null
                        ? "🟢 GPS Live"
                        : loc?.lat != null
                        ? "📍 Last Pin Saved"
                        : "⚪ Offline — Head taps Share GPS on Home"}
                    </p>
                    {loc?.lat != null && loc?.lng != null && (
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <a
                          href={buildGoogleMapsViewUrl(loc.lat, loc.lng)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-600 hover:underline"
                        >
                          <MapPin className="h-2.5 w-2.5" />
                          {loc.lat.toFixed(4)}, {loc.lng.toFixed(4)}
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => removeCarPinnedLocation(car.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          <Trash2 className="h-2.5 w-2.5" /> Remove Pin
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => deleteCar(car.id)}
                  className="rounded-xl p-2 text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 mr-1">
                  Color:
                </span>
                {CAR_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => updateCarColor(car.id, c)}
                    aria-label={`Set ${car.name} color to ${c}`}
                    className={`h-5 w-5 rounded-full border-2 transition ${
                      car.color === c
                        ? "border-slate-950 scale-110 ring-2 ring-slate-300"
                        : "border-white opacity-80 hover:opacity-100"
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> Car
                  Head (Live GPS Broadcaster)
                </label>
                <select
                  value={car.head_user_id || ""}
                  onChange={(e) => updateCarHead(car.id, e.target.value)}
                  className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
                >
                  <option value="">Unassigned</option>
                  {profiles.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.display_name} (@{u.username})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-semibold text-slate-600">
                  Passengers in {car.name} ({members.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {profiles.map((u) => {
                    const inThisCar = u.car_id === car.id;
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() =>
                          toggleMemberInCar(u.id, car.id, inThisCar)
                        }
                        className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border transition ${
                          inThisCar
                            ? "bg-slate-950 text-white border-slate-950"
                            : "bg-slate-50 text-slate-600 border-slate-200"
                        }`}
                      >
                        {u.display_name}
                        {car.head_user_id === u.id ? " ★" : ""}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}