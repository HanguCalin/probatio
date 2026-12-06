/**
 * Motion-Noise Pursuit features.
 *
 * Pure function: raw traces in, feature object out (shape in contracts/README.md §2).
 * No DOM, no globals: runs in the browser and in Node tests alike.
 *
 * Input
 *   pointer: [{ t, x, y, type?, event? }]  finger / mouse positions, t in ms (performance.now(), test start = 0)
 *   target:  [{ t, x, y }]                 the shape's true path, as shown on each frame
 * Positions may be in any unit (px or 0..1) as long as pointer and target use the same one.
 *
 * Output (contract fields)
 *   lag_ms       tracking delay: the time shift that best aligns pointer velocity with target velocity.
 *                Humans ~100–300 ms; a perfect bot ~0; it is negative when the pointer leads the target.
 *   overshoot    mean distance the pointer travels past the target's turning points,
 *                as a fraction of the movement leading into each turn. A delayed copy of the path gives 0.
 *   corrections  number of separate speed bursts (sub-movements). Human tracking is intermittent,
 *                ~3–8 corrections per second; a smoothly interpolated bot makes few.
 *   err_var      share of the tracking error NOT explained by a pure time delay (0..1+).
 *                A bot that replays the path with a fixed delay gives ~0; humans give ~0.2–0.8.
 *
 * Extra diagnostics (not in the contract yet, returned only with { diagnostics: true })
 *   jitter_rho        lag-1 autocorrelation of raw pointer increments. Synthetic per-sample noise
 *                     drives it towards -0.5; real hand movement is smooth (positive).
 *   corrections_per_s corrections divided by trace duration.
 *   samples, duration_ms
 *   longest_still_ms  longest stretch in which the pointer stayed within 1% of the path range,
 *                     from the first pointer sample to the end of the target (a pointer that stops
 *                     sending events counts as still until the target ends).
 *
 * Any feature that cannot be computed (too little data) is null. A trace that stops following counts
 * as too little data: when the pointer starts more than MAX_LEAD_MS after the target, or stays still
 * for more than MAX_STILL_MS, every feature is null, so the server treats the test as skipped
 * (fallback floor, never a pass). Without this, features were computed only on the stretch the
 * pointer moved, and a bot that froze the cursor for the last seconds scored as human
 * (attacks/ATTACK_MATRIX.md, "stopping early raises the score"). Real desktop captures: still at
 * most 0.82 s, start lead at most 0.82 s (11 desktop sessions, analysis/CALIBRATION.md "Pursuit: still
 * time"). Limit: this catches a cursor that stops, not one that stops following but keeps wiggling a few
 * pixels; a "distance from the target" rule needs phone captures first (humans are > 20% of the path
 * range away for up to 2 s on desktop).
 */

const STEP_MS = 10;            // resampling grid
const SMOOTH_MS = 50;          // moving-average window for velocities and speed
const LAG_MIN_MS = -200;
const LAG_MAX_MS = 800;
const MIN_DURATION_MS = 1500;
const TURN_MIN_FRACTION = 0.1; // ignore turning points whose excursion is < 10% of the axis range
const TURN_WINDOW_MS = 500;    // look for the pointer's extremum up to lag + 500 ms after a target turn
const PEAK_PROMINENCE = 1.25;  // a speed peak counts if it is 25% above the minima on both sides
const PEAK_MIN_FRACTION = 0.05;
const ERR_FLOOR_FRACTION = 0.02; // error below 2% of the path range counts as "on target"
const STILL_FRACTION = 0.01;   // moving less than 1% of the path range counts as still
const MAX_STILL_MS = 1500;     // humans: ≤ 0.82 s still in 11 desktop sessions
const MAX_LEAD_MS = 2500;      // humans: first pointer sample ≤ 0.82 s after the target starts

