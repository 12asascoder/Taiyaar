# Phase 5: Trust layer

## What was built

| Piece | Where |
|---|---|
| **Integrity Score**: coverage, recall per attack class with 95% intervals, FPR overall and by subgroup, residual risk, date of last test. A headline number is shown only when every gate passes | `twin/trust.py` `integrity_score` |
| Detector release gate: blocked if any subgroup's FPR is more than 1.5× the overall FPR, or the overall FPR's upper bound is above 2%. A blocked detector runs in **shadow mode**: it computes and counts, but no reviewer sees a flag | `trust.detector_release_allowed`, `Twin.integrity_review` |
| Publish gate with blocking: block if reliability's whole 95% interval is below 0.5; warn if its interval reaches below 0.7 or any score lacks evidence. Thresholds can be set per assessment. A block needs a named person and an override reason | `Twin.gate` |
| Wording guard: rejects "cheat-proof", "guarantee", "undetectable", "caught cheating", "emotion", "personality" and "auto-reject" in outward text | `trust.check_wording` |
| Candidate appeals: create a pending item that only a person can decide | `Twin.appeal`, `POST /v1/appeals` |
| Right to erasure: deletes a candidate's events and consent; the audit log keeps the fact of erasure (with a hashed reference), not the data | `Twin.erase_subject`, `POST /v1/subjects/{ref}/erase` |
| Panel: integrity and fairness show "Insufficient evidence" with the reason, and a collapsed **"Simulated only"** section with the numbers, their intervals and the known limitation | `host/refhost.py` |

Existing pieces from Phase 1 complete the layer: tenant isolation, the consent check on every candidate stream, the hash-chained append-only audit log, cost records and the result cache.

## Gates (fixed here, before any real evidence exists)

| Gate | Rule |
|---|---|
| Recall | Lower 95% bound ≥ 0.5 for every tested class |
| FPR | Upper 95% bound ≤ 2% |
| Subgroup FPR | Each subgroup ≤ 1.5 × overall |
| Recency | Last test ≤ 90 days ago |
| Evidence | Consented human red-team or real reviewed sessions, not synthetic |

## Evidence: today's Integrity Score (released Phase 3 detector, synthetic holdout)

| Part | Value |
|---|---|
| Coverage | 0.39 of weighted non-deferred threat classes |
| Recall [95%] | TC-02 0.79 [0.77, 0.81] · TC-05 0.61 [0.59, 0.63] · TC-12 0.68 [0.66, 0.70] · **TC-11 0.07 [0.06, 0.08]** |
| FPR | 0.85% [0.68, 1.07]; worst subgroup (fast experts) 0.99% [0.58, 1.69] (detector v2) |
| Residual risk | 0.80 |
| Not tested | TC-01, 03, 06, 07, 13, 14, 15, 16 |
| Last test | 2026-12-17 |
| **Headline** | **Withheld: gates not met (recall on disguised variants, evidence)** |
| Detector release | Allowed since v2 (was blocked by the fast-expert FPR limit in v1) |

## Tests

`tests/test_phase5.py`, 12 tests:
- No headline on synthetic evidence; a headline only when all gates pass, and each gate can withhold it.
- Untested classes count in full toward residual risk.
- The fairness limit blocks release, and the real release is blocked.
- Banned wording is rejected; the scorecard and panel pass the guard.
- Block and warn thresholds, including per-assessment overrides.
- Appeals; erasure.

Phase 3 tests now also check that the blocked detector creates no flags.

## Works / simulated only / missing

**Works:**
- Every gate, the shadow mode, appeals, erasure, the wording guard and per-assessment thresholds.

**Simulated only:**
- Every Integrity Score number.

**Missing:**
- Real evidence, so no headline can be shown.
- Legal review of the gate values (L-01 to L-12 in `docs/phase0/07_legal_review.md`).
- A retention schedule enforced by a timer (erasure is on request only).
- An appeals user interface in the reference host (the API exists).
