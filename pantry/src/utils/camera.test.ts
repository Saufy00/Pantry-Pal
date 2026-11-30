import { describe, expect, it } from "vitest";
import {
  buildConstraintAttempts,
  classifyCameraError,
  describeConstraints,
  findCameraIndex,
  getCameraScore,
  isConstraintError,
  sortCameras,
} from "./camera";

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

  it("reads the lens number on Chrome Android style labels", () => {
    expect(getCameraScore("camera2 0, facing back")).toBe(70);
    expect(getCameraScore("camera2 0, facing back")).toBeGreaterThan(
      getCameraScore("camera2 2, facing back"),
    );
  });

  it("puts the main rear lens first on a typical Android phone", () => {
    const sorted = sortCameras([
      { label: "camera2 1, facing front" },
      { label: "camera2 3, facing back" },
      { label: "camera2 2, facing back" },
      { label: "camera2 0, facing back" },
    ]);
    expect(sorted.map((d) => d.label)).toEqual([
      "camera2 0, facing back",
      "camera2 2, facing back",
      "camera2 3, facing back",
      "camera2 1, facing front",
    ]);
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

describe("buildConstraintAttempts", () => {
  it("never uses an exact device id when none is known (pre-permission)", () => {
    const attempts = buildConstraintAttempts(null);
    expect(JSON.stringify(attempts)).not.toContain("exact");
    expect(attempts[0]).toEqual({ video: { facingMode: { ideal: "environment" } } });
    expect(attempts.at(-1)).toEqual({ video: true });
  });

  it("treats an empty id like no id", () => {
    expect(buildConstraintAttempts("")).toEqual(buildConstraintAttempts(null));
  });

  it("tries the exact id first, then loosens", () => {
    const attempts = buildConstraintAttempts("abc");
    expect(attempts).toHaveLength(3);
    expect(attempts[0]).toEqual({ video: { deviceId: { exact: "abc" } } });
  });
});

describe("isConstraintError", () => {
  it("matches constraint-style failures only", () => {
    expect(isConstraintError({ name: "OverconstrainedError" })).toBe(true);
    expect(isConstraintError({ name: "NotFoundError" })).toBe(true);
    expect(isConstraintError({ name: "NotAllowedError" })).toBe(false);
    expect(isConstraintError({ name: "NotReadableError" })).toBe(false);
    expect(isConstraintError(null)).toBe(false);
  });
});

describe("findCameraIndex", () => {
  const devices = [{ deviceId: "a" }, { deviceId: "b" }];
  it("finds the active camera", () => expect(findCameraIndex(devices, "b")).toBe(1));
  it("returns -1 when unknown or empty", () => {
    expect(findCameraIndex(devices, "zzz")).toBe(-1);
    expect(findCameraIndex(devices, "")).toBe(-1);
    expect(findCameraIndex(devices, undefined)).toBe(-1);
  });
});

describe("classifyCameraError constraint detail", () => {
  it("appends the failing constraint from an OverconstrainedError", () => {
    const err = { name: "OverconstrainedError", message: "", constraint: "deviceId", toString: () => "OverconstrainedError" };
    expect(classifyCameraError(err).message).toBe("Error: OverconstrainedError (constraint: deviceId)");
  });
});

describe("describeConstraints", () => {
  it("labels each attempt", () => {
    expect(buildConstraintAttempts("abc").map(describeConstraints)).toEqual(["deviceId", "facingMode", "any"]);
  });
});