/** @returns {{ lag_ms: number|null, overshoot: number|null, corrections: number|null, err_var: number|null }} */
export function extractPursuitFeatures(input, options = {}) {
  const pointer = cleanSamples(input && input.pointer);
  const target = cleanSamples(input && input.target);

  const empty = { lag_ms: null, overshoot: null, corrections: null, err_var: null };
  if (pointer.length < 10 || target.length < 10) return withDiagnostics(empty, options, pointer, null);

  const still = longestStillMs(pointer, target);
  const stopped = pointer[0].t - target[0].t > MAX_LEAD_MS || still > MAX_STILL_MS;
  if (stopped) return withDiagnostics(empty, options, pointer, null, still);

  const t0 = Math.max(pointer[0].t, target[0].t);
  const t1 = Math.min(pointer[pointer.length - 1].t, target[target.length - 1].t);
  if (t1 - t0 < MIN_DURATION_MS) return withDiagnostics(empty, options, pointer, null, still);

  const P = resample(pointer, t0, t1, STEP_MS);
  const T = resample(target, t0, t1, STEP_MS);

  const lagSteps = estimateLagSteps(T, P);
  const lag_ms = lagSteps === null ? null : round(lagSteps * STEP_MS, 1);

  const overshoot = lagSteps === null ? null : computeOvershoot(T, P, lagSteps);
  const corrections = countCorrections(P);
  const err_var = lagSteps === null ? null : unexplainedErrorFraction(T, P, lagSteps);

  const features = {
    lag_ms,
    overshoot: overshoot === null ? null : round(overshoot, 3),
    corrections,
    err_var: err_var === null ? null : round(err_var, 3)
  };
  return withDiagnostics(features, options, pointer, t1 - t0, still);
}

/* ------------------------------------------------------------------------- */

/**
 * Longest time the pointer stayed within STILL_FRACTION of the path range, from its first sample to
 * the target's end. Browsers send no events while the pointer rests, so a gap between samples is
 * still time, and so is the time after the last sample until the target ends.
 */
function longestStillMs(pointer, target) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const s of target) {
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
    if (s.y < minY) minY = s.y;
    if (s.y > maxY) maxY = s.y;
  }
  const radius = STILL_FRACTION * Math.max(maxX - minX, maxY - minY);
  const end = target[target.length - 1].t;
  let anchor = pointer[0];
  let best = 0;
  for (let i = 1; i < pointer.length; i++) {
    const s = pointer[i];
    if (s.t > end) break;
    if (Math.hypot(s.x - anchor.x, s.y - anchor.y) > radius) {
      best = Math.max(best, s.t - anchor.t);
      anchor = s;
    }
  }
  return Math.max(best, end - anchor.t);
}

function withDiagnostics(features, options, pointer, durationMs, stillMs = null) {
  if (!options.diagnostics) return features;
  const rho = jitterRho(pointer);
  return {
    ...features,
    jitter_rho: rho === null ? null : round(rho, 3),
    corrections_per_s:
      features.corrections === null || !durationMs ? null : round(features.corrections / (durationMs / 1000), 2),
    samples: pointer.length,
    duration_ms: durationMs === null ? null : Math.round(durationMs),
    longest_still_ms: stillMs === null ? null : Math.round(stillMs)
  };
}

/** Keep finite samples, sort by time, drop repeated timestamps (keep the last). */
function cleanSamples(samples) {
  if (!Array.isArray(samples)) return [];
  const out = samples
    .filter(s => s && Number.isFinite(s.t) && Number.isFinite(s.x) && Number.isFinite(s.y))
    .map(s => ({ t: s.t, x: s.x, y: s.y }))
    .sort((a, b) => a.t - b.t);
  const dedup = [];
  for (const s of out) {
    if (dedup.length && dedup[dedup.length - 1].t === s.t) dedup[dedup.length - 1] = s;
    else dedup.push(s);
  }
  return dedup;
}

/** Linear interpolation onto a uniform grid. */
function resample(samples, t0, t1, step) {
  const n = Math.floor((t1 - t0) / step) + 1;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = t0 + i * step;
    while (j < samples.length - 2 && samples[j + 1].t < t) j++;
    const a = samples[j];
    const b = samples[Math.min(j + 1, samples.length - 1)];
    const span = b.t - a.t;
    const f = span > 0 ? Math.min(1, Math.max(0, (t - a.t) / span)) : 0;
    x[i] = a.x + (b.x - a.x) * f;
    y[i] = a.y + (b.y - a.y) * f;
  }
  return { x, y, n };
}

