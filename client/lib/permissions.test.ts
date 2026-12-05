import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cameraUnavailableReason, openedCameraLabel, requestCamera, requestMotion } from "./permissions";

// Node has no browser: give each test a minimal `window` that is a real EventTarget with timers.
type FakeWindow = EventTarget & Record<string, unknown>;

function fakeWindow(extra: Record<string, unknown> = {}): FakeWindow {
  const w = new EventTarget() as FakeWindow;
  Object.assign(w, {
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    isSecureContext: true,
    ...extra,
  });
  return w;
}

function motionEvent(x: number | null, y: number | null = null, z: number | null = null): Event {
  return Object.assign(new Event("devicemotion"), { accelerationIncludingGravity: { x, y, z } });
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("requestMotion", () => {
  it("is unavailable when the browser has no DeviceMotionEvent", async () => {
    vi.stubGlobal("window", fakeWindow());
    await expect(requestMotion()).resolves.toBe("unavailable");
  });

  it("iOS: passes through granted and denied", async () => {
    for (const answer of ["granted", "denied"] as const) {
      const requestPermission = vi.fn().mockResolvedValue(answer);
      vi.stubGlobal("window", fakeWindow({ DeviceMotionEvent: { requestPermission } }));
      await expect(requestMotion()).resolves.toBe(answer);
      expect(requestPermission).toHaveBeenCalledOnce();
    }
  });

  it("iOS: requestPermission is called synchronously, before any await (user-gesture rule)", () => {
    const requestPermission = vi.fn().mockResolvedValue("granted");
    vi.stubGlobal("window", fakeWindow({ DeviceMotionEvent: { requestPermission } }));
    void requestMotion(new Promise(() => {})); // camera prompt still open
    expect(requestPermission).toHaveBeenCalledOnce();
  });

  it('"prompt" answer falls back to probing the sensor', async () => {
    const w = fakeWindow({ DeviceMotionEvent: { requestPermission: vi.fn().mockResolvedValue("prompt") } });
    vi.stubGlobal("window", w);
    const result = requestMotion();
    await vi.advanceTimersByTimeAsync(0);
    w.dispatchEvent(motionEvent(0.1, 9.8, 0));
    await expect(result).resolves.toBe("granted");
  });

  it("a throwing requestPermission falls back to the probe, which times out to unavailable", async () => {
    const w = fakeWindow({ DeviceMotionEvent: { requestPermission: vi.fn().mockRejectedValue(new Error("no")) } });
    vi.stubGlobal("window", w);
    const result = requestMotion();
    await vi.advanceTimersByTimeAsync(1200);
    await expect(result).resolves.toBe("unavailable");
  });

  it("Android/desktop: ignores all-null sensor data (desktop Chrome) and times out", async () => {
    const w = fakeWindow({ DeviceMotionEvent: {} });
    vi.stubGlobal("window", w);
    const result = requestMotion();
    await vi.advanceTimersByTimeAsync(0);
    w.dispatchEvent(motionEvent(null, null, null));
    await vi.advanceTimersByTimeAsync(1200);
    await expect(result).resolves.toBe("unavailable");
  });

  it("Android/desktop: the probe starts only after the camera prompt settles", async () => {
    const w = fakeWindow({ DeviceMotionEvent: {} });
    vi.stubGlobal("window", w);
    let settle = () => {};
    const result = requestMotion(new Promise<void>((r) => (settle = r)));
    let done = false;
    void result.then(() => (done = true));
    await vi.advanceTimersByTimeAsync(10_000); // a slow answer to the camera prompt
    expect(done).toBe(false);
    settle();
    await vi.advanceTimersByTimeAsync(0);
    w.dispatchEvent(motionEvent(0, 0, 9.8));
    await expect(result).resolves.toBe("granted");
  });

  it("a rejected camera prompt still lets the probe run", async () => {
    const w = fakeWindow({ DeviceMotionEvent: {} });
    vi.stubGlobal("window", w);
    const result = requestMotion(Promise.reject(new Error("camera failed")));
    await vi.advanceTimersByTimeAsync(0);
    w.dispatchEvent(motionEvent(1));
    await expect(result).resolves.toBe("granted");
  });
});

describe("requestCamera", () => {
  const withCamera = (getUserMedia: unknown, secure = true) => {
    vi.stubGlobal("window", fakeWindow({ isSecureContext: secure }));
    vi.stubGlobal("navigator", { mediaDevices: getUserMedia ? { getUserMedia } : undefined });
  };

  it("is unavailable on an insecure page, without asking", async () => {
    const getUserMedia = vi.fn();
    withCamera(getUserMedia, false);
    await expect(requestCamera()).resolves.toBe("unavailable");
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("is unavailable when the browser has no mediaDevices", async () => {
    withCamera(undefined);
    await expect(requestCamera()).resolves.toBe("unavailable");
  });

  it("granted: asks for the front camera without audio and closes the stream at once", async () => {
    const stop = vi.fn();
    const getUserMedia = vi.fn().mockResolvedValue({
      getTracks: () => [{ stop }, { stop }],
      getVideoTracks: () => [{ label: "FaceTime HD Camera" }],
    });
    withCamera(getUserMedia);
    await expect(requestCamera()).resolves.toBe("granted");
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: "user" }, audio: false });
    expect(stop).toHaveBeenCalledTimes(2);
    // Only the opened camera's label is kept for the virtual-camera check, not every device's.
    expect(openedCameraLabel()).toBe("FaceTime HD Camera");
  });

  it.each([
    ["NotAllowedError", "denied"],
    ["SecurityError", "denied"],
    ["NotFoundError", "unavailable"],
    ["OverconstrainedError", "unavailable"],
  ])("maps %s to %s", async (name, expected) => {
    withCamera(vi.fn().mockRejectedValue(new DOMException("x", name)));
    await expect(requestCamera()).resolves.toBe(expected);
  });
});

describe("cameraUnavailableReason", () => {
  it.each([
    [false, { getUserMedia: () => {} }, "insecure"],
    [true, undefined, "no_api"],
    [true, { getUserMedia: () => {} }, "no_camera"],
  ] as const)("secure=%s, mediaDevices=%o → %s", (secure, mediaDevices, expected) => {
    vi.stubGlobal("window", fakeWindow({ isSecureContext: secure }));
    vi.stubGlobal("navigator", { mediaDevices });
    expect(cameraUnavailableReason()).toBe(expected);
  });
});
