import asyncio

import pytest
from fastapi.testclient import TestClient

from main import create_app
from store import DeviceRecord, MemoryStore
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


class PingStore(MemoryStore):
    def __init__(self, fail: bool) -> None:
        super().__init__()
        self.fail, self.pings = fail, 0

    def ping(self) -> None:
        self.pings += 1
        if self.fail:
            raise ConnectionError("db-host.example is unreachable")


@pytest.mark.parametrize("fail", [False, True])
def test_health_wakes_the_database_but_never_fails(fail, caplog):
    store = PingStore(fail)
    with TestClient(create_app(make_settings(), store)) as c:
        r = c.get("/health")
    assert r.status_code == 200 and r.json() == {"ok": True}
    assert store.pings == 1
    assert ("ConnectionError" in caplog.text) is fail
    assert "db-host" not in caplog.text          # our warning names the error type, not its message


def test_health_pings_only_after_the_response_is_sent():
    # A slow Neon wake-up must never delay Render's health check: the ping runs after the body is sent.
    events: list[str] = []

    class OrderStore(MemoryStore):
        def ping(self) -> None:
            events.append("ping")

    app = create_app(make_settings(), OrderStore())
    with TestClient(app):                        # runs the lifespan, which installs the store
        async def call() -> None:
            scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "GET",
                     "scheme": "http", "path": "/health", "raw_path": b"/health", "root_path": "",
                     "query_string": b"", "headers": [], "client": ("test", 1), "server": ("test", 80)}

            async def receive():
                return {"type": "http.request", "body": b"", "more_body": False}

            async def send(message):
                if message["type"] == "http.response.body":
                    events.append("sent")

            await app(scope, receive, send)

        asyncio.run(call())
    assert events == ["sent", "ping"]


def test_blank_env_values_fall_back_to_defaults(monkeypatch):
    monkeypatch.setenv("CALIBRATION_MODE", "")
    monkeypatch.setenv("SESSION_TTL_S", "")
    s = make_settings()
    assert s.calibration_mode is False and s.session_ttl_s == 15 * 60


def test_session_shape(client):
    s = new_session(client)
    assert set(s) == {"session_id", "nonce", "plan", "traps"}
    assert sorted(p["test"] for p in s["plan"]) == ["hand_over_face", "light_move", "mirror_hand", "pursuit"]
    assert 2 <= len(s["traps"]) <= 3
    for t in s["traps"]:
        assert None not in t.values()          # absent fields are omitted, not null
        assert "canary" not in t                # the canary is only inside the text
        if t["type"] == "ghost_field":
            assert t["label"]
    pursuit = next(p for p in s["plan"] if p["test"] == "pursuit")
    assert pursuit["params"] == {"duration_ms": 10000}   # the path seed never leaves the server


def server_canaries(store, s):
    return {t["canary"] for t in store.get_session(s["session_id"]).traps if t.get("canary")}


def test_each_session_is_unique(client, store):
    from sessions import pursuit_seed
    a, b = new_session(client), new_session(client)
    assert a["session_id"] != b["session_id"] and a["nonce"] != b["nonce"]
    assert server_canaries(store, a) and not server_canaries(store, a) & server_canaries(store, b)
    seeds = [pursuit_seed(store.get_session(x["session_id"])) for x in (a, b)]
    assert all(isinstance(v, int) and v > 0 for v in seeds) and seeds[0] != seeds[1]
    for t in a["traps"]:                       # the canary is still in the visible trap text
        if t["type"] == "reference_code":
            assert any(c in t["text"] for c in server_canaries(store, a))


def test_human_passes(client):
    out = play(client, new_session(client), HUMAN, HUMAN_PASSIVE)
    assert out["decision"] == "pass" and out["humanness"] > 0.9
    assert set(out["families"]) == {"motor", "physical", "behaviour", "env", "trap"}
    assert out["reasons"]


def test_bot_fails(client):
    out = play(client, new_session(client), BOT, BOT_PASSIVE)
    assert out["humanness"] < 0.6 and out["decision"] == "escalate"


def test_canary_typed_into_reference(client, store):
    s = new_session(client)
    canary = next(iter(server_canaries(store, s)))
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
    store.mark_passkey(old["session_id"], "cred-1", signed_in=True)
    play(client, old, HUMAN, HUMAN_PASSIVE)

    s = new_session(client, credential_id="cred-1")
    assert len(s["plan"]) == 2
    out = play(client, s, HUMAN, HUMAN_PASSIVE)
    assert out["decision"] == "step_up"         # claimed credential, never proven in this session

    unknown = new_session(client, credential_id="nobody")
    assert len(unknown["plan"]) == 4


def test_empty_features_route_to_fallback(client):
    s = new_session(client)
    out = play(client, s, {"pursuit": HUMAN["pursuit"], "light_move": {}, "hand_over_face": {},
                           "mirror_hand": {}}, HUMAN_PASSIVE)
    assert out["decision"] == "step_up"


def test_null_feature_value_is_accepted_and_routes_to_fallback(client):
    # Untraceable Mirror Hand window: the client posts learning_rate: null (JSON null, not a 422).
    untraced = {**HUMAN["mirror_hand"], "learning_rate": None}
    out = play(client, new_session(client), {**HUMAN, "mirror_hand": untraced}, HUMAN_PASSIVE)
    assert out["decision"] == "step_up"
    assert any(r.startswith("Tests not completed (Mirror Hand)") for r in out["reasons"])


