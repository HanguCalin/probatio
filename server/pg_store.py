"""Postgres (Neon) store with the same methods as store.MemoryStore. Run migrate.py first."""

from typing import Any

from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool

from store import DeviceRecord, SessionRecord, merge_passive, merge_trap_fields


class PgStore:
    def __init__(self, database_url: str) -> None:
        # Neon's pooler is PgBouncer in transaction mode: server-side prepared statements must be off.
        self.pool = ConnectionPool(
            database_url, min_size=1, max_size=5, open=True,
            kwargs={"prepare_threshold": None, "autocommit": True, "row_factory": dict_row},
        )

    def close(self) -> None:
        self.pool.close()

    # --- sessions -----------------------------------------------------------

    def create_session(self, rec: SessionRecord) -> None:
        with self.pool.connection() as conn:
            conn.execute(
                """INSERT INTO sessions (id, nonce, trigger, risk, actor, nickname, claimed_credential_id,
                       returning_device, requires_passkey, plan, traps, created_at)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                (rec.id, rec.nonce, rec.trigger, rec.risk, rec.actor, rec.nickname, rec.claimed_credential_id,
                 rec.returning_device, rec.requires_passkey, Jsonb(rec.plan), Jsonb(rec.traps), rec.created_at),
            )

    def get_session(self, session_id: str) -> SessionRecord | None:
        with self.pool.connection() as conn:
            row = conn.execute("SELECT * FROM sessions WHERE id = %s", (session_id,)).fetchone()
            if row is None:
                return None
            results = {r["test"]: r["features"] for r in
                       conn.execute("SELECT test, features FROM results WHERE session_id = %s", (session_id,))}
            d = conn.execute("SELECT humanness, decision, families, reasons FROM decisions WHERE session_id = %s",
                             (session_id,)).fetchone()
        return SessionRecord(
            id=str(row["id"]), nonce=row["nonce"], trigger=row["trigger"], risk=row["risk"],
            nickname=row["nickname"], plan=row["plan"], traps=row["traps"], actor=row["actor"],
            claimed_credential_id=row["claimed_credential_id"], credential_id=row["credential_id"],
            returning_device=row["returning_device"], requires_passkey=row["requires_passkey"],
            passkey_verified=row["passkey_verified"], passkey_signed_in=row["passkey_signed_in"],
            results=results, passive=row["passive"],
            trap_fields=row["trap_fields"],
            passkey_challenge=bytes(row["passkey_challenge"]) if row["passkey_challenge"] else None,
            passkey_challenge_kind=row["passkey_challenge_kind"], created_at=row["created_at"],
            finished_at=row["finished_at"], decision=dict(d) if d else None,
        )

    def add_result(self, session_id: str, test: str, features: dict[str, Any], client_duration_ms: float) -> bool:
        with self.pool.connection() as conn:
            row = conn.execute(
                """INSERT INTO results (session_id, test, features, client_duration_ms)
                   SELECT %s, %s, %s, %s WHERE EXISTS
                       (SELECT 1 FROM sessions WHERE id = %s AND finished_at IS NULL)
                   ON CONFLICT (session_id, test) DO NOTHING RETURNING test""",
                (session_id, test, Jsonb(features), client_duration_ms, session_id),
            ).fetchone()
        return row is not None

    def set_signals(self, session_id: str, passive: dict[str, Any], trap_fields: dict[str, Any]) -> None:
        with self.pool.connection() as conn, conn.transaction():
            row = conn.execute("SELECT passive, trap_fields FROM sessions WHERE id = %s FOR UPDATE",
                               (session_id,)).fetchone()
            old_passive = (row["passive"] if row else None) or {}
            old_traps = (row["trap_fields"] if row else None) or {}
            conn.execute("UPDATE sessions SET passive = %s, trap_fields = %s WHERE id = %s",
                         (Jsonb(merge_passive(old_passive, passive)), Jsonb(merge_trap_fields(old_traps, trap_fields)),
                          session_id))

    def finish(self, session_id: str, decision: dict[str, Any]) -> None:
        with self.pool.connection() as conn, conn.transaction():
            conn.execute("UPDATE sessions SET finished_at = now() WHERE id = %s AND finished_at IS NULL", (session_id,))
            conn.execute(
                """INSERT INTO decisions (session_id, humanness, decision, families, reasons)
                   VALUES (%s, %s, %s, %s, %s)
                   ON CONFLICT (session_id) DO UPDATE SET humanness = EXCLUDED.humanness,
                       decision = EXCLUDED.decision, families = EXCLUDED.families, reasons = EXCLUDED.reasons""",
                (session_id, decision["humanness"], decision["decision"],
                 Jsonb(decision["families"]), Jsonb(decision["reasons"])),
            )

    def set_challenge(self, session_id: str, challenge: bytes | None, kind: str | None) -> None:
        with self.pool.connection() as conn:
            conn.execute("UPDATE sessions SET passkey_challenge = %s, passkey_challenge_kind = %s WHERE id = %s",
                         (challenge, kind, session_id))

    def mark_passkey(self, session_id: str, credential_id: str, signed_in: bool) -> None:
        with self.pool.connection() as conn, conn.transaction():
            conn.execute(
                """UPDATE sessions SET credential_id = %s, passkey_verified = true,
                       passkey_signed_in = passkey_signed_in OR %s,
                       passkey_challenge = NULL, passkey_challenge_kind = NULL WHERE id = %s""",
                (credential_id, signed_in, session_id),
            )
            conn.execute("UPDATE devices SET last_seen_at = now() WHERE credential_id = %s", (credential_id,))

    def leaderboard(self, limit: int) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            return list(conn.execute("SELECT nickname, humanness, actor FROM leaderboard LIMIT %s", (limit,)))

    # --- devices ------------------------------------------------------------

    def add_device(self, dev: DeviceRecord) -> None:
        with self.pool.connection() as conn:
            conn.execute(
                """INSERT INTO devices (credential_id, public_key, sign_count, user_handle, created_at, last_seen_at)
                   VALUES (%s, %s, %s, %s, %s, now())""",
                (dev.credential_id, dev.public_key, dev.sign_count, dev.user_handle, dev.created_at),
            )

    def get_device(self, credential_id: str) -> DeviceRecord | None:
        with self.pool.connection() as conn:
            row = conn.execute("SELECT * FROM devices WHERE credential_id = %s", (credential_id,)).fetchone()
        if row is None:
            return None
        return DeviceRecord(credential_id=row["credential_id"], public_key=bytes(row["public_key"]),
                            sign_count=row["sign_count"], user_handle=row["user_handle"], created_at=row["created_at"])

    def update_sign_count(self, credential_id: str, sign_count: int) -> None:
        with self.pool.connection() as conn:
            conn.execute("UPDATE devices SET sign_count = %s WHERE credential_id = %s", (sign_count, credential_id))

    def device_history(self, credential_id: str, limit: int = 5) -> list[str]:
        with self.pool.connection() as conn:
            rows = conn.execute(
                """SELECT d.decision FROM decisions d JOIN sessions s ON s.id = d.session_id
                   WHERE s.credential_id = %s ORDER BY d.created_at DESC LIMIT %s""",
                (credential_id, limit),
            )
            return [r["decision"] for r in rows]
