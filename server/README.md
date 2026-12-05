# server/ (owner: Matei; frame streamer: Calin)

FastAPI + WebSocket + Neon (Postgres): sessions, nonces, random test plans, results, scoring, passkeys, canary check, leaderboard.

- Endpoints and shapes: `contracts/README.md`.
- Test without a frontend: FastAPI's `/docs` page, pytest + httpx.
- Database: your own Neon branch (`matei-dev`) via `DATABASE_URL` in `.env` (pooled connection string).
- Suggested start: `python -m venv .venv`, then `pip install fastapi uvicorn[standard] pydantic psycopg[binary] py_webauthn pytest httpx`
