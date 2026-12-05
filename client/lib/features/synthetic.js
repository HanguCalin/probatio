/**
 * Synthetic traces for testing feature modules: human-like vs bot-like.
 * Deterministic: every generator takes a seed.
 *
 * These are models, not real people. They exist to check that features separate the two
 * kinds of behaviour the way we expect; thresholds are set later on real captured traces.
 */

/** Small fast seeded PRNG (mulberry32). Returns a function giving floats in [0, 1). */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal sample (Box–Muller). */
export function gauss(rng) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/**
 * Random smooth path inside a size×size box (the pursuit frame is 256×256):
 * a sum of three slow sinusoids per axis, 0.1–0.5 Hz.
 * Returns { at(t) -> {x, y}, durationMs }.
 */
export function makeTargetPath(seed, { size = 256, durationMs = 10000 } = {}) {
  const rng = makeRng(seed);
  const comps = axis =>
    Array.from({ length: 3 }, (_, k) => ({
      amp: (size * (0.22 - k * 0.05)) * (0.7 + rng() * 0.6),
      freq: 0.1 + rng() * 0.4,
      phase: rng() * Math.PI * 2,
      axis
    }));
  const cx = comps('x');
  const cy = comps('y');
  const margin = size * 0.5;
  const at = t => {
    const s = t / 1000;
    let x = margin;
    let y = margin;
    for (const c of cx) x += c.amp * Math.sin(2 * Math.PI * c.freq * s + c.phase);
    for (const c of cy) y += c.amp * Math.sin(2 * Math.PI * c.freq * s + c.phase);
    return { x, y };
  };
  return { at, durationMs };
}

/** The target as the client would record it: one sample per frame (~30 fps). */
export function sampleTarget(path, { fps = 30 } = {}) {
  const out = [];
  for (let t = 0; t <= path.durationMs; t += 1000 / fps) {
    const p = path.at(t);
    out.push({ t: Math.round(t * 10) / 10, x: p.x, y: p.y });
  }
  return out;
}

/** Pointer sample times: ~60 Hz mouse events with a little timing jitter. */
function pointerTimes(rng, durationMs, hz = 60) {
  const out = [];
  for (let t = 0; t <= durationMs; t += 1000 / hz) out.push(Math.max(0, t + (rng() - 0.5) * 3));
  return out;
}

function px(v) {
  return Math.round(v); // mouse events report whole pixels
}

/**
 * Human-like pursuit: intermittent control.
 * Every 110–170 ms a new sub-movement starts. It aims at where the target is predicted to be,
 * based on what was seen 140–220 ms ago (visual delay), and moves there along a minimum-jerk
 * profile. Aiming noise grows with movement size (signal-dependent noise). Prediction past
 * a turning point makes the hand overshoot; the next sub-movement corrects it.
 */
export function humanPursuit(path, seed) {
  const rng = makeRng(seed);
  const times = pointerTimes(rng, path.durationMs);
  const start = path.at(0);
  let from = { x: start.x + gauss(rng) * 6, y: start.y + gauss(rng) * 6 };
  let to = from;
  let segStart = 0;
  let segDur = 140;

  const planNext = t => {
    const delay = 140 + rng() * 80;
    const seen = path.at(Math.max(0, t - delay));
    const seenBefore = path.at(Math.max(0, t - delay - 60));
    const vx = (seen.x - seenBefore.x) / 60;
    const vy = (seen.y - seenBefore.y) / 60;
    const dur = 110 + rng() * 60;
    const horizon = (delay + dur) * (0.55 + rng() * 0.3); // partial prediction
    const aimX = seen.x + vx * horizon;
    const aimY = seen.y + vy * horizon;
    const dist = Math.hypot(aimX - to.x, aimY - to.y);
    const noise = 1 + dist * 0.08;
    from = to;
    to = { x: aimX + gauss(rng) * noise, y: aimY + gauss(rng) * noise };
    segStart = t;
    segDur = dur;
  };

  const out = [];
  for (const t of times) {
    while (t >= segStart + segDur) planNext(segStart + segDur);
    const f = Math.min(1, (t - segStart) / segDur);
    const mj = f * f * f * (10 - 15 * f + 6 * f * f); // minimum-jerk position profile
    out.push({ t, x: px(from.x + (to.x - from.x) * mj), y: px(from.y + (to.y - from.y) * mj), type: 'mouse', event: 'move' });
  }
  return out;
}

/** Bot that reads the target exactly, one frame late at most. */
export function perfectBot(path, seed, { lagMs = 0 } = {}) {
  const rng = makeRng(seed);
  return pointerTimes(rng, path.durationMs).map(t => {
    const p = path.at(Math.max(0, t - lagMs));
    return { t, x: px(p.x), y: px(p.y), type: 'mouse', event: 'move' };
  });
}

