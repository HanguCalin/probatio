/**
 * Mirror Hand features (visuomotor rotation).
 *
 * The user traces a path in three phases: baseline (normal cursor), rotated (every hand movement
 * is shown rotated by a random 30–60°), washout (rotation removed). A human brain adapts slowly
 * during the rotated phase (learning curve) and, when the rotation is removed, errs the OTHER way
 * for a moment (aftereffect). Pure function, no DOM.
 *
 * Input
 *   path:   [{ x, y }]  the reference polyline, in the order the user is meant to trace it
 *   cursor: [{ t, x, y }]  the DISPLAYED cursor (after rotation), t in ms
 *   phases: [{ phase: 'baseline' | 'rotated' | 'washout', t0, t1, angle_deg }]
 *           angle_deg = rotation applied in that phase (0 outside 'rotated'). The client rotates
 *           each hand delta (dx, dy) by the standard matrix [cos −sin; sin cos] in screen coordinates.
 *
 * Output (contract fields)
 *   learning_rate  share of the initial rotation error removed by the end of the rotated phase.
 *                  0 = no adaptation, 1 = fully adapted. Humans: partial, ~0.3–0.9.
 *                  null if the rotated phase is missing or too short.
 *   aftereffect    error in the first 1.5 s of washout, opposite to the rotation, as a fraction
 *                  of the rotation angle. Humans: clearly positive (~0.1–0.5). A bot that just
 *                  switches its correction off gives ~0.
 *
 * Diagnostics ({ diagnostics: true }): baseline_bias_deg (the user's own error with no rotation,
 * subtracted from every phase), early_err, late_err (rotated phase, fraction of θ), samples.
 *
 * Error = signed angle between the cursor's direction of motion (over ~60 ms) and the direction
 * from the cursor to the point on the path a little ahead of it (where the user is aiming: 10% of
 * the path size further along). Measuring against the aim point, not the path's own direction,
 * keeps the error visible even when visual feedback pulls the cursor back onto the path.
 * Counted only while the cursor moves and stays near the path. A path whose first and last points
 * coincide is treated as a loop that can be traced several times, in either direction.
 */

const MOTION_WINDOW_MS = 60;
const MIN_SPEED = 0.02;            // px per ms on a 256 px path (20 px/s), scaled with path size
const LOOKAHEAD_FRACTION = 0.1;    // aim point: 10% of the path size ahead of the nearest point
const MAX_OFFPATH_FRACTION = 0.25; // ignore samples farther than 25% of the path size from it
const EARLY_MS = 2000;             // start of the rotated phase
const LATE_FRACTION = 0.3;         // last 30% of the rotated phase
const WASHOUT_MS = 1500;
const MIN_ROTATED_MS = 4000;

export function extractMirrorHandFeatures(input, options = {}) {
  const empty = { learning_rate: null, aftereffect: null };
  const path = cleanPath(input && input.path);
  const cursor = cleanCursor(input && input.cursor);
  const phases = Array.isArray(input && input.phases) ? input.phases : [];
  if (path.length < 2 || cursor.length < 10) return withDiag(empty, options, null);

  const size = pathSize(path);
  const errors = signedErrors(path, cursor, size, phases); // [{ t, err (rad) }]

  const rotated = phases.find(p => p && p.phase === 'rotated');
  const washout = phases.find(p => p && p.phase === 'washout');
  const baseline = phases.find(p => p && p.phase === 'baseline');
  if (!rotated || !Number.isFinite(rotated.angle_deg) || rotated.angle_deg === 0) {
    return withDiag(empty, options, null);
  }

  const theta = (rotated.angle_deg * Math.PI) / 180;
  const rawMean = (t0, t1) => {
    const v = errors.filter(e => e.t >= t0 && e.t < t1).map(e => e.err);
    return v.length >= 5 ? v.reduce((s, x) => s + x, 0) / v.length : null;
  };
  // The user's own bias without rotation (path curvature, handedness) is subtracted from every phase.
  const bias = baseline ? rawMean(baseline.t0, baseline.t1) ?? 0 : 0;
  const meanIn = (t0, t1) => {
    const m = rawMean(t0, t1);
    return m === null ? null : { mean: (m - bias) / theta }; // fraction of the rotation, sign-aligned with it
  };

  const rotDur = rotated.t1 - rotated.t0;
  let learning_rate = null;
  let early = null;
  let late = null;
  if (rotDur >= MIN_ROTATED_MS) {
    early = meanIn(rotated.t0, rotated.t0 + EARLY_MS);
    late = meanIn(rotated.t1 - rotDur * LATE_FRACTION, rotated.t1);
    if (early && late && early.mean > 0.05) {
      learning_rate = clamp((early.mean - late.mean) / early.mean, -1, 1.5);
    } else if (early && late) {
      learning_rate = 0; // no initial error to learn from (e.g. a bot that pre-corrects perfectly)
    }
  }

  let aftereffect = null;
  if (washout) {
    const w = meanIn(washout.t0, Math.min(washout.t1, washout.t0 + WASHOUT_MS));
    if (w) aftereffect = -w.mean; // errs opposite to the rotation -> positive
  }

  const features = {
    learning_rate: learning_rate === null ? null : round(learning_rate, 3),
    aftereffect: aftereffect === null ? null : round(aftereffect, 3)
  };
  return withDiag(features, options, {
    baseline_bias_deg: round((bias * 180) / Math.PI, 2),
    early_err: early ? round(early.mean, 3) : null,
    late_err: late ? round(late.mean, 3) : null,
    samples: errors.length
  });
}

