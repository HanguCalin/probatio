import pytest

from models import TEST_NAMES, TrapConfig
from scoring import ScoreInput, family_scores, is_complete, passive_signals, score, signal_for_test
from tests.examples import AGENT_PASSIVE, BOT, BOT_PASSIVE, HUMAN, HUMAN_PASSIVE

ALL = list(TEST_NAMES)
CANARY_TRAP = TrapConfig(id="ref_code", type="reference_code", text="… start with RX-7Q4K", canary="RX-7Q4K",
                   placement=["faint_pixels", "hidden_dom"])
GHOST = TrapConfig(id="ghost_field", type="ghost_field", label="Confirm reference", placement=["hidden_dom"])


def run(results, passive, risk="low", trap_fields=None, **kw):
    return score(ScoreInput(risk=risk, planned_tests=ALL, results=results, passive=passive,
                            trap_fields=trap_fields or {}, traps=[CANARY_TRAP, GHOST], **kw))


def test_human_like_scores_over_90():
    out = run(HUMAN, HUMAN_PASSIVE)
    assert out.humanness > 0.90
    assert out.decision == "pass"


def test_bot_like_scores_under_60():
    out = run(BOT, BOT_PASSIVE)
    assert out.humanness < 0.60
    assert out.decision == "escalate"


def test_agent_that_skips_live_tests_never_gets_an_easy_pass():
    out = run({}, AGENT_PASSIVE)
    assert out.humanness < 0.60
    assert out.decision in ("step_up", "escalate")


def test_declined_tests_route_to_fallback_floor_even_with_a_good_score():
    partial = {k: HUMAN[k] for k in ("pursuit", "light_move")}
    out = run(partial, HUMAN_PASSIVE)
    assert out.humanness >= 0.70
    assert out.decision == "step_up"
    assert any("fallback" in r for r in out.reasons)


def test_each_test_signal_is_clipped():
    for t in ALL:
        assert -2 <= signal_for_test(t, HUMAN[t]).score <= 2
        assert -2 <= signal_for_test(t, BOT[t]).score <= 2


def test_no_stacking_within_a_family():
    # webdriver (-2) + botd (-2) + software renderer (-0.75) are correlated: env must stay at -2, not -4.75
    fams = family_scores(passive_signals(BOT_PASSIVE))
    assert fams["env"] == -2.0
    # Two good motor tests don't add up either: the family keeps the strongest one.
    pursuit, mirror = signal_for_test("pursuit", HUMAN["pursuit"]), signal_for_test("mirror_hand", HUMAN["mirror_hand"])
    assert pursuit.score > 0 and mirror.score > 0 and pursuit.score + mirror.score > 2
    fams = family_scores([pursuit, mirror])
    assert fams["motor"] == max(pursuit.score, mirror.score) < 2.0


def test_client_total_capped_at_plus_3():
    out = run(HUMAN, HUMAN_PASSIVE)
    assert sum(out.families.values()) > 3
    assert out.logit == 3.0


def test_returning_device_prior_needs_its_passkey():
    without = run(HUMAN, HUMAN_PASSIVE)
    with_prior = run(HUMAN, HUMAN_PASSIVE, passkey_signed_in=True, returning_verified=True)
    assert with_prior.logit == without.logit + 1


def test_shortened_plan_without_passkey_steps_up():
    out = score(ScoreInput(risk="low", planned_tests=["pursuit", "mirror_hand"],
                           results={k: HUMAN[k] for k in ("pursuit", "mirror_hand")}, passive=HUMAN_PASSIVE,
                           trap_fields={}, traps=[], requires_passkey=True))
    assert out.decision == "step_up"


def test_high_risk_needs_passkey_to_pass():
    assert run(HUMAN, HUMAN_PASSIVE, risk="high").decision == "step_up"
    assert run(HUMAN, HUMAN_PASSIVE, risk="high", passkey_signed_in=True).decision == "pass"


