"""Phase 3b on SYNTHETIC data: collusion rings (TC-06) and item harvesting (TC-15).
Collusion threshold chosen on a validation cohort so that at most 1% of honest SESSIONS appear in any flagged pair
(a first run calibrated per pair at 0.1%, which flagged 10% of honest sessions; D-050), then
measured once on a separate test cohort that also has heavier-edited rings (an unseen variant).
Run: python3 studies/phase3b_collusion_harvest.py -> results/phase3/collusion_harvest.json"""
import json
import os
import sys

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from twin import adversary as A, integrity as I  # noqa: E402
from twin.stats import wilson  # noqa: E402


def rate(k, n):
    lo, hi = wilson(k, n)
    return {"value": k / n if n else None, "ci_low": lo, "ci_high": hi, "k": int(k), "n": int(n)}


def main():
    vrows = A.collusion_cohort(1500, 60, seed=11)
    hon = [(a, b, c, d) for a, b, c, d, l in vrows if l == "honest"]
    best = {}
    for p in I.collusion_pairs(hon, 0.0):
        for x in (p["a"], p["b"]):
            best[x] = max(best.get(x, 0), p["similarity"])
    maxsim = np.sort([best.get(a, 0) for a, *_ in hon])
    thr = float(maxsim[int(np.ceil(0.99 * len(maxsim))) - 1]) + 1e-9
    res = {"synthetic": True, "session_fpr_target": 0.01, "threshold": thr}
    for name, rows in (("test_seen", A.collusion_cohort(1500, 80, seed=12)),
                       ("test_heavy_edit", A.collusion_cohort(1500, 80, seed=13, edit_rate=(0.15, 0.3)))):
        sims = I.pair_similarities(rows)
        ring = [s for s, r, h in sims if r]
        hon = [s for s, r, h in sims if h]
        pairs = I.collusion_pairs([(a, b, c, d) for a, b, c, d, _ in rows], thr)
        lab = {a: l for a, _, _, _, l in rows}
        members = [a for a, l in lab.items() if l != "honest"]
        caught = {p["a"] for p in pairs if lab[p["a"]] != "honest" and lab[p["a"]] == lab[p["b"]]} | \
                 {p["b"] for p in pairs if lab[p["b"]] != "honest" and lab[p["a"]] == lab[p["b"]]}
        honest_flagged = {x for p in pairs for x in (p["a"], p["b"]) if lab[x] == "honest"}
        n_honest = sum(1 for l in lab.values() if l == "honest")
        res[name] = {"ring_pair_recall": rate(sum(s >= thr for s in ring), len(ring)),
                     "honest_pair_fpr": rate(sum(s >= thr for s in hon), len(hon)),
                     "ring_member_recall": rate(len(caught), len(members)),
                     "honest_sessions_flagged": rate(len(honest_flagged), n_honest)}
    acc = A.harvesting_accounts(5000, 100, seed=21)
    flagged = {a[0] for a in I.harvesting_flags(acc)}
    res["harvesting"] = {"rule": I.HARVEST_RULE,
                         "recall": rate(sum(a[0] in flagged for a in acc if a[4] == "TC-15"), sum(a[4] == "TC-15" for a in acc)),
                         "fpr": rate(sum(a[0] in flagged for a in acc if a[4] == "honest"), sum(a[4] == "honest" for a in acc)),
                         "note": "rule set by hand before this run; harvesting simulator is crude, so this only checks the rule works"}
    os.makedirs(os.path.join(ROOT, "results/phase3"), exist_ok=True)
    json.dump(res, open(os.path.join(ROOT, "results/phase3/collusion_harvest.json"), "w"), indent=1)
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
