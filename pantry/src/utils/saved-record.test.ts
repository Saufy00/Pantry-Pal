import { describe, expect, it } from "vitest";
import { assertSavedRecord } from "./saved-record";

describe("assertSavedRecord", () => {
  it("passes through a record with a numeric id", () => {
    const rec = { id: 3, name: "Rice" };
    expect(assertSavedRecord(rec, "Product")).toBe(rec);
  });

  it("rejects an HTML page returned with a 2xx status", () => {
    expect(() =>
      assertSavedRecord("<!DOCTYPE html><html><title>Vercel Security Checkpoint</title>", "Product"),
    ).toThrow(/Product was not saved .*HTML page.*Vercel Security Checkpoint/);
  });

  it("rejects empty and id-less responses", () => {
    expect(() => assertSavedRecord(undefined, "Item")).toThrow(/empty response/);
    expect(() => assertSavedRecord({ ok: true }, "Item")).toThrow(/unexpected data/);
    expect(() => assertSavedRecord({ id: "1" }, "Item")).toThrow(/unexpected data/);
  });
});
