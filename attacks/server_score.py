"""Scores feature objects with the server's real rules (server/scoring.py), for the attack matrix.

Usage (from the repo root, with the server's requirements installed in the active Python):
  node attacks/score_pursuit.mjs trace.json > feats.json      # or any file with {"test", "features"}
  python attacks/server_score.py feats.json [more.json ...]
  python attacks/server_score.py --weights other_weights.json feats.json   (first argument; compare another rule set, e.g. weights_proposed.json)

Each input file holds one object {"test": "...", "features": {...}} or a list of them. A file written
by score_pursuit.mjs (pursuit features at the top level) is accepted too. Test "passive" scores the
passive features per family (behaviour, env): strongest positive + strongest negative, as the server does.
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
    args = sys.argv[1:]
    w = None
    if args[:1] == ["--weights"]:
        if len(args) < 2:
            sys.exit(__doc__)
        w = scoring.load_weights(args[1])
        args = args[2:]
    if not args:
        sys.exit(__doc__)
    for path in args:
        for item in items(json.loads(Path(path).read_text())):
            name = item.get("name", path)
            if item["test"] == "passive":
                sigs = scoring.passive_signals(item["features"], w)
                fams = scoring.family_scores(sigs)
                for fam in scoring.PASSIVE_FAMILIES:
                    print(f"{name} [passive/{fam}] -> {fams[fam]:+.1f}")
                    for s in (s for s in sigs if s.family == fam):
                        for weight, reason in s.reasons:
                            print(f"    {weight:+.1f}  {reason}")
                continue
            sig = scoring.signal_for_test(item["test"], item["features"], w)
            print(f"{name} [{item['test']}] -> {sig.score:+.1f}")
            for weight, reason in sig.reasons:
                print(f"    {weight:+.1f}  {reason}")


if __name__ == "__main__":
    main()
