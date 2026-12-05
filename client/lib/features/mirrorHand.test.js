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
