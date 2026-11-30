import { CATEGORIES, type Category, type IdentifiedProduct } from "@workspace/shared";
import type { PreparedImage } from "../utils/image-prep";

export type IdentifyOutcome =
  | { ok: true; result: IdentifiedProduct }
  | { ok: false; reason: "unavailable" | "failed" | "offline" | "too_large" };

const FAILED: IdentifyOutcome = { ok: false, reason: "failed" };
const CONFIDENCES = ["high", "medium", "low"] as const;

const strOrNull = (v: unknown): string | null => (typeof v === "string" ? v : null);

function parseProduct(data: unknown): IdentifiedProduct | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  if (typeof d.name !== "string") return null;
  if (typeof d.category !== "string" || !(CATEGORIES as readonly string[]).includes(d.category)) return null;
  const confidence = (CONFIDENCES as readonly unknown[]).includes(d.confidence)
    ? (d.confidence as IdentifiedProduct["confidence"])
    : "low";
  return {
    name: d.name,
    brand: strOrNull(d.brand),
    size: strOrNull(d.size),
    barcode: strOrNull(d.barcode),
    category: d.category as Category,
    readable: typeof d.readable === "boolean" ? d.readable : true,
    confidence,
  };
}

export async function identifyProduct(
  img: Pick<PreparedImage, "base64" | "mimeType">,
  fetchImpl?: typeof fetch,
): Promise<IdentifyOutcome> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { ok: false, reason: "offline" };
  }
  const doFetch: typeof fetch = fetchImpl ?? ((...a) => fetch(...a));
  let res: Response;
  try {
    res = await doFetch("/api/products/identify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: img.base64, mimeType: img.mimeType }),
    });
  } catch {
    return { ok: false, reason: "offline" };
  }
  if (res.status === 503 || res.status === 429) return { ok: false, reason: "unavailable" };
  if (res.status === 413) return { ok: false, reason: "too_large" };
  if (!res.ok) return FAILED;
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return FAILED;
  }
  const result = parseProduct(data);
  return result ? { ok: true, result } : FAILED;
}
