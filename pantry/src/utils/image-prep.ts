export const MAX_EDGE = 1024;
export const JPEG_QUALITY = 0.8;

export type PreparedImage = {
  base64: string;
  mimeType: "image/jpeg";
  /** Object URL for previewing; callers should `URL.revokeObjectURL` it when done. */
  previewUrl: string;
};

export class UnsupportedImageError extends Error {
  constructor(message = "This image format is not supported.") {
    super(message);
    this.name = "UnsupportedImageError";
  }
}

/** Scale to fit within maxEdge, keeping aspect ratio; never upscales; min 1px per side. */
export function computeScaledSize(
  width: number,
  height: number,
  maxEdge: number = MAX_EDGE,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  const scale = longest > maxEdge ? maxEdge / longest : 1;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Downscale a photo to MAX_EDGE as JPEG, honouring EXIF orientation.
 * Returns base64 (no `data:` prefix) and a preview object URL.
 */
export async function prepareImage(file: File): Promise<PreparedImage> {
  if (!file.type.startsWith("image/")) throw new UnsupportedImageError();

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new UnsupportedImageError();
  }

  try {
    const { width, height } = computeScaledSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new UnsupportedImageError();
    ctx.drawImage(bitmap, 0, 0, width, height);

    const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
    const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
    );
    if (!blob) throw new UnsupportedImageError();
    return {
      base64,
      mimeType: "image/jpeg",
      previewUrl: URL.createObjectURL(blob),
    };
  } finally {
    bitmap.close();
  }
}
