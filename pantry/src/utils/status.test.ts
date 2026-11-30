import { describe, expect, it } from "vitest";
import { cycleStatus, getStatusLabel } from "./status";

describe("cycleStatus", () => {
  it("cycles in_stock → low → out → in_stock", () => {
    expect(cycleStatus("in_stock")).toBe("low");
    expect(cycleStatus("low")).toBe("out");
    expect(cycleStatus("out")).toBe("in_stock");
  });
});

describe("getStatusLabel", () => {
  it("returns human labels", () => {
    expect(getStatusLabel("in_stock")).toBe("In Stock");
    expect(getStatusLabel("low")).toBe("Low");
    expect(getStatusLabel("out")).toBe("Out");
  });
});
