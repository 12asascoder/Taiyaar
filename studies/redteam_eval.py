"""Score consented red-team coding sessions (docs/collection_plan.md, study 1). Evaluation only, never training.

Usage: python3 studies/redteam_eval.py labels.csv [var/twin.db]
labels.csv has the header: participant,session_id,condition   (condition: honest, cheat or disguise)
It reports the share of each condition that the released detector would send to review: for honest sessions that is
the false-positive rate, for the others it is recall. Intervals are Wilson 95% and ignore that sessions from one
person are correlated, so read them as too narrow when participants have several sessions.
"""
import csv
import json
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from twin import integrity  # noqa: E402
from twin.stats import wilson  # noqa: E402

CONDITIONS = ("honest", "cheat", "disguise")


def evaluate(labels, sessions, score, threshold):
    """labels: rows of dicts; sessions: {session_id: events}; score: events -> float."""
    out, missing = {c: {"k": 0, "n": 0, "participants": set()} for c in CONDITIONS}, []
    for row in labels:
        ev = sessions.get(row["session_id"])
        if row["condition"] not in out:
            raise ValueError(f"unknown condition {row['condition']!r}")
        if not ev or not any(e["type"] == "submitted" for e in ev):
            missing.append(row["session_id"])
            continue
        c = out[row["condition"]]
        c["n"] += 1
        c["k"] += score(ev) >= threshold
        c["participants"].add(row["participant"])
    report = {}
    for name, c in out.items():
        lo, hi = wilson(c["k"], c["n"])
        report[name] = {"flagged": int(c["k"]), "sessions": c["n"], "participants": len(c["participants"]),
                        "rate": c["k"] / c["n"] if c["n"] else None, "ci95": [lo, hi]}
    return {"conditions": report, "missing_or_unsubmitted": missing}


def load_sessions(db):
    sessions = {}
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    for eid, fam, typ, ts, payload in con.execute(
            "SELECT event_id, family, type, ts, payload FROM events WHERE synthetic=0 AND family IN "
            "('editor','focus','session') AND type != 'response' ORDER BY ts"):
        p = json.loads(payload)
        if p.get("session_id"):
            sessions.setdefault(p["session_id"], []).append(
                {"event_id": eid, "family": fam, "type": typ, "ts": ts, "payload": p})
    return sessions


if __name__ == "__main__":
    rel = json.loads((ROOT / "models/integrity_release.json").read_text())
    model = integrity.GBM.from_json((ROOT / "models/integrity_gbm.json").read_text())
    with open(sys.argv[1], newline="") as f:
        rows = list(csv.DictReader(f))
    db = sys.argv[2] if len(sys.argv) > 2 else ROOT / "var/twin.db"
    # ponytail: no leaked-answer bank here, so bank similarity features are empty, as for a new item
    result = evaluate(rows, load_sessions(db), lambda ev: float(model.predict(integrity.features(ev)[None])[0]),
                      rel["threshold"])
    print(json.dumps({"detector_sha256": rel["model_sha256"], "threshold": rel["threshold"], **result}, indent=1))
