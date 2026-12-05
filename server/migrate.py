"""Apply migrations/*.sql in order, once each. Usage: python migrate.py  (uses DATABASE_URL from .env)

Safe on Neon's pooler (PgBouncer, transaction mode): no server-side prepared statements.
Render runs it in the build command, so a deploy never starts on an unmigrated database."""

import sys
from pathlib import Path

import psycopg

from config import get_settings

MIGRATIONS = Path(__file__).resolve().parent / "migrations"


def migrate(database_url: str) -> list[str]:
    applied: list[str] = []
    with psycopg.connect(database_url, autocommit=True, prepare_threshold=None) as conn:
        conn.execute("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())")
        done = {r[0] for r in conn.execute("SELECT name FROM schema_migrations")}
        for path in sorted(MIGRATIONS.glob("*.sql")):
            if path.name in done:
                continue
            with conn.transaction():
                conn.execute(path.read_text(encoding="utf-8"))  # type: ignore[arg-type]
                conn.execute("INSERT INTO schema_migrations (name) VALUES (%s)", (path.name,))
            applied.append(path.name)
    return applied


if __name__ == "__main__":
    s = get_settings()
    if not s.has_database:
        sys.exit("DATABASE_URL is not set (environment or the repo-root .env)")
    names = migrate(s.database_url)
    print("applied:", ", ".join(names) if names else "nothing (up to date)")
