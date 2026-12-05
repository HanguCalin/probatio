import { describe, expect, it } from "vitest";
import type { Box, Point } from "@/lib/vision/geometry";
import {
  commandOnset,
  computeFeatures,
  gesturePerformed,
  isCommand,
  landmarkGlitch,
  peakOverlap,
  type CommandId,
  type CommandWindow,
  type FaceSummary,
  type FrameSummary,
  type HandSummary,
} from "./features";

// Synthetic summaries. Face centred at (0.5, 0.45), 0.3 wide; the user's left eye is at larger x.
const FACE_W = 0.3;
const DT = 33;
const BASE_SHAPE: Point[] = Array.from({ length: 13 }, (_, i) => ({ x: 0.1 + 0.06 * i, y: 0.2 + 0.05 * (i % 5) }));

/** Deterministic noise in [-1, 1]. */
const noise = (i: number, k: number) => Math.sin(i * 12.9898 + k * 78.233) * 0.5 + Math.sin(i * 3.7 + k) * 0.5;

function face({ cx = 0.5, cy = 0.45, w = FACE_W, yaw = 0, jitter = 0, i = 0 } = {}): FaceSummary {
  return {
    box: { x0: cx - w / 2, y0: cy - 0.6 * w, x1: cx + w / 2, y1: cy + 0.6 * w },
    leftEye: { x: cx + 0.18 * w, y: cy - 0.1 * w },
    rightEye: { x: cx - 0.18 * w, y: cy - 0.1 * w },
    nose: { x: cx + yaw * w, y: cy + 0.05 * w },
    yaw,
    shape: BASE_SHAPE.map((p, k) => ({ x: p.x + jitter * noise(i, k), y: p.y + jitter * noise(i, k + 50) })),
  };
}

const boxAround = (c: Point, w: number, h: number): Box => ({ x0: c.x - w / 2, y0: c.y - h / 2, x1: c.x + w / 2, y1: c.y + h / 2 });

function hand(box: Box, extended = [true, true, true, true, true], tip?: Point): HandSummary {
  const top = { x: (box.x0 + box.x1) / 2, y: box.y0 };
  return { handedness: "Right", box, tips: [tip ?? top, tip ?? top, top, top, top], extended };
}

const FACE0 = face();
const LEFT_EYE = FACE0.leftEye;
const RIGHT_EYE = FACE0.rightEye;
const REST = boxAround({ x: 0.85, y: 0.85 }, 0.2, 0.22); // a hand low in the corner, away from the face

/** Frames every DT ms over [from, to). */
function frames(from: number, to: number, at: (t: number, i: number) => Omit<FrameSummary, "t">): FrameSummary[] {
  const out: FrameSummary[] = [];
  for (let t = from, i = 0; t < to; t += DT, i++) out.push({ t, ...at(t, i) });
  return out;
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * Math.min(1, Math.max(0, k));
const lerpPt = (a: Point, b: Point, k: number) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) });
const win = (command: CommandId, t0 = 0, t1 = t0 + 3000): CommandWindow => ({ command, t0, t1 });

const COVER = [{ command: "cover_left_eye_right_hand" as const, t0: 0, t1: 3000 }];

/** A person covering their left eye: hand appears at 600 ms, reaches the eye at 900, leaves at 2400. */
function coverSequence({ faceWhileCovered = "drops" as "drops" | "frozen" | "jittery", target = LEFT_EYE, full = false } = {}) {
  return frames(-1000, 3000, (t, i) => {
    const uncovered = face({ jitter: 0.004, i });
    if (t < 600) return { face: uncovered, hands: [] };
    const centre = lerpPt({ x: 0.85, y: 0.85 }, target, (t - 600) / 300);
    const size = full ? [0.4, 0.45] : [0.2, 0.22];
    const covering = t >= 900 && t < 2400;
    const h = hand(boxAround(t >= 2400 ? { x: 0.85, y: 0.85 } : centre, size[0], size[1]));
    if (!covering) return { face: uncovered, hands: [h] };
    const f = faceWhileCovered === "drops" ? null : faceWhileCovered === "frozen" ? face({ jitter: 0 }) : face({ jitter: 0.006, i });
    return { face: f, hands: [h] };
  });
}

describe("hand over face features", () => {
  it("knows the contract command pool", () => {
    expect(isCommand("touch_nose")).toBe(true);
    expect(isCommand("wave")).toBe(false);
  });

  it("a cover gesture at 600 ms gives onset ≈ 600, overlap > 0.2 and gesture_ok", () => {
    const fs = coverSequence();
    const f = computeFeatures(fs, [win("cover_left_eye_right_hand")]);
    expect(f.onset_ms).toBeGreaterThanOrEqual(600);
    expect(f.onset_ms).toBeLessThanOrEqual(640);
    expect(f.overlap).toBeGreaterThan(0.2);
    expect(f.overlap).toBeLessThanOrEqual(1);
    expect(f.gesture_ok).toBe(true);
    expect(f.landmark_glitch).toBe(false);
  });

  it("covering the right eye instead of the left is not the gesture", () => {
    const fs = coverSequence({ target: RIGHT_EYE });
    expect(gesturePerformed(fs, win("cover_left_eye_right_hand"))).toBe(false);
    expect(peakOverlap(fs, [win("cover_left_eye_right_hand")])).toBeGreaterThan(0.2);
  });

  it("no hand ever: gesture_ok false, onset = whole window, overlap 0", () => {
    const fs = frames(-500, 6000, (_, i) => ({ face: face({ jitter: 0.004, i }), hands: [] }));
    const f = computeFeatures(fs, [win("cover_left_eye_right_hand"), win("touch_nose", 3000)]);
    expect(f.gesture_ok).toBe(false);
    expect(f.onset_ms).toBe(3000);
    expect(f.overlap).toBe(0);
    expect(f.landmark_glitch).toBe(false);
  });

  it("a hand resting still in view is not an onset; moving it is", () => {
    // Detection noise of ~0.01 (a few pixels) on a hand that isn't moving.
    const still = frames(-500, 3000, (_, i) => ({ face: face({ i }), hands: [hand(boxAround({ x: 0.85 + 0.01 * noise(i, 1), y: 0.85 }, 0.2, 0.22))] }));
    expect(commandOnset(still, win("touch_nose"))).toBeNull();
    const moves = frames(-500, 3000, (t, i) => ({
      face: face({ i }),
      hands: [hand(boxAround(lerpPt({ x: 0.85, y: 0.85 }, FACE0.nose, (t - 1000) / 400), 0.2, 0.22))],
    }));
    const onset = commandOnset(moves, win("touch_nose"))!;
    expect(onset).toBeGreaterThan(1000);
    expect(onset).toBeLessThan(1300);
  });

  it("a resting hand missed in the last frame before the command is still not an onset", () => {
    const fs = frames(-500, 3000, (t, i) => ({
      face: face({ i }),
      hands: t > -40 && t < 0 ? [] : [hand(boxAround({ x: 0.85 + 0.01 * noise(i, 1), y: 0.85 }, 0.2, 0.22))],
    }));
    expect(fs.some((f) => f.t < 0 && f.t > -40 && f.hands.length === 0)).toBe(true);
    expect(commandOnset(fs, win("touch_nose"))).toBeNull();
  });

  it("touching the nose: fingertip near the nose tip counts, onset when the hand shows up", () => {
    const fs = frames(-500, 3000, (t, i) => {
      if (t < 400) return { face: face({ i }), hands: [] };
      const tip = lerpPt({ x: 0.8, y: 0.9 }, FACE0.nose, (t - 400) / 400);
      return { face: t >= 800 && t < 2000 ? null : face({ i }), hands: [hand(boxAround({ x: tip.x + 0.05, y: tip.y + 0.12 }, 0.18, 0.25), undefined, tip)] };
    });
    const f = computeFeatures(fs, [win("touch_nose")]);
    expect(f.gesture_ok).toBe(true);
    expect(f.onset_ms).toBeGreaterThanOrEqual(400);
    expect(f.onset_ms).toBeLessThanOrEqual(440);
    expect(f.overlap).toBeGreaterThan(0);
  });

  it("a fingertip that never reaches the nose is not a touch", () => {
    const fs = frames(-500, 3000, (t, i) => ({
      face: face({ i }),
      hands: t < 400 ? [] : [hand(REST, undefined, { x: 0.8, y: 0.8 })],
    }));
    expect(gesturePerformed(fs, win("touch_nose"))).toBe(false);
  });

  const yawPath = (t: number, sign = 1) =>
    sign * (t < 500 ? 0 : t < 1000 ? lerp(0, 0.2, (t - 500) / 500) : t < 2000 ? lerp(0.2, -0.2, (t - 1000) / 1000) : lerp(-0.2, 0, (t - 2000) / 500));

  it("head turn left then right: gesture_ok, onset shortly after the turn starts", () => {
    const fs = frames(-500, 3000, (t, i) => ({ face: face({ yaw: yawPath(t), i }), hands: [] }));
    expect(gesturePerformed(fs, win("turn_head_left_right"))).toBe(true);
    const onset = commandOnset(fs, win("turn_head_left_right"))!;
    expect(onset).toBeGreaterThanOrEqual(500);
    expect(onset).toBeLessThanOrEqual(700);
  });

  it("head turn right then left (wrong order) or too small is not the gesture", () => {
    const reversed = frames(-500, 3000, (t, i) => ({ face: face({ yaw: yawPath(t, -1), i }), hands: [] }));
    expect(gesturePerformed(reversed, win("turn_head_left_right"))).toBe(false);
    const tiny = frames(-500, 3000, (t, i) => ({ face: face({ yaw: yawPath(t, 0.3), i }), hands: [] }));
    expect(gesturePerformed(tiny, win("turn_head_left_right"))).toBe(false);
  });

  it("head turn: a single noisy frame each way is not a turn", () => {
    const fs = frames(-500, 3000, (t, i) => ({ face: face({ yaw: i === 30 ? 0.2 : i === 50 ? -0.2 : 0, i }), hands: [] }));
    expect(gesturePerformed(fs, win("turn_head_left_right"))).toBe(false);
  });

  it("head turn measures from the user's starting yaw, not from zero", () => {
    const fs = frames(-500, 3000, (t, i) => ({ face: face({ yaw: 0.15 + yawPath(t), i }), hands: [] }));
    expect(gesturePerformed(fs, win("turn_head_left_right"))).toBe(true);
  });

  it("three fingers: exactly three extended, held for a few frames", () => {
    const three = [false, true, true, true, false];
    const ok = frames(-500, 3000, (t, i) => ({ face: face({ i }), hands: t < 500 ? [] : [hand(REST, three)] }));
    expect(gesturePerformed(ok, win("show_three_fingers"))).toBe(true);
    const thumbStyle = frames(-500, 3000, (t, i) => ({ face: face({ i }), hands: t < 500 ? [] : [hand(REST, [true, true, true, false, false])] }));
    expect(gesturePerformed(thumbStyle, win("show_three_fingers"))).toBe(true);
    const two = frames(-500, 3000, (t, i) => ({ face: face({ i }), hands: t < 500 ? [] : [hand(REST, [false, true, true, false, false])] }));
    expect(gesturePerformed(two, win("show_three_fingers"))).toBe(false);
  });

  it("only head and finger commands: overlap is 0", () => {
    const fs = frames(-500, 6000, (t, i) => ({ face: face({ i }), hands: [hand(boxAround(LEFT_EYE, 0.2, 0.2))] }));
    expect(peakOverlap(fs, [win("turn_head_left_right"), win("show_three_fingers", 3000)])).toBe(0);
  });

  it("onset_ms is the mean over commands", () => {
    const cover = coverSequence(); // onset ≈ 600 in [0, 3000)
    const turn = frames(3000, 6000, (t, i) => ({ face: face({ yaw: yawPath(t - 3000), i }), hands: [] }));
    const f = computeFeatures([...cover, ...turn], [win("cover_left_eye_right_hand"), win("turn_head_left_right", 3000)]);
    const a = commandOnset(cover, win("cover_left_eye_right_hand"))!;
    const b = commandOnset([...cover, ...turn], win("turn_head_left_right", 3000))!;
    expect(f.onset_ms).toBe(Math.round((a + b) / 2));
    expect(f.gesture_ok).toBe(true);
  });

  it("landmark_glitch: a face that stays perfectly complete and still while fully covered is flagged", () => {
    expect(landmarkGlitch(coverSequence({ faceWhileCovered: "frozen", full: true }), COVER)).toBe(true);
  });

  it("landmark_glitch: a real face that drops out or keeps moving while covered is fine", () => {
    expect(landmarkGlitch(coverSequence({ faceWhileCovered: "drops", full: true }), COVER)).toBe(false);
    expect(landmarkGlitch(coverSequence({ faceWhileCovered: "jittery", full: true }), COVER)).toBe(false);
    // A still mesh that bends where the hand is (eye landmarks pushed by 0.02 face widths) is a real face.
    const bent = coverSequence({ faceWhileCovered: "frozen", full: true }).map((f) =>
      f.t >= 900 && f.t < 2400 && f.face
        ? { ...f, face: { ...f.face, shape: f.face.shape.map((p, k) => (k < 5 ? { x: p.x + 0.02, y: p.y } : p)) } }
        : f,
    );
    expect(landmarkGlitch(bent, COVER)).toBe(false);
  });

  it("landmark_glitch: a still, present face during touch_nose (big hand box, little real cover) is not flagged", () => {
    const fs = coverSequence({ faceWhileCovered: "frozen", full: true });
    expect(landmarkGlitch(fs, [{ command: "touch_nose", t0: 0, t1: 3000 }])).toBe(false);
  });

  it("landmark_glitch: a still face while the hand box overlaps but misses the left eye is not flagged", () => {
    const fs = coverSequence({ faceWhileCovered: "frozen", full: true, target: { x: 0.35, y: 0.45 } }); // box x 0.15–0.55: 2/3 of the face, eye at 0.554
    expect(landmarkGlitch(fs, COVER)).toBe(false);
  });

  it("landmark_glitch: a still face with no uncovered baseline to compare against is not flagged", () => {
    const fs = coverSequence({ faceWhileCovered: "frozen", full: true }).filter((f) => f.t >= 880);
    expect(landmarkGlitch(fs, COVER)).toBe(false);
  });

  it("landmark_glitch: the face teleporting away and back twice while a hand overlaps it is flagged; one blip is not", () => {
    const h = hand(boxAround(LEFT_EYE, 0.2, 0.22));
    const jumpAt = (set: number[]) =>
      frames(0, 2000, (t, i) => ({ face: face({ cx: set.includes(i) ? 0.5 + 0.6 * FACE_W : 0.5, jitter: 0.004, i }), hands: [h] }));
    expect(landmarkGlitch(jumpAt([20, 40]), COVER)).toBe(true);
    expect(landmarkGlitch(jumpAt([20]), COVER)).toBe(false);
  });

  it("landmark_glitch: re-detection after a dropout is not a teleport", () => {
    const h = hand(boxAround(LEFT_EYE, 0.2, 0.22));
    const fs = frames(0, 2000, (t, i) => ({
      face: i >= 20 && i < 26 ? null : face({ cx: i >= 26 ? 0.7 : 0.5, i }),
      hands: [h],
    }));
    expect(landmarkGlitch(fs, COVER)).toBe(false);
  });
});