/* ------------------------------------------------------------------------- */

function withDiag(features, options, diag) {
  if (!options.diagnostics) return features;
  return { ...features, baseline_bias_deg: null, early_err: null, late_err: null, samples: 0, ...(diag || {}) };
}

function cleanPath(path) {
  if (!Array.isArray(path)) return [];
  return path.filter(p => p && Number.isFinite(p.x) && Number.isFinite(p.y)).map(p => ({ x: p.x, y: p.y }));
}

function cleanCursor(cursor) {
  if (!Array.isArray(cursor)) return [];
  const out = cursor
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

function pathSize(path) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of path) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  return Math.max(maxX - minX, maxY - minY) || 1;
}

function buildPath(path) {
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
  const first = path[0];
  const last = path[path.length - 1];
  const closed = Math.hypot(first.x - last.x, first.y - last.y) < 1e-6 * (cum[cum.length - 1] || 1) + 1e-9;
  return { pts: path, cum, total: cum[cum.length - 1], closed };
}

/** Nearest point on the polyline: { dist, s } with s = arc length from the start. */
function nearestOnPath(P, x, y) {
  let best = { dist: Infinity, s: 0 };
  for (let i = 0; i < P.pts.length - 1; i++) {
    const a = P.pts[i];
    const b = P.pts[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) continue;
    const u = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2));
    const d = Math.hypot(a.x + u * dx - x, a.y + u * dy - y);
    if (d < best.dist) best = { dist: d, s: P.cum[i] + u * Math.sqrt(len2) };
  }
  return best;
}

/** Point at arc length s (wraps on a closed loop, clamps otherwise). */
function pointAt(P, s) {
  if (P.closed && P.total > 0) s = ((s % P.total) + P.total) % P.total;
  else s = Math.max(0, Math.min(P.total, s));
  let i = 1;
  while (i < P.cum.length - 1 && P.cum[i] < s) i++;
  const a = P.pts[i - 1];
  const b = P.pts[i];
  const seg = P.cum[i] - P.cum[i - 1];
  const f = seg > 0 ? (s - P.cum[i - 1]) / seg : 0;
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}

function wrapAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

function signedErrors(path, cursor, size, phases = []) {
  const P = buildPath(path);
  const lookahead = LOOKAHEAD_FRACTION * size;
  const samples = [];
  let j = 0;
  for (let i = 0; i < cursor.length; i++) {
    const c = cursor[i];
    while (j < i && cursor[j].t < c.t - MOTION_WINDOW_MS) j++;
    const p = cursor[j];
    const dt = c.t - p.t;
    if (dt < MOTION_WINDOW_MS * 0.5) continue;
    const dx = c.x - p.x;
    const dy = c.y - p.y;
    if (Math.hypot(dx, dy) / dt < (MIN_SPEED * size) / 256) continue;
    const near = nearestOnPath(P, p.x, p.y);
    if (near.dist > MAX_OFFPATH_FRACTION * size) continue;
    const nearC = nearestOnPath(P, c.x, c.y);
    let ds = nearC.s - near.s;
    if (P.closed && P.total > 0) ds = ((ds + P.total / 2) % P.total + P.total) % P.total - P.total / 2;
    samples.push({ t: c.t, p, near, ds, moveDir: Math.atan2(dy, dx) });
  }
  // The user may trace the loop either way round, and may switch between phases: the direction of
  // travel along the path is taken per phase (samples outside every phase use the whole recording).
  const sign = list => (list.reduce((sum, x) => sum + x.ds, 0) >= 0 ? 1 : -1);
  const overall = sign(samples);
  const phaseOf = t => phases.findIndex(ph => ph && t >= ph.t0 && t < ph.t1);
  const dirs = new Map();
  for (let k = 0; k < phases.length; k++) {
    const inPhase = samples.filter(x => phaseOf(x.t) === k);
    dirs.set(k, inPhase.length ? sign(inPhase) : overall);
  }
  return samples.map(x => {
    const k = phaseOf(x.t);
    const dir = k >= 0 ? dirs.get(k) : overall;
    const aim = pointAt(P, x.near.s + dir * lookahead);
    return { t: x.t, err: wrapAngle(x.moveDir - Math.atan2(aim.y - x.p.y, aim.x - x.p.x)) };
  });
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round(v, digits) {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}
