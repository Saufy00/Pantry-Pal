import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

// Simulate the real failure: a Drizzle query error wrapping a pg connection error.
function dbError(): Error {
  const err = new Error('Failed query: select "id" from "items"');
  (err as any).cause = new Error("connect ECONNREFUSED 127.0.0.1:5432");
  return err;
}

vi.mock("../services/items.service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../services/items.service")>();
  return {
    ...actual,
    listItems: vi.fn(async () => {
      throw dbError();
    }),
    createItem: vi.fn(async () => {
      throw dbError();
    }),
  };
});

// vi.mock is hoisted above imports, so app sees the mocked service.
import app from "../app";

const validItem = { name: "Rice", category: "pantry", location: "pantry", status: "in_stock", quantity: "1" };
const LEAKS = /select|ECONNREFUSED|5432|Failed query|Error:|\n\s+at /i;

describe("API 500 responses", () => {
  const originalEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
  });

  for (const env of ["production", "preview", undefined]) {
    describe(`NODE_ENV=${env ?? "(unset)"}`, () => {
      beforeEach(() => {
        if (env === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = env;
      });

      it("global handler returns only a generic error", async () => {
        const res = await request(app).get("/api/items");
        expect(res.status).toBe(500);
        expect(res.body).toEqual({ error: "Internal Server Error" });
        expect(res.text).not.toMatch(LEAKS);
      });

      it("create-item handler returns only a generic error", async () => {
        const res = await request(app).post("/api/items").send(validItem);
        expect(res.status).toBe(500);
        expect(res.body).toEqual({ error: "Failed to create item" });
        expect(res.text).not.toMatch(LEAKS);
      });
    });
  }

  describe("NODE_ENV=development", () => {
    beforeEach(() => {
      process.env.NODE_ENV = "development";
    });

    it("global handler includes debug details", async () => {
      const res = await request(app).get("/api/items");
      expect(res.status).toBe(500);
      expect(res.body.error).toBe("Internal Server Error");
      expect(res.body.detail).toContain("Failed query");
      expect(res.body.cause).toContain("ECONNREFUSED");
    });

    it("create-item handler includes debug details", async () => {
      const res = await request(app).post("/api/items").send(validItem);
      expect(res.status).toBe(500);
      expect(res.body.error).toBe("Failed to create item");
      expect(res.body.cause).toContain("ECONNREFUSED");
    });
  });

  it("invalid input still returns 400, not 500", async () => {
    const res = await request(app).post("/api/items").send({});
    expect(res.status).toBe(400);
  });
});
