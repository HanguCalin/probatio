# Calibration: first real captures (2026-12-06)

**Data:** 6 human sessions from 2 people (Calin 5, Matei 1), each with all three parts of `capture.html`, plus the measured bot runs from `attacks/` (capture page, live stream, browser-use). Matei's 5 files were the same session downloaded 5 times; the notebook now counts a session once (same `started_at` and seed). Raw captures stay in `analysis/data/` (git-ignored). Synthetic humans are no longer used; synthetic bots fill Mirror Hand, which no measured bot has played yet.

**Too few people to change weights yet.** These numbers say where the current rules are wrong, not what the new ones should be. Next: Tudor 5 sessions, Matei 4 more (reload the page between runs; download once per run).

## Pursuit

| Feature | Humans (6 sessions) | Measured bots | Current rule (main) | What it does to humans |
| --- | --- | --- | --- | --- |
| `lag_ms` | 21, 52, 68, 82, 106, 153 | naive 60–76; humanized 239–339 | range 100–500 | **4 of Calin's 5 sessions get −1.0** |
| `err_var` | **0.95–1.23** | 0.01–0.69 (capture page, live stream); 0.79 with the cursor frozen on purpose, 0.83 in a run that stopped early by accident (`attacks/ATTACK_MATRIX.md`, not in `data/bots`) | min 0.15 | all pass |
| `overshoot` | 0.036–0.27 | 0.003–0.094 (0.29 in the accidental early stop) | min 0.05 | Matei's one session gets −0.6 |

- **`lag_ms` does not separate.** Humans tracking a smooth path anticipate it: Calin's lag is as short as the naive bot's. A lower bound of 100 ms marks real people as bots. Proposal: lower bound to about 10–15 ms (the lowest human value is 21 ms; a perfect bot sits at 0), keep 500 ms as the upper bound, or weight 0 until more data.
- **`err_var` separates best (AUC 1.0 on the notebook data).** Every human session is at or above 0.948; every bot run in `data/bots` is below 0.7. The freeze attack (0.79, and 0.83 by accident; from the attack matrix, not in the notebook) comes closer. A minimum around 0.9 would pass all 6 human sessions and catch every measured bot. **Do not ship it yet:** with 6 sessions, the human minimum is a guess, and the gap to the freeze attack is narrow.
- **`overshoot`:** one human session below 0.05. Watch it in the next captures.
- **Notebook (measured bots only, synthetic bots kept out of pursuit and passive):** separation (AUC) and the log-odds weight it proposes: `err_var` 1.00 / +2.0, `overshoot` 0.95 / +1.35, `lag_ms` 0.79 / +0.56, `corrections` 0.54 (no separation; keep weight 0 per #26). Same caveat: 6 sessions.

## Mirror Hand

| Feature | Humans | Current rule | Result |
| --- | --- | --- | --- |
| `learning_rate` | Calin 0.18–0.69, once −0.15; Matei none (see below) | range 0.05–0.95 | Calin −0.8 once; Matei: test counted as skipped |
| `aftereffect` | Calin 0.075–0.71; Matei 0.031 | min 0.05 | Matei −0.8 |

Matei's session first scored −1.6, the bot profile, with `learning_rate` at the module's 1.5 clamp. It was not a scaling problem (devicePixelRatio only changes speed): he reversed along the loop several times during the rotation, and in the late window 57% of his samples moved against the path. Since the fix in `mirrorHand.js` (direction of travel taken locally; a late or washout window that is mostly against the path gives no value), that session gives no `learning_rate`, so the test counts as skipped (fallback floor) instead of bot. His next 4 sessions show whether this was a one-off.

## Passive

All 6 human sessions: no text without keys, no webdriver, one teleport click in total (Matei, ratio 0.05, under the 0.2 limit), mouse 50–160 events/s. Behaviour +0.6, env 0. No trap tripped (the capture page now asks for an amount with cents).

## How to reproduce

```
python3 -m http.server 8080          # repo root, then /analysis/capture.html; files into analysis/data/
# attack runs (smart_bot.py --out, frame_diff + score_pursuit.mjs) → analysis/data/bots/ as [{name, test, features}]
jupyter lab analysis/calibration.ipynb
```

The "what it does to humans" column: put each session's features into a `[{name, test, features}]` file (the notebook's `df` has them) and run `python attacks/server_score.py <file>` with the server's requirements.
