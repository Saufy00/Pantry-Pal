import { CATEGORIES, normalizeCategory } from "@workspace/shared";
import type { Confidence, IdentifiedProduct } from "@workspace/shared";

export type IdentifyErrorKind = "not_configured" | "quota" | "upstream" | "bad_response";

export class IdentifyError extends Error {
  kind: IdentifyErrorKind;
  constructor(kind: IdentifyErrorKind, message?: string) {
    super(message ?? kind);
    this.name = "IdentifyError";
    this.kind = kind;
  }
}

const PROMPT = [
  "You are reading a photo of a grocery or household product.",
  "Read only what is printed on the packaging. Do not guess or use outside knowledge.",
  "If the label cannot be read, answer readable: false and use empty strings for all text fields.",
  "Include barcode only if its digits are clearly visible; otherwise use an empty string.",
  "brand and size are empty strings when not printed.",
  "Pick the closest category from the allowed list.",
  "confidence is high, medium or low depending on how clearly you could read the label.",
].join(" ");

export function buildGeminiRequest(imageBase64: string, mimeType: string): object {
  return {
    contents: [
      {
        role: "user",
        parts: [{ text: PROMPT }, { inline_data: { mime_type: mimeType, data: imageBase64 } }],
      },
    ],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          brand: { type: "STRING" },
          size: { type: "STRING" },
          category: { type: "STRING", enum: [...CATEGORIES] },
          barcode: { type: "STRING" },
          confidence: { type: "STRING", enum: ["high", "medium", "low"] },
          readable: { type: "BOOLEAN" },
        },
        required: ["name", "brand", "size", "category", "barcode", "confidence", "readable"],
      },
    },
  };
}

const bad = () => new IdentifyError("bad_response", "Unexpected response from product identification");

const cleanString = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

export function parseGeminiResponse(json: unknown): IdentifiedProduct {
  const root = json as any;
  if (root?.promptFeedback?.blockReason) throw bad();
  const text = root?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof text !== "string") throw bad();

  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw bad();
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) throw bad();

  const readable = data.readable !== false;
  const brand = cleanString(data.brand);
  const size = cleanString(data.size);
  const barcodeRaw = cleanString(data.barcode);
  const barcode = /^\d{8,14}$/.test(barcodeRaw) ? barcodeRaw : null;
  const category = normalizeCategory(data.category);

  if (!readable) {
    return {
      name: "",
      brand: brand || null,
      size: size || null,
      category,
      barcode,
      confidence: "low",
      readable: false,
    };
  }

  const name = cleanString(data.name);
  if (!name) throw bad();

  const confidence: Confidence =
    data.confidence === "high" || data.confidence === "medium" || data.confidence === "low"
      ? data.confidence
      : "low";

  return { name, brand: brand || null, size: size || null, category, barcode, confidence, readable: true };
}

export type IdentifyDeps = {
  fetch?: typeof fetch;
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
};

export async function identifyProduct(
  img: { base64: string; mimeType: string },
  deps: IdentifyDeps = {},
): Promise<IdentifiedProduct> {
  const apiKey = deps.apiKey ?? process.env.GEMINI_API_KEY;
  if (!apiKey) throw new IdentifyError("not_configured", "Product identification is not configured");
  const model = deps.model ?? process.env.GEMINI_MODEL ?? "gemini-2.5-flash";
  const doFetch = deps.fetch ?? fetch;
  const timeoutMs = deps.timeoutMs ?? 20_000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  let body: unknown;
  try {
    res = await doFetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(buildGeminiRequest(img.base64, img.mimeType)),
        signal: controller.signal,
      },
    );
    if (res.status === 429) throw new IdentifyError("quota", "Product identification quota exceeded");
    if (!res.ok) throw new IdentifyError("upstream", "Gemini request failed");
    try {
      body = await res.json();
    } catch {
      throw bad();
    }
  } catch (err) {
    if (err instanceof IdentifyError) throw err;
    throw new IdentifyError("upstream", "Gemini request failed");
  } finally {
    clearTimeout(timer);
  }
  return parseGeminiResponse(body);
}
