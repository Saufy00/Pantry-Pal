import { afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import { allowedOrigins, isAllowedOrigin } from "../lib/cors";
import app from "../app";

describe("isAllowedOrigin", () => {
  it("rejects arbitrary and missing origins", () => {
    expect(isAllowedOrigin("https://evil.example", {})).toBe(false);
    expect(isAllowedOrigin(undefined, {})).toBe(false);
    expect(isAllowedOrigin("null", {})).toBe(false);
  });

  it("does not trust every *.vercel.app site", () => {
    const env = { VERCEL_URL: "pantry-pal-abc123.vercel.app" };
    expect(isAllowedOrigin("https://pantry-pal-abc123.vercel.app", env)).toBe(true);
    expect(isAllowedOrigin("https://someone-else.vercel.app", env)).toBe(false);
  });

  it("allows this deployment's Vercel URLs", () => {
    const env = {
      VERCEL_URL: "pantry-pal-abc123.vercel.app",
      VERCEL_BRANCH_URL: "pantry-pal-git-main.vercel.app",
      VERCEL_PROJECT_PRODUCTION_URL: "pantry-pal.vercel.app",
    };
    expect(allowedOrigins(env)).toEqual(
      new Set([
        "https://pantry-pal-abc123.vercel.app",
        "https://pantry-pal-git-main.vercel.app",
        "https://pantry-pal.vercel.app",
      ]),
    );
  });

  it("allows CORS_ALLOWED_ORIGINS entries exactly (case/trailing slash insensitive)", () => {
    const env = { CORS_ALLOWED_ORIGINS: " https://Pantry.example.com/ , https://admin.example.com" };
    expect(isAllowedOrigin("https://pantry.example.com", env)).toBe(true);
    expect(isAllowedOrigin("https://admin.example.com", env)).toBe(true);
    expect(isAllowedOrigin("https://pantry.example.com.evil.io", env)).toBe(false);
    expect(isAllowedOrigin("http://pantry.example.com", env)).toBe(false);
  });

  it("allows localhost only in development", () => {
    expect(isAllowedOrigin("http://localhost:5173", { NODE_ENV: "development" })).toBe(true);
    expect(isAllowedOrigin("http://127.0.0.1:8080", { NODE_ENV: "development" })).toBe(true);
    expect(isAllowedOrigin("http://localhost:5173", { NODE_ENV: "production" })).toBe(false);
    expect(isAllowedOrigin("http://localhost.evil.io", { NODE_ENV: "development" })).toBe(false);
  });
});

describe("CORS middleware", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("sends no CORS headers to an unlisted origin", async () => {
    process.env.NODE_ENV = "production";
    const res = await request(app).get("/api/healthz").set("Origin", "https://evil.example");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
  });

  it("rejects preflight from an unlisted origin", async () => {
    process.env.NODE_ENV = "production";
    const res = await request(app)
      .options("/api/items")
      .set("Origin", "https://evil.example")
      .set("Access-Control-Request-Method", "POST");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("echoes an allowed origin with credentials", async () => {
    process.env.NODE_ENV = "production";
    process.env.CORS_ALLOWED_ORIGINS = "https://pantry.example.com";
    const res = await request(app).get("/api/healthz").set("Origin", "https://pantry.example.com");
    expect(res.headers["access-control-allow-origin"]).toBe("https://pantry.example.com");
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("still serves same-origin requests (no Origin header)", async () => {
    process.env.NODE_ENV = "production";
    const res = await request(app).get("/api/healthz");
    expect(res.status).toBe(200);
  });
});