/** "Humanised" bot, naive: fixed human-like delay plus independent noise on every sample. */
export function whiteNoiseBot(path, seed, { lagMs = 200, noisePx = 2.5 } = {}) {
  const rng = makeRng(seed);
  return pointerTimes(rng, path.durationMs).map(t => {
    const p = path.at(Math.max(0, t - lagMs));
    return { t, x: px(p.x + gauss(rng) * noisePx), y: px(p.y + gauss(rng) * noisePx), type: 'mouse', event: 'move' };
  });
}

/**
 * "Humanised" bot, smarter: fixed delay plus smooth wandering noise (Ornstein–Uhlenbeck).
 * Meant to show the honest limit: it hides the per-sample jitter signature.
 */
export function smoothNoiseBot(path, seed, { lagMs = 200, noisePx = 6, tauMs = 250 } = {}) {
  const rng = makeRng(seed);
  let nx = 0;
  let ny = 0;
  let last = 0;
  return pointerTimes(rng, path.durationMs).map(t => {
    const dt = Math.max(1, t - last);
    last = t;
    const a = Math.exp(-dt / tauMs);
    const s = noisePx * Math.sqrt(1 - a * a);
    nx = a * nx + s * gauss(rng);
    ny = a * ny + s * gauss(rng);
    const p = path.at(Math.max(0, t - lagMs));
    return { t, x: px(p.x + nx), y: px(p.y + ny), type: 'mouse', event: 'move' };
  });
}

/* ===========================================================================
   Mirror Hand
   =========================================================================== */

/** A closed loop (wobbly ellipse) inside size×size; first point = last point. */
export function makeMirrorPath(seed, { size = 256, points = 120 } = {}) {
  const rng = makeRng(seed);
  const wob = Array.from({ length: 3 }, () => ({ a: 0.04 + rng() * 0.06, k: 2 + Math.floor(rng() * 3), ph: rng() * 6.28 }));
  const rx = size * (0.32 + rng() * 0.08);
  const ry = size * (0.24 + rng() * 0.08);
  const out = [];
  for (let i = 0; i <= points; i++) {
    const a = (i / points) * Math.PI * 2;
    let r = 1;
    for (const w of wob) r += w.a * Math.sin(w.k * a + w.ph);
    out.push({ x: size / 2 + rx * r * Math.cos(a), y: size / 2 + ry * r * Math.sin(a) });
  }
  out[points] = { ...out[0] };
  return out;
}

/** Default phases: 5 s baseline, 10 s rotated, 5 s washout. */
export function mirrorPhases(angleDeg, { baselineMs = 5000, rotatedMs = 10000, washoutMs = 5000 } = {}) {
  return [
    { phase: 'baseline', t0: 0, t1: baselineMs, angle_deg: 0 },
    { phase: 'rotated', t0: baselineMs, t1: baselineMs + rotatedMs, angle_deg: angleDeg },
    { phase: 'washout', t0: baselineMs + rotatedMs, t1: baselineMs + rotatedMs + washoutMs, angle_deg: 0 }
  ];
}

function nearestArc(path, cum, x, y) {
  let best = { d: Infinity, s: 0 };
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const u = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2));
    const d = Math.hypot(a.x + u * dx - x, a.y + u * dy - y);
    if (d < best.d) best = { d, s: cum[i] + u * Math.sqrt(len2) };
  }
  return best.s;
}

function arcPoint(path, cum, s) {
  const total = cum[cum.length - 1];
  s = ((s % total) + total) % total;
  let i = 1;
  while (i < cum.length - 1 && cum[i] < s) i++;
  const f = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
  return { x: path[i - 1].x + (path[i].x - path[i - 1].x) * f, y: path[i - 1].y + (path[i].y - path[i - 1].y) * f };
}

/**
 * Simulates tracing with a rotated cursor. `compensation(ctx)` returns the internal rotation
 * estimate (rad) the tracer applies at time t; ctx = { t, theta, observedErr, state }.
 * The cursor moves toward a point a little ahead on the path; the hand direction is that aim
 * minus the compensation, and the cursor shows the hand direction plus the real rotation.
 */
