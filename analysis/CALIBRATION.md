# Calibration: real captures and the H16 rules (2026-12-06)

**Data:** 11 human sessions from 3 people (Calin 5, Tudor 5, Matei 1), all on a desktop mouse in `capture.html`, against 26 measured pursuit runs of bots (`analysis/data/bots/` plus the `/play` runs in `attacks/ATTACK_MATRIX.md`). Matei's 5 files were one session downloaded 5 times and count once. Features are recomputed from the raw traces with the modules in `client/lib/features/`. Raw captures stay in `analysis/data/` (git-ignored).

**Status:** the server now runs a partial H16 change (PR #55): lag from −200 to 500 ms, and Mirror Hand never counts against anyone. It stops the false bot verdicts on these 11 people. It also lets the naive frame-differencing bot pass pursuit, and pursuit cannot tell it from an anticipating person. The tighter rules first proposed here (lag up to 250 ms, `err_var` min 0.8) are withdrawn: they fail the one real phone session.

| Rules | Humans (desktop): pass / passkey / escalate | Bot pursuit runs with a positive signal |
| --- | --- | --- |
| Before #55 (decision #26) | 5 / 4 / 2 | 7 of 26 |
| Main (#55) | 9 / 2 / 0 | **13 of 26** |
| Withdrawn proposal (lag ≤ 250, `err_var` ≥ 0.8) | 9 / 2 / 0 | 3 of 26, but the phone session gets −2.0 |

How the human column is computed: `score_sessions.py`, low risk, pursuit and Mirror Hand planned. That is the capture page, not an app plan (the app's laptop plan also has Hand Over Face; the phone plan is pursuit with Light & Move).

## What pursuit can and cannot separate

- **Lag does not separate.** People anticipate a smooth path: 7–153 ms on desktop. The naive bot sits at 18–121 ms. The 100 ms floor caught the naive bot and 8 of 11 human sessions with it.
- **`err_var` is not independent of lag.** It is the error left after shifting by the lag, divided by the raw error (`pursuit.js`), so it is close to 1 whenever the lag is close to 0. Desktop humans (0.90–1.23) and the naive bot in the app (0.96–1.42) both sit there. A minimum on `err_var` mostly re-tests "lag is small"; "a perfect bot is caught by `err_var`" holds only for a noise-free copy.
- **What still separates:** the humanized bots (200 ms delay plus smooth noise) have lag 239–339 ms and `err_var` mostly under 0.25. Most score −1.2 under both rule sets; the exceptions are two live-stream runs and two `/play` runs (+1.6) and one capture-page run (+0.6).
- **The phone:** the one real phone session in `/play` (iPhone, finger) had lag 379 ms and `err_var` 0.71. Phones are slower and noisier; any rule that tightens lag or `err_var` must be checked on phone sessions first.

**What this means for the demo:** on main, a naive solver is not caught by pursuit. It is still caught by the passive layer (webdriver, text without keys, teleport clicks) and by the tests it cannot do (camera tests skipped → fallback floor, never pass). The attack matrix must say "pursuit alone does not stop the naive solver".

**What would fix it (team decision, needs a new pursuit feature, so a contract change):** a feature that sees *how* the cursor follows, not how late. Candidates: the share of time on target (also closes the early-stop weakness), or the jerk/smoothness of the cursor path. Check on phone sessions and on bots in a phone-size viewport first.

## Pursuit: still time (guard in `pursuit.js`)

Browsers send no pointer events while the cursor rests, so a gap counts as still time, and so does the time after the last sample until the target ends. On the 11 desktop sessions: longest still stretch (within 1% of the path range) 150–817 ms; first pointer sample 186–818 ms after the target starts. `pursuit.js` now returns every feature as null when the cursor is still for more than 1.5 s or starts more than 2.5 s late, so the server counts the test as skipped (fallback floor). This closes the "freeze the cursor before the end" result (60–90 % in `attacks/ATTACK_MATRIX.md`): before, features were computed only on the stretch the pointer moved. Not closed: a cursor that stops following but keeps wiggling. A distance-from-target rule does not fit these data yet (desktop humans are more than 20 % of the path range from the target for up to 2 s), so it needs phone sessions first.

## Mirror Hand (main, after #47 and #55)

| Person | `learning_rate` | `aftereffect` |
| --- | --- | --- |
| Calin (5) | −0.15, 0.18, 0.54, 0.62, 0.69 | 0.075–0.71 |
| Tudor (5) | none, −0.96, −0.26, 0.03, 0.46 | −0.17, 0.03, 0.08, 0.25, 1.04 |
| Matei (1) | none | 0.031 |

"None": the late window was mostly against the path, so the module leaves the value out and the test counts as skipped. Matei reversed along the loop several times (PR #47).

Mirror Hand does not tell these people from the bots: two of Tudor's sessions (0.03 / 0.03 and −0.26 / −0.17) have the bot profile. On main it can only add evidence (`aftereffect` +0.8), never subtract. Because pursuit and Mirror Hand are one family (`motor`, strongest positive plus strongest negative), that +0.8 changes no human's score when pursuit is already positive, while it can lift a bot whose pursuit is negative. A session whose `learning_rate` is missing still counts as a skipped test. Team decision: keep Mirror Hand as is, give it its own family, or drop it from the low-risk plan.

## Passive

All 11 sessions: no text without keys, no webdriver, no trap tripped, mouse 37–160 events/s. Behaviour +0.6 except Tudor's first session (−0.4): 23 of its 83 clicks had no path to them, because they fell on the Mirror Hand area while it held the pointer lock (72 of the 83 on 5 repeated coordinates). `capture.html` now leaves out pointer events while the lock is held. **The app has the same problem** in `client/lib/passive/collector.ts` (Calin's): skip pointer events while `document.pointerLockElement` is set.

## Data that would settle it

- 10–15 pursuit sessions in the live `/play` on phones, from 3–5 people (some outside the team), iPhone and Android.
- A few desktop sessions in the live app, not only `capture.html`.
- The frame-diff and smart_bot attacks re-run in a phone-size viewport with touch emulation.

## How to reproduce

```
python3 -m http.server 8080          # repo root, then /analysis/capture.html; files into analysis/data/
node analysis/score_sessions.mjs > /tmp/h.json
python analysis/score_sessions.py /tmp/h.json server/scoring_weights.json   # server requirements installed
```

The bot column: score each run's pursuit features (`analysis/data/bots/`, and the `/play` result cards in `attacks/ATTACK_MATRIX.md`) with `scoring.signal_for_test('pursuit', features, load_weights(<file>))`.
