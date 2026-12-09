"use client";

import { useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import {
  Check,
  Download,
  ExternalLink,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  UserPlus,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { buildGoogleMapsViewUrl, parseCoordsFromMapInput } from "@/lib/map-utils";
import type { Car, LocationRequest, Profile, StopHost } from "@/lib/types";

interface AdminUsersLocationsSectionProps {
  currentAdminId: string;
  profiles: Profile[];
  cars: Car[];
  stopHosts: StopHost[];
  locationRequests: LocationRequest[];
  onRefresh: () => void;
}

interface ParsedImportRow {
  username: string;
  display_name: string;
  password: string;
  phone?: string;
  map_link?: string;
}

export function AdminUsersLocationsSection({
  currentAdminId,
  profiles,
  cars,
  stopHosts,
  locationRequests,
  onRefresh,
}: AdminUsersLocationsSectionProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Add Student (+ optional home map link)
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [newUserMapInput, setNewUserMapInput] = useState("");
  const [creating, setCreating] = useState(false);

  // Bulk import toggle & rows
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [importRows, setImportRows] = useState<ParsedImportRow[]>([]);
  const [importing, setImporting] = useState(false);

  // Directory search & location filter
  const [searchQuery, setSearchQuery] = useState("");
  const [pinFilter, setPinFilter] = useState<"all" | "pinned" | "missing">(
    "all"
  );

  // Location queue state
  const [busyReqId, setBusyReqId] = useState<string | null>(null);

  // Edit User + Map Link modal
  const [editingUser, setEditingUser] = useState<Profile | null>(null);
  const [editUsername, setEditUsername] = useState("");
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [editCarId, setEditCarId] = useState("");
  const [editMapInput, setEditMapInput] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const profilesById = useMemo(
    () => Object.fromEntries(profiles.map((p) => [p.id, p])),
    [profiles]
  );

  const carsById = useMemo(
    () => Object.fromEntries(cars.map((c) => [c.id, c])),
    [cars]
  );

  const pendingRequests = useMemo(
    () => locationRequests.filter((r) => r.status === "pending"),
    [locationRequests]
  );

  const pendingUserIds = useMemo(
    () => new Set(pendingRequests.map((r) => r.user_id)),
    [pendingRequests]
  );

  const filteredProfiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return profiles.filter((u) => {
      if (pinFilter === "pinned" && u.approved_lat == null) return false;
      if (pinFilter === "missing" && u.approved_lat != null) return false;
      if (!q) return true;
      return (
        u.display_name.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.phone || "").toLowerCase().includes(q)
      );
    });
  }, [profiles, searchQuery, pinFilter]);

  async function callAdminEdge(payload: Record<string, unknown>) {
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error("Session expired");

    const res = await fetch(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/admin-users`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify(payload),
      }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Admin action failed");
    return data;
  }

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
    mapUrl: string | null,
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

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setCreating(true);
    try {
      const created = await callAdminEdge({
        action: "create_user",
        username: username.trim(),
        display_name: displayName.trim() || username.trim(),
        password,
        phone: phone.trim() || null,
      });

      const createdId = created?.user?.id || created?.id;
      if (newUserMapInput.trim() && createdId) {
        const resolved = await resolveLink(newUserMapInput);
        const supabase = createClient();
        await supabase
          .from("profiles")
          .update({
            approved_map_url: resolved.resolvedUrl,
            approved_lat: resolved.lat,
            approved_lng: resolved.lng,
          })
          .eq("id", createdId);
      }

      setUsername("");
      setDisplayName("");
      setPassword("");
      setPhone("");
      setNewUserMapInput("");
      setFeedback({
        type: "ok",
        text: "Student account & details created!",
      });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to create user",
      });
    } finally {
      setCreating(false);
    }
  }

  function triggerBlobDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function downloadTemplate(format: "xlsx" | "csv") {
    const sample = [
      {
        username: "arjun101",
        display_name: "Arjun Menon",
        password: "pass1234",
        phone: "9876543210",
        map_link: "https://maps.google.com/?q=10.8505,76.2711",
      },
      {
        username: "fathima102",
        display_name: "Fathima Noor",
        password: "pass5678",
        phone: "9876500001",
        map_link: "https://maps.google.com/?q=10.9123,76.3456",
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample, {
      header: ["username", "display_name", "password", "phone", "map_link"],
    });
    ws["!cols"] = [
      { wch: 16 },
      { wch: 22 },
      { wch: 16 },
      { wch: 16 },
      { wch: 42 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Students");

    const filename =
      format === "xlsx"
        ? "home-tour-users-template.xlsx"
        : "home-tour-users-template.csv";

    if (format === "xlsx") {
      const arrayBuf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
      triggerBlobDownload(
        new Blob([arrayBuf], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
        filename
      );
    } else {
      const csvText = XLSX.utils.sheet_to_csv(ws);
      triggerBlobDownload(
        new Blob([`\uFEFF${csvText}`], {
          type: "text/csv;charset=utf-8;",
        }),
        filename
      );
    }

    setFeedback({
      type: "ok",
      text: `Template downloaded (${filename}). Fill student rows and upload below.`,
    });
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setFeedback(null);

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf);
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
      const parsed: ParsedImportRow[] = rawRows
        .map((r) => ({
          username: String(r.username || r.Username || "").trim(),
          display_name: String(
            r.display_name || r.DisplayName || r.name || r.Name || ""
          ).trim(),
          password: String(r.password || r.Password || "").trim(),
          phone: String(r.phone || r.Phone || "").trim() || undefined,
          map_link:
            String(
              r.map_link ||
                r.MapLink ||
                r.map_url ||
                r.MapUrl ||
                r["map link"] ||
                r["Map Link"] ||
                r.google_maps_link ||
                r.GoogleMapsLink ||
                r.location ||
                r.Location ||
                ""
            ).trim() || undefined,
        }))
        .filter((r) => r.username && r.password);

      if (parsed.length === 0) {
        setFeedback({
          type: "err",
          text: "No valid rows found. Use columns: username, display_name, password, phone, map_link.",
        });
        return;
      }
      setImportRows(parsed);
    } catch {
      setFeedback({ type: "err", text: "Could not parse spreadsheet file." });
    }
  }

  async function runBulkImport() {
    if (importRows.length === 0) return;
    setImporting(true);
    setFeedback(null);
    try {
      const preparedUsers = await Promise.all(
        importRows.map(async (row) => {
          if (!row.map_link) return row;
          try {
            const resolved = await resolveLink(row.map_link);
            return {
              ...row,
              approved_map_url: resolved.resolvedUrl,
              approved_lat: resolved.lat,
              approved_lng: resolved.lng,
            };
          } catch {
            return {
              ...row,
              approved_map_url: row.map_link,
              approved_lat: null,
              approved_lng: null,
            };
          }
        })
      );

      const result = await callAdminEdge({
        action: "bulk_import",
        users: preparedUsers,
      });
      const createdCount = (result.created || []).length;
      const failedList = (result.failed || []) as Array<{
        username: string;
        error: string;
      }>;
      setImportRows([]);
      setFeedback({
        type: failedList.length > 0 && createdCount === 0 ? "err" : "ok",
        text: `Imported ${createdCount} student(s).${
          failedList.length > 0
            ? ` Failed (${failedList.length}): ${failedList
                .slice(0, 3)
                .map((f) => `${f.username} (${f.error})`)
                .join(", ")}`
            : ""
        }`,
      });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Bulk import failed",
      });
    } finally {
      setImporting(false);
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

  function openEdit(u: Profile) {
    setEditingUser(u);
    setEditUsername(u.username);
    setEditDisplayName(u.display_name);
    setEditPhone(u.phone || "");
    setEditCarId(u.car_id || "");
    setEditMapInput(
      u.approved_map_url ||
        (u.approved_lat != null && u.approved_lng != null
          ? `${u.approved_lat},${u.approved_lng}`
          : "")
    );
    setEditPassword("");
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setSavingEdit(true);
    setFeedback(null);
    try {
      await callAdminEdge({
        action: "update_user",
        user_id: editingUser.id,
        username: editUsername.trim(),
        display_name: editDisplayName.trim(),
        phone: editPhone.trim() || null,
        car_id: editCarId || null,
        password: editPassword.length >= 6 ? editPassword : undefined,
      });

      const trimmedMap = editMapInput.trim();
      const existingPin =
        editingUser.approved_map_url ||
        (editingUser.approved_lat != null && editingUser.approved_lng != null
          ? `${editingUser.approved_lat},${editingUser.approved_lng}`
          : "");

      if (trimmedMap !== existingPin) {
        const supabase = createClient();
        if (!trimmedMap) {
          await supabase
            .from("profiles")
            .update({
              approved_map_url: null,
              approved_lat: null,
              approved_lng: null,
            })
            .eq("id", editingUser.id);
          await syncUserStopLocation(editingUser.id, null, null, null);
        } else {
          const resolved = await resolveLink(trimmedMap);
          await supabase
            .from("profiles")
            .update({
              approved_map_url: resolved.resolvedUrl,
              approved_lat: resolved.lat,
              approved_lng: resolved.lng,
            })
            .eq("id", editingUser.id);
          await syncUserStopLocation(
            editingUser.id,
            resolved.resolvedUrl,
            resolved.lat,
            resolved.lng
          );
        }
      }

      setEditingUser(null);
      setFeedback({ type: "ok", text: "Student & location updated!" });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Update failed",
      });
    } finally {
      setSavingEdit(false);
    }
  }

  async function deleteUser(u: Profile) {
    if (u.role === "admin") return;
    setFeedback(null);
    try {
      await callAdminEdge({ action: "delete_user", user_id: u.id });
      setFeedback({ type: "ok", text: `Removed @${u.username}` });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Delete failed",
      });
    }
  }

  const pinnedCount = profiles.filter((p) => p.approved_lat != null).length;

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

      {/* Pending Location Approvals Queue (Prominent when > 0) */}
      <div
        className={`rounded-3xl border p-4 shadow-xs space-y-2.5 ${
          pendingRequests.length > 0
            ? "bg-amber-50/70 border-amber-300"
            : "bg-white border-slate-200"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MapPin
              className={`h-4 w-4 ${
                pendingRequests.length > 0
                  ? "text-amber-600"
                  : "text-emerald-600"
              }`}
            />
            <h3 className="text-sm font-bold text-slate-900">
              Pending Location Approvals ({pendingRequests.length})
            </h3>
          </div>
          <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-slate-600 border border-slate-200">
            {pinnedCount}/{profiles.length} Pins Approved
          </span>
        </div>

        {pendingRequests.length === 0 ? (
          <p className="text-xs text-slate-500">
            All caught up — no pending location requests from students.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {pendingRequests.map((req) => {
              const user = profilesById[req.user_id];
              return (
                <div
                  key={req.id}
                  className="rounded-2xl border border-amber-200 bg-white p-3 space-y-2 shadow-2xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {user?.display_name || "Student"} (@{user?.username})
                      </p>
                      <p className="text-[11px] text-slate-600 break-all line-clamp-1">
                        {req.lat && req.lng
                          ? `Coords: ${req.lat.toFixed(5)}, ${req.lng.toFixed(5)}`
                          : req.map_url}
                      </p>
                    </div>
                    <a
                      href={req.map_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 rounded-xl bg-slate-50 border border-slate-200 p-2 text-blue-600 hover:bg-blue-50"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyReqId === req.id}
                      onClick={() => handleApproveRequest(req)}
                      className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white active:scale-95"
                    >
                      <Check className="h-3.5 w-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      disabled={busyReqId === req.id}
                      onClick={() => handleRejectRequest(req)}
                      className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-rose-600 py-2 text-xs font-semibold text-white active:scale-95"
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

      {/* Add Single Student + Optional Home Pin & Toggleable Bulk Upload */}
      <div className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Add Student &amp; Home Pin
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setShowBulkImport((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-semibold border transition ${
              showBulkImport
                ? "bg-indigo-600 text-white border-indigo-600"
                : "bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100"
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {showBulkImport ? "Hide Bulk Upload" : "Bulk Upload & Template"}
          </button>
        </div>

        <form onSubmit={handleCreateUser} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username (e.g. arjun101)"
              className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:bg-white focus:outline-none"
              required
            />
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Full Name (e.g. Arjun Menon)"
              className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:bg-white focus:outline-none"
              required
            />
            <input
              type="text"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Initial Password (6+ chars)"
              className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:bg-white focus:outline-none"
              required
            />
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Phone (optional)"
              className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:bg-white focus:outline-none"
            />
          </div>

          <input
            type="text"
            value={newUserMapInput}
            onChange={(e) => setNewUserMapInput(e.target.value)}
            placeholder="Optional Google Maps Link (maps.app.goo.gl/...) or lat,lng"
            className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs focus:border-blue-500 focus:bg-white focus:outline-none"
          />

          <button
            type="submit"
            disabled={creating}
            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-950 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            {creating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <Plus className="h-4 w-4" /> Create Student Account
              </>
            )}
          </button>
        </form>

        {/* Expandable Bulk Upload & Downloadable Template Drawer */}
        {showBulkImport && (
          <div className="pt-3 mt-1 border-t border-slate-100 space-y-3">
            <div className="rounded-2xl bg-indigo-50/70 border border-indigo-200 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <p className="text-xs font-bold text-indigo-950">
                    1. Download Bulk Upload Template
                  </p>
                  <p className="text-[11px] text-indigo-800/80">
                    Includes sample rows &amp; columns: <code>username</code>,{" "}
                    <code>display_name</code>, <code>password</code> (6+ chars),{" "}
                    optional <code>phone</code>, optional <code>map_link</code>
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => downloadTemplate("xlsx")}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white border border-indigo-200 px-3 py-2 text-xs font-semibold text-indigo-800 shadow-2xs hover:bg-indigo-100/70 transition"
                >
                  <Download className="h-3.5 w-3.5" /> Download .XLSX
                </button>
                <button
                  type="button"
                  onClick={() => downloadTemplate("csv")}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white border border-indigo-200 px-3 py-2 text-xs font-semibold text-indigo-800 shadow-2xs hover:bg-indigo-100/70 transition"
                >
                  <Download className="h-3.5 w-3.5" /> Download .CSV
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-800">
                2. Upload Filled Excel or CSV File
              </p>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={handleFileSelect}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 py-3.5 text-xs font-semibold text-slate-700 hover:border-indigo-400 transition"
              >
                <Upload className="h-4 w-4 text-indigo-600" />
                Choose Excel (.xlsx) or CSV file
              </button>
            </div>

            {importRows.length > 0 && (
              <div className="space-y-2 rounded-2xl bg-emerald-50/70 border border-emerald-200 p-3">
                <p className="text-xs font-bold text-emerald-950">
                  Ready to import {importRows.length} student(s):
                </p>
                <div className="max-h-36 overflow-y-auto space-y-1 text-[11px] text-emerald-900">
                  {importRows.map((r, i) => (
                    <div key={i} className="flex justify-between gap-2">
                      <span className="truncate">
                        {r.display_name} (@{r.username})
                      </span>
                      <span className="text-emerald-700 shrink-0">
                        {r.phone || "—"}
                        {r.map_link ? " • 📍 Pin" : ""}
                      </span>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={runBulkImport}
                  disabled={importing}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {importing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    `Import All ${importRows.length} Users`
                  )}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Unified Batch Directory (Users + Home Location Pins) */}
      <div className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">
            Batch Users &amp; Locations ({filteredProfiles.length}/
            {profiles.length})
          </h3>
          <div className="flex items-center gap-1.5">
            {(
              [
                ["all", "All"],
                ["pinned", "Pinned"],
                ["missing", "No Pin"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setPinFilter(k)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  pinFilter === k
                    ? "bg-slate-950 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by student name, @username, or phone..."
            className="w-full rounded-2xl border border-slate-200 bg-slate-50 pl-9 pr-3.5 py-2 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="divide-y divide-slate-100">
          {filteredProfiles.map((u) => {
            const hasPin = u.approved_lat != null && u.approved_lng != null;
            const isPending = pendingUserIds.has(u.id);
            const car = u.car_id ? carsById[u.car_id] : null;
            const mapViewUrl = hasPin
              ? buildGoogleMapsViewUrl(u.approved_lat!, u.approved_lng!)
              : u.approved_map_url;

            return (
              <div
                key={u.id}
                className="flex items-center justify-between gap-2 py-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {u.avatar_url ? (
                    <img
                      src={u.avatar_url}
                      alt={u.display_name}
                      className="h-10 w-10 rounded-xl object-cover shrink-0 border border-slate-200"
                    />
                  ) : (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-200 text-xs font-bold text-slate-700">
                      {u.display_name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {u.display_name}
                      </p>
                      {u.role === "admin" && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                          ADMIN
                        </span>
                      )}
                      {car && (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white"
                          style={{ backgroundColor: car.color }}
                        >
                          🚗 {car.name}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">
                      @{u.username}
                      {u.phone ? ` • ${u.phone}` : ""}
                    </p>
                    <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                      {hasPin ? (
                        <a
                          href={mapViewUrl || "#"}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100"
                        >
                          <MapPin className="h-2.5 w-2.5" />
                          Pin ({u.approved_lat!.toFixed(3)},{" "}
                          {u.approved_lng!.toFixed(3)})
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openEdit(u)}
                          className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-blue-50 hover:text-blue-700"
                        >
                          <MapPin className="h-2.5 w-2.5" />+ Add Map Pin
                        </button>
                      )}
                      {isPending && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          Pending Review ↑
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEdit(u)}
                    className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
                    title="Edit user, password & home map pin"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Edit</span>
                  </button>
                  {u.role !== "admin" && (
                    <button
                      type="button"
                      onClick={() => deleteUser(u)}
                      className="rounded-xl p-2 text-rose-600 hover:bg-rose-50"
                      title="Delete student"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Unified Edit Student, Password & Map Link Modal */}
      {editingUser && (
        <div
          className="fixed inset-0 z-[950] bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setEditingUser(null)}
        >
          <form
            onSubmit={saveEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 space-y-3 pb-safe max-h-[88dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">
                Edit {editingUser.display_name} &amp; Location
              </h4>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1 text-slate-400"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
                placeholder="Username"
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm"
                required
              />
              <input
                type="text"
                value={editDisplayName}
                onChange={(e) => setEditDisplayName(e.target.value)}
                placeholder="Display Name"
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="tel"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="Phone"
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm"
              />
              <select
                value={editCarId}
                onChange={(e) => setEditCarId(e.target.value)}
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm"
              >
                <option value="">No car assigned</option>
                {cars.map((c) => (
                  <option key={c.id} value={c.id}>
                    🚗 {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-blue-700">
                <MapPin className="h-3.5 w-3.5" /> Home Google Maps Link or
                Coordinates (auto-syncs to stop)
              </label>
              <input
                type="text"
                value={editMapInput}
                onChange={(e) => setEditMapInput(e.target.value)}
                placeholder="https://maps.app.goo.gl/... or 10.8505,76.2711"
                className="w-full rounded-2xl border border-blue-200 bg-blue-50/40 px-3.5 py-2.5 text-xs focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="relative">
              <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
                placeholder="New password (leave blank to keep current)"
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 pl-10 pr-3.5 py-2.5 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={savingEdit}
              className="w-full rounded-2xl bg-slate-950 py-3 text-xs font-semibold text-white disabled:opacity-50"
            >
              {savingEdit ? "Saving..." : "Save Student & Location"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}