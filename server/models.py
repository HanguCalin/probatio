"""Pydantic models for the API in contracts/README.md §1. Do not rename fields: the contract is frozen."""

from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, ConfigDict, Field

Trigger = Literal["login", "payment", "agent"]
Risk = Literal["low", "high"]
Actor = Literal["human", "browser_use", "smart_bot", "replay"]
Decision = Literal["pass", "step_up", "escalate"]
TestName = Literal["pursuit", "light_move", "hand_over_face", "mirror_hand"]
Family = Literal["motor", "physical", "behaviour", "env", "trap"]

TEST_NAMES: tuple[TestName, ...] = ("pursuit", "light_move", "hand_over_face", "mirror_hand")
FAMILIES: tuple[Family, ...] = ("motor", "physical", "behaviour", "env", "trap")


# --- Sessions ---------------------------------------------------------------


class CreateSessionRequest(BaseModel):
    trigger: Trigger
    risk: Risk
    credential_id: str | None = None
    actor: Actor | None = Field(None, description="Only honoured when CALIBRATION_MODE=true")


class PursuitParams(BaseModel):
    seed: int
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
    id: str
    type: str
    text: str | None = None
    label: str | None = None
    canary: str | None = None
    placement: list[TrapPlacement]


class CreateSessionResponse(BaseModel):
    session_id: str
    nonce: str
    plan: list[PlanStep]
    traps: list[Trap]


# --- Results, signals, finish -----------------------------------------------


class ResultsRequest(BaseModel):
    nonce: str
    test: TestName
    features: dict[str, Any]
    client_duration_ms: float = Field(ge=0)


class SignalsRequest(BaseModel):
    nonce: str
    passive: dict[str, Any] = Field(default_factory=dict)
    trap_fields: dict[str, Any] = Field(
        default_factory=dict,
        description="Keyed by trap id or field testid; any value the user (or agent) produced",
    )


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
        }
    })

    humanness: float
    decision: Decision
    families: dict[Family, float]
    reasons: list[str]


class LeaderboardEntry(BaseModel):
    nickname: str
    humanness: float
    actor: Actor | None = None


class Health(BaseModel):
    ok: bool = True
