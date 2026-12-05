import { describe, expect, it } from "vitest";
import type { Point } from "@/lib/vision/geometry";
import { extendedFingers, summarizeFace, summarizeFrame, summarizeHand } from "./summarize";

/**
 * A frontal face in an UNMIRRORED camera frame: the user's left side is at larger x.
 * 478 points spread over the face box, with the named landmarks placed where MediaPipe puts them.
 */
function faceLandmarks(noseDx = 0): Point[] {
  const lm: Point[] = Array.from({ length: 478 }, (_, i) => ({ x: 0.35 + 0.3 * ((i * 37) % 100) / 100, y: 0.27 + 0.36 * ((i * 53) % 100) / 100 }));
  lm[0] = { x: 0.35, y: 0.27 }; // pin the box corners
  lm[2] = { x: 0.65, y: 0.63 };
  lm[1] = { x: 0.5 + noseDx, y: 0.47 }; // nose tip
  lm[33] = { x: 0.41, y: 0.41 }; // user's right eye, outer (image left)
  lm[133] = { x: 0.47, y: 0.41 };
  lm[263] = { x: 0.59, y: 0.41 }; // user's left eye, outer (image right)
  lm[362] = { x: 0.53, y: 0.41 };
  lm[234] = { x: 0.36, y: 0.45 }; // cheek contour, user's right
  lm[454] = { x: 0.64, y: 0.45 }; // cheek contour, user's left
  return lm;
}

/** A right hand, palm to the camera, wrist at the bottom. `curled` fingers fold their tip back to the palm. */
function handLandmarks(curled: number[] = [], thumbFolded = false): Point[] {
  const lm: Point[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.8 }));
  lm[0] = { x: 0.5, y: 0.9 };
  const fingerX = [0.44, 0.48, 0.52, 0.56]; // index..pinky
  fingerX.forEach((x, f) => {
    const base = 5 + 4 * f; // MCP, PIP, DIP, TIP
    lm[base] = { x, y: 0.75 };
    lm[base + 1] = { x, y: 0.68 };
    const isCurled = curled.includes(f + 1);
    lm[base + 2] = isCurled ? { x, y: 0.7 } : { x, y: 0.63 };
    lm[base + 3] = isCurled ? { x, y: 0.76 } : { x, y: 0.59 };
  });
  // Thumb on the image-left side (a right hand, palm to the camera, unmirrored).
  lm[1] = { x: 0.46, y: 0.86 };
  lm[2] = { x: 0.42, y: 0.82 };
  lm[3] = { x: 0.39, y: 0.78 };
  lm[4] = thumbFolded ? { x: 0.53, y: 0.76 } : { x: 0.36, y: 0.74 };
  return lm;
}

describe("summarizeFace", () => {
  it("returns null without a full mesh", () => {
    expect(summarizeFace(undefined)).toBeNull();
    expect(summarizeFace([{ x: 0.5, y: 0.5 }])).toBeNull();
  });

  it("the user's left eye is landmarks 263/362, at larger x in the true image", () => {
    const f = summarizeFace(faceLandmarks())!;
    expect(f.leftEye.x).toBeCloseTo(0.56);
    expect(f.rightEye.x).toBeCloseTo(0.44);
    expect(f.leftEye.x).toBeGreaterThan(f.rightEye.x);
    expect(f.box).toEqual({ x0: 0.35, y0: 0.27, x1: 0.65, y1: 0.63 });
    expect(f.shape).toHaveLength(13);
  });

  it("yaw is ~0 facing the camera and > 0 when the nose moves to the user's left (larger x)", () => {
    expect(summarizeFace(faceLandmarks())!.yaw).toBeCloseTo(0);
    expect(summarizeFace(faceLandmarks(0.05))!.yaw).toBeCloseTo(0.05 / 0.28);
    expect(summarizeFace(faceLandmarks(-0.05))!.yaw).toBeLessThan(0);
  });
});

describe("hand summary", () => {
  const count = (e: boolean[]) => e.filter(Boolean).length;

  it("an open hand has five extended fingers", () => {
    expect(extendedFingers(handLandmarks())).toEqual([true, true, true, true, true]);
  });

  it("three fingers, both ways people show them", () => {
    // index, middle, ring up; thumb holds the pinky
    expect(count(extendedFingers(handLandmarks([4], true)))).toBe(3);
    expect(extendedFingers(handLandmarks([4], true))).toEqual([false, true, true, true, false]);
    // thumb, index, middle up
    expect(extendedFingers(handLandmarks([3, 4]))).toEqual([true, true, true, false, false]);
  });

  it("a fist has nothing extended", () => {
    expect(count(extendedFingers(handLandmarks([1, 2, 3, 4], true)))).toBe(0);
  });

  it("keeps handedness only when it is Left/Right and needs all 21 points", () => {
    expect(summarizeHand(handLandmarks(), "Right")!.handedness).toBe("Right");
    expect(summarizeHand(handLandmarks(), "Unknown")!.handedness).toBeNull();
    expect(summarizeHand(handLandmarks().slice(0, 10))).toBeNull();
    expect(summarizeHand(handLandmarks())!.tips[1]).toEqual({ x: 0.44, y: 0.59 });
  });

  it("summarizeFrame maps MediaPipe results, pairing each hand with its handedness", () => {
    const s = summarizeFrame(
      120,
      { faceLandmarks: [] },
      { landmarks: [handLandmarks(), handLandmarks([1, 2, 3, 4], true)], handedness: [[{ categoryName: "Left" }], [{ categoryName: "Right" }]] },
    );
    expect(s.t).toBe(120);
    expect(s.face).toBeNull();
    expect(s.hands.map((h) => h.handedness)).toEqual(["Left", "Right"]);
    expect(s.hands[1].extended.some(Boolean)).toBe(false);
  });
});
