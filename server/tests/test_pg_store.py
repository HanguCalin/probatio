"""Same API flows against real Postgres (embedded via pgserver), so the Neon switch is just a connection string."""

import pytest
from fastapi.testclient import TestClient

from main import create_app
from migrate import migrate
from tests.authenticator import SoftAuthenticator
from tests.conftest import make_settings
from tests.examples import BOT, BOT_PASSIVE, HUMAN, HUMAN_PASSIVE
from tests.test_api import new_session, play
from tests.test_passkeys import ceremony

pgserver = pytest.importorskip("pgserver")
pytestmark = pytest.mark.pg


@pytest.fixture(scope="module")
def pg_url(tmp_path_factory):
    srv = pgserver.get_server(str(tmp_path_factory.mktemp("pg")), cleanup_mode="stop")
    url = srv.get_uri()
    assert migrate(url) == ["001_init.sql", "002_passkey_signed_in.sql", "003_decision_signals.sql",
                            "004_pursuit_started.sql"]
    assert migrate(url) == []          # second run is a no-op
    yield url
    srv.cleanup()


@pytest.fixture
def pg_client(pg_url):
    from pg_store import PgStore
    store = PgStore(pg_url)
    with TestClient(create_app(make_settings(calibration_mode=True), store)) as c:
        yield c


def test_health_pings_postgres(pg_url, pg_client, caplog):
    from pg_store import PgStore
    assert pg_client.get("/health").json() == {"ok": True}
    assert "database ping failed" not in caplog.text
    store = PgStore(pg_url)
    try:
        store.ping()
    finally:
        store.close()


def test_full_flow_on_postgres(pg_client):
    human = play(pg_client, new_session(pg_client, actor="human"), HUMAN, HUMAN_PASSIVE)
    bot = play(pg_client, new_session(pg_client, actor="smart_bot"), BOT, BOT_PASSIVE)
    assert human["decision"] == "pass" and bot["decision"] == "escalate"
    board = pg_client.get("/leaderboard").json()
    assert board[0]["humanness"] >= board[-1]["humanness"]
    assert {"human", "smart_bot"} <= {e["actor"] for e in board}


def test_constraints_and_idempotency_on_postgres(pg_client):
    s = new_session(pg_client)
    body = {"nonce": s["nonce"], "test": "pursuit", "features": HUMAN["pursuit"], "client_duration_ms": 1}
    assert pg_client.post(f"/sessions/{s['session_id']}/results", json=body).status_code == 200
    assert pg_client.post(f"/sessions/{s['session_id']}/results", json=body).status_code == 409
    first = pg_client.post(f"/sessions/{s['session_id']}/finish", json={"nonce": s["nonce"]}).json()
    again = pg_client.post(f"/sessions/{s['session_id']}/finish", json={"nonce": s["nonce"]}).json()
    assert first == again


def test_passkeys_on_postgres(pg_client):
    auth = SoftAuthenticator()
    first = new_session(pg_client)
    assert ceremony(pg_client, first, "register", auth).status_code == 200
    assert play(pg_client, first, HUMAN, HUMAN_PASSIVE)["decision"] == "pass"
    s = new_session(pg_client, credential_id=auth.credential_id)
    assert len(s["plan"]) == 2
    assert ceremony(pg_client, s, "auth", auth).status_code == 200
    assert play(pg_client, s, HUMAN, HUMAN_PASSIVE)["decision"] == "pass"


def test_step_up_after_finish_and_merging_on_postgres(pg_client):
    store = pg_client.app.state.store
    auth = SoftAuthenticator()
    assert ceremony(pg_client, new_session(pg_client), "register", auth).status_code == 200

    s = pg_client.post("/sessions", json={"trigger": "payment", "risk": "high"}).json()
    sid, nonce = s["session_id"], s["nonce"]
    pg_client.post(f"/sessions/{sid}/signals", json={"nonce": nonce, "passive": {"webdriver": True},
                                                     "trap_fields": {"ghost_field": "x"}})
    pg_client.post(f"/sessions/{sid}/signals", json={"nonce": nonce, "passive": {"webdriver": False},
                                                     "trap_fields": {"ghost_field": ""}})
    rec = store.get_session(sid)
    assert rec.passive["webdriver"] is True and rec.trap_fields["ghost_field"] == "x"

    s2 = pg_client.post("/sessions", json={"trigger": "payment", "risk": "high"}).json()
    assert play(pg_client, s2, HUMAN, HUMAN_PASSIVE)["decision"] == "step_up"
    assert ceremony(pg_client, s2, "auth", auth).status_code == 200
    again = pg_client.post(f"/sessions/{s2['session_id']}/finish", json={"nonce": s2["nonce"]}).json()
    assert again["decision"] == "pass"
    assert store.get_session(s2["session_id"]).decision["decision"] == "pass"


def test_same_session_sign_in_on_postgres(pg_client):
    auth = SoftAuthenticator()
    s = pg_client.post("/sessions", json={"trigger": "agent", "risk": "high"}).json()
    assert ceremony(pg_client, s, "register", auth).status_code == 200
    assert ceremony(pg_client, s, "auth", auth).status_code == 200
    assert play(pg_client, s, HUMAN, HUMAN_PASSIVE)["decision"] == "step_up"


