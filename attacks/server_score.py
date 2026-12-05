"""Scores feature objects with the server's real rules (server/scoring.py), for the attack matrix.

Usage (from the repo root, with the server's requirements installed in the active Python):
  node attacks/score_pursuit.mjs trace.json > feats.json      # or any file with {"test", "features"}
  python attacks/server_score.py feats.json [more.json ...]

Each input file holds one object {"test": "...", "features": {...}} or a list of them. A file written
by score_pursuit.mjs (pursuit features at the top level) is accepted too.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))

import scoring  # noqa: E402  (needs the path above)

CONTRACT_KEYS = {"pursuit": ("lag_ms", "overshoot", "corrections", "err_var")}


def items(obj: object) -> list[dict]:
    if isinstance(obj, list):
        return [x for o in obj for x in items(o)]
    if isinstance(obj, dict) and "features" in obj:
        return [obj]
    if isinstance(obj, dict) and "lag_ms" in obj:  # score_pursuit.mjs output
        name = obj.get("attack", "trace")
        return [{"name": name, "test": "pursuit", "features": {k: obj[k] for k in CONTRACT_KEYS["pursuit"]}}]
    return []


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    for path in sys.argv[1:]:
        for item in items(json.loads(Path(path).read_text())):
            sig = scoring.signal_for_test(item["test"], item["features"])
            print(f"{item.get('name', path)} [{item['test']}] -> {sig.score:+.1f}")
            for weight, reason in sig.reasons:
                print(f"    {weight:+.1f}  {reason}")


if __name__ == "__main__":
    main()
