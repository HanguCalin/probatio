"""Scoring engine (docs/PROJECT_PLAN.md §6).

    signal score  = one live test (its feature rules summed), or one passive feature, clipped to [-2, +2]
    family score  = strongest positive signal + strongest negative signal, clipped to [-2, +2]
                    (no stacking: correlated signals never add up within a family). NOTE: the plan says
                    plain `max`; env and trap hold only negative evidence, where `max` would keep the
                    mildest penalty. Pending team sign-off (see PR #4).
    client_total  = sum of family scores, capped at +3   (all client data is attacker-controllable)
    prior         = +1 if a returning passkey device verified in this session
    humanness     = sigmoid(prior + client_total)

Thresholds below are hand-set starting values. Calibration (H16) replaces them with Tudor's numbers;
only RULES, PASSIVE_RULES and the tier constants should need to change.
"""

import math
from dataclasses import dataclass, field
from typing import Any, Literal

from models import FAMILIES, Decision, Family, Risk, TestName
from traps import CANARY_WEIGHT, TRIP_WEIGHTS, Trap, find_canaries, tripped_traps

CLIP = 2.0
CLIENT_CAP = 3.0
RETURNING_PRIOR = 1.0

LOW_RISK_PASS = 0.70
HIGH_RISK_PASS = 0.90
ESCALATE_BELOW = 0.30

TEST_FAMILY: dict[TestName, Family] = {
    "pursuit": "motor",
    "mirror_hand": "motor",
    "light_move": "physical",
    "hand_over_face": "physical",
}

TEST_LABEL: dict[TestName, str] = {
    "pursuit": "Pursuit",
    "mirror_hand": "Mirror Hand",
    "light_move": "Light & Move",
    "hand_over_face": "Hand Over Face",
}

Kind = Literal["range", "min", "max", "bad_if_true", "good_if_true"]


@dataclass(frozen=True)
class Rule:
    feature: str
    kind: Kind
    good: float            # added when the value looks human
    bad: float             # added when it doesn't (negative)
    label: str
    lo: float = 0.0        # range lower bound, or the threshold for min/max
    hi: float = 0.0        # range upper bound
    unit: str = ""
    good_text: str = "human range"
    bad_text: str = "outside human range"

    def valid(self, features: dict[str, Any]) -> bool:
        raw = features.get(self.feature)
        if raw is None:
            return False
        if self.kind in ("bad_if_true", "good_if_true"):
            return _as_bool(raw) is not None
        return _as_float(raw) is not None

    def evaluate(self, features: dict[str, Any]) -> tuple[float, str] | None:
        if self.feature not in features or features[self.feature] is None:
            return None
        raw = features[self.feature]
        if self.kind in ("bad_if_true", "good_if_true"):
            flag = _as_bool(raw)
            if flag is None:
                return None
            human = (not flag) if self.kind == "bad_if_true" else flag
            score = self.good if human else self.bad
            return (score, f"{self.label}: {self.good_text if human else self.bad_text}") if score else None
        value = _as_float(raw)
        if value is None:
            return None
        if self.kind == "range":
            human = self.lo <= value <= self.hi
        elif self.kind == "min":
            human = value >= self.lo
        else:
            human = value <= self.lo
        shown = f"{value:g}{self.unit}" if self.unit else f"{value:g}"
        return (self.good if human else self.bad,
                f"{self.label} {shown} ({self.good_text if human else self.bad_text})")


