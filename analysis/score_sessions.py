"""End-to-end server decision for each human session, under one or more weights files.

Usage (repo root, with the server's requirements installed):
  node analysis/score_sessions.mjs > /tmp/sessions.json
  python analysis/score_sessions.py /tmp/sessions.json server/scoring_weights.json [other_weights.json ...]

Each session is scored as a low-risk check with pursuit and Mirror Hand planned (the capture page, not an app plan). A test whose features
are incomplete counts as skipped (fallback floor), as on the server.
"""

from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))

import scoring  # noqa: E402

PLANNED = ["pursuit", "mirror_hand"]


def main() -> None:
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    sessions: dict[str, dict[str, dict]] = {}
    for item in json.loads(Path(sys.argv[1]).read_text()):
        sessions.setdefault(item["name"], {})[item["test"]] = item["features"]
    for path in sys.argv[2:]:
        w = scoring.load_weights(path)
        print(f"== {path}")
        decisions = Counter()
        for name, tests in sessions.items():
            results = {t: tests[t] for t in PLANNED if t in tests and scoring.is_complete(t, tests[t], w)}
            out = scoring.score(
                scoring.ScoreInput(risk="low", planned_tests=PLANNED, results=results,
                                   passive=tests.get("passive", {}), trap_fields={}, traps=[]),
                w,
            )
            decisions[out.decision] += 1
            print(f"  {name:20} {out.humanness:.2f} {out.decision}")
        print("  " + ", ".join(f"{k} {v}" for k, v in sorted(decisions.items())))


if __name__ == "__main__":
    main()
