"""Storage. MemoryStore works with no database (default until DATABASE_URL is set);
PgStore (pg_store.py) has the same methods and is used when it is."""

import threading
from dataclasses import dataclass, field, replace
from datetime import datetime, timezone
from typing import Any, Protocol


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


@dataclass
class SessionRecord:
    id: str
    nonce: str
    trigger: str
    risk: str
    nickname: str
    plan: list[dict[str, Any]]
    traps: list[dict[str, Any]]
    actor: str | None = None
    claimed_credential_id: str | None = None      # sent by the client, not proven
    credential_id: str | None = None              # proven by a passkey ceremony in this session
    returning_device: bool = False
    requires_passkey: bool = False
    passkey_verified: bool = False
    results: dict[str, dict[str, Any]] = field(default_factory=dict)   # test -> features
    passive: dict[str, Any] | None = None
    trap_fields: dict[str, Any] = field(default_factory=dict)
    passkey_challenge: bytes | None = None
    passkey_challenge_kind: str | None = None     # "register" | "auth"
    created_at: datetime = field(default_factory=utcnow)
    finished_at: datetime | None = None
    decision: dict[str, Any] | None = None


@dataclass
class DeviceRecord:
    credential_id: str            # base64url
    public_key: bytes
    sign_count: int
    user_handle: str
    created_at: datetime = field(default_factory=utcnow)


class Store(Protocol):
    def create_session(self, rec: SessionRecord) -> None: ...
    def get_session(self, session_id: str) -> SessionRecord | None: ...
    def add_result(self, session_id: str, test: str, features: dict[str, Any], client_duration_ms: float) -> bool: ...
    def set_signals(self, session_id: str, passive: dict[str, Any], trap_fields: dict[str, Any]) -> None: ...
    def finish(self, session_id: str, decision: dict[str, Any]) -> bool: ...
    def set_challenge(self, session_id: str, challenge: bytes | None, kind: str | None) -> None: ...
    def mark_passkey(self, session_id: str, credential_id: str) -> None: ...
    def leaderboard(self, limit: int) -> list[dict[str, Any]]: ...
    def add_device(self, dev: DeviceRecord) -> None: ...
    def get_device(self, credential_id: str) -> DeviceRecord | None: ...
    def update_sign_count(self, credential_id: str, sign_count: int) -> None: ...
    def device_history(self, credential_id: str, limit: int = 5) -> list[str]: ...


class MemoryStore:
    """Thread-safe in-memory store. Data is lost on restart: fine for development and tests."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._sessions: dict[str, SessionRecord] = {}
        self._devices: dict[str, DeviceRecord] = {}

    def create_session(self, rec: SessionRecord) -> None:
        with self._lock:
            self._sessions[rec.id] = rec

    def get_session(self, session_id: str) -> SessionRecord | None:
        with self._lock:
            rec = self._sessions.get(session_id)
            return replace(rec, results=dict(rec.results), trap_fields=dict(rec.trap_fields)) if rec else None

    def add_result(self, session_id: str, test: str, features: dict[str, Any], client_duration_ms: float) -> bool:
        with self._lock:
            rec = self._sessions[session_id]
            if test in rec.results:
                return False
            rec.results[test] = features
            return True

    def set_signals(self, session_id: str, passive: dict[str, Any], trap_fields: dict[str, Any]) -> None:
        with self._lock:
            rec = self._sessions[session_id]
            rec.passive = passive
            # Merge, so a later post can't erase an earlier tripped trap.
            rec.trap_fields = {**trap_fields, **{k: v for k, v in rec.trap_fields.items() if v}}

    def finish(self, session_id: str, decision: dict[str, Any]) -> bool:
        with self._lock:
            rec = self._sessions[session_id]
            if rec.finished_at is not None:
                return False
            rec.finished_at = utcnow()
            rec.decision = decision
            return True

    def set_challenge(self, session_id: str, challenge: bytes | None, kind: str | None) -> None:
        with self._lock:
            rec = self._sessions[session_id]
            rec.passkey_challenge, rec.passkey_challenge_kind = challenge, kind

    def mark_passkey(self, session_id: str, credential_id: str) -> None:
        with self._lock:
            rec = self._sessions[session_id]
            rec.credential_id, rec.passkey_verified = credential_id, True
            rec.passkey_challenge = rec.passkey_challenge_kind = None

    def leaderboard(self, limit: int) -> list[dict[str, Any]]:
        with self._lock:
            done = [s for s in self._sessions.values() if s.decision]
        done.sort(key=lambda s: -s.decision["humanness"])  # type: ignore[index]
        return [{"nickname": s.nickname, "humanness": s.decision["humanness"], "actor": s.actor}  # type: ignore[index]
                for s in done[:limit]]

    def add_device(self, dev: DeviceRecord) -> None:
        with self._lock:
            self._devices[dev.credential_id] = dev

    def get_device(self, credential_id: str) -> DeviceRecord | None:
        with self._lock:
            return self._devices.get(credential_id)

    def update_sign_count(self, credential_id: str, sign_count: int) -> None:
        with self._lock:
            self._devices[credential_id].sign_count = sign_count

    def device_history(self, credential_id: str, limit: int = 5) -> list[str]:
        with self._lock:
            done = [s for s in self._sessions.values() if s.credential_id == credential_id and s.decision]
        done.sort(key=lambda s: s.finished_at, reverse=True)  # type: ignore[arg-type, return-value]
        return [s.decision["decision"] for s in done[:limit]]  # type: ignore[index]


def good_history(decisions: list[str]) -> bool:
    """Returning-device rule: at least one pass and no escalation in the recent sessions."""
    return "pass" in decisions and "escalate" not in decisions
