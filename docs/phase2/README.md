# Phase 2: Psychometric twin (both parts of the exit test passed)

Exit test: **recovers known parameters in simulation** (passed), **then checked on real responses** (passed on two public datasets; see "Evidence: real responses").

## How to run

```bash
python3 -m unittest discover -s tests -v       # 36 tests, about 35 s
python3 studies/phase2_recovery.py             # 100 fits, about 4 min, writes results/phase2/recovery.json
python3 studies/phase2_realdata.py             # about 15 s, writes results/phase2/realdata.json
```

## What was built

| Piece | File |
|---|---|
| Bayesian 2PL item model (Gibbs with data augmentation plus a Metropolis move), lognormal response-time model, marginal reliability, predictive check, held-out back-test | `twin/irt.py` |
| MCMC diagnostics (split R-hat, ESS), Wilson and quantile intervals | `twin/stats.py` |
| Calibration from response events (deep tier) and draft predictions (fast tier) | `twin/psychometrics.py` |
| Synthetic candidate cohorts through the same ingest and consent path as real sessions | `twin/synthetic.py` |
| Panel: difficulty, reliability and time to complete with 95% intervals, per-item estimates, synthetic warning | `host/refhost.py` |
| Recovery study | `studies/phase2_recovery.py` |
| Registry, datasheet, model card | `data/registry.json`, `docs/datasheets/D-SYN-IRT.md`, `docs/model_cards/item_model.md` |

## Evidence: parameter recovery (synthetic data, 50 replications per condition)

`results/phase2/recovery.json`, model `irt2pl-probit-gibbs-0.1+rt-lognormal-0.1`; its source hash matches the current `twin/irt.py`. Intervals in brackets are 95% cluster-bootstrap intervals over replications.

| Measure | N = 1000, J = 20 (gate) | N = 300, J = 20 |
|---|---|---|
| 90% interval coverage, discrimination a | **0.887** [0.867, 0.906] | 0.872 [0.848, 0.895] |
| 90% interval coverage, difficulty d | **0.894** [0.871, 0.915] | 0.905 [0.884, 0.925] |
| 95% interval coverage, a / d | 0.940 / 0.944 | 0.936 / 0.946 |
| 90% coverage, time intensity β / time precision α | 0.934 / 0.885 | 0.896 / 0.892 |
| 95% coverage, test reliability | 0.920 [0.840, 0.980] | **0.820** [0.720, 0.920] |
| RMSE a / d | 0.100 / 0.090 | 0.193 / 0.166 |
| Mean bias a | +0.026 | +0.072 |
| Mean absolute reliability error | 0.004 | 0.007 |
| Fits meeting R-hat < 1.05 and ESS ≥ 100 | 50 of 50 (9 needed the longer refit) | 50 of 50 (12 refits) |

**Gate (85–95% coverage of 90% intervals for a and d at N = 1000): passed.**

What the results mean in practice:
- At N = 300, reliability intervals are too narrow, so the twin refuses to calibrate on fewer than 1,000 fitted persons (D-019).
- Discrimination is slightly over-estimated at small N, a known small-sample effect. It is stated on the model card.

## Evidence: tests (36, all passing)

Phase 2 tests cover:
- Recovery and determinism; missing responses; timing recovery.
- The closed-form expected score against Monte Carlo; reliability growing with test length.
- The predictive check: correct data passes, and two-dimensional data is flagged with p = 0.00.
- The back-test beating the baseline.
- Synthetic data excluded from calibration by default; below-minimum calibration reads "insufficient evidence".
- An edited item invalidating the prediction; exact regeneration; the response consent check.
- Audit and cost records for calibration; fast-tier latency under 5 s.

## Problems found and fixed during the phase

1. **Sampler mixing.** The textbook sampler gave R-hat 1.41 on a very easy item. Fixed with a Metropolis move (D-018).
2. **First study: 18% of fits narrowly missed the convergence rule.** Fixed with one longer refit (D-020); now 100% converge.
3. **The histogram predictive check gave false alarms** (p up to 1.0 on correct data). It was dropped, not kept as a misleading check (D-022).
4. **Minimum-sample mismatch.** The study validated 1,000 fitted persons, but calibration holds out 20%. The minimum now applies after the holdout.

## Works / simulated only / missing

**Works:**
- Response events update a versioned calibration (observe, update, back-test on held-out persons, store).
- The panel shows difficulty, reliability and time to complete with intervals, plus per-item estimates.
- Every number regenerates from the assessment version, calibration version and seed.

**Simulated only:**
- Parameter-recovery evidence (real data cannot show it). A panel calibrated on synthetic responses says so in a warning.
- Fitting is tested only on data from the same model family, so recovery is an upper bound on real-data accuracy.

**Missing:**
- A sequence model for candidates. It is not justified yet, because the statistical model passed its test.
- Behavioural signals (typing, pauses): they need the Phase 3 session player.
- Linking items across calibrations.
- A guessing parameter.
- An HTTP trigger for calibration. It is callable in the engine; the trigger arrives with Phase 3 sessions.

## Evidence: real responses

`results/phase2/realdata.json`. Data: LSAT7 and SAT12 from the R package mirt 1.49 (CRAN, 856,927 bytes, SHA-256 `1687d7b4…6e78e`, checked on every run). Registered as D-REAL-IRT-PUB for offline evaluation only (D-025). 20% of persons held out. Pass rule fixed before the run (D-026).

| Check | LSAT7 (1,000 × 5) | SAT12 (600 × 32, 8 = missing) |
|---|---|---|
| Converged (R-hat / ESS) | yes (1.024 / 108) | yes (1.042 / 107) |
| Sum-score variance p (pass 0.05–0.95) | 0.51 | 0.89 |
| Held-out gain over baseline, nats per person [95%] | 0.069 [0.001, 0.138] | 0.889 [0.451, 1.373] |
| Reliability [95%] | 0.48 [0.42, 0.54] | 0.86 [0.84, 0.87] |
| **Result** | **pass** | **pass** |

What this does and does not show:
- The model fits real responses with no detected misfit, and predicts unseen people better than treating items as independent.
- LSAT7 passes the back-test only narrowly (lower bound 0.001). With 5 items there is little shared signal to exploit; this is expected, not a defect.
- Accuracy of item parameters on real data **cannot be measured**: the true values are unknown. That claim rests on the simulation study.
- Both sets are below the 1,000-person calibration minimum. At these sizes the simulation showed reliability intervals that are too narrow, so treat the reliability intervals above as optimistic. The twin itself would refuse to calibrate on them.
- The data are old (1970, 2003) and not from a hiring test. The licence of the data is unverified; they stay offline and out of any calibration.
- mirt's own documentation says SAT12 item 32's key may be wrong (5 vs 3). The printed key was used unchanged.

## Decisions this phase

D-018 to D-026 in `docs/decision_log.md`.
