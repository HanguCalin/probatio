"""Server-random test plans. The client gets the stimulus parameters, never the expected answer:
the pursuit path seed stays on the server (stored with the session, read by the frame streamer)."""

import random
from itertools import combinations

from models import (
    Device, HandOverFaceParams, HandOverFaceStep, HueStep, LightMoveParams, LightMoveStep,
    MirrorHandParams, MirrorHandStep, PlanStep, PursuitParams, PursuitStep, TestName,
)

PURSUIT_DURATION_MS = 10_000
LIGHT_MOVE_DURATION_MS = 12_000

# Light & Move photosensitivity limits: <= 3 changes/s, no strobing, no red hues at all.
MIN_HUE_STEP_MS = 500          # <= 2 changes per second, well under the 3/s cap
MAX_HUE_STEP_MS = 1_500
MIN_HUE_JUMP = 60              # big enough to see in skin colour
RED_HUES = (330, 30)           # hue band [330, 360) ∪ [0, 30) is never used

HAND_COMMANDS = (
    "cover_left_eye_right_hand",
    "touch_nose",
    "turn_head_left_right",
    "show_three_fingers",
)
# Commands where the hand covers part of the face. The `overlap` feature is measured only during these
# (0 otherwise), so every plan gets at least one: without it every human would lose on overlap. They are
# also the core evidence against live face swaps (DECISIONS #14).
OVERLAP_COMMANDS = ("cover_left_eye_right_hand", "touch_nose")
HAND_PAIRS = [p for p in combinations(HAND_COMMANDS, 2) if set(p) & set(OVERLAP_COMMANDS)]   # 5 pairs

MIRROR_ANGLE_RANGE = (30, 60)

# Which tests each device can run (PLAN §5): Light & Move needs a phone (motion sensor + face close-up);
# Mirror Hand and Hand Over Face are laptop-first. Unknown device: all four.
DEVICE_TESTS: dict[Device | None, list[TestName]] = {
    "phone": ["pursuit", "light_move"],
    "laptop": ["pursuit", "hand_over_face", "mirror_hand"],
    None: ["pursuit", "light_move", "hand_over_face", "mirror_hand"],
}


def _is_red(hue: int) -> bool:
    return hue >= RED_HUES[0] or hue < RED_HUES[1]


def colour_schedule(rng: random.Random, duration_ms: int = LIGHT_MOVE_DURATION_MS) -> list[HueStep]:
    steps: list[HueStep] = []
    t, hue = 0, rng.randrange(RED_HUES[1], RED_HUES[0])
    while t < duration_ms:
        steps.append(HueStep(t=t, hue=hue))
        t += rng.randint(MIN_HUE_STEP_MS, MAX_HUE_STEP_MS)
        candidates = [h for h in range(0, 360, 5)
                      if not _is_red(h) and min(abs(h - hue), 360 - abs(h - hue)) >= MIN_HUE_JUMP]
        hue = rng.choice(candidates)
    return steps


def make_step(test: TestName, rng: random.Random) -> PlanStep:
    if test == "pursuit":
        return PursuitStep(params=PursuitParams(duration_ms=PURSUIT_DURATION_MS))
    if test == "light_move":
        return LightMoveStep(params=LightMoveParams(schedule=colour_schedule(rng)))
    if test == "hand_over_face":
        return HandOverFaceStep(params=HandOverFaceParams(commands=hand_commands(rng)))
    if test == "mirror_hand":
        return MirrorHandStep(params=MirrorHandParams(angle_deg=rng.randint(*MIRROR_ANGLE_RANGE)))
    raise ValueError(f"unknown test {test!r}")


def make_plan(rng: random.Random, returning_device: bool, device: Device | None = None) -> list[PlanStep]:
    """Every test the device can run, in random order. Returning passkey device with a good history:
    pursuit plus one other test (fewer tests, per decision #7 "trust decides how many tests")."""
    tests = list(DEVICE_TESTS[device])
    if returning_device and len(tests) > 2:
        tests = ["pursuit", rng.choice([t for t in tests if t != "pursuit"])]
    rng.shuffle(tests)
    return [make_step(t, rng) for t in tests]


def hand_commands(rng: random.Random) -> list[str]:
    """Two different commands, uniform over the pairs that include an overlap command, in random order."""
    commands = list(rng.choice(HAND_PAIRS))
    rng.shuffle(commands)
    return commands


def new_pursuit_seed(rng: random.Random) -> int:
    return rng.randrange(1, 2**31)