function traceWithRotation(path, phases, seed, compensation, { speed = 130, motorNoise = 0.08 } = {}) {
  const rng = makeRng(seed);
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
  const size = 256;
  const end = phases[phases.length - 1].t1;
  const thetaAt = t => {
    const ph = phases.find(p => t >= p.t0 && t < p.t1);
    return ph ? (ph.angle_deg * Math.PI) / 180 : 0;
  };
  let pos = { ...path[0] };
  let noise = 0;
  const state = { c: 0 };
  let errSum = 0;
  let errN = 0;
  let nextUpdate = 100;
  let nextSample = 0;
  const out = [];
  for (let t = 0; t <= end; t += 5) {
    const theta = thetaAt(t);
    const s = nearestArc(path, cum, pos.x, pos.y);
    const aim = arcPoint(path, cum, s + 0.1 * size);
    const desired = Math.atan2(aim.y - pos.y, aim.x - pos.x);
    if (t >= nextUpdate) {
      const observedErr = errN ? errSum / errN : 0;
      state.c = compensation({ t, theta, observedErr, state });
      errSum = 0;
      errN = 0;
      nextUpdate += 100;
    }
    noise = 0.9 * noise + 0.1 * gauss(rng) * motorNoise * 3;
    const cursorDir = desired - state.c + noise + theta;
    errSum += Math.atan2(Math.sin(cursorDir - desired), Math.cos(cursorDir - desired));
    errN++;
    const v = speed * (0.9 + 0.2 * rng()) * 0.005;
    pos = { x: pos.x + v * Math.cos(cursorDir), y: pos.y + v * Math.sin(cursorDir) };
    if (t >= nextSample) {
      out.push({ t: t + (rng() - 0.5) * 2, x: Math.round(pos.x), y: Math.round(pos.y) });
      nextSample += 1000 / 60;
    }
  }
  return out;
}

/** Human: slow error-driven adaptation (state-space model), which persists into washout. */
export function humanMirror(path, phases, seed) {
  const rng = makeRng(seed ^ 0x9e3779b9);
  const A = 0.998;
  const B = 0.008 + rng() * 0.01;
  return traceWithRotation(path, phases, seed, ({ observedErr, state }) => A * state.c + B * observedErr);
}

/** Bot that reads the angle and cancels it exactly: no error, no learning, no aftereffect. */
export function perfectMirrorBot(path, phases, seed) {
  return traceWithRotation(path, phases, seed, ({ theta }) => theta, { motorNoise: 0.01 });
}

/** Bot that ignores the rotation and only steers by feedback: constant error, no learning. */
export function naiveMirrorBot(path, phases, seed) {
  return traceWithRotation(path, phases, seed, () => 0, { motorNoise: 0.01 });
}

/**
 * Bot that reads the angle and FAKES a learning curve and an aftereffect (exponential).
 * The plan's honest limit: the angle lives on the client, so this is possible.
 */
export function fakeLearnerMirrorBot(path, phases, seed) {
  const rot = phases.find(p => p.phase === 'rotated');
  const thetaR = (rot.angle_deg * Math.PI) / 180;
  return traceWithRotation(path, phases, seed, ({ t }) => {
    if (t < rot.t0) return 0;
    if (t < rot.t1) return thetaR * 0.7 * (1 - Math.exp(-(t - rot.t0) / 3000));
    const atEnd = thetaR * 0.7 * (1 - Math.exp(-(rot.t1 - rot.t0) / 3000));
    return atEnd * Math.exp(-(t - rot.t1) / 1500);
  });
}

/* ===========================================================================
   Passive layer: whole-session event logs
   =========================================================================== */

const HUMAN_ENV = {
  webgl_renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)',
  touch_points: 0,
  mobile: false,
  camera_labels: ['FaceTime HD Camera'],
  webdriver: false,
  botd: 'notbot'
};

const HEADLESS_ENV = {
  webgl_renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
  touch_points: 0,
  mobile: false,
  camera_labels: [],
  webdriver: true,
  botd: 'bot'
};

const FORM = [
  { field: 'amount-input', x: 420, y: 260, text: '4900' },
  { field: 'iban-input', x: 420, y: 340, text: 'DE89 3704 0044 0532 0130 00' },
  { field: 'ref-input', x: 420, y: 420, text: 'Invoice 2026-114' },
  { field: 'submit-btn', x: 520, y: 520, text: null }
];

function typeText(log, rng, field, text, t, { keyGap = [110, 260], hold = [60, 120] } = {}) {
  for (let i = 0; i < text.length; i++) {
    log.keys.push({ t, event: 'down', field });
    log.inputs.push({ t: t + 1, field, inputType: 'insertText', length: i + 1 });
    log.keys.push({ t: t + hold[0] + rng() * (hold[1] - hold[0]), event: 'up', field });
    t += keyGap[0] + rng() * (keyGap[1] - keyGap[0]);
  }
  return t;
}

