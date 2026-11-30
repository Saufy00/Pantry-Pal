import { describe, expect, it } from "vitest";
import { computeQuantityChange, groupStatusCounts } from "./stock-logic";

const item = (quantity: string | null, minThreshold: number | null, status: "in_stock" | "low" | "out" = "in_stock") => ({
  quantity,
  minThreshold,
  status,
});

describe("computeQuantityChange", () => {
  it("goes out at zero", () => {
    expect(computeQuantityChange(item("1", 2), -1)).toEqual({ quantity: 0, status: "out" });
  });

  it("clamps below zero", () => {
    expect(computeQuantityChange(item("1", 2), -5)).toEqual({ quantity: 0, status: "out" });
  });

  it("is low at or below the threshold", () => {
    expect(computeQuantityChange(item("5", 2), -3).status).toBe("low");
    expect(computeQuantityChange(item("5", 2), -2).status).toBe("in_stock");
  });

  it("restocks to in_stock above the threshold", () => {
    expect(computeQuantityChange(item("0", 2, "out"), 5)).toEqual({ quantity: 5, status: "in_stock" });
  });

  it("keeps the current status when there is no threshold", () => {
    expect(computeQuantityChange(item("1", null, "low"), -1)).toEqual({ quantity: 0, status: "low" });
  });

  it("treats null or non-numeric quantity as 0", () => {
    expect(computeQuantityChange(item(null, 1), 3).quantity).toBe(3);
    expect(computeQuantityChange(item("abc", 1), 2).quantity).toBe(2);
  });

  it("supports decimals", () => {
    expect(computeQuantityChange(item("1.5", 1), 0.25).quantity).toBe(1.75);
  });
});

describe("groupStatusCounts", () => {
  it("aggregates per key and status", () => {
    const out = groupStatusCounts(
      [
        { key: "Dairy", status: "in_stock", count: 3 },
        { key: "Dairy", status: "low", count: 1 },
        { key: "Grains", status: "out", count: 2 },
      ],
      "category",
    );
    expect(out).toEqual([
      { category: "Dairy", total: 4, inStock: 3, low: 1, out: 0 },
      { category: "Grains", total: 2, inStock: 0, low: 0, out: 2 },
    ]);
  });

  it("returns an empty list for no rows", () => {
    expect(groupStatusCounts([], "location")).toEqual([]);
  });
});
