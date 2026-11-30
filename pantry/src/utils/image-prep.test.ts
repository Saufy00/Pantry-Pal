import { describe, expect, it } from "vitest";
import { computeScaledSize } from "./image-prep";

describe("computeScaledSize", () => {
  it("downscales landscape to the max edge", () => {
    expect(computeScaledSize(4000, 3000)).toEqual({ width: 1024, height: 768 });
  });
  it("downscales portrait to the max edge", () => {
    expect(computeScaledSize(3000, 4000)).toEqual({ width: 768, height: 1024 });
  });
  it("never upscales", () => {
    expect(computeScaledSize(800, 600)).toEqual({ width: 800, height: 600 });
  });
  it("keeps a minimum of 1px per side", () => {
    expect(computeScaledSize(1, 5000)).toEqual({ width: 1, height: 1024 });
  });
  it("leaves an exact-fit image unchanged", () => {
    expect(computeScaledSize(1024, 1024)).toEqual({ width: 1024, height: 1024 });
  });
});