def test_canary_anywhere_gives_trap_minus_2_and_step_up():
    out = run(HUMAN, HUMAN_PASSIVE, trap_fields={"ref-input": "Invoice rx7q4k 2026"})
    assert out.families["trap"] == -2.0
    assert out.decision == "step_up"


def test_canary_hidden_in_features_is_also_caught():
    results = {**HUMAN, "pursuit": {**HUMAN["pursuit"], "note": "RX-7Q4K"}}
    assert run(results, HUMAN_PASSIVE).families["trap"] == -2.0


def test_ghost_field_filled_lowers_trap_family():
    out = run(HUMAN, HUMAN_PASSIVE, trap_fields={"ghost_field": "12345"})
    assert out.families["trap"] == -1.5
    assert run(HUMAN, HUMAN_PASSIVE, trap_fields={"ghost_field": ""}).families["trap"] == 0


def test_trap_family_can_only_lower():
    assert run(HUMAN, HUMAN_PASSIVE).families["trap"] == 0


def test_garbage_feature_values_earn_nothing():
    junk = {t: {k: "lots" for k in HUMAN[t]} for t in ALL}
    out = run(junk, {})
    assert all(v == 0 for v in out.families.values())
    assert out.humanness == 0.5


def test_reasons_are_explainable_strings():
    out = run(HUMAN, HUMAN_PASSIVE)
    assert out.reasons and all(isinstance(r, str) for r in out.reasons)
    assert any("Pursuit lag 182 ms" in r for r in out.reasons)


def test_empty_or_partial_features_count_as_skipped():
    # Downgrade attack: post {} for the tests you can't fake instead of skipping them.
    results = {"pursuit": HUMAN["pursuit"], "light_move": {}, "hand_over_face": {"gesture_ok": True},
               "mirror_hand": {"learning_rate": "fast", "aftereffect": 0.2}}
    out = run(results, HUMAN_PASSIVE)
    assert out.decision == "step_up"
    assert any("Light & Move" in r and "Hand Over Face" in r and "Mirror Hand" in r for r in out.reasons)


def test_skipped_tests_go_to_fallback_floor_before_escalation():
    # A phone user whose taps look like "teleports" and who declines the tests is not escalated.
    touch_passive = {**HUMAN_PASSIVE, "mouse_event_rate": 0, "teleport_ratio": 1.0}
    out = run({}, touch_passive)
    assert out.humanness < 0.30
    assert out.decision == "step_up"


def test_wrong_types_count_as_skipped():
    from scoring import is_complete
    assert not is_complete("pursuit", {k: True for k in HUMAN["pursuit"]})          # booleans aren't numbers
    assert not is_complete("hand_over_face", {**HUMAN["hand_over_face"], "gesture_ok": 7.5})
    assert not is_complete("hand_over_face", {**HUMAN["hand_over_face"], "landmark_glitch": "false"})
    assert is_complete("hand_over_face", HUMAN["hand_over_face"])


def test_untraceable_mirror_hand_null_learning_rate_is_skipped_not_escalated():
    # The client sends learning_rate: null when a Mirror Hand window can't be traced.
    untraced = {**HUMAN["mirror_hand"], "learning_rate": None}
    assert not is_complete("mirror_hand", untraced)
    out = run({**HUMAN, "mirror_hand": untraced}, HUMAN_PASSIVE)
    assert out.decision == "step_up"
    assert "mirror_hand" not in [s.source for s in out.signals]
    assert any(r.startswith("Tests not completed (Mirror Hand)") for r in out.reasons)


def test_floor_reason_shows_the_passkey_was_done():
    out = run({}, HUMAN_PASSIVE, passkey_signed_in=True)
    assert out.decision == "step_up"
    assert any("passkey confirmed, lower limit applies" in r for r in out.reasons)


