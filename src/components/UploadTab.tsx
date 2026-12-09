"use client";

import { useMemo, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  Download,
  FileText,
  Film,
  Loader2,
  Music,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  compressImageToLimit,
  deleteFromCloudinary,
  detectMediaKind,
  getCloudinaryVideoPosterUrl,
  inferCloudinaryResourceTypeFromUrl,
  optimizeCloudinaryImageUrl,
  toCloudinaryResourceType,
  uploadToCloudinary,
} from "@/lib/cloudinary-client";
import {
  deleteAudioFromSupabase,
  isSupabaseAudioUrl,
  uploadAudioToSupabase,
} from "@/lib/supabase-audio";
import type { PhotoItem, Profile, StopHost } from "@/lib/types";

const MAX_MEDIA_BYTES = 35 * 1024 * 1024; // 35 MB limit per file

interface UploadTabProps {
  currentUser: Profile;
  profiles: Profile[];
  stopHosts: StopHost[];
  photos: PhotoItem[];
  onRefresh: () => void;
  onPhotoAdded?: (photo: PhotoItem) => void;
  onPhotoRemoved?: (photoId: string) => void;
}

export function UploadTab({
  currentUser,
  profiles,
  stopHosts,
  photos,
  onRefresh,
  onPhotoAdded,
  onPhotoRemoved,
}: UploadTabProps) {
  const [targetValue, setTargetValue] = useState<string>("general");
  const [caption, setCaption] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [filterKey, setFilterKey] = useState<string>("all");
  const [mediaFilter, setMediaFilter] = useState<
    "all" | "image" | "video" | "audio" | "file"
  >("all");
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
    return photos.filter((p) => {
      if (filterKey === "general" && p.category !== "general") return false;
      if (
        filterKey !== "all" &&
        filterKey !== "general" &&
        p.target_user_id !== filterKey
      ) {
        return false;
      }
      const kind = p.media_type || "image";
      if (mediaFilter !== "all" && kind !== mediaFilter) return false;
      return true;
    });
  }, [photos, filterKey, mediaFilter]);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);

    if (selectedFiles.length === 0) {
      setError("Please select at least one photo, video, audio, or file.");
      return;
    }

    const tooLarge = selectedFiles.find((f) => f.size > MAX_MEDIA_BYTES);
    if (tooLarge) {
      setError(`"${tooLarge.name}" exceeds the 35 MB upload limit.`);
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
        const kind = detectMediaKind(file);
        const resourceType = toCloudinaryResourceType(kind);
        const prepared =
          kind === "image"
            ? await compressImageToLimit(file, 1.2 * 1024 * 1024, 1400)
            : file;

        let mediaUrl: string;
        let storageKey: string;
        if (kind === "audio") {
          const uploadedAudio = await uploadAudioToSupabase(
            prepared,
            "photos",
            currentUser.id
          );
          mediaUrl = uploadedAudio.url;
          storageKey = uploadedAudio.storagePath;
        } else {
          const uploadedCloud = await uploadToCloudinary(
            prepared,
            "photos",
            resourceType
          );
          mediaUrl = uploadedCloud.url;
          storageKey = uploadedCloud.publicId;
        }

        const { data: insertedRow, error: insErr } = await supabase
          .from("photos")
          .insert({
            uploader_id: currentUser.id,
            category: isGeneral ? "general" : "house",
            target_user_id: targetUserId,
            stop_id: linkedStop,
            cloudinary_url: mediaUrl,
            cloudinary_public_id: storageKey,
            media_type: kind,
            file_name: file.name,
            caption: caption.trim() || null,
          })
          .select("*")
          .single();
        if (insErr) throw insErr;
        if (insertedRow && onPhotoAdded) {
          onPhotoAdded(insertedRow as PhotoItem);
        }
        count += 1;
      }

      setSelectedFiles([]);
      setCaption("");
      setStatusMsg(
        `Uploaded ${count} item${count > 1 ? "s" : ""} securely!`
      );
      if (!onPhotoAdded) onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function handleDeletePhoto(photo: PhotoItem) {
    const supabase = createClient();
    const kind = photo.media_type || "image";
    if (isSupabaseAudioUrl(photo.cloudinary_url)) {
      await deleteAudioFromSupabase(
        photo.cloudinary_public_id || photo.cloudinary_url
      );
    } else {
      await deleteFromCloudinary(
        photo.cloudinary_public_id,
        inferCloudinaryResourceTypeFromUrl(photo.cloudinary_url, kind)
      );
    }
    await supabase.from("photos").delete().eq("id", photo.id);
    setLightboxPhoto(null);
    if (onPhotoRemoved) {
      onPhotoRemoved(photo.id);
    } else {
      onRefresh();
    }
  }

  return (
    <div className="space-y-4 pb-6">
      {/* Upload Card */}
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
              Upload Media &amp; Files
            </h2>
            <p className="text-[11px] text-slate-500">
              Photos, videos &amp; files on Cloudinary • fast audio on Supabase
            </p>
          </div>
        </div>

        {/* Select General or Student's House */}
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

        {/* Pick Any Media / File */}
        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip"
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
              ? `${selectedFiles.length} file(s) selected — tap to change`
              : "Tap to pick photos, videos, audio, or files (max 6)"}
          </button>

          {selectedFiles.length > 0 && (
            <div className="mt-2 flex gap-2 overflow-x-auto no-scrollbar">
              {selectedFiles.map((f, idx) => {
                const kind = detectMediaKind(f);
                return (
                  <div
                    key={`${f.name}-${idx}`}
                    className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 border border-slate-200"
                  >
                    <span>
                      {kind === "video"
                        ? "🎥"
                        : kind === "audio"
                        ? "🎵"
                        : kind === "file"
                        ? "📎"
                        : "📷"}
                    </span>
                    <span className="max-w-[140px] truncate">{f.name}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <input
          type="text"
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="Optional caption or note..."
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
              Uploading media...
            </>
          ) : (
            "Upload Media"
          )}
        </button>
      </form>

      {/* Media Type Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
        {(
          [
            { key: "all", label: "All Media" },
            { key: "image", label: "📷 Photos" },
            { key: "video", label: "🎥 Videos" },
            { key: "audio", label: "🎵 Audio" },
            { key: "file", label: "📎 Files" },
          ] as const
        ).map((m) => (
          <button
            key={m.key}
            type="button"
            onClick={() => setMediaFilter(m.key)}
            className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
              mediaFilter === m.key
                ? "bg-indigo-600 text-white shadow-2xs"
                : "bg-white text-slate-600 border border-slate-200"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Category / House Filter Pills */}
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

      {/* Media Grid */}
      {filteredPhotos.length === 0 ? (
        <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-500">
          No media or files in this category yet.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {filteredPhotos.map((photo) => {
            const target = photo.target_user_id
              ? profilesById[photo.target_user_id]
              : null;
            const kind = photo.media_type || "image";
            return (
              <button
                key={photo.id}
                type="button"
                onClick={() => setLightboxPhoto(photo)}
                className="group relative aspect-square overflow-hidden rounded-2xl bg-slate-200 border border-slate-200 text-left"
              >
                {kind === "image" ? (
                  <img
                    src={optimizeCloudinaryImageUrl(photo.cloudinary_url, 480)}
                    alt={photo.caption || "Tour photo"}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover transition group-hover:scale-105"
                  />
                ) : kind === "video" ? (
                  <div className="relative h-full w-full bg-slate-900 flex items-center justify-center">
                    {getCloudinaryVideoPosterUrl(photo.cloudinary_url, 480) && (
                      <img
                        src={getCloudinaryVideoPosterUrl(
                          photo.cloudinary_url,
                          480
                        )}
                        alt={photo.caption || photo.file_name || "Tour video"}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover opacity-80"
                      />
                    )}
                    <div className="absolute inset-0 flex items-center justify-center">
                      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-slate-900 shadow-lg">
                        <Film className="h-5 w-5" />
                      </span>
                    </div>
                  </div>
                ) : kind === "audio" ? (
                  <div className="h-full w-full bg-gradient-to-br from-emerald-600 to-teal-700 flex flex-col items-center justify-center p-3 text-white">
                    <Music className="h-8 w-8 mb-1.5" />
                    <p className="text-[11px] font-bold text-center line-clamp-2">
                      {photo.file_name || photo.caption || "Audio Clip"}
                    </p>
                  </div>
                ) : (
                  <div className="h-full w-full bg-gradient-to-br from-slate-800 to-indigo-950 flex flex-col items-center justify-center p-3 text-white">
                    <FileText className="h-8 w-8 mb-1.5 text-indigo-300" />
                    <p className="text-[11px] font-bold text-center line-clamp-2">
                      {photo.file_name || photo.caption || "Shared File"}
                    </p>
                  </div>
                )}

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

      {/* Preview Lightbox with Delete / Download Option */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-[1000] bg-slate-950/92 flex flex-col items-center justify-center p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="w-full max-w-lg flex items-center justify-between text-white mb-3 gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-xs min-w-0">
              <p className="font-bold truncate">
                Uploaded by{" "}
                {profilesById[lightboxPhoto.uploader_id]?.display_name ||
                  "Batchmate"}
              </p>
              {(lightboxPhoto.caption || lightboxPhoto.file_name) && (
                <p className="text-slate-300 truncate">
                  {lightboxPhoto.caption || lightboxPhoto.file_name}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={lightboxPhoto.cloudinary_url}
                target="_blank"
                rel="noopener noreferrer"
                download={lightboxPhoto.file_name || undefined}
                className="rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold text-white inline-flex items-center gap-1"
              >
                <Download className="h-3.5 w-3.5" /> Open
              </a>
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

          <div onClick={(e) => e.stopPropagation()} className="max-w-lg w-full flex justify-center">
            {(lightboxPhoto.media_type || "image") === "image" ? (
              <img
                src={lightboxPhoto.cloudinary_url}
                alt={lightboxPhoto.caption || "Preview"}
                className="max-h-[78dvh] max-w-full rounded-2xl object-contain"
              />
            ) : lightboxPhoto.media_type === "video" ? (
              <video
                src={lightboxPhoto.cloudinary_url}
                controls
                autoPlay
                playsInline
                className="max-h-[78dvh] w-full rounded-2xl bg-black"
              />
            ) : lightboxPhoto.media_type === "audio" ? (
              <div className="w-full rounded-3xl bg-white p-6 text-center space-y-4">
                <Music className="h-12 w-12 text-emerald-600 mx-auto" />
                <p className="text-sm font-bold text-slate-900 break-words">
                  {lightboxPhoto.file_name || "Audio Recording"}
                </p>
                <audio
                  src={lightboxPhoto.cloudinary_url}
                  controls
                  autoPlay
                  className="w-full"
                />
              </div>
            ) : (
              <div className="w-full rounded-3xl bg-white p-6 text-center space-y-4">
                <FileText className="h-12 w-12 text-indigo-600 mx-auto" />
                <p className="text-sm font-bold text-slate-900 break-words">
                  {lightboxPhoto.file_name || "Uploaded File"}
                </p>
                <a
                  href={lightboxPhoto.cloudinary_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={lightboxPhoto.file_name || undefined}
                  className="inline-flex items-center gap-2 rounded-2xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white"
                >
                  <Download className="h-4 w-4" /> Download / View File
                </a>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}