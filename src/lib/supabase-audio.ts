import { createClient } from "@/lib/supabase/client";

export const AUDIO_BUCKET = "tour-audio";

export function isSupabaseAudioUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return (
    url.includes(`/storage/v1/object/public/${AUDIO_BUCKET}/`) ||
    url.includes(`/${AUDIO_BUCKET}/`)
  );
}

export async function uploadAudioToSupabase(
  file: File,
  folder: "chat" | "photos",
  userId: string
): Promise<{ url: string; storagePath: string }> {
  const supabase = createClient();
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const ext = safeName.split(".").pop()?.toLowerCase() || "webm";
  const storagePath = `${folder}/${userId}/${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}.${ext}`;

  const cleanContentType =
    (file.type || "audio/webm").split(";")[0].trim() || "audio/webm";

  const { error } = await supabase.storage
    .from(AUDIO_BUCKET)
    .upload(storagePath, file, {
      contentType: cleanContentType,
      cacheControl: "31536000",
      upsert: false,
    });

  if (error) {
    throw new Error(error.message || "Audio upload to Supabase failed");
  }

  const { data } = supabase.storage.from(AUDIO_BUCKET).getPublicUrl(storagePath);
  return {
    url: data.publicUrl,
    storagePath,
  };
}

export async function deleteAudioFromSupabase(
  storagePathOrUrl: string | null | undefined
): Promise<void> {
  if (!storagePathOrUrl) return;
  const supabase = createClient();
  let path = storagePathOrUrl;
  const marker = `/storage/v1/object/public/${AUDIO_BUCKET}/`;
  const idx = storagePathOrUrl.indexOf(marker);
  if (idx !== -1) {
    path = decodeURIComponent(
      storagePathOrUrl.slice(idx + marker.length).split("?")[0]
    );
  }
  await supabase.storage.from(AUDIO_BUCKET).remove([path]).catch(() => null);
}
