/**
 * Mirror Hand: pure helpers (no DOM). The component feeds hand movements through `stepCursor`
 * and hands the recording to `extractMirrorHandFeatures` (lib/features/mirrorHand.js).
 *
 * Units: everything lives in a PATH_SIZE × PATH_SIZE square (the tracing area, scaled to its
 * on-screen width). Times are ms on the test clock (0 = Start).
 * `path` and `cursor` share this one 256-unit space scaled to mirror-area (contracts §2 says "px
 * within mirror-area"; mirrorHand.js is scale-free, and this data never leaves the device).
 */

export type Point = { x: number; y: number };
export type CursorSample = { t: number; x: number; y: number };
export type PhaseName = "baseline" | "rotated" | "washout";
export type Phase = { phase: PhaseName; t0: number; t1: number; angle_deg: number };

/** Side of the tracing square in path units (the 256-unit space mirrorHand.js is tuned for). */
export const PATH_SIZE = 256;

/** 5 s normal, 10 s rotated (the module needs ≥ 4 s), 5 s washout (the module reads the first 1.5 s). */
export const PHASE_MS: Record<PhaseName, number> = { baseline: 5000, rotated: 10000, washout: 5000 };
export const TOTAL_MS = PHASE_MS.baseline + PHASE_MS.rotated + PHASE_MS.washout;

/**
 * Rotates a hand movement by `deg` with the standard matrix [cos −sin; sin cos] in screen
 * coordinates (y points down), exactly as mirrorHand.js expects: 90° maps (1, 0) to (0, 1).
 */
export function rotate(dx: number, dy: number, deg: number): Point {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}

/** The three phases on the test clock; the rotation applies only in `rotated`. */
export function phaseSchedule(angleDeg: number): Phase[] {
  const b = PHASE_MS.baseline;
  const r = b + PHASE_MS.rotated;
  return [
    { phase: "baseline", t0: 0, t1: b, angle_deg: 0 },
    { phase: "rotated", t0: b, t1: r, angle_deg: angleDeg },
    { phase: "washout", t0: r, t1: TOTAL_MS, angle_deg: 0 },
  ];
}

/** Rotation in force at time t (0 outside every phase). Phases are half-open: [t0, t1). */
export function angleAt(phases: readonly Phase[], t: number): number {
  const p = phases.find((ph) => t >= ph.t0 && t < ph.t1);
  return p ? p.angle_deg : 0;
}

/** Keeps the displayed cursor inside the tracing square. */
export function clampToArea(x: number, y: number, size = PATH_SIZE): Point {
  return { x: Math.min(size, Math.max(0, x)), y: Math.min(size, Math.max(0, y)) };
}

/**
 * Moves the displayed cursor by one hand movement (screen px): rotated by the phase's angle,
 * scaled into path units (`scale` = path units per screen px), clamped to the square.
 */
export function stepCursor(pos: Point, handDx: number, handDy: number, angleDeg: number, scale: number): Point {
  const d = rotate(handDx * scale, handDy * scale, angleDeg);
  return clampToArea(pos.x + d.x, pos.y + d.y);
}

/** A valid server angle: finite and non-zero (the plan sends 30–60). */
export function validAngle(a: unknown): a is number {
  return typeof a === "number" && Number.isFinite(a) && a !== 0 && Math.abs(a) < 90;
}

/**
 * A smooth random closed loop (a wobbly, tilted ellipse) in the PATH_SIZE square, first point =
 * last point. Star-shaped around the centre, so it never crosses itself, and it keeps a margin
 * of at least 10% of the square from every edge.
 */
export function makeLoop(rng: () => number = Math.random, points = 120): Point[] {
  const size = PATH_SIZE;
  const wobbles = Array.from({ length: 3 }, () => ({
    amp: 0.03 + rng() * 0.03,
    k: 2 + Math.floor(rng() * 3),
    phase: rng() * Math.PI * 2,
  }));
  const rx = size * (0.29 + rng() * 0.04);
  const ry = size * (0.22 + rng() * 0.06);
  const tilt = rng() * Math.PI;
  const start = rng() * Math.PI * 2; // where on the loop the user starts
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  const out: Point[] = [];
  for (let i = 0; i < points; i++) {
    const a = start + (i / points) * Math.PI * 2;
    let r = 1;
    for (const w of wobbles) r += w.amp * Math.sin(w.k * a + w.phase);
    const ex = rx * r * Math.cos(a);
    const ey = ry * r * Math.sin(a);
    out.push({ x: size / 2 + ex * ct - ey * st, y: size / 2 + ex * st + ey * ct });
  }
  out.push({ ...out[0] });
  return out;
}

/** SVG path data for a polyline. */
export function pathData(path: readonly Point[]): string {
  return path.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ") + " Z";
}

/** Unit direction of travel at the start of the path, for the start arrow. */
export function startDirection(path: readonly Point[]): Point {
  const a = path[0];
  const b = path[Math.min(4, path.length - 1)];
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
}
