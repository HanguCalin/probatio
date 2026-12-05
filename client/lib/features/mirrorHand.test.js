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
