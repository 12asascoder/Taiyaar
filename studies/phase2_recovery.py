"""Phase 2 exit test, part 1: recover known parameters in simulation (requirement F-09).

All data here is synthetic. For each replication: draw true item parameters, simulate candidates, fit,
and check whether the posterior intervals contain the truth.

Gate (set in Phase 0, before running): at N = 1000 persons, J = 20 items, 50 replications, the 90% intervals
for discrimination a and difficulty d each cover the truth between 85% and 95% of the time.

Run: python3 studies/phase2_recovery.py   ->  results/phase2/recovery.json
"""
import hashlib
import json
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from twin import irt  # noqa: E402
from twin.stats import interval  # noqa: E402

CONDITIONS = [{"name": "main", "N": 1000, "J": 20, "reps": 50, "gate": True},
              {"name": "small_pilot", "N": 300, "J": 20, "reps": 50, "gate": False}]
GATE = (0.85, 0.95)


def covered(draws, truth, level):
    lo, hi = interval(draws, level)
    return (lo <= truth) & (truth <= hi)


def one_rep(args):
    import torch
    torch.set_num_threads(1)
    cond, r = args
    rng = np.random.default_rng([r, 0])
    J = cond["J"]
    a, d = np.exp(rng.normal(0, 0.3, J)), rng.normal(0, 1, J)
    beta, alpha = rng.normal(4, 0.5, J), rng.uniform(1.5, 3, J)
    sim = irt.simulate(a, d, cond["N"], seed=[r, 1], beta=beta, alpha=alpha)
    post, _, _ = irt.fit_2pl_converged(sim["Y"], seed=r)      # same fitting path as production calibration
    rt = irt.fit_rt(np.log(sim["T"]), seed=r)
    A, B = irt.pooled(post["a"]), irt.pooled(post["b"])
    D = B / A
    BE, AL = irt.pooled(rt["beta"]), irt.pooled(rt["alpha"])
    diag = irt.diagnostics({"a": post["a"], "d": post["b"] / post["a"]})
    rel_draws = [irt.marginal_reliability(x, y, np.random.default_rng([r, 2, i]))
                 for i, (x, y) in enumerate(zip(irt.pooled(post["a"], 100), irt.pooled(post["b"], 100)))]
    rel_true = irt.marginal_reliability(a, a * d, np.random.default_rng([r, 3]), m=20000)
    out = {"rhat_max": diag["rhat_max"], "ess_min": diag["ess_min"], "mh_accept": post["mh_accept"],
           "n_iter": post["n_iter"],
           "rt_rhat_max": irt.diagnostics({"beta": rt["beta"], "alpha": rt["alpha"]})["rhat_max"],
           "rel_true": rel_true, "rel_mean": float(np.mean(rel_draws)),
           "rel_cov95": bool(covered(np.array(rel_draws), rel_true, 0.95))}
    for name, draws, truth in [("a", A, a), ("d", D, d), ("beta", BE, beta), ("alpha", AL, alpha)]:
        out[name] = {"cov90": float(covered(draws, truth, 0.90).mean()),
                     "cov95": float(covered(draws, truth, 0.95).mean()),
                     "bias": float((draws.mean(0) - truth).mean()),
                     "rmse": float(np.sqrt(((draws.mean(0) - truth) ** 2).mean()))}
    return out


def boot_ci(x, seed=0, n=5000):
    """Cluster bootstrap over replications (items within a replication are not independent)."""
    rng = np.random.default_rng(seed)
    x = np.asarray(x)
    lo, hi = interval(np.array([x[rng.integers(0, len(x), len(x))].mean() for _ in range(n)]))
    return [float(lo), float(hi)]


def main():
    src = open(irt.__file__, "rb").read()
    report = {"generated_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "synthetic": True,
              "model_version": irt.MODEL_VERSION, "irt_source_sha256": hashlib.sha256(src).hexdigest(),
              "gate": {"coverage90_band": GATE, "condition": "main", "params": ["a", "d"]}, "conditions": {}}
    t0 = time.time()
    with ProcessPoolExecutor(max_workers=max(1, (os.cpu_count() or 2) - 1)) as ex:
        for cond in CONDITIONS:
            reps = list(ex.map(one_rep, [(cond, r) for r in range(cond["reps"])]))
            summary = {"N": cond["N"], "J": cond["J"], "reps": cond["reps"]}
            for p in ("a", "d", "beta", "alpha"):
                for k in ("cov90", "cov95", "rmse", "bias"):
                    vals = [x[p][k] for x in reps]
                    summary[f"{p}_{k}"] = {"mean": float(np.mean(vals)), "ci95": boot_ci(vals)}
            summary["rel_cov95"] = {"mean": float(np.mean([x["rel_cov95"] for x in reps])),
                                    "ci95": boot_ci([x["rel_cov95"] for x in reps])}
            summary["rel_abs_error"] = {"mean": float(np.mean([abs(x["rel_mean"] - x["rel_true"]) for x in reps]))}
            summary["rhat_max_worst"] = float(max(x["rhat_max"] for x in reps))
            summary["share_converged"] = float(np.mean([x["rhat_max"] < 1.05 and x["ess_min"] >= 100 for x in reps]))
            summary["rt_rhat_max_worst"] = float(max(x["rt_rhat_max"] for x in reps))
            if cond["gate"]:
                summary["gate_pass"] = all(GATE[0] <= summary[f"{p}_cov90"]["mean"] <= GATE[1] for p in ("a", "d"))
            report["conditions"][cond["name"]] = summary
            report["conditions"][cond["name"]]["per_rep"] = reps
    report["wall_s"] = round(time.time() - t0, 1)
    os.makedirs("results/phase2", exist_ok=True)
    with open("results/phase2/recovery.json", "w") as f:
        json.dump(report, f, indent=1)
    for name, s in report["conditions"].items():
        print(name, {k: v for k, v in s.items() if k != "per_rep"})
    print("wall_s", report["wall_s"])


if __name__ == "__main__":
    main()
