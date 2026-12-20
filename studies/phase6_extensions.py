"""Phase 6 validation on SYNTHETIC data with known truth: exposure model recovery, causal estimator recovery,
and Monte Carlo funnel against its closed form. Gates fixed before running:
  exposure: 95% bootstrap intervals for Weibull shape and scale cover the truth in 88–99% of 100 replications
  causal:   IPW and regression 95% intervals cover the true effect in 88–99% of 100 replications, and the
            naive difference is biased (its interval misses the truth in most replications)
  funnel:   Monte Carlo pass rate within 0.01 of the closed form
Run: python3 studies/phase6_extensions.py -> results/phase6/validation.json
"""
import json
import os
import sys
import time

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from twin import exposure, funnel  # noqa: E402
from twin.stats import ndtr, wilson  # noqa: E402

REPS = 100


def main():
    t0 = time.time()
    res = {"generated_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "synthetic": True}
    # exposure
    K, S = 1.5, 2000.0
    cov_k = cov_s = 0
    for r in range(REPS):
        x, ev = exposure.simulate(200, K, S, seed=r)
        f = exposure.weibull_fit_ci(x, ev, seed=r, n_boot=200)
        cov_k += f["shape_ci"][0] <= K <= f["shape_ci"][1]
        cov_s += f["scale_ci"][0] <= S <= f["scale_ci"][1]
    res["exposure"] = {"truth": {"shape": K, "scale": S}, "items_per_rep": 200, "reps": REPS,
                       "shape_cov95": [cov_k / REPS, *wilson(cov_k, REPS)],
                       "scale_cov95": [cov_s / REPS, *wilson(cov_s, REPS)]}
    res["exposure"]["pass"] = bool(all(0.88 <= res["exposure"][k][0] <= 0.99 for k in ("shape_cov95", "scale_cov95")))
    # causal
    EFF = 0.5
    cov = {"ipw": 0, "regression": 0, "naive": 0}
    est = {"ipw": [], "regression": [], "naive": []}
    for r in range(REPS):
        X, t, y = funnel.simulate_observational(2000, EFF, seed=r)
        for m in ("ipw", "regression"):
            a = funnel.ate(X, t, y, m, seed=r, n_boot=200)
            cov[m] += a["ci_low"] <= EFF <= a["ci_high"]
            est[m].append(a["value"])
        d = y[t == 1].mean() - y[t == 0].mean()
        se = np.sqrt(y[t == 1].var() / (t == 1).sum() + y[t == 0].var() / (t == 0).sum())
        cov["naive"] += d - 1.96 * se <= EFF <= d + 1.96 * se
        est["naive"].append(d)
    res["causal"] = {"true_effect": EFF, "n": 2000, "reps": REPS,
                     **{m: {"mean_estimate": float(np.mean(est[m])), "cov95": cov[m] / REPS,
                            "cov95_ci": list(wilson(cov[m], REPS))} for m in est}}
    res["causal"]["pass"] = bool(all(0.88 <= res["causal"][m]["cov95"] <= 0.99 for m in ("ipw", "regression"))
                             and res["causal"]["naive"]["cov95"] < 0.5)
    # funnel
    rel, cut = 0.8, 0.5
    mc = funnel.simulate_funnel(5000, cut, rel, seed=0)
    closed = float(1 - ndtr(np.array(cut / np.sqrt(1 + (1 - rel) / rel))))
    res["funnel"] = {"mc_pass": mc["pass"], "closed_form_pass": closed, "pass": bool(abs(mc["pass"]["value"] - closed) < 0.01),
                     "example_with_group_shift_0.3": funnel.simulate_funnel(5000, cut, rel, group_shift=-0.3, seed=1)}
    res["wall_s"] = round(time.time() - t0, 1)
    os.makedirs(os.path.join(ROOT, "results/phase6"), exist_ok=True)
    json.dump(res, open(os.path.join(ROOT, "results/phase6/validation.json"), "w"), indent=1)
    print(json.dumps({k: v for k, v in res.items() if k != "funnel"}, indent=1))
    print("funnel", res["funnel"]["mc_pass"], closed, res["funnel"]["pass"])
    print("example", {k: v for k, v in res["funnel"]["example_with_group_shift_0.3"].items()})


if __name__ == "__main__":
    main()
