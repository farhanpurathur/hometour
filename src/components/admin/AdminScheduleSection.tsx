"use client";

import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Home,
  Link2,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Profile, Stop, StopHost, TripSettings } from "@/lib/types";

interface AdminScheduleSectionProps {
  profiles: Profile[];
  stops: Stop[];
  stopHosts: StopHost[];
  settings: TripSettings;
  onRefresh: () => void;
}

export function AdminScheduleSection({
  profiles,
  stops,
  stopHosts,
  settings,
  onRefresh,
}: AdminScheduleSectionProps) {
  const [batchName, setBatchName] = useState(settings.batch_name);
  const [totalDays, setTotalDays] = useState(settings.total_days);
  const [announcement, setAnnouncement] = useState(settings.announcement || "");
  const [savingSettings, setSavingSettings] = useState(false);

  const [selectedHostIds, setSelectedHostIds] = useState<string[]>([]);
  const [stopTitle, setStopTitle] = useState("");
  const [dayNumber, setDayNumber] = useState(1);
  const [timeLabel, setTimeLabel] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [notes, setNotes] = useState("");
  const [creatingStop, setCreatingStop] = useState(false);

  const [joinTargetStopId, setJoinTargetStopId] = useState("");
  const [joinUserId, setJoinUserId] = useState("");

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
        text: "Select at least 1 student (or 2+ to join their house) or enter a stop title.",
      });
      return;
    }

    setCreatingStop(true);
    try {
      const supabase = createClient();
      const dayStops = orderedStops.filter((s) => s.day_number === dayNumber);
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
      setTimeLabel("");
      setNotes("");
      setFeedback({
        type: "ok",
        text:
          selectedHostIds.length > 1
            ? "Joined house stop created for multiple students!"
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

  async function handleJoinToExistingStop(e: React.FormEvent) {
    e.preventDefault();
    if (!joinTargetStopId || !joinUserId) return;
    setFeedback(null);
    try {
      const supabase = createClient();
      await supabase.from("stop_hosts").delete().eq("user_id", joinUserId);
      const { error } = await supabase.from("stop_hosts").insert({
        stop_id: joinTargetStopId,
        user_id: joinUserId,
      });
      if (error) throw error;
      setJoinUserId("");
      setFeedback({ type: "ok", text: "Student joined to the same house!" });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Join failed",
      });
    }
  }

  async function moveStop(stop: Stop, direction: -1 | 1) {
    const sameDay = orderedStops.filter((s) => s.day_number === stop.day_number);
    const idx = sameDay.findIndex((s) => s.id === stop.id);
    const swapWith = sameDay[idx + direction];
    if (!swapWith) return;

    const supabase = createClient();
    await Promise.all([
      supabase
        .from("stops")
        .update({ sort_order: swapWith.sort_order })
        .eq("id", stop.id),
      supabase
        .from("stops")
        .update({ sort_order: stop.sort_order })
        .eq("id", swapWith.id),
    ]);
    onRefresh();
  }

  async function updateStopField(stopId: string, patch: Partial<Stop>) {
    const supabase = createClient();
    await supabase.from("stops").update(patch).eq("id", stopId);
    onRefresh();
  }

  async function deleteStop(stopId: string) {
    const supabase = createClient();
    await supabase.from("stops").delete().eq("id", stopId);
    onRefresh();
  }

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-medium border ${
            feedback.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          {feedback.text}
        </div>
      )}

      <form
        onSubmit={saveTripSettings}
        className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3"
      >
        <div className="flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-emerald-600" />
          <h3 className="text-sm font-bold text-slate-900">
            Trip Days &amp; Live Announcement
          </h3>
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
          className="w-full rounded-2xl bg-slate-950 py-2.5 text-xs font-semibold text-white"
        >
          {savingSettings ? "Saving..." : "Update Trip Settings"}
        </button>
      </form>

      <form
        onSubmit={handleCreateStop}
        className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3"
      >
        <div className="flex items-center gap-2">
          <Home className="h-4 w-4 text-blue-600" />
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Add House Stop / Join Houses
            </h3>
            <p className="text-[11px] text-slate-500">
              Select 1 student, or tap 2+ students to join their house as one
              stop.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1">
          {(unassignedStudents.length > 0 ? unassignedStudents : profiles).map(
            (u) => {
              const active = selectedHostIds.includes(u.id);
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => toggleHostSelection(u.id)}
                  className={`rounded-full px-3 py-1.5 text-[11px] font-semibold border transition ${
                    active
                      ? "bg-blue-600 text-white border-blue-600"
                      : "bg-slate-50 text-slate-700 border-slate-200"
                  }`}
                >
                  {u.display_name}
                </button>
              );
            }
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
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
          <input
            type="text"
            value={timeLabel}
            onChange={(e) => setTimeLabel(e.target.value)}
            placeholder="Time (e.g. 10:30 AM)"
            className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
          />
          <input
            type="text"
            value={stopTitle}
            onChange={(e) => setStopTitle(e.target.value)}
            placeholder="Optional house label"
            className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
          />
          <input
            type="number"
            min={5}
            max={480}
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(Number(e.target.value))}
            placeholder="Stay (mins)"
            className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
          />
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
                : "Add to Schedule"}
            </>
          )}
        </button>
      </form>

      {orderedStops.length > 0 && (
        <form
          onSubmit={handleJoinToExistingStop}
          className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-2.5"
        >
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Join Student Into Existing House
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              value={joinUserId}
              onChange={(e) => setJoinUserId(e.target.value)}
              className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              required
            >
              <option value="">Pick student to join...</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.display_name} (@{p.username})
                </option>
              ))}
            </select>
            <select
              value={joinTargetStopId}
              onChange={(e) => setJoinTargetStopId(e.target.value)}
              className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              required
            >
              <option value="">Target house stop...</option>
              {orderedStops.map((s, idx) => {
                const hosts = stopHosts
                  .filter((h) => h.stop_id === s.id)
                  .map((h) => profilesById[h.user_id]?.display_name)
                  .filter(Boolean)
                  .join(" & ");
                return (
                  <option key={s.id} value={s.id}>
                    Day {s.day_number} #{idx + 1}: {hosts || s.title || "Stop"}
                  </option>
                );
              })}
            </select>
          </div>
          <button
            type="submit"
            className="w-full rounded-2xl bg-indigo-600 py-2 text-xs font-semibold text-white"
          >
            Join Their House
          </button>
        </form>
      )}

      <div className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3">
        <h3 className="text-sm font-bold text-slate-900">
          Schedule Ordering ({orderedStops.length})
        </h3>
        {orderedStops.length === 0 ? (
          <p className="text-xs text-slate-500">No stops added yet.</p>
        ) : (
          <div className="space-y-2.5">
            {orderedStops.map((stop) => {
              const hosts = stopHosts
                .filter((h) => h.stop_id === stop.id)
                .map((h) => profilesById[h.user_id])
                .filter(Boolean);

              return (
                <div
                  key={stop.id}
                  className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        Day {stop.day_number} •{" "}
                        {hosts.map((h) => h.display_name).join(" & ") ||
                          stop.title ||
                          "House Stop"}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {stop.planned_time_label || "Time unset"} •{" "}
                        {stop.duration_minutes} mins
                        {stop.lat ? " • 📍 Pin ready" : " • No GPS pin"}
                      </p>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveStop(stop, -1)}
                        className="rounded-lg bg-white border border-slate-200 p-1.5 text-slate-600"
                        title="Move up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveStop(stop, 1)}
                        className="rounded-lg bg-white border border-slate-200 p-1.5 text-slate-600"
                        title="Move down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteStop(stop.id)}
                        className="rounded-lg bg-white border border-rose-200 p-1.5 text-rose-600"
                        title="Delete stop"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={stop.day_number}
                      onChange={(e) =>
                        updateStopField(stop.id, {
                          day_number: Number(e.target.value),
                        })
                      }
                      className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold"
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
                    <select
                      value={stop.status}
                      onChange={(e) =>
                        updateStopField(stop.id, {
                          status: e.target.value as Stop["status"],
                        })
                      }
                      className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold"
                    >
                      <option value="upcoming">Upcoming</option>
                      <option value="current">Live Now</option>
                      <option value="completed">Completed</option>
                      <option value="skipped">Skipped</option>
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
