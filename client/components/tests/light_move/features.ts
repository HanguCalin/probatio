/**
 * Light & Move features (pure functions: no DOM, no network). Contracts §2: `light_move` →
 * `color_corr`, `color_lag_ms`, `size_motion_corr`. Only these three numbers leave the device.
 *
 * Inputs (contracts §2 raw formats; t in ms on the test clock, same clock as the schedule):
 *   face:   [{ t, box_w, skin_rgb: [r, g, b] }]  box_w = face box width / frame width (0–1);
 *           skin_rgb = mean RGB (0–255) of the cheek patches. Frames with no face are left out.
 *   motion: [{ t, ax, ay, az }]  device acceleration in m/s² (linear `acceleration` when the browser
 *           has it, else `accelerationIncludingGravity`), W3C device axes: z points out of the screen.
 *   steps:  the safe schedule actually shown (schedule.ts `safeSchedule`).
 *
 * Every series is resampled on a 20 ms grid by linear interpolation (frames arrive unevenly), then the
 * same filters are applied to the measured and the expected side, so filtering cannot create a match.
 *
 * color_corr / color_lag_ms
 *   The screen lights the face: when the screen turns blue, the skin turns bluer. Brightness also changes
 *   when the phone moves or the camera re-exposes, so we compare **chromaticity** (each channel divided by
 *   r + g + b), which ignores overall brightness. Expected: chromaticity of the screen colour at
 *   (t − lag), following the reduced-motion cross-fade when there is one. Both are high-passed
 *   (minus a centred 3 s moving average) to remove slow white-balance drift. For each lag in 0–1000 ms
 *   (10 ms steps) we take the mean, over the r/g/b channels, of the Pearson correlation between measured
 *   and expected; `color_corr` is the best mean, `color_lag_ms` the lag where it occurs (smallest on ties).
 *   A live face lit by this screen: high correlation, lag ≈ camera + display latency (scoring: ≥ 0.5,
 *   30–600 ms). A replayed video or a fixed image does not follow the server's random schedule: ≈ 0.
 *   Constant measured colour → 0 (no response). Null when the schedule has no change while the face was
 *   seen, or under 3 s of face data.
 *
 * size_motion_corr
 *   Moving the phone toward the face makes the face bigger in the front camera. Face side: the rate of
 *   change of box_w (smoothed ±100 ms, central difference). Sensor side: velocity along the screen normal,
 *   from the z acceleration high-passed (minus a centred 4 s moving average: removes gravity and bias),
 *   integrated, high-passed again (integration drift) and smoothed ±100 ms. `axisSign` (+1 W3C, −1 for
 *   browsers that report inverted axes, see `axisSignFromGravity`) makes "toward the face" positive.
 *   The same high-pass is applied to the face side. Result: the best Pearson correlation for a camera
 *   lag of 0–300 ms (20 ms steps; camera frames arrive later than sensor events). The sign is kept:
 *   face growing while the phone moves away correlates negatively. A looped or replayed video changes
 *   face size with no matching sensor motion → ≈ 0. No motion or no size change at all → 0.
 *   Null with under 3 s of overlapping face + motion data.
 */

import { colourAt, type HueStep, type Rgb } from "./schedule";

export type FaceSample = { t: number; box_w: number; skin_rgb: Rgb };
export type MotionSample = { t: number; ax: number; ay: number; az: number };

const GRID_MS = 20;
const MIN_SPAN_MS = 3000;
const EPS = 1e-12;

/** Evenly spaced times from t0 to t1 (inclusive when it falls on the grid). */
function grid(t0: number, t1: number): number[] {
  const out: number[] = [];
  for (let t = t0; t <= t1 + 1e-9; t += GRID_MS) out.push(t);
  return out;
}

