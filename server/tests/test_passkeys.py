from tests.authenticator import SoftAuthenticator
from tests.examples import HUMAN, HUMAN_PASSIVE
from tests.test_api import new_session, play


def ceremony(client, s, kind, auth: SoftAuthenticator, origin=None):
    ids = {"session_id": s["session_id"], "nonce": s["nonce"]}
    opts = client.post(f"/passkeys/{kind}/options", json=ids)
    assert opts.status_code == 200, opts.text
    cred = (auth.create if kind == "register" else auth.get)(opts.json(), origin)
    return client.post(f"/passkeys/{kind}/verify", json={**ids, "credential": cred})


def test_register_then_sign_in(client, store):
    auth = SoftAuthenticator()
    s = new_session(client)
    r = ceremony(client, s, "register", auth)
    assert r.status_code == 200, r.text
    assert r.json() == {"ok": True, "credential_id": auth.credential_id}
    assert store.get_device(auth.credential_id) is not None
    assert store.get_session(s["session_id"]).passkey_verified

    s2 = new_session(client)
    r = ceremony(client, s2, "auth", auth)
    assert r.status_code == 200, r.text
    assert store.get_device(auth.credential_id).sign_count == 1


def test_high_risk_needs_a_sign_in_with_an_earlier_passkey(client):
    auth = SoftAuthenticator()
    high = {"trigger": "agent", "risk": "high"}
    # Registering a brand-new passkey in the same session does NOT confirm a high-risk action.
    s = client.post("/sessions", json=high).json()
    assert ceremony(client, s, "register", auth).status_code == 200
    assert play(client, s, HUMAN, HUMAN_PASSIVE)["decision"] == "step_up"
    # Signing in with that (now existing) passkey in a later session does.
    s2 = client.post("/sessions", json=high).json()
    assert ceremony(client, s2, "auth", auth).status_code == 200
    assert play(client, s2, HUMAN, HUMAN_PASSIVE)["decision"] == "pass"
    # No passkey at all: step up.
    s3 = client.post("/sessions", json=high).json()
    assert play(client, s3, HUMAN, HUMAN_PASSIVE)["decision"] == "step_up"


def test_passkey_step_up_after_finish_updates_the_decision(client, store):
    auth = SoftAuthenticator()
    assert ceremony(client, new_session(client), "register", auth).status_code == 200
    s = client.post("/sessions", json={"trigger": "payment", "risk": "high"}).json()
    assert play(client, s, HUMAN, HUMAN_PASSIVE)["decision"] == "step_up"
    assert ceremony(client, s, "auth", auth).status_code == 200
    again = client.post(f"/sessions/{s['session_id']}/finish", json={"nonce": s["nonce"]}).json()
    assert again["decision"] == "pass"
    assert store.get_session(s["session_id"]).decision["decision"] == "pass"


def test_returning_device_full_loop(client):
    auth = SoftAuthenticator()
    first = new_session(client)
    assert ceremony(client, first, "register", auth).status_code == 200
    assert play(client, first, HUMAN, HUMAN_PASSIVE)["decision"] == "pass"

    s = new_session(client, credential_id=auth.credential_id)
    assert len(s["plan"]) == 2
    opts = client.post("/passkeys/auth/options", json={"session_id": s["session_id"], "nonce": s["nonce"]}).json()
    assert opts["allowCredentials"][0]["id"] == auth.credential_id
    assert ceremony(client, s, "auth", auth).status_code == 200
    out = play(client, s, HUMAN, HUMAN_PASSIVE)
    assert out["decision"] == "pass"
    assert any("Returning passkey device" in r for r in out["reasons"])


def test_wrong_origin_rejected(client):
    s = new_session(client)
    r = ceremony(client, s, "register", SoftAuthenticator(), origin="https://evil.example")
    assert r.status_code == 400


