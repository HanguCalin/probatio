"""Pydantic models for the API in contracts/README.md §1. Do not rename fields: the contract is frozen."""

import math
from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, field_validator

Trigger = Literal["login", "payment", "agent"]
Risk = Literal["low", "high"]
Actor = Literal["human", "browser_use", "smart_bot", "replay"]
Decision = Literal["pass", "step_up", "escalate"]
TestName = Literal["pursuit", "light_move", "hand_over_face", "mirror_hand"]
Family = Literal["motor", "physical", "behaviour", "env", "trap"]
Device = Literal["phone", "laptop"]

TEST_NAMES: tuple[TestName, ...] = ("pursuit", "light_move", "hand_over_face", "mirror_hand")
FAMILIES: tuple[Family, ...] = ("motor", "physical", "behaviour", "env", "trap")


# --- Sessions ---------------------------------------------------------------


class CreateSessionRequest(BaseModel):
    trigger: Trigger
    risk: Risk
    device: Device | None = Field(None, description="Plan only tests this device can run; omitted = all four")
    nickname: str | None = Field(None, description="Leaderboard name, 1–24 characters; omitted = Subject-XXXX")
    credential_id: str | None = Field(None, description="A passkey registered earlier; unknown ids are ignored")
    actor: Actor | None = Field(None, description="Only honoured when CALIBRATION_MODE=true")

    @field_validator("nickname")
    @classmethod
    def _clean_nickname(cls, v: str | None) -> str | None:
        if v is None:
            return None
        words = ("".join(c for c in w if c.isprintable()) for w in v.split())
        v = " ".join(w for w in words if w)
        if not 1 <= len(v) <= 24:
            raise ValueError("nickname must be 1–24 visible characters")
        return v


class PursuitParams(BaseModel):
    # The path seed stays on the server (the frame streamer reads it from the session).
    duration_ms: int


class HueStep(BaseModel):
    t: int = Field(description="ms from test start")
    hue: int = Field(ge=0, lt=360)


class LightMoveParams(BaseModel):
    schedule: list[HueStep]


class HandOverFaceParams(BaseModel):
    commands: list[str]


class MirrorHandParams(BaseModel):
    angle_deg: int


class PursuitStep(BaseModel):
    test: Literal["pursuit"] = "pursuit"
    params: PursuitParams


class LightMoveStep(BaseModel):
    test: Literal["light_move"] = "light_move"
    params: LightMoveParams


class HandOverFaceStep(BaseModel):
    test: Literal["hand_over_face"] = "hand_over_face"
    params: HandOverFaceParams


class MirrorHandStep(BaseModel):
    test: Literal["mirror_hand"] = "mirror_hand"
    params: MirrorHandParams


PlanStep = Annotated[
    Union[PursuitStep, LightMoveStep, HandOverFaceStep, MirrorHandStep],
    Field(discriminator="test"),
]

TrapPlacement = Literal["faint_pixels", "hidden_dom"]


class Trap(BaseModel):
    """What the client gets. The canary is only inside `text`/`label`, never a separate field."""
    id: str
    type: str
    text: str | None = None
    label: str | None = None
    placement: list[TrapPlacement]


class TrapConfig(Trap):
    """Server-side trap, with the session-unique canary the scoring looks for."""
    canary: str | None = None

    def public(self) -> Trap:
        return Trap.model_validate(self.model_dump(exclude={"canary"}))


class CreateSessionResponse(BaseModel):
    session_id: str
    nonce: str
    plan: list[PlanStep]
    traps: list[Trap]


# --- Results, signals, finish -----------------------------------------------


def _finite(value: Any) -> Any:
    """Postgres jsonb rejects NaN/Infinity, and they are never real measurements."""
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError("NaN and Infinity are not allowed")
    if isinstance(value, dict):
        for v in value.values():
            _finite(v)
    elif isinstance(value, list):
        for v in value:
            _finite(v)
    return value


class ResultsRequest(BaseModel):
    nonce: str
    test: TestName
    features: dict[str, Any]
    client_duration_ms: float = Field(ge=0, allow_inf_nan=False)

    _check_finite = field_validator("features")(_finite)


class SignalsRequest(BaseModel):
    nonce: str
    passive: dict[str, Any] = Field(default_factory=dict)
    trap_fields: dict[str, Any] = Field(
        default_factory=dict,
        description=(
            "Under a trap id: true / non-empty only if that trap was tripped (ghost field's value, decoy "
            "clicked, hidden format rule followed). Under a field testid (e.g. ref-input): what was typed; "
            "only scanned for canaries."
        ),
    )

    _check_finite = field_validator("passive", "trap_fields")(_finite)


class FinishRequest(BaseModel):
    nonce: str


class OkResponse(BaseModel):
    ok: bool = True


class FinishResponse(BaseModel):
    model_config = ConfigDict(json_schema_extra={
        "example": {
            "humanness": 0.93,
            "decision": "pass",
            "families": {"motor": 1.6, "physical": 1.2, "behaviour": 0.8, "env": 0.0, "trap": 0.0},
            "reasons": ["Pursuit lag 182 ms (human range)"],
            "attestation_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJwcm9iYXRpbyIs...signature",
        }
    })

    humanness: float
    decision: Decision
    families: dict[Family, float]
    reasons: list[str]
    attestation_token: str | None = Field(
        None, description="HS256-signed verdict for the relying party (iss, sub, jti, iat, "
                          "exp = the session's end and at least 2 min after iat, decision, humanness, families, "
                          "action, on_device_only, biometric_storage); check it with "
                          "POST /verify-token. The same verdict always gives the same token; after a passkey step-up "
                          "iat stays the first finish time")


class VerifyTokenRequest(BaseModel):
    token: str = Field(max_length=4096)
    consume: bool = Field(False, description="Accept each token once (its jti; this server's memory only). Anyone "
                                             "holding the token can use it up: a real relying party keeps its own "
                                             "jti list")


class VerifyTokenResponse(BaseModel):
    valid: bool
    reason: str | None = Field(None, description="Why it is not valid: malformed token, bad signature, expired, "
                                                 "already used")
    claims: dict[str, Any] | None = None


class LeaderboardEntry(BaseModel):
    nickname: str
    humanness: float
    actor: Actor | None = None


class SessionStatus(BaseModel):
    """GET /sessions/{id}: plan and traps only while open (the phone joins an existing session, contracts §6);
    humanness and decision only once finished (the latest /finish)."""
    status: Literal["open", "expired", "finished"]
    plan: list[PlanStep] | None = None
    traps: list[Trap] | None = None
    humanness: float | None = None
    decision: Decision | None = None


class StageSession(BaseModel):
    nickname: str
    actor: Actor
    humanness: float
    decision: Decision
    families: dict[Family, float]


class StageResponse(BaseModel):
    sessions: list[StageSession]


class Health(BaseModel):
    ok: bool = True
