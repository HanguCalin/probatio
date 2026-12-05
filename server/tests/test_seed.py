import random

from seed import seed


def test_seed_produces_separated_humans_and_bots(calib_client):
    rows = seed(calib_client, 8, random.Random(7))
    humans = [r["humanness"] for r in rows if r["actor"] == "human"]
    bots = [r["humanness"] for r in rows if r["actor"] != "human"]
    assert min(humans) > max(bots)
    assert len(calib_client.get("/leaderboard").json()) == 8
