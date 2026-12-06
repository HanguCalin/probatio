// Features of every unique human session in analysis/data/, recomputed with the feature modules.
// Usage (repo root): node analysis/score_sessions.mjs > /tmp/sessions.json
// Output: [{ name, test, features }] (the format attacks/server_score.py and score_sessions.py read).
// A run downloaded twice (same started_at and seeds) counts once. The person comes from the file name.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extractPursuitFeatures } from '../client/lib/features/pursuit.js';
import { extractMirrorHandFeatures } from '../client/lib/features/mirrorHand.js';
import { extractPassiveFeatures } from '../client/lib/features/passive.js';

const dir = fileURLToPath(new URL('./data/', import.meta.url));
const seen = new Set();
const out = [];
for (const f of readdirSync(dir).filter(f => /^capture-human-.+\.json$/.test(f)).sort()) {
  const rec = JSON.parse(readFileSync(dir + f, 'utf8'));
  const key = rec.meta?.started_at ? [rec.meta.started_at, rec.pursuit?.seed, rec.mirror_hand?.seed].join('|') : f;
  if (seen.has(key)) continue;
  seen.add(key);
  const person = f.replace(/\.json$/, '').split('-').slice(2, -1).join('-');
  const name = `${person}-${(rec.meta?.started_at || f).slice(11, 23)}`;
  if (rec.pursuit) out.push({ name, test: 'pursuit', features: extractPursuitFeatures(rec.pursuit) });
  if (rec.mirror_hand) out.push({ name, test: 'mirror_hand', features: extractMirrorHandFeatures(rec.mirror_hand) });
  if (rec.passive) out.push({ name, test: 'passive', features: extractPassiveFeatures(rec.passive) });
}
console.log(JSON.stringify(out));
