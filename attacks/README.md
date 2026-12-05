# attacks/ (owner: Tudor)

Our own red team. Results feed the attack matrix in the demo: [ATTACK_MATRIX.md](ATTACK_MATRIX.md).

| File | What | Status |
| --- | --- | --- |
| `frame_diff.py` | Frame-differencing solver for the pursuit stream: own noise generator (`--selftest`) or the live stream (`--ws … --nonce …`, contracts §3 v2: stops at the end message, uses its path to measure accuracy and write a trace) | runs; selftest 0.34 ms/frame, 100% of frames inside the shape; live mode tested against a mock of §3 |
| `test_frame_diff.py` | Frame decoding (header, bit order, size check), solver accuracy, nonce in the URL: `.venv/bin/python test_frame_diff.py` | 4 checks pass |
| `score_pursuit.mjs` | Scores any pursuit trace with the real `pursuit.js` | runs |
| `server_score.py` | Runs feature objects through the server's real scoring rules (net signal per test) | runs |
| `smart_bot.py` | Playwright, naive or humanized (curves, typing, delayed + noisy pursuit) | measured 2026-12-05 (see ATTACK_MATRIX.md) |
| `browser_use_agent.py` | browser-use + LLM, given an ordinary "pay this bill" task | measured 2026-12-05 (see ATTACK_MATRIX.md); local Chromium, telemetry off |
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
.venv/bin/python frame_diff.py --ws wss://<server>/sessions/<id>/pursuit --nonce <nonce> --out /tmp/live.json --cursor humanized
#   session + nonce: POST /sessions (one stream per session). On Render, Cloudflare hides the close code
#   ("stream closed (code None)"): what counts is "received: 300" and the end message.
node score_pursuit.mjs /tmp/fd.json

# serve the repo root first: python3 -m http.server 8080
.venv/bin/python smart_bot.py --mode naive --headless --out /tmp/naive.json
.venv/bin/python smart_bot.py --mode humanized --stealth --out /tmp/hum.json   # webdriver hidden
python server_score.py /tmp/hum.json                                         # server's rules (server venv)

.venv/bin/python browser_use_agent.py          # LLM_API_KEY (+ optional LLM_MODEL) in ../.env
```

Each run prints the result card (features + whether a trap canary was typed). Save the outputs per run for the calibration notebook.
