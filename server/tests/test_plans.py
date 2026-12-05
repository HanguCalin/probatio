import random
import re
from collections import Counter
from itertools import combinations

import pytest

from plans import HAND_COMMANDS, MIN_HUE_STEP_MS, OVERLAP_COMMANDS, colour_schedule, make_plan
from traps import FALLBACK_POOL, POOL_PATH, PoolEntry, draw_traps, find_canaries, load_pool, new_canary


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
                assert p.duration_ms == 10_000 and "seed" not in p.model_dump()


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


FORBIDDEN = re.compile(r"\b(ai|a\.i\.|bot|bots|robot|agent|agents|test|tests|automated|automation)\b", re.I)


def check_wording(pool):
    for e in pool:
        assert not FORBIDDEN.search(e.text), f"trap {e.id!r} mentions a forbidden word: {e.text!r}"
        assert ("{canary}" in e.text) == e.uses_canary, f"trap {e.id!r}: uses_canary doesn't match its text"


def test_fallback_pool_wording():
    check_wording(FALLBACK_POOL)


@pytest.mark.skipif(not POOL_PATH.exists(), reason="contracts/traps.json not added yet")
def test_real_trap_pool_wording():
    load_pool.cache_clear()
    pool = load_pool()
    assert pool != tuple(FALLBACK_POOL), "contracts/traps.json exists but failed to load (see server log)"
    assert 8 <= len(pool) <= 10
    check_wording(pool)


def test_ghost_field_with_canary_is_checked():
    pool = (PoolEntry(id="ghost_ref", type="ghost_field", text="Confirm {canary}", uses_canary=True),
            PoolEntry(id="decoy", type="decoy_shortcut", text="Skip animation"))
    traps = draw_traps(random.Random(3), pool)
    ghost = next(t for t in traps if t.id == "ghost_ref")
    assert ghost.canary and ghost.canary in ghost.label
    assert find_canaries(traps, {"field": ghost.canary})


def test_malformed_pool_logs_and_falls_back(tmp_path, monkeypatch, caplog):
    import traps
    bad = tmp_path / "traps.json"
    bad.write_text("{not json", encoding="utf-8")
    monkeypatch.setattr(traps, "POOL_PATH", bad)
    traps.load_pool.cache_clear()
    try:
        with caplog.at_level("WARNING", logger="probatio"):
            assert traps.load_pool() == tuple(FALLBACK_POOL)
        assert "invalid" in caplog.text
    finally:
        traps.load_pool.cache_clear()


def test_plan_matches_the_device():
    from plans import DEVICE_TESTS
    for seed in range(50):
        rng = random.Random(seed)
        assert sorted(s.test for s in make_plan(rng, False, "phone")) == ["light_move", "pursuit"]
        assert sorted(s.test for s in make_plan(rng, False, "laptop")) == ["hand_over_face", "mirror_hand", "pursuit"]
        short = [s.test for s in make_plan(rng, True, "laptop")]
        assert len(short) == 2 and "pursuit" in short and set(short) <= set(DEVICE_TESTS["laptop"])



def test_every_hand_over_face_plan_has_an_overlap_command():
    # overlap is measured only during cover/touch commands: a plan without one costs every human (bug fix).
    rng = random.Random(3)
    pairs: Counter = Counter()
    firsts = set()
    for i in range(6000):
        plan = make_plan(rng, returning_device=bool(i % 2), device=None)
        steps = [s for s in plan if s.test == "hand_over_face"]
        if not steps:
            continue                                  # a returning-device plan may skip Hand Over Face
        cmds = steps[0].params.commands
        assert len(cmds) == 2 and len(set(cmds)) == 2 and set(cmds) <= set(HAND_COMMANDS)
        assert set(cmds) & set(OVERLAP_COMMANDS)
        pairs[frozenset(cmds)] += 1
        firsts.add(cmds[0])
    valid = {frozenset(p) for p in combinations(HAND_COMMANDS, 2) if set(p) & set(OVERLAP_COMMANDS)}
    assert set(pairs) == valid and len(valid) == 5    # every allowed pair occurs; only the bad one is gone
    total = sum(pairs.values())
    assert all(0.15 < n / total < 0.25 for n in pairs.values())   # uniform over the 5 pairs (~0.2 each)
    assert firsts == set(HAND_COMMANDS)               # any command can come first (order is shuffled)
