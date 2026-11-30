import { describe, expect, it } from "vitest";
import { CATEGORIES, normalizeCategory, suggestCategory } from "./categories";

describe("CATEGORIES", () => {
  it("has 11 entries ending in Other", () => {
    expect(CATEGORIES).toHaveLength(11);
    expect(CATEGORIES[10]).toBe("Other");
  });
});

describe("normalizeCategory", () => {
  it("matches exact names case/whitespace-insensitively", () => {
    expect(normalizeCategory("beverages")).toBe("Beverages");
    expect(normalizeCategory("  Beverages ")).toBe("Beverages");
  });
  it("falls back to keyword suggestion", () => {
    expect(normalizeCategory("Instant Coffee")).toBe("Beverages");
  });
  it("falls back to Other", () => {
    expect(normalizeCategory("zzz")).toBe("Other");
    expect(normalizeCategory(undefined)).toBe("Other");
    expect(normalizeCategory("")).toBe("Other");
  });
});

describe("suggestCategory", () => {
  it("suggests from English and Malay keywords", () => {
    expect(suggestCategory("Nescafe Gold Kopi")).toBe("Beverages");
    expect(suggestCategory("Beras Faiza 5kg")).toBe("Rice Grains & Noodles");
    expect(suggestCategory("Sabun Dettol")).toBe("Cleaning & Household");
    expect(suggestCategory("Ubat Gigi Darlie")).toBe("Personal Care");
    expect(suggestCategory("Ayam Beku 1kg")).toBe("Frozen");
    expect(suggestCategory("Susu Dutch Lady")).toBe("Dairy & Eggs");
    expect(suggestCategory("Mystery item")).toBeNull();
  });
  it("is case-insensitive and word-based", () => {
    expect(suggestCategory("GREEN TEA")).toBe("Beverages");
    expect(suggestCategory("steak")).toBeNull();
  });
});
