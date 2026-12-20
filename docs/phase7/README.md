# Phase 7: interview integrity (face layer and Dwarpal) — report

Date: 2026-12-19. Everything below is measured by the study scripts named in each section. Every interval is a 95% interval (Wilson for rates, bootstrap where stated).

**Overall state: built and measured, all in shadow mode.** Nothing in this phase is shown to reviewers or affects a candidate until it passes the release gates on consented interview recordings. None exist yet; the recorder to collect them is built.

**Limitation that applies to everything here:** a small in-house model will likely be much weaker than the tools real cheaters use. Detection recall measured against public 2019–2022 datasets, or against our own simulations, must not be presented as recall against real AI-assisted cheating. Validate with consented human red-team sessions (use `/record` on the reference host).

## What works, what is simulated only, what is missing

| Part | Works (measured on real data) | Simulated only | Missing / insufficient evidence |
|---|---|---|---|
| AI-text detector (HC3) | Yes, on 2022 ChatGPT answers | — | Current models, paraphrased or edited AI text, non-native writers, transcripts |
| AI-voice detector (ASVspoof 2019) | Yes, on 2019 synthesis, clean audio | — | Current voice cloning, laptop microphones in rooms, speaker sex/accent |
| Dwarpal: loudspeaker playback | Partly: real voices, simulated loudspeaker | Loudspeaker is a filter | Real phones and laptops in rooms |
| Dwarpal: second voice | **Fails** on held-out speakers | Spliced audio | A working method |
| Dwarpal: answer timing / reading aloud | Rule runs | — | Read vs spontaneous speech data |
| Face: landmarks | Yes (error 0.071 vs 0.55 baseline) | — | Demographic subgroups |
| Face: gaze | Partly: 5.8–7.0° after calibration, **above the 4° limit**, so it reports unavailable | — | Better accuracy, video, phones |
| Face: any-anomaly tier | **Fails** (covered eyes 1.6%, other person 5.8%) | Occlusions, swaps | Continuous consented recordings |
| Collusion rings (TC-06) | — | Yes | Real answer data |
| Item harvesting (TC-15) | — | Yes (crude) | Real account logs |
| Consented recorder | Built, tested, checked in browser | — | 0 sessions recorded |

## 1. AI-text detector (`studies/phase7_text.py`)

Hashed character 3–5-gram logistic model, trained from scratch on HC3 (85,449 answers). Split by question, so test questions are unseen. The threshold is set on validation for 1% false positives on human answers.

| Test (unseen questions) | Value |
|---|---|
| AUC | 0.9995 |
| AI answers flagged at the 1% threshold | 0.991 [0.988, 0.994] (n=4,096) |
| Human answers wrongly flagged | 0.010 [0.008, 0.013] (n=8,941) |
| Length-only baseline: AUC / recall at 1% | 0.770 / 0.000 |

**Human false positives are very uneven by source.** This blocks release on its own:

| Source | Human answers wrongly flagged | AI answers flagged |
|---|---|---|
| reddit_eli5 | 0.002 [0.001, 0.003] (n=7,818) | 0.998 |
| medicine | 0.031 [0.014, 0.065] (n=195) | 0.995 |
| finance | 0.046 [0.032, 0.065] (n=629) | 0.993 |
| open_qa | 0.128 [0.086, 0.186] (n=172) | 0.963 |
| wiki_csai | 0.181 [0.124, 0.257] (n=127) | 0.969 |

Careful, encyclopedic human writing (wiki_csai, open_qa) gets flagged 13–18% of the time. Interview answers by careful or non-native writers are likely to behave the same way. The very high AUC mostly reflects one 2022 model's house style. **Shadow only.**

## 2. AI-voice detector (`studies/phase7_voice.py`)

Small CNN on our own log-mel features, random initialisation, trained on ASVspoof 2019 LA (2 of 9 shards). Split by speaker: 49/10/8 speakers for train/validation/test.

| Test (8 unseen speakers) | Value |
|---|---|
| AUC | 0.9996 |
| EER | 0.006, speaker-bootstrap 95% [0.000, 0.011] |
| Synthetic clips flagged | 0.966 [0.955, 0.975] (n=1,363) |
| Real clips wrongly flagged | 0.000 [0.000, 0.021] (n=175) |

Only 175 real test clips, so the false-positive upper bound is 2.1%. The data is clean studio audio with 2019 synthesis. Today's voice cloning and real microphones are not represented, and speaker sex and accent are not in the package. **Shadow only.**

## 3. Dwarpal behaviour signals (`studies/phase7_dwarpal.py`)

Real LibriSpeech voices in simulated scenarios. Thresholds were calibrated on 20 speakers and reported on 20 other speakers (10 F, 10 M), so samples are small.

| Signal | Detection | Wrong flags on honest audio |
|---|---|---|
| Loudspeaker playback (filtered) | F 0.90 [0.77, 0.96], M 0.80 [0.65, 0.90] (n=40 each) | F 0.10 [0.04, 0.23], M 0.00 [0.00, 0.09] |
| Second voice (spliced) | MM 0.22, FM 0.25, FF 0.67 (n=3–9) | F 0.10, M 0.40 (n=10 each) |
| Honest 5-answer session flagged at all | — | F 0.40 [0.17, 0.69], M 0.20 [0.06, 0.51] |

