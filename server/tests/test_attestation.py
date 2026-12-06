"""Signed verdict: /finish returns attestation_token, POST /verify-token checks it (attestation.py)."""

import base64
import json
import time

import pytest
from fastapi.testclient import TestClient

import attestation
from main import create_app
from tests.conftest import make_settings
from tests.examples import BOT, BOT_PASSIVE, HUMAN, HUMAN_PASSIVE
from tests.test_api import new_session, play

KEY = b"k" * 32


def claims_of(token: str) -> dict:
    body = token.split(".")[1]
    return json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))


def verify(client, token, **extra):
    r = client.post("/verify-token", json={"token": token, **extra})
    assert r.status_code == 200, r.text
    return r.json()


def test_human_session_gets_a_token_that_verifies(client):
    s = new_session(client, trigger="payment", risk="high")
    out = play(client, s, HUMAN, HUMAN_PASSIVE)
    res = verify(client, out["attestation_token"])
    assert res["valid"] is True and "reason" not in res
    c = res["claims"]
    assert c["sub"] == s["session_id"] and c["iss"] == "probatio"
    assert c["decision"] == out["decision"] and c["humanness"] == out["humanness"]
    assert c["families"] == out["families"]
    assert c["action"] == {"trigger": "payment", "risk": "high"}
    assert c["on_device_only"] is True and c["biometric_storage"] is False
    rec = client.app.state.store.get_session(s["session_id"])
    assert c["iat"] == int(rec.finished_at.timestamp())
    assert c["exp"] == int(rec.created_at.timestamp()) + 15 * 60  # the session's end (SESSION_TTL_S default)


def test_bot_verdict_is_signed_too(client):
    out = play(client, new_session(client), BOT, BOT_PASSIVE)
    res = verify(client, out["attestation_token"])
    assert res["valid"] and res["claims"]["decision"] == "escalate"


def test_repeating_finish_returns_the_same_token_not_a_fresher_one(client):
    s = new_session(client)
    first = play(client, s, HUMAN, HUMAN_PASSIVE)
    time.sleep(1.1)  # iat is in whole seconds: a re-mint from "now" would differ
    again = client.post(f"/sessions/{s['session_id']}/finish", json={"nonce": s["nonce"]}).json()
    assert again["attestation_token"] == first["attestation_token"]


def test_tampered_token_is_rejected(client):
    token = play(client, new_session(client), BOT, BOT_PASSIVE)["attestation_token"]
    head, body, sig = token.split(".")
    claims = claims_of(token)
    claims["decision"] = "pass"
    forged = base64.urlsafe_b64encode(json.dumps(claims).encode()).rstrip(b"=").decode()
    assert verify(client, f"{head}.{forged}.{sig}") == {"valid": False, "reason": "bad signature"}


@pytest.mark.parametrize("token", ["", "abc", "a.b", "a.b.c", "a.b.c.d", "!!!.###.$$$"])
def test_malformed_tokens_are_rejected_not_errors(client, token):
    res = verify(client, token)
    assert res["valid"] is False and res["reason"] in {"malformed token", "bad signature"}


def test_token_from_another_key_is_rejected(client):
    other = attestation.mint(b"x" * 32, session_id="s", decision="pass", humanness=0.99, families={},
                             trigger="login", risk="low", issued_at=time.time(), session_expires_at=time.time() + 600)
    assert verify(client, other)["reason"] == "bad signature"


def mint(**kw):
    args = dict(session_id="s", decision="pass", humanness=0.9, families={}, trigger="login", risk="low",
                issued_at=1_000_000.0, session_expires_at=1_000_900.0)
    return attestation.mint(KEY, **{**args, **kw})


def test_expires_with_the_session_so_a_late_step_up_still_verifies():
    t = mint(decision="pass", issued_at=1_000_000.0, session_expires_at=1_000_900.0)
    assert attestation.verify(KEY, t, now=1_000_000.0 + 10 * 60)["decision"] == "pass"  # step-up 10 min later
    assert attestation.verify(KEY, t, now=1_000_899.0)["sub"] == "s"
    with pytest.raises(attestation.TokenError, match="expired"):
        attestation.verify(KEY, t, now=1_000_900.0)


def signed(header: dict, claims: dict) -> str:
    """A token with any header and claims, correctly signed with KEY."""
    enc = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).rstrip(b"=").decode()  # noqa: E731
    head, body = enc(header), enc(claims)
    return f"{head}.{body}.{attestation._b64(attestation._sign(KEY, f'{head}.{body}'))}"


@pytest.mark.parametrize("header", [{"alg": "none", "typ": "JWT"}, {"alg": "HS512", "typ": "JWT"}, {}])
def test_signed_token_with_another_header_is_rejected(header):
    with pytest.raises(attestation.TokenError, match="malformed"):
        attestation.verify(KEY, signed(header, claims_of(mint())), now=1_000_000.0)


