import { describe, it, expect, afterEach, vi } from "vitest";
import { identifyProduct } from "./identify-product";

const img = { base64: "AAAA", mimeType: "image/jpeg" as const };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const fakeFetch = (res: Response | (() => never)) =>
  vi.fn(async () => (typeof res === "function" ? res() : res)) as unknown as typeof fetch;

const good = { name: "Beans", brand: "Acme", size: "400g", barcode: null, category: "Canned & Dry Goods", readable: true, confidence: "high" };

afterEach(() => vi.unstubAllGlobals());

describe("identifyProduct", () => {
  it("returns ok for a valid 200 and POSTs the image", async () => {
    const f = fakeFetch(json(good));
    const out = await identifyProduct(img, f);
    expect(out).toEqual({ ok: true, result: good });
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/products/identify");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ image: "AAAA", mimeType: "image/jpeg" });
  });

  it("coerces missing optional fields", async () => {
    const out = await identifyProduct(img, fakeFetch(json({ name: "X", category: "Other" })));
    expect(out).toEqual({
      ok: true,
      result: { name: "X", brand: null, size: null, barcode: null, category: "Other", readable: true, confidence: "low" },
    });
  });

  it.each([[503, "unavailable"], [429, "unavailable"], [413, "too_large"], [400, "failed"], [502, "failed"]])(
    "maps %i to %s",
    async (status, reason) => {
      const out = await identifyProduct(img, fakeFetch(json({ error: "x" }, status)));
      expect(out).toEqual({ ok: false, reason });
    },
  );

  it("fails when name is missing", async () => {
    expect(await identifyProduct(img, fakeFetch(json({ category: "Other" })))).toEqual({ ok: false, reason: "failed" });
  });

  it("fails when category is unknown", async () => {
    expect(await identifyProduct(img, fakeFetch(json({ name: "X", category: "Nope" })))).toEqual({ ok: false, reason: "failed" });
  });

  it("fails on an HTML 200 body", async () => {
    const out = await identifyProduct(img, fakeFetch(new Response("<html>checkpoint</html>", { status: 200 })));
    expect(out).toEqual({ ok: false, reason: "failed" });
  });

  it("reports offline when fetch throws", async () => {
    const out = await identifyProduct(img, fakeFetch(() => { throw new TypeError("net"); }));
    expect(out).toEqual({ ok: false, reason: "offline" });
  });

  it("reports offline when navigator.onLine is false, without fetching", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const f = fakeFetch(json(good));
    expect(await identifyProduct(img, f)).toEqual({ ok: false, reason: "offline" });
    expect(f).not.toHaveBeenCalled();
  });
});
