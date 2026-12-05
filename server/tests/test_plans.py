import random
import re

from plans import HAND_COMMANDS, MIN_HUE_STEP_MS, colour_schedule, make_plan
from traps import FALLBACK_POOL, draw_traps, find_canaries, new_canary


def test_new_device_gets_all_four_tests_once():
    for seed in range(50):
        plan = make_plan(random.Random(seed), returning_device=False)
        assert sorted(s.test for s in plan) == ["hand_over_face", "light_move", "mirror_hand", "pursuit"]


def test_returning_device_gets_fewer_tests():
    for seed in range(50):
        tests = [s.test for s in make_plan(random.Random(seed), returning_device=True)]
        assert len(tests) == 2 and "pursuit" in tests


def test_parameters_in_range():
    for seed in range(200):
        for step in make_plan(random.Random(seed), returning_device=False):
            p = step.params
            if step.test == "mirror_hand":
                assert 30 <= p.angle_deg <= 60
            elif step.test == "hand_over_face":
                assert len(p.commands) == 2 and len(set(p.commands)) == 2
                assert set(p.commands) <= set(HAND_COMMANDS)
            elif step.test == "pursuit":
                assert p.seed > 0 and p.duration_ms == 10_000


def test_colour_schedule_is_photosafe():
    for seed in range(200):
        sched = colour_schedule(random.Random(seed))
        assert sched[0].t == 0
        for a, b in zip(sched, sched[1:]):
            assert b.t - a.t >= MIN_HUE_STEP_MS          # <= 2 changes/s, under the 3/s cap
            jump = abs(a.hue - b.hue)
            assert min(jump, 360 - jump) >= 60
        assert all(30 <= s.hue < 330 for s in sched)     # no red hues


def test_plans_differ_between_sessions():
    rng = random.SystemRandom()
    seeds = {make_plan(rng, False)[0].model_dump_json() for _ in range(20)}
    assert len(seeds) > 1


def test_canary_format():
    for _ in range(100):
        assert re.fullmatch(r"[A-Z]{2}-[A-Z2-9]{4}", new_canary())


def test_draw_traps_rules():
    for seed in range(200):
        traps = draw_traps(random.Random(seed), tuple(FALLBACK_POOL))
        assert 2 <= len(traps) <= 3
        assert len({t.id for t in traps}) == len(traps)
        canaries = [t.canary for t in traps if t.canary]
        assert canaries and len(set(canaries)) == len(canaries)
        for t in traps:
            text = (t.text or t.label or "").lower()
            assert not re.search(r"\b(ai|bot|bots|agent|agents|test|tests)\b", text)
            if t.canary:
                assert t.canary in t.text  # type: ignore[operator]
            if t.type == "ghost_field":
                assert t.placement == ["hidden_dom"] and t.label
            else:
                assert t.placement == ["faint_pixels", "hidden_dom"]


def test_canary_match_ignores_case_and_separators():
    traps = draw_traps(random.Random(1), tuple(FALLBACK_POOL))
    c = next(t.canary for t in traps if t.canary)
    sloppy = c.lower().replace("-", " ")
    assert find_canaries(traps, {"ref": f"pay {sloppy} thanks"})
    assert not find_canaries(traps, {"ref": "INV-2026-001"})
