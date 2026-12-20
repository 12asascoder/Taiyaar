"""Psychometric twin: calibration from response events (deep tier) and predictions for a draft (fast tier).

Calibration is the twin's update step: observe responses, fit, back-test on held-out persons, store a new
calibration version. It uses real responses only, unless a caller explicitly asks for a synthetic run;
the provenance is stored and shown. Data selection for fitting may read the synthetic flag. Inference
(the fast-tier prediction) never does.
"""
import json
import time

import numpy as np

from twin import irt
from twin.schema import estimate, insufficient
from twin.store import canon, sha

MIN_PERSONS = 1000         # decision D-019: the only size where all intervals passed recovery (N=300 failed for reliability)
HOLDOUT_SHARE = 0.2
KEEP_DRAWS = 200
REL_DRAWS = 100


def item_key(item):
    """Items are identified by content, so an edited item is a new, uncalibrated item."""
    return sha(canon([item["prompt"], item["answer_key"]]))[:16]


def _responses(store, tenant_id, assessment_id, include_synthetic):
    rows = store.q("SELECT event_id, payload, synthetic FROM events WHERE tenant_id=? AND family='session' "
                   "AND type='response' ORDER BY event_id", (tenant_id,))
    keys_by_version, out = {}, []
    for event_id, payload, synthetic in rows:
        p = json.loads(payload)
        if p.get("assessment_id") != assessment_id or (synthetic and not include_synthetic):
            continue
        v = p["assessment_version"]
        if v not in keys_by_version:
            w = store.world_get(tenant_id, "assessment", assessment_id, v)
            keys_by_version[v] = {i["item_id"]: item_key(i) for i in w["content"]["items"]} if w else {}
        k = keys_by_version[v].get(p["item_id"])
        if k:
            out.append((event_id, p["subject_ref"], k, float(p["correct"]), p.get("time_s"), bool(synthetic)))
    return out


def calibrate(store, tenant_id, assessment_id, include_synthetic=False, seed=0, min_persons=MIN_PERSONS):
    t0, c0 = time.perf_counter(), time.process_time()
    rows = _responses(store, tenant_id, assessment_id, include_synthetic)
    persons = sorted({r[1] for r in rows})
    keys = sorted({r[2] for r in rows})
    base = {"assessment_id": assessment_id, "model_version": irt.MODEL_VERSION, "seed": seed,
            "n_persons": len(persons), "n_responses": len(rows),
            "n_synthetic_responses": sum(r[5] for r in rows),
            "data_version": sha(canon([r[0] for r in rows]))}
    needed = int(np.ceil(min_persons / (1 - HOLDOUT_SHARE)))     # min_persons is for fitting, after holdout
    if len(persons) < needed:
        result = {**base, "status": "insufficient_data",
                  "reason": f"{len(persons)} persons with responses; at least {needed} needed "
                            f"({min_persons} to fit plus {HOLDOUT_SHARE:.0%} held out for the back-test)"}
    else:
        pi, ki = {p: i for i, p in enumerate(persons)}, {k: i for i, k in enumerate(keys)}
        Y, T = np.full((len(persons), len(keys)), np.nan), np.full((len(persons), len(keys)), np.nan)
        for _, person, key, correct, t, _ in rows:
            Y[pi[person], ki[key]] = correct
            if t:
                T[pi[person], ki[key]] = t
        order = np.random.default_rng([seed, 7]).permutation(len(persons))
        n_test = int(len(persons) * HOLDOUT_SHARE)
        test, train = order[:n_test], order[n_test:]
        post, diag, ok = irt.fit_2pl_converged(Y[train], seed=seed)
        draws = {"a": irt.pooled(post["a"], KEEP_DRAWS), "b": irt.pooled(post["b"], KEEP_DRAWS)}
        timing = bool(np.isfinite(T[train]).all())        # ponytail: timing only with complete times
        if timing:
            rt = irt.fit_rt(np.log(T[train]), seed=seed)
            rt_diag = irt.diagnostics({"beta": rt["beta"], "alpha": rt["alpha"]})
            diag = {"rhat_max": max(diag["rhat_max"], rt_diag["rhat_max"]),
                    "ess_min": min(diag["ess_min"], rt_diag["ess_min"])}
            draws.update(beta=irt.pooled(rt["beta"], KEEP_DRAWS), alpha=irt.pooled(rt["alpha"], KEEP_DRAWS),
                         s2_tau=irt.pooled(rt["s2_tau"], KEEP_DRAWS))
        ok = ok and diag["rhat_max"] < irt.CONVERGED["rhat_max"] and diag["ess_min"] >= irt.CONVERGED["ess_min"]
        result = {**base, "status": "ok" if ok else "not_converged", "item_keys": keys, "timing": timing,
                  "n_iter": post["n_iter"],
                  "diagnostics": diag, "mh_accept": post["mh_accept"],
                  "ppc": irt.ppc(post, Y[train], seed=seed),
                  "backtest": irt.heldout_backtest(post, Y[train], Y[test], seed=seed),
                  "draws": {k: np.round(v, 6).tolist() for k, v in draws.items()}}
        if not ok:
            result["reason"] = (f"sampler did not converge (R-hat {diag['rhat_max']:.3f}, "
                                f"ESS {diag['ess_min']:.0f}); not used for predictions")
    version, h, _ = store.world_put(tenant_id, "calibration", assessment_id, result)
    store.audit(tenant_id, "twin", "calibration.completed",
                {"assessment_id": assessment_id, "version": version, "status": result["status"],
                 "n_persons": result["n_persons"], "n_synthetic_responses": result["n_synthetic_responses"]})
    store.record_run(tenant_id, "calibration", "deep", h, False,
                     (time.perf_counter() - t0) * 1000, (time.process_time() - c0) * 1000)
    return {k: v for k, v in result.items() if k != "draws"} | {"calibration_version": version}