def test_finished_sessions_and_stored_signals_on_postgres(pg_client):
    import calibrate
    from scoring import WEIGHTS
    store = pg_client.app.state.store
    s = new_session(pg_client, actor="human")
    play(pg_client, s, HUMAN, HUMAN_PASSIVE)
    open_one = new_session(pg_client)
    done = store.finished_sessions()
    assert s["session_id"] in {r.id for r in done} and open_one["session_id"] not in {r.id for r in done}
    rec = next(r for r in done if r.id == s["session_id"])
    assert rec.results["pursuit"] == HUMAN["pursuit"] and rec.decision["weights"] == WEIGHTS.id
    assert {sig["source"] for sig in rec.decision["signals"]} >= {"pursuit", "mouse_event_rate"}
    assert [r.id for r in store.finished_sessions(1)] == [done[-1].id]
    rows = calibrate.rescore(done, WEIGHTS)
    assert all(r["decision"] == r["stored_decision"] for r in rows)


def test_calibrate_cli_on_postgres(pg_client, pg_url, tmp_path, capsys):
    import calibrate
    play(pg_client, new_session(pg_client, actor="smart_bot"), BOT, BOT_PASSIVE)
    assert calibrate.main(["report", "--db", pg_url]) == 0
    assert "0 decisions differ" in capsys.readouterr().out
    out = tmp_path / "s.csv"
    assert calibrate.main(["export", str(out), "--db", pg_url, "--limit", "2"]) == 0
    assert len(out.read_text(encoding="utf-8").splitlines()) == 3


def test_status_and_stage_on_postgres(pg_client, pg_url):
    import psycopg
    a = new_session(pg_client, actor="human", nickname="pg-stage-a")
    assert pg_client.get(f"/sessions/{a['session_id']}", params={"nonce": a["nonce"]}).json() == {
        "status": "open", "plan": a["plan"], "traps": a["traps"]}     # what the phone joins with (contracts §6)
    out_a = play(pg_client, a, HUMAN, HUMAN_PASSIVE)
    play(pg_client, new_session(pg_client, nickname="pg-stage-unlabelled"), HUMAN, HUMAN_PASSIVE)
    out_b = play(pg_client, new_session(pg_client, actor="replay", nickname="pg-stage-b"), BOT, BOT_PASSIVE)
    open_one = new_session(pg_client, actor="human", nickname="pg-stage-open")

    with psycopg.connect(pg_url, autocommit=True) as conn:   # age two sessions past the 15 minutes
        conn.execute("UPDATE sessions SET created_at = created_at - interval '1 hour' WHERE id = ANY(%s::uuid[])",
                     ([a["session_id"], open_one["session_id"]],))
    st = lambda s: pg_client.get(f"/sessions/{s['session_id']}", params={"nonce": s["nonce"]}).json()
    assert st(a) == {"status": "finished", "humanness": out_a["humanness"], "decision": out_a["decision"]}
    assert st(open_one) == {"status": "expired"}

    sessions = pg_client.get("/stage").json()["sessions"]
    names = [e["nickname"] for e in sessions]
    assert "pg-stage-unlabelled" not in names and "pg-stage-open" not in names
    assert names.index("pg-stage-b") < names.index("pg-stage-a")          # newest first
    b = sessions[names.index("pg-stage-b")]
    assert b == {"nickname": "pg-stage-b", "actor": "replay", "humanness": out_b["humanness"],
                 "decision": out_b["decision"], "families": out_b["families"]}
    assert [e["nickname"] for e in pg_client.get("/stage", params={"limit": 1}).json()["sessions"]] == ["pg-stage-b"]


def test_status_and_stage_show_the_latest_finish_on_postgres(pg_client, pg_url):
    import psycopg
    s = new_session(pg_client, risk="high", actor="human", nickname="pg-step-up")
    assert play(pg_client, s, HUMAN, HUMAN_PASSIVE)["decision"] == "step_up"
    with psycopg.connect(pg_url, autocommit=True) as conn:   # what /passkeys/auth/verify records
        conn.execute("UPDATE sessions SET passkey_signed_in = true WHERE id = %s", (s["session_id"],))
    second = pg_client.post(f"/sessions/{s['session_id']}/finish", json={"nonce": s["nonce"]}).json()
    assert second["decision"] == "pass"
    assert pg_client.get(f"/sessions/{s['session_id']}", params={"nonce": s["nonce"]}).json() == {
        "status": "finished", "humanness": second["humanness"], "decision": "pass"}
    [entry] = [e for e in pg_client.get("/stage").json()["sessions"] if e["nickname"] == "pg-step-up"]
    assert (entry["decision"], entry["humanness"]) == ("pass", second["humanness"])


def test_pursuit_claim_on_postgres(pg_url, pg_client, monkeypatch):
    import challenges
    from pg_store import PgStore
    from tests.test_challenges import read_stream, refused, url

    async def no_wait(_deadline: float) -> None:
        return None
    monkeypatch.setattr(challenges, "_sleep_until", no_wait)

    s = new_session(pg_client)
    with pg_client.websocket_connect(url(s)) as ws:
        frames, end = read_stream(ws)
    assert len(frames) == end["frames"] == 300
    assert refused(pg_client, url(s))                         # the claim is in the database, not in memory

    store = PgStore(pg_url)                                  # a fresh store (= a restarted server) agrees
    try:
        assert store.get_session(s["session_id"]).pursuit_started_at is not None
        assert store.claim_pursuit(s["session_id"]) is False
        t = new_session(pg_client)
        assert store.claim_pursuit(t["session_id"]) is True and store.claim_pursuit(t["session_id"]) is False
        posted = new_session(pg_client)
        assert pg_client.post(f"/sessions/{posted['session_id']}/results", json={
            "nonce": posted["nonce"], "test": "pursuit", "features": HUMAN["pursuit"],
            "client_duration_ms": 1}).status_code == 200
        assert store.claim_pursuit(posted["session_id"]) is False
    finally:
        store.close()
