export type ScanErrorType =
  | "permission_denied"
  | "camera_unavailable"
  | "camera_in_use"
  | "unknown";

export type ScanError = {
  type: ScanErrorType;
  message: string;
};

/**
 * Scores a camera by its label so the most useful lens is tried first.
 * Front cameras are strongly penalised, rear/back/environment cameras are
 * preferred, and lower "camera N" numbers win (main lens before auxiliaries).
 */
export function getCameraScore(label: string): number {
  const lower = label.toLowerCase();
  if (lower.includes("front")) return -100;
  let score = 0;
  if (lower.includes("back") || lower.includes("environment") || lower.includes("rear")) {
    score += 50;
  }
  // Lens number follows the word "camera", optionally with a driver suffix:
  // "Camera 0" and Chrome Android's "camera2 0, facing back" both mean lens 0.
  const match = lower.match(/camera\d*\s+(\d+)/);
  if (match) score += 20 - parseInt(match[1], 10);
  return score;
}

/** Returns a new array of cameras ordered best-first. */
export function sortCameras<T extends { label: string }>(devices: T[]): T[] {
  return [...devices].sort((a, b) => getCameraScore(b.label) - getCameraScore(a.label));
}

/** Maps a getUserMedia / driver failure to a user-facing ScanError. */
export function classifyCameraError(err: unknown): ScanError {
  const raw =
    (err as { message?: string } | null)?.message ||
    (err == null ? "" : String(err));
  const msg = raw.toLowerCase();

  if (msg.includes("not allowed") || msg.includes("permission denied")) {
    return { type: "permission_denied", message: "Camera permission denied." };
  }
  if (msg.includes("not readable") || msg.includes("in use") || msg.includes("concurrent")) {
    return {
      type: "camera_in_use",
      message: "Camera is busy or releasing lock. Please try again.",
    };
  }
  return { type: "unknown", message: `Error: ${raw}` };
}
