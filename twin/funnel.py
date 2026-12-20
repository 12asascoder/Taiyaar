"""Phase 6: hiring funnel by Monte Carlo, and causal effect estimation for assessment changes.

Monte Carlo: candidates flow applicant -> assessment -> interview -> offer. The assessment stage uses the
calibrated item model's measurement error, so pass rates carry both sampling and measurement uncertainty. The
funnel reports pass rates and the selection-rate ratio between groups (the four-fifths screen) with intervals. It
never makes or recommends a decision about a person.

Causal: inverse-probability weighting (logistic propensity, NumPy Newton) and regression adjustment, both with
bootstrap intervals. Validated on synthetic data with a known effect (studies/phase6_extensions.py).
"""
import numpy as np


def simulate_funnel(n, cutoff, reliability, group_shift=0.0, interview_rate=0.5, offer_rate=0.3, seed=0, reps=200):
    """Monte Carlo funnel. True ability ~ N(group_shift * g, 1) with g in {0, 1} (synthetic groups); observed
    score = ability + error with variance set by reliability. Returns rates with 95% Monte Carlo intervals."""
    rng = np.random.default_rng(seed)
    err_sd = np.sqrt((1 - reliability) / reliability)
    res = {"pass": [], "offer": [], "pass_g0": [], "pass_g1": [], "impact_ratio": []}
    for _ in range(reps):
        g = rng.random(n) < 0.5
        ability = rng.normal(group_shift * g, 1)
        score = ability + rng.normal(0, err_sd, n)
        passed = score >= cutoff
        interview = passed & (rng.random(n) < interview_rate)
        offer = interview & (rng.random(n) < offer_rate)
        p0, p1 = passed[~g].mean(), passed[g].mean()
        res["pass"].append(passed.mean())
        res["offer"].append(offer.mean())
        res["pass_g0"].append(p0)
        res["pass_g1"].append(p1)
        res["impact_ratio"].append(min(p0, p1) / max(p0, p1) if max(p0, p1) > 0 else np.nan)
    out = {k: {"value": float(np.nanmean(v)), "ci_low": float(np.nanquantile(v, 0.025)),
               "ci_high": float(np.nanquantile(v, 0.975))} for k, v in res.items()}
    out["four_fifths_screen"] = ("flag for review" if out["impact_ratio"]["ci_low"] < 0.8 else "not flagged")
    return out


def _logit_fit(X, t, iters=50, l2=1e-6):
    X1 = np.column_stack([np.ones(len(X)), X])
    w = np.zeros(X1.shape[1])
    for _ in range(iters):
        p = 1 / (1 + np.exp(-X1 @ w))
        g = X1.T @ (p - t) + l2 * w
        H = (X1 * (p * (1 - p))[:, None]).T @ X1 + l2 * np.eye(len(w))
        step = np.linalg.solve(H, g)
        w -= step
        if np.abs(step).max() < 1e-10:
            break
    return 1 / (1 + np.exp(-X1 @ w))


def ate_ipw(X, t, y, clip=0.01):
    e = np.clip(_logit_fit(X, t), clip, 1 - clip)
    w1, w0 = t / e, (1 - t) / (1 - e)
    return float(np.sum(w1 * y) / np.sum(w1) - np.sum(w0 * y) / np.sum(w0))


def ate_regression(X, t, y):
    X1 = np.column_stack([np.ones(len(X)), t, X])
    return float(np.linalg.lstsq(X1, y, rcond=None)[0][1])


def ate(X, t, y, method="ipw", seed=0, n_boot=300):
    f = {"ipw": ate_ipw, "regression": ate_regression}[method]
    rng = np.random.default_rng(seed)
    est = f(X, t, y)
    boots = [f(X[i], t[i], y[i]) for i in (rng.integers(0, len(y), len(y)) for _ in range(n_boot))]
    return {"value": est, "ci_low": float(np.quantile(boots, 0.025)), "ci_high": float(np.quantile(boots, 0.975)),
            "method": method, "assumption": "no unmeasured confounding given X; overlap (propensities clipped at 1%)"}


def simulate_observational(n, effect, seed):
    """Synthetic: teams that adopted the new assessment (t=1) differ in X; X also drives the outcome, so the naive
    difference is biased. True average effect = effect."""
    rng = np.random.default_rng(seed)
    X = rng.normal(size=(n, 3))
    t = (rng.random(n) < 1 / (1 + np.exp(-(0.8 * X[:, 0] - 0.5 * X[:, 1])))).astype(float)
    y = effect * t + 1.0 * X[:, 0] + 0.5 * X[:, 1] - 0.3 * X[:, 2] + rng.normal(0, 1, n)
    return X, t, y
