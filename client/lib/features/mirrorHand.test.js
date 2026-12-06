import { describe, it, expect } from 'vitest';
import { extractMirrorHandFeatures } from './mirrorHand.js';
import {
  makeMirrorPath,
  mirrorPhases,
  humanMirror,
  perfectMirrorBot,
  naiveMirrorBot,
  fakeLearnerMirrorBot
} from './synthetic.js';

const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);
const angleFor = seed => (seed % 2 ? 1 : -1) * (30 + ((seed * 7) % 31)); // ±30–60°, both directions

function run(gen, seed, opts) {
  const path = makeMirrorPath(seed);
  const phases = mirrorPhases(angleFor(seed));
  return extractMirrorHandFeatures({ path, cursor: gen(path, phases, seed), phases }, opts);
}

describe('contract', () => {
  it('returns exactly the contract fields', () => {
    const f = run(humanMirror, 1);
    expect(Object.keys(f).sort()).toEqual(['aftereffect', 'learning_rate']);
    expect(typeof f.learning_rate).toBe('number');
    expect(typeof f.aftereffect).toBe('number');
  });

  it('returns nulls for missing input, missing rotation or a too-short rotated phase', () => {
    const nulls = { learning_rate: null, aftereffect: null };
    expect(extractMirrorHandFeatures(undefined)).toEqual(nulls);
    expect(extractMirrorHandFeatures({ path: [], cursor: [], phases: [] })).toEqual(nulls);

    const path = makeMirrorPath(2);
    const phases = mirrorPhases(40);
    const cursor = humanMirror(path, phases, 2);
    expect(extractMirrorHandFeatures({ path, cursor, phases: phases.filter(p => p.phase !== 'rotated') })).toEqual(nulls);

    const short = mirrorPhases(40, { rotatedMs: 2000 });
    const f = extractMirrorHandFeatures({ path, cursor: humanMirror(path, short, 2), phases: short });
    expect(f.learning_rate).toBeNull();
  });

  it('is deterministic and ignores sample order', () => {
    const path = makeMirrorPath(3);
    const phases = mirrorPhases(-45);
    const cursor = humanMirror(path, phases, 3);
    const a = extractMirrorHandFeatures({ path, cursor, phases });
    const b = extractMirrorHandFeatures({ path, cursor: [...cursor].reverse(), phases });
    expect(b).toEqual(a);
  });

  it('works for clockwise and counter-clockwise rotations alike', () => {
    const path = makeMirrorPath(4);
    for (const angle of [45, -45]) {
      const phases = mirrorPhases(angle);
      const f = extractMirrorHandFeatures({ path, cursor: humanMirror(path, phases, 4), phases });
      expect(f.learning_rate).toBeGreaterThan(0.3);
      expect(f.aftereffect).toBeGreaterThan(0.2);
    }
  });
});

describe('tracing direction', () => {
  it('gives the same result when the loop is traced the other way round', () => {
    const path = makeMirrorPath(5);
    const phases = mirrorPhases(50);
    const cursor = humanMirror(path, phases, 5);
    const forward = extractMirrorHandFeatures({ path, cursor, phases });
    // Same movement, but the reference path listed in the opposite order = the user went the other way.
    const reversed = extractMirrorHandFeatures({ path: [...path].reverse(), cursor, phases });
    expect(reversed.learning_rate).toBeCloseTo(forward.learning_rate, 1);
    expect(reversed.aftereffect).toBeCloseTo(forward.aftereffect, 1);
  });

  it('handles a user who switches direction between phases', () => {
    const path = makeMirrorPath(6);
    const phases = mirrorPhases(45);
    const fwd = humanMirror(path, phases, 6);
    // Rotated phase traced the other way round: mirror the loop and the cursor across the vertical axis,
    // which reverses the direction of travel and the rotation sign together.
    const mirrored = humanMirror(path.map(p => ({ x: 256 - p.x, y: p.y })), mirrorPhases(-45), 6).map(c => ({ ...c, x: 256 - c.x }));
    const rot = phases[1];
    const cursor = [...fwd.filter(c => c.t < rot.t0 || c.t >= rot.t1), ...mirrored.filter(c => c.t >= rot.t0 && c.t < rot.t1)];
    const f = extractMirrorHandFeatures({ path, cursor, phases });
    expect(f.learning_rate).toBeGreaterThan(0.2);
  });
  it('handles a user who turns around in the middle of the rotated phase', () => {
    // The same loop traced one way, then (from 60% of the rotated phase on) the other way round.
    SEEDS.forEach((seed, i) => {
      const path = makeMirrorPath(seed);
      const phases = mirrorPhases(i % 2 ? 45 : -45);
      const fwd = humanMirror(path, phases, seed);
      const back = humanMirror([...path].reverse(), phases, seed);
      const rot = phases[1];
      const turn = rot.t0 + (rot.t1 - rot.t0) * 0.6;
      const cursor = [...fwd.filter(c => c.t < turn), ...back.filter(c => c.t >= turn)];
      const turned = extractMirrorHandFeatures({ path, cursor, phases });
      const straight = extractMirrorHandFeatures({ path, cursor: fwd, phases });
      expect(Math.abs(turned.learning_rate - straight.learning_rate)).toBeLessThan(0.1);
    });
  });

  it('leaves the feature out when the cursor mostly moves against the path', () => {
    const path = makeMirrorPath(3);
    const phases = mirrorPhases(45);
    const cursor = humanMirror(path, phases, 3);
    const rot = phases[1];
    // Late in the rotated phase: back and forth along the loop with a little net progress (as in a real
    // capture), so about half the samples move against the path.
    const cum = [0];
    for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
    const at = s => {
      s = ((s % cum.at(-1)) + cum.at(-1)) % cum.at(-1);
      let i = 1;
      while (i < cum.length - 1 && cum[i] < s) i++;
      const f = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
      return { x: path[i - 1].x + (path[i].x - path[i - 1].x) * f, y: path[i - 1].y + (path[i].y - path[i - 1].y) * f };
    };
    const late = rot.t1 - (rot.t1 - rot.t0) * 0.3;
    const wild = cursor.map(c => {
      if (c.t < late || c.t >= rot.t1) return c;
      const u = c.t - late;
      return { ...c, ...at(0.03 * u + 40 * Math.sin(u / 120)) };
    });
    expect(extractMirrorHandFeatures({ path, cursor: wild, phases }).learning_rate).toBeNull();
    expect(extractMirrorHandFeatures({ path, cursor, phases }).learning_rate).not.toBeNull();
  });
});