/** Linear interpolation of (ts, vs) at the grid times; ts ascending; held flat outside the data. */
function resample(ts: readonly number[], vs: readonly number[], at: readonly number[]): number[] {
  const out: number[] = [];
  let j = 0;
  for (const t of at) {
    while (j < ts.length - 2 && ts[j + 1] <= t) j++;
    if (t <= ts[0]) out.push(vs[0]);
    else if (t >= ts[ts.length - 1]) out.push(vs[vs.length - 1]);
    else {
      const dt = ts[j + 1] - ts[j];
      const p = dt > 0 ? (t - ts[j]) / dt : 0;
      out.push(vs[j] + (vs[j + 1] - vs[j]) * p);
    }
  }
  return out;
}

/** Centred moving average over ±half samples, the window truncated at the edges. */
function movingAverage(x: readonly number[], half: number): number[] {
  const n = x.length;
  const pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + x[i];
  const out: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(n - 1, i + half);
    out[i] = (pre[b + 1] - pre[a]) / (b - a + 1);
  }
  return out;
}

function highPass(x: readonly number[], half: number): number[] {
  const avg = movingAverage(x, half);
  return x.map((v, i) => v - avg[i]);
}

function variance(x: readonly number[]): number {
  if (x.length === 0) return 0;
  const m = x.reduce((s, v) => s + v, 0) / x.length;
  return x.reduce((s, v) => s + (v - m) * (v - m), 0) / x.length;
}

/** Pearson correlation; 0 when either side does not vary (no evidence either way). */
export function pearson(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 2) return 0;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - ma;
    const db = b[i] - mb;
    sab += da * db;
    saa += da * da;
    sbb += db * db;
  }
  if (saa < EPS || sbb < EPS) return 0;
  return sab / Math.sqrt(saa * sbb);
}

function chroma(rgb: readonly number[]): Rgb {
  const sum = rgb[0] + rgb[1] + rgb[2];
  return sum > 0 ? [rgb[0] / sum, rgb[1] / sum, rgb[2] / sum] : [1 / 3, 1 / 3, 1 / 3];
}

const half = (ms: number) => Math.round(ms / GRID_MS);

function cleanFace(face: readonly FaceSample[]): FaceSample[] {
  return face
    .filter(
      (f) =>
        Number.isFinite(f.t) &&
        Number.isFinite(f.box_w) &&
        f.box_w > 0 &&
        Array.isArray(f.skin_rgb) &&
        f.skin_rgb.length === 3 &&
        f.skin_rgb.every((v) => Number.isFinite(v) && v >= 0),
    )
    .sort((a, b) => a.t - b.t);
}

export type ColorFeatures = { color_corr: number; color_lag_ms: number };

export function colorFeatures(
  face: readonly FaceSample[],
  steps: readonly HueStep[],
  opts: { fadeMs?: number; maxLagMs?: number; lagStepMs?: number } = {},
): ColorFeatures | null {
  const { fadeMs = 0, maxLagMs = 1000, lagStepMs = 10 } = opts;
  const f = cleanFace(face).filter((s) => s.skin_rgb[0] + s.skin_rgb[1] + s.skin_rgb[2] > 0);
  if (f.length < 10 || steps.length === 0) return null;
  const t0 = f[0].t;
  const t1 = f[f.length - 1].t;
  if (t1 - t0 < MIN_SPAN_MS) return null;
  const g = grid(t0, t1);
  const ts = f.map((s) => s.t);
  const hp = half(3000);
  const measured = [0, 1, 2].map((c) =>
    highPass(
      resample(
        ts,
        f.map((s) => chroma(s.skin_rgb)[c]),
        g,
      ),
      hp,
    ),
  );

  let best: ColorFeatures | null = null;
  for (let lag = 0; lag <= maxLagMs; lag += lagStepMs) {
    const exp = g.map((t) => chroma(colourAt(steps, t - lag, fadeMs)));
    let sum = 0;
    let channels = 0;
    for (let c = 0; c < 3; c++) {
      const e = highPass(
        exp.map((v) => v[c]),
        hp,
      );
      if (variance(e) < 1e-10) continue; // this channel does not change on screen
      sum += pearson(measured[c], e);
      channels++;
    }
    if (channels === 0) continue;
    const corr = sum / channels;
    if (!best || corr > best.color_corr + 1e-12) best = { color_corr: corr, color_lag_ms: lag };
  }
  return best;
}

