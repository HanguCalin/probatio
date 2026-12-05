"""Fill the database with fake finished sessions (humans and bots) so the leaderboard and stage view have data.
Usage: python seed.py [count]   (uses DATABASE_URL from .env; runs migrations first)
Dev tool: needs requirements-dev.txt (it drives the API through FastAPI's TestClient)."""

import random
import sys
from typing import Any

from fastapi.testclient import TestClient

from config import get_settings
from main import create_app
from migrate import migrate
from tests.examples import AGENT_PASSIVE, BOT, BOT_PASSIVE, HUMAN, HUMAN_PASSIVE


def jitter(features: dict[str, Any], rng: random.Random, spread: float = 0.25) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for k, v in features.items():
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            out[k] = v
        else:
            out[k] = round(v * rng.uniform(1 - spread, 1 + spread), 3)
    return out


def seed(client: TestClient, count: int, rng: random.Random) -> list[dict[str, Any]]:
    kinds = [
        ("human", HUMAN, HUMAN_PASSIVE),
        ("smart_bot", BOT, BOT_PASSIVE),
        ("browser_use", {}, AGENT_PASSIVE),
        ("replay", {**HUMAN, "light_move": BOT["light_move"]}, HUMAN_PASSIVE),
    ]
    finished = []
    for i in range(count):
        actor, results, passive = kinds[i % len(kinds)]
        s = client.post("/sessions", json={"trigger": rng.choice(["login", "payment", "agent"]),
                                           "risk": "low", "actor": actor}).json()
        sid, nonce = s["session_id"], s["nonce"]
        for step in s["plan"]:
            if step["test"] in results:
                client.post(f"/sessions/{sid}/results", json={
                    "nonce": nonce, "test": step["test"], "features": jitter(results[step["test"]], rng),
                    "client_duration_ms": rng.randint(6000, 20000)})
        client.post(f"/sessions/{sid}/signals", json={"nonce": nonce, "passive": passive, "trap_fields": {}})
        finished.append(client.post(f"/sessions/{sid}/finish", json={"nonce": nonce}).json() | {"actor": actor})
    return finished


if __name__ == "__main__":
    cfg = get_settings()
    if not cfg.has_database:
        sys.exit("DATABASE_URL is not set in .env (seeding the in-memory store would be lost immediately)")
    migrate(cfg.database_url)
    cfg = cfg.model_copy(update={"calibration_mode": True})
    with TestClient(create_app(cfg)) as c:
        rows = seed(c, int(sys.argv[1]) if len(sys.argv) > 1 else 20, random.Random())
    for r in rows:
        print(f"{r['actor']:<12} {r['humanness']:.3f}  {r['decision']}")