describe('unclear direction and jumps', () => {
  it('a long pause mid-rotation (no progress) leaves those samples out instead of guessing', () => {
    const path = makeMirrorPath(4);
    const phases = mirrorPhases(45);
    const cursor = humanMirror(path, phases, 4);
    const rot = phases[1];
    const t0 = rot.t0 + 4000;
    const hold = cursor.find(c => c.t >= t0);
    // 1.5 s of tiny jitter on one spot: moving, but no progress along the path.
    const paused = cursor.map(c => (c.t >= t0 && c.t < t0 + 1500 ? { ...c, x: hold.x + 3 * Math.sin(c.t / 30), y: hold.y + 3 * Math.cos(c.t / 30) } : c));
    const a = extractMirrorHandFeatures({ path, cursor, phases }, { diagnostics: true });
    const b = extractMirrorHandFeatures({ path, cursor: paused, phases }, { diagnostics: true });
    expect(b.samples).toBeLessThan(a.samples);
    expect(Math.abs(b.learning_rate - a.learning_rate)).toBeLessThan(0.1);
  });

  it('one big jump does not set the direction for the second around it', () => {
    const path = makeMirrorPath(2);
    const phases = mirrorPhases(-45);
    const cursor = humanMirror(path, phases, 2);
    const rot = phases[1];
    const tj = rot.t1 - 2000; // inside the late window
    // At tj the cursor jumps back along the loop (a glitch) and carries on tracing from there: one huge
    // progress step against the direction of travel, then normal progress again.
    const i = cursor.findIndex(c => c.t >= tj);
    const lag = 90; // samples: the jump lands where the cursor was ~0.75 s earlier
    const jumped = cursor.map((c, k) => (k >= i && c.t < rot.t1 ? { ...c, x: cursor[k - lag].x, y: cursor[k - lag].y } : c));
    const a = extractMirrorHandFeatures({ path, cursor, phases });
    const b = extractMirrorHandFeatures({ path, cursor: jumped, phases });
    expect(Math.abs(b.learning_rate - a.learning_rate)).toBeLessThan(0.1);
  });
});

describe('separating humans from bots (synthetic)', () => {
  it('human model: partial learning and a clear aftereffect', () => {
    for (const s of SEEDS) {
      const f = run(humanMirror, s);
      expect(f.learning_rate).toBeGreaterThan(0.3);
      expect(f.learning_rate).toBeLessThan(0.9);
      expect(f.aftereffect).toBeGreaterThan(0.3);
    }
  });

  it('a bot that cancels the angle exactly shows no learning and no aftereffect', () => {
    for (const s of SEEDS) {
      const f = run(perfectMirrorBot, s);
      expect(Math.abs(f.learning_rate)).toBeLessThan(0.1);
      expect(Math.abs(f.aftereffect)).toBeLessThan(0.1);
    }
  });

  it('a bot that ignores the rotation shows no learning and no aftereffect', () => {
    for (const s of SEEDS) {
      const f = run(naiveMirrorBot, s);
      expect(Math.abs(f.learning_rate)).toBeLessThan(0.1);
      expect(f.aftereffect).toBeLessThan(0.15);
    }
  });

  it('known limit: a bot that reads the angle can fake both features', () => {
    // Kept on purpose for the attack matrix (the angle lives on the client).
    for (const s of SEEDS.slice(0, 4)) {
      const f = run(fakeLearnerMirrorBot, s);
      expect(f.learning_rate).toBeGreaterThan(0.3);
      expect(f.aftereffect).toBeGreaterThan(0.3);
    }
  });
});
