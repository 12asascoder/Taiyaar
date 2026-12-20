# Risk register v0.1

Likelihood and impact are judgement calls (H/M/L), not measurements.

| ID | Risk | L | I | Mitigation | Phase |
|---|---|---|---|---|---|
| K-01 | Recall against our in-house attackers is read as real-world recall | H | H | R-08 statement on every figure; separate "real-world recall" field that stays "insufficient evidence" until consented red-team data exists | 3, 5 |
| K-02 | Synthetic attacks are too easy, so detectors learn script artefacts | H | H | Humanised variants (TC-11), sealed holdout, consented human red-team evaluation, ablations that remove script-only features | 3 |
| K-03 | No real response or session data, so Phase 2's "checked on real responses" cannot pass | M | H | Licensed public response sets for a minimal check; consented pilot (Q4); otherwise report "insufficient evidence" | 2 |
| K-04 | The own code model gives no measurable benefit | H | M | Narrow scope and pre-registered targets T1–T5; stop rule | 4 |
| K-05 | Gaze FPR is higher for darker skin, glasses, eye conditions or keyboard-lookers | H | H | Stratified data, subgroup release gate, exemptions and alternatives, `gaze-unavailable` state, shadow mode | G |
| K-06 | The gaze module disrupts a live exam | M | H | Fail-silent design, fault-injection tests, no blocking UI, no network dependency | G |
| K-07 | Biometric and privacy law (BIPA, GDPR Art. 9, DPDP) applies to gaze and face data | H | H | On-device processing, derived signals only, written consent, DPIA, legal review per region before any collection | G |
| K-08 | Dual-use: attack scripts leak out | L | H | No-egress sandbox, exports limited to labels and metrics, scripts never in client reports | 3 |
| K-09 | Goodhart: tuning on the holdout | M | M | Sealed vault process, aggregate-only API, rotation | 3 |
| K-10 | Licence of a dataset is misread | M | H | Nothing used while "to verify"; registry records who verified and when | all |
| K-11 | LLM-written code contaminates the pretraining corpus | M | M | Pre-2021-06 cutoff; it cannot be ruled out fully, so this is stated in the model card | 4 |
| K-12 | Disk (24 GiB free) blocks Phase 4 or gaze data | H | M | External or cloud storage before Phase 4 / module G | 4, G |
| K-13 | One-person team; Doc B assumed about 20 | H | M | Prompt phases with approval stops; simplest-method rule; no infra beyond need | all |
| K-14 | A client reads the headline as a guarantee | M | H | Gated headline, catalog version on the number, never "cheat-proof" | 5 |
| K-15 | Over-flagging leads to a candidate being harmed despite human review | M | H | No auto-reject; evidence bundle with timestamps; appeals; precision targets so reviewers are not overloaded | 3, 5, G |
