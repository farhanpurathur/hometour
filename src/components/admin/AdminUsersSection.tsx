"use client";

import { useRef, useState } from "react";
import * as XLSX from "xlsx";
import {
  Download,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Upload,
  UserPlus,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { parseCoordsFromMapInput } from "@/lib/map-utils";
import type { Car, Profile } from "@/lib/types";

interface AdminUsersSectionProps {
  profiles: Profile[];
  cars: Car[];
  onRefresh: () => void;
}

interface ParsedImportRow {
  username: string;
  display_name: string;
  password: string;
  phone?: string;
  map_link?: string;
}

export function AdminUsersSection({
  profiles,
  cars,
  onRefresh,
}: AdminUsersSectionProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [creating, setCreating] = useState(false);

  const [importRows, setImportRows] = useState<ParsedImportRow[]>([]);
  const [importing, setImporting] = useState(false);

  const [editingUser, setEditingUser] = useState<Profile | null>(null);
  const [editUsername, setEditUsername] = useState("");
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [editCarId, setEditCarId] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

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

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setCreating(true);
    try {
      await callAdminEdge({
        action: "create_user",
        username: username.trim(),
        display_name: displayName.trim() || username.trim(),
        password,
        phone: phone.trim() || null,
      });
      setUsername("");
      setDisplayName("");
      setPassword("");
      setPhone("");
      setFeedback({ type: "ok", text: "Student account created!" });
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
    if (format === "xlsx") {
      XLSX.writeFile(wb, "home-tour-users-template.xlsx");
    } else {
      XLSX.writeFile(wb, "home-tour-users-template.csv", { bookType: "csv" });
    }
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
          const direct = parseCoordsFromMapInput(row.map_link);
          if (direct) {
            return {
              ...row,
              approved_map_url: row.map_link,
              approved_lat: direct.lat,
              approved_lng: direct.lng,
            };
          }
          try {
            const res = await fetch("/api/resolve-map-link", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ url: row.map_link }),
            });
            const data = await res.json();
            if (res.ok) {
              return {
                ...row,
                approved_map_url: (data.resolvedUrl as string) || row.map_link,
                approved_lat: (data.lat as number | null) ?? null,
                approved_lng: (data.lng as number | null) ?? null,
              };
            }
          } catch {
            // Fall through and store raw URL
          }
          return {
            ...row,
            approved_map_url: row.map_link,
            approved_lat: null,
            approved_lng: null,
          };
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

  function openEdit(u: Profile) {
    setEditingUser(u);
    setEditUsername(u.username);
    setEditDisplayName(u.display_name);
    setEditPhone(u.phone || "");
    setEditCarId(u.car_id || "");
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
      setEditingUser(null);
      setFeedback({ type: "ok", text: "User updated!" });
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

      {/* Add Single Student */}
      <form
        onSubmit={handleCreateUser}
        className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3"
      >
        <div className="flex items-center gap-2">
          <UserPlus className="h-4 w-4 text-emerald-600" />
          <h3 className="text-sm font-bold text-slate-900">Add Student</h3>
        </div>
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

      {/* Bulk Import & Template Download */}
      <div className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Bulk Import Students
            </h3>
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => downloadTemplate("xlsx")}
              className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
            >
              <Download className="h-3 w-3" /> .XLSX
            </button>
            <button
              type="button"
              onClick={() => downloadTemplate("csv")}
              className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
            >
              <Download className="h-3 w-3" /> .CSV
            </button>
          </div>
        </div>

        <p className="text-[11px] text-slate-500">
          Download the template, fill in <code>username</code>,{" "}
          <code>display_name</code>, <code>password</code>, optional{" "}
          <code>phone</code>, and optional <code>map_link</code>, then upload
          below.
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
          className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 py-4 text-xs font-semibold text-slate-700 hover:border-indigo-400"
        >
          <Upload className="h-4 w-4 text-indigo-600" />
          Choose Excel (.xlsx) or CSV file
        </button>

        {importRows.length > 0 && (
          <div className="space-y-2 rounded-2xl bg-indigo-50/70 border border-indigo-200 p-3">
            <p className="text-xs font-bold text-indigo-950">
              Ready to import {importRows.length} student(s):
            </p>
            <div className="max-h-36 overflow-y-auto space-y-1 text-[11px] text-indigo-900">
              {importRows.map((r, i) => (
                <div key={i} className="flex justify-between gap-2">
                  <span className="truncate">
                    {r.display_name} (@{r.username})
                  </span>
                  <span className="text-indigo-600 shrink-0">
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
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-2 text-xs font-semibold text-white disabled:opacity-50"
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

      {/* Existing Users List */}
      <div className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-2.5">
        <h3 className="text-sm font-bold text-slate-900">
          Batch Directory ({profiles.length})
        </h3>
        <div className="divide-y divide-slate-100">
          {profiles.map((u) => (
            <div
              key={u.id}
              className="flex items-center justify-between gap-2 py-2.5"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {u.avatar_url ? (
                  <img
                    src={u.avatar_url}
                    alt={u.display_name}
                    className="h-9 w-9 rounded-xl object-cover shrink-0"
                  />
                ) : (
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-200 text-xs font-bold text-slate-700">
                    {u.display_name.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">
                    {u.display_name}{" "}
                    {u.role === "admin" && (
                      <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] text-amber-800">
                        ADMIN
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    @{u.username}
                    {u.phone ? ` • ${u.phone}` : ""}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => openEdit(u)}
                  className="rounded-xl p-2 text-slate-600 hover:bg-slate-100"
                  title="Edit / Reset password"
                >
                  <Pencil className="h-3.5 w-3.5" />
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
          ))}
        </div>
      </div>

      {/* Edit User / Reset Password Modal */}
      {editingUser && (
        <div
          className="fixed inset-0 z-[950] bg-slate-950/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setEditingUser(null)}
        >
          <form
            onSubmit={saveEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 space-y-3 pb-safe"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">
                Edit {editingUser.display_name}
              </h4>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1 text-slate-400"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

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
              {savingEdit ? "Saving..." : "Save Changes"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}