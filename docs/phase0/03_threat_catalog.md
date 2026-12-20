# Threat catalog v0.1

Based on Doc B Part II §6 (TC-01 to TC-12), adjusted for the prompt. **Classes, not recipes**: this file names attack classes and the signal families used to detect them. Operational details stay inside the attack sandbox and are not exported.

Recall fields were updated after Phase 3 (2026-12-19). "Simulated" means measured only on synthetic sessions (docs/phase3/README.md), which is **not** evidence of recall against real cheating.

Prevalence weights are **placeholder analyst estimates** (H = 3, M = 2, L = 1) for computing coverage only. They will be replaced with measured data as consented red-team and review data accrue (Doc B Part II §21.2).

| ID | Class | Signal families | Our simulation | Phase | Weight | Recall |
|---|---|---|---|---|---|---|
| TC-01 | Second-device LLM relay | Solution appears fully formed, typing cadence, similarity to known solutions | Scripted typist replaying *our own* reference solutions with human-like timing. **Simulated only**: no real LLM involved. | 3b (after 3) | H | not measured |
| TC-02 | In-editor AI paste | Paste source flag, paste-to-edit ratio, edit-history shape | Scripted paste of reference or own-model solutions | **3** | H | simulated 0.79 [0.77, 0.81] |
| TC-03 | Remote-desktop helper | Remote-session indicators, input anomalies | Real remote-desktop tool inside the sandbox VM, scripted helper | 3b | H | not measured |
| TC-04 | Virtual camera substitution | Virtual-device flag, liveness | **Deferred** (media attack, prompt rule) | deferred | H | not measured |
| TC-05 | Answer-leak reuse | Similarity to leaked solutions in our item bank | Scripted submission of "leaked" reference solutions with edits | **3** | H | simulated 0.61 [0.59, 0.63] |
| TC-06 | Collusion ring | Cross-session solution and timing similarity | Multiple scripted agents sharing answers | 3b | M | not measured |
| TC-07 | Screen-share evasion | Capture-integrity checks | Deferred until the reference host has screen capture | 6 | M | not measured |
| TC-08 | Proxy candidate | Identity continuity | **Deferred** (biometric identity) | deferred | H | not measured |
| TC-09 | Real-time deepfake video | Liveness, temporal artefacts | **Deferred** | deferred | H | not measured |
| TC-10 | Voice cloning | Synthetic-speech indicators | **Deferred** | deferred | M | not measured |
| TC-11 | Humanised evasion of TC-01/02 | Robustness on variants | Parametric jitter of timing and edit patterns on TC-02 | 3 (variants) | H | simulated 0.07 [0.06, 0.08] |
| TC-12 | Automation: agentic browser or scripted input | Input provenance, timing regularity, synthetic events | Playwright-driven session against the reference host | **3** | H | simulated 0.68 [0.66, 0.70] |
| TC-13 | Off-screen device use (phone or notes) | Repeated or long downward off-screen gaze; phone visible in frame | Consented actors only. Gaze evidence never proves phone use. | G (after 3) | H | not measured |
| TC-14 | Phone visible in frame | Object detection | Consented actors only | G | M | not measured |
| TC-15 | Item harvesting and multi-account retakes | Account linkage, exposure spikes, score drift | Scripted harvesting accounts in the reference host | 6 (exposure) | M | not measured |
| TC-16 | Prompt injection against AI graders | Grader consistency under injected text | Only if an AI grader exists (Phase 6 workplace) | 6 | M | not measured |

Added beyond Doc B: TC-13 and TC-14 (gaze and phone, from the prompt), TC-15 (harvesting, needed by the exposure model), and TC-16 (from Doc A).

## Known limitation (shown on every recall figure)

> Attacks in this catalog are simulated by scripts and a small in-house model. They are much weaker and less varied than the tools real cheaters use. Recall measured against them **is not** recall against real LLM-assisted cheating. Real-world recall is estimated only from consented human red-team sessions, and is reported as "insufficient evidence" until enough sessions exist.

## Catalog rules (from Doc B, kept)

1. Each class has an owner, a definition, signal families, a test design and a recall estimate with an interval.
2. A new class enters only after analyst review, and gets a baseline campaign within 7 days.
3. Retired classes stay in the history so older reports can be reproduced.
4. The Phase 3 sealed holdout is stratified by class and variant. Detector code cannot read its labels.
