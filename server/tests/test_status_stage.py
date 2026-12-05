"""GET /sessions/{id} (status poll) and GET /stage (projector data): contracts/README.md §1."""

import uuid
from datetime import timedelta

from tests.examples import BOT, BOT_PASSIVE, HUMAN, HUMAN_PASSIVE
from tests.test_api import new_session, play


def status(client, s, nonce=None):
    return client.get(f"/sessions/{s['session_id']}", params={"nonce": nonce or s["nonce"]})


def age(store, s, hours=1):
    store._sessions[s["session_id"]].created_at -= timedelta(hours=hours)


# --- GET /sessions/{id} ---------------------------------------------------------

def test_status_open_then_finished(client):
    s = new_session(client)
    r = status(client, s)
    assert r.status_code == 200 and r.json() == {"status": "open"}      # no humanness/decision keys while open
    out = play(client, s, HUMAN, HUMAN_PASSIVE)
    assert status(client, s).json() == {"status": "finished", "humanness": out["humanness"],
                                        "decision": out["decision"]}


def test_status_and_stage_show_the_latest_finish(calib_client, store):
    # High risk without a passkey → step_up; after a passkey sign-in, a second /finish → pass.
    s = new_session(calib_client, risk="high", actor="human", nickname="step-up")
    first = play(calib_client, s, HUMAN, HUMAN_PASSIVE)
    assert first["decision"] == "step_up"
    assert status(calib_client, s).json()["decision"] == "step_up"
    store.mark_passkey(s["session_id"], "cred-1", signed_in=True)          # what /passkeys/auth/verify records
    second = calib_client.post(f"/sessions/{s['session_id']}/finish", json={"nonce": s["nonce"]}).json()
    assert second["decision"] == "pass"
    assert status(calib_client, s).json() == {"status": "finished", "humanness": second["humanness"],
                                              "decision": "pass"}
    [entry] = calib_client.get("/stage").json()["sessions"]
    assert (entry["decision"], entry["humanness"]) == ("pass", second["humanness"])


def test_status_reports_expiry_instead_of_410(client, store):
    s = new_session(client)
    age(store, s)
    r = status(client, s)
    assert r.status_code == 200 and r.json() == {"status": "expired"}
    # every other session route still answers 410
    assert client.post(f"/sessions/{s['session_id']}/finish", json={"nonce": s["nonce"]}).status_code == 410


def test_status_finished_wins_over_expired(client, store):
    s = new_session(client)
    out = play(client, s, BOT, BOT_PASSIVE)
    age(store, s)
    assert status(client, s).json() == {"status": "finished", "humanness": out["humanness"],
                                        "decision": out["decision"]}


def test_status_errors(client, store):
    s = new_session(client)
    assert status(client, s, nonce="wrong").status_code == 403
    age(store, s)
    assert status(client, s, nonce="wrong").status_code == 403    # expiry never skips the nonce check
    assert client.get(f"/sessions/{uuid.uuid4()}", params={"nonce": "x"}).status_code == 404
    assert client.get("/sessions/not-a-uuid", params={"nonce": "x"}).status_code == 404
    assert client.get(f"/sessions/{s['session_id']}").status_code == 422   # nonce is required


# --- GET /stage -----------------------------------------------------------------

def test_stage_lists_finished_labelled_sessions_newest_first(calib_client):
    first = play(calib_client, new_session(calib_client, actor="human", nickname="first"), HUMAN, HUMAN_PASSIVE)
    play(calib_client, new_session(calib_client, nickname="unlabelled"), HUMAN, HUMAN_PASSIVE)
    new_session(calib_client, actor="replay", nickname="unfinished")
    last = play(calib_client, new_session(calib_client, actor="smart_bot", nickname="last"), BOT, BOT_PASSIVE)

    r = calib_client.get("/stage")
    assert r.status_code == 200
    sessions = r.json()["sessions"]
    assert [e["nickname"] for e in sessions] == ["last", "first"]
    assert sessions[0] == {"nickname": "last", "actor": "smart_bot", "humanness": last["humanness"],
                           "decision": last["decision"], "families": last["families"]}
    assert sessions[1]["families"] == first["families"]
    assert [e["nickname"] for e in calib_client.get("/stage", params={"limit": 1}).json()["sessions"]] == ["last"]


def test_stage_is_empty_outside_calibration_mode(client):
    play(client, new_session(client, actor="human"), HUMAN, HUMAN_PASSIVE)    # actor ignored: not stored
    assert client.get("/stage").json() == {"sessions": []}


def test_stage_limit_bounds(client):
    assert client.get("/stage", params={"limit": 0}).status_code == 422
    assert client.get("/stage", params={"limit": 1001}).status_code == 422
    assert client.get("/stage", params={"limit": 1000}).status_code == 200
