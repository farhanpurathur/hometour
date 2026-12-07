"use client";

import { useMemo, useState } from "react";
import {
  Check,
  ExternalLink,
  Loader2,
  MapPin,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { parseCoordsFromMapInput } from "@/lib/map-utils";
import type { LocationRequest, Profile, StopHost } from "@/lib/types";

interface AdminLocationsSectionProps {
  currentAdminId: string;
  profiles: Profile[];
  stopHosts: StopHost[];
  locationRequests: LocationRequest[];
  onRefresh: () => void;
}

export function AdminLocationsSection({
  currentAdminId,
  profiles,
  stopHosts,
  locationRequests,
  onRefresh,
}: AdminLocationsSectionProps) {
  const [selectedUserId, setSelectedUserId] = useState(
    profiles[0]?.id || ""
  );
  const [mapInput, setMapInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyReqId, setBusyReqId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const profilesById = useMemo(
    () => Object.fromEntries(profiles.map((p) => [p.id, p])),
    [profiles]
  );

  const pendingRequests = useMemo(
    () => locationRequests.filter((r) => r.status === "pending"),
    [locationRequests]
  );

  async function resolveLink(input: string) {
    const direct = parseCoordsFromMapInput(input);
    if (direct) {
      return { resolvedUrl: input.trim(), lat: direct.lat, lng: direct.lng };
    }
    const res = await fetch("/api/resolve-map-link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: input.trim() }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Invalid Google Maps link");
    return {
      resolvedUrl: (data.resolvedUrl as string) || input.trim(),
      lat: (data.lat as number | null) ?? null,
      lng: (data.lng as number | null) ?? null,
    };
  }

  async function syncUserStopLocation(
    userId: string,
    mapUrl: string,
    lat: number | null,
    lng: number | null
  ) {
    const supabase = createClient();
    const hostEntry = stopHosts.find((h) => h.user_id === userId);
    if (hostEntry) {
      await supabase
        .from("stops")
        .update({ map_url: mapUrl, lat, lng })
        .eq("id", hostEntry.stop_id);
    }
  }

  async function handleApproveRequest(req: LocationRequest) {
    setBusyReqId(req.id);
    setFeedback(null);
    try {
      let lat = req.lat;
      let lng = req.lng;
      let mapUrl = req.map_url;

      if (lat == null || lng == null) {
        const resolved = await resolveLink(req.map_url);
        mapUrl = resolved.resolvedUrl;
        lat = resolved.lat;
        lng = resolved.lng;
      }

      const supabase = createClient();
      const { error: pErr } = await supabase
        .from("profiles")
        .update({
          approved_map_url: mapUrl,
          approved_lat: lat,
          approved_lng: lng,
        })
        .eq("id", req.user_id);
      if (pErr) throw pErr;

      const { error: rErr } = await supabase
        .from("location_requests")
        .update({
          status: "approved",
          lat,
          lng,
          map_url: mapUrl,
          reviewed_by: currentAdminId,
          reviewed_at: new Date().toISOString(),
        })
        .eq("id", req.id);
      if (rErr) throw rErr;

      await syncUserStopLocation(req.user_id, mapUrl, lat, lng);
      setFeedback({
        type: "ok",
        text: `Approved location for ${
          profilesById[req.user_id]?.display_name || "student"
        }!`,
      });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to approve",
      });
    } finally {
      setBusyReqId(null);
    }
  }

  async function handleRejectRequest(req: LocationRequest) {
    setBusyReqId(req.id);
    setFeedback(null);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("location_requests")
        .update({
          status: "rejected",
          admin_note: "Please verify and re-submit your Google Maps pin.",
          reviewed_by: currentAdminId,
          reviewed_at: new Date().toISOString(),
        })
        .eq("id", req.id);
      if (error) throw error;
      setFeedback({ type: "ok", text: "Location request rejected." });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to reject",
      });
    } finally {
      setBusyReqId(null);
    }
  }

  async function handleDirectAssign(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedUserId || !mapInput.trim()) return;
    setSaving(true);
    setFeedback(null);
    try {
      const resolved = await resolveLink(mapInput);
      const supabase = createClient();
      const { error } = await supabase
        .from("profiles")
        .update({
          approved_map_url: resolved.resolvedUrl,
          approved_lat: resolved.lat,
          approved_lng: resolved.lng,
        })
        .eq("id", selectedUserId);
      if (error) throw error;

      await syncUserStopLocation(
        selectedUserId,
        resolved.resolvedUrl,
        resolved.lat,
        resolved.lng
      );

      setMapInput("");
      setFeedback({
        type: "ok",
        text: `Saved map link for ${
          profilesById[selectedUserId]?.display_name || "student"
        }${
          resolved.lat
            ? ` (${resolved.lat.toFixed(4)}, ${resolved.lng?.toFixed(4)})`
            : ""
        }`,
      });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Could not save map link",
      });
    } finally {
      setSaving(false);
    }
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

      <div className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
            Location Approval Queue ({pendingRequests.length})
          </h3>
        </div>

        {pendingRequests.length === 0 ? (
          <p className="text-xs text-slate-500">
            No pending location requests right now.
          </p>
        ) : (
          <div className="space-y-2.5">
            {pendingRequests.map((req) => {
              const user = profilesById[req.user_id];
              return (
                <div
                  key={req.id}
                  className="rounded-2xl border border-amber-200 bg-amber-50/60 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        {user?.display_name || "Student"} (@{user?.username})
                      </p>
                      <p className="text-[11px] text-slate-600 break-all">
                        {req.lat && req.lng
                          ? `Coords: ${req.lat.toFixed(5)}, ${req.lng.toFixed(5)}`
                          : req.map_url}
                      </p>
                    </div>
                    <a
                      href={req.map_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 rounded-xl bg-white border border-slate-200 p-2 text-blue-600"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyReqId === req.id}
                      onClick={() => handleApproveRequest(req)}
                      className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white"
                    >
                      <Check className="h-3.5 w-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      disabled={busyReqId === req.id}
                      onClick={() => handleRejectRequest(req)}
                      className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-rose-600 py-2 text-xs font-semibold text-white"
                    >
                      <X className="h-3.5 w-3.5" /> Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <form
        onSubmit={handleDirectAssign}
        className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3"
      >
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-blue-600" />
          <h3 className="text-sm font-bold text-slate-900">
            Assign Map Link to Student
          </h3>
        </div>
        <select
          value={selectedUserId}
          onChange={(e) => setSelectedUserId(e.target.value)}
          className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm"
        >
          {profiles.map((u) => (
            <option key={u.id} value={u.id}>
              {u.display_name} (@{u.username}){" "}
              {u.approved_lat ? "✓ Has Pin" : "• No Pin"}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={mapInput}
          onChange={(e) => setMapInput(e.target.value)}
          placeholder="Google Maps URL (maps.app.goo.gl/...) or lat,lng"
          className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm"
          required
        />
        <button
          type="submit"
          disabled={saving}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-950 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
        >
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            "Save & Sync to Student Stop"
          )}
        </button>
      </form>
    </div>
  );
}
