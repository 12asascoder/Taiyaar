"""Phase 2 exit test, part 2: check the item model on real responses (dataset D-REAL-IRT-PUB, offline evaluation only).

Data: LSAT7 and SAT12 from the R package mirt 1.49 (CRAN, sha256 below). Not used to calibrate any assessment.
SAT12 is scored with the key printed in mirt's SAT12.Rd; code 8 (missing) becomes missing, not wrong.

Pass rule, fixed before the first run: for each dataset
  1. the sampler converges (R-hat < 1.05, ESS >= 100, after at most one refit),
  2. the sum-score variance predictive p-value lies in [0.05, 0.95],
  3. the held-out log predictive gain over the independent-items baseline has a 95% interval above 0.
Holdout: 20% of persons, seed 0.

Run: python3 studies/phase2_realdata.py   ->  results/phase2/realdata.json
"""
import hashlib
import json
import os
import sys
import time
import warnings

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from twin import irt  # noqa: E402

TARBALL = os.path.join(ROOT, "data/raw/mirt_1.49/mirt_1.49.tar.gz")
TARBALL_SHA256 = "1687d7b4fb5d239f6ebe126dcefb460766c10d212808ebd8b281798c25d6e78e"
DATA_DIR = os.path.join(ROOT, "data/raw/mirt_1.49/mirt/data")
SAT12_KEY = [1, 4, 5, 2, 3, 1, 2, 1, 3, 1, 2, 4, 2, 1, 5, 3, 4, 4, 1, 4, 3, 3, 4, 1, 3, 5, 1, 3, 1, 5, 4, 5]


def load():
    import rdata
    assert hashlib.sha256(open(TARBALL, "rb").read()).hexdigest() == TARBALL_SHA256, "tarball changed"
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")   # rdata: "Unknown encoding. Assumed ASCII." (numeric data only)
        lsat = rdata.read_rda(os.path.join(DATA_DIR, "LSAT7.RData"))["LSAT7"].to_numpy()
        sat = rdata.read_rda(os.path.join(DATA_DIR, "SAT12.RData"))["SAT12"].to_numpy()
    lsat7 = np.repeat(lsat[:, :5], lsat[:, 5].astype(int), axis=0)            # expand pattern counts
    sat12 = np.where(sat == 8, np.nan, (sat == np.array(SAT12_KEY)).astype(float))
    assert lsat7.shape == (1000, 5) and sat12.shape == (600, 32)
    return {"LSAT7": lsat7, "SAT12": sat12}


def check(Y, seed=0):
    rng = np.random.default_rng(seed)
    idx = rng.permutation(len(Y))
    n_test = len(Y) // 5
    test, train = Y[idx[:n_test]], Y[idx[n_test:]]
    post, diag, ok = irt.fit_2pl_converged(train, seed=seed)
    A, B = irt.pooled(post["a"]), irt.pooled(post["b"])
    ppc = irt.ppc(post, train, seed=seed)
    bt = irt.heldout_backtest(post, train, test, seed=seed)
    rel = [irt.marginal_reliability(a, b, np.random.default_rng([seed, i]))
           for i, (a, b) in enumerate(zip(irt.pooled(post["a"], 100), irt.pooled(post["b"], 100)))]
    p = ppc["ppp_sum_score_variance"]
    gates = {"converged": bool(ok), "ppc_in_band": 0.05 <= p <= 0.95, "backtest_beats_baseline": bt["ci_low"] > 0}
    return {"n_persons": len(Y), "n_items": Y.shape[1], "n_train": len(train), "n_test": n_test,
            "missing_share": float(np.isnan(Y).mean()), "observed_p_correct": np.nanmean(train, 0).round(3).tolist(),
            "diagnostics": diag, "n_iter": post["n_iter"], "mh_accept": post["mh_accept"],
            "a_mean": A.mean(0).round(3).tolist(), "a_95": np.quantile(A, [0.025, 0.975], 0).round(3).tolist(),
            "d_mean": (B / A).mean(0).round(3).tolist(),
            "expected_p_correct": irt.expected_p_correct(A, B).mean(0).round(3).tolist(),
            "reliability": {"mean": float(np.mean(rel)), "ci95": np.quantile(rel, [0.025, 0.975]).tolist()},
            "ppc": ppc, "backtest": bt, "gates": gates, "pass": all(gates.values())}


def main():
    t0 = time.time()
    report = {"generated_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "synthetic": False, "dataset": "D-REAL-IRT-PUB",
              "use": "offline evaluation only", "model_version": irt.MODEL_VERSION,
              "irt_source_sha256": hashlib.sha256(open(irt.__file__, "rb").read()).hexdigest(),
              "tarball_sha256": TARBALL_SHA256, "results": {k: check(Y) for k, Y in load().items()}}
    report["wall_s"] = round(time.time() - t0, 1)
    os.makedirs(os.path.join(ROOT, "results/phase2"), exist_ok=True)
    with open(os.path.join(ROOT, "results/phase2/realdata.json"), "w") as f:
        json.dump(report, f, indent=1)
    for k, r in report["results"].items():
        print(k, "pass" if r["pass"] else "FAIL", r["gates"], r["diagnostics"], r["ppc"], r["backtest"],
              "rel", r["reliability"], "n_iter", r["n_iter"])
    print("wall_s", report["wall_s"])


if __name__ == "__main__":
    main()
