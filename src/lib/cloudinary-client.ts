export type UploadFolder = "avatars" | "photos" | "chat";
export type CloudinaryResourceType = "image" | "video" | "raw" | "auto";
export type MediaKind = "image" | "video" | "audio" | "file";

export function detectMediaKind(file: File): MediaKind {
  const mime = (file.type || "").toLowerCase();
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";

  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  if (["jpg", "jpeg", "png", "gif", "webp", "heic", "svg"].includes(ext)) {
    return "image";
  }
  if (["mp4", "mov", "webm", "mkv", "m4v", "avi"].includes(ext)) {
    return "video";
  }
  if (["mp3", "wav", "ogg", "m4a", "aac", "opus", "flac"].includes(ext)) {
    return "audio";
  }
  return "file";
}

export function toCloudinaryResourceType(kind: MediaKind): "image" | "video" | "raw" {
  if (kind === "image") return "image";
  // Cloudinary stores & streams both video and audio under resource_type "video"
  if (kind === "video" || kind === "audio") return "video";
  return "raw";
}

export async function compressImageToLimit(
  file: File,
  maxBytes: number,
  maxDimension = 1600
): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") {
    return file;
  }

  const bitmap = await createImageBitmap(file);
  let { width, height } = bitmap;

  if (width > maxDimension || height > maxDimension) {
    const scale = maxDimension / Math.max(width, height);
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return file;
  }

  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const qualities = [0.85, 0.72, 0.58, 0.44, 0.3];
  for (const q of qualities) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", q)
    );
    if (blob && blob.size <= maxBytes) {
      return new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), {
        type: "image/jpeg",
      });
    }
  }

  // Final downscale fallback if still over maxBytes
  const smallerCanvas = document.createElement("canvas");
  smallerCanvas.width = Math.max(400, Math.round(width * 0.6));
  smallerCanvas.height = Math.max(400, Math.round(height * 0.6));
  const sCtx = smallerCanvas.getContext("2d");
  if (sCtx) {
    sCtx.drawImage(canvas, 0, 0, smallerCanvas.width, smallerCanvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      smallerCanvas.toBlob(resolve, "image/jpeg", 0.55)
    );
    if (blob) {
      return new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), {
        type: "image/jpeg",
      });
    }
  }

  return file;
}

export async function uploadToCloudinary(
  file: File,
  folder: UploadFolder,
  resourceType: CloudinaryResourceType = "auto"
): Promise<{ url: string; publicId: string; resourceType: string }> {
  const signRes = await fetch("/api/cloudinary/sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ folder, resourceType }),
  });

  if (!signRes.ok) {
    const err = await signRes.json().catch(() => ({}));
    throw new Error(err.error || "Failed to authorize upload");
  }

  const { signature, timestamp, apiKey, cloudName, folderPath } =
    await signRes.json();

  const formData = new FormData();
  formData.append("file", file);
  formData.append("api_key", apiKey);
  formData.append("timestamp", String(timestamp));
  formData.append("signature", signature);
  formData.append("folder", folderPath);

  const uploadRes = await fetch(
    `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`,
    {
      method: "POST",
      body: formData,
    }
  );

  if (!uploadRes.ok) {
    const errData = await uploadRes.json().catch(() => ({}));
    throw new Error(errData?.error?.message || "Cloudinary upload failed");
  }

  const uploaded = await uploadRes.json();
  return {
    url: uploaded.secure_url as string,
    publicId: uploaded.public_id as string,
    resourceType: (uploaded.resource_type as string) || resourceType,
  };
}

export async function uploadAudioResilient(
  file: File,
  folder: UploadFolder
): Promise<{ url: string; publicId: string; resourceType: string }> {
  try {
    return await uploadToCloudinary(file, folder, "auto");
  } catch {
    return await uploadToCloudinary(file, folder, "raw");
  }
}

export function inferCloudinaryResourceTypeFromUrl(
  url: string | null | undefined,
  fallback: MediaKind = "image"
): "image" | "video" | "raw" {
  if (url) {
    if (url.includes("/raw/upload/")) return "raw";
    if (url.includes("/video/upload/")) return "video";
    if (url.includes("/image/upload/")) return "image";
  }
  return toCloudinaryResourceType(fallback);
}

export function optimizeCloudinaryImageUrl(
  url: string | null | undefined,
  width = 720
): string {
  if (!url) return "";
  if (
    !url.includes("res.cloudinary.com") ||
    !url.includes("/image/upload/") ||
    url.includes("/image/upload/f_auto") ||
    url.toLowerCase().endsWith(".svg")
  ) {
    return url;
  }
  return url.replace(
    "/image/upload/",
    `/image/upload/f_auto,q_auto:good,w_${width},c_limit/`
  );
}

export function getCloudinaryVideoPosterUrl(
  url: string | null | undefined,
  width = 640
): string | undefined {
  if (
    !url ||
    !url.includes("res.cloudinary.com") ||
    !url.includes("/video/upload/")
  ) {
    return undefined;
  }
  return url
    .replace(
      "/video/upload/",
      `/video/upload/so_0,f_jpg,q_auto:good,w_${width},c_limit/`
    )
    .replace(/\.[a-z0-9]+(\?.*)?$/i, ".jpg$1");
}

export async function deleteFromCloudinary(
  publicId: string,
  resourceType: "image" | "video" | "raw" | "audio" = "image"
) {
  const mapped = resourceType === "audio" ? "video" : resourceType;
  await fetch("/api/cloudinary/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ publicId, resourceType: mapped }),
  }).catch(() => null);
}