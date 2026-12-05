/**
 * Hand Over Face features (contracts §2: onset_ms, gesture_ok, overlap, landmark_glitch).
 * Pure functions over per-frame landmark summaries; no DOM. Only the returned features leave the device.
 *
 * Input
 *   frames:  [{ t, face, hands }] in time order, t in ms on the same clock as the windows.
 *            face:  { box, leftEye, rightEye, nose, yaw, shape } or null (no face found in that frame)
 *            hands: [{ handedness, box, tips, extended }]
 *            All coordinates are normalised image coordinates in the camera's TRUE orientation
 *            (not the mirrored preview): the user's left eye is at larger x, yaw > 0 = turned to their left.
 *   windows: [{ command, t0, t1 }] when each command was on screen.
 *
 * Output
 *   onset_ms         mean over commands of the delay from showing a command to the first clear movement
 *                    (hand appears or moves, or head yaw starts changing). A command with no movement
 *                    counts as its whole window (outside the human range on purpose).
 *   gesture_ok       every command was performed recognisably inside its window.
 *   overlap          peak share (0..1) of the face box covered by a hand box during cover/touch commands;
 *                    0 when the plan had neither.
 *   landmark_glitch  true (bad) only on clear face-swap evidence: during the cover command the face stays
 *                    complete and unnaturally still while a hand covers the left eye and most of the face, or
 *                    the face box teleports while a hand overlaps it. Without a clean baseline it stays false.
 *
 * While a hand covers the face, a real face often drops out of detection; the last face seen in the
 * previous FACE_MEMORY_MS stands in for it (eye, nose and face box positions).
 */
import { boxCenter, boxWidth, coverage, dist, inBox, type Box, type Point } from "@/lib/vision/geometry";

export const COMMANDS = ["cover_left_eye_right_hand", "touch_nose", "turn_head_left_right", "show_three_fingers"] as const;
export type CommandId = (typeof COMMANDS)[number];
export const isCommand = (c: unknown): c is CommandId => (COMMANDS as readonly unknown[]).includes(c);

export type FaceSummary = {
  box: Box;
  /** The user's own left eye. */
  leftEye: Point;
  rightEye: Point;
  nose: Point;
  /** Nose offset from the face midline in face widths; > 0 = head turned to the user's left. */
  yaw: number;
  /** A fixed landmark subset, relative to the face box (unit = box width). */
  shape: Point[];
};
export type HandSummary = {
  /** MediaPipe's label. Recorded, not trusted: it is unreliable on unmirrored webcam frames. */
  handedness: "Left" | "Right" | null;
  box: Box;
  /** Fingertips: thumb, index, middle, ring, pinky. */
  tips: Point[];
  /** Thumb, index, middle, ring, pinky. */
  extended: boolean[];
};
export type FrameSummary = { t: number; face: FaceSummary | null; hands: HandSummary[] };
export type CommandWindow = { command: CommandId; t0: number; t1: number };
export type HofFeatures = { onset_ms: number; gesture_ok: boolean; overlap: number; landmark_glitch: boolean };

export const FACE_MEMORY_MS = 1500;
/** Onset: head yaw change from the window's baseline, in face widths (~8°). */
export const YAW_ONSET = 0.05;
/** Gesture: a head turn this far each way (~15°). */
export const YAW_TURN = 0.1;
/** Onset: a hand centre moving this far (in face widths) from where it was when the command appeared. */
export const HAND_MOVE = 0.25;
/** Fallback face width (normalised) when no face is known. */
const DEFAULT_FACE_W = 0.3;
/** Touch: a fingertip within this many face widths of the nose tip. */
export const NOSE_RADIUS = 0.25;
/** Frames in a row a cover/touch/onset must hold; three fingers must hold one frame longer. */
const HOLD = 2;
const HOLD_FINGERS = 3;
const BASELINE_MS = 300;
/** Onset: hands seen in this span before the command count as "already there" (one missed frame can't fake an onset). */
const START_HANDS_MS = 250;

// landmark_glitch thresholds: deliberately strict (false unless the evidence is clear).
// The frozen-face rule is calibrated on synthetic data only: tighten, never loosen, until real covers are logged.
export const HEAVY_COVER = 0.5;
const MIN_COVER_FRAMES = 6;
const MIN_COVER_MS = 250;
const MIN_PRESENT_WHILE_COVERED = 0.95;
const STATIC_JITTER = 0.001; // mean landmark shift per frame, face widths (~0.2 px on a 200 px face)
const STATIC_DEFORM = 0.006; // mean landmark distance from the last uncovered shape, face widths
const STILLER_THAN_BASELINE = 0.25; // covered jitter must be under a quarter of the uncovered jitter
const MIN_BASELINE_PAIRS = 5;
const MAX_PAIR_GAP_MS = 150;
const UNCOVERED = 0.05;
export const TELEPORT = 0.5; // face centre jump in one frame, face widths
const TELEPORT_MIN_OVERLAP = 0.1;
const TELEPORT_MIN_JUMPS = 3; // one out-and-back blip is 2 jumps: not enough on its own

type Ctx = FrameSummary & { ref: FaceSummary | null };

/** Each frame with its reference face: its own, or the last one seen within FACE_MEMORY_MS. */
function withRefFace(frames: readonly FrameSummary[]): Ctx[] {
  let last: FaceSummary | null = null;
  let lastT = -Infinity;
  return [...frames]
    .sort((a, b) => a.t - b.t)
    .map((f) => {
      if (f.face) {
        last = f.face;
        lastT = f.t;
      }
      return { ...f, ref: f.face ?? (f.t - lastT <= FACE_MEMORY_MS ? last : null) };
    });
}

const inWindow = (ctx: readonly Ctx[], w: CommandWindow) => ctx.filter((f) => f.t >= w.t0 && f.t < w.t1);

/** Largest share of the frame's reference face box covered by one of its hands. */
function maxCoverage(f: Ctx, face: FaceSummary | null = f.ref): number {
  if (!face) return 0;
  return f.hands.reduce((m, h) => Math.max(m, coverage(h.box, face.box)), 0);
}

/** First frame of the first run of `n` consecutive frames matching `pred`, or null. */
function firstHeld(frames: readonly Ctx[], pred: (f: Ctx) => boolean, n: number): Ctx | null {
  let run = 0;
  let start: Ctx | null = null;
  for (const f of frames) {
    if (pred(f)) {
      if (run === 0) start = f;
      run++;
      if (run >= n) return start;
    } else {
      run = 0;
    }
  }
  return null;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Head yaw when the command appeared: median over its first BASELINE_MS, else the last face before it. */
function baselineYaw(ctx: readonly Ctx[], w: CommandWindow): number | null {
  const early = ctx.filter((f) => f.face && f.t >= w.t0 && f.t < w.t0 + BASELINE_MS).map((f) => f.face!.yaw);
  if (early.length) return median(early);
  const before = ctx.filter((f) => f.face && f.t < w.t0);
  return before.length ? before[before.length - 1].face!.yaw : null;
}

const isHandCommand = (c: CommandId) => c !== "turn_head_left_right";

/** Delay (ms) from showing the command to the first clear movement, or null if there was none. */
export function commandOnset(frames: readonly FrameSummary[], w: CommandWindow): number | null {
  return onsetIn(withRefFace(frames), w);
}

function onsetIn(ctx: readonly Ctx[], w: CommandWindow): number | null {
  const inW = inWindow(ctx, w);
  if (!isHandCommand(w.command)) {
    const base = baselineYaw(ctx, w);
    if (base === null) return null;
    const hit = firstHeld(inW, (f) => f.face !== null && Math.abs(f.face.yaw - base) > YAW_ONSET, HOLD);
    return hit ? hit.t - w.t0 : null;
  }
  // Hands as they were when the command appeared: every hand seen in the last START_HANDS_MS before it,
  // else (no frames there) in the window's first frame.
  const before = ctx.filter((f) => f.t < w.t0 && f.t >= w.t0 - START_HANDS_MS);
  const startFrames = before.length ? before : inW.slice(0, 1);
  if (startFrames.length === 0) return null;
  const startCenters = startFrames.flatMap((f) => f.hands.map((h) => boxCenter(h.box)));
  const hit = firstHeld(
    inW,
    (f) => {
      const scale = f.ref ? boxWidth(f.ref.box) : DEFAULT_FACE_W;
      return f.hands.some((h) => {
        const c = boxCenter(h.box);
        return startCenters.every((s) => dist(c, s) > HAND_MOVE * scale); // a new hand, or one that moved
      });
    },
    HOLD,
  );
  return hit ? hit.t - w.t0 : null;
}

/** Whether the command was performed recognisably inside its window. */
export function gesturePerformed(frames: readonly FrameSummary[], w: CommandWindow): boolean {
  return performedIn(withRefFace(frames), w);
}

function performedIn(ctx: readonly Ctx[], w: CommandWindow): boolean {
  const inW = inWindow(ctx, w);
  switch (w.command) {
    case "cover_left_eye_right_hand":
      // A hand over the user's own left eye, centred nearer that eye than the right one. Which hand did it
      // is not checked: MediaPipe's handedness label is unreliable, and using the wrong hand isn't bot evidence.
      return (
        firstHeld(
          inW,
          (f) =>
            f.ref !== null &&
            f.hands.some((h) => {
              const face = f.ref!;
              const c = boxCenter(h.box);
              return inBox(face.leftEye, h.box) && dist(c, face.leftEye) < dist(c, face.rightEye);
            }),
          HOLD,
        ) !== null
      );
    case "touch_nose":
      return (
        firstHeld(
          inW,
          (f) =>
            f.ref !== null &&
            f.hands.some((h) => h.tips.some((tip) => dist(tip, f.ref!.nose) < NOSE_RADIUS * boxWidth(f.ref!.box))),
          HOLD,
        ) !== null
      );
    case "show_three_fingers":
      return firstHeld(inW, (f) => f.hands.some((h) => h.extended.filter(Boolean).length === 3), HOLD_FINGERS) !== null;
    case "turn_head_left_right": {
      const base = baselineYaw(ctx, w);
      if (base === null) return false;
      // Each way held for HOLD frames, left first: one noisy frame is not a turn.
      const left = firstHeld(inW, (f) => f.face !== null && f.face.yaw - base >= YAW_TURN, HOLD);
      if (!left) return false;
      const after = inW.slice(inW.indexOf(left) + HOLD);
      return firstHeld(after, (f) => f.face !== null && f.face.yaw - base <= -YAW_TURN, HOLD) !== null;
    }
  }
}

/** Peak hand-over-face coverage during cover/touch commands, 0..1 (0 if there were none). */
export function peakOverlap(frames: readonly FrameSummary[], windows: readonly CommandWindow[]): number {
  return overlapIn(withRefFace(frames), windows);
}

function overlapIn(ctx: readonly Ctx[], windows: readonly CommandWindow[]): number {
  let best = 0;
  for (const w of windows) {
    if (w.command !== "cover_left_eye_right_hand" && w.command !== "touch_nose") continue;
    for (const f of inWindow(ctx, w)) best = Math.max(best, maxCoverage(f));
  }
  return best;
}

/** Mean landmark distance between two shapes (same subset, unit = face width). */
function shapeDistance(a: readonly Point[], b: readonly Point[]): number {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 0;
  let s = 0;
  for (let i = 0; i < n; i++) s += dist(a[i], b[i]);
  return s / n;
}

/** Frame-to-frame shape changes over neighbouring frames that both have a face. */
function jitterSteps(frames: readonly Ctx[]): number[] {
  const steps: number[] = [];
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1];
    const b = frames[i];
    if (a.face && b.face && b.t - a.t <= MAX_PAIR_GAP_MS) steps.push(shapeDistance(a.face.shape, b.face.shape));
  }
  return steps;
}

