"""Session lookup shared by the routes: existence, nonce, expiry, finished state."""

import hmac
import uuid
from datetime import timedelta

from fastapi import HTTPException, Request

from config import Settings
from store import SessionRecord, Store, utcnow


def get_store(request: Request) -> Store:
    return request.app.state.store


def get_cfg(request: Request) -> Settings:
    return request.app.state.settings


def find_session(store: Store, session_id: str, nonce: str) -> SessionRecord:
    """The session, if it exists (404) and the nonce matches (403). No expiry or finished check."""
    try:
        uuid.UUID(session_id)
    except ValueError:
        raise HTTPException(404, "session not found")
    rec = store.get_session(session_id)
    if rec is None:
        raise HTTPException(404, "session not found")
    if not hmac.compare_digest(rec.nonce.encode(), nonce.encode()):
        raise HTTPException(403, "bad nonce")
    return rec


def is_expired(rec: SessionRecord, cfg: Settings) -> bool:
    return utcnow() - rec.created_at > timedelta(seconds=cfg.session_ttl_s)


def load_session(store: Store, cfg: Settings, session_id: str, nonce: str, *, open_only: bool = True) -> SessionRecord:
    rec = find_session(store, session_id, nonce)
    if is_expired(rec, cfg):
        raise HTTPException(410, "session expired")
    if open_only and rec.finished_at is not None:
        raise HTTPException(409, "session already finished")
    return rec


def pursuit_seed(rec: SessionRecord) -> int | None:
    """The pursuit path seed for this session (server-side only; for the frame streamer in challenges.py)."""
    for step in rec.plan:
        if step["test"] == "pursuit":
            return step["params"].get("seed")
    return None