function movingAverage(arr, win) {
  const n = arr.length;
  const out = new Float64Array(n);
  const half = Math.floor(win / 2);
  let sum = 0;
  let lo = 0;
  let hi = -1;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(n - 1, i + half);
    while (hi < b) sum += arr[++hi];
    while (lo < a) sum -= arr[lo++];
    out[i] = sum / (hi - lo + 1);
  }
  return out;
}

function velocity(series) {
  const n = series.n - 1;
  const vx = new Float64Array(n);
  const vy = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    vx[i] = series.x[i + 1] - series.x[i];
    vy[i] = series.y[i + 1] - series.y[i];
  }
  const w = Math.max(1, Math.round(SMOOTH_MS / STEP_MS));
  return { vx: movingAverage(vx, w), vy: movingAverage(vy, w), n };
}

/**
 * Lag (in grid steps) maximising the normalised cross-correlation between target velocity
 * and pointer velocity. Positive = pointer follows the target. Refined with a parabola.
 */
function estimateLagSteps(T, P) {
  const vt = velocity(T);
  const vp = velocity(P);
  const n = vt.n;
  const minL = Math.round(LAG_MIN_MS / STEP_MS);
  const maxL = Math.round(LAG_MAX_MS / STEP_MS);

  const corrAt = L => {
    let sxy = 0;
    let sxx = 0;
    let syy = 0;
    const start = Math.max(0, -L);
    const end = Math.min(n, n - L);
    if (end - start < n * 0.5) return -Infinity;
    for (let i = start; i < end; i++) {
      const a1 = vt.vx[i];
      const a2 = vt.vy[i];
      const b1 = vp.vx[i + L];
      const b2 = vp.vy[i + L];
      sxy += a1 * b1 + a2 * b2;
      sxx += a1 * a1 + a2 * a2;
      syy += b1 * b1 + b2 * b2;
    }
    return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : -Infinity;
  };

  let best = -Infinity;
  let bestL = null;
  const scores = new Map();
  for (let L = minL; L <= maxL; L++) {
    const c = corrAt(L);
    scores.set(L, c);
    if (c > best) {
      best = c;
      bestL = L;
    }
  }
  if (bestL === null || !Number.isFinite(best) || best <= 0) return null;

  const cm = scores.get(bestL - 1);
  const cp = scores.get(bestL + 1);
  if (Number.isFinite(cm) && Number.isFinite(cp)) {
    const denom = cm - 2 * best + cp;
    if (denom < 0) return bestL + (0.5 * (cm - cp)) / denom;
  }
  return bestL;
}

/** Value of a series at a fractional grid index (linear interpolation, clamped). */
function at(arr, idx) {
  if (idx <= 0) return arr[0];
  if (idx >= arr.length - 1) return arr[arr.length - 1];
  const i = Math.floor(idx);
  const f = idx - i;
  return arr[i] + (arr[i + 1] - arr[i]) * f;
}

/**
 * For each significant turning point of the target (per axis), how far the pointer goes past it
 * within [turn, turn + lag + 500 ms], relative to the excursion that led into the turn.
 */
function computeOvershoot(T, P, lagSteps) {
  const w = Math.max(1, Math.round(SMOOTH_MS / STEP_MS));
  const ratios = [];
  for (const axis of ['x', 'y']) {
    const tgt = movingAverage(T[axis], w);
    const ptr = P[axis];
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of tgt) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const range = hi - lo;
    if (!(range > 0)) continue;

    const turns = significantExtrema(tgt, range * TURN_MIN_FRACTION);
    const windowSteps = Math.max(0, lagSteps) + TURN_WINDOW_MS / STEP_MS;
    for (let k = 1; k < turns.length; k++) {
      const turn = turns[k];
      const prev = turns[k - 1];
      const amplitude = Math.abs(tgt[turn.i] - tgt[prev.i]);
      if (!(amplitude > 0)) continue;
      const end = Math.min(ptr.length - 1, Math.round(turn.i + windowSteps));
      if (end <= turn.i) continue;
      let extreme = -Infinity;
      for (let i = turn.i; i <= end; i++) extreme = Math.max(extreme, turn.dir * ptr[i]);
      ratios.push(Math.max(0, extreme - turn.dir * tgt[turn.i]) / amplitude);
    }
  }
  if (ratios.length === 0) return null;
  return ratios.reduce((s, r) => s + r, 0) / ratios.length;
}

