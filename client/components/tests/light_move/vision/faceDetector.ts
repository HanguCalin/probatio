/**
 * MediaPipe Face Detector for Light & Move (lane-local; to be replaced by the shared client/lib/vision/).
 *
 * BlazeFace short-range (~230 KB) in VIDEO mode: a face box + 6 keypoints is all this test needs, and it
 * is much lighter than the Face Landmarker on mid-range phones. WASM from jsDelivr (pinned to the
 * installed package version), the model from Google storage. GPU first, CPU if the GPU delegate fails.
 *
 * Privacy (AGENTS.md §7): frames are read only into a tiny offscreen canvas on this device; what
 * leaves this module is two numbers per frame (box_w, mean cheek RGB), and only the computed features
 * ever reach the server.
 */
import type { FaceDetector } from "@mediapipe/tasks-vision";

/** Keep in step with client/package.json (@mediapipe/tasks-vision). */
const TASKS_VISION_VERSION = "1.3.0";
const WASM_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/wasm`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";

export type { FaceDetector };

export type LoadedDetector = {
  detector: FaceDetector;
  delegate: "GPU" | "CPU";
  /** A CPU detector from the same WASM fileset (for when the GPU turns out slow). */
  makeCpu(): Promise<FaceDetector>;
};

export async function loadFaceDetector(): Promise<LoadedDetector> {
  const { FilesetResolver, FaceDetector } = await import("@mediapipe/tasks-vision");
  const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
  const make = (delegate: "GPU" | "CPU") =>
    FaceDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: "VIDEO",
      minDetectionConfidence: 0.5,
    });
  const makeCpu = () => make("CPU");
  try {
    return { detector: await make("GPU"), delegate: "GPU", makeCpu };
  } catch {
    return { detector: await makeCpu(), delegate: "CPU", makeCpu };
  }
}

/**
 * Median time of a few detections on the current frame (after a warm-up call: the first GPU inference
 * compiles shaders and can take seconds). Software GPUs make the GPU delegate far slower than the CPU.
 */
export function detectMs(detector: FaceDetector, video: HTMLVideoElement, ctx: CanvasRenderingContext2D, runs = 3): number {
  readFace(detector, video, nextTs(), ctx);
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    readFace(detector, video, nextTs(), ctx);
    times.push(performance.now() - t0);
  }
  return times.sort((a, b) => a - b)[Math.floor(runs / 2)];
}

let lastTs = 0;
/** detectForVideo needs strictly increasing timestamps, per detector: one clock for all calls here. */
export function nextTs(): number {
  lastTs = Math.max(performance.now(), lastTs + 1);
  return lastTs;
}

export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

/** Cheek patches, as fractions of the face box: centre x, centre y, side (of the box width). */
const PATCHES = [
  { cx: 0.3, cy: 0.62 },
  { cx: 0.7, cy: 0.62 },
];
const PATCH_SIDE = 0.16;
const PATCH_PX = 6;

/** A 2D context for patch reads (2 patches side by side, 6×6 px each). */
export function patchContext(): CanvasRenderingContext2D | null {
  const canvas = document.createElement("canvas");
  canvas.width = PATCH_PX * PATCHES.length;
  canvas.height = PATCH_PX;
  return canvas.getContext("2d", { willReadFrequently: true });
}

/**
 * One video frame → face box width (fraction of the frame width) and mean cheek RGB, or null when no
 * face is found or the detector fails on this frame. `timestampMs` must increase from call to call.
 */
export function readFace(
  detector: FaceDetector,
  video: HTMLVideoElement,
  timestampMs: number,
  ctx: CanvasRenderingContext2D,
): { box_w: number; skin_rgb: [number, number, number] } | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;
  let box;
  try {
    box = detector.detectForVideo(video, timestampMs).detections[0]?.boundingBox;
  } catch {
    return null;
  }
  if (!box || box.width <= 0 || box.height <= 0) return null;

  const side = box.width * PATCH_SIDE;
  PATCHES.forEach((p, i) => {
    const sx = clamp(box.originX + p.cx * box.width - side / 2, 0, vw - side);
    const sy = clamp(box.originY + p.cy * box.height - side / 2, 0, vh - side);
    ctx.drawImage(video, sx, sy, side, side, i * PATCH_PX, 0, PATCH_PX, PATCH_PX);
  });
  const data = ctx.getImageData(0, 0, PATCH_PX * PATCHES.length, PATCH_PX).data;
  const sum = [0, 0, 0];
  for (let k = 0; k < data.length; k += 4) {
    sum[0] += data[k];
    sum[1] += data[k + 1];
    sum[2] += data[k + 2];
  }
  const n = data.length / 4;
  return { box_w: box.width / vw, skin_rgb: [sum[0] / n, sum[1] / n, sum[2] / n] };
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(Math.max(x, lo), Math.max(lo, hi));
}
