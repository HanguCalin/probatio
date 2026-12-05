# Attack matrix

Which attack beats which layer. **Status as of 2026-12-05: filled from synthetic data and our own solver runs; the live runs (each bot 5×) happen at calibration, H16–18.** Replace every *expected* with the measured result.

Legend: ✅ caught · ⚠️ partly / weak evidence · ❌ passes · — not applicable · ? not measured yet

| Attack | Pursuit | Mirror Hand | Passive layer | Agent traps | Light & Move | Hand Over Face |
| --- | --- | --- | --- | --- | --- | --- |
| **browser-use agent** (LLM + CDP) | ✅ expected: cannot follow the shape | ✅ expected | ✅ synthetic: no mouse moves, every click teleports, text without keys, SwiftShader, webdriver | ✅ expected if it reads the hidden copy | ✅ no camera | ✅ no camera |
| **Smart bot, naive** (Playwright, jumps + `fill()`) | ✅ solver run: lag 51 ms, err_var 0.07 | ? | ✅ teleports, text without keys | — never reads | — | — |
| **Smart bot, humanized** (curves, typing, 200 ms delay + smooth noise) | ⚠️ solver run: lag 267 ms and jitter look human; caught by err_var 0.06 and overshoot 0.02 | ? | ❌ synthetic: passes all passive checks | — | — | — |
| **"Humanizer" with white noise** (delay + per-sample noise) | ✅ synthetic: jitter_rho ≤ 0.05, err_var ≤ 0.04 | — | ? | — | — | — |
| **Angle-reading bot, exact** (cancels the rotation) | — | ✅ synthetic: learning_rate 0, aftereffect 0 | ? | — | — | — |
| **Angle-reading bot, fake learning curve** | — | ❌ synthetic: learning 0.55, aftereffect 0.52 (the angle lives on the client) | ? | — | — | — |
| **Frame-differencing solver** (shape finding only) | finds the shape in 0.34 ms/frame, 100% of frames: recognition alone protects nothing; the score comes from how the cursor follows | — | — | — | — | — |
| **OBS video replay** | — | — | ⚠️ camera name "OBS Virtual Camera" (renameable) | — | ✅ expected: old colour schedule | ✅ expected: wrong gestures |
| **Live face swap** | — | — | ? | — | ❌ expected (plan's honest limit) | ⚠️ expected: covering the face degrades the swap |
| **Paid human** | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |

## Takeaways for the pitch

1. **Finding the shape is free** (0.34 ms). Only the way you follow it separates people from programs.
2. **Every single layer falls to some attacker**; the humanized smart bot needs to beat pursuit, Mirror Hand *and* the camera tests at once. That is the cost argument.
3. **Paid humans pass everything**: accountability (passkey + limits) handles them, not detection.

## How each cell was filled

| Source | Command |
| --- | --- |
| Synthetic | `cd client/lib/features && npm test` (tests named "known limit" document the ❌ cells) |
| Frame-diff solver | `attacks/.venv/bin/python attacks/frame_diff.py --selftest --out t.json --cursor exact|humanized`, then `node attacks/score_pursuit.mjs t.json` |
| Live bots | `smart_bot.py`, `browser_use_agent.py` against `analysis/capture.html`, then the real app |
