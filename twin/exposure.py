"""Phase 6: item exposure as a survival model.

An item 'leaks' (its answer becomes known outside the platform) after some number of exposures. We model exposures-
to-leak with a Weibull distribution fitted by maximum likelihood with right-censoring (items not yet known to have
leaked). Kaplan-Meier is kept as a model-free check. The twin turns the fitted model into rotation *proposals*:
an item whose probability of leaking within the next planned exposures exceeds a limit is proposed for retirement,
for a person to decide.
"""
import numpy as np


def weibull_fit(x, event, iters=200):
    """MLE of Weibull shape k and scale s for times x (>0) with event=1 observed, 0 right-censored.
    Profile likelihood: for fixed k, s^k = sum(x^k)/d; maximise over log k by Newton with numeric derivatives."""
    x, event = np.asarray(x, float), np.asarray(event, float)
    d = event.sum()
    if d == 0:
        raise ValueError("no observed leaks: the model cannot be fitted")
    lx = np.log(x)

    def prof(lk):
        k = np.exp(lk)
        sk = np.sum(x ** k) / d
        return d * np.log(k) - d * np.log(sk) + (k - 1) * np.sum(event * lx) - d

    lk = 0.0
    for _ in range(iters):
        h = 1e-4
        g = (prof(lk + h) - prof(lk - h)) / (2 * h)
        H = (prof(lk + h) - 2 * prof(lk) + prof(lk - h)) / h ** 2
        step = -g / H if H < 0 else 0.1 * np.sign(g)
        lk += np.clip(step, -1, 1)
        if abs(step) < 1e-8:
            break
    k = float(np.exp(lk))
    return {"shape": k, "scale": float((np.sum(x ** k) / d) ** (1 / k)), "n": len(x), "n_events": int(d)}


def weibull_fit_ci(x, event, seed=0, n_boot=300):
    """Fit plus percentile bootstrap 95% intervals (resampling items)."""
    fit = weibull_fit(x, event)
    rng = np.random.default_rng(seed)
    x, event = np.asarray(x), np.asarray(event)
    boots = []
    for _ in range(n_boot):
        i = rng.integers(0, len(x), len(x))
        if event[i].sum():
            b = weibull_fit(x[i], event[i])
            boots.append((b["shape"], b["scale"]))
    b = np.array(boots)
    fit["shape_ci"] = np.quantile(b[:, 0], [0.025, 0.975]).tolist()
    fit["scale_ci"] = np.quantile(b[:, 1], [0.025, 0.975]).tolist()
    fit["_boot"] = b
    return fit


def kaplan_meier(x, event):
    order = np.argsort(x)
    x, event = np.asarray(x)[order], np.asarray(event)[order]
    times, surv, s, at_risk = [], [], 1.0, len(x)
    for t in np.unique(x):
        m = x == t
        d = event[m].sum()
        if d:
            s *= 1 - d / at_risk
            times.append(float(t))
            surv.append(s)
        at_risk -= m.sum()
    return np.array(times), np.array(surv)


def p_leak_next(fit_or_boot, seen, planned):
    """P(leak within the next `planned` exposures | not leaked after `seen`), with a 95% interval from the bootstrap."""
    def p(k, s):
        return 1 - np.exp(-(((seen + planned) / s) ** k - (seen / s) ** k))
    b = fit_or_boot["_boot"]
    draws = p(b[:, 0], b[:, 1])
    return {"value": float(p(fit_or_boot["shape"], fit_or_boot["scale"])),
            "ci_low": float(np.quantile(draws, 0.025)), "ci_high": float(np.quantile(draws, 0.975))}


def simulate(n_items, shape, scale, seed, max_seen=3000):
    """Synthetic item histories: true exposures-to-leak ~ Weibull; observed up to each item's exposure so far."""
    rng = np.random.default_rng(seed)
    leak_at = scale * rng.weibull(shape, n_items)
    seen = rng.uniform(100, max_seen, n_items)
    return np.minimum(leak_at, seen), (leak_at <= seen).astype(int)


def rotation_proposals(fit, items, planned, limit=0.2):
    """items: {item_id: exposures so far} for items not known to have leaked. Propose retirement when even the
    lower bound of P(leak in the next `planned` exposures) exceeds `limit`."""
    out = []
    for item_id, seen in items.items():
        p = p_leak_next(fit, seen, planned)
        if p["ci_low"] > limit:
            out.append({"item_id": item_id, "p_leak_next": p,
                        "reason": f"Estimated {p['value']:.0%} chance this item's answer leaks within the next "
                                  f"{planned} exposures (95% interval {p['ci_low']:.0%}–{p['ci_high']:.0%}). "
                                  "Consider rotating it. Simulated model; a person decides."})
    return out
