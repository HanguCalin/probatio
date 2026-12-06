import csv
import json
import random

import pytest

import calibrate
from models import TEST_NAMES, TrapConfig
from scoring import WEIGHTS, ScoreInput, WeightsError, load_weights, score
from seed import seed
from store import SessionRecord, utcnow
from tests.examples import BOT, BOT_PASSIVE, HUMAN, HUMAN_PASSIVE
from tests.weights import RAW, weights_with


def human_input(**kw):
    return ScoreInput(risk="low", planned_tests=list(TEST_NAMES), results=HUMAN, passive=HUMAN_PASSIVE,
                      trap_fields={}, traps=[], **kw)


# --- weights file ------------------------------------------------------------------------------

def test_committed_weights_file_is_what_the_server_uses():
    # Only the shape is pinned here: calibration changes the numbers, test_scoring.py guards the outcomes.
    w = load_weights()
    assert w == WEIGHTS and len(w.id) == 8


def test_weights_id_changes_with_the_numbers_not_the_help_text():
    assert weights_with(lambda d: d.update(_help="edited")).id == WEIGHTS.id
    assert weights_with(lambda d: d["decision"].update(low_risk_pass=0.75)).id != WEIGHTS.id


@pytest.mark.parametrize("change, message", [
    (lambda d: d["tests"]["pursuit"].pop("lag_ms"), "lag_ms"),                             # missing feature
    (lambda d: d["tests"]["pursuit"].update(lag=d["tests"]["pursuit"]["lag_ms"]), "lag"),  # unknown feature
    (lambda d: d["passive"].pop("env"), "passive"),
    (lambda d: d["tests"]["pursuit"]["lag_ms"].update(hi=d["tests"]["pursuit"]["lag_ms"]["lo"] - 1), "lo < hi"),
    (lambda d: d["tests"]["pursuit"]["lag_ms"].update(good=-0.8), "good must be"),
    (lambda d: d["tests"]["pursuit"]["lag_ms"].update(bad=True), "bad"),                  # bool is not a number
    (lambda d: d["tests"]["pursuit"]["lag_ms"].update(bad=float("nan")), "bad"),
    (lambda d: d["tests"]["pursuit"]["overshoot"].update(hi=1), "min needs lo"),
    (lambda d: d["tests"]["hand_over_face"]["gesture_ok"].update(lo=1), "takes no lo/hi"),
    (lambda d: d["tests"]["pursuit"]["lag_ms"].update(kind="between"), "kind"),
    (lambda d: d["tests"]["pursuit"]["lag_ms"].update(Good=1), "Good"),                   # typo in a key
    (lambda d: d["decision"].update(low_risk_pass=0.95), "escalate_below < low_risk_pass"),
    (lambda d: d["traps"].update(format_rule=0.5), "<= 0"),
    (lambda d: d["traps"].pop("canary"), "traps must be"),
    (lambda d: d.update(limits={"clip": 50}), "limits"),                                  # caps are not calibration
    (lambda d: d["tests"]["hand_over_face"].update(landmark_glitch={"kind": "min", "lo": 0.5, "good": 0, "bad": -1}),
     "boolean"),                                                                          # kind must fit the type
    (lambda d: d["tests"]["pursuit"].update(lag_ms={"kind": "bad_if_true", "good": 0, "bad": -1}), "number"),
])
def test_bad_weights_are_rejected_with_a_readable_error(change, message):
    with pytest.raises(WeightsError, match=message):
        weights_with(change)


def test_unreadable_weights_file(tmp_path):
    bad = tmp_path / "w.json"
    bad.write_text("{not json", encoding="utf-8")
    with pytest.raises(WeightsError, match="cannot read"):
        load_weights(bad)
    with pytest.raises(WeightsError, match="cannot read"):
        load_weights(tmp_path / "missing.json")


def test_candidate_weights_change_the_decision():
    assert score(human_input()).decision == "pass"
    strict = weights_with(lambda d: d["decision"].update(low_risk_pass=0.99, high_risk_pass=0.99))
    out = score(human_input(), strict)
    assert out.decision == "step_up" and out.weights_id == strict.id
    # A rule threshold moves too: a 182 ms pursuit lag is no longer "human" if the range starts at 200.
    narrow = weights_with(lambda d: d["tests"]["pursuit"]["lag_ms"].update(lo=200))
    assert any("Pursuit lag 182 ms (not a human reaction lag)" in r for r in score(human_input(), narrow).reasons)


def test_every_signal_is_named_and_kept():
    out = score(ScoreInput(risk="low", planned_tests=list(TEST_NAMES), results=BOT, passive=BOT_PASSIVE,
                           trap_fields={}, traps=[]))
    sources = {s.source for s in out.signals}
    assert set(TEST_NAMES) <= sources and {"webdriver", "botd_bot", "teleport_ratio"} <= sources
    stored = out.stored()
    assert stored["weights"] == WEIGHTS.id
    assert {"source": "webdriver", "family": "env", "score": -2.0} in stored["signals"]


