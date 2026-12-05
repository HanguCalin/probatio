"""Storage. MemoryStore works with no database (default until DATABASE_URL is set);
PgStore (pg_store.py) has the same methods and is used when it is."""

import copy
import threading
from dataclasses import dataclass, field, replace
from datetime import datetime, timezone
from typing import Any, Callable, Protocol

from traps import is_set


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
    passkey_verified: bool = False                # any ceremony succeeded; informational only (decisions use the next field)
    passkey_signed_in: bool = False               # signed in with a passkey registered before this session
    results: dict[str, dict[str, Any]] = field(default_factory=dict)   # test -> features
    passive: dict[str, Any] | None = None
    trap_fields: dict[str, Any] = field(default_factory=dict)
    passkey_challenge: bytes | None = None
    passkey_challenge_kind: str | None = None     # "register" | "auth"
    created_at: datetime = field(default_factory=utcnow)
    finished_at: datetime | None = None
    pursuit_started_at: datetime | None = None    # the one pursuit stream was claimed (contracts §3)
    decision: dict[str, Any] | None = None


@dataclass
class DeviceRecord:
    credential_id: str            # base64url
    public_key: bytes
    sign_count: int
    user_handle: str
    created_at: datetime = field(default_factory=utcnow)


class Store(Protocol):
    def ping(self) -> None: ...  # raises if the database can't be reached
    def create_session(self, rec: SessionRecord) -> None: ...
    def get_session(self, session_id: str) -> SessionRecord | None: ...
    def add_result(self, session_id: str, test: str, features: dict[str, Any], client_duration_ms: float) -> bool: ...
    def set_signals(self, session_id: str, passive: dict[str, Any], trap_fields: dict[str, Any]) -> None: ...
    def finish(self, session_id: str, decision: dict[str, Any]) -> None: ...
    def claim_pursuit(self, session_id: str) -> bool: ...
    def finished_sessions(self, limit: int | None = None) -> list[SessionRecord]: ...
    def set_challenge(self, session_id: str, challenge: bytes | None, kind: str | None) -> None: ...
    def mark_passkey(self, session_id: str, credential_id: str, signed_in: bool) -> None: ...
    def leaderboard(self, limit: int) -> list[dict[str, Any]]: ...
    def stage(self, limit: int) -> list[dict[str, Any]]: ...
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

    def ping(self) -> None:
        pass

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
            if test in rec.results or rec.finished_at is not None:
                return False
            rec.results[test] = features
            return True

    def set_signals(self, session_id: str, passive: dict[str, Any], trap_fields: dict[str, Any]) -> None:
        with self._lock:
            rec = self._sessions[session_id]
            rec.passive = merge_passive(rec.passive or {}, passive)
            rec.trap_fields = merge_trap_fields(rec.trap_fields, trap_fields)

    def finish(self, session_id: str, decision: dict[str, Any]) -> None:
        """Close the session (first call) and store the latest decision (re-scored after a passkey step-up)."""
        with self._lock:
            rec = self._sessions[session_id]
            if rec.finished_at is None:
                rec.finished_at = utcnow()
            rec.decision = decision

    def claim_pursuit(self, session_id: str) -> bool:
        """Start the session's one pursuit stream. False if already started, finished, or a pursuit result exists."""
        with self._lock:
            rec = self._sessions.get(session_id)
            if rec is None or rec.pursuit_started_at or rec.finished_at or "pursuit" in rec.results:
                return False
            rec.pursuit_started_at = utcnow()
            return True

    def finished_sessions(self, limit: int | None = None) -> list[SessionRecord]:
        """The latest `limit` finished sessions (all if None or 0), oldest first, as deep copies."""
        with self._lock:
            done = sorted((s for s in self._sessions.values() if s.finished_at), key=lambda s: s.finished_at)  # type: ignore[arg-type, return-value]
            return copy.deepcopy(done[-limit:] if limit else done)

    def set_challenge(self, session_id: str, challenge: bytes | None, kind: str | None) -> None:
        with self._lock:
            rec = self._sessions[session_id]
            rec.passkey_challenge, rec.passkey_challenge_kind = challenge, kind

    def mark_passkey(self, session_id: str, credential_id: str, signed_in: bool) -> None:
        with self._lock:
            rec = self._sessions[session_id]
            rec.credential_id, rec.passkey_verified = credential_id, True
            rec.passkey_signed_in = rec.passkey_signed_in or signed_in
            rec.passkey_challenge = rec.passkey_challenge_kind = None

    def leaderboard(self, limit: int) -> list[dict[str, Any]]:
        with self._lock:
            done = [s for s in self._sessions.values() if s.decision]
        done.sort(key=lambda s: -s.decision["humanness"])  # type: ignore[index]
        return [{"nickname": s.nickname, "humanness": s.decision["humanness"], "actor": s.actor}  # type: ignore[index]
                for s in done[:limit]]

    def stage(self, limit: int) -> list[dict[str, Any]]:
        """Finished sessions with an actor, newest first (contracts §1, GET /stage)."""
        with self._lock:
            done = [s for s in self._sessions.values() if s.actor and s.finished_at and s.decision]
            done.sort(key=lambda s: s.id)                                              # ties: same order as PgStore
            done.sort(key=lambda s: s.finished_at, reverse=True)  # type: ignore[arg-type, return-value]  # stable
            return [{"nickname": s.nickname, "actor": s.actor, "humanness": s.decision["humanness"],  # type: ignore[index]
                     "decision": s.decision["decision"], "families": dict(s.decision["families"])}  # type: ignore[index]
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


def _merge(old: dict[str, Any], new: dict[str, Any], sticky: Callable[[Any], bool]) -> dict[str, Any]:
    merged = {**old, **new}
    merged.update({k: v for k, v in old.items() if sticky(v)})
    return merged


def merge_passive(old: dict[str, Any], new: dict[str, Any]) -> dict[str, Any]:
    """Later /signals posts add and update measurements, but a flag that was `true` (e.g. webdriver) stays true."""
    return _merge(old, new, lambda v: v is True)


def merge_trap_fields(old: dict[str, Any], new: dict[str, Any]) -> dict[str, Any]:
    """A tripped trap or anything typed (same meaning of "set" as scoring) is never erased by a later post."""
    return _merge(old, new, is_set)


def good_history(decisions: list[str]) -> bool:
    """Returning-device rule: at least one pass and no escalation in the recent sessions."""
    return "pass" in decisions and "escalate" not in decisions
