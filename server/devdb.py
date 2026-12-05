"""Local stand-in for Neon: an embedded Postgres filled with dummy sessions, then the API on top of it.
Ignores .env entirely (no real credentials needed). Data persists in server/.devdb/ between runs.

Usage:  python devdb.py              # start DB + API on http://localhost:8000/docs
        python devdb.py --reset      # wipe the dummy database first
        python devdb.py --seed 40    # how many dummy sessions to add when the DB is empty (default 20)
        python devdb.py --data ~/.probatio-devdb   # WSL: keep the database in your Linux home
"""

import argparse
import os
import random
import shutil
import subprocess
import warnings
from pathlib import Path

warnings.filterwarnings("ignore", message="Using `httpx` with `starlette.testclient`")

try:
    import pgserver  # noqa: E402
except ImportError:
    raise SystemExit("devdb.py needs pgserver, which only installs on Python 3.12 or older. "
                     "Use a Python 3.12 venv (see server/README.md), or point DATABASE_URL at Neon.")
import uvicorn
from fastapi.testclient import TestClient

from config import Settings
from main import create_app
from migrate import migrate
from pg_store import PgStore
from seed import seed

DATA = Path(__file__).resolve().parent / ".devdb"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--reset", action="store_true", help="delete the dummy database first")
    ap.add_argument("--seed", type=int, default=20, help="dummy sessions to add when empty")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--host", default="127.0.0.1", help="0.0.0.0 to reach it from other devices")
    ap.add_argument("--data", type=Path, default=DATA,
                    help="database folder (WSL: use one in your Linux home, e.g. ~/.probatio-devdb)")
    ap.add_argument("--no-calibration", action="store_true", help="turn CALIBRATION_MODE off")
    args = ap.parse_args()

    data = args.data.expanduser().resolve()
    if args.reset:
        shutil.rmtree(data, ignore_errors=True)
    srv = pgserver.get_server(data, cleanup_mode="stop")
    url = srv.get_uri()
    applied = migrate(url)
    print(f"dummy Postgres: {url}  (migrations applied: {', '.join(applied) or 'none, up to date'})")

    cfg = Settings(_env_file=None, database_url=url, calibration_mode=not args.no_calibration)  # type: ignore[call-arg]
    store = PgStore(url)
    with TestClient(create_app(cfg, store)) as c:
        if not c.get("/leaderboard").json() and args.seed > 0:
            seed(c, args.seed, random.Random(42))
            print(f"seeded {args.seed} dummy sessions")

    try:
        uvicorn.run(create_app(cfg, store), host=args.host, port=args.port)
    finally:  # Ctrl+C: stop Postgres too (pgserver's own cleanup leaves it running on Linux)
        store.close()
        stop_postgres(data)


def stop_postgres(data: Path) -> None:
    pg_ctl = Path(pgserver.__file__).parent / "pginstall" / "bin" / ("pg_ctl.exe" if os.name == "nt" else "pg_ctl")
    subprocess.run([str(pg_ctl), "stop", "-D", str(data), "-m", "fast"], capture_output=True)
    print("dummy Postgres stopped")


if __name__ == "__main__":
    main()
