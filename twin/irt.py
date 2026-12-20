"""Item and ability model, and the synthetic candidate generator.

Responses: Bayesian 2PL normal-ogive IRT. P(y_ij = 1) = Phi(a_j * theta_i - b_j); difficulty d_j = b_j / a_j,
so P = Phi(a_j (theta_i - d_j)). Fitted by Gibbs sampling with data augmentation (Albert 1992,
J. Educational Statistics 17:251-269). Priors: theta ~ N(0, 1), which fixes the scale to the calibration
population; (a, b) ~ N((1, 0), diag(1, 4)) truncated to a > 0.

Times: lognormal response-time model, log T_ij = beta_j - tau_i + e_ij / alpha_j (van der Linden 2006,
J. Educational and Behavioral Statistics 31:181-204), fitted by conjugate Gibbs. theta and tau are fitted
separately (independence assumed); the generator can still draw them correlated.

Every parameter starts from these priors and the data. Nothing is pretrained.
"""
import numpy as np

from twin.stats import ess, interval, log_ndtr, ndtr, ndtri, split_rhat

MODEL_VERSION = "irt2pl-probit-gibbs-0.1+rt-lognormal-0.1"
_PRIOR_MEAN = np.array([1.0, 0.0])
_PRIOR_PREC = np.diag([1 / 1.0, 1 / 4.0])
MH_STEP = 0.15
GRID = np.linspace(-5, 5, 81)
_LOG_GRID_W = -0.5 * GRID ** 2 - np.log(np.exp(-0.5 * GRID ** 2).sum())   # normalised N(0,1) weights


def fit_2pl(Y, n_iter=3000, burn=1000, chains=2, seed=0, keep_theta=200):
    """Y: (persons, items), 1/0 with np.nan for missing. Returns posterior draws per chain."""
    Y = np.asarray(Y, dtype=float)
    n, j = Y.shape
    is1, is0 = Y == 1, Y == 0
    prior_term = (_PRIOR_PREC @ _PRIOR_MEAN)[:, None]
    n_keep = n_iter - burn
    keep_idx = set(np.linspace(0, n_keep - 1, min(keep_theta, n_keep)).astype(int).tolist())
    A, B = np.empty((chains, n_keep, j)), np.empty((chains, n_keep, j))
    TH = np.empty((chains, len(keep_idx), n))
    acc_rates = []
    for c in range(chains):
        rng = np.random.default_rng([seed, c])
        theta = rng.normal(0, 1, n)
        a, b = rng.uniform(0.5, 1.5, j), rng.normal(0, 0.5, j)      # dispersed starts for R-hat
        kt, n_acc = 0, np.zeros(j)
        for it in range(n_iter):
            eta = np.outer(theta, a) - b
            p0 = ndtr(-eta)                                           # P(z < 0)
            lo, hi = np.where(is1, p0, 0.0), np.where(is0, p0, 1.0)   # missing: unconstrained
            u = lo + rng.random((n, j)) * (hi - lo)
            # ponytail: inverse-CDF truncated normal loses accuracy beyond ~8 sd; fine for |eta| < 8
            z = eta + ndtri(np.clip(u, 1e-15, 1 - 1e-15))
            v = 1.0 / (1.0 + a @ a)
            theta = v * ((z + b) @ a) + np.sqrt(v) * rng.standard_normal(n)
            X = np.column_stack([theta, -np.ones(n)])
            cov = np.linalg.inv(X.T @ X + _PRIOR_PREC)
            mean = cov @ (X.T @ z + prior_term)
            L = np.linalg.cholesky(cov)
            draw = mean + L @ rng.standard_normal((2, j))
            for _ in range(50):                                        # a > 0 by rejection
                bad = draw[0] <= 0
                if not bad.any():
                    break
                draw[:, bad] = mean[:, bad] + L @ rng.standard_normal((2, int(bad.sum())))
            ok = draw[0] > 0
            a, b = np.where(ok, draw[0], a), np.where(ok, draw[1], b)
            # Metropolis on u = log a with d = b/a fixed; Jacobian of (u, d) -> (a, b) is a^2
            a_new = a * np.exp(MH_STEP * rng.standard_normal(j))
            b_new = a_new * (b / a)
            log_r = (_item_loglik(theta, a_new, b_new, is1, is0) + _log_prior(a_new, b_new) + 2 * np.log(a_new)
                     - _item_loglik(theta, a, b, is1, is0) - _log_prior(a, b) - 2 * np.log(a))
            acc = np.log(rng.random(j)) < log_r
            a, b = np.where(acc, a_new, a), np.where(acc, b_new, b)
            n_acc += acc
            if it >= burn:
                A[c, it - burn], B[c, it - burn] = a, b
                if it - burn in keep_idx:
                    TH[c, kt] = theta
                    kt += 1
        acc_rates.append(n_acc / n_iter)
    return {"a": A, "b": B, "theta": TH, "seed": seed, "n_iter": n_iter, "burn": burn,
            "mh_accept": [float(np.min(acc_rates)), float(np.max(acc_rates))]}


