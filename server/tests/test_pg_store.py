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
    assert migrate(url) == ["001_init.sql", "002_passkey_signed_in.sql"]
    assert migrate(url) == []          # second run is a no-op
    yield url
    srv.cleanup()


@pytest.fixture
def pg_client(pg_url):
    from pg_store import PgStore
    store = PgStore(pg_url)
    with TestClient(create_app(make_settings(calibration_mode=True), store)) as c:
        yield c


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
