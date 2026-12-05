# analysis/ (owner: Tudor)

| File | What |
| --- | --- |
| `capture.html` | Records real traces and computes features on the spot: (1) Motion-Noise Pursuit in 1-bit noise, (2) Mirror Hand with a hidden rotation, (3) a payment form with passive signals and 3 agent traps from `contracts/traps.json`. Doubles as the dummy page for the bots (`data-testid` contract). Download JSON at the end. |
| `make_synthetic_dataset.mjs` | Writes `data/synthetic.jsonl` from the synthetic generators, so the notebook runs before real data exists |
| `calibration.ipynb` | Loads captures, synthetic rows and (later) Neon; per-feature summary and plots; proposes a human band and a log-odds weight per feature → `weights.proposed.json` for Matei |
| `requirements.txt` | pandas, numpy, matplotlib, python-dotenv, psycopg, jupyterlab |

Raw recordings go in `analysis/data/` (git-ignored) and are deleted after the event.

## Capture

The page imports the feature modules, so serve the **repo root**:

```
python3 -m http.server 8080          # from the repo root
open http://localhost:8080/analysis/capture.html
```

Test ids follow contracts §4 (`start-btn`, `pursuit-area`, `mirror-area`, `sensors-allow-btn`, the form ids, `test-next-btn`, `result-card`); there is no `test-skip-btn`, because every part of this page is optional, and `sensors-allow-btn` only asks for motion (this page uses no camera). Pursuit positions are normalised 0–1 within `pursuit-area`, as in contracts §3.

Differences from the real app, fine for calibration: the pursuit path is generated in the page (the real app keeps the seed on the server), it always shows 3 traps (the server draws 2–3), target times are taken when a frame is drawn, not when it reaches the screen, and `canary_found` only checks the form values (the server searches every payload).

Set nickname and actor, run the three parts, press **Download JSON**, move the file to `analysis/data/`. X-ray shows the hidden traps. Camera labels are empty until the browser has camera permission, so `virtual_camera` stays null on this page.

For phones the page must be served over HTTPS (motion sensors need it): use the team's Cloudflare Tunnel.

## Calibrate

```
node analysis/make_synthetic_dataset.mjs     # optional, models only
cd analysis && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/jupyter lab calibration.ipynb
```

Put attack runs (lists of `{name, test, features}`, e.g. `smart_bot.py --out`) in `analysis/data/bots/`. `USE_SYNTHETIC = False` drops synthetic humans; `USE_SYNTHETIC_BOTS` adds synthetic bots only for tests no measured bot has played. Set `USE_NEON = True` once Matei's tables exist (the SQL is in one cell; confirm the schema with him). **Never ship weights computed from synthetic data alone.**
