import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const identifyMock = vi.fn();

vi.mock("../services/identify.service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../services/identify.service")>();
  return { ...actual, identifyProduct: (...args: unknown[]) => identifyMock(...args) };
});

const PRODUCT = {
  name: "Tomato Soup",
  brand: "Heinz",
  size: "400g",
  category: "Canned Goods",
  barcode: null,
  confidence: "high",
  readable: true,
};

let server: Server;
let base: string;

beforeEach(async () => {
  vi.resetModules();
  identifyMock.mockReset();
  identifyMock.mockResolvedValue(PRODUCT);
  const { default: app } = await import("../app");
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const post = (body: unknown) =>
  fetch(`${base}/api/products/identify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const valid = { image: "QUJD", mimeType: "image/jpeg" };

describe("POST /api/products/identify", () => {
  it("returns 200 with the identified product", async () => {
    const res = await post(valid);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(PRODUCT);
    expect(identifyMock).toHaveBeenCalledWith({ base64: "QUJD", mimeType: "image/jpeg" });
  });

  it("accepts a ~400 kB base64 body (above the default 100 kB parser limit)", async () => {
    const res = await post({ image: "A".repeat(400_000), mimeType: "image/jpeg" });
    expect(res.status).toBe(200);
  });

  it("rejects a body over 1.5 MB with 413 image_too_large JSON", async () => {
    const res = await post({ image: "A".repeat(1_700_000), mimeType: "image/jpeg" });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "image_too_large" });
  });

  it("rejects an image string just over 1_500_000 chars with 413", async () => {
    const res = await post({ image: "A".repeat(1_500_001), mimeType: "image/png" });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "image_too_large" });
  });

  it("rejects an unsupported mimeType with 400", async () => {
    const res = await post({ image: "QUJD", mimeType: "image/gif" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_image" });
  });

  it("rejects a missing image with 400", async () => {
    const res = await post({ mimeType: "image/jpeg" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_image" });
  });

  it("rejects an empty or non-base64 image with 400", async () => {
    expect((await post({ image: "", mimeType: "image/jpeg" })).status).toBe(400);
    expect((await post({ image: "data:image/jpeg;base64,AAAA", mimeType: "image/jpeg" })).status).toBe(400);
  });

  it.each([
    ["not_configured", 503, "identify_unavailable"],
    ["quota", 503, "identify_unavailable"],
    ["upstream", 502, "identify_failed"],
    ["bad_response", 502, "identify_failed"],
  ])("maps IdentifyError(%s) to %i %s without leaking the message", async (kind, status, code) => {
    const { IdentifyError } = await import("../services/identify.service");
    identifyMock.mockRejectedValue(new IdentifyError(kind as any, "SECRET upstream text key=abc"));
    const res = await post(valid);
    expect(res.status).toBe(status);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: code });
    expect(text).not.toContain("SECRET");
  });

  it("maps unexpected errors to 502 identify_failed without leaking", async () => {
    identifyMock.mockRejectedValue(new Error("SECRET boom"));
    const res = await post(valid);
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "identify_failed" });
    expect(text).not.toContain("SECRET");
  });

  it("rate limits the 11th request within a minute with 429", async () => {
    for (let i = 0; i < 10; i++) {
      expect((await post(valid)).status).toBe(200);
    }
    const res = await post(valid);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "too_many_requests" });
  });

  const raw = (headers: Record<string, string>, body: string) =>
    fetch(`${base}/api/products/identify`, { method: "POST", headers, body });

  const expectInvalid = async (res: Response, leak: string) => {
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "invalid_image" });
    expect(text).not.toContain(leak);
  };

  it("maps malformed JSON to 400 invalid_image without leaking input", async () => {
    await expectInvalid(await raw({ "content-type": "application/json" }, "{bad LEAKME"), "LEAKME");
  });

  it("answers 400 invalid_image for a text/plain body", async () => {
    await expectInvalid(await raw({ "content-type": "text/plain" }, "LEAKME"), "LEAKME");
  });

  it("maps an unsupported charset to 400 invalid_image", async () => {
    await expectInvalid(
      await raw({ "content-type": "application/json; charset=utf-7" }, '{"image":"LEAKME"}'),
      "LEAKME",
    );
  });

  it("maps an unsupported content-encoding to 400 invalid_image", async () => {
    await expectInvalid(
      await raw({ "content-type": "application/json", "content-encoding": "bogus" }, '{"image":"LEAKME"}'),
      "LEAKME",
    );
  });
});
