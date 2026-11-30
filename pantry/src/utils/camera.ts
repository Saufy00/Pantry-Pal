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
  const e = err as { message?: string; constraint?: string } | null;
  let raw = e?.message || (err == null ? "" : String(err));
  // OverconstrainedError says which constraint failed; surface it for debugging.
  if (e?.constraint) raw += ` (constraint: ${e.constraint})`;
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

/**
 * Constraint sets to try, in order, when opening a camera.
 *
 * Never uses facingMode: on some Android devices a facingMode request hangs
 * forever (see commit d29d411). Exact device ids only exist once camera
 * permission is granted (before that enumerateDevices() returns empty ids),
 * so with no id we ask for any camera and pick the rear lens afterwards.
 */
export function buildConstraintAttempts(deviceId?: string | null): MediaStreamConstraints[] {
  const attempts: MediaStreamConstraints[] = [];
  if (deviceId) attempts.push({ video: { deviceId: { exact: deviceId } } });
  attempts.push({ video: true });
  return attempts;
}

/** Error thrown when getUserMedia does not settle in time (driver freeze). */
export function cameraTimeoutError(): Error {
  const err = new Error("Camera initialization timed out (Driver freeze)");
  err.name = "TimeoutError";
  return err;
}

/** True when the next, looser constraint set is worth trying. */
export function isRetryableOpenError(err: unknown): boolean {
  return isConstraintError(err) || (err as { name?: string } | null)?.name === "TimeoutError";
}

/** Best camera to scan with: the top-ranked rear lens, else the first camera. */
export function pickPreferredCamera(cams: { deviceId: string; label: string }[]): string | null {
  return nextUntriedCamera(cams, new Set()) ?? cams[0]?.deviceId ?? null;
}

/** True for failures where trying looser constraints can help. */
export function isConstraintError(err: unknown): boolean {
  const name = (err as { name?: string } | null)?.name ?? "";
  return name === "OverconstrainedError" || name === "NotFoundError";
}

/** Index of the device with this id, or -1. */
export function findCameraIndex(devices: { deviceId: string }[], deviceId?: string | null): number {
  if (!deviceId) return -1;
  return devices.findIndex((d) => d.deviceId === deviceId);
}

/** Short human label for a constraint set, for error reports. */
export function describeConstraints(c: MediaStreamConstraints): string {
  const v = c.video;
  if (v === true) return "any";
  if (v && typeof v === "object") {
    if (v.deviceId) return "deviceId";
    if (v.facingMode) return "facingMode";
  }
  return "custom";
}

/** Mean brightness below this (0–255) counts as a black frame. */
export const BLACK_FRAME_LUMA = 12;

/** Mean luma (0–255) of RGBA pixel data, e.g. from canvas getImageData(). */
export function meanLuma(rgba: ArrayLike<number>): number {
  const pixels = Math.floor(rgba.length / 4);
  if (pixels === 0) return 0;
  let sum = 0;
  for (let i = 0; i < pixels * 4; i += 4) {
    sum += 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  }
  return sum / pixels;
}

/**
 * Next camera to try after a black feed: the best-ranked one not yet tried,
 * skipping front cameras (useless for scanning). `cams` must be ranked best-first.
 */
export function nextUntriedCamera(
  cams: { deviceId: string; label: string }[],
  tried: ReadonlySet<string>,
): string | null {
  const next = cams.find((c) => !tried.has(c.deviceId) && getCameraScore(c.label) > -100);
  return next ? next.deviceId : null;
}
