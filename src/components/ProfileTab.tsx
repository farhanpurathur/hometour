"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Camera,
  CheckCircle2,
  Clock,
  Crosshair,
  ExternalLink,
  KeyRound,
  Loader2,
  LogOut,
  MapPin,
  XCircle,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  compressImageToLimit,
  deleteFromCloudinary,
  uploadToCloudinary,
} from "@/lib/cloudinary-client";
import { buildGoogleMapsViewUrl, parseCoordsFromMapInput } from "@/lib/map-utils";
import type { Car, LocationRequest, Profile } from "@/lib/types";

const MAX_AVATAR_BYTES = 1024 * 1024;

interface ProfileTabProps {
  currentUser: Profile;
  cars: Car[];
  myLocationRequests: LocationRequest[];
  onRefresh: () => void;
}

export function ProfileTab({
  currentUser,
  cars,
  myLocationRequests,
  onRefresh,
}: ProfileTabProps) {
  const router = useRouter();
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const [displayName, setDisplayName] = useState(currentUser.display_name);
  const [phone, setPhone] = useState(currentUser.phone || "");
  const [savingProfile, setSavingProfile] = useState(false);

  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [mapInput, setMapInput] = useState("");
  const [submittingLoc, setSubmittingLoc] = useState(false);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const myCar = useMemo(
    () => cars.find((c) => c.id === currentUser.car_id) || null,
    [cars, currentUser.car_id]
  );

  const latestRequest = myLocationRequests[0] || null;

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setFeedback(null);
    setUploadingAvatar(true);

    try {
      const compressed = await compressImageToLimit(file, 950 * 1024, 900);
      if (compressed.size > MAX_AVATAR_BYTES) {
        throw new Error(
          "Image is still larger than 1 MB after compression. Please choose a smaller photo."
        );
      }

      const uploaded = await uploadToCloudinary(compressed, "avatars", "image");
      const supabase = createClient();

      if (currentUser.avatar_public_id) {
        await deleteFromCloudinary(currentUser.avatar_public_id, "image");
      }

      const { error } = await supabase
        .from("profiles")
        .update({
          avatar_url: uploaded.url,
          avatar_public_id: uploaded.publicId,
        })
        .eq("id", currentUser.id);

      if (error) throw error;
      setFeedback({ type: "ok", text: "Profile photo updated (under 1 MB)!" });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Avatar upload failed",
      });
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!displayName.trim()) return;

    setSavingProfile(true);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("profiles")
        .update({
          display_name: displayName.trim(),
          phone: phone.trim() || null,
        })
        .eq("id", currentUser.id);

      if (error) throw error;
      setFeedback({ type: "ok", text: "Profile details saved!" });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to save profile",
      });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSubmitLocation(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const trimmed = mapInput.trim();
    if (!trimmed) return;

    setSubmittingLoc(true);
    try {
      let resolvedUrl = trimmed;
      let coords = parseCoordsFromMapInput(trimmed);

      if (!coords) {
        const res = await fetch("/api/resolve-map-link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: trimmed }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Invalid Google Maps link");
        }
        resolvedUrl = data.resolvedUrl || trimmed;
        if (typeof data.lat === "number" && typeof data.lng === "number") {
          coords = { lat: data.lat, lng: data.lng };
        }
      }

      const supabase = createClient();
      const { error } = await supabase.from("location_requests").insert({
        user_id: currentUser.id,
        map_url: resolvedUrl,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        status: "pending",
      });

      if (error) throw error;
      setMapInput("");
      setFeedback({
        type: "ok",
        text: "Home location submitted! It will go live once Admin approves it.",
      });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to submit link",
      });
    } finally {
      setSubmittingLoc(false);
    }
  }

  function fillWithCurrentGps() {
    setFeedback(null);
    if (!("geolocation" in navigator)) {
      setFeedback({ type: "err", text: "GPS not available on this device." });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const url = buildGoogleMapsViewUrl(
          pos.coords.latitude,
          pos.coords.longitude
        );
        setMapInput(url);
      },
      (err) => setFeedback({ type: "err", text: err.message }),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (newPassword.length < 6) {
      setFeedback({
        type: "err",
        text: "New password must be at least 6 characters.",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ type: "err", text: "Passwords do not match." });
      return;
    }

    setSavingPassword(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (error) throw error;
      setNewPassword("");
      setConfirmPassword("");
      setFeedback({ type: "ok", text: "Password updated successfully!" });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to update password",
      });
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="space-y-4 pb-6">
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

      <div className="rounded-3xl bg-white border border-slate-200 p-5 shadow-xs flex items-center gap-4">
        <div className="relative shrink-0">
          {currentUser.avatar_url ? (
            <img
              src={currentUser.avatar_url}
              alt={currentUser.display_name}
              className="h-20 w-20 rounded-3xl object-cover border border-slate-200"
            />
          ) : (
            <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-slate-900 text-white text-xl font-bold">
              {currentUser.display_name.slice(0, 2).toUpperCase()}
            </div>
          )}

          <input
            ref={avatarInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleAvatarChange}
          />
          <button
            type="button"
            disabled={uploadingAvatar}
            onClick={() => avatarInputRef.current?.click()}
            className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full bg-emerald-600 text-white shadow-md border-2 border-white"
            aria-label="Upload profile photo"
          >
            {uploadingAvatar ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Camera className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-base font-bold text-slate-900 truncate">
              {currentUser.display_name}
            </h2>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                currentUser.role === "admin"
                  ? "bg-amber-100 text-amber-800"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {currentUser.role}
            </span>
          </div>
          <p className="text-xs text-slate-500">@{currentUser.username}</p>
          <p className="text-[11px] text-slate-400 mt-1">
            Profile photo limit: max 1 MB (auto-optimized)
          </p>
          {myCar && (
            <span
              className="mt-1.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
              style={{ backgroundColor: myCar.color }}
            >
              🚗 {myCar.name}
              {myCar.head_user_id === currentUser.id ? " (Car Head)" : ""}
            </span>
          )}
        </div>
      </div>

      <div className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900">
              My Home Location Link
            </h3>
          </div>
          {currentUser.approved_map_url && (
            <a
              href={currentUser.approved_map_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600"
            >
              View Approved <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>

        <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3 text-xs space-y-1">
          <p className="font-semibold text-slate-700">
            Current Approved Pin:{" "}
            {currentUser.approved_lat && currentUser.approved_lng
              ? `${currentUser.approved_lat.toFixed(5)}, ${currentUser.approved_lng.toFixed(5)}`
              : currentUser.approved_map_url
              ? "Link saved"
              : "Not set yet"}
          </p>
          {latestRequest && (
            <div className="flex items-center gap-1.5 pt-1">
              {latestRequest.status === "pending" && (
                <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                  <Clock className="h-3.5 w-3.5" /> Latest request pending Admin
                  approval
                </span>
              )}
              {latestRequest.status === "approved" && (
                <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Latest request
                  approved
                </span>
              )}
              {latestRequest.status === "rejected" && (
                <span className="inline-flex items-center gap-1 text-rose-600 font-medium">
                  <XCircle className="h-3.5 w-3.5" /> Rejected
                  {latestRequest.admin_note
                    ? `: ${latestRequest.admin_note}`
                    : ""}
                </span>
              )}
            </div>
          )}
        </div>

        <form onSubmit={handleSubmitLocation} className="space-y-2.5">
          <input
            type="text"
            value={mapInput}
            onChange={(e) => setMapInput(e.target.value)}
            placeholder="Paste Google Maps link (maps.app.goo.gl/...) or lat,lng"
            className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
            required
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={fillWithCurrentGps}
              className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Crosshair className="h-3.5 w-3.5 text-emerald-600" />
              Use Current GPS
            </button>
            <button
              type="submit"
              disabled={submittingLoc}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-blue-600 py-2.5 text-xs font-semibold text-white shadow-xs disabled:opacity-50"
            >
              {submittingLoc ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                "Request Location Update"
              )}
            </button>
          </div>
          <p className="text-[11px] text-slate-400">
            Your map pin updates only after Admin approves the new link.
          </p>
        </form>
      </div>

      <form
        onSubmit={handleSaveProfile}
        className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3"
      >
        <h3 className="text-sm font-bold text-slate-900">Personal Info</h3>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">
            Display Name
          </label>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none"
            required
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500">
            Phone Number (optional)
          </label>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 ..."
            className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={savingProfile}
          className="w-full rounded-2xl bg-slate-950 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
        >
          {savingProfile ? "Saving..." : "Save Details"}
        </button>
      </form>

      <form
        onSubmit={handleChangePassword}
        className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3"
      >
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-slate-600" />
          <h3 className="text-sm font-bold text-slate-900">Change Password</h3>
        </div>
        <input
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          placeholder="New password (min 6 characters)"
          className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none"
        />
        <input
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          placeholder="Confirm new password"
          className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none"
        />
        <button
          type="submit"
          disabled={savingPassword}
          className="w-full rounded-2xl bg-slate-800 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
        >
          {savingPassword ? "Updating..." : "Update Password"}
        </button>
      </form>

      <button
        type="button"
        onClick={handleLogout}
        className="flex w-full items-center justify-center gap-2 rounded-3xl border border-rose-200 bg-rose-50 py-3.5 text-sm font-semibold text-rose-700 hover:bg-rose-100 transition"
      >
        <LogOut className="h-4 w-4" />
        Sign Out
      </button>
    </div>
  );
}