@pytest.mark.parametrize("change", [{"exp": None}, {"exp": "9999999999"}, {"iss": "someone-else"}])
def test_signed_token_with_bad_claims_is_rejected(change):
    claims = {**claims_of(mint()), **change}
    if change.get("exp", 0) is None:
        del claims["exp"]
    with pytest.raises(attestation.TokenError):
        attestation.verify(KEY, signed({"alg": "HS256", "typ": "JWT"}, claims), now=1_000_000.0)


@pytest.mark.parametrize("mangle", [lambda t: t + "!!", lambda t: t + "====", lambda t: t[:-4] + "\n" + t[-4:],
                                    lambda t: t + "A"])
def test_only_the_exact_token_verifies(mangle):
    t = mint()
    assert attestation.verify(KEY, t, now=1_000_000.0)
    with pytest.raises(attestation.TokenError):
        attestation.verify(KEY, mangle(t), now=1_000_000.0)


def test_used_tokens_forget_entries_once_they_expire():
    used = attestation.UsedTokens()
    assert used.consume("j", exp=100, now=50) and not used.consume("j", exp=100, now=60)
    assert used.consume("j", exp=200, now=150)


def test_consume_on_an_expired_token_says_expired(client):
    t = attestation.mint(client.app.state.signing_key, session_id="s", decision="pass", humanness=0.9, families={},
                         trigger="login", risk="low", issued_at=1_000_000.0, session_expires_at=1_000_900.0)
    assert verify(client, t, consume=True) == {"valid": False, "reason": "expired"}


def test_a_session_finished_near_its_end_still_gets_time():
    c = claims_of(mint(issued_at=1_000_895.0, session_expires_at=1_000_900.0))
    assert c["exp"] == 1_000_895 + attestation.GRACE_S


def test_signature_has_one_spelling():
    t = mint()
    head, body, sig = t.split(".")
    alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
    accepted = []
    for ch in alphabet:
        try:
            attestation.verify(KEY, f"{head}.{body}.{sig[:-1]}{ch}", now=1_000_000.0)
            accepted.append(ch)
        except attestation.TokenError:
            pass
    assert accepted == [sig[-1]]


def test_passkey_step_up_gets_a_new_token_that_verifies():
    from store import MemoryStore
    from tests.authenticator import SoftAuthenticator
    from tests.test_passkeys import ceremony
    with TestClient(create_app(make_settings(), MemoryStore())) as c:
        auth = SoftAuthenticator()
        ceremony(c, new_session(c), "register", auth)
        s = new_session(c, trigger="payment", risk="high")
        first = play(c, s, HUMAN, HUMAN_PASSIVE)
        assert first["decision"] == "step_up"
        assert verify(c, first["attestation_token"], consume=True)["valid"]
        ceremony(c, s, "auth", auth)
        again = c.post(f"/sessions/{s['session_id']}/finish", json={"nonce": s["nonce"]}).json()
        assert again["decision"] == "pass"
        res = verify(c, again["attestation_token"], consume=True)
        assert res["valid"] and res["claims"]["decision"] == "pass"
        assert res["claims"]["jti"] != claims_of(first["attestation_token"])["jti"]


def test_jti_follows_the_verdict_not_the_time():
    def jti(**kw):
        return claims_of(attestation.mint(KEY, **{**dict(session_id="s", decision="step_up", humanness=0.5,
                                                         families={}, trigger="login", risk="low", issued_at=1.0,
                                                         session_expires_at=1e9), **kw}))["jti"]
    assert jti() == jti(issued_at=2.0, session_expires_at=2e9)
    assert jti() != jti(decision="pass")
    assert jti() != jti(humanness=0.6)
    assert jti() != jti(families={"motor": 1.0})
    assert jti() != jti(risk="high")


def test_consume_accepts_each_token_once(client):
    token = play(client, new_session(client), HUMAN, HUMAN_PASSIVE)["attestation_token"]
    assert verify(client, token, consume=True)["valid"] is True
    assert verify(client, token, consume=True) == {"valid": False, "reason": "already used"}
    assert verify(client, token)["valid"] is True  # a plain check does not use it up


def test_configured_secret_is_used_and_survives_a_restart(store):
    cfg = make_settings(probatio_signing_secret="s3cret-for-tests")
    with TestClient(create_app(cfg, store)) as a:
        token = play(a, new_session(a), HUMAN, HUMAN_PASSIVE)["attestation_token"]
    with TestClient(create_app(cfg, store)) as b:
        assert verify(b, token)["valid"] is True
    with TestClient(create_app(make_settings(), store)) as c:  # no secret: a random key per process
        assert verify(c, token)["reason"] == "bad signature"


def test_finish_response_keeps_the_old_fields(client):
    out = play(client, new_session(client), HUMAN, HUMAN_PASSIVE)
    assert {"humanness", "decision", "families", "reasons", "attestation_token"} == set(out)
