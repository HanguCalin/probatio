# client/lib/features/ (owner: Tudor)

Pure JavaScript feature modules: raw input in, feature object out (shapes in `contracts/README.md`). No UI, no DOM access, so they run in the browser and in Node tests alike.

| Module | Status | Features |
| --- | --- | --- |
| `pursuit.js` | done, tested | `lag_ms`, `overshoot`, `corrections`, `err_var` (+ diagnostic `jitter_rho`) |
| `mirrorHand.js` | done, tested | `learning_rate`, `aftereffect` |
| `passive.js` | done, tested | `mouse_event_rate`, `teleport_ratio`, `text_without_keys`, `input_mismatch`, `software_renderer`, `botd_bot`, `webdriver`, `virtual_camera` |
| `synthetic.js` | done | seeded human-like and bot-like traces for all three |
| `make-examples.mjs` | done | regenerates `contracts/examples/*.json` from the modules |

## Run the tests

The modules have no dependencies. Their tests run with the rest of the client:

```
cd client
npm ci
npm test                          # all client tests
npx vitest run lib/features       # only these modules
```

## `pursuit.js`

```js
import { extractPursuitFeatures } from './pursuit.js';

const features = extractPursuitFeatures({ pointer, target });
// { lag_ms: 139, overshoot: 0.1, corrections: 69, err_var: 0.28 }
```

- `pointer`: `[{ t, x, y }]` finger or mouse positions; `target`: `[{ t, x, y }]` the shape's true position per frame. Same unit for both (px or 0..1), `t` in ms from the start of the test.
- A feature that cannot be computed (under 1.5 s of overlap or under 10 samples) is `null`.
- `{ diagnostics: true }` adds `jitter_rho`, `corrections_per_s`, `samples`, `duration_ms` (not in the contract yet).

| Feature | Meaning | Synthetic human | Synthetic bots |
| --- | --- | --- | --- |
| `lag_ms` | Delay that best aligns pointer velocity with target velocity (cross-correlation, −200…800 ms) | 115–205 | perfect ≈ 0; "humanised" bots ≈ their set delay (200) |
| `overshoot` | Mean travel past the target's turning points, as a fraction of the movement into each turn | median 0.10 | delayed replay 0.00; noisy bots ≈ 0.03–0.04 |
| `corrections` | Speed bursts (sub-movements) over the whole trace | ~69 in 10 s | clean bots ~13; noisy bots also high, so this alone does not catch them |
| `err_var` | Share of tracking error not explained by a pure delay | 0.20–0.59 | delayed replay 0.00; white-noise bot ≤ 0.04; smooth-noise bot median 0.08 |
| `jitter_rho` (diagnostic) | Lag-1 autocorrelation of raw pointer increments | 0.82–0.90 | white-noise bot ≤ 0.05; smooth-noise bot ≈ 0.36 |

Ranges come from 60 seeded synthetic traces each. **They are models, not people:** real thresholds must come from traces captured with `analysis/capture.html` during calibration.

Known limit (kept as a test on purpose): a bot with a human-like delay and *smooth* noise passes the jitter check; it is only caught by `err_var` and `overshoot`, and a well-tuned one may pass. This belongs in the attack matrix.

## `mirrorHand.js`

```js
import { extractMirrorHandFeatures } from './mirrorHand.js';
extractMirrorHandFeatures({ path, cursor, phases });
// { learning_rate: 0.54, aftereffect: 0.7 }
```

- `path`: `[{ x, y }]` the loop to trace (first point = last point for a loop); `cursor`: `[{ t, x, y }]` the **displayed** (rotated) cursor; `phases`: `[{ phase: 'baseline'|'rotated'|'washout', t0, t1, angle_deg }]`. The client rotates each hand delta by `[cos −sin; sin cos]` in screen coordinates.
- Error = angle between the cursor's motion and the direction to a point 10% of the path size ahead (where the user aims), minus the user's own baseline bias.
- Synthetic: human learning 0.43–0.64, aftereffect 0.49–0.90; angle-cancelling and rotation-ignoring bots ≈ 0. **Known limit:** a bot that reads the angle can fake both (test kept on purpose).

## `passive.js`

```js
import { extractPassiveFeatures } from './passive.js';
extractPassiveFeatures({ pointer, keys, inputs, env });
```

- `pointer` from pointermove/pointerdown/pointerup (use pointerdown for clicks); `keys` from keydown/keyup with `field` = data-testid; `inputs` from `input` events with `inputType`; `env` = `{ webgl_renderer, touch_points, camera_labels, mobile, webdriver, botd }`.
- Paste, drop, autofill and deletions never count as "text without keys". A phone with no mouse gets `null` mouse features, not a bot flag.
- Synthetic: the CDP agent trips every check; the Playwright smart bot with curves and real typing passes all of them (**known limit**, test kept on purpose).

## Proposals for the contract

1. **Where pursuit features are computed (needs a team decision).** `pursuit.js` needs the shape's true path (`target`), but contracts §3 / decision #19 say the path never reaches the client. As the contract stands, the client cannot call it with real data. Options: (a) the client sends the pointer trace + its frame-receipt log and the **server** computes the features (Python port of `pursuit.js`, ~1 h, or run it with Node); (b) accept the gap. Sending the path after the test does not help: a bot could then build a matching trace.
2. Add `inputs: [{ t, field, inputType, length }]` to the raw input format; without it `text_without_keys` is null.
3. Add `mobile`, `webdriver` and `botd` to the raw `env` (`passive.js` reads them; the contract lists only `webgl_renderer`, `touch_points`, `camera_labels`).
4. Add `jitter_rho` to the pursuit features (below).
5. Mirror Hand raw input `{ path, cursor, phases }` is not in the contract yet.

### `jitter_rho`

Add `jitter_rho` to the pursuit features. On synthetic data it is the only feature that catches the naive "delay + random noise" bot on its own. Needs agreement from all three before `contracts/README.md` changes.
