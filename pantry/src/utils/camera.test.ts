import { describe, expect, it } from "vitest";
import {
  buildConstraintAttempts,
  cameraTimeoutError,
  isRetryableOpenError,
  pickPreferredCamera,
  classifyCameraError,
  describeConstraints,
  findCameraIndex,
  getCameraScore,
  isConstraintError,
  meanLuma,
  nextUntriedCamera,
  sortCameras,
  BLACK_FRAME_LUMA,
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
  it("never uses facingMode, which freezes some Android devices", () => {
    expect(JSON.stringify(buildConstraintAttempts(null))).not.toContain("facingMode");
    expect(JSON.stringify(buildConstraintAttempts("abc"))).not.toContain("facingMode");
  });

  it("asks for any camera when no id is known (pre-permission)", () => {
    expect(buildConstraintAttempts(null)).toEqual([{ video: true }]);
  });

  it("treats an empty id like no id", () => {
    expect(buildConstraintAttempts("")).toEqual(buildConstraintAttempts(null));
  });

  it("tries the exact id first, then any camera", () => {
    expect(buildConstraintAttempts("abc")).toEqual([
      { video: { deviceId: { exact: "abc" } } },
      { video: true },
    ]);
  });
});

describe("isRetryableOpenError", () => {
  it("retries on constraint errors and timeouts, not permission/busy errors", () => {
    expect(isRetryableOpenError(cameraTimeoutError())).toBe(true);
    expect(isRetryableOpenError({ name: "OverconstrainedError" })).toBe(true);
    expect(isRetryableOpenError({ name: "NotAllowedError" })).toBe(false);
    expect(isRetryableOpenError({ name: "NotReadableError" })).toBe(false);
  });

  it("keeps the driver-freeze message for the user", () => {
    expect(classifyCameraError(cameraTimeoutError()).message).toContain("timed out");
  });
});

describe("pickPreferredCamera", () => {
  it("prefers the main rear lens", () => {
    expect(
      pickPreferredCamera(
        sortCameras([
          { deviceId: "front", label: "camera2 1, facing front" },
          { deviceId: "wide", label: "camera2 2, facing back" },
          { deviceId: "main", label: "camera2 0, facing back" },
        ]),
      ),
    ).toBe("main");
  });

  it("falls back to the only camera, even a front one", () => {
    expect(pickPreferredCamera([{ deviceId: "f", label: "Front camera" }])).toBe("f");
  });

  it("returns null with no cameras", () => expect(pickPreferredCamera([])).toBeNull());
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
    expect(buildConstraintAttempts("abc").map(describeConstraints)).toEqual(["deviceId", "any"]);
  });
});

describe("meanLuma", () => {
  const frame = (r: number, g: number, b: number, n = 4) =>
    Array.from({ length: n }, () => [r, g, b, 255]).flat();

  it("is 0 for black and ~255 for white", () => {
    expect(meanLuma(frame(0, 0, 0))).toBe(0);
    expect(meanLuma(frame(255, 255, 255))).toBeCloseTo(255);
  });

  it("flags near-black sensor noise as black but not a dim room", () => {
    expect(meanLuma(frame(3, 4, 2))).toBeLessThan(BLACK_FRAME_LUMA);
    expect(meanLuma(frame(40, 35, 30))).toBeGreaterThan(BLACK_FRAME_LUMA);
  });

  it("handles empty input", () => expect(meanLuma([])).toBe(0));
});

describe("nextUntriedCamera", () => {
  const cams = sortCameras([
    { deviceId: "front", label: "camera2 1, facing front" },
    { deviceId: "wide", label: "camera2 2, facing back" },
    { deviceId: "main", label: "camera2 0, facing back" },
  ]);

  it("returns the best untried rear camera", () => {
    expect(nextUntriedCamera(cams, new Set())).toBe("main");
    expect(nextUntriedCamera(cams, new Set(["main"]))).toBe("wide");
  });

  it("never falls back to the front camera", () => {
    expect(nextUntriedCamera(cams, new Set(["main", "wide"]))).toBeNull();
  });
});