def test_trap_signals_reach_the_csv_columns():
    canary = TrapConfig(id="ref_code", type="reference_code", text="… RX-7Q4K", canary="RX-7Q4K", placement=["hidden_dom"])
    ghost = TrapConfig(id="ghost_field", type="ghost_field", label="Confirm reference", placement=["hidden_dom"])
    rec = SessionRecord(id="s1", nonce="n", trigger="payment", risk="low", nickname="x",
                        plan=[{"test": t} for t in TEST_NAMES], traps=[canary.model_dump(), ghost.model_dump()],
                        results=HUMAN, passive=HUMAN_PASSIVE,
                        trap_fields={"ghost_field": "1", "ref-input": "RX-7Q4K"}, finished_at=utcnow(),
                        decision={"humanness": 0.5, "decision": "step_up", "families": {}, "reasons": []})
    row = calibrate.rescore([rec], WEIGHTS)[0]
    assert row["sig_trap_canary"] == -2.0 and row["sig_trap_ghost_field"] == -1.5 and row["family_trap"] == -2.0
    assert row["stored_weights"] == ""   # a decision stored before migration 003 has no weights id
    assert set(row) <= set(calibrate.columns())


# --- server stores the evidence ----------------------------------------------------------------

def test_finish_stores_signals_and_weights_but_does_not_send_them(client, store):
    from tests.test_api import new_session, play
    s = new_session(client)
    body = play(client, s, HUMAN, HUMAN_PASSIVE)
    # contracts §1 plus the optional signed verdict (attestation_token); signals and weights are never sent
    assert set(body) == {"humanness", "decision", "families", "reasons", "attestation_token"}
    stored = store.get_session(s["session_id"]).decision
    assert stored["weights"] == WEIGHTS.id
    assert {sig["source"] for sig in stored["signals"]} >= set(TEST_NAMES)


def test_finished_sessions_lists_only_finished_ones_oldest_first(client, store):
    from tests.test_api import new_session, play
    first = play(client, new_session(client), HUMAN, HUMAN_PASSIVE)
    new_session(client)  # open, not finished
    last = new_session(client)
    play(client, last, BOT, BOT_PASSIVE)
    done = store.finished_sessions()
    assert len(done) == 2 and done[-1].id == last["session_id"] and done[0].decision["humanness"] == first["humanness"]
    assert [r.id for r in store.finished_sessions(1)] == [last["session_id"]]
    done[0].results["pursuit"]["lag_ms"] = 0  # a deep copy: the store is not changed
    assert store.finished_sessions()[0].results["pursuit"]["lag_ms"] == HUMAN["pursuit"]["lag_ms"]
    assert len(store.finished_sessions(0)) == 2   # 0 = no limit, as on Postgres


# --- calibrate.py ------------------------------------------------------------------------------

def test_rescore_report_and_csv(calib_client, store, tmp_path):
    seed(calib_client, 8, random.Random(3))
    rows = calibrate.rescore(store.finished_sessions(), WEIGHTS)
    assert len(rows) == 8
    assert all(r["decision"] == r["stored_decision"] and r["weights"] == r["stored_weights"] for r in rows)
    human = next(r for r in rows if r["actor"] == "human")
    assert human["sig_pursuit"] > 0 and human["pursuit.lag_ms"] is not None and human["passive.webdriver"] is False

    text = calibrate.report(rows, WEIGHTS)
    assert "8 finished sessions, 0 decisions differ" in text
    for actor in ("human", "smart_bot", "browser_use", "replay"):
        assert actor in text
    assert "Bots that passed: 2" in text           # the seeded replay bot passes at low risk: a calibration question

    out = tmp_path / "sessions.csv"
    calibrate.write_csv(rows, out)
    with open(out, newline="", encoding="utf-8") as f:
        read = list(csv.DictReader(f))
    assert len(read) == 8 and list(read[0]) == calibrate.columns()


def test_report_shows_what_a_candidate_changes(calib_client, store):
    seed(calib_client, 4, random.Random(5))
    strict = weights_with(lambda d: d["decision"].update(low_risk_pass=0.99, high_risk_pass=0.99))
    text = calibrate.report(calibrate.rescore(store.finished_sessions(), strict), strict)
    assert f"Weights {strict.id}" in text and "decisions differ" in text and "Bots that passed: 0" in text


def test_report_with_no_sessions():
    assert "No finished sessions" in calibrate.report([], WEIGHTS)


def test_cli_checks_arguments_and_weights(tmp_path, capsys):
    with pytest.raises(SystemExit):
        calibrate.main(["export"])
    bad = tmp_path / "w.json"
    bad.write_text(json.dumps({**RAW, "limits": {"clip": 2}}), encoding="utf-8")
    assert calibrate.main(["report", "--weights", str(bad)]) == 2
    assert "invalid scoring weights" in capsys.readouterr().err