def test_nan_and_infinity_rejected(client):
    # Raw JSON: browsers can't send NaN, but a hand-made client can, and Postgres jsonb would choke on it.
    s = new_session(client)
    url, n = f"/sessions/{s['session_id']}", s["nonce"]
    post = lambda path, raw: client.post(f"{url}/{path}", content=raw, headers={"Content-Type": "application/json"})
    assert post("results", '{"nonce": "%s", "test": "mirror_hand", "client_duration_ms": 1, '
                           '"features": {"learning_rate": 0.3, "aftereffect": NaN}}' % n).status_code == 422
    assert post("results", '{"nonce": "%s", "test": "pursuit", "client_duration_ms": Infinity, '
                           '"features": {"lag_ms": 180}}' % n).status_code == 422
    assert post("signals", '{"nonce": "%s", "passive": {"x": [1.0, -Infinity]}}' % n).status_code == 422
    assert post("signals", '{"nonce": "%s", "passive": {"x": [1.0, 2.0]}}' % n).status_code == 200


def test_signals_merge_and_flags_stick(client, store):
    s = new_session(client)
    url, nonce = f"/sessions/{s['session_id']}/signals", s["nonce"]
    client.post(url, json={"nonce": nonce, "passive": {"webdriver": True, "mouse_event_rate": 5}})
    client.post(url, json={"nonce": nonce, "passive": {"webdriver": False, "teleport_ratio": 0.0}})
    passive = store.get_session(s["session_id"]).passive
    assert passive == {"webdriver": True, "mouse_event_rate": 5, "teleport_ratio": 0.0}


def test_cors_preflight_from_client(client):
    r = client.options("/sessions", headers={"Origin": "http://localhost:3000",
                                             "Access-Control-Request-Method": "POST"})
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == "http://localhost:3000"
    other = client.options("/sessions", headers={"Origin": "https://evil.example",
                                                 "Access-Control-Request-Method": "POST"})
    assert "access-control-allow-origin" not in other.headers


def test_trap_and_flag_merging_edge_cases(client, store):
    s = new_session(client)
    url, nonce, sid = f"/sessions/{s['session_id']}/signals", s["nonce"], s["session_id"]
    client.post(url, json={"nonce": nonce, "passive": {"webdriver": "false", "mouse_event_rate": 60},
                           "trap_fields": {"decoy_skip": 1, "ghost_field": "abc"}})
    client.post(url, json={"nonce": nonce, "passive": {"webdriver": True, "mouse_event_rate": 3},
                           "trap_fields": {"decoy_skip": 0, "ghost_field": ""}})
    rec = store.get_session(sid)
    assert rec.passive == {"webdriver": True, "mouse_event_rate": 3}      # real true wins; numbers update
    assert rec.trap_fields == {"decoy_skip": 1, "ghost_field": "abc"}     # tripped traps never erased


def test_no_results_after_finish_even_in_a_race(client, store):
    s = new_session(client)
    store.finish(s["session_id"], {"humanness": 0.5, "decision": "step_up", "families": {}, "reasons": []})
    assert store.add_result(s["session_id"], "pursuit", HUMAN["pursuit"], 1) is False


def test_device_field_plans_only_runnable_tests_and_a_human_can_pass(client):
    phone = new_session(client, device="phone")
    assert sorted(p["test"] for p in phone["plan"]) == ["light_move", "pursuit"]
    assert play(client, phone, HUMAN, HUMAN_PASSIVE)["decision"] == "pass"
    laptop = new_session(client, device="laptop")
    assert sorted(p["test"] for p in laptop["plan"]) == ["hand_over_face", "mirror_hand", "pursuit"]
    assert play(client, laptop, HUMAN, HUMAN_PASSIVE)["decision"] == "pass"
    assert client.post("/sessions", json={"trigger": "login", "risk": "low", "device": "tablet"}).status_code == 422


def test_nickname(client):
    play(client, new_session(client, nickname="  Ana ​  B. "), HUMAN, HUMAN_PASSIVE)
    assert client.get("/leaderboard").json()[0]["nickname"] == "Ana B."
    for bad in ("", "   ", "x" * 25):
        r = client.post("/sessions", json={"trigger": "login", "risk": "low", "nickname": bad})
        assert r.status_code == 422, bad


def test_returning_phone_user_is_not_asked_for_a_pointless_passkey(client, store):
    store.add_device(DeviceRecord(credential_id="phone-1", public_key=b"k", sign_count=0, user_handle="u"))
    old = new_session(client, device="phone")
    store.mark_passkey(old["session_id"], "phone-1", signed_in=True)
    play(client, old, HUMAN, HUMAN_PASSIVE)
    s = new_session(client, device="phone", credential_id="phone-1")
    assert len(s["plan"]) == 2                       # the phone plan can't get shorter
    assert play(client, s, HUMAN, HUMAN_PASSIVE)["decision"] == "pass"
    lap = new_session(client, device="laptop", credential_id="phone-1")
    assert len(lap["plan"]) == 2                     # laptop plan shortened from 3 → passkey needed
    assert play(client, lap, HUMAN, HUMAN_PASSIVE)["decision"] == "step_up"


def test_nickname_keeps_words_apart():
    from models import CreateSessionRequest
    for raw in ("Ana B", "Ana	B", "Ana ​ B"):
        assert CreateSessionRequest(trigger="login", risk="low", nickname=raw).nickname == "Ana B"
