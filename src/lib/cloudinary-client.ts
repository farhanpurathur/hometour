export type UploadFolder = "avatars" | "photos" | "chat";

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
  resourceType: "image" | "video" = "image"
): Promise<{ url: string; publicId: string }> {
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
  };
}

export async function deleteFromCloudinary(
  publicId: string,
  resourceType: "image" | "video" = "image"
) {
  await fetch("/api/cloudinary/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ publicId, resourceType }),
  }).catch(() => null);
}
