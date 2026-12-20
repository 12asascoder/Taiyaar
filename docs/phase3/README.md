# Phase 3: Adversary twin

> **Known limitation.** A small in-house model will likely be much weaker than the tools real cheaters use. Detection recall measured against it must not be presented as recall against real LLM-assisted cheating. Validate with consented human red-team sessions.

All numbers below are on **synthetic sessions**. No real candidate or red-team data exists yet.

## How to run

```bash
python3 studies/phase3_detectors.py    # about 3 min: seals the holdout, trains both detectors, opens the holdout once
python3 -m unittest discover -s tests -v
```

## What was built

| Piece | File |
|---|---|
| Session simulator and scripted attacks (TC-02 paste, TC-05 answer reuse, TC-12 automation, TC-11 disguised variants). It has no network access, a test runs it with sockets blocked, and it exports only events and labels | `twin/adversary.py` |
| 20 session features, plain-language evidence, gradient boosting (NumPy), metrics with Wilson intervals | `twin/integrity.py` |
| Challenger: 2-layer temporal transformer, trained from random initialisation | `twin/seqdetector.py` |
| Integrity review: scores sessions and creates **review proposals with evidence**, never rejections | `twin/gateway.py` `Twin.integrity_review` |
| Sealed holdout (15,000 sessions, new items, all variants), SHA-256 in `results/phase3/seal.json`, access log | `data/sealed/`, `results/phase3/holdout_access.jsonl` |
| Released detector and its test record | `models/integrity_gbm.json`, `models/integrity_release.json` |

## How honest candidates are simulated (a generative statistical model; all parameters are assumptions)

Each candidate types in bursts separated by thinking pauses, deletes some text, looks things up and sometimes pastes their own code. There are four subgroups: standard (60%), slow typists (15%), fast experts (15%) and speech-to-text users (10%), whose dictation arrives as large inserted chunks. A sequence model for candidates was **not** built: nothing yet shows the statistical model is inadequate, and real sessions to check it against do not exist.

## Evidence: sealed holdout (decision threshold set on validation for ≤ 1% false positives)

Recall by attack variant, gradient boosting (the released detector):

| Variant | Seen in training? | Recall [95%] | n |
|---|---|---|---|
| TC-02 paste: whole, chunked, paste then edit | yes | 1.00 [0.99, 1.00] each | 524–554 |
| TC-05 leaked answer, pasted | yes | 1.00 [0.99, 1.00] | 628 |
| TC-05 leaked answer, typed | yes | 0.80 [0.77, 0.82] | 726 |
| TC-12 automation, fixed or jittered timing | yes | 1.00 [0.99, 1.00] each | 646–653 |
| **TC-11: pasted answer retyped by hand** | **no** | **0.07 [0.05, 0.10]** | 473 |
| **TC-11: leaked answer heavily edited** | **no** | **0.06 [0.04, 0.08]** | 681 |
| **TC-11: automation with human-like timing** | **no** | **0.07 [0.06, 0.09]** | 685 |

Per class: TC-02 0.79 [0.77, 0.81], TC-05 0.61 [0.59, 0.63], TC-12 0.68 [0.66, 0.70]. AUC 0.885.

False-positive rate on honest sessions: overall 1.12% [0.93, 1.37] (n = 8,894).

| Subgroup | FPR [95%] | n |
|---|---|---|
| standard | 0.92% [0.70, 1.22] | 5,411 |
| slow | 0.86% [0.48, 1.53] | 1,279 |
| speech to text | 1.34% [0.77, 2.33] | 895 |
| **fast expert** | **2.06% [1.42, 2.98]** | 1,309 |

Transformer challenger: the same recall on everything except human-like automation (0.15 against 0.07), but a fast-expert FPR of **6.3%** [5.1, 7.8] and 2.4 minutes of training against 3 seconds. Both scored the same on validation (mean recall 0.975), so the simpler model was kept (D-030).

## What this means

- Crude, scripted cheating is easy to catch in simulation. That says little about real cheating.
- **Disguised variants evade both detectors.** This is the honest headline: the detectors learn the scripts they were shown.
- **Fast typists are wrongly flagged about twice as often** as standard typists. With a subgroup false-positive limit of 1.5× the overall rate, the Phase 5 release gate blocks this detector. That is the intended behaviour.
- A flag only creates a review proposal, with evidence such as "87% of inserted text arrived by paste". It never rejects, stops or fails a candidate.

## Works / simulated only / missing

**Works:**
- The attack sandbox and sealed-holdout procedure.
- Both detectors, the review proposals, and metrics with intervals per class and subgroup.

**Simulated only:**
- Every behaviour model and every number above.

**Missing:**
- Consented human red-team sessions; there is no real recall at all.
- TC-03 and TC-06 (planned for 3b).
- Real browser telemetry from the reference host's candidate player. The host-side player remains a simple event emitter; the twin consumes the same schema.
- Collusion detection.

## Update 2026-12-19: fairness fix (detector v2, D-045)

**Cause.** Honest fast typists who chose the same solution approach as a leaked answer looked like someone retyping that leaked answer: similar answer, fast and smooth typing.

**Fix, decided on validation only:**
- Honest subgroups are weighted equally in training.
- The threshold is the strictest of the per-subgroup 1%-FPR thresholds on a larger validation set (12,000 sessions).
- Subgroup labels are never used when scoring a candidate.

The holdout was opened once for v2 (`results/phase3/holdout_access.jsonl`). The v1 results are kept in `results/phase3/detectors_v1.json`.

| Holdout | v1 | **v2** |
|---|---|---|
| FPR overall | 1.12% | **0.85%** [0.68, 1.07] |
| fast expert | 2.06% | **0.99%** [0.58, 1.69] |
| standard | 0.92% | 0.96% [0.73, 1.26] |
| slow | 0.86% | 0.63% [0.32, 1.23] |
| speech to text | 1.34% | 0.34% [0.11, 0.98] |
| Recall TC-02 / TC-05 / TC-12 | 0.79 / 0.61 / 0.68 | 0.79 / 0.61 / 0.68 |
| Disguised variants (TC-11) | 0.06–0.07 | 0.06 |

The v2 detector **passes the fairness release gate** and now creates review proposals; it no longer runs in shadow mode. Disguised variants still evade it, and all evidence is simulated, so the Integrity headline stays withheld.
