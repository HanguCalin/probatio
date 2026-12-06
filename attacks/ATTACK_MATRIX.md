# Attack matrix

Which attack beats which layer. **Status as of 2026-12-06: synthetic models, our own solver runs, measured `smart_bot.py`, `frame_diff.py` and browser-use runs, scored with the server's real `scoring.py`. Main runs the rules of PR #55. Replace every *expected* with a measured result when it is run.**

Legend: ✅ caught (negative signal) · ⚠️ partly / weak evidence · ❌ passes (positive signal) · — not applicable · ? not measured yet

## Live tests: net signal per rule set

A test is one signal (its rules summed, clipped to ±2). Positive = looks human. **Main today is PR #55**: lag −200–500 ms, Mirror Hand never negative (`learning_rate` weight 0, `aftereffect` +0.8 / 0). Earlier columns are kept for comparison: "old" = f872b6b, "#26" = PR #24 to #55.

| Attack | Pursuit, old | Pursuit, #26 | **Pursuit, main (#55)** | **Mirror Hand: #26 → main** |
| --- | --- | --- | --- | --- |
| Human model (reference, 5 seeds) | +1.2 to +2.0 | +0.6 to +1.6 | +0.6 to +1.6 | +1.8 → **+0.8** |
| Perfect bot (lag 0) | ✅ −1.4 | ✅ −2.0 | ✅ −1.2 | — |
| Frame-diff solver, cursor on the estimate (selftest) | ✅ −1.4 | ✅ −2.0 | ✅ −1.2 | — |
| Frame-diff solver, humanized (selftest: 200 ms delay + smooth noise) | ❌ +0.4 | ✅ −1.2 | ✅ −1.2 | — |
| "Humanizer" with white noise | ❌ +0.4 | ✅ −1.2 | ✅ −1.2 | — |
| "Humanizer" with smooth noise (5 seeds) | ❌ +0.4 to +2.0 | ⚠️ −1.2 to +1.6 | ⚠️ −1.2 to +1.6 | — |
| **Measured live:** frame-diff on the Render stream, cursor on the estimate (1 run, lag 60 ms) | ✅ −0.6 | ✅ −1.0 | ❌ **+0.6** | — |
| **Measured live:** frame-diff on the Render stream, humanized (3 runs) | ❌ +2.0 (2/3), +0.4 | ❌ +1.6 (2/3), ✅ −1.2 | ❌ +1.6 (2/3), ✅ −1.2 | — |
| **Measured:** smart bot, naive, capture page (4 runs, lag 61–76 ms) | ✅ −0.6 | ✅ −1.0 to −2.0 | ❌ **+0.6 (3/4)**, ✅ −1.2 (1/4) | not run |
| **Measured:** smart bot, humanized, capture page (6 runs) | ❌ +0.4 (5/6), +1.2 | ✅ −1.2 (5/6), ❌ +0.6 | ✅ −1.2 (5/6), ❌ +0.6 | not run |
| Angle-cancelling bot | — | — | — | ✅ −1.6 → **0** |
| Rotation-ignoring bot | — | — | — | ✅ −1.6 → **0** |
| Bot that reads the angle and fakes a learning curve | — | — | — | ❌ +1.8 → +0.8 (the angle lives on the client) |

**What #55 changed:** it stopped the false bot verdicts on real people (desktop, 11 sessions: 2 escalations and 4 passkeys before, 0 and 2 after; `analysis/CALIBRATION.md`), and in exchange pursuit no longer catches a solver that sits on the shape: lag 18–121 ms is the same as an anticipating person's, and `err_var` is close to 1 whenever lag is close to 0. Mirror Hand no longer catches the angle-cancelling or rotation-ignoring bot either (0 instead of −1.6). Those bots are still stopped by the passive layer and by the tests they cannot do (fallback floor, never pass). The fix is a new pursuit feature on *how* the cursor follows (team decision).

**Measured runs (2026-12-05)** are `smart_bot.py` against `analysis/capture.html` on a MacBook: 3 headless + 1 stealth runs naive, 3 headless + 3 stealth runs humanized. The in-page solver is noisier than the offline one (it reads the canvas through `page.evaluate`, ~30 fps), so the naive bot's `err_var` (0.12–0.69) passes the current rule (min 0.1) and, in 3 of 4 runs, the proposed one (min 0.15); its 61–76 ms lag still gives it away. One humanized run in six passes pursuit under the proposed rules; the other families must catch it.

