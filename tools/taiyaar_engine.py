"""Bridge from Taiyaar to the Taiyaar Agent engine. Reads JSON on stdin, writes JSON on stdout.

Input:  {"events": [{"family", "type", "ts", "payload"}...]}   coding-editor events (timing and sizes only)
Output: the released integrity detector's review of that coding session.

Same model, threshold and release gate as twin.gateway.integrity_review. It never decides anything (rule 4): in a
real assessment a score at or above the threshold only proposes a human review, and only if the detector passed its
release gate. Here the learner sees their own session's result for practice.
"""
import json
import os
import sys
from pathlib import Path

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from twin import integrity, trust  # noqa: E402

MODELS = Path(ROOT, "models")


def review(events):
    rel = json.loads(Path(MODELS, "integrity_release.json").read_text())
    gate = trust.detector_release_allowed(trust.integrity_score(rel))
    model = integrity.GBM.from_json(Path(MODELS, "integrity_gbm.json").read_text())
    x = integrity.features(events)
    f = dict(zip(integrity.FEATURES, x.tolist()))
    score = float(model.predict(x[None])[0])
    above = score >= rel["threshold"]
    return {
        "model": f"Taiyaar Agent integrity detector ({rel['chosen']}, sha256 {rel['model_sha256'][:12]})",
        "score": round(score, 3), "threshold": round(rel["threshold"], 3), "above_threshold": above,
        "shadow": not gate["allowed"], "gate_reasons": gate["reasons"],
        "evidence": integrity.evidence(x) if above else [],
        "signals": {"paste_share": round(f["paste_share"], 3), "pastes": int(f["n_paste"]), "left_editor": int(f["n_blur"]),
                    "away_share": round(f["blur_share"], 3),
                    "keystroke_variation": None if f["key_cv"] != f["key_cv"] else round(f["key_cv"], 3)},
        "limitation": rel["limitation"],
        "evidence_kind": "synthetic sessions only (no consented human red-team data yet)",
    }


if __name__ == "__main__":
    body = json.load(sys.stdin)
    ev = body.get("events") or []
    if not isinstance(ev, list) or not ev or len(ev) > 20000:
        print(json.dumps({"error": "events must be a non-empty list"}))
        sys.exit(2)
    try:
        print(json.dumps(review(ev)))
    except (KeyError, TypeError, ValueError) as e:
        print(json.dumps({"error": f"bad events: {e}"}))
        sys.exit(2)
