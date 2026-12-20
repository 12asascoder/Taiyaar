# Model card: item and response-time model (`irt2pl-probit-gibbs-0.1+rt-lognormal-0.1`)

**Purpose.** For an assessment, estimate item difficulty and discrimination, test reliability, expected proportion correct and expected completion time, each with a 95% interval. These are statistical properties of items for a population. **Nothing about any individual candidate is decided from them.**

**Initialisation.** Random starts and stated priors only. No pretrained parameters (rule 1). Code: `twin/irt.py`, `twin/psychometrics.py`.

**Method.**
- Responses: 2PL normal-ogive IRT, Bayesian. The sampler is Gibbs with data augmentation (Albert 1992), plus a Metropolis move on log-discrimination. Without that move, mixing was too slow on very easy or very hard items: R-hat 1.41 and ESS 12 in a development run; with it, R-hat 1.017 and ESS 137. Two chains.
- Response times: lognormal model (van der Linden 2006), conjugate Gibbs.
- Reliability: marginal reliability, 1 − E[posterior variance of θ], computed by EAP on a grid for each posterior draw.

**Baseline it must beat.** Independent items, each with its own proportion correct. Calibration reports the held-out log predictive gain over this baseline, with a bootstrap interval.

**Validation (synthetic data only).** See `results/phase2/recovery.json` and the Phase 2 report.
- At N = 1000 the 90%-interval coverage for discrimination and difficulty is inside the 85–95% gate.
- At N = 300, reliability intervals under-cover, so the twin will not calibrate on fewer than 1,000 fitted persons.

**Convergence rule.** A calibration is used only if R-hat < 1.05 and ESS ≥ 100. Otherwise it is refit once with double the iterations; if it still fails, the panel shows "insufficient evidence".

**Model check.** Posterior predictive p-value for sum-score variance. It flags two-dimensional data (p = 0.00 in 3 of 3 trials) and reads 0.45–0.65 on correctly specified data in development runs.

**Real-data validation.** Offline check on two public datasets (LSAT7, SAT12; `results/phase2/realdata.json`): converged, no misfit on the sum-score variance check, and better held-out prediction than an independent-items baseline. Both sets are smaller than the 1,000-person calibration minimum and old (1970, 2003); parameter accuracy on real data cannot be measured because the true values are unknown.

**Known limits.**
- One ability dimension. No guessing parameter (multiple-choice items with guessing will be misfit).
- Ability and speed are fitted as independent.
- Response-time modelling requires a complete time matrix.
- Items calibrated in different runs are not linked to a common scale, so a draft mixing calibrations reads "insufficient evidence".
- Each item's posterior draws are stored independently. This drops posterior correlation between items, a small effect on reliability intervals that has not been measured.
- Predictions describe the calibration population, not other populations.

**Subgroups.** No subgroup analysis yet (Phase 5).