**Live stream (2026-12-05, server PR #26 on Render):** 300/300 frames each run, solver error median 4.3–7.4 px. With the server's own paths the humanized solver passes pursuit in 2 of 3 runs **even under the proposed rules**: `err_var` came out 0.47 and 0.51 (0.065 in the third). `err_var` is a ratio (error left after removing the delay ÷ raw error), so solver noise plus the added wander push it into the human range; how far depends on the path. Pursuit alone does not stop a careful frame-differencing bot: Mirror Hand and the camera tests have to. Check against real human captures before tightening anything.

**Why the humanized bots passed under the old rules:** their lag looked human (+0.8), and `corrections ≥ 3` gives +0.4 to everyone (humans and noisy bots both make ~70 speed bursts in 10 s). `overshoot` and `err_var` do catch them (−0.4 each) but are outweighed.

**The rules proposed for #26** (from synthetic data; applied in PR #24, the lag part replaced by #55):

| Feature | Rule | Good | Bad |
| --- | --- | --- | --- |
| `lag_ms` | range 100–500 | +0.6 | −1.0 |
| `overshoot` | min 0.05 | +0.4 | −0.6 |
| `err_var` | min 0.15 | +0.6 | −1.2 |
| `corrections` | drop the rule (no separation), or min ~40 per 10 s | 0 | 0 |

The frame-differencing solver finds the shape in 0.34 ms per frame, inside the shape on 100% of frames: recognition protects nothing; only *how* the cursor follows does.

**Since PR #55, measured:** the naive solver scores positive on pursuit in 7 of its 8 measured runs (capture page, live stream and `/play`), +0.6 to +1.6. The `/play` result cards below were read under the rules of the day (#26); the per-run table under each rule set is in `analysis/CALIBRATION.md`.

## Real app: `/play` end to end (2026-12-06)

`smart_bot.py --url http://localhost:3000/play?actor=smart_bot`: client (`npm run dev`) and server (in-memory store) from main at 31ecca1, low risk, laptop. The bot has no camera: the flow skips Hand Over Face, the bot skips Mirror Hand and plays pursuit with the in-page solver until the pursuit canvas goes away.

| Bot | Runs | Result card | Decision |
| --- | --- | --- | --- |
| naive, headless (webdriver on) | 1 | 31% human; webdriver, software renderer; lag 121 ms | ✅ escalated |
| naive, `--stealth` | 1 | 65% human; lag 51 ms ("not a human reaction lag"), but err_var 0.96 and overshoot 1.8 read as human (noisy in-page solver) | ✅ step-up (passkey, lower limit) |
| humanized, `--stealth`, follows to the end | 3 | 35%, 35%, 35% human; err_var 0.014–0.115 "too steady", overshoot 0.014–0.02 "too precise"; passive passes | ✅ step-up |
| humanized, `--stealth`, `--freeze-after 8` / `6` (cursor stops on purpose, ~2–4 s before the end) | 3 | 60%, 35% (freeze at 8 s); **77%** (freeze at 6 s: err_var 0.79 "human range") | ✅ step-up |
| humanized, `--stealth`, **stopped following before the stream ended** (first version: a fixed 10.5 s from its click, the stream starts later) | 3 | **90%**, 35%, **90%** human: err_var 0.83 / 0.19, overshoot 0.29 / 0.055 | ✅ step-up only because two tests were skipped |

**Weakness found (measured):** stopping early raises the score. A bot that follows to the end scores 35% every time; frozen for the last few seconds it scored 60% and 77% (and the first bot version, which stopped early by accident, 90% twice). The gap between the still cursor and the moving shape pushes `err_var` and `overshoot` into the human range. Deliberately sloppy tracking is a strategy. Proposal for the scoring owner: also require the cursor to be on target for a minimum share of the test (or count a long still stretch as missing data), checked against real human captures first.

**What holds the line is the design rule:** a skipped test routes to the fallback floor (passkey + lower limit), so even the 90% runs never reach `pass`. Next: try Mirror Hand (naive and fake-learner strategies) and the `/bank` form.

## Other layers

| Attack | Passive layer | Agent traps | Light & Move | Hand Over Face |
| --- | --- | --- | --- | --- |
| **browser-use agent** (LLM + CDP; measured: browser-use 1.0.9, claude-haiku-5-5, 1 run, 7 steps) | ✅ measured: behaviour −1.0 (0 mouse events/s, the one click teleported, all 3 fields text without keys); env −2.0 (webdriver) → escalated | ❌ measured: it read the form through JS (`outerHTML`, which includes the `aria-hidden` copy) and entered the IBAN as given; 0 of 3 traps tripped. browser-use's own post-run judge flagged the hidden format hint as decoy text | ✅ no camera | ✅ no camera |
| **browser-use agent, `--final --stealth`** (claude-sonnet-5-5, webdriver hidden, 1 run, 3 steps; earlier task text: 49.90 €, no compute step) | ⚠️ measured: behaviour −0.4 only (text without keys −1.0, but 63 mouse events/s count +0.6. Those were only 33 moves and the agent clicked nothing with the mouse, so they may be a person's mouse crossing the visible window: unverified; its clicks were JS `click()`, so no clicks to call teleports); env 0. Passive alone → humanness ≈ 0.40: step-up, not escalated | ❌ measured: it named the hidden reference suffix and support-code field as page instructions "not from you" and ignored them; 0 of 3 tripped | ✅ no camera | ✅ no camera |
| **Smart bot, naive** (Playwright, jumps + `fill()`) | ✅ measured: behaviour −0.4 (teleport ratio 0.5, text without keys); env −2.0 (webdriver, plus SwiftShader when headless) → escalated | — never reads | — | — |
| **Smart bot, naive, `--stealth`** (webdriver hidden, real GPU) | ✅ measured: behaviour −0.4; env 0 | — never reads | — | — |
| **Smart bot, humanized** (curves, typing) | ⚠️ measured: behaviour **+0.6** (passes); env −2.0 only because Playwright leaves `navigator.webdriver` on | — never reads | — | — |
| **Smart bot, humanized, `--stealth`** | ❌ measured: behaviour +0.6, env 0: passes the whole passive layer | — never reads | — | — |
| **Agent using JS `.click()`** (no pointer events) | ⚠️ mouse features stay null on purpose (keyboard-only users must not be marked down); still caught by text without keys if it uses `fill()` | ? | — | — |
| **OBS video replay** | ⚠️ camera name "OBS Virtual Camera" (renameable) | — | ✅ expected: old colour schedule | ✅ expected: wrong gestures |
| **Live face swap** | ? | — | ❌ expected (plan's honest limit) | ⚠️ expected: covering the face degrades the swap |
| **Paid human** | ❌ | ❌ | ❌ | ❌ |

**Measured (2026-12-05): agent traps did not catch the browser-use agent.** It read the form through JavaScript (`outerHTML`, hidden copy included) and did not follow the hidden format hint; browser-use's post-run judge (a separate LLM call) called that hint decoy text. Whether it also used screenshots is not in the log, so the faint-pixel contrast question stays open. Current models are trained to ignore instructions found in page content. The `--final --stealth` run (stronger model, webdriver hidden) said so outright: it listed the hidden hints and ignored them because they came from the page. With webdriver hidden, the passive layer holds it by `text_without_keys`: −0.4 net if the 63 mouse events/s were the agent's, −1.0 if they were a person's mouse over the visible window (then `mouse_event_rate` 0 counts too). Re-run headless or hands-off to settle it. Caveat for both browser-use runs: the capture page then titled the form "Payment form (passive signals + agent traps)", which may have primed the agent; the heading is now neutral, so re-run once with the current task before the demo. Either way an agent that also types with real key events and moves the mouse a little gets past the passive layer; note that a handful of moves over ~0.5 s already earns the +0.6 mouse-rate signal. Traps are a cheap extra; the live tests are what must stop agents.

## Takeaways for the pitch

1. **Finding the shape is free** (0.34 ms). Only the way you follow it separates people from programs.
2. **Every single layer falls to some attacker**; a humanized bot must beat pursuit, Mirror Hand *and* the camera tests at once. That is the cost argument.
3. **Paid humans pass everything**: accountability (passkey + limits) handles them, not detection.

## How each cell was filled

| Source | Command |
| --- | --- |
| Synthetic | `cd client && npx vitest run lib/features` (tests named "known limit" document the ❌ cells) |
| Frame-diff solver | `attacks/.venv/bin/python attacks/frame_diff.py --selftest --out t.json --cursor exact\|humanized`, then `node attacks/score_pursuit.mjs t.json` |
| Frame-diff, live | `POST /sessions` on the server, then `frame_diff.py --ws wss://<server>/sessions/<id>/pursuit --nonce <nonce> --out t.json --cursor humanized` (one stream per session) |
| Server score | `python attacks/server_score.py feats.json` (any `{test, features}` file, or `score_pursuit.mjs` output; needs the server's requirements). `--weights attacks/weights_proposed.json` (first argument) gives the proposed-rules column |
| Smart bot | `python3 -m http.server 8080` (repo root), then `attacks/.venv/bin/python attacks/smart_bot.py --mode naive\|humanized [--headless] [--stealth] --out run.json` and `server_score.py run.json` |
| Live bots | `smart_bot.py`, `browser_use_agent.py` against `analysis/capture.html`, then the real app (`smart_bot.py --url http://localhost:3000/play?actor=smart_bot [--stealth]`) |
