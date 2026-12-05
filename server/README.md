# server/ (owner: Matei)

FastAPI + Neon (Postgres): sessions, nonces, random test plans, results, scoring, passkeys, canary check, leaderboard.
Endpoints and shapes: [`contracts/README.md`](../contracts/README.md) §1.

## Setup (Windows, from `server/`)

Use **Python 3.12**. On 3.13+ everything installs except `pgserver` (embedded Postgres): the database tests then skip and `devdb.py` won't run. With several Pythons installed: `py -3.12 -m venv .venv`.

```sh
python -m venv .venv
.venv\Scripts\activate            # Git Bash: source .venv/Scripts/activate
pip install -r requirements-dev.txt
```

### WSL (Ubuntu)

The Windows `.venv` doesn't work in Linux, so WSL gets its own environment in your Linux home:

```sh
cd /mnt/c/Users/<you>/Documents/Code/Probatio/server
python3 -m venv ~/.venvs/probatio
source ~/.venvs/probatio/bin/activate
pip install -r requirements-dev.txt
python devdb.py --data ~/.probatio-devdb     # Postgres can't keep data on the Windows drive
```

Open http://localhost:8000/docs in your Windows browser. Run **git from the Windows terminal**, not WSL: WSL's git sees every file as changed because of Windows line endings.

## Run

```sh
uvicorn main:app --reload         # http://localhost:8000/docs
```

- **No `DATABASE_URL` yet?** The server runs on an in-memory store (data is lost on restart). Everything works.
- **Want a real database without Neon?** `python devdb.py` starts a local Postgres in `server/.devdb/` (git-ignored), migrates it, fills it with 20 dummy sessions and serves the API on it at http://localhost:8000/docs. Ignores `.env`. `--reset` wipes it, `--seed N` changes the count, Ctrl+C stops both.
- **With Neon:** put the pooled `matei-dev` string in the repo-root `.env`, then `python migrate.py` once, then `python seed.py 20` for fake sessions.

## Test

```sh
pytest                            # all tests; the Postgres ones use an embedded server (pgserver), no Neon needed
```

## Files

| File | What |
| --- | --- |
| `main.py` | App and session routes (`/health`, `/sessions…`, `/leaderboard`, `/stage`) |
| `models.py` | Pydantic models of the contract |
| `plans.py` | Random test plans: pursuit seed, colour schedule (photosafe), hand commands, mirror angle |
| `traps.py` | Trap draw from `contracts/traps.json` (fallback pool until Tudor adds it), canaries, trip detection |
| `scoring.py` | Scoring engine (rules, families, caps, decision tiers). Reason texts live here |
| `scoring_weights.json` | **Every scoring number.** Calibration edits only this file; checked at startup |
| `calibrate.py` | Re-score finished sessions with a weights file: report or CSV export (see below) |
| `passkeys.py` | WebAuthn register/sign-in (py_webauthn), bound to a session |
| `store.py` / `pg_store.py` | In-memory store / Postgres store (same methods) |
| `migrations/` + `migrate.py` | Schema (`devices`, `sessions`, `results`, `decisions` incl. per-signal scores, `leaderboard` view) |
| `seed.py` | Fake human and bot sessions |
| `challenges.py` | Pursuit frame streamer: `WS /sessions/{id}/pursuit` (contracts §3) |

## Deploy (Render)

The API runs on Render's free plan from [`render.yaml`](../render.yaml) at the repo root; the client runs on Vercel.

1. Render → **New → Blueprint** → this repo. It creates `probatio-api` (Python 3.12, Frankfurt, root `server/`).
   `CALIBRATION_MODE` is fixed to `true` in the file: the demo needs it (contracts §7, so `/stage` has labelled sessions).
2. Render asks for the variables marked `sync: false`. Values go **only** in the Render dashboard, never in the repo or chat:
   - `DATABASE_URL`: the Neon **`main`** branch, pooled string (Calin pastes it).
   - `CORS_ORIGINS` and `WEBAUTHN_ORIGIN`: the Vercel URL, with `https://`.
   - `WEBAUTHN_RP_ID`: the Vercel hostname only (passkeys belong to the page's hostname, not the API's).
3. Each build runs `python migrate.py` against that database (the free plan has no pre-deploy step). No `DATABASE_URL` → the build fails on purpose, instead of a deploy that silently runs on the in-memory store.
4. Client side (Vercel): `NEXT_PUBLIC_API_BASE_URL=https://<service>.onrender.com`, `NEXT_PUBLIC_WS_BASE_URL=wss://<service>.onrender.com`.