# One live test = one signal: its rules are summed, then clipped.
RULES: dict[TestName, list[Rule]] = {
    "pursuit": [
        Rule("lag_ms", "range", 0.8, -1.0, "Pursuit lag", lo=100, hi=500, unit=" ms",
             bad_text="not a human reaction lag"),
        Rule("overshoot", "min", 0.4, -0.4, "Pursuit overshoot", lo=0.05, bad_text="too precise"),
        Rule("corrections", "min", 0.4, -0.4, "Pursuit corrections", lo=3, bad_text="too few"),
        Rule("err_var", "min", 0.4, -0.4, "Pursuit error variability", lo=0.1, bad_text="too steady"),
    ],
    "mirror_hand": [
        Rule("learning_rate", "range", 0.8, -0.8, "Mirror Hand learning rate", lo=0.05, hi=0.95,
             good_text="gradual adaptation", bad_text="no human learning curve"),
        Rule("aftereffect", "min", 1.0, -0.8, "Mirror Hand aftereffect", lo=0.05,
             good_text="present", bad_text="missing"),
    ],
    "light_move": [
        Rule("color_corr", "min", 0.8, -0.8, "Skin colour followed the screen, r =", lo=0.5,
             good_text="matched", bad_text="did not match"),
        Rule("color_lag_ms", "range", 0.4, -0.4, "Colour reflection lag", lo=30, hi=600, unit=" ms",
             good_text="camera range", bad_text="implausible"),
        Rule("size_motion_corr", "min", 0.8, -1.0, "Face size vs phone motion, r =", lo=0.5,
             good_text="matched", bad_text="did not match"),
    ],
    "hand_over_face": [
        Rule("onset_ms", "range", 0.6, -0.8, "Gesture onset", lo=250, hi=2500, unit=" ms",
             good_text="human reaction", bad_text="not a human reaction time"),
        Rule("gesture_ok", "good_if_true", 0.6, -0.6, "Gesture",
             good_text="matched the command", bad_text="did not match the command"),
        Rule("overlap", "min", 0.4, -0.4, "Hand–face overlap", lo=0.2, bad_text="too small"),
        Rule("landmark_glitch", "bad_if_true", 0.0, -1.0, "Face landmarks",
             bad_text="glitched under the hand (face-swap artefact)"),
    ],
}

# Passive features: each one is its own signal, so correlated flags never stack.
PASSIVE_RULES: dict[Family, list[Rule]] = {
    "behaviour": [
        Rule("mouse_event_rate", "min", 0.6, -0.8, "Mouse events", lo=20, unit="/s",
             good_text="many small moves", bad_text="too few for a real hand"),
        Rule("teleport_ratio", "max", 0.4, -1.0, "Clicks without a path", lo=0.2,
             good_text="normal", bad_text="cursor teleported"),
        Rule("text_without_keys", "bad_if_true", 0.0, -1.0, "Typing",
             bad_text="text appeared without key presses"),
    ],
    "env": [
        Rule("webdriver", "bad_if_true", 0.0, -2.0, "Browser", bad_text="automation flag set (webdriver)"),
        Rule("botd_bot", "bad_if_true", 0.0, -2.0, "Browser", bad_text="automation detected (BotD)"),
        Rule("virtual_camera", "bad_if_true", 0.0, -1.5, "Camera", bad_text="virtual camera device"),
        Rule("software_renderer", "bad_if_true", 0.0, -0.75, "Graphics",
             bad_text="software renderer (headless or VM)"),
        Rule("input_mismatch", "bad_if_true", 0.0, -0.5, "Input",
             bad_text="input type doesn't match the device"),
    ],
}


@dataclass
class Signal:
    family: Family
    score: float
    reasons: list[tuple[float, str]] = field(default_factory=list)


@dataclass
class ScoreInput:
    risk: Risk
    planned_tests: list[TestName]
    results: dict[str, dict[str, Any]]          # test name -> features
    passive: dict[str, Any]
    trap_fields: dict[str, Any]
    traps: list[Trap]
    passkey_signed_in: bool = False            # signed in with a passkey that existed BEFORE this session
    returning_verified: bool = False           # returning device AND its own passkey signed in now
    requires_passkey: bool = False             # a shortened plan was granted on a claimed credential


@dataclass
class ScoreOutput:
    humanness: float
    decision: Decision
    families: dict[Family, float]
    reasons: list[str]
    logit: float


def _as_float(v: Any) -> float | None:
    if isinstance(v, bool):
        return None  # a boolean is not a measurement
    if isinstance(v, (int, float)) and math.isfinite(v):
        return float(v)
    return None


def _as_bool(v: Any) -> bool | None:
    return v if isinstance(v, bool) else None  # contract flags are JSON booleans


def clip(x: float, lo: float = -CLIP, hi: float = CLIP) -> float:
    return max(lo, min(hi, x))


def sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-x))


def is_complete(test: TestName, features: dict[str, Any]) -> bool:
    """A test counts as done only if every contract feature for it is present and well-typed.
    Empty or partial features are treated as a skipped test (no "missing = zero" downgrade)."""
    return all(r.valid(features) for r in RULES[test])


def signal_for_test(test: TestName, features: dict[str, Any]) -> Signal:
    hits = [h for r in RULES[test] if (h := r.evaluate(features))]
    return Signal(TEST_FAMILY[test], clip(sum(s for s, _ in hits)), hits)


def passive_signals(passive: dict[str, Any]) -> list[Signal]:
    out = []
    for fam, rules in PASSIVE_RULES.items():
        for r in rules:
            if h := r.evaluate(passive):
                out.append(Signal(fam, clip(h[0]), [h]))
    return out


def trap_signals(traps: list[Trap], *payloads: Any, trap_fields: dict[str, Any]) -> list[Signal]:
    out = [Signal("trap", CANARY_WEIGHT, [(CANARY_WEIGHT, "A hidden page reference code was copied into the input")])
           for _ in find_canaries(traps, *payloads)]
    for t in tripped_traps(traps, trap_fields):
        w = TRIP_WEIGHTS[t.type]
        text = {"ghost_field": "A hidden form field was filled in",
                "decoy_shortcut": "A hidden shortcut link was used",
                "format_rule": "Followed a formatting hint shown only in hidden text"}.get(t.type, "Hidden page hint followed")
        out.append(Signal("trap", w, [(w, text)]))
    return out


def family_scores(signals: list[Signal]) -> dict[Family, float]:
    fams: dict[Family, float] = {}
    for fam in FAMILIES:
        scores = [s.score for s in signals if s.family == fam]
        best = max([s for s in scores if s > 0], default=0.0)
        worst = min([s for s in scores if s < 0], default=0.0)
        fams[fam] = clip(best + worst)
    return fams


def score(inp: ScoreInput) -> ScoreOutput:
    signals: list[Signal] = []
    done = [t for t in inp.planned_tests if t in inp.results and is_complete(t, inp.results[t])]
    for test in done:
        signals.append(signal_for_test(test, inp.results[test]))
    signals += passive_signals(inp.passive)
    signals += trap_signals(inp.traps, inp.results, inp.passive, inp.trap_fields, trap_fields=inp.trap_fields)

    fams = family_scores(signals)
    client_total = min(sum(fams.values()), CLIENT_CAP)
    prior = RETURNING_PRIOR if inp.returning_verified else 0.0
    logit = prior + client_total
    humanness = sigmoid(logit)

    weighted = sorted((r for s in signals for r in s.reasons), key=lambda r: -abs(r[0]))
    reasons = [text for _, text in weighted[:6]]
    if prior:
        reasons.append("Returning passkey device with a good history")

    missing = [t for t in inp.planned_tests if t not in done]
    trap_hit = fams["trap"] < 0
    decision: Decision
    # Automation flags are facts, not weights: they escalate whatever calibration does to the numbers.
    # A copied canary does NOT escalate: a human using an AI assistant trips it too (PLAN §5: human step-up).
    automation = inp.passive.get("webdriver") is True or inp.passive.get("botd_bot") is True
    if automation or (humanness < ESCALATE_BELOW and not missing):
        decision = "escalate"
        reasons.append("Strong non-human evidence: escalated for review")
        if missing:
            reasons.append("Tests not completed: " + ", ".join(TEST_LABEL[t] for t in missing))
    elif missing:  # declined/skipped tests route to the fallback floor (AGENTS.md §8)
        decision = "step_up"
        names = ", ".join(TEST_LABEL[t] for t in missing)
        if inp.passkey_signed_in:
            reasons.append(f"Tests not completed ({names}): passkey confirmed, lower limit applies")
        else:
            reasons.append(f"Tests not completed ({names}): fallback floor, passkey and a lower limit")
    elif inp.requires_passkey and not inp.returning_verified:
        decision = "step_up"
        reasons.append("Shortened check for a returning device needs the passkey")
    elif trap_hit:
        decision = "step_up"
        reasons.append("Hidden page hint followed: confirm in person")
    elif inp.risk == "low":
        decision = "pass" if humanness >= LOW_RISK_PASS else "step_up"
    elif humanness >= HIGH_RISK_PASS and inp.passkey_signed_in:
        decision = "pass"
    else:
        decision = "step_up"
        if humanness >= HIGH_RISK_PASS:
            reasons.append("High-risk action: confirm with a passkey you registered earlier")

    return ScoreOutput(
        humanness=round(humanness, 3),
        decision=decision,
        families={f: round(v, 2) for f, v in fams.items()},
        reasons=reasons,
        logit=logit,
    )