def predict(assessment, calibration, seed):
    """Fast-tier psychometric scores for a draft from a stored calibration. Returns (scores, items, note)."""
    reason = None
    if calibration is None:
        reason = f"no calibration yet: needs responses from at least {int(np.ceil(MIN_PERSONS / (1 - HOLDOUT_SHARE)))} persons"
    elif calibration["status"] != "ok":
        reason = calibration["reason"]
    else:
        idx = {k: i for i, k in enumerate(calibration["item_keys"])}
        cols = [idx.get(item_key(i)) for i in assessment["items"]]
        missing = sum(c is None for c in cols)
        if missing:
            reason = f"{missing} of {len(cols)} items are new or edited since calibration"
    if reason:
        empty = {"difficulty": insufficient(reason), "reliability": insufficient(reason),
                 "time_to_complete": insufficient(reason)}
        return empty, [], None
    d = {k: np.asarray(v) for k, v in calibration["draws"].items()}
    a, b = d["a"][:, cols], d["b"][:, cols]
    pc = irt.expected_p_correct(a, b).mean(1)
    rng = np.random.default_rng(seed)
    pick = np.linspace(0, len(a) - 1, REL_DRAWS).astype(int)
    rel = np.array([irt.marginal_reliability(a[s], b[s], rng) for s in pick])
    scores = {"difficulty": _est(pc, "expected proportion correct in the calibration population"),
              "reliability": _est(rel, "marginal reliability (1 - mean posterior variance of ability)")}
    if calibration["timing"]:
        tt = irt.expected_time(d["beta"][:, cols], d["alpha"][:, cols], d["s2_tau"]).sum(1)
        scores["time_to_complete"] = _est(tt, "expected total seconds")
    else:
        scores["time_to_complete"] = insufficient("no response times in the calibration data")
    dd = b / a
    items = [{"item_id": i["item_id"],
              "difficulty": _est(dd[:, n], "ability at which P(correct) = 0.5"),
              "discrimination": _est(a[:, n], "probit slope")} for n, i in enumerate(assessment["items"])]
    note = None
    if calibration["n_synthetic_responses"]:
        note = (f"Calibrated on {calibration['n_synthetic_responses']} SYNTHETIC responses: simulation only, "
                f"not evidence about real candidates.")
    return scores, items, note


def _est(draws, meaning):
    lo, hi = np.quantile(draws, [0.025, 0.975])
    s = estimate(float(np.mean(draws)), float(lo), float(hi))
    s["meaning"] = meaning
    return s
