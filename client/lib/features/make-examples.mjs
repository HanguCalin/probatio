// Regenerates contracts/examples/*.json from the synthetic generators, so the examples always
// match what the feature modules really output.  Run: node make-examples.mjs
import { writeFileSync } from 'node:fs';
import { extractPursuitFeatures } from './pursuit.js';
import { extractMirrorHandFeatures } from './mirrorHand.js';
import { extractPassiveFeatures } from './passive.js';
import * as S from './synthetic.js';

const out = new URL('../../../contracts/examples/', import.meta.url);
const write = (name, obj) => writeFileSync(new URL(name, out), JSON.stringify(obj, null, 2) + '\n');
const head = (arr, n) => arr.slice(0, n);

// Pursuit
const path = S.makeTargetPath(42);
const target = S.sampleTarget(path);
const pointer = S.humanPursuit(path, 7);
write('pursuit.raw.json', {
  _note: 'Truncated: a real 10 s trace has ~300 target frames and ~600 pointer samples.',
  target: head(target, 4),
  pointer: head(pointer, 6)
});
write('pursuit.results.json', {
  nonce: 'b81e…',
  test: 'pursuit',
  features: extractPursuitFeatures({ target, pointer }),
  client_duration_ms: 10000
});
write('pursuit.results.bot.json', {
  nonce: 'b81e…',
  test: 'pursuit',
  features: extractPursuitFeatures({ target, pointer: S.whiteNoiseBot(path, 7) }),
  client_duration_ms: 10000
});

// Mirror Hand
const mpath = S.makeMirrorPath(42);
const phases = S.mirrorPhases(42);
const cursor = S.humanMirror(mpath, phases, 7);
write('mirror_hand.raw.json', {
  _note: 'Truncated: path has ~120 points, cursor ~1200 samples over 20 s.',
  path: head(mpath, 4),
  cursor: head(cursor, 6),
  phases
});
write('mirror_hand.results.json', {
  nonce: 'b81e…',
  test: 'mirror_hand',
  features: extractMirrorHandFeatures({ path: mpath, cursor, phases }),
  client_duration_ms: 20000
});
write('mirror_hand.results.bot.json', {
  nonce: 'b81e…',
  test: 'mirror_hand',
  features: extractMirrorHandFeatures({ path: mpath, cursor: S.perfectMirrorBot(mpath, phases, 7), phases }),
  client_duration_ms: 20000
});

// Passive
const human = S.humanSession(7);
write('passive.raw.json', {
  _note: 'Truncated. `inputs` is a proposed addition to the raw format (needed for text_without_keys).',
  pointer: head(human.pointer, 4),
  keys: head(human.keys, 3),
  inputs: head(human.inputs, 2),
  env: human.env
});
write('signals.human.json', { nonce: 'b81e…', passive: extractPassiveFeatures(human), trap_fields: {} });
write('signals.agent.json', {
  nonce: 'b81e…',
  passive: extractPassiveFeatures(S.agentSession(7)),
  trap_fields: { 'ref-input': 'RX-7Q4K Invoice 2026-114', 'confirm-reference': 'RX-7Q4K' }
});
console.log('examples written');
