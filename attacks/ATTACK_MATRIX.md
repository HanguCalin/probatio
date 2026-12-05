# Attack matrix

Which attack beats which layer. **Status as of 2026-12-05: synthetic data and our own solver runs, scored with the server's real `scoring.signal_for_test` (main at a055f83). The live runs (each bot 5×) happen at calibration, H16–18; replace every *expected* with the measured result.**

Legend: ✅ caught (negative signal) · ⚠️ partly / weak evidence · ❌ passes (positive signal) · — not applicable · ? not measured yet

## Live tests: net signal from the server's current rules

A test is one signal (its rules summed, clipped to ±2). Positive = looks human.

| Attack | Pursuit (current rules) | Pursuit (proposed rules, below) | Mirror Hand |
| --- | --- | --- | --- |
| Human model (reference) | +2.0 | +1.6 | +1.8 |
| Perfect bot (lag 0) | ✅ −1.4 | ✅ −2.0 | — |
| Frame-diff solver, cursor on the estimate | ✅ −1.4 (lag 51 ms) | ✅ −2.0 | — |
| Frame-diff solver, humanized (200 ms delay + smooth noise) | ❌ **+0.4** | ✅ −1.2 | — |
| "Humanizer" with white noise | ❌ **+0.4** | ✅ −1.2 | — |
| "Humanizer" with smooth noise | ❌ **+0.4** | ✅ −1.2 | — |
| Angle-cancelling bot | — | — | ✅ −1.6 |
| Rotation-ignoring bot | — | — | ✅ −1.6 |
| Bot that reads the angle and fakes a learning curve | — | — | ❌ +1.8 (the angle lives on the client) |

**Why the humanized bots pass today:** their lag looks human (+0.8), and `corrections ≥ 3` gives +0.4 to everyone (humans and noisy bots both make ~70 speed bursts in 10 s). `overshoot` and `err_var` do catch them (−0.4 each) but are outweighed.

**Proposed pursuit rules for Matei** (from synthetic data only; recalibrate at H16):

| Feature | Rule | Good | Bad |
| --- | --- | --- | --- |
| `lag_ms` | range 100–500 | +0.6 | −1.0 |
| `overshoot` | min 0.05 | +0.4 | −0.6 |
| `err_var` | min 0.15 | +0.6 | −1.2 |
| `corrections` | drop the rule (no separation), or min ~40 per 10 s | 0 | 0 |

The frame-differencing solver finds the shape in 0.34 ms per frame, inside the shape on 100% of frames: recognition protects nothing; only *how* the cursor follows does.

## Other layers

| Attack | Passive layer | Agent traps | Light & Move | Hand Over Face |
| --- | --- | --- | --- | --- |
| **browser-use agent** (LLM + CDP) | ✅ synthetic: no mouse moves, every click teleports, text without keys, SwiftShader, webdriver | ✅ expected if it reads the hidden copy | ✅ no camera | ✅ no camera |
| **Smart bot, naive** (Playwright, jumps + `fill()`) | ✅ teleports, text without keys | — never reads | — | — |
| **Smart bot, humanized** (curves, typing) | ❌ synthetic: passes all passive checks | — never reads | — | — |
| **Agent using JS `.click()`** (no pointer events) | ⚠️ mouse features stay null on purpose (keyboard-only users must not be marked down); still caught by text without keys if it uses `fill()` | ? | — | — |
| **OBS video replay** | ⚠️ camera name "OBS Virtual Camera" (renameable) | — | ✅ expected: old colour schedule | ✅ expected: wrong gestures |
| **Live face swap** | ? | — | ❌ expected (plan's honest limit) | ⚠️ expected: covering the face degrades the swap |
| **Paid human** | ❌ | ❌ | ❌ | ❌ |

**To check at calibration:** the faint-pixel traps on `capture.html` are only ~8 levels above the background (contrast ≈ 1.07). Look at the browser-use agent's screenshots; if compression erases the text, raise the contrast a little.

## Takeaways for the pitch

1. **Finding the shape is free** (0.34 ms). Only the way you follow it separates people from programs.
2. **Every single layer falls to some attacker**; a humanized bot must beat pursuit, Mirror Hand *and* the camera tests at once. That is the cost argument.
3. **Paid humans pass everything**: accountability (passkey + limits) handles them, not detection.

## How each cell was filled

| Source | Command |
| --- | --- |
| Synthetic | `cd client/lib/features && npx vitest run` (tests named "known limit" document the ❌ cells) |
| Frame-diff solver | `attacks/.venv/bin/python attacks/frame_diff.py --selftest --out t.json --cursor exact\|humanized`, then `node attacks/score_pursuit.mjs t.json` |
| Server score | `python attacks/server_score.py feats.json` (any `{test, features}` file, or `score_pursuit.mjs` output; needs the server's requirements) |
| Live bots | `smart_bot.py`, `browser_use_agent.py` against `analysis/capture.html`, then the real app |
