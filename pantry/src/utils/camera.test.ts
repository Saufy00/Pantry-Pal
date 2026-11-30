import { describe, expect, it } from "vitest";
import { classifyCameraError, getCameraScore, sortCameras } from "./camera";

describe("getCameraScore", () => {
  it("penalises front cameras", () => {
    expect(getCameraScore("Front Camera")).toBe(-100);
  });

  it("prefers rear/back/environment labels", () => {
    expect(getCameraScore("camera2 0, facing back")).toBeGreaterThan(getCameraScore("webcam"));
    expect(getCameraScore("Environment")).toBe(50);
    expect(getCameraScore("rear")).toBe(50);
  });

  it("prefers lower camera numbers", () => {
    expect(getCameraScore("camera 0")).toBeGreaterThan(getCameraScore("camera 3"));
  });
});

describe("sortCameras", () => {
  it("orders rear main lens first and front last, without mutating input", () => {
    const input = [
      { label: "Camera 1 front" },
      { label: "Camera 2 back" },
      { label: "Camera 0 back" },
    ];
    const copy = [...input];
    const sorted = sortCameras(input);
    expect(sorted.map((d) => d.label)).toEqual([
      "Camera 0 back",
      "Camera 2 back",
      "Camera 1 front",
    ]);
    expect(input).toEqual(copy);
  });

  // Known quirk: on Chrome Android labels ("camera2 0, facing back") the regex
  // captures the "2" of "camera2", so all rear lenses tie and the lens-number
  // preference has no effect. Documented here; behaviour intentionally unchanged.
  it("ties rear lenses on Chrome Android style labels", () => {
    expect(getCameraScore("camera2 0, facing back")).toBe(getCameraScore("camera2 2, facing back"));
  });
});

describe("classifyCameraError", () => {
  it("detects permission errors", () => {
    expect(classifyCameraError(new Error("Permission denied")).type).toBe("permission_denied");
    expect(classifyCameraError(new Error("NotAllowedError: not allowed")).type).toBe(
      "permission_denied",
    );
  });

  it("detects busy camera", () => {
    expect(classifyCameraError(new Error("Could not start video source: not readable")).type).toBe(
      "camera_in_use",
    );
    expect(classifyCameraError(new Error("Device in use")).type).toBe("camera_in_use");
  });

  it("falls back to unknown and keeps the raw message", () => {
    const e = classifyCameraError(new Error("OverconstrainedError"));
    expect(e.type).toBe("unknown");
    expect(e.message).toBe("Error: OverconstrainedError");
  });

  it("handles non-Error values", () => {
    expect(classifyCameraError("boom").message).toBe("Error: boom");
    expect(classifyCameraError(undefined).type).toBe("unknown");
  });
});
