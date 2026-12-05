/**
 * One Light & Move run (browser side, outside React): opens the front camera, waits for the face
 * detector, then for `durationMs` shows the colour schedule (through `onStep`), reads one face sample
 * per new video frame and every `devicemotion` event, and finally computes the three features.
 *
 * Raw samples live only in this closure (AGENTS.md §7); `onDone` receives the features alone.
 * `dispose()` stops everything (camera tracks, rAF loop, listener) and is safe to call more than once.
 */
import { axisSignFromGravity, lightMoveFeatures, type FaceSample, type MotionSample } from "./features";
import { MIN_STEP_MS, stepIndexAt, type HueStep } from "./schedule";
import type { FaceDetector } from "@mediapipe/tasks-vision";
import { withTimeout, type LoadedFaceDetector } from "@/lib/vision/mediapipe";
import { detectMs, nextTs, patchContext, readFace } from "./faceSample";

/** No motion event within this long after the colours start: no usable sensor → skip. */
const MOTION_GRACE_MS = 1200;
/** No face found at all by then: show a hint (not a skip). */
const FACE_HINT_MS = 3000;
/** Under this share of video frames with a face: skip. */
const MIN_FACE_RATIO = 0.5;
const VIDEO_READY_TIMEOUT_MS = 6000;
/** Waiting for the face detector (WASM ~10 MB + model), counted once the camera picture runs. */
const DETECTOR_WAIT_MS = 20_000;
/** Building the CPU detector when the GPU is slow; on timeout the GPU one is kept. */
const CPU_SWITCH_TIMEOUT_MS = 5000;
/** A change can paint a frame later than its rAF tick: keep a margin over MIN_STEP_MS (≤ 3/s as painted). */
const PAINT_MARGIN_MS = 20;
/** Slower detections than this (per frame) on the GPU: try the CPU delegate. */
const SLOW_DETECT_MS = 60;

export type LightMoveFeatures = { color_corr: number; color_lag_ms: number; size_motion_corr: number };

export type RunCallbacks = {
  onRunning(): void;
  onStep(index: number): void;
  onSecondsLeft(s: number): void;
  onFaceHint(show: boolean): void;
  onFail(message: string): void;
  onDone(features: LightMoveFeatures, durationMs: number): void;
};

export type RunConfig = {
  steps: readonly HueStep[];
  durationMs: number;
  fadeMs: number;
  video: HTMLVideoElement;
  detector: Promise<LoadedFaceDetector>;
};

