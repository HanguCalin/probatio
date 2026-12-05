# server/ (owner: Matei; frame streamer: Calin)

FastAPI + Neon (Postgres): sessions, nonces, random test plans, results, scoring, passkeys, canary check, leaderboard.
Endpoints and shapes: [`contracts/README.md`](../contracts/README.md) §1.

## Setup (Windows, from `server/`)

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
pytest                            # 49 tests; the Postgres ones use an embedded server (pgserver), no Neon needed
```

## Files

| File | What |
| --- | --- |
| `main.py` | App and session routes (`/health`, `/sessions…`, `/leaderboard`) |
| `models.py` | Pydantic models of the contract |
| `plans.py` | Random test plans: pursuit seed, colour schedule (photosafe), hand commands, mirror angle |
| `traps.py` | Trap draw from `contracts/traps.json` (fallback pool until Tudor adds it), canaries, trip detection |
| `scoring.py` | Scoring engine. **Calibration edits only `RULES`, `PASSIVE_RULES` and the tier constants** |
| `passkeys.py` | WebAuthn register/sign-in (py_webauthn), bound to a session |
| `store.py` / `pg_store.py` | In-memory store / Postgres store (same methods) |
| `migrations/` + `migrate.py` | Schema (`devices`, `sessions`, `results`, `decisions`, `leaderboard` view) |
| `seed.py` | Fake human and bot sessions |
| `challenges.py` | Pursuit frame streamer, **Calin** (not created yet) |

## Notes for the client (Calin)

- Error codes: `403` bad nonce · `404` unknown session · `409` duplicate result or session already finished · `410` expired (15 min) · `422` malformed body.
- `finish` is idempotent: a retry returns the same decision.
- Passkey bodies: `{ session_id, nonce }` for `…/options` (returns the standard WebAuthn options JSON), `{ session_id, nonce, credential }` for `…/verify` (the browser's credential JSON, e.g. from `@simplewebauthn/browser`). Verify returns `{ ok, credential_id }`; keep `credential_id` and send it in the next `POST /sessions` to get the returning-device plan.
- `trap_fields`: an object keyed by trap id (ghost field value, decoy clicked → `true`, format rule followed → `true`) plus any typed field values, e.g. `{ "ref-input": "…" }`. The server scans everything submitted for the canaries, so never echo trap text back in payloads.