def test_replayed_challenge_rejected(client):
    auth = SoftAuthenticator()
    s = new_session(client)
    ids = {"session_id": s["session_id"], "nonce": s["nonce"]}
    cred = auth.create(client.post("/passkeys/register/options", json=ids).json())
    assert client.post("/passkeys/register/verify", json={**ids, "credential": cred}).status_code == 200
    assert client.post("/passkeys/register/verify", json={**ids, "credential": cred}).status_code == 400


def test_verify_without_options_or_with_bad_nonce(client):
    s = new_session(client)
    assert client.post("/passkeys/auth/verify", json={"session_id": s["session_id"], "nonce": s["nonce"],
                                                      "credential": {}}).status_code == 400
    assert client.post("/passkeys/auth/options", json={"session_id": s["session_id"], "nonce": "x"}).status_code == 403


def test_unknown_credential_rejected(client):
    s = new_session(client)
    ids = {"session_id": s["session_id"], "nonce": s["nonce"]}
    opts = client.post("/passkeys/auth/options", json=ids).json()
    cred = SoftAuthenticator().get(opts)
    assert client.post("/passkeys/auth/verify", json={**ids, "credential": cred}).status_code == 400


def test_same_session_register_then_sign_in_is_not_enough_for_high_risk(client):
    auth = SoftAuthenticator()
    s = client.post("/sessions", json={"trigger": "agent", "risk": "high"}).json()
    assert ceremony(client, s, "register", auth).status_code == 200
    assert ceremony(client, s, "auth", auth).status_code == 200
    assert play(client, s, HUMAN, HUMAN_PASSIVE)["decision"] == "step_up"


def test_touch_only_key_without_pin_or_biometric_rejected(client):
    s = new_session(client)
    assert ceremony(client, s, "register", SoftAuthenticator(uv=False)).status_code == 400
    opts = client.post("/passkeys/register/options", json={"session_id": s["session_id"], "nonce": s["nonce"]}).json()
    assert opts["authenticatorSelection"]["userVerification"] == "required"


def test_high_risk_needs_the_claimed_devices_own_passkey(client):
    mine, other = SoftAuthenticator(), SoftAuthenticator()
    for a in (mine, other):  # registered earlier, no finished history: full plan, no returning-device rule
        assert ceremony(client, new_session(client), "register", a).status_code == 200
    # Claims `mine` but signs in with `other`: not good enough for a high-risk action.
    s = client.post("/sessions", json={"trigger": "agent", "risk": "high", "credential_id": mine.credential_id}).json()
    ids = {"session_id": s["session_id"], "nonce": s["nonce"]}
    cred = other.get(client.post("/passkeys/auth/options", json=ids).json())
    assert client.post("/passkeys/auth/verify", json={**ids, "credential": cred}).status_code == 200
    assert play(client, s, HUMAN, HUMAN_PASSIVE)["decision"] == "step_up"
    assert len(s["plan"]) == 4
    # Control: signing in with the claimed device itself passes.
    s2 = client.post("/sessions", json={"trigger": "agent", "risk": "high", "credential_id": mine.credential_id}).json()
    assert ceremony(client, s2, "auth", mine).status_code == 200
    assert play(client, s2, HUMAN, HUMAN_PASSIVE)["decision"] == "pass"


def test_sign_in_without_user_verification_rejected(client):
    auth = SoftAuthenticator()
    assert ceremony(client, new_session(client), "register", auth).status_code == 200
    s = new_session(client)
    opts = client.post("/passkeys/auth/options", json={"session_id": s["session_id"], "nonce": s["nonce"]}).json()
    assert opts["userVerification"] == "required"
    auth.uv = False
    assert ceremony(client, s, "auth", auth).status_code == 400


def test_unknown_claimed_device_does_not_lock_out_a_real_passkey(client):
    auth = SoftAuthenticator()
    assert ceremony(client, new_session(client), "register", auth).status_code == 200
    for stale in ("stale-or-unknown", ""):
        s = client.post("/sessions", json={"trigger": "agent", "risk": "high", "credential_id": stale}).json()
        assert ceremony(client, s, "auth", auth).status_code == 200
        assert play(client, s, HUMAN, HUMAN_PASSIVE)["decision"] == "pass"