- **Second voice fails.** Two methods were tried. Pitch two-means flagged 60–65% of single speakers. Spectral two-cluster, the current one, detects about 25% and flags up to 40% of single speakers. Neither is usable; it needs a different approach and real data (D-051).
- **Loudspeaker:** the first method, using each voice's own fundamental, failed. When a loudspeaker removes the fundamental, the pitch tracker locks onto the next harmonic. It was replaced by a fixed 80–250 Hz band share. That works on filtered audio, but false positives are uneven by sex (10% F against 0% M).
- **Reading-aloud timing:** the rule runs mechanically. It cannot be validated, because all LibriSpeech audio is read speech: **insufficient evidence**.
- Honest sessions are flagged 20–40% of the time, so `twin/dwarpal.py` ships with `RELEASED = False`.

## 4. Face layer (`studies/phase7_face.py`)

Our own CNNs trained from random initialisation on MPIIFaceGaze, split by person: 11 people train, 2 validate, 2 test (unseen faces). Training took 7.7 min on the M3 Pro.

| Test (2 unseen people, 2,998 frames) | Ours | Baseline |
|---|---|---|
| Landmarks, mean error / eye-corner distance | 0.071 (median 0.053; 84% below 0.1) | 0.551 (mean shape) |
| Gaze angular error, from the dataset's face crop | 8.4° (person 13: 8.0°, person 14: 8.8°) | 13.2° (mean gaze) |
| Gaze angular error, full pipeline (our landmarks, 128×72 frame) | 9.7° | 13.2° |
| Gaze after per-session 9-dot calibration (`phase7_face_followup.py`) | 7.0° and 5.8° | — |

- **Landmarks work.**
- **Gaze is better than the baseline, but not good enough.** Even after calibration, error (5.8–7.0°) is above the module's own 4° calibration limit (D-039). In use, `twin/gaze.py` would report "gaze unavailable" and raise no gaze flags for these people, which is the intended fail-safe. The limit is unchanged.
- **The any-anomaly tier fails.** Per-person baseline from 200 calibration frames; threshold set on validation people for 1% of normal frames.

| Simulated anomaly (test people) | Gaze-feature tier | Pixel tier (follow-up) |
|---|---|---|
| Normal frames flagged | 0.002 [0.001, 0.004] | 0.454 [0.435, 0.473] |
| Eyes covered | 0.016 [0.012, 0.021] | 0.520 |
| Lower face covered | 0.003 [0.002, 0.007] | 0.511 |
| Half out of frame | 0.498 [0.478, 0.517] | 0.201 |
| Different person | 0.058 [0.049, 0.067] | 0.477 |

(n = 2,598 frames per row.)

  - Gaze features are trained to ignore identity and occlusion, so they barely notice either.
  - Raw pixels flag everything. MPIIFaceGaze frames span days of changing light, so a "same session" baseline cannot be tested fairly on this data.
  - Neither variant is usable. A fair test needs consented continuous recordings (the `occlusion` and `phone_glance` scenarios in `/record`).
- **Not measurable on this data:** subgroup false positives (no demographics), behaviour over time (still frames), phone detection (no phones). **Shadow only; research-only weights (non-commercial licence, D-053).**

## 5. Collusion and harvesting (`studies/phase3b_collusion_harvest.py`, simulated)

- **Collusion rings (TC-06):** answers to the same item are compared by 3-gram Jaccard similarity. The threshold is set on validation so at most 1% of honest candidates appear in any flagged pair. A first attempt calibrated per pair at 0.1%, which still flagged 10% of honest candidates, so calibration moved to candidates (D-050).
  - Seen ring style: members found 0.900 [0.860, 0.929] (n=290); honest candidates flagged 0.015 [0.010, 0.023] (n=1,500).
  - Heavier-edited rings (unseen variant): members found 0.014 [0.005, 0.035]. **Trivially evaded by editing more.**
- **Harvesting (TC-15):** hand-set rule (at least 6 sessions, at least 50% empty submissions, median session at most 3 minutes). Recall 0.98 [0.93, 0.99], false positives 0.000 [0.000, 0.001] (n=5,000). The simulator is crude, so this only shows the rule runs.

## 6. Consented recorder and session player

- `/record` on the reference host. An explicit consent form, which also asks that anyone else recorded agrees. Six staged scenarios. Only 128×72 grey frames at 5 fps and 16 kHz audio leave the browser, stored on this machine only. Withdrawal deletes everything. Optional glasses and accommodation fields support fairness checks.
- The browser check found and fixed three bugs in the candidate session player:
  1. The page config was HTML-escaped inside a `<script>` tag, so the timing recorder never started (it affected the recorder too). A regression test now covers it.
  2. Event ids restarted on reload and were dropped as duplicates.
  3. Text inserted without key presses (dictation, drag-and-drop) was not recorded. It now arrives as `composition`, the channel the detector already models for speech-to-text users.
- Verified in the browser: key bursts arrive as timing statistics only, never key identities.

## Release gates (unchanged)

Flags go to a person, never to an automatic decision. Candidates can appeal. Release needs subgroup false-positive rates within limits on consented interview recordings. Every Phase 7 component is in shadow mode because that evidence does not exist yet. The MPIIFaceGaze-trained weights are **non-commercial** (CC BY-NC-SA 4.0) and must be retrained on consented recordings before any commercial use.

## Tests

`tests/test_phase3b.py` (7) and `tests/test_phase7.py` (12). Full suite: 94 tests, all passing.
