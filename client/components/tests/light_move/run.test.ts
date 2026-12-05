// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The detector and the feature maths are tested elsewhere: here only the run's wiring and timing.
const mocks = vi.hoisted(() => ({
  readFace: vi.fn(),
  lightMoveFeatures: vi.fn(),
}));
vi.mock("./vision/faceDetector", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./vision/faceDetector")>()),
  detectMs: () => 5,
  patchContext: () => ({}),
  readFace: mocks.readFace,
}));
vi.mock("./features", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./features")>()),
  lightMoveFeatures: mocks.lightMoveFeatures,
}));

import { createLightMoveRun, type RunCallbacks } from "./run";
import type { LoadedDetector } from "./vision/faceDetector";

let now = 0;
let rafQueue: FrameRequestCallback[] = [];
const stop = vi.fn();

function fakeVideo() {
  return {
    readyState: 2,
    videoWidth: 640,
    videoHeight: 480,
    currentTime: 0,
    srcObject: null as unknown,
    play: () => Promise.resolve(),
    pause: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

const loaded: LoadedDetector = {
  detector: { close: vi.fn() } as unknown as LoadedDetector["detector"],
  delegate: "CPU",
  makeCpu: () => Promise.reject(new Error("n/a")),
};

function callbacks() {
  return {
    onRunning: vi.fn(),
    onStep: vi.fn(),
    onSecondsLeft: vi.fn(),
    onFaceHint: vi.fn(),
    onFail: vi.fn(),
    onDone: vi.fn(),
  } satisfies RunCallbacks;
}

function motionEvent() {
  return Object.assign(new Event("devicemotion"), {
    acceleration: { x: 0, y: 0, z: 0.2 },
    accelerationIncludingGravity: { x: 0, y: 9, z: 3 },
  });
}

/** Advance the clock by `ms`, deliver motion, move the video on, run the queued animation frames. */
function frame(video: ReturnType<typeof fakeVideo>, ms: number, motion = true) {
  now += ms;
  video.currentTime += ms / 1000;
  if (motion) window.dispatchEvent(motionEvent());
  const q = rafQueue;
  rafQueue = [];
  q.forEach((cb) => cb(now));
}

async function startRun(steps = [{ t: 0, hue: 200 }, { t: 1000, hue: 100 }, { t: 2000, hue: 260 }], durationMs = 3000) {
  const video = fakeVideo();
  const cb = callbacks();
  const run = createLightMoveRun(
    { steps, durationMs, fadeMs: 0, video: video as unknown as HTMLVideoElement, detector: Promise.resolve(loaded) },
    cb,
  );
  void run.start();
  for (let i = 0; i < 20 && !cb.onRunning.mock.calls.length && !cb.onFail.mock.calls.length; i++) {
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    frame(video, 0, false); // the warm-up waits for one animation frame
  }
  return { video, cb, run };
}

beforeEach(() => {
  now = 0;
  rafQueue = [];
  stop.mockClear();
  mocks.readFace.mockReset().mockReturnValue({ box_w: 0.3, skin_rgb: [180, 140, 120] });
  mocks.lightMoveFeatures.mockReset().mockReturnValue({ color_corr: 0.9, color_lag_ms: 150, size_motion_corr: 0.8 });
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => rafQueue.push(cb));
  vi.stubGlobal("cancelAnimationFrame", () => {});
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: vi.fn(() => Promise.resolve({ getTracks: () => [{ stop }], getVideoTracks: () => [] })) },
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("createLightMoveRun", () => {
  it("runs the schedule, then hands over the features once and stops the camera", async () => {
    const { video, cb } = await startRun();
    expect(cb.onRunning).toHaveBeenCalledTimes(1);
    for (let t = 0; t < 3100; t += 33) frame(video, 33);
    expect(cb.onFail).not.toHaveBeenCalled();
    expect(cb.onDone).toHaveBeenCalledTimes(1);
    const [features, ms] = cb.onDone.mock.calls[0];
    expect(Object.keys(features).sort()).toEqual(["color_corr", "color_lag_ms", "size_motion_corr"]);
    expect(ms).toBeGreaterThanOrEqual(3000);
    expect(cb.onStep.mock.calls.map((c) => c[0])).toEqual([0, 1, 2]);
    // The features get the face samples, the motion samples and the steps as actually shown.
    const [face, motion, shown] = mocks.lightMoveFeatures.mock.calls[0];
    expect(face.length).toBeGreaterThan(50);
    expect(motion.length).toBeGreaterThan(50);
    expect(shown.map((s: { hue: number }) => s.hue)).toEqual([200, 100, 260]);
    expect(stop).toHaveBeenCalled();
    expect(video.srcObject).toBeNull();
  });

  it("keeps changes ≥ 334 ms apart even after a stalled frame", async () => {
    const steps = [{ t: 0, hue: 200 }, { t: 500, hue: 100 }, { t: 900, hue: 260 }];
    const { video, cb } = await startRun(steps);
    frame(video, 16);
    frame(video, 800); // stall: step 1 shows at ~816 ms, step 2 is due at 900
    for (let t = 0; t < 2500; t += 16) frame(video, 16);
    const shown = mocks.lightMoveFeatures.mock.calls[0][2] as { t: number }[];
    expect(shown).toHaveLength(3);
    for (let i = 1; i < shown.length; i++) expect(shown[i].t - shown[i - 1].t).toBeGreaterThanOrEqual(334);
    expect(cb.onDone).toHaveBeenCalledTimes(1);
  });

  it("fails (→ skip) when no motion event arrives in the first second", async () => {
    const { video, cb } = await startRun();
    for (let t = 0; t < 1500; t += 33) frame(video, 33, false);
    expect(cb.onFail).toHaveBeenCalledTimes(1);
    expect(cb.onFail.mock.calls[0][0]).toMatch(/motion sensors/);
    expect(cb.onDone).not.toHaveBeenCalled();
    expect(stop).toHaveBeenCalled();
  });

  it("fails when the face is missing in most frames", async () => {
    let n = 0;
    mocks.readFace.mockImplementation(() => (n++ % 5 === 0 ? { box_w: 0.3, skin_rgb: [180, 140, 120] } : null));
    const { video, cb } = await startRun();
    for (let t = 0; t < 3100; t += 33) frame(video, 33);
    expect(cb.onFail).toHaveBeenCalledTimes(1);
    expect(cb.onFail.mock.calls[0][0]).toMatch(/see your face/);
    expect(cb.onFaceHint).not.toHaveBeenCalledWith(true); // hint only when no face at all
    expect(cb.onDone).not.toHaveBeenCalled();
  });

  it("shows the face hint when no face is seen after 3 s, and skips at the end", async () => {
    mocks.readFace.mockReturnValue(null);
    const { video, cb } = await startRun(undefined, 4000);
    for (let t = 0; t < 3500; t += 33) frame(video, 33);
    expect(cb.onFaceHint).toHaveBeenCalledWith(true);
    for (let t = 0; t < 700; t += 33) frame(video, 33);
    expect(cb.onFail.mock.calls[0][0]).toMatch(/see your face/);
  });

  it("fails (→ skip) when something throws during the run", async () => {
    const { video, cb } = await startRun();
    mocks.readFace.mockImplementation(() => {
      throw new Error("canvas");
    });
    frame(video, 33);
    expect(cb.onFail).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalled();
  });

  it("fails exactly once when the feature maths throws at the end", async () => {
    mocks.lightMoveFeatures.mockImplementation(() => {
      throw new Error("maths");
    });
    const { video, cb } = await startRun();
    for (let t = 0; t < 3100; t += 33) frame(video, 33);
    expect(cb.onFail).toHaveBeenCalledTimes(1);
    expect(cb.onDone).not.toHaveBeenCalled();
    expect(stop).toHaveBeenCalled();
  });

  it("fails when the camera track ends mid-run", async () => {
    const track = Object.assign(new EventTarget(), { stop });
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn(() => Promise.resolve({ getTracks: () => [track], getVideoTracks: () => [track] })) },
    });
    const { video, cb } = await startRun();
    frame(video, 33);
    track.dispatchEvent(new Event("ended"));
    expect(cb.onFail).toHaveBeenCalledTimes(1);
    expect(cb.onFail.mock.calls[0][0]).toMatch(/camera stopped/);
    expect(stop).toHaveBeenCalled();
    for (let t = 0; t < 3100; t += 33) frame(video, 33);
    expect(cb.onDone).not.toHaveBeenCalled();
  });

  it("stops a camera stream that arrives after dispose (unmount during getUserMedia)", async () => {
    let resolveStream: (s: unknown) => void = () => {};
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn(() => new Promise((r) => (resolveStream = r))) },
    });
    const video = fakeVideo();
    const cb = callbacks();
    const run = createLightMoveRun(
      { steps: [{ t: 0, hue: 200 }, { t: 1000, hue: 100 }], durationMs: 3000, fadeMs: 0, video: video as unknown as HTMLVideoElement, detector: Promise.resolve(loaded) },
      cb,
    );
    const started = run.start();
    run.dispose();
    resolveStream({ getTracks: () => [{ stop }], getVideoTracks: () => [] });
    await started;
    expect(stop).toHaveBeenCalled();
    expect(video.srcObject).toBeNull();
    expect(cb.onRunning).not.toHaveBeenCalled();
    expect(cb.onFail).not.toHaveBeenCalled();
  });

  it("stops the camera when disposed while waiting for the detector", async () => {
    let resolveDetector: (d: LoadedDetector) => void = () => {};
    const video = fakeVideo();
    const cb = callbacks();
    const run = createLightMoveRun(
      {
        steps: [{ t: 0, hue: 200 }, { t: 1000, hue: 100 }],
        durationMs: 3000,
        fadeMs: 0,
        video: video as unknown as HTMLVideoElement,
        detector: new Promise((r) => (resolveDetector = r)),
      },
      cb,
    );
    const started = run.start();
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    expect(video.srcObject).not.toBeNull(); // camera open, waiting for the detector
    run.dispose();
    expect(stop).toHaveBeenCalled();
    resolveDetector(loaded);
    await started;
    expect(cb.onRunning).not.toHaveBeenCalled();
    expect(cb.onFail).not.toHaveBeenCalled();
  });

  it("fails when a feature can't be computed", async () => {
    mocks.lightMoveFeatures.mockReturnValue(null);
    const { video, cb } = await startRun();
    for (let t = 0; t < 3100; t += 33) frame(video, 33);
    expect(cb.onFail).toHaveBeenCalledTimes(1);
    expect(cb.onDone).not.toHaveBeenCalled();
  });

  it("fails at once on a schedule with no colour change, before opening the camera", async () => {
    const { cb } = await startRun([{ t: 0, hue: 200 }]);
    expect(cb.onFail).toHaveBeenCalledTimes(1);
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
  });

  it("dispose stops the camera and the loop; nothing is reported afterwards", async () => {
    const { video, cb, run } = await startRun();
    frame(video, 33);
    run.dispose();
    run.dispose();
    for (let t = 0; t < 3100; t += 33) frame(video, 33);
    expect(stop).toHaveBeenCalled();
    expect(cb.onDone).not.toHaveBeenCalled();
    expect(cb.onFail).not.toHaveBeenCalled();
  });
});
