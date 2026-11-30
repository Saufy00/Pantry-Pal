import { describe, it, expect, vi } from "vitest";
import { CATEGORIES } from "@workspace/shared";
import {
  IdentifyError,
  buildGeminiRequest,
  parseGeminiResponse,
  identifyProduct,
} from "./identify.service";

const wrap = (obj: unknown) => ({
  candidates: [{ content: { parts: [{ text: typeof obj === "string" ? obj : JSON.stringify(obj) }] } }],
});

const good = {
  name: " Milo 1kg ",
  brand: "Nestle",
  size: "1kg",
  category: "Beverages",
  barcode: "9556041611152",
  confidence: "high",
  readable: true,
};

const okFetch = (body: unknown, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

const img = { base64: "AAAA", mimeType: "image/jpeg" };

describe("parseGeminiResponse", () => {
  it("maps fields and trims", () => {
    expect(parseGeminiResponse(wrap(good))).toEqual({
      name: "Milo 1kg",
      brand: "Nestle",
      size: "1kg",
      category: "Beverages",
      barcode: "9556041611152",
      confidence: "high",
      readable: true,
    });
  });

  it.each(["beverage", "DRINKS", "Hot Sauce"])("normalizes category %s", (c) => {
    const r = parseGeminiResponse(wrap({ ...good, category: c }));
    expect(CATEGORIES).toContain(r.category);
  });

  it("nulls non-digit barcode and keeps valid one", () => {
    expect(parseGeminiResponse(wrap({ ...good, barcode: "Rice" })).barcode).toBeNull();
    expect(parseGeminiResponse(wrap(good)).barcode).toBe("9556041611152");
  });

  it("empty brand/size become null", () => {
    const r = parseGeminiResponse(wrap({ ...good, brand: " ", size: "" }));
    expect(r.brand).toBeNull();
    expect(r.size).toBeNull();
  });

  it("readable:false gives blank name and low confidence", () => {
    const r = parseGeminiResponse(wrap({ ...good, readable: false, name: "guess", confidence: "high" }));
    expect(r.name).toBe("");
    expect(r.confidence).toBe("low");
    expect(r.readable).toBe(false);
  });

  it("throws bad_response for empty candidates, block, non-JSON, missing name", () => {
    const bad = [
      { candidates: [] },
      {},
      { promptFeedback: { blockReason: "SAFETY" }, candidates: [] },
      { promptFeedback: { blockReason: "SAFETY" }, ...wrap(good) },
      wrap("not json"),
      wrap({ ...good, name: "  " }),
    ];
    for (const b of bad) {
      expect(() => parseGeminiResponse(b)).toThrow(IdentifyError);
      try {
        parseGeminiResponse(b);
      } catch (e) {
        expect((e as IdentifyError).kind).toBe("bad_response");
      }
    }
  });
});

describe("buildGeminiRequest", () => {
  it("includes image, JSON mime type and schema with category enum", () => {
    const body = buildGeminiRequest("AAAA", "image/png") as any;
    const parts = body.contents[0].parts;
    expect(parts.some((p: any) => p.inline_data?.data === "AAAA" && p.inline_data?.mime_type === "image/png")).toBe(true);
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseSchema.properties.category.enum).toEqual([...CATEGORIES]);
    expect(Object.keys(body.generationConfig.responseSchema.properties)).toHaveLength(7);
  });
});

describe("identifyProduct", () => {
  it("returns parsed product and sends key only in header", async () => {
    const f = okFetch(wrap(good));
    const r = await identifyProduct(img, { fetch: f, apiKey: "SECRET-KEY", model: "m1" });
    expect(r.name).toBe("Milo 1kg");
    const [url, init] = (f as any).mock.calls[0];
    expect(String(url)).toBe("https://generativelanguage.googleapis.com/v1beta/models/m1:generateContent");
    expect(String(url)).not.toContain("SECRET-KEY");
    expect(init.method).toBe("POST");
    expect(init.headers["x-goog-api-key"]).toBe("SECRET-KEY");
    expect(String(init.body)).not.toContain("SECRET-KEY");
  });

  it("no key -> not_configured and fetch never called", async () => {
    const f = okFetch(wrap(good));
    const prev = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      await expect(identifyProduct(img, { fetch: f })).rejects.toMatchObject({ kind: "not_configured" });
    } finally {
      if (prev !== undefined) process.env.GEMINI_API_KEY = prev;
    }
    expect(f).not.toHaveBeenCalled();
  });

  it("429 -> quota", async () => {
    await expect(identifyProduct(img, { fetch: okFetch({}, 429), apiKey: "k" })).rejects.toMatchObject({ kind: "quota" });
  });

  it("500 -> upstream with generic message", async () => {
    const f = vi.fn(async () => new Response("secret upstream text k", { status: 500 })) as unknown as typeof fetch;
    const err = await identifyProduct(img, { fetch: f, apiKey: "k" }).catch((e) => e);
    expect(err).toBeInstanceOf(IdentifyError);
    expect(err.kind).toBe("upstream");
    expect(err.message).not.toContain("secret upstream");
  });

  it("fetch rejection -> upstream", async () => {
    const f = vi.fn(async () => {
      throw new Error("boom k");
    }) as unknown as typeof fetch;
    await expect(identifyProduct(img, { fetch: f, apiKey: "k" })).rejects.toMatchObject({ kind: "upstream" });
  });

  it("timeout -> upstream", async () => {
    const f = ((_u: unknown, init: RequestInit) =>
      new Promise((_res, rej) => {
        init.signal!.addEventListener("abort", () => rej(new Error("aborted")));
      })) as unknown as typeof fetch;
    await expect(identifyProduct(img, { fetch: f, apiKey: "k", timeoutMs: 10 })).rejects.toMatchObject({ kind: "upstream" });
  });

  it("non-JSON 200 body -> bad_response", async () => {
    const f = vi.fn(async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch;
    await expect(identifyProduct(img, { fetch: f, apiKey: "k" })).rejects.toMatchObject({ kind: "bad_response" });
  });
});