/** Human on a laptop: curved, uneven mouse paths at ~60 Hz, small corrections, real typing. */
export function humanSession(seed) {
  const rng = makeRng(seed);
  const log = { pointer: [], keys: [], inputs: [], env: { ...HUMAN_ENV } };
  let pos = { x: 200 + rng() * 600, y: 100 + rng() * 400 };
  let t = 500;
  for (const el of FORM) {
    const goal = { x: el.x + gauss(rng) * 8, y: el.y + gauss(rng) * 4 };
    const dur = 450 + rng() * 450;
    const bend = { x: (rng() - 0.5) * 160, y: (rng() - 0.5) * 160 };
    for (let s = 0; s <= dur; s += 1000 / 60 + (rng() - 0.5) * 4) {
      const f = s / dur;
      const mj = f * f * f * (10 - 15 * f + 6 * f * f);
      const curve = 4 * mj * (1 - mj);
      log.pointer.push({
        t: t + s,
        x: Math.round(pos.x + (goal.x - pos.x) * mj + bend.x * curve + gauss(rng)),
        y: Math.round(pos.y + (goal.y - pos.y) * mj + bend.y * curve + gauss(rng)),
        type: 'mouse',
        event: 'move'
      });
    }
    t += dur + 120 + rng() * 300;
    pos = goal;
    log.pointer.push({ t, x: Math.round(pos.x), y: Math.round(pos.y), type: 'mouse', event: 'down' });
    log.pointer.push({ t: t + 80 + rng() * 60, x: Math.round(pos.x), y: Math.round(pos.y), type: 'mouse', event: 'up' });
    t += 300 + rng() * 300;
    if (el.text) t = typeText(log, rng, el.field, el.text, t) + 300 + rng() * 500;
  }
  return log;
}

/** Human on a phone: taps and typing on the virtual keyboard, no mouse at all. */
export function humanPhoneSession(seed) {
  const rng = makeRng(seed);
  const log = { pointer: [], keys: [], inputs: [], env: { ...HUMAN_ENV, touch_points: 5, mobile: true, webgl_renderer: 'Apple GPU', camera_labels: ['Front Camera', 'Back Camera'] } };
  let t = 400;
  for (const el of FORM) {
    const x = Math.round(el.x / 3 + gauss(rng) * 6);
    const y = Math.round(el.y + gauss(rng) * 6);
    log.pointer.push({ t, x, y, type: 'touch', event: 'down' });
    log.pointer.push({ t: t + 70 + rng() * 60, x, y, type: 'touch', event: 'up' });
    t += 400 + rng() * 400;
    if (el.text) t = typeText(log, rng, el.field, el.text, t, { keyGap: [150, 320] }) + 400;
  }
  return log;
}

/** LLM browser agent driving headless Chrome through CDP: direct clicks, `fill()` text. */
export function agentSession(seed) {
  const rng = makeRng(seed);
  const log = { pointer: [], keys: [], inputs: [], env: { ...HEADLESS_ENV } };
  let t = 300;
  for (const el of FORM) {
    log.pointer.push({ t, x: el.x, y: el.y, type: 'mouse', event: 'down' });
    log.pointer.push({ t: t + 5, x: el.x, y: el.y, type: 'mouse', event: 'up' });
    t += 800 + rng() * 2500; // "thinking" between steps
    if (el.text) {
      log.inputs.push({ t, field: el.field, inputType: 'insertText', length: el.text.length });
      t += 600 + rng() * 1500;
    }
  }
  return log;
}

/**
 * Smarter bot (Playwright, headed, stealth): curved mouse paths in evenly spaced steps,
 * real key events with fixed delays, a normal-looking environment.
 * The honest limit of the passive layer: it passes most of these checks.
 */
export function smartBotSession(seed) {
  const rng = makeRng(seed);
  const log = { pointer: [], keys: [], inputs: [], env: { ...HUMAN_ENV } };
  let pos = { x: 640, y: 400 };
  let t = 300;
  for (const el of FORM) {
    const steps = 25;
    const ctrl = { x: (pos.x + el.x) / 2 + (rng() - 0.5) * 200, y: (pos.y + el.y) / 2 + (rng() - 0.5) * 200 };
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      const x = (1 - f) * (1 - f) * pos.x + 2 * (1 - f) * f * ctrl.x + f * f * el.x;
      const y = (1 - f) * (1 - f) * pos.y + 2 * (1 - f) * f * ctrl.y + f * f * el.y;
      log.pointer.push({ t: t + i * 16, x: Math.round(x), y: Math.round(y), type: 'mouse', event: 'move' });
    }
    t += steps * 16 + 50;
    pos = { x: el.x, y: el.y };
    log.pointer.push({ t, x: el.x, y: el.y, type: 'mouse', event: 'down' });
    log.pointer.push({ t: t + 50, x: el.x, y: el.y, type: 'mouse', event: 'up' });
    t += 400;
    if (el.text) t = typeText(log, rng, el.field, el.text, t, { keyGap: [100, 100], hold: [50, 50] }) + 300;
  }
  return log;
}