/**
 * Zig-zag filter: alternating maxima/minima, each at least minSwing away from the previous one.
 * dir = +1 for a maximum, -1 for a minimum.
 */
function significantExtrema(arr, minSwing) {
  const out = [];
  let dir = 0;
  let candI = 0;
  let minI = 0;
  let maxI = 0;
  for (let i = 1; i < arr.length; i++) {
    const v = arr[i];
    if (dir === 0) {
      if (v > arr[maxI]) maxI = i;
      if (v < arr[minI]) minI = i;
      if (arr[maxI] - arr[minI] >= minSwing) {
        dir = maxI > minI ? 1 : -1;
        candI = dir === 1 ? maxI : minI;
      }
    } else if (dir === 1) {
      if (v > arr[candI]) candI = i;
      else if (arr[candI] - v >= minSwing) {
        out.push({ i: candI, dir: 1 });
        dir = -1;
        candI = i;
      }
    } else if (v < arr[candI]) {
      candI = i;
    } else if (v - arr[candI] >= minSwing) {
      out.push({ i: candI, dir: -1 });
      dir = 1;
      candI = i;
    }
  }
  return out;
}

/**
 * Number of speed bursts: maxima of the smoothed speed that rise at least 25% above the
 * valley before them and fall 25% below them afterwards (zig-zag on log speed).
 */
function countCorrections(P) {
  const n = P.n - 1;
  if (n < 5) return null;
  const raw = new Float64Array(n);
  for (let i = 0; i < n; i++) raw[i] = Math.hypot(P.x[i + 1] - P.x[i], P.y[i + 1] - P.y[i]);
  const speed = movingAverage(raw, Math.max(1, Math.round(SMOOTH_MS / STEP_MS)));
  let maxSpeed = 0;
  for (const s of speed) if (s > maxSpeed) maxSpeed = s;
  if (!(maxSpeed > 0)) return 0;
  const floor = maxSpeed * PEAK_MIN_FRACTION;
  const logSpeed = speed.map(s => Math.log(s + floor));
  return significantExtrema(logSpeed, Math.log(PEAK_PROMINENCE)).filter(e => e.dir === 1 && speed[e.i] > floor)
    .length;
}

/**
 * mean |pointer(t) - target(t - lag)|^2  /  max(mean |pointer(t) - target(t)|^2, floor)
 * Pure delay explains all error -> 0. The floor ((2% of the path's range)^2) keeps a pointer that
 * sits exactly on the target (tiny raw error, e.g. pixel rounding) from scoring as "unexplained".
 */
function unexplainedErrorFraction(T, P, lagSteps) {
  const range = Math.max(spread(T.x), spread(T.y));
  const floor = (ERR_FLOOR_FRACTION * range) ** 2;
  let comp = 0;
  let raw = 0;
  let count = 0;
  const start = Math.max(0, Math.ceil(lagSteps));
  const end = Math.min(P.n, P.n + Math.floor(lagSteps));
  for (let i = start; i < end; i++) {
    const tx = at(T.x, i - lagSteps);
    const ty = at(T.y, i - lagSteps);
    comp += (P.x[i] - tx) ** 2 + (P.y[i] - ty) ** 2;
    raw += (P.x[i] - T.x[i]) ** 2 + (P.y[i] - T.y[i]) ** 2;
    count++;
  }
  if (count === 0) return null;
  return comp / count / Math.max(raw / count, floor, 1e-12);
}

function spread(arr) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of arr) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return hi - lo;
}

/** Lag-1 autocorrelation of raw pointer increments (needs >= 30 increments). */
function jitterRho(pointer) {
  if (pointer.length < 32) return null;
  let c0 = 0;
  let c1 = 0;
  for (let i = 2; i < pointer.length; i++) {
    const dx1 = pointer[i - 1].x - pointer[i - 2].x;
    const dy1 = pointer[i - 1].y - pointer[i - 2].y;
    const dx2 = pointer[i].x - pointer[i - 1].x;
    const dy2 = pointer[i].y - pointer[i - 1].y;
    c0 += dx2 * dx2 + dy2 * dy2;
    c1 += dx1 * dx2 + dy1 * dy2;
  }
  return c0 > 0 ? c1 / c0 : null;
}

function round(v, digits) {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}
