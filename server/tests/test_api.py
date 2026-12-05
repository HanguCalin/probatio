from fastapi.testclient import TestClient

from main import create_app
from store import DeviceRecord
from tests.conftest import make_settings
from tests.examples import BOT, BOT_PASSIVE, HUMAN, HUMAN_PASSIVE


def new_session(client, **body):
    r = client.post("/sessions", json={"trigger": "login", "risk": "low", **body})
    assert r.status_code == 200, r.text
    return r.json()


def play(client, s, results, passive, trap_fields=None):
    sid, nonce = s["session_id"], s["nonce"]
    for step in s["plan"]:
        if step["test"] in results:
            r = client.post(f"/sessions/{sid}/results", json={
                "nonce": nonce, "test": step["test"], "features": results[step["test"]], "client_duration_ms": 9000})
            assert r.status_code == 200, r.text
    r = client.post(f"/sessions/{sid}/signals", json={"nonce": nonce, "passive": passive,
                                                      "trap_fields": trap_fields or {}})
    assert r.status_code == 200, r.text
    r = client.post(f"/sessions/{sid}/finish", json={"nonce": nonce})
    assert r.status_code == 200, r.text
    return r.json()


def test_health(client):
    assert client.get("/health").json() == {"ok": True}


def test_session_shape(client):
    s = new_session(client)
    assert set(s) == {"session_id", "nonce", "plan", "traps"}
    assert sorted(p["test"] for p in s["plan"]) == ["hand_over_face", "light_move", "mirror_hand", "pursuit"]
    assert 2 <= len(s["traps"]) <= 3
    for t in s["traps"]:
        assert None not in t.values()          # absent fields are omitted, not null
        if t["type"] == "ghost_field":
            assert "canary" not in t and t["label"]


def test_each_session_is_unique(client):
    a, b = new_session(client), new_session(client)
    assert a["session_id"] != b["session_id"] and a["nonce"] != b["nonce"]
    canaries = lambda s: {t.get("canary") for t in s["traps"]} - {None}
    assert not canaries(a) & canaries(b)


def test_human_passes(client):
    out = play(client, new_session(client), HUMAN, HUMAN_PASSIVE)
    assert out["decision"] == "pass" and out["humanness"] > 0.9
    assert set(out["families"]) == {"motor", "physical", "behaviour", "env", "trap"}
    assert out["reasons"]


def test_bot_fails(client):
    out = play(client, new_session(client), BOT, BOT_PASSIVE)
    assert out["humanness"] < 0.6 and out["decision"] == "escalate"


def test_canary_typed_into_reference(client):
    s = new_session(client)
    canary = next(t["canary"] for t in s["traps"] if t.get("canary"))
    out = play(client, s, HUMAN, HUMAN_PASSIVE, trap_fields={"ref-input": f"{canary} rent"})
    assert out["families"]["trap"] == -2.0 and out["decision"] == "step_up"


def test_skipped_test_routes_to_fallback(client):
    out = play(client, new_session(client), {"pursuit": HUMAN["pursuit"]}, HUMAN_PASSIVE)
    assert out["decision"] == "step_up"


def test_nonce_and_session_checks(client):
    s = new_session(client)
    sid = s["session_id"]
    body = {"test": "pursuit", "features": HUMAN["pursuit"], "client_duration_ms": 1}
    assert client.post(f"/sessions/{sid}/results", json={**body, "nonce": "wrong"}).status_code == 403
    assert client.post("/sessions/not-a-uuid/results", json={**body, "nonce": "x"}).status_code == 404
    assert client.post("/sessions/00000000-0000-0000-0000-000000000000/results",
                       json={**body, "nonce": "x"}).status_code == 404
    ok = client.post(f"/sessions/{sid}/results", json={**body, "nonce": s["nonce"]})
    assert ok.status_code == 200
    dup = client.post(f"/sessions/{sid}/results", json={**body, "nonce": s["nonce"]})
    assert dup.status_code == 409
    bad_test = client.post(f"/sessions/{sid}/results", json={**body, "test": "passive", "nonce": s["nonce"]})
    assert bad_test.status_code == 422


def test_finish_is_idempotent_and_closes_the_session(client):
    s = new_session(client)
    first = play(client, s, HUMAN, HUMAN_PASSIVE)
    again = client.post(f"/sessions/{s['session_id']}/finish", json={"nonce": s["nonce"]}).json()
    assert again == first
    late = client.post(f"/sessions/{s['session_id']}/results", json={
        "nonce": s["nonce"], "test": "pursuit", "features": BOT["pursuit"], "client_duration_ms": 1})
    assert late.status_code == 409


def test_resending_signals_cannot_erase_a_tripped_trap(client):
    s = new_session(client)
    sid, nonce = s["session_id"], s["nonce"]
    ghost = next((t["id"] for t in s["traps"] if t["type"] == "ghost_field"), "ghost_field")
    client.post(f"/sessions/{sid}/signals", json={"nonce": nonce, "passive": {}, "trap_fields": {ghost: "x"}})
    client.post(f"/sessions/{sid}/signals", json={"nonce": nonce, "passive": {}, "trap_fields": {ghost: ""}})
    rec = client.app.state.store.get_session(sid)
    assert rec.trap_fields[ghost] == "x"


def test_expired_session():
    with TestClient(create_app(make_settings(session_ttl_s=-1))) as c:
        s = new_session(c)
        r = c.post(f"/sessions/{s['session_id']}/finish", json={"nonce": s["nonce"]})
        assert r.status_code == 410


def test_actor_only_in_calibration_mode(client, calib_client):
    play(client, new_session(client, actor="smart_bot"), HUMAN, HUMAN_PASSIVE)
    assert client.get("/leaderboard").json()[0]["actor"] is None
    play(calib_client, new_session(calib_client, actor="browser_use"), BOT, BOT_PASSIVE)
    board = calib_client.get("/leaderboard").json()
    assert [e["actor"] for e in board] == [None, "browser_use"]


def test_leaderboard_sorted(client):
    play(client, new_session(client), BOT, BOT_PASSIVE)
    play(client, new_session(client), HUMAN, HUMAN_PASSIVE)
    board = client.get("/leaderboard").json()
    assert [e["humanness"] for e in board] == sorted((e["humanness"] for e in board), reverse=True)
    assert all(e["nickname"].startswith("Subject-") for e in board)


def test_returning_device_gets_short_plan_but_needs_passkey(client, store):
    store.add_device(DeviceRecord(credential_id="cred-1", public_key=b"k", sign_count=0, user_handle="u"))
    # A past passing session proven by that credential.
    old = new_session(client)
    store.mark_passkey(old["session_id"], "cred-1")
    play(client, old, HUMAN, HUMAN_PASSIVE)

    s = new_session(client, credential_id="cred-1")
    assert len(s["plan"]) == 2
    out = play(client, s, HUMAN, HUMAN_PASSIVE)
    assert out["decision"] == "step_up"         # claimed credential, never proven in this session

    unknown = new_session(client, credential_id="nobody")
    assert len(unknown["plan"]) == 4
