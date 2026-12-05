/**
 * Shared MediaPipe loader for the camera tests (Hand Over Face: landmarkers; Light & Move: face detector).
 *
 * Assets come from public CDNs, not from this repo: the WASM alone is 15 MB and the models ~11 MB, too much
 * binary for git, and a copy-at-install step would need package.json changes. Tests skip after a load timeout.
 * To self-host (e.g. venue Wi-Fi blocks a CDN), put the files in public/mediapipe/ and point these URLs there.
 * - WASM runtime: jsDelivr, pinned to the installed @mediapipe/tasks-vision version (JS and WASM must match).
 * - Models: Google's MediaPipe model bucket (float16, version 1).
 * Only these files are downloaded. Nothing is ever uploaded: frames go from the <video> straight into WASM,
 * and MediaPipe's built-in usage logging is answered locally (blockMediaPipeTelemetry).
 *
 * Landmarkers are cached singletons, so a preload and the real start share one download. Close them
 * with `closeLandmarkers()` when the test unmounts (only one camera test is on screen at a time).
 * The face detector is not cached: its caller closes it (see `loadFaceDetector`).
 * GPU delegate on hardware WebGL2, CPU on software renderers or when GPU creation fails.
 */
import type { FaceDetector, FaceLandmarker, FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";

/** Must equal the installed package version (checked by vision.test.ts). */
export const TASKS_VISION_VERSION = "1.3.0";
export const WASM_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/wasm`;
export const MODEL_URLS = {
  face: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
  hand: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
  faceDetector:
    "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
} as const;

type Fileset = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;
type Delegate = "GPU" | "CPU";
/** A cached load: one promise shared by every caller; dropped on failure so a later call retries. */
type Slot<T> = { p: Promise<T> | null };

/**
 * MediaPipe Tasks posts usage metrics (task name, timings: no images or landmarks) to this Google
 * endpoint, with no option to turn it off. We answer those calls locally instead, so the camera
 * tests send nothing anywhere except the computed features.
 */
const TELEMETRY_URL = "https://odml.pa.googleapis.com/";
let telemetryBlocked = false;

export function blockMediaPipeTelemetry(): void {
  if (telemetryBlocked || typeof window === "undefined") return;
  telemetryBlocked = true;
  const realFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith(TELEMETRY_URL)) return Promise.resolve(new Response(null, { status: 204 }));
    return realFetch(input, init);
  };
}

const tasksVision = () => {
  blockMediaPipeTelemetry();
  return import("@mediapipe/tasks-vision");
};
const fileset: Slot<Fileset> = { p: null };
const face: Slot<FaceLandmarker> = { p: null };
const hand: Slot<HandLandmarker> = { p: null };

function once<T>(slot: Slot<T>, load: () => Promise<T>): Promise<T> {
  if (slot.p) return slot.p;
  const p = load();
  slot.p = p;
  p.catch(() => {
    if (slot.p === p) slot.p = null;
  });
  return p;
}

const loadFileset = () => once(fileset, () => tasksVision().then((v) => v.FilesetResolver.forVisionTasks(WASM_BASE)));

async function fetchModel(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`model download failed: ${res.status} ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Software WebGL (headless browsers, VMs, blocklisted GPUs): the GPU delegate there is far slower than CPU. */
const SOFTWARE_GL = /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render/i;
let gpuUsable: boolean | null = null;

function hasHardwareWebGl2(): boolean {
  if (gpuUsable !== null) return gpuUsable;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    const renderer = gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : "";
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    gpuUsable = gl !== null && !SOFTWARE_GL.test(renderer);
  } catch {
    gpuUsable = false;
  }
  return gpuUsable;
}

/**
 * GPU delegate on real graphics hardware, CPU otherwise or if GPU creation fails; reports which one
 * it used. The model is downloaded once and handed to both attempts, so a GPU failure doesn't
 * download it twice.
 */
async function withFallback<T>(create: (delegate: Delegate) => Promise<T>): Promise<{ value: T; delegate: Delegate }> {
  if (!hasHardwareWebGl2()) return { value: await create("CPU"), delegate: "CPU" };
  try {
    return { value: await create("GPU"), delegate: "GPU" };
  } catch (err) {
    console.warn("MediaPipe GPU delegate unavailable, using CPU", err);
    return { value: await create("CPU"), delegate: "CPU" };
  }
}

/** One face, VIDEO mode (call `detectForVideo` with strictly increasing timestamps). */
export function loadFaceLandmarker(): Promise<FaceLandmarker> {
  return once(face, async () => {
    const [v, fs, model] = await Promise.all([tasksVision(), loadFileset(), fetchModel(MODEL_URLS.face)]);
    const { value } = await withFallback((delegate) =>
      v.FaceLandmarker.createFromOptions(fs, {
        baseOptions: { modelAssetBuffer: model, delegate },
        runningMode: "VIDEO",
        numFaces: 1,
      }),
    );
    return value;
  });
}

/** Up to two hands, VIDEO mode. */
export function loadHandLandmarker(): Promise<HandLandmarker> {
  return once(hand, async () => {
    const [v, fs, model] = await Promise.all([tasksVision(), loadFileset(), fetchModel(MODEL_URLS.hand)]);
    const { value } = await withFallback((delegate) =>
      v.HandLandmarker.createFromOptions(fs, {
        baseOptions: { modelAssetBuffer: model, delegate },
        runningMode: "VIDEO",
        numHands: 2,
      }),
    );
    return value;
  });
}

export type LoadedFaceDetector = {
  detector: FaceDetector;
  delegate: Delegate;
  /** A CPU detector from the same fileset and model bytes (for when the GPU turns out slow on this device). */
  makeCpu(): Promise<FaceDetector>;
};

/**
 * BlazeFace short-range (~230 KB), VIDEO mode: a face box + 6 keypoints, much lighter than the Face
 * Landmarker on mid-range phones (Light & Move). Not cached, unlike the landmarkers: the caller owns
 * the detector and closes it (and any `makeCpu()` result) itself.
 */
export async function loadFaceDetector(): Promise<LoadedFaceDetector> {
  const [v, fs, model] = await Promise.all([tasksVision(), loadFileset(), fetchModel(MODEL_URLS.faceDetector)]);
  const make = (delegate: Delegate) =>
    v.FaceDetector.createFromOptions(fs, {
      baseOptions: { modelAssetBuffer: model, delegate },
      runningMode: "VIDEO",
      minDetectionConfidence: 0.5,
    });
  const { value: detector, delegate } = await withFallback(make);
  return { detector, delegate, makeCpu: () => make("CPU") };
}

/** Closes both landmarkers (once loaded, if still loading) and drops them from the cache. Safe to call any time. */
export function closeLandmarkers(): void {
  for (const slot of [face, hand] as Slot<{ close(): void }>[]) {
    slot.p?.then((l) => l.close(), () => {});
    slot.p = null;
  }
}

/** Rejects with a timeout error if `p` hasn't settled within `ms`. */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}
