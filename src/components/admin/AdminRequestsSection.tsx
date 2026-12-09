"use client";

import { useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Inbox,
  Loader2,
  MapPin,
  X,
  XCircle,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  buildGoogleMapsViewUrl,
  parseCoordsFromMapInput,
} from "@/lib/map-utils";
import type { LocationRequest, Profile, StopHost } from "@/lib/types";

interface AdminRequestsSectionProps {
  currentAdminId: string;
  profiles: Profile[];
  stopHosts: StopHost[];
  locationRequests: LocationRequest[];
  onRefresh: () => void;
}

type RequestFilter = "pending" | "approved" | "rejected" | "all";

export function AdminRequestsSection({
  currentAdminId,
  profiles,
  stopHosts,
  locationRequests,
  onRefresh,
}: AdminRequestsSectionProps) {
  const [filter, setFilter] = useState<RequestFilter>("pending");
  const [busyReqId, setBusyReqId] = useState<string | null>(null);
  const [rejectNotes, setRejectNotes] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const profilesById = useMemo(
    () => Object.fromEntries(profiles.map((p) => [p.id, p])),
    [profiles]
  );

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const r of locationRequests) {
      if (r.status === "pending") pending += 1;
      else if (r.status === "approved") approved += 1;
      else if (r.status === "rejected") rejected += 1;
    }
    return { pending, approved, rejected, all: locationRequests.length };
  }, [locationRequests]);

  const visibleRequests = useMemo(() => {
    const sorted = locationRequests
      .slice()
      .sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    if (filter === "all") return sorted;
    return sorted.filter((r) => r.status === filter);
  }, [locationRequests, filter]);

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

  async function handleAccept(req: LocationRequest) {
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
          admin_note: null,
          reviewed_by: currentAdminId,
          reviewed_at: new Date().toISOString(),
        })
        .eq("id", req.id);
      if (rErr) throw rErr;

      const hostEntries = stopHosts.filter((h) => h.user_id === req.user_id);
      if (hostEntries.length > 0) {
        await supabase
          .from("stops")
          .update({ map_url: mapUrl, lat, lng })
          .in(
            "id",
            hostEntries.map((h) => h.stop_id)
          );
      }

      setFeedback({
        type: "ok",
        text: `Accepted location update for ${
          profilesById[req.user_id]?.display_name || "student"
        }!`,
      });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to accept request",
      });
    } finally {
      setBusyReqId(null);
    }
  }

  async function handleReject(req: LocationRequest) {
    setBusyReqId(req.id);
    setFeedback(null);
    try {
      const supabase = createClient();
      const customNote = (rejectNotes[req.id] || "").trim();
      const { error } = await supabase
        .from("location_requests")
        .update({
          status: "rejected",
          admin_note:
            customNote ||
            "Please verify and re-submit your Google Maps pin.",
          reviewed_by: currentAdminId,
          reviewed_at: new Date().toISOString(),
        })
        .eq("id", req.id);
      if (error) throw error;

      setRejectNotes((prev) => {
        const next = { ...prev };
        delete next[req.id];
        return next;
      });
      setFeedback({
        type: "ok",
        text: `Rejected request from ${
          profilesById[req.user_id]?.display_name || "student"
        }.`,
      });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to reject request",
      });
    } finally {
      setBusyReqId(null);
    }
  }

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-medium border flex items-center justify-between gap-2 ${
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

      {/* Header & Status Filter Strip */}
      <div className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Inbox className="h-4 w-4 text-amber-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Location Update Requests
              </h3>
              <p className="text-[11px] text-slate-500">
                Review student home location changes and accept or reject them
              </p>
            </div>
          </div>
          {counts.pending > 0 && (
            <span className="rounded-full bg-rose-100 border border-rose-200 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
              {counts.pending} Pending Review
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              ["pending", `Pending (${counts.pending})`],
              ["approved", `Accepted (${counts.approved})`],
              ["rejected", `Rejected (${counts.rejected})`],
              ["all", `All (${counts.all})`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                filter === k
                  ? "bg-slate-950 text-white shadow-2xs"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Request Cards */}
      {visibleRequests.length === 0 ? (
        <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center space-y-2">
          <CheckCircle2 className="h-8 w-8 text-emerald-500 mx-auto" />
          <p className="text-sm font-bold text-slate-800">
            {filter === "pending"
              ? "No pending location requests"
              : "No requests in this view"}
          </p>
          <p className="text-xs text-slate-500">
            When a student requests a location update from their Profile tab, it
            appears right here for you to accept or reject.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {visibleRequests.map((req) => {
            const student = profilesById[req.user_id];
            const isBusy = busyReqId === req.id;
            const reqViewUrl =
              req.lat != null && req.lng != null
                ? buildGoogleMapsViewUrl(req.lat, req.lng)
                : req.map_url;
            const hasCurrentPin =
              student?.approved_lat != null && student?.approved_lng != null;

            return (
              <div
                key={req.id}
                className={`rounded-3xl border bg-white p-4 shadow-xs space-y-3 ${
                  req.status === "pending"
                    ? "border-amber-300 ring-1 ring-amber-200/70"
                    : req.status === "approved"
                    ? "border-emerald-200"
                    : "border-rose-200"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {student?.avatar_url ? (
                      <img
                        src={student.avatar_url}
                        alt={student.display_name}
                        className="h-10 w-10 rounded-xl object-cover shrink-0 border border-slate-200"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-200 text-xs font-bold text-slate-700">
                        {(student?.display_name || "ST")
                          .slice(0, 2)
                          .toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {student?.display_name || "Student"}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        @{student?.username || "unknown"} •{" "}
                        {new Date(req.created_at).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                      req.status === "pending"
                        ? "bg-amber-100 text-amber-800"
                        : req.status === "approved"
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-rose-100 text-rose-800"
                    }`}
                  >
                    {req.status === "pending" && <Clock className="h-3 w-3" />}
                    {req.status === "approved" && (
                      <CheckCircle2 className="h-3 w-3" />
                    )}
                    {req.status === "rejected" && (
                      <XCircle className="h-3 w-3" />
                    )}
                    {req.status === "approved" ? "Accepted" : req.status}
                  </span>
                </div>

                {/* Requested Location vs Current Pin */}
                <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3 space-y-1.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-blue-700 flex items-center gap-1">
                        <MapPin className="h-3 w-3" /> Requested New Pin
                      </p>
                      <p className="text-[11px] font-semibold text-slate-800 mt-0.5 break-all line-clamp-2">
                        {req.lat != null && req.lng != null
                          ? `${req.lat.toFixed(5)}, ${req.lng.toFixed(5)}`
                          : req.map_url}
                      </p>
                    </div>
                    <a
                      href={reqViewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-white border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-blue-600 hover:bg-blue-50"
                    >
                      View Map <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>

                  {hasCurrentPin && (
                    <p className="text-[10px] text-slate-500 pt-1 border-t border-slate-200/70">
                      Current approved pin:{" "}
                      <span className="font-semibold text-slate-700">
                        {student!.approved_lat!.toFixed(5)},{" "}
                        {student!.approved_lng!.toFixed(5)}
                      </span>
                    </p>
                  )}

                  {req.status === "rejected" && req.admin_note && (
                    <p className="text-[11px] text-rose-700 pt-1 border-t border-rose-200/60">
                      Note: {req.admin_note}
                    </p>
                  )}
                </div>

                {req.status === "pending" && (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={rejectNotes[req.id] || ""}
                      onChange={(e) =>
                        setRejectNotes((prev) => ({
                          ...prev,
                          [req.id]: e.target.value,
                        }))
                      }
                      placeholder="Optional rejection reason (if rejecting)..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-800 focus:border-rose-400 focus:bg-white focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleAccept(req)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 py-2 text-xs font-bold text-white shadow-2xs active:scale-95 disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <>
                            <Check className="h-3.5 w-3.5" /> Accept
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleReject(req)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 py-2 text-xs font-bold text-white shadow-2xs active:scale-95 disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <>
                            <X className="h-3.5 w-3.5" /> Reject
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}