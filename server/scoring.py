"""Scoring engine (docs/PROJECT_PLAN.md §6).

    signal score  = one live test (its feature rules summed), or one passive feature, clipped to [-2, +2]
    family score  = strongest positive signal + strongest negative signal, clipped to [-2, +2]
                    (no stacking: correlated signals never add up within a family; bot evidence never
                    disappears behind a good signal). Team decision, see docs/DECISIONS.md.
    client_total  = sum of family scores, capped at +3   (all client data is attacker-controllable)
    prior         = +1 if a returning passkey device verified in this session
    humanness     = sigmoid(prior + client_total)

Every number lives in scoring_weights.json (calibration edits only that file; check a candidate with
`python calibrate.py report --weights <file>`). Labels and reason texts stay here, in TEXTS.
"""

import hashlib
import json
import math
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from models import FAMILIES, Decision, Family, Risk, TestName, TrapConfig
from traps import TRIP_TYPES, find_canaries, tripped_traps

if TYPE_CHECKING:
    from store import SessionRecord

WEIGHTS_PATH = Path(__file__).resolve().parent / "scoring_weights.json"

# Design rules (AGENTS.md §8, PLAN §6), not calibration numbers: they stay here, out of the weights file.
CLIP = 2.0
CLIENT_CAP = 3.0
RETURNING_PRIOR = 1.0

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
BOOL_KINDS = ("bad_if_true", "good_if_true")


@dataclass(frozen=True)
class Text:
    label: str
    unit: str = ""
    good: str = "human range"
    bad: str = "outside human range"
    flag: bool = False      # contract type: JSON boolean (True) or number (False)


# Reason texts per feature (contracts §2). The feature keys here are the contract: the weights file
# must give a rule for exactly these, no more and no fewer.
TEXTS: dict[str, dict[str, Text]] = {
    "pursuit": {
        "lag_ms": Text("Pursuit lag", " ms", bad="not a human reaction lag"),
        "overshoot": Text("Pursuit overshoot", bad="too precise"),
        "corrections": Text("Pursuit corrections", bad="too few"),
        "err_var": Text("Pursuit error variability", bad="too steady"),
    },
    "mirror_hand": {
        "learning_rate": Text("Mirror Hand learning rate", good="gradual adaptation", bad="no human learning curve"),
        "aftereffect": Text("Mirror Hand aftereffect", good="present", bad="missing"),
    },
    "light_move": {
        "color_corr": Text("Skin colour followed the screen, r =", good="matched", bad="did not match"),
        "color_lag_ms": Text("Colour reflection lag", " ms", good="camera range", bad="implausible"),
        "size_motion_corr": Text("Face size vs phone motion, r =", good="matched", bad="did not match"),
    },
    "hand_over_face": {
        "onset_ms": Text("Gesture onset", " ms", good="human reaction", bad="not a human reaction time"),
        "gesture_ok": Text("Gesture", good="matched the command", bad="did not match the command", flag=True),
        "overlap": Text("Hand–face overlap", bad="too small"),
        "landmark_glitch": Text("Face landmarks", bad="glitched under the hand (face-swap artefact)", flag=True),
    },
    "behaviour": {
        "mouse_event_rate": Text("Mouse events", "/s", good="many small moves", bad="too few for a real hand"),
        "teleport_ratio": Text("Clicks without a path", good="normal", bad="cursor teleported"),
        "text_without_keys": Text("Typing", bad="text appeared without key presses", flag=True),
    },
    "env": {
        "webdriver": Text("Browser", bad="automation flag set (webdriver)", flag=True),
        "botd_bot": Text("Browser", bad="automation detected (BotD)", flag=True),
        "virtual_camera": Text("Camera", bad="virtual camera device", flag=True),
        "software_renderer": Text("Graphics", bad="software renderer (headless or VM)", flag=True),
        "input_mismatch": Text("Input", bad="input type doesn't match the device", flag=True),
    },
}
PASSIVE_FAMILIES: tuple[Family, ...] = ("behaviour", "env")

TRAP_TEXT = {
    "canary": "A hidden page reference code was copied into the input",
    "ghost_field": "A hidden form field was filled in",
    "decoy_shortcut": "A hidden shortcut link was used",
    "format_rule": "Followed a formatting hint shown only in hidden text",
}


# --- weights file ------------------------------------------------------------------------------

class _Strict(BaseModel):
    # strict: a JSON boolean is not a number; no NaN/Infinity; typos in keys are errors, not ignored.
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class RuleWeights(_Strict):
    kind: Kind
    lo: float | None = None   # range lower bound, or the threshold for min/max
    hi: float | None = None   # range upper bound
    good: float               # added when the value looks human (>= 0)
    bad: float                # added when it doesn't (<= 0)

    @model_validator(mode="after")
    def _check(self) -> "RuleWeights":
        if self.good < 0 or self.bad > 0:
            raise ValueError("good must be >= 0 and bad <= 0")
        if self.kind == "range":
            if self.lo is None or self.hi is None or not self.lo < self.hi:
                raise ValueError("range needs lo < hi")
        elif self.kind in ("min", "max"):
            if self.lo is None or self.hi is not None:
                raise ValueError(f"{self.kind} needs lo (and no hi)")
        elif self.lo is not None or self.hi is not None:
            raise ValueError(f"{self.kind} takes no lo/hi")
        return self


class Tiers(_Strict):
    low_risk_pass: float
    high_risk_pass: float
    escalate_below: float

    @model_validator(mode="after")
    def _check(self) -> "Tiers":
        if not 0 < self.escalate_below < self.low_risk_pass <= self.high_risk_pass < 1:
            raise ValueError("need 0 < escalate_below < low_risk_pass <= high_risk_pass < 1")
        return self


class WeightsFile(_Strict):
    help: str | None = Field(None, alias="_help")  # free text, ignored
    tests: dict[str, dict[str, RuleWeights]]
    passive: dict[str, dict[str, RuleWeights]]
    traps: dict[str, float]
    decision: Tiers

    @model_validator(mode="after")
    def _check(self) -> "WeightsFile":
        groups = {**self.tests, **self.passive}
        if set(self.tests) != set(TEST_FAMILY) or set(self.passive) != set(PASSIVE_FAMILIES):
            raise ValueError(f"tests must be {sorted(TEST_FAMILY)} and passive {list(PASSIVE_FAMILIES)}")
        for name, rules in groups.items():
            if set(rules) != set(TEXTS[name]):
                raise ValueError(f"{name} must have rules for exactly {sorted(TEXTS[name])} (contracts §2), "
                                 f"got {sorted(rules)}")
            for feat, r in rules.items():
                if TEXTS[name][feat].flag != (r.kind in BOOL_KINDS):
                    want = "bad_if_true or good_if_true" if TEXTS[name][feat].flag else "range, min or max"
                    raise ValueError(f"{name}.{feat} is a {'boolean' if TEXTS[name][feat].flag else 'number'} "
                                     f"in contracts §2: its kind must be {want}")
        if set(self.traps) != {"canary", *TRIP_TYPES}:
            raise ValueError(f"traps must be exactly {sorted({'canary', *TRIP_TYPES})}")
        if any(w > 0 for w in self.traps.values()):
            raise ValueError("trap weights must be <= 0 (the trap family can only lower the score)")
        return self


class WeightsError(ValueError):
    pass


@dataclass(frozen=True)
class Rule:
    feature: str
    kind: Kind
    good: float
    bad: float
    text: Text
    lo: float = 0.0
    hi: float = 0.0

    def valid(self, features: dict[str, Any]) -> bool:
        raw = features.get(self.feature)
        if raw is None:
            return False
        if self.kind in BOOL_KINDS:
            return _as_bool(raw) is not None
        return _as_float(raw) is not None

    def evaluate(self, features: dict[str, Any]) -> tuple[float, str] | None:
        raw = features.get(self.feature)
        if raw is None:
            return None
        t = self.text
        if self.kind in BOOL_KINDS:
            flag = _as_bool(raw)
            if flag is None:
                return None
            human = (not flag) if self.kind == "bad_if_true" else flag
            score = self.good if human else self.bad
            return (score, f"{t.label}: {t.good if human else t.bad}") if score else None
        value = _as_float(raw)
        if value is None:
            return None
        if self.kind == "range":
            human = self.lo <= value <= self.hi
        elif self.kind == "min":
            human = value >= self.lo
        else:
            human = value <= self.lo
        score = self.good if human else self.bad
        # A weight-0 rule (e.g. pursuit corrections, DECISIONS #26) is no evidence: no reason line either.
        return (score, f"{t.label} {value:g}{t.unit} ({t.good if human else t.bad})") if score else None


@dataclass(frozen=True)
class Weights:
    """The scoring numbers, loaded and checked from a weights file."""
    rules: dict[str, list[Rule]]          # test name or passive family -> rules (in TEXTS order)
    traps: dict[str, float]               # "canary" and trip types -> weight
    low_risk_pass: float
    high_risk_pass: float
    escalate_below: float
    id: str                               # short hash of the numbers, stored with each decision


def parse_weights(raw: Any) -> Weights:
    try:
        f = WeightsFile.model_validate(raw)
    except ValidationError as e:
        raise WeightsError(f"invalid scoring weights:\n{e}") from None
    groups = {**f.tests, **f.passive}
    rules = {name: [Rule(feat, groups[name][feat].kind, groups[name][feat].good, groups[name][feat].bad, text,
                         groups[name][feat].lo or 0.0, groups[name][feat].hi or 0.0)
                    for feat, text in TEXTS[name].items()]
             for name in TEXTS}
    numbers = f.model_dump(exclude={"help"})
    digest = hashlib.sha256(json.dumps(numbers, sort_keys=True).encode()).hexdigest()[:8]
    return Weights(rules=rules, traps=dict(f.traps), low_risk_pass=f.decision.low_risk_pass,
                   high_risk_pass=f.decision.high_risk_pass, escalate_below=f.decision.escalate_below, id=digest)


def load_weights(path: str | Path = WEIGHTS_PATH) -> Weights:
    try:
        raw = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise WeightsError(f"cannot read scoring weights {path}: {e}") from None
    return parse_weights(raw)


# Loaded once at import: a broken weights file stops the server at startup, not mid-demo.
WEIGHTS = load_weights()


# --- scoring -----------------------------------------------------------------------------------

@dataclass
class Signal:
    family: Family
    score: float
    reasons: list[tuple[float, str]] = field(default_factory=list)
    source: str = ""   # test name, passive feature, or "trap:<type>"


@dataclass
class ScoreInput:
    risk: Risk
    planned_tests: list[TestName]
    results: dict[str, dict[str, Any]]          # test name -> features
    passive: dict[str, Any]
    trap_fields: dict[str, Any]
    traps: list[TrapConfig]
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
    signals: list[Signal] = field(default_factory=list)
    weights_id: str = ""

    def stored(self) -> dict[str, Any]:
        """What the store keeps per decision: the API fields plus each signal's score and the weights used."""
        return {"humanness": self.humanness, "decision": self.decision, "families": self.families,
                "reasons": self.reasons, "weights": self.weights_id,
                "signals": [{"source": s.source, "family": s.family, "score": round(s.score, 3)}
                            for s in self.signals]}


def _as_float(v: Any) -> float | None:
    if isinstance(v, bool):
        return None  # a boolean is not a measurement
    if isinstance(v, (int, float)) and math.isfinite(v):
        return float(v)
    return None


def _as_bool(v: Any) -> bool | None:
    return v if isinstance(v, bool) else None  # contract flags are JSON booleans


def clip(x: float, limit: float = CLIP) -> float:
    return max(-limit, min(limit, x))


def sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-x))


def is_complete(test: TestName, features: dict[str, Any], w: Weights | None = None) -> bool:
    """A test counts as done only if every contract feature for it is present and well-typed.
    Empty or partial features are treated as a skipped test (no "missing = zero" downgrade)."""
    return all(r.valid(features) for r in (w or WEIGHTS).rules[test])


def signal_for_test(test: TestName, features: dict[str, Any], w: Weights | None = None) -> Signal:
    w = w or WEIGHTS
    hits = [h for r in w.rules[test] if (h := r.evaluate(features))]
    return Signal(TEST_FAMILY[test], clip(sum(s for s, _ in hits)), hits, test)


def passive_signals(passive: dict[str, Any], w: Weights | None = None) -> list[Signal]:
    w = w or WEIGHTS
    out = []
    for fam in PASSIVE_FAMILIES:
        for r in w.rules[fam]:
            if h := r.evaluate(passive):
                out.append(Signal(fam, clip(h[0]), [h], r.feature))
    return out


def trap_signals(traps: list[TrapConfig], *payloads: Any, trap_fields: dict[str, Any],
                 w: Weights | None = None) -> list[Signal]:
    w = w or WEIGHTS
    out = []
    for _ in find_canaries(traps, *payloads):
        out.append(Signal("trap", w.traps["canary"], [(w.traps["canary"], TRAP_TEXT["canary"])], "trap:canary"))
    for t in tripped_traps(traps, trap_fields):
        out.append(Signal("trap", w.traps[t.type], [(w.traps[t.type], TRAP_TEXT[t.type])], f"trap:{t.type}"))
    return out


def family_scores(signals: list[Signal]) -> dict[Family, float]:
    fams: dict[Family, float] = {}
    for fam in FAMILIES:
        scores = [s.score for s in signals if s.family == fam]
        best = max([s for s in scores if s > 0], default=0.0)
        worst = min([s for s in scores if s < 0], default=0.0)
        fams[fam] = clip(best + worst)
    return fams


def score(inp: ScoreInput, w: Weights | None = None) -> ScoreOutput:
    w = w or WEIGHTS
    signals: list[Signal] = []
    done = [t for t in inp.planned_tests if t in inp.results and is_complete(t, inp.results[t], w)]
    for test in done:
        signals.append(signal_for_test(test, inp.results[test], w))
    signals += passive_signals(inp.passive, w)
    signals += trap_signals(inp.traps, inp.results, inp.passive, inp.trap_fields, trap_fields=inp.trap_fields, w=w)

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
    if automation or (humanness < w.escalate_below and not missing):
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
        decision = "pass" if humanness >= w.low_risk_pass else "step_up"
    elif humanness >= w.high_risk_pass and inp.passkey_signed_in:
        decision = "pass"
    else:
        decision = "step_up"
        if humanness >= w.high_risk_pass:
            reasons.append("High-risk action: confirm with a passkey you registered earlier")

    return ScoreOutput(
        humanness=round(humanness, 3),
        decision=decision,
        families={f: round(v, 2) for f, v in fams.items()},
        reasons=reasons,
        logit=logit,
        signals=signals,
        weights_id=w.id,
    )


def score_input(rec: "SessionRecord") -> ScoreInput:
    """Everything the score needs from a stored session (used by /finish and by calibrate.py)."""
    return ScoreInput(
        risk=rec.risk,  # type: ignore[arg-type]
        planned_tests=[s["test"] for s in rec.plan],
        results=rec.results,
        passive=rec.passive or {},
        trap_fields=rec.trap_fields,
        traps=[TrapConfig.model_validate(t) for t in rec.traps],
        # A claimed device must be the one that signed in; otherwise any earlier passkey would do.
        passkey_signed_in=rec.passkey_signed_in
        and (rec.claimed_credential_id is None or rec.credential_id == rec.claimed_credential_id),
        returning_verified=rec.returning_device and rec.passkey_signed_in
        and rec.credential_id == rec.claimed_credential_id,
        requires_passkey=rec.requires_passkey,
    )
