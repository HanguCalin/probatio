# client/lib/features/ (owner: Tudor)

Pure JavaScript feature modules: raw input in, feature object out (shapes in `contracts/README.md`). No UI, no DOM access, so they run in the browser and in Node tests alike.

- `pursuit.js`: lag, overshoot, corrections, error variability
- `mirrorHand.js`: learning curve, aftereffect
- `passive.js`: mouse event rate, teleport clicks, text without key events, input-type mismatch, WebGL renderer verdict

Test with Vitest on synthetic human-like vs bot-like data and on traces from `analysis/capture.html`.
