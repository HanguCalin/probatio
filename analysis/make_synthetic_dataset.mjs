// Writes analysis/data/synthetic.jsonl: one row per (actor, test) run, using the same generators
// as the unit tests, so the calibration notebook runs before any real capture exists.
// Usage: node analysis/make_synthetic_dataset.mjs [runsPerActor=40]
import { mkdirSync, writeFileSync } from 'node:fs';
import { extractPursuitFeatures } from '../client/lib/features/pursuit.js';
import { extractMirrorHandFeatures } from '../client/lib/features/mirrorHand.js';
import { extractPassiveFeatures } from '../client/lib/features/passive.js';
import * as S from '../client/lib/features/synthetic.js';

const runs = Number(process.argv[2] || 40);
const rows = [];
const add = (actor, test, features) => rows.push({ source: 'synthetic', actor, test, features });

for (let i = 1; i <= runs; i++) {
  const path = S.makeTargetPath(1000 + i);
  const target = S.sampleTarget(path);
  const pf = pointer => extractPursuitFeatures({ target, pointer }, { diagnostics: true });
  add('human', 'pursuit', pf(S.humanPursuit(path, i)));
  add('smart_bot', 'pursuit', pf(S.smoothNoiseBot(path, i)));
  add('white_noise_bot', 'pursuit', pf(S.whiteNoiseBot(path, i)));
  add('perfect_bot', 'pursuit', pf(S.perfectBot(path, i)));

  const mpath = S.makeMirrorPath(2000 + i);
  const phases = S.mirrorPhases((i % 2 ? 1 : -1) * (30 + (i * 7) % 31));
  const mf = cursor => extractMirrorHandFeatures({ path: mpath, cursor, phases });
  add('human', 'mirror_hand', mf(S.humanMirror(mpath, phases, i)));
  add('perfect_bot', 'mirror_hand', mf(S.perfectMirrorBot(mpath, phases, i)));
  add('smart_bot', 'mirror_hand', mf(S.fakeLearnerMirrorBot(mpath, phases, i)));

  add('human', 'passive', extractPassiveFeatures(S.humanSession(i)));
  add('browser_use', 'passive', extractPassiveFeatures(S.agentSession(i)));
  add('smart_bot', 'passive', extractPassiveFeatures(S.smartBotSession(i)));
}

const dir = new URL('./data/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('synthetic.jsonl', dir), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
console.log(`wrote ${rows.length} rows to analysis/data/synthetic.jsonl`);
