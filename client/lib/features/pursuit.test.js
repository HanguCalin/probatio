import { describe, it, expect } from 'vitest';
import { extractPursuitFeatures } from './pursuit.js';
import {
  makeTargetPath,
  sampleTarget,
  humanPursuit,
  perfectBot,
  whiteNoiseBot,
  smoothNoiseBot
} from './synthetic.js';

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);

function run(kind, seed, opts = {}) {
  const path = makeTargetPath(seed);
  const pointer = kind(path, seed * 7 + 3);
  return extractPursuitFeatures({ target: sampleTarget(path), pointer }, opts);
}

const median = arr => {
  const v = [...arr].sort((a, b) => a - b);
  return v[Math.floor(v.length / 2)];
};

describe('contract', () => {
  it('returns exactly the contract fields, all numbers', () => {
    const f = run(humanPursuit, 1);
    expect(Object.keys(f).sort()).toEqual(['corrections', 'err_var', 'lag_ms', 'overshoot']);
    for (const v of Object.values(f)) expect(typeof v).toBe('number');
  });

  it('adds diagnostics only when asked', () => {
    const f = run(humanPursuit, 1, { diagnostics: true });
    expect(f).toHaveProperty('jitter_rho');
    expect(f).toHaveProperty('corrections_per_s');
    expect(f).toHaveProperty('samples');
    expect(f).toHaveProperty('duration_ms');
  });

  it('returns nulls, not errors, for missing or too-short input', () => {
    const nulls = { lag_ms: null, overshoot: null, corrections: null, err_var: null };
    expect(extractPursuitFeatures(undefined)).toEqual(nulls);
    expect(extractPursuitFeatures({})).toEqual(nulls);
    expect(extractPursuitFeatures({ pointer: [], target: [] })).toEqual(nulls);
    const path = makeTargetPath(3, { durationMs: 800 });
    expect(extractPursuitFeatures({ target: sampleTarget(path), pointer: perfectBot(path, 1) })).toEqual(nulls);
  });

  it('ignores order, duplicate timestamps and broken samples', () => {
    const path = makeTargetPath(4);
    const target = sampleTarget(path);
    const pointer = humanPursuit(path, 9);
    const clean = extractPursuitFeatures({ target, pointer });
    const messy = [...pointer].reverse();
    messy.push({ t: NaN, x: 1, y: 1 }, null, { t: 100, x: 'a', y: 2 });
    expect(extractPursuitFeatures({ target, pointer: messy })).toEqual(clean);
  });

  it('is deterministic', () => {
    expect(run(humanPursuit, 5)).toEqual(run(humanPursuit, 5));
  });

  it('does not depend on the position unit (px vs 0..1)', () => {
    const path = makeTargetPath(6);
    const target = sampleTarget(path);
    const pointer = humanPursuit(path, 11);
    const scale = s => s.map(p => ({ ...p, x: p.x / 256, y: p.y / 256 }));
    const a = extractPursuitFeatures({ target, pointer });
    const b = extractPursuitFeatures({ target: scale(target), pointer: scale(pointer) });
    expect(b.lag_ms).toBeCloseTo(a.lag_ms, 0);
    expect(b.overshoot).toBeCloseTo(a.overshoot, 2);
    expect(b.err_var).toBeCloseTo(a.err_var, 2);
  });
});

describe('robustness', () => {
  it('survives the pointer leaving the area for a second (gap in samples)', () => {
    const path = makeTargetPath(8);
    const pointer = humanPursuit(path, 3).filter(p => p.t < 4000 || p.t > 5000);
    const f = extractPursuitFeatures({ target: sampleTarget(path), pointer });
    expect(f.lag_ms).toBeGreaterThan(100);
    expect(f.lag_ms).toBeLessThan(300);
  });

  it('never throws on a 1.2 s delay (beyond the −200…800 ms search window) and stays inside the window', () => {
    // The true lag cannot be recovered here; the server's 100–500 ms lag rule must not rely on it.
    const path = makeTargetPath(9);
    const f = extractPursuitFeatures({ target: sampleTarget(path), pointer: perfectBot(path, 1, { lagMs: 1200 }) });
    expect(f.lag_ms === null || (f.lag_ms >= -200 && f.lag_ms <= 800)).toBe(true);
  });
});

describe('lag_ms', () => {
  it('recovers a known delay', () => {
    for (const seed of SEEDS.slice(0, 8)) {
      expect(Math.abs(run(perfectBot, seed).lag_ms)).toBeLessThan(20);
      const lagged = run((p, s) => perfectBot(p, s, { lagMs: 200 }), seed);
      expect(Math.abs(lagged.lag_ms - 200)).toBeLessThan(20);
    }
  });

  it('puts the human model in a human range (100–300 ms)', () => {
    for (const seed of SEEDS) {
      const { lag_ms } = run(humanPursuit, seed);
      expect(lag_ms).toBeGreaterThan(100);
      expect(lag_ms).toBeLessThan(300);
    }
  });
});

