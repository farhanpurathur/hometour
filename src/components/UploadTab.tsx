"use client";

import { useMemo, useRef, useState } from "react";
import { Camera, CheckCircle2, Loader2, Trash2, Upload, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  compressImageToLimit,
  deleteFromCloudinary,
  uploadToCloudinary,
} from "@/lib/cloudinary-client";
import type { PhotoItem, Profile, StopHost } from "@/lib/types";

interface UploadTabProps {
  currentUser: Profile;
  profiles: Profile[];
  stopHosts: StopHost[];
  photos: PhotoItem[];
  onRefresh: () => void;
}

export function UploadTab({
  currentUser,
  profiles,
  stopHosts,
  photos,
  onRefresh,
}: UploadTabProps) {
  const [targetValue, setTargetValue] = useState<string>("general");
  const [caption, setCaption] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [filterKey, setFilterKey] = useState<string>("all");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<PhotoItem | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const profilesById = useMemo(
    () => Object.fromEntries(profiles.map((p) => [p.id, p])),
    [profiles]
  );

  const studentsList = useMemo(
    () =>
      profiles
        .slice()
        .sort((a, b) => a.display_name.localeCompare(b.display_name)),
    [profiles]
  );

  const filteredPhotos = useMemo(() => {
    if (filterKey === "all") return photos;
    if (filterKey === "general")
      return photos.filter((p) => p.category === "general");
    return photos.filter((p) => p.target_user_id === filterKey);
  }, [photos, filterKey]);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);

    if (selectedFiles.length === 0) {
      setError("Please select at least one photo to upload.");
      return;
    }

    setUploading(true);
    try {
      const supabase = createClient();
      const isGeneral = targetValue === "general";
      const targetUserId = isGeneral ? null : targetValue;
      const linkedStop = targetUserId
        ? stopHosts.find((h) => h.user_id === targetUserId)?.stop_id ?? null
        : null;

      let count = 0;
      for (const file of selectedFiles) {
        const compressed = await compressImageToLimit(file, 2 * 1024 * 1024);
        const uploaded = await uploadToCloudinary(compressed, "photos", "image");
        const { error: insErr } = await supabase.from("photos").insert({
          uploader_id: currentUser.id,
          category: isGeneral ? "general" : "house",
          target_user_id: targetUserId,
          stop_id: linkedStop,
          cloudinary_url: uploaded.url,
          cloudinary_public_id: uploaded.publicId,
          caption: caption.trim() || null,
        });
        if (insErr) throw insErr;
        count += 1;
      }

      setSelectedFiles([]);
      setCaption("");
      setStatusMsg(
        `Uploaded ${count} photo${count > 1 ? "s" : ""} to Cloudinary!`
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function handleDeletePhoto(photo: PhotoItem) {
    const supabase = createClient();
    await deleteFromCloudinary(photo.cloudinary_public_id, "image");
    await supabase.from("photos").delete().eq("id", photo.id);
    setLightboxPhoto(null);
    onRefresh();
  }

  return (
    <div className="space-y-4 pb-6">
      <form
        onSubmit={handleUpload}
        className="rounded-3xl bg-white border border-slate-200 p-4 shadow-xs space-y-3.5"
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
            <Camera className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Upload Tour Photos
            </h2>
            <p className="text-[11px] text-slate-500">
              Tag General moments or a student&apos;s house (shows on Home map too!)
            </p>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Select Category / House
          </label>
          <select
            value={targetValue}
            onChange={(e) => setTargetValue(e.target.value)}
            className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
          >
            <option value="general">🌟 General (Car / Group Moments)</option>
            {studentsList.map((s) => (
              <option key={s.id} value={s.id}>
                🏠 {s.display_name} (@{s.username})
              </option>
            ))}
          </select>
        </div>

        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []).slice(0, 6);
              setSelectedFiles(files);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 py-5 text-xs font-semibold text-slate-700 hover:border-indigo-400 hover:bg-indigo-50/40 transition"
          >
            <Upload className="h-4 w-4 text-indigo-600" />
            {selectedFiles.length > 0
              ? `${selectedFiles.length} photo(s) selected — tap to change`
              : "Tap to pick photos (max 6 at once)"}
          </button>

          {selectedFiles.length > 0 && (
            <div className="mt-2 flex gap-2 overflow-x-auto no-scrollbar">
              {selectedFiles.map((f, idx) => (
                <div
                  key={`${f.name}-${idx}`}
                  className="shrink-0 rounded-xl bg-slate-100 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 border border-slate-200"
                >
                  {f.name}
                </div>
              ))}
            </div>
          )}
        </div>

        <input
          type="text"
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="Optional caption (e.g. Welcome drinks at Arun's home!)"
          className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
        />

        {error && (
          <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
            {error}
          </p>
        )}
        {statusMsg && (
          <p className="flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="h-4 w-4" /> {statusMsg}
          </p>
        )}

        <button
          type="submit"
          disabled={uploading || selectedFiles.length === 0}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-950 py-3 text-sm font-semibold text-white shadow-sm active:scale-[0.99] disabled:opacity-50"
        >
          {uploading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Uploading...
            </>
          ) : (
            "Upload Photo(s)"
          )}
        </button>
      </form>

      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
        <button
          type="button"
          onClick={() => setFilterKey("all")}
          className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
            filterKey === "all"
              ? "bg-slate-950 text-white"
              : "bg-white text-slate-600 border border-slate-200"
          }`}
        >
          All ({photos.length})
        </button>
        <button
          type="button"
          onClick={() => setFilterKey("general")}
          className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
            filterKey === "general"
              ? "bg-indigo-600 text-white"
              : "bg-white text-slate-600 border border-slate-200"
          }`}
        >
          General ({photos.filter((p) => p.category === "general").length})
        </button>
        {studentsList.map((s) => {
          const count = photos.filter((p) => p.target_user_id === s.id).length;
          if (count === 0) return null;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setFilterKey(s.id)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                filterKey === s.id
                  ? "bg-emerald-600 text-white"
                  : "bg-white text-slate-600 border border-slate-200"
              }`}
            >
              {s.display_name} ({count})
            </button>
          );
        })}
      </div>

      {filteredPhotos.length === 0 ? (
        <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-500">
          No photos in this category yet.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {filteredPhotos.map((photo) => {
            const target = photo.target_user_id
              ? profilesById[photo.target_user_id]
              : null;
            return (
              <button
                key={photo.id}
                type="button"
                onClick={() => setLightboxPhoto(photo)}
                className="group relative aspect-square overflow-hidden rounded-2xl bg-slate-200 border border-slate-200 text-left"
              >
                <img
                  src={photo.cloudinary_url}
                  alt={photo.caption || "Tour photo"}
                  className="h-full w-full object-cover transition group-hover:scale-105"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent p-2">
                  <span className="inline-block rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm">
                    {photo.category === "general"
                      ? "General"
                      : `🏠 ${target?.display_name || "House"}`}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-[1000] bg-slate-950/92 flex flex-col items-center justify-center p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="w-full max-w-lg flex items-center justify-between text-white mb-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-xs">
              <p className="font-bold">
                Uploaded by{" "}
                {profilesById[lightboxPhoto.uploader_id]?.display_name ||
                  "Batchmate"}
              </p>
              {lightboxPhoto.caption && (
                <p className="text-slate-300">{lightboxPhoto.caption}</p>
              )}
            </div>
            <div className="flex items-center gap-2">
              {(lightboxPhoto.uploader_id === currentUser.id ||
                currentUser.role === "admin") && (
                <button
                  type="button"
                  onClick={() => handleDeletePhoto(lightboxPhoto)}
                  className="rounded-full bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white inline-flex items-center gap-1"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
              )}
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="rounded-full bg-white/15 p-2 text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <img
            src={lightboxPhoto.cloudinary_url}
            alt={lightboxPhoto.caption || "Preview"}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[78dvh] max-w-full rounded-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
