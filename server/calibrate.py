"""Calibration helper (H16): re-score finished sessions with a weights file and see what changes.

    python calibrate.py report [--weights FILE] [--limit N]       # per-actor table + misclassified sessions
    python calibrate.py export out.csv [--weights FILE] [--limit N]   # one row per session, for the notebook

Reads finished sessions from DATABASE_URL (.env), or --db URL (e.g. the one `python devdb.py` prints); label sessions with `actor` by running the server with
CALIBRATION_MODE=true. --weights defaults to scoring_weights.json (what the server uses). Read-only:
nothing is written to the database.
"""

import argparse
import csv
import sys
from collections import Counter
from pathlib import Path
from statistics import mean
from typing import Any, Iterable

from models import FAMILIES
from scoring import (PASSIVE_FAMILIES, TEST_FAMILY, TEXTS, WEIGHTS_PATH, Weights, WeightsError, load_weights, score,
                     score_input)
from store import SessionRecord
from traps import TRIP_TYPES

DECISIONS = ("pass", "step_up", "escalate")


def columns() -> list[str]:
    cols = ["session_id", "finished_at", "actor", "trigger", "risk", "plan",
            "stored_decision", "stored_humanness", "stored_weights", "decision", "humanness", "weights"]
    cols += [f"family_{f}" for f in FAMILIES]
    cols += [f"sig_{t}" for t in TEST_FAMILY]
    cols += [f"sig_{feat}" for fam in PASSIVE_FAMILIES for feat in TEXTS[fam]]
    cols += [f"sig_trap_{t}" for t in ("canary", *TRIP_TYPES)]
    cols += [f"{t}.{feat}" for t in TEST_FAMILY for feat in TEXTS[t]]
    cols += [f"passive.{feat}" for fam in PASSIVE_FAMILIES for feat in TEXTS[fam]]
    return cols


def rescore(recs: Iterable[SessionRecord], w: Weights) -> list[dict[str, Any]]:
    """One flat row per session: labels, the stored decision, the decision under `w`, every signal and feature."""
    rows = []
    for rec in recs:
        out = score(score_input(rec), w)
        stored = rec.decision or {}
        row: dict[str, Any] = {
            "session_id": rec.id, "finished_at": rec.finished_at.isoformat() if rec.finished_at else "",
            "actor": rec.actor or "", "trigger": rec.trigger, "risk": rec.risk,
            "plan": "+".join(s["test"] for s in rec.plan),
            "stored_decision": stored.get("decision", ""), "stored_humanness": stored.get("humanness", ""),
            "stored_weights": stored.get("weights") or "",
            "decision": out.decision, "humanness": out.humanness, "weights": w.id,
        }
        row |= {f"family_{f}": v for f, v in out.families.items()}
        for s in out.signals:
            key = "sig_" + s.source.replace(":", "_")
            row[key] = min(row.get(key, 0.0), s.score) if s.source.startswith("trap:") else s.score
        for t in TEST_FAMILY:
            for feat in TEXTS[t]:
                row[f"{t}.{feat}"] = rec.results.get(t, {}).get(feat)
        for fam in PASSIVE_FAMILIES:
            for feat in TEXTS[fam]:
                row[f"passive.{feat}"] = (rec.passive or {}).get(feat)
        rows.append(row)
    return rows


def write_csv(rows: list[dict[str, Any]], path: str | Path) -> None:
    with open(path, "w", newline="", encoding="utf-8") as f:
        out = csv.DictWriter(f, fieldnames=columns(), restval="")
        out.writeheader()
        out.writerows({k: ("" if v is None else v) for k, v in r.items()} for r in rows)


def report(rows: list[dict[str, Any]], w: Weights) -> str:
    if not rows:
        return "No finished sessions yet. Play some with CALIBRATION_MODE=true (or run python seed.py)."
    lines = [f"Weights {w.id}: {len(rows)} finished sessions, "
             f"{sum(r['decision'] != r['stored_decision'] for r in rows)} decisions differ from the stored ones.", "",
             f"{'actor':<12} {'n':>4} {'mean':>6} {'min':>6} {'max':>6}   " + " ".join(f"{d:>8}" for d in DECISIONS)]
    for actor in sorted({r["actor"] for r in rows}):
        group = [r for r in rows if r["actor"] == actor]
        h = [r["humanness"] for r in group]
        counts = Counter(r["decision"] for r in group)
        lines.append(f"{actor or '(none)':<12} {len(group):>4} {mean(h):>6.3f} {min(h):>6.3f} {max(h):>6.3f}   "
                     + " ".join(f"{counts[d]:>8}" for d in DECISIONS))

    bots_passed = [r for r in rows if r["actor"] not in ("", "human") and r["decision"] == "pass"]
    humans_stopped = [r for r in rows if r["actor"] == "human" and r["decision"] != "pass"]
    for title, bad in (("Bots that passed", bots_passed), ("Humans that did not pass", humans_stopped)):
        lines += ["", f"{title}: {len(bad)}"]
        for r in bad[:10]:
            fams = " ".join(f"{f}={r[f'family_{f}']:+.2f}" for f in FAMILIES)
            lines.append(f"  {r['session_id'][:8]} {r['actor']:<11} {r['risk']:<4} {r['humanness']:.3f} "
                         f"{r['decision']:<8} {fams}")
        if len(bad) > 10:
            lines.append(f"  … {len(bad) - 10} more (see the CSV export)")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("command", choices=("report", "export"))
    ap.add_argument("out", nargs="?", help="CSV path (export only)")
    ap.add_argument("--weights", default=str(WEIGHTS_PATH), help="weights file to score with")
    ap.add_argument("--db", help="database URL (default: DATABASE_URL from .env)")
    ap.add_argument("--limit", type=int, default=None, help="only the latest N finished sessions")
    args = ap.parse_args(argv)
    if args.command == "export" and not args.out:
        ap.error("export needs an output path, e.g. python calibrate.py export sessions.csv")
    if args.limit is not None and args.limit < 1:
        ap.error("--limit must be at least 1")

    try:
        w = load_weights(args.weights)
    except WeightsError as e:
        print(e, file=sys.stderr)
        return 2

    url = args.db
    if not url:
        from config import get_settings
        cfg = get_settings()
        if not cfg.has_database:
            print("DATABASE_URL is not set in .env: pass --db <url> (python devdb.py prints one)", file=sys.stderr)
            return 2
        url = cfg.database_url
    import psycopg
    from psycopg_pool import PoolTimeout
    from pg_store import PgStore
    store = PgStore(url, timeout=15)
    try:
        rows = rescore(store.finished_sessions(args.limit), w)
    except (psycopg.Error, PoolTimeout) as e:
        print(f"cannot read sessions from the database ({type(e).__name__}): check the URL, and run "
              f"python migrate.py first", file=sys.stderr)
        return 2
    finally:
        store.close()

    if args.command == "export":
        write_csv(rows, args.out)
        print(f"wrote {len(rows)} sessions to {args.out} (weights {w.id})")
    else:
        print(report(rows, w))
    return 0


if __name__ == "__main__":
    sys.exit(main())