describe('separating humans from bots (synthetic)', () => {
  const human = SEEDS.map(s => run(humanPursuit, s, { diagnostics: true }));
  const delayed = SEEDS.map(s => run((p, x) => perfectBot(p, x, { lagMs: 200 }), s, { diagnostics: true }));
  const white = SEEDS.map(s => run(whiteNoiseBot, s, { diagnostics: true }));
  const smooth = SEEDS.map(s => run(smoothNoiseBot, s, { diagnostics: true }));

  it('err_var: a replayed path with a fixed delay explains almost all its error; a human does not', () => {
    for (const f of human) expect(f.err_var).toBeGreaterThan(0.15);
    for (const f of delayed) expect(f.err_var).toBeLessThan(0.05);
    for (const f of white) expect(f.err_var).toBeLessThan(0.1);
  });

  it('overshoot: humans overshoot turning points more than delayed bots', () => {
    expect(median(human.map(f => f.overshoot))).toBeGreaterThan(0.06);
    for (const f of delayed) expect(f.overshoot).toBeLessThan(0.02);
    expect(median(white.map(f => f.overshoot))).toBeLessThan(median(human.map(f => f.overshoot)));
  });

  it('corrections: intermittent human control makes more speed bursts than a clean bot', () => {
    expect(median(human.map(f => f.corrections))).toBeGreaterThan(2 * median(delayed.map(f => f.corrections)));
  });

  it('jitter_rho: per-sample synthetic noise is anti-correlated; human movement is smooth', () => {
    for (const f of white) expect(f.jitter_rho).toBeLessThan(0.1);
    for (const f of human) expect(f.jitter_rho).toBeGreaterThan(0.5);
  });

  it('known limit: smooth (low-pass) noise hides the jitter signature', () => {
    // Documented on purpose for the attack matrix: this bot needs err_var / overshoot to be caught.
    expect(median(smooth.map(f => f.jitter_rho))).toBeGreaterThan(0.1);
    expect(median(smooth.map(f => f.err_var))).toBeLessThan(median(human.map(f => f.err_var)));
  });
});

describe('a trace that stops following counts as missing (fallback floor, not a pass)', () => {
  const NULLS = { lag_ms: null, overshoot: null, corrections: null, err_var: null };
  const setup = (seed = 3) => {
    const path = makeTargetPath(seed);
    return { target: sampleTarget(path), pointer: humanPursuit(path, seed * 7 + 3) };
  };

  it('a full human trace still gets numbers, with a short still stretch', () => {
    for (const seed of SEEDS) {
      const { target, pointer } = setup(seed);
      const f = extractPursuitFeatures({ target, pointer }, { diagnostics: true });
      expect(f.lag_ms).not.toBeNull();
      expect(f.longest_still_ms).toBeLessThan(1500);
    }
  });

  it('pointer events stop 2 s before the target ends → all null', () => {
    const { target, pointer } = setup();
    const end = target[target.length - 1].t;
    const f = extractPursuitFeatures({ target, pointer: pointer.filter(s => s.t < end - 2000) }, { diagnostics: true });
    for (const k of Object.keys(NULLS)) expect(f[k]).toBeNull();
    expect(f.longest_still_ms).toBeGreaterThanOrEqual(2000);
  });

  it('the cursor parks for 2 s mid-test (events keep coming from the same spot) → all null', () => {
    const { target, pointer } = setup();
    const parked = pointer.map(s => (s.t >= 4000 && s.t < 6000 ? { ...s, ...pointer.find(p => p.t >= 4000), t: s.t } : s));
    expect(extractPursuitFeatures({ target, pointer: parked })).toEqual(NULLS);
  });

  it('the pointer starts 3 s after the target → all null; 0.8 s late is fine', () => {
    const { target, pointer } = setup();
    expect(extractPursuitFeatures({ target, pointer: pointer.filter(s => s.t >= 3000) })).toEqual(NULLS);
    expect(extractPursuitFeatures({ target, pointer: pointer.filter(s => s.t >= 800) }).lag_ms).not.toBeNull();
  });

  it('sitting still after the target ends (end message in flight) does not count', () => {
    const { target, pointer } = setup();
    const end = target[target.length - 1].t;
    const last = pointer.filter(s => s.t <= end).at(-1);
    const after = [...pointer.filter(s => s.t <= end), { ...last, t: end + 2500 }, { t: end + 3000, x: last.x + 100, y: last.y + 100 }];
    const f = extractPursuitFeatures({ target, pointer: after }, { diagnostics: true });
    expect(f.lag_ms).not.toBeNull();
    expect(f.longest_still_ms).toBeLessThan(1500);
  });
});