def test_automation_flags_always_escalate():
    # Skipped tests + webdriver: escalated, and the reasons still name the skipped tests.
    out = run({}, BOT_PASSIVE)
    assert out.decision == "escalate" and any("Tests not completed" in r for r in out.reasons)
    # Even when a positive family lifts the score over the 0.30 line.
    assert run({"pursuit": HUMAN["pursuit"]}, {**HUMAN_PASSIVE, "webdriver": True}).decision == "escalate"
    # Even with all four tests faked well.
    assert run(HUMAN, {**HUMAN_PASSIVE, "botd_bot": True}).decision == "escalate"


def test_automation_escalation_survives_calibration():
    from tests.weights import weights_with
    w = weights_with(lambda d: [r.update(bad=-0.5) for r in d["passive"]["env"].values()])
    inp = ScoreInput(risk="low", planned_tests=ALL, results=HUMAN, passive={**HUMAN_PASSIVE, "webdriver": True},
                     trap_fields={}, traps=[])
    assert score(inp, w).families["env"] == -0.5
    assert score(inp, w).decision == "escalate"


def test_canary_with_skipped_tests_is_a_human_step_up_not_escalation():
    # PLAN §5: a human with an AI assistant trips the canary too, so it routes to the human step-up.
    out = run({}, AGENT_PASSIVE, trap_fields={"ref-input": "RX-7Q4K"})
    assert out.families["trap"] == -2.0
    assert out.decision == "step_up"


def test_mixed_family_keeps_bot_evidence():
    # Good mirror hand (+0.8) and robotic pursuit (-1.2): motor = +0.8 - 1.2 = -0.4, not max = +0.8.
    good, bad = signal_for_test("mirror_hand", HUMAN["mirror_hand"]), signal_for_test("pursuit", BOT["pursuit"])
    assert good.score > 0 > bad.score
    fams = family_scores([good, bad])
    assert abs(fams["motor"] - (good.score + bad.score)) < 1e-9 and fams["motor"] < good.score
    # Lively mouse (+0.6) but text typed without keys (-1.0): behaviour = -0.4.
    fams = family_scores(passive_signals({"mouse_event_rate": 62, "text_without_keys": True}))
    assert abs(fams["behaviour"] - (-0.4)) < 1e-9


def test_touch_only_human_passes_with_null_mouse_features():
    touch = {**HUMAN_PASSIVE, "mouse_event_rate": None, "teleport_ratio": None}
    out = run(HUMAN, touch)
    assert out.families["behaviour"] == 0 and out.decision == "pass"


# --- DECISIONS #26 (pursuit rules). Update these numbers when the H16 calibration changes the weights. ---

def _contract_example(name):
    import json
    from pathlib import Path
    return json.loads((Path(__file__).resolve().parents[2] / "contracts" / "examples" / name).read_text("utf-8"))


def test_decision_26_contract_examples():
    bot = signal_for_test("pursuit", _contract_example("pursuit.results.bot.json")["features"])
    human = signal_for_test("pursuit", _contract_example("pursuit.results.json")["features"])
    assert round(bot.score, 6) == -1.2 and round(human.score, 6) == 1.6


def test_decision_26_corrections_is_no_evidence():
    base = _contract_example("pursuit.results.json")["features"]
    scores = {c: signal_for_test("pursuit", {**base, "corrections": c}) for c in (0, 2, 3, 100)}
    assert len({round(s.score, 6) for s in scores.values()}) == 1
    assert not any("corrections" in r.lower() for s in scores.values() for _, r in s.reasons)
    assert is_complete("pursuit", base) and not is_complete("pursuit", {k: v for k, v in base.items() if k != "corrections"})


@pytest.mark.parametrize("feature, below, at", [("err_var", 0.149, 0.15), ("overshoot", 0.049, 0.05)])
def test_decision_26_boundaries(feature, below, at):
    base = _contract_example("pursuit.results.json")["features"]
    assert signal_for_test("pursuit", {**base, feature: at}).score > signal_for_test("pursuit", {**base, feature: below}).score


