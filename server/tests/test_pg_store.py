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
    assert migrate(url) == ["001_init.sql"]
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