**Cold starts.** The free plan sleeps after ~15 min without traffic (the first request then takes up to about a minute), and Neon suspends its compute too. `GET /health` answers `{ "ok": true }` at once and pings the database right after, so one call wakes both: have the client call it when a page opens, and open the site a few minutes before the demo.

## Calibration (H16, with Tudor)

Run the server with `CALIBRATION_MODE=true` so each session is labelled with an `actor`. Each stored decision
keeps every signal's score and the id of the weights that produced it (migration 003: run `python migrate.py`
on every Neon branch before deploying this, or every endpoint fails on the missing columns).

`scoring_weights.json` holds the rule thresholds, the trap weights and the decision tiers. The caps (±2 per signal
and family, +3 client total, +1 returning prior) are design rules and stay in `scoring.py`.

```sh
python calibrate.py report                                  # per-actor table, bots that passed, humans that didn't
python calibrate.py export sessions.csv                     # one row per session: decision, families, signals, features
cp scoring_weights.json candidate.json                      # edit the numbers, then compare:
python calibrate.py report --weights candidate.json         # "N decisions differ" = what the change would do
python calibrate.py report --db <url>                       # another database, e.g. the URL python devdb.py prints
```

When a candidate looks right, copy it over `scoring_weights.json`, run `pytest`, and open a PR.
Read-only: `calibrate.py` never writes to the database. CSV files are git-ignored.

## Notes for the client (Calin)

- Send `device: "phone" | "laptop"` in `POST /sessions` so the plan only holds tests that device can run; optional `nickname` (1–24 chars) for the leaderboard.
- The session response has no pursuit `seed` and no `canary` field.
- **Pursuit stream** (contracts §3): open `WS /sessions/{id}/pursuit?nonce=…` (`wss://` on the deploy) when the test starts.
  - **Frames:** 300 binary frames (~30 fps, 10 s): `<II` header (index, server ms) + 8,192 bytes, 1 bit per pixel, MSB = leftmost, 1 = white.
  - **End:** a text message `{type: "end", frames, path}`, then close `1000`.
  - **Refused:** close `1008` before any frame (wrong nonce, unknown/expired/finished session, pursuit result already posted, second connection). Treat it as a skipped test.
  - **One stream per session**, kept in the database (`sessions.pursuit_started_at`, migration 004), so a reconnect after a drop is refused, even after a server restart.
  - **The stimulus** is the same as `analysis/capture.html` and `attacks/frame_diff.py`: static background noise with ~2% flicker per frame, and a disk (radius 18 px) with its own noise texture that moves along the path, with the same amplitudes and speeds. One difference: where that path would leave the canvas (~9% of frames), the disk waits at the edge.
- Error codes: `403` bad nonce · `404` unknown session · `409` duplicate result or session already finished · `410` expired (15 min) · `422` malformed body.
- `GET /sessions/{id}?nonce=` (bank laptop polling, phone joining): `{ status: "open" | "expired" | "finished" }`. While open it also has `plan` and `traps`: the same as the `POST /sessions` response, so the phone can run session B (contracts §6). Once finished it has `humanness` and `decision` (the latest `/finish`). It never answers `410`; `403` wrong nonce, `404` unknown session.
- `GET /stage?limit=200` (1–1000): `{ sessions: [...] }`, the finished sessions that have an `actor`, newest first. Empty unless the server runs with `CALIBRATION_MODE=true` (the deploy does).
- `finish` is idempotent: a retry returns the same decision. It re-scores on every call, so after a passkey step-up call `finish` again to get the new decision.
- A test only counts as done when **all** its contract features are present and well-typed; `{}` or partial features count as skipped (fallback floor). NaN/Infinity anywhere → `422`.
- High-risk `pass` needs a **sign-in** (`/passkeys/auth/*`) with a passkey registered in an earlier session. Registering a new one enrols the device but doesn't confirm a high-risk action.
- Passkey bodies: `{ session_id, nonce }` for `…/options` (returns the standard WebAuthn options JSON), `{ session_id, nonce, credential }` for `…/verify` (the browser's credential JSON, e.g. from `@simplewebauthn/browser`). Verify returns `{ ok, credential_id }`; keep `credential_id` and send it in the next `POST /sessions` to get the returning-device plan.
- `trap_fields`: under a **trap id**, send a value only if that trap was tripped (ghost field's value, decoy clicked → `true`, hidden format rule followed → `true`); never the normal typed amount. Under a **field testid** (e.g. `"ref-input"`), send what was typed: it's only scanned for canaries. Never echo trap text back in payloads. Repeated `/signals` posts merge; a `true` flag is never erased.