const meanOrNull = (xs: number[]) => (xs.length >= MIN_BASELINE_PAIRS ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/** Splits frames into runs of neighbours (in the full sequence) that all match `pred`. */
function runs(ctx: readonly Ctx[], pred: (f: Ctx) => boolean): Ctx[][] {
  const out: Ctx[][] = [];
  let cur: Ctx[] = [];
  for (const f of ctx) {
    if (pred(f)) cur.push(f);
    else if (cur.length) {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Face-swap evidence (true = bad). Conservative: false unless the evidence is clear. */
export function landmarkGlitch(frames: readonly FrameSummary[], windows: readonly CommandWindow[]): boolean {
  return glitchIn(withRefFace(frames), windows);
}

/** A hand box over most of the face AND over the left eye itself: real occlusion, not just box overlap. */
function eyeCovered(f: Ctx): boolean {
  const face = f.ref;
  return face !== null && f.hands.some((h) => inBox(face.leftEye, h.box) && coverage(h.box, face.box) >= HEAVY_COVER);
}

function glitchIn(ctx: readonly Ctx[], windows: readonly CommandWindow[]): boolean {
  // 1. Frozen face, cover command only: while the hand is over the left eye and most of the face, the mesh
  //    stays complete, still and undeformed, far stiller than the same face is when uncovered (median, so
  //    head turns don't inflate it). A real covered face drops out or distorts. touch_nose is excluded:
  //    a pointing hand's box overlaps the face without hiding much of it.
  const steps = runs(ctx, (f) => f.face !== null && maxCoverage(f) < UNCOVERED).flatMap(jitterSteps);
  const baseline = steps.length >= MIN_BASELINE_PAIRS ? median(steps) : null;
  const coverWindows = windows.filter((w) => w.command === "cover_left_eye_right_hand");
  const inCover = (f: Ctx) => coverWindows.some((w) => f.t >= w.t0 && f.t < w.t1);
  if (baseline !== null) {
    for (const run of runs(ctx, (f) => inCover(f) && eyeCovered(f))) {
      if (run.length < MIN_COVER_FRAMES || run[run.length - 1].t - run[0].t < MIN_COVER_MS) continue;
      const present = run.filter((f) => f.face !== null);
      if (present.length / run.length < MIN_PRESENT_WHILE_COVERED) continue;
      const covered = meanOrNull(jitterSteps(run));
      const before = ctx.filter((f) => f.t < run[0].t && f.face !== null && maxCoverage(f) < UNCOVERED).at(-1)?.face;
      if (covered === null || !before) continue;
      const deform = present.reduce((s, f) => s + shapeDistance(f.face!.shape, before.shape), 0) / present.length;
      if (covered < STATIC_JITTER && covered < STILLER_THAN_BASELINE * baseline && deform < STATIC_DEFORM) return true;
    }
  }
  // 2. Teleport: the face box jumps half a face width (or changes size by 60%) between neighbouring
  //    frames while a hand overlaps it, more than one blip's worth. Re-detection after a dropout doesn't count.
  let jumps = 0;
  for (let i = 1; i < ctx.length; i++) {
    const a = ctx[i - 1];
    const b = ctx[i];
    if (!a.face || !b.face || b.t - a.t > MAX_PAIR_GAP_MS) continue;
    if (maxCoverage(a, a.face) < TELEPORT_MIN_OVERLAP && maxCoverage(b, b.face) < TELEPORT_MIN_OVERLAP) continue;
    const wa = boxWidth(a.face.box);
    const ratio = boxWidth(b.face.box) / wa;
    if (dist(boxCenter(a.face.box), boxCenter(b.face.box)) > TELEPORT * wa || ratio > 1.6 || ratio < 1 / 1.6) jumps++;
  }
  return jumps >= TELEPORT_MIN_JUMPS;
}

export function computeFeatures(frames: readonly FrameSummary[], windows: readonly CommandWindow[]): HofFeatures {
  const ctx = withRefFace(frames);
  const onsets = windows.map((w) => onsetIn(ctx, w) ?? w.t1 - w.t0);
  return {
    onset_ms: onsets.length ? Math.round(onsets.reduce((s, x) => s + x, 0) / onsets.length) : 0,
    gesture_ok: windows.length > 0 && windows.every((w) => performedIn(ctx, w)),
    overlap: Math.round(overlapIn(ctx, windows) * 1000) / 1000,
    landmark_glitch: glitchIn(ctx, windows),
  };
}