CONVERGED = {"rhat_max": 1.05, "ess_min": 100}


def fit_2pl_converged(Y, seed=0):
    """Fit, and if R-hat >= 1.05 or ESS < 100, refit once with double the iterations (D-020).
    Returns (posterior, diagnostics, converged)."""
    for n_iter, burn in ((3000, 1000), (6000, 2000)):
        post = fit_2pl(Y, n_iter=n_iter, burn=burn, seed=seed)
        diag = diagnostics({"a": post["a"], "d": post["b"] / post["a"]})
        ok = diag["rhat_max"] < CONVERGED["rhat_max"] and diag["ess_min"] >= CONVERGED["ess_min"]
        if ok:
            break
    return post, diag, ok


def _item_loglik(theta, a, b, is1, is0):
    eta = np.outer(theta, a) - b
    return (is1 * log_ndtr(eta) + is0 * log_ndtr(-eta)).sum(0)


def _log_prior(a, b):
    return -0.5 * (_PRIOR_PREC[0, 0] * (a - _PRIOR_MEAN[0]) ** 2 + _PRIOR_PREC[1, 1] * (b - _PRIOR_MEAN[1]) ** 2)


def fit_rt(logT, n_iter=1500, burn=500, chains=2, seed=0):
    """logT: (persons, items) log seconds with np.nan for missing."""
    logT = np.asarray(logT, dtype=float)
    n, j = logT.shape
    m = ~np.isnan(logT)
    L0 = np.where(m, logT, 0.0)
    nj, ni = m.sum(0), m.sum(1)
    n_keep = n_iter - burn
    BE, AL, S2 = np.empty((chains, n_keep, j)), np.empty((chains, n_keep, j)), np.empty((chains, n_keep))
    for c in range(chains):
        rng = np.random.default_rng([seed, 100 + c])
        beta = np.nanmean(logT, 0) + rng.normal(0, 0.3, j)
        alpha2, tau, s2 = rng.uniform(0.5, 2, j), np.zeros(n), 0.1
        for it in range(n_iter):
            prec = 1 / s2 + m @ alpha2
            tau = (((beta - L0) * m) @ alpha2) / prec + rng.standard_normal(n) / np.sqrt(prec)
            pb = 1 / 9 + alpha2 * nj                                   # beta ~ N(4, 3^2)
            beta = (4 / 9 + alpha2 * ((L0 + tau[:, None]) * m).sum(0)) / pb + rng.standard_normal(j) / np.sqrt(pb)
            e = (L0 - beta + tau[:, None]) * m
            alpha2 = rng.gamma(1 + nj / 2, 1 / (1 + (e ** 2).sum(0) / 2))  # alpha^2 ~ Gamma(1, rate 1)
            s2 = 1 / rng.gamma(1 + n / 2, 1 / (0.1 + (tau ** 2).sum() / 2))  # s2 ~ InvGamma(1, 0.1)
            if it >= burn:
                BE[c, it - burn], AL[c, it - burn], S2[c, it - burn] = beta, np.sqrt(alpha2), s2
    return {"beta": BE, "alpha": AL, "s2_tau": S2, "seed": seed}


def diagnostics(chains_dict):
    """Worst split R-hat and smallest ESS over all parameters given as (chains, draws, ...) arrays."""
    rh = max(float(np.max(split_rhat(v))) for v in chains_dict.values())
    es = min(float(np.min(ess(v))) for v in chains_dict.values())
    return {"rhat_max": rh, "ess_min": es}


def pooled(x, k=None, seed=0):
    """Pool chains; optionally take k evenly spaced draws."""
    flat = x.reshape(-1, *x.shape[2:])
    if k is None or k >= len(flat):
        return flat
    return flat[np.linspace(0, len(flat) - 1, k).astype(int)]


# ---------- predictions from posterior draws (used by the fast tier) ----------

def expected_p_correct(a, b):
    """E over theta ~ N(0,1) of Phi(a theta - b) = Phi(-b / sqrt(1 + a^2)). Works per draw and item."""
    return ndtr(-b / np.sqrt(1 + a ** 2))