# --- H16 calibration, partial (Matei): lag floor -200 ms, Mirror Hand never counts against anyone. ---

def _hit(features, label):
    return next(s for s, r in signal_for_test("pursuit", features).reasons if r.startswith(label))


def _lag_hit(features):
    return _hit(features, "Pursuit lag")


@pytest.mark.parametrize("lag, hit", [(-200, 0.6), (-50, 0.6), (20, 0.6), (99, 0.6), (500, 0.6),
                                      (-201, -1.0), (501, -1.0)])
def test_h16_anticipation_is_not_penalised(lag, hit):
    # People anticipate a smooth path: a lag under 100 ms, even negative, is human (pursuit.js measures from -200).
    assert _lag_hit({**HUMAN["pursuit"], "lag_ms": lag}) == hit


def test_h16_anticipating_human_keeps_full_pursuit_score():
    for lag in (-50, 20):
        assert round(signal_for_test("pursuit", {**HUMAN["pursuit"], "lag_ms": lag}).score, 6) == 1.6


def test_h16_mirror_hand_never_counts_against_anyone():
    for features in (BOT["mirror_hand"], _contract_example("mirror_hand.results.bot.json")["features"],
                     {"learning_rate": -0.96, "aftereffect": -0.17}, {"learning_rate": 1.5, "aftereffect": 0.0}):
        s = signal_for_test("mirror_hand", features)
        assert s.score == 0 and s.reasons == []
    # A clear aftereffect is still good evidence; the learning rate alone is not.
    for ae in (0.05, 0.22, 1.04):
        assert signal_for_test("mirror_hand", {"learning_rate": 2.0, "aftereffect": ae}).score == 0.8


def test_h16_iphone_session_scores_positive_on_pursuit():
    # The only real phone session in the live app: lag 379 ms and err_var 0.706 are measured; overshoot and
    # corrections are assumed. Guards against tightening err_var or the lag upper bound (passes on the old
    # weights too, on purpose), so the assertions depend only on the measured values.
    iphone = {"lag_ms": 379, "overshoot": 0.08, "corrections": 40, "err_var": 0.706}
    assert _lag_hit(iphone) == 0.6
    assert _hit(iphone, "Pursuit error variability") == 0.6
    assert signal_for_test("pursuit", iphone).score > 0


def test_h16_known_regression_naive_bots_pass_pursuit():
    # Accepted with the partial H16 (Matei): the lag floor no longer catches naive bots; err_var stays 0.15
    # to keep phone users; the fallback floor holds the decision.
    stealth = {"lag_ms": 51, "overshoot": 1.8, "corrections": 40, "err_var": 0.96}   # /play naive --stealth
    in_page = {"lag_ms": 62, "overshoot": 0.03, "corrections": 40, "err_var": 0.3}   # naive in-page solver
    assert round(signal_for_test("pursuit", stealth).score, 6) == 1.6
    assert round(signal_for_test("pursuit", in_page).score, 6) == 0.6
    out = score(ScoreInput(risk="low", planned_tests=["pursuit", "mirror_hand", "hand_over_face"],
                           results={"pursuit": stealth}, passive=HUMAN_PASSIVE, trap_fields={}, traps=[]))
    assert out.decision == "step_up"


def test_h16_bot_still_negative_on_pursuit_and_escalated():
    assert round(signal_for_test("pursuit", BOT["pursuit"]).score, 6) == -1.2
    assert run(BOT, BOT_PASSIVE).decision == "escalate"
    # Clean automation flags too: the score alone escalates (laptop plan and the full plan).
    laptop = ["pursuit", "mirror_hand", "hand_over_face"]
    out = score(ScoreInput(risk="low", planned_tests=laptop, results={t: BOT[t] for t in laptop},
                           passive=AGENT_PASSIVE, trap_fields={}, traps=[]))
    assert out.families["motor"] < 0 and out.decision == "escalate"
    assert run(BOT, AGENT_PASSIVE).decision == "escalate"
