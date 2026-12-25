# Progress against the 2026-12-25 brief

| Part | Built | Proof |
|---|---|---|
| A Ship | Privacy and contact pages, smoke test, audit and secret scan in CI, container database path, device checklist, licence options | `node prep/scripts/smoke.mjs <url>` |
| B Foundations | Accounts, roles, CSRF, CSP, rate limits, schema checks, server-owned assessments, signed hash-chained log, sandbox | `cd prep && npm test` (`assess`, `sandbox`, `lib`) |
| C Integrity | Edit replay signals, token similarity, variants, exposure and retire, proctored mode, ID adapter | same |
| D Product | Progress sync, test payments, 4 languages, 40 problems, résumé questions, recruiter dashboard, signed webhook export, booking, accommodations | same, plus `problems` |
| E Evidence | Study mode and export to `redteam_eval.py`, protocols, consent forms, lawyer pack, licence-gated retraining | `npm test`, `python3 -m unittest discover -s tests` |

Last local run: 98 engine tests, 40 app tests, all passing. Browser check: recruiter creates, candidate takes and submits, recruiter reviews.

## Detection quality
The released detector, its threshold and the release gates were **not changed**, and the sealed holdout was not opened, so before equals after (simulated sessions): FPR 0.85% [0.68, 1.07], n=8894. Recall: copy-paste class TC-02 0.787 [0.769, 0.804] n=2087; TC-05 0.612 [0.590, 0.633] n=2035; TC-12 0.675 [0.654, 0.695] n=1984. Disguised variants: retype 0.059 [0.041, 0.084], heavy edit 0.056 [0.041, 0.076], humanised 0.058 [0.043, 0.079].

The new replay flags, observations and similarity measure have **no measured recall or false-positive rate**.

Not built: an export path for the honest-only study, in-app appeals, web monitoring for leaked questions, a screen for exposure counts and retiring problems (API only).
