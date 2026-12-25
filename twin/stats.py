"""Small statistics helpers shared by all models: normal CDF, intervals, MCMC diagnostics."""
import math

import numpy as np


def ndtr(x):
    import torch  # lazy: the deployed app uses wilson() without torch
    return torch.special.ndtr(torch.as_tensor(x, dtype=torch.float64)).numpy()


def log_ndtr(x):
    import torch  # lazy: the deployed app uses wilson() without torch
    return torch.special.log_ndtr(torch.as_tensor(x, dtype=torch.float64)).numpy()


def ndtri(p):
    import torch  # lazy: the deployed app uses wilson() without torch
    return torch.special.ndtri(torch.as_tensor(p, dtype=torch.float64)).numpy()


def wilson(k, n, z=1.959963984540054):
    """Wilson score interval for a proportion k/n."""
    if n == 0:
        return (0.0, 1.0)
    p = k / n
    centre = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return (max(0.0, centre - half), min(1.0, centre + half))


def interval(draws, level=0.95, axis=0):
    lo, hi = np.quantile(draws, [(1 - level) / 2, (1 + level) / 2], axis=axis)
    return lo, hi


def split_rhat(chains):
    """chains: (n_chains, n_draws, ...). Split R-hat (Gelman et al., BDA3 ch. 11)."""
    c = np.asarray(chains, dtype=float)
    half = c.shape[1] // 2
    c = np.concatenate([c[:, :half], c[:, half:2 * half]], axis=0)
    n = c.shape[1]
    w = c.var(axis=1, ddof=1).mean(axis=0)
    b = n * c.mean(axis=1).var(axis=0, ddof=1)
    return np.sqrt(((n - 1) / n * w + b / n) / w)


def ess(chains):
    """Effective sample size from chains (n_chains, n_draws, ...): autocorrelations summed in pairs from lag 1 until a pair turns negative (Geyer-style truncation)."""
    c = np.asarray(chains, dtype=float)
    m, n = c.shape[:2]
    flat = c.reshape(m, n, -1)
    out = np.empty(flat.shape[2])
    for k in range(flat.shape[2]):
        x = flat[:, :, k] - flat[:, :, k].mean(axis=1, keepdims=True)
        f = np.fft.rfft(x, 2 * n, axis=1)
        acov = np.fft.irfft(f * np.conj(f), axis=1)[:, :n] / n
        var = acov[:, 0].mean()
        if var == 0:
            out[k] = m * n
            continue
        rho = acov.mean(axis=0) / var
        s, t = 0.0, 1
        while t + 1 < n:
            pair = rho[t] + rho[t + 1]
            if pair < 0:
                break
            s += pair
            t += 2
        out[k] = m * n / (1 + 2 * s)
    return out.reshape(c.shape[2:])