/**
 * +1 when the browser follows the W3C axes, −1 when it reports them inverted (older iOS Safari).
 * Held up in front of the face (the instructed pose), gravity in W3C axes points along +y
 * (accelerationIncludingGravity of a phone at rest points up); inverted axes make y negative.
 * Decided only when the phone is clearly upright (|mean y| ≥ 3 m/s², i.e. tilted < ~70° from
 * vertical): a phone held flat (z dominant) is ambiguous (screen up with inverted axes looks like
 * screen down with W3C axes, e.g. someone lying down), so it, like no data, defaults to W3C.
 */
export function axisSignFromGravity(gravityYZ: readonly { gy: number; gz: number }[]): 1 | -1 {
  let s = 0;
  let n = 0;
  for (const g of gravityYZ) {
    if (!Number.isFinite(g.gy)) continue;
    s += g.gy;
    n++;
  }
  return n > 0 && s / n <= -3 ? -1 : 1;
}

export function sizeMotionCorr(
  face: readonly FaceSample[],
  motion: readonly MotionSample[],
  opts: { axisSign?: 1 | -1; maxLagMs?: number } = {},
): number | null {
  const { axisSign = 1, maxLagMs = 300 } = opts;
  const f = cleanFace(face);
  const m = motion.filter((s) => Number.isFinite(s.t) && Number.isFinite(s.az)).sort((a, b) => a.t - b.t);
  if (f.length < 10 || m.length < 10) return null;
  const t0 = Math.max(f[0].t, m[0].t);
  const t1 = Math.min(f[f.length - 1].t, m[m.length - 1].t);
  if (t1 - t0 < MIN_SPAN_MS) return null;
  const g = grid(t0, t1);
  const hp = half(4000);
  const smooth = half(100);
  const dt = GRID_MS / 1000;

  // Sensor side: velocity toward the face.
  const a = highPass(
    resample(
      m.map((s) => s.t),
      m.map((s) => axisSign * s.az),
      g,
    ),
    hp,
  );
  const v: number[] = new Array(a.length);
  let acc = 0;
  for (let i = 0; i < a.length; i++) {
    acc += a[i] * dt;
    v[i] = acc;
  }
  const vel = movingAverage(highPass(v, hp), smooth);

  // Face side: how fast the face grows.
  const b = movingAverage(
    resample(
      f.map((s) => s.t),
      f.map((s) => s.box_w),
      g,
    ),
    smooth,
  );
  const db = b.map((_, i) => {
    const lo = Math.max(0, i - 1);
    const hi = Math.min(b.length - 1, i + 1);
    return hi > lo ? (b[hi] - b[lo]) / ((hi - lo) * dt) : 0;
  });
  const grow = movingAverage(highPass(db, hp), smooth);

  let best = -Infinity;
  for (let lag = 0; lag <= maxLagMs; lag += GRID_MS) {
    const k = Math.round(lag / GRID_MS);
    if (grow.length - k < 2) break;
    // Face at time t reflects the motion at t − lag.
    best = Math.max(best, pearson(grow.slice(k), vel.slice(0, vel.length - k)));
  }
  return Number.isFinite(best) ? best : null;
}

/**
 * All three contract features, or null when any of them can't be computed (→ onSkip, contracts §2).
 */
export function lightMoveFeatures(
  face: readonly FaceSample[],
  motion: readonly MotionSample[],
  steps: readonly HueStep[],
  opts: { fadeMs?: number; axisSign?: 1 | -1 } = {},
): { color_corr: number; color_lag_ms: number; size_motion_corr: number } | null {
  const colour = colorFeatures(face, steps, { fadeMs: opts.fadeMs });
  const size = sizeMotionCorr(face, motion, { axisSign: opts.axisSign });
  if (!colour || size === null) return null;
  const out = {
    color_corr: round(colour.color_corr, 4),
    color_lag_ms: colour.color_lag_ms,
    size_motion_corr: round(size, 4),
  };
  return Object.values(out).every(Number.isFinite) ? out : null;
}

function round(x: number, digits: number): number {
  const p = 10 ** digits;
  return Math.round(x * p) / p;
}
