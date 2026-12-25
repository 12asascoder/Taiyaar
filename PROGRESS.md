# Progress against the 2026-12-25 brief

| Part | Built | Proof |
|---|---|---|
| A Ship | Privacy and contact pages, smoke test, audit and secret scan in CI, container database path, device checklist, licence options | `node prep/scripts/smoke.mjs <url>` |
| B Foundations | Accounts, roles, CSRF, CSP, rate limits, schema checks, server-owned assessments, signed hash-chained log, sandbox | `cd prep && npm test` (`assess`, `sandbox`, `lib`) |
| C Integrity | Edit replay signals, process check, token similarity, variants, leak warning and retire screen, proctored mode, ID adapter | same |
| D Product | Progress sync, test payments, 4 languages, 40 problems, résumé questions, recruiter dashboard, signed webhook export, booking, accommodations | same, plus `problems` |
| E Evidence | Study mode and export to `redteam_eval.py`, protocols, consent forms, lawyer pack, licence-gated retraining | `npm test`, `python3 -m unittest discover -s tests` |

Last local run: 98 engine tests, 47 app tests, all passing.

## Detection quality
The released detector, its threshold, the release gates and the sealed holdout are **unchanged**; on its own simulator it remains FPR 0.85% [0.68, 1.07] (n=8894), disguised variants about 6%.

Assessment sessions (position-level simulator, [results with intervals](docs/results/process_eval.txt)): before this change a flag came from the replay rules or the detector; after it, from the replay rules only.

- Honest false flags: 15–40% (detector) and 36% of simulated dictation users (a replay rule) before; 0% in every simulated group after.
- Flag recall on retyped answers: about 25% before (no higher than on honest sessions, so it told them apart no better); 0% after. Pasted and injected blocks: 100% both.
- New process check, context only: retype 6.0% [4.7, 7.6], edited 1.0%, human-like 0.9%, imitated revision 0.0%; honest at most 1.1% [0.6, 2.0]; n=1000 per row.

The held-out seed was moved twice, each time after an earlier held-out run exposed a fault (detector adapter and simulated dictation; then the dictation flag). The process check's features and threshold rule were not changed to improve attack numbers.

Not built: an export path for the honest-only study, in-app appeals, web monitoring for leaked questions. Face anomaly tier still fails (needs recordings).