export function createLightMoveRun(cfg: RunConfig, cb: RunCallbacks) {
  let disposed = false;
  let stream: MediaStream | null = null;
  let raf = 0;
  let onMotion: ((e: DeviceMotionEvent) => void) | null = null;
  /** A CPU detector this run created (the loaded one belongs to the component). */
  let ownDetector: FaceDetector | null = null;

  function dispose() {
    disposed = true;
    cancelAnimationFrame(raf);
    if (onMotion) window.removeEventListener("devicemotion", onMotion);
    onMotion = null;
    stream?.getVideoTracks?.()[0]?.removeEventListener("ended", onTrackEnded);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    cfg.video.pause();
    cfg.video.srcObject = null;
    ownDetector?.close();
    ownDetector = null;
  }

  function onTrackEnded() {
    fail("The camera stopped, so we'll skip this one.");
  }

  function fail(message: string) {
    if (disposed) return;
    dispose();
    cb.onFail(message);
  }

  async function start() {
    // The server always sends several steps; anything less can't produce colour features.
    if (cfg.steps.length < 2) return fail("We couldn't measure this one clearly, so we'll skip it.");
    if (!navigator.mediaDevices?.getUserMedia) {
      return fail("This browser can't open the camera here, so we'll skip this one.");
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
    } catch {
      return fail("We couldn't open the front camera, so we'll skip this one.");
    }
    if (disposed) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    const video = cfg.video;
    // The camera going away mid-test (OS, incoming call) would freeze the picture: skip instead.
    stream.getVideoTracks?.()[0]?.addEventListener("ended", onTrackEnded);
    video.srcObject = stream;
    video.play().catch(() => {});
    if (!(await videoReady(video, VIDEO_READY_TIMEOUT_MS))) {
      return fail("The camera picture didn't start, so we'll skip this one.");
    }
    let loaded: LoadedFaceDetector;
    try {
      loaded = await withTimeout(cfg.detector, DETECTOR_WAIT_MS);
    } catch {
      return fail("The face finder didn't load in time, so we'll skip this one.");
    }
    if (disposed) return;
    const ctx = patchContext();
    if (!ctx) return fail("This browser can't read the camera picture, so we'll skip this one.");
    // Warm up (the first inference compiles GPU programs) and time it: a slow GPU (software rendering,
    // weak phones) would freeze the colours, so switch to the CPU delegate when it is faster.
    let detector = loaded.detector;
    const gpuMs = detectMs(detector, video, ctx);
    if (loaded.delegate === "GPU" && gpuMs > SLOW_DETECT_MS) {
      try {
        const making = loaded.makeCpu();
        making.catch(() => {});
        const cpu = await withTimeout(making, CPU_SWITCH_TIMEOUT_MS).catch((e: unknown) => {
          making.then((d) => d.close(), () => {}); // arrived too late: free it
          throw e;
        });
        if (disposed) return cpu.close();
        if (detectMs(cpu, video, ctx) < gpuMs) {
          ownDetector = cpu;
          detector = cpu;
        } else cpu.close();
      } catch {
        // keep the GPU detector
      }
    }
    await nextFrame();
    if (disposed) return;
    // Locked only now, once auto white balance has had time to settle on the face.
    lockWhiteBalance(stream);
    begin(detector, ctx);
  }

  function begin(detector: FaceDetector, ctx: CanvasRenderingContext2D) {
    const video = cfg.video;
    const face: FaceSample[] = [];
    const motion: MotionSample[] = [];
    const gravity: { gy: number; gz: number }[] = [];
    let frames = 0;
    let lastVideoTime = -1;
    let shownStep = -1;
    // What was actually shown and when (a stalled frame can delay a change): the features use this.
    const shown: HueStep[] = [];
    let shownSeconds = -1;
    let hint = false;
    const t0 = performance.now();

    onMotion = (e: DeviceMotionEvent) => {
      const lin = e.acceleration;
      const g = e.accelerationIncludingGravity;
      const src = lin && lin.z !== null ? lin : g && g.z !== null ? g : null;
      if (!src) return;
      motion.push({ t: performance.now() - t0, ax: src.x ?? 0, ay: src.y ?? 0, az: src.z ?? 0 });
      if (g && g.y !== null && g.z !== null) gravity.push({ gy: g.y, gz: g.z });
    };
    window.addEventListener("devicemotion", onMotion);
    cb.onRunning();

    const tick = () => {
      if (disposed) return;
      try {
        step();
      } catch {
        fail("Something went wrong with the camera, so we'll skip this one.");
      }
    };

    const step = () => {
      const now = performance.now();
      const t = now - t0;
      if (t >= cfg.durationMs) return finish(t);

      // Next colour, unless the last change was under MIN_STEP_MS ago (≤ 3 changes/s even after a stall).
      const i = Math.min(cfg.steps.length - 1, Math.max(0, stepIndexAt(cfg.steps, t)));
      const lastChange = shown[shown.length - 1];
      if (i !== shownStep && (!lastChange || t - lastChange.t >= MIN_STEP_MS + PAINT_MARGIN_MS)) {
        shownStep = i;
        shown.push({ t, hue: cfg.steps[i].hue });
        cb.onStep(i);
      }
      const s = Math.ceil((cfg.durationMs - t) / 1000);
      if (s !== shownSeconds) cb.onSecondsLeft((shownSeconds = s));

      if (t > MOTION_GRACE_MS && motion.length === 0) {
        return fail("We can't read your phone's motion sensors, so we'll skip this one.");
      }

      if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        frames++;
        const r = readFace(detector, video, nextTs(), ctx);
        if (r) face.push({ t, ...r });
      }
      const wantHint = t > FACE_HINT_MS && face.length === 0;
      if (wantHint !== hint) cb.onFaceHint((hint = wantHint));
      raf = requestAnimationFrame(tick);
    };

    // Exactly one of onFail / onDone: the outcome is decided before dispose(), because fail() is
    // silent once the run is disposed.
    function finish(elapsed: number) {
      if (frames === 0 || face.length / frames < MIN_FACE_RATIO) {
        return fail("We couldn't see your face for most of the test, so we'll skip this one.");
      }
      let f: ReturnType<typeof lightMoveFeatures> = null;
      try {
        f = lightMoveFeatures(face, motion, shown, {
          fadeMs: cfg.fadeMs,
          axisSign: axisSignFromGravity(gravity),
        });
      } catch {
        f = null;
      }
      if (!f) return fail("We couldn't measure this one clearly, so we'll skip it.");
      dispose();
      cb.onDone(f, Math.round(elapsed));
    }

    raf = requestAnimationFrame(tick);
  }

  return {
    start: () =>
      start().catch(() => fail("Something went wrong with the camera, so we'll skip this one.")),
    dispose,
  };
}

/**
 * Auto white balance would slowly cancel the screen's tint on the skin: lock it where the camera allows
 * (Chrome on Android exposes whiteBalanceMode; elsewhere this does nothing).
 */
function lockWhiteBalance(stream: MediaStream) {
  const track = stream.getVideoTracks?.()[0];
  const caps = track?.getCapabilities?.() as { whiteBalanceMode?: string[] } | undefined;
  if (!track || !caps?.whiteBalanceMode?.includes("manual")) return;
  track
    .applyConstraints({ advanced: [{ whiteBalanceMode: "manual" } as MediaTrackConstraintSet] })
    .catch(() => {});
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function videoReady(video: HTMLVideoElement, timeoutMs: number): Promise<boolean> {
  if (video.readyState >= 2 && video.videoWidth > 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      clearTimeout(timer);
      video.removeEventListener("loadeddata", onData);
      resolve(ok);
    };
    const onData = () => done(true);
    const timer = setTimeout(() => done(false), timeoutMs);
    video.addEventListener("loadeddata", onData);
  });
}