def marginal_reliability(a, b, rng, m=1000):
    """1 - E[posterior variance of theta] for theta ~ N(0,1), EAP on a grid, one draw of item params."""
    theta = rng.standard_normal(m)
    y = rng.random((m, len(a))) < ndtr(np.outer(theta, a) - b)
    p = np.clip(ndtr(np.outer(GRID, a) - b), 1e-12, 1 - 1e-12)
    ll = y @ np.log(p).T + (~y) @ np.log1p(-p).T + _LOG_GRID_W
    w = np.exp(ll - ll.max(1, keepdims=True))
    w /= w.sum(1, keepdims=True)
    mean = w @ GRID
    return 1 - float(np.mean(w @ GRID ** 2 - mean ** 2))


def expected_time(beta, alpha, s2_tau):
    """E[T_j] for tau ~ N(0, s2): exp(beta + 1/(2 alpha^2) + s2/2)."""
    return np.exp(beta + 0.5 / alpha ** 2 + 0.5 * np.asarray(s2_tau)[..., None])


# ---------- synthetic candidates ----------

def simulate(a, d, n, seed, beta=None, alpha=None, theta_mean=0.0, theta_sd=1.0, tau_sd=0.3, rho=0.0):
    """Synthetic candidates of known ability (and speed, if time parameters are given). Labelled synthetic
    by the caller. Returns abilities, 0/1 responses and, if beta/alpha are given, seconds per item."""
    rng = np.random.default_rng(seed)
    cov = [[theta_sd ** 2, rho * theta_sd * tau_sd], [rho * theta_sd * tau_sd, tau_sd ** 2]]
    theta, tau = rng.multivariate_normal([theta_mean, 0.0], cov, size=n).T
    a, d = np.asarray(a), np.asarray(d)
    Y = (rng.random((n, len(a))) < ndtr(a * (theta[:, None] - d))).astype(float)
    out = {"theta": theta, "tau": tau, "Y": Y}
    if beta is not None:
        out["T"] = np.exp(np.asarray(beta) - tau[:, None] + rng.standard_normal(Y.shape) / np.asarray(alpha))
    return out


# ---------- model checks ----------

def ppc(post, Y, seed=0, k=200):
    """Posterior predictive p-value for the sum-score variance, which is sensitive to multidimensionality and
    misjudged discrimination. Replicates draw new persons (theta ~ N(0,1)) with posterior item parameters;
    reusing each person's posterior theta would use the data twice. Outside [0.05, 0.95] indicates misfit.
    A sum-score histogram check was tried and dropped: it gave p up to 1.0 on correctly specified data (D-022)."""
    rng = np.random.default_rng(seed)
    Y = np.asarray(Y, float)
    m = ~np.isnan(Y)
    a, b = pooled(post["a"], k), pooled(post["b"], k)
    obs_var = np.nansum(Y, 1).var()
    rep_var = np.array([((rng.random(Y.shape) < ndtr(np.outer(rng.standard_normal(len(Y)), a[s]) - b[s])) & m)
                        .sum(1).var() for s in range(len(a))])
    return {"ppp_sum_score_variance": float(np.mean(rep_var >= obs_var))}


def heldout_backtest(post, Y_train, Y_test, seed=0, k=200, n_boot=2000):
    """Mean per-person log predictive density on held-out persons: 2PL (theta integrated over N(0,1),
    averaged over posterior draws) minus an independent-items baseline with Laplace-smoothed p-values.
    Positive means the item model predicts held-out responses better. Bootstrap 95% interval over persons."""
    Y_test = np.asarray(Y_test, float)
    m = ~np.isnan(Y_test)
    y = np.nan_to_num(Y_test)
    a, b = pooled(post["a"], k), pooled(post["b"], k)
    ll_s = []
    for s in range(len(a)):
        p = np.clip(ndtr(np.outer(GRID, a[s]) - b[s]), 1e-12, 1 - 1e-12)
        ll = (y * m) @ np.log(p).T + ((1 - y) * m) @ np.log1p(-p).T + _LOG_GRID_W
        mx = ll.max(1, keepdims=True)
        ll_s.append((mx + np.log(np.exp(ll - mx).sum(1, keepdims=True)))[:, 0])
    ll_s = np.array(ll_s)
    mx = ll_s.max(0)
    model = mx + np.log(np.mean(np.exp(ll_s - mx), 0))
    Yt = np.asarray(Y_train, float)
    pj = (np.nansum(Yt, 0) + 1) / ((~np.isnan(Yt)).sum(0) + 2)
    base = ((y * m) * np.log(pj) + ((1 - y) * m) * np.log1p(-pj)).sum(1)
    diff = model - base
    rng = np.random.default_rng(seed)
    boots = [diff[rng.integers(0, len(diff), len(diff))].mean() for _ in range(n_boot)]
    lo, hi = interval(np.array(boots))
    return {"mean_lpd_gain_per_person": float(diff.mean()), "ci_low": float(lo), "ci_high": float(hi),
            "n_test_persons": int(len(diff))}
