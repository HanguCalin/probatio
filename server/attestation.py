"""Signed attestation of a session's verdict, so a relying party (the bank backend) can check it server to server.

The token is a JWT with HS256 (HMAC-SHA256): base64url(header).base64url(claims).base64url(signature).
Claims: iss, sub (session id), jti, iat, exp, decision, humanness, families, action {trigger, risk},
on_device_only (video, audio and face data never left the device, AGENTS.md §7) and biometric_storage
(none kept on the server).

Replay: the token is deterministic. `iat` is the time the session was first finished, `exp` is the end of the
session (SESSION_TTL_S after it was created, 15 min by default, and at least GRACE_S after `iat`), and `jti` is
derived from everything the token attests (session, decision, humanness, families, action). After a passkey
step-up `iat` stays the first finish time, so it can be earlier than the sign-in the token now covers.
`exp` is the session's end rather than a fixed time after `iat` because the store keeps no time for a later
decision: a passkey step-up up to the session's end must still get a token that verifies. Calling
`/finish` again (it is idempotent) returns the same token, so a finished session can never be replayed into a
fresh one. Only a passkey step-up changes the decision, and with it the `jti`. `/verify-token` with
`consume: true` accepts each `jti` once (kept in this process's memory: one server instance in the demo; a real
relying party keeps its own list).
"""

import base64
import hashlib
import hmac
import json
import logging
import re
import secrets
import threading
import time
from typing import Any

log = logging.getLogger("probatio")

ISSUER = "probatio"
GRACE_S = 120  # a session finished near its end still gets a token the bank has time to check
_HEADER = {"alg": "HS256", "typ": "JWT"}


class TokenError(ValueError):
    """The token is not valid; the message is the reason given to the caller."""


def signing_key(configured: str) -> bytes:
    """The configured secret, or a random one for this process (tokens then stop verifying after a restart)."""
    if configured:
        return configured.encode()
    log.warning("PROBATIO_SIGNING_SECRET not set: using a random per-process signing key (dev only)")
    return secrets.token_bytes(32)


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


_B64URL = re.compile(r"[A-Za-z0-9_-]*")


def _unb64(part: str) -> bytes:
    # Strict: the standard decoder skips unknown characters, so "<token>!!" would still verify.
    if not _B64URL.fullmatch(part) or len(part) % 4 == 1:
        raise TokenError("malformed token")
    try:
        raw = base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))
    except (ValueError, TypeError) as e:
        raise TokenError("malformed token") from e
    # The last character can carry unused bits: only the canonical spelling counts, so one token has one string.
    if _b64(raw) != part:
        raise TokenError("malformed token")
    return raw


def _sign(key: bytes, signing_input: str) -> bytes:
    return hmac.new(key, signing_input.encode(), hashlib.sha256).digest()


def mint(key: bytes, *, session_id: str, decision: str, humanness: float, families: dict[str, float],
         trigger: str, risk: str, issued_at: float, session_expires_at: float) -> str:
    """issued_at: when the session was first finished; session_expires_at: when the session ends. Both are fixed,
    so the same verdict always gives the same token."""
    verdict: dict[str, Any] = {
        "sub": session_id,
        "decision": decision,
        "humanness": humanness,
        "families": families,
        "action": {"trigger": trigger, "risk": risk},
    }
    # Same verdict → same jti; any change (a step-up, a passkey prior lifting humanness) → a new one.
    jti = _sign(key, "jti:" + json.dumps(verdict, sort_keys=True, separators=(",", ":"))).hex()[:32]
    claims: dict[str, Any] = {
        "iss": ISSUER,
        "jti": jti,
        "iat": int(issued_at),
        "exp": int(max(session_expires_at, issued_at + GRACE_S)),
        **verdict,
        "on_device_only": True,
        "biometric_storage": False,
    }
    head = _b64(json.dumps(_HEADER, separators=(",", ":")).encode())
    body = _b64(json.dumps(claims, separators=(",", ":")).encode())
    return f"{head}.{body}.{_b64(_sign(key, f'{head}.{body}'))}"


def verify(key: bytes, token: str, now: float | None = None) -> dict[str, Any]:
    """The claims of a valid token, or TokenError with the reason (bad signature, expired, ...)."""
    parts = token.split(".") if isinstance(token, str) else []
    if len(parts) != 3:
        raise TokenError("malformed token")
    head, body, sig = parts
    if not hmac.compare_digest(_unb64(sig), _sign(key, f"{head}.{body}")):
        raise TokenError("bad signature")
    try:
        header = json.loads(_unb64(head))
        claims = json.loads(_unb64(body))
    except ValueError as e:
        raise TokenError("malformed token") from e
    if header != _HEADER or not isinstance(claims, dict) or claims.get("iss") != ISSUER:
        raise TokenError("malformed token")
    exp = claims.get("exp")
    if not isinstance(exp, int) or (time.time() if now is None else now) >= exp:
        raise TokenError("expired")
    return claims


class UsedTokens:
    """jti values already consumed through /verify-token (in memory; entries dropped after they expire)."""

    def __init__(self) -> None:
        self._seen: dict[str, int] = {}
        self._lock = threading.Lock()

    def consume(self, jti: str, exp: int, now: float | None = None) -> bool:
        now = time.time() if now is None else now
        with self._lock:
            self._seen = {k: v for k, v in self._seen.items() if v > now}
            if jti in self._seen:
                return False
            self._seen[jti] = exp
            return True
