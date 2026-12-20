# Phase 6: Extensions

All validation here uses **synthetic data with known truth** (`results/phase6/validation.json`). Each pass rule was fixed in the study file before it ran.

## Item exposure: survival model (`twin/exposure.py`)

- **Model:** a Weibull model of exposures until an item leaks, fitted by maximum likelihood with right-censoring. Kaplan–Meier is kept as a model-free check.
- **Output:** the probability that an item leaks within the next N exposures, with a bootstrap 95% interval.
- **Proposals:** an item is proposed for rotation only when even the lower bound of that probability exceeds 20%. A person decides.
- **Validation:** 100 replications of 200 items each (true shape 1.5, scale 2,000). The 95% intervals covered the true shape and scale 95% of the time [89, 98]. **Pass.**
- **Choice of model:** diffusion models were not built. The survival model passed, and no exposure data exists to show it is insufficient.

## Hiring funnel and causal effects (`twin/funnel.py`)

**Monte Carlo funnel** (applicant → assessment → interview → offer):
- Measurement error comes from the item model's reliability.
- It reports pass and offer rates with intervals, plus the selection-rate ratio between groups. A four-fifths screen marks a disparity "flag for review"; it never decides anything.
- **Validation:** the Monte Carlo pass rate was 0.327 against 0.327 in closed form. **Pass.**

**Causal effect of an assessment change:** inverse-probability weighting and regression adjustment, each with a bootstrap interval. Validated over 100 replications in which the naive comparison is confounded:

| Estimator | Mean estimate (truth 0.5) | 95% interval coverage |
|---|---|---|
| Naive difference | 0.95 | 0.00 |
| Inverse-probability weighting | 0.49 | 0.92 [0.85, 0.96] |
| Regression adjustment | 0.49 | 0.95 [0.89, 0.98] |

**Pass.** Both rely on assuming no unmeasured confounding, which is stated in every result.

## Gaze and phone module (`twin/gaze.py`), design stage, shadow mode only

**Built:** the decision layer that applies every rule in the brief, with 8 tests.
- An on-screen calibration runs before each exam.
- Poor calibration, poor tracking, no consent or any module error gives **"gaze unavailable"** and no flag.
- **Only sustained patterns** flag (at least 4 episodes of 3 s or longer within 10 minutes). Single glances and one long look never do.
- Evidence wording is exactly "repeated downward off-screen gaze". "Phone detected" appears only when a phone is visible in the frame.
- Accommodation exemptions disable the rules.
- Shadow mode always: the module never stops, fails or rejects anyone, and its failure cannot interrupt the exam.
- Gaze is a consent-gated candidate stream in the event schema.

**Not built:**
- The on-device gaze estimator and the phone detector. They need consented on-device recordings (about 73–456 honest sessions per subgroup, per the feasibility report) and legal review per region (biometric law, EU AI Act Annex III, Colorado SB 26-189, India DPDP).
- So gaze accuracy, recall and subgroup false-positive rates are all **insufficient evidence**, and the release gate keeps the module in shadow mode.

## Works / simulated only / missing

**Works:**
- Exposure fitting and rotation proposals; funnel simulation; causal estimators.
- The gaze rules engine with all of its safety rules.

**Simulated only:**
- All validation in this phase.

**Missing:**
- Real exposure and leak histories, outcome data and gaze data.
- A gaze or phone model.
- TC-15 harvesting detection, TC-16 grader injection and TC-07 screen-share checks (no AI grader or screen capture exists).
