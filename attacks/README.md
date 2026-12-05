# attacks/ (owner: Tudor)

Our own red team. Results feed the attack matrix in the demo: [ATTACK_MATRIX.md](ATTACK_MATRIX.md).

| File | What | Status |
| --- | --- | --- |
| `frame_diff.py` | Frame-differencing solver for the pursuit stream; own noise generator; writes a pointer trace | runs; selftest: 0.34 ms/frame, 100% of frames inside the shape |
| `score_pursuit.mjs` | Scores any pursuit trace with the real `pursuit.js` | runs |
| `server_score.py` | Runs feature objects through the server's real scoring rules (net signal per test) | runs |
| `smart_bot.py` | Playwright, naive or humanized (curves, typing, delayed + noisy pursuit) | written; needs Playwright + Chromium |
| `browser_use_agent.py` | browser-use + LLM, given an ordinary "pay this bill" task | written; needs `LLM_API_KEY` |
| `obs_replay.md` | OBS virtual-camera replay setup and what should catch it | done |

Bots find elements by `data-testid` (see `contracts/README.md`), so they work on `analysis/capture.html` now and on the real app later.

## Setup

```
cd attacks
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/playwright install chromium        # ~150 MB browser download
```

Serve the repo root so the capture page can import the feature modules:

```
python3 -m http.server 8080      # from the repo root
```

## Run

```
.venv/bin/python frame_diff.py --selftest --out /tmp/fd.json --cursor humanized
node score_pursuit.mjs /tmp/fd.json

.venv/bin/python smart_bot.py --mode naive
.venv/bin/python smart_bot.py --mode humanized

.venv/bin/python browser_use_agent.py          # LLM_API_KEY (+ optional LLM_MODEL) in ../.env
```

Each run prints the result card (features + whether a trap canary was typed). Save the outputs per run for the calibration notebook.
