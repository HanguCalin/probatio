/**
 * Turns one frame of raw MediaPipe landmarks into the small per-frame summary the feature maths uses
 * (features.ts). Pure, no DOM. Summaries stay in memory on the device; only the four features are sent.
 *
 * Input landmarks are in the camera's true orientation (the <video> frame, not the mirrored preview).
 * MediaPipe names face landmarks from the user's point of view, so 263/362 are the user's LEFT eye,
 * which sits at larger x in the unmirrored image.
 */
import { boxOf, midpoint, type Point } from "@/lib/vision/geometry";
import type { FaceSummary, FrameSummary, HandSummary } from "./features";

// Face mesh indices (face_landmarker.task, 478 points).
const NOSE_TIP = 1;
const RIGHT_EYE = [33, 133] as const; // user's right eye: outer, inner corner
const LEFT_EYE = [263, 362] as const; // user's left eye: outer, inner corner
const CHEEK_RIGHT = 234; // face contour, user's right side
const CHEEK_LEFT = 454; // face contour, user's left side
/** Stable subset for jitter and shape checks: nose, eye corners, mouth corners and lips, forehead, chin, cheeks. */
const SHAPE = [1, 33, 133, 263, 362, 61, 291, 13, 14, 10, 152, 234, 454] as const;

// Hand indices: 0 wrist; per finger MCP, PIP, DIP, TIP (thumb: CMC, MCP, IP, TIP).
const WRIST = 0;
const TIPS = [4, 8, 12, 16, 20] as const;
const FINGER_PIPS = [6, 10, 14, 18] as const; // index, middle, ring, pinky
const FINGER_TIPS = [8, 12, 16, 20] as const;
const THUMB_IP = 3;
const THUMB_TIP = 4;
const PINKY_MCP = 17;

/** A finger counts as extended when its tip is clearly farther from the wrist than its PIP joint. */
const FINGER_EXTENDED_RATIO = 1.15;
/** The thumb counts as extended when its tip is farther from the pinky base than its IP joint (not folded across the palm). */
const THUMB_EXTENDED_RATIO = 1.1;

const d = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function summarizeFace(lm: readonly Point[] | undefined): FaceSummary | null {
  if (!lm || lm.length < 468) return null;
  const box = boxOf(lm);
  if (!box) return null;
  const w = box.x1 - box.x0;
  if (!(w > 0)) return null;
  const nose = lm[NOSE_TIP];
  const cheekR = lm[CHEEK_RIGHT];
  const cheekL = lm[CHEEK_LEFT];
  const faceW = Math.abs(cheekL.x - cheekR.x);
  return {
    box,
    leftEye: midpoint(lm[LEFT_EYE[0]], lm[LEFT_EYE[1]]),
    rightEye: midpoint(lm[RIGHT_EYE[0]], lm[RIGHT_EYE[1]]),
    nose: { x: nose.x, y: nose.y },
    // Nose offset from the cheek midpoint, in face widths. The user's left is at larger x, so > 0 = turned to their left.
    yaw: faceW > 0 ? (nose.x - (cheekR.x + cheekL.x) / 2) / faceW : 0,
    shape: SHAPE.map((i) => ({ x: (lm[i].x - box.x0) / w, y: (lm[i].y - box.y0) / w })),
  };
}

/** Extended flags in the order thumb, index, middle, ring, pinky. */
export function extendedFingers(lm: readonly Point[]): boolean[] {
  const wrist = lm[WRIST];
  const fingers = FINGER_TIPS.map((tip, i) => d(lm[tip], wrist) > FINGER_EXTENDED_RATIO * d(lm[FINGER_PIPS[i]], wrist));
  const thumb = d(lm[THUMB_TIP], lm[PINKY_MCP]) > THUMB_EXTENDED_RATIO * d(lm[THUMB_IP], lm[PINKY_MCP]);
  return [thumb, ...fingers];
}

export function summarizeHand(lm: readonly Point[], handedness?: string): HandSummary | null {
  if (lm.length < 21) return null;
  const box = boxOf(lm);
  if (!box) return null;
  return {
    handedness: handedness === "Left" || handedness === "Right" ? handedness : null,
    box,
    tips: TIPS.map((i) => ({ x: lm[i].x, y: lm[i].y })),
    extended: extendedFingers(lm),
  };
}

/** The parts of FaceLandmarkerResult / HandLandmarkerResult this file reads. */
type FaceResult = { faceLandmarks: readonly (readonly Point[])[] };
type HandResult = {
  landmarks: readonly (readonly Point[])[];
  handedness: readonly (readonly { categoryName: string }[])[];
};

export function summarizeFrame(t: number, face: FaceResult, hands: HandResult): FrameSummary {
  return {
    t,
    face: summarizeFace(face.faceLandmarks[0]),
    hands: hands.landmarks
      .map((lm, i) => summarizeHand(lm, hands.handedness[i]?.[0]?.categoryName))
      .filter((h): h is HandSummary => h !== null),
  };
}
