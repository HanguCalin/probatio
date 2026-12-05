// Scores an attack trace with the real pursuit feature module.
// Usage: node score_pursuit.mjs trace.json   (trace = { target: [...], pointer: [...], attack? })
import { readFileSync } from 'node:fs';
import { extractPursuitFeatures } from '../client/lib/features/pursuit.js';

const file = process.argv[2];
if (!file) {
  console.error('usage: node score_pursuit.mjs trace.json');
  process.exit(1);
}
const trace = JSON.parse(readFileSync(file, 'utf8'));
const f = extractPursuitFeatures(trace, { diagnostics: true });
console.log(JSON.stringify({ attack: trace.attack ?? file, ...f }, null, 2));
