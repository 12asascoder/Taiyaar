# Taiyaar

**Taiyaar** ("ready") is the main product. People use it to learn by building real projects, practise the technical round, and rehearse a spoken interview with the **Taiyaar Agent**. The app lives in `prep/` (React + Express), and the Taiyaar Agent engine behind it is the rest of this folder.

```bash
cd prep && npm start      # builds and serves http://localhost:8710
cd prep && npm test       # 11 tests: answer scorer, delivery analyser, server endpoints, engine link
```

Details: `prep/README.md` (what each part does) and `docs/prep/DESIGN.md` (design and rules).

## What a learner gets

| Section | What it does |
|---|---|
| Learn by project | Choose a language, a stack and a project, then build it step by step: what it is, prerequisites, animated data flow, HLD, LLD, set up, walkthrough, and a live demo. Coding standards as Do / Don't pairs |
| System design | Building blocks, then TinyURL with a slider from 100 to 50 million users that changes the architecture and the traffic estimates |
| Technical round | 8 timed coding problems run against real tests in the browser, with hints and approaches; a concepts quiz |
| Interview round | A full-screen, voice-only interview room (below) |

## The interview room

- **The Taiyaar Agent speaks, then listens.** It reads each question aloud (optional on-device voice) and opens the microphone when it finishes. Your turn ends after about 2.5 s of silence. Answers are spoken only; the chat is a read-only transcript.
- **Feedback and follow-ups** come from our own coverage model. It checks whether the answer covered the question's key points, checks the STAR structure, and asks a follow-up about what was missed. Delivery feedback (pace, pauses, time to first word) is measured on the device.
- **Coding environment.** An editor opens inside the room, on demand or as the last round of the technical tracks. When you submit, the Taiyaar Agent engine's trained integrity detector reviews the session through `tools/taiyaar_engine.py`. It receives only typing timing, paste sizes and switches away from the window, never your code. It describes what it saw and never decides anything.
- **Camera:** a self-view only, so the room feels real. Nothing is recorded, sent or analysed.
- **Privacy:** practice history stays in the browser. The server keeps nothing about learners.

**Exceptions to "own models only", both opt-in and off by default:**
- The browser's speech-to-text (D-056), needed to score *what* was said. Chrome and Edge may send the audio to Google or Microsoft. With it off, content is reported as insufficient evidence and only delivery is measured.
- The operating system's on-device voice for the agent (D-061). A cloud voice is never used.

**Limits of the Taiyaar side:**
- The coverage model checks key points, not correctness.
- The pace estimate correlates 0.71 with counted syllables on read speech and has not been checked on laptop microphones.
- The integrity detector was tested on synthetic sessions only (see the known limitation below).

## Behind Taiyaar: the Taiyaar Agent engine

The engine is a digital twin that red-teams hiring assessments: it simulates candidates, attackers, items, proctoring and scoring, and sends recommendations back for a person to approve. Taiyaar uses it live:
- **Integrity detector:** reviews the coding sessions in the interview room.
- **Delivery signals:** a browser port of Dwarpal's timing analysis, validated on the engine's LibriSpeech data.
- **Rules:** Taiyaar follows the engine's rules: own models only, no emotion or personality inference, nothing decided automatically.

The project folder is still named `HR AGENT` so paths, tests and studies keep working (D-063).

> **Known limitation.** A small in-house model will likely be much weaker than the tools real cheaters use. Detection recall measured against it must not be presented as recall against real LLM-assisted cheating. Validate with consented human red-team sessions.

## Run the engine

```bash
pip install -r requirements.txt           # Python 3.14
python3 -m unittest discover -s tests -v   # 94 tests, about 30 s
python3 run.py 8701 8702                   # reference host on http://127.0.0.1:8701, twin on 8702
```

Studies (each writes JSON to `results/`): `studies/phase2_recovery.py`, `phase2_realdata.py`, `phase3_detectors.py`, `phase3b_collusion_harvest.py`, `phase4_lm.py prepare|train|eval`, `phase6_extensions.py`, `phase7_prepare.py face|voice|speech|text`, `phase7_text.py`, `phase7_voice.py`, `phase7_dwarpal.py`, `phase7_face.py`, `phase7_face_followup.py`.

## Phase summary

| Phase | Exit evidence | Status |
|---|---|---|
| 0 Design | Requirements, conflicts, threat catalog, data plan, feasibility, risks, legal review (`docs/phase0`) | approved |
| 1 Foundations | Plugin, gateway, schema, consent, audit chain, versioned world model, cache, costs; end to end in the browser (`docs/phase1`) | approved |
| 2 Psychometric twin | Recovery gate passed (90% coverage a 0.887, d 0.894); real responses (LSAT7, SAT12) passed fit and back-test (`docs/phase2`) | built without per-phase approval (D-027) |
| 3 Adversary twin | Sealed holdout. Scripted attacks about 100% caught; **unseen disguised variants 6–7%**; v2 fixed the fast-typist FPR gap (0.99% against 0.85% overall, D-045) (`docs/phase3`) | built without per-phase approval (D-027) |
| 3b Collusion, harvesting, session player | Rings found 90% (simulated), **heavier edits evade (1.4%)**; harvesting rule runs; session player and consent checked in the browser (3 bugs fixed) (`docs/phase7` §5–6) | built |
| 4 Own language model | T1 and T2 pass; **T3 fails (pass@10 15%)**; T4 insufficient evidence; T5 pass (`docs/phase4`) | stopped at T3; no paid compute (D-041, D-043) |
| 5 Trust layer | Integrity Score with gates; **headline withheld** (recall and evidence gates fail); detector v2 passes the fairness release gate (v1 had been blocked into shadow mode); appeals, erasure, wording guard (`docs/phase5`) | built without per-phase approval (D-027) |
| 6 Extensions | Exposure survival model, funnel Monte Carlo and causal estimators recover known truth; gaze module rules in shadow mode (`docs/phase6`) | built without per-phase approval (D-027) |
| 7 Face layer and Dwarpal | AI-text AUC 0.9995 but **human FPR 0.2–18% by domain**; AI-voice EER 0.006 (2019 data); loudspeaker rule works on filtered audio; **second-voice and face anomaly tiers fail**; gaze 5.8–7.0° (**above the 4° limit**); consented recorder built (`docs/phase7`) | all shadow mode (D-050 to D-055) |
| Taiyaar app | `prep/`: project lessons, system design, technical round, and a voice-only interview room with our own coverage model, hands-free turns, an in-room coding environment and a live engine review; pace estimate correlates 0.71 with counted syllables | built and checked in the browser (D-056 to D-063) |

## What works (tested on this Mac)

- **Host connection:** a signed, tenant-isolated plugin and gateway, with idempotent events and one event schema for real and synthetic sessions. Inference never sees the synthetic flag.
- **Records and traceability:** consent checks on every candidate stream, a hash-chained append-only audit log, a versioned world model, caching and cost records. Scores regenerate exactly from data version, model version and seed.
- **Item model:** a Bayesian item model and a response-time model with intervals beside every score, calibrated from response events with a held-out back-test.
- **Attack simulation and detection:** a network-isolated attack simulator, two detectors, a sealed holdout, and metrics with intervals per class and subgroup.
- **Reviews and gates:** review proposals with plain-language evidence, never rejections. A publish gate (approve, warn or block, with a named override); an Integrity Score that withholds its headline until gates pass; a fairness release gate with shadow mode.
- **Candidate rights:** appeals and erasure.
- **Language model:** our own tokenizer, 5-gram baseline and transformer, trained from random initialisation; generated code runs only in a no-network sandbox.
- **Extensions:** the exposure survival model with rotation proposals, the funnel simulation, causal estimators, and the gaze rules engine.
- **Phase 7 (on public data, shadow mode):** own AI-text and AI-voice detectors, facial landmark and gaze networks, Dwarpal loudspeaker rule; a consented recorder at `/record` on the reference host.

## Simulated only

- **Every detection, fairness and Integrity number:** synthetic sessions from `twin/adversary.py`.
- **Parameter-recovery, exposure, funnel and causal validation:** synthetic data with known truth.
- **Collusion and harvesting:** synthetic answers and account logs.
- **Phase 7 scenarios:** second voice, loudspeaker playback and face anomalies are spliced, filtered or edited versions of real recordings.
- **Real data used:** LSAT7 and SAT12 (offline model check); the Python standard library (language model); HC3, ASVspoof 2019 LA, LibriSpeech dev-clean and MPIIFaceGaze (Phase 7; see `data/registry.json`).

## Missing, and what each item needs

| Gap | Needs |
|---|---|
| Real recall against cheating | Consented human red-team sessions |
| A headline Integrity Score | The above (recall and evidence gates still fail) |
| A stronger language model (T3) | No paid compute (D-043). Only free route: your permission to download a licensed code corpus, then a longer local run (about 17 h for Tier M) |
| Gaze accuracy within 4°, phone detection, a working anomaly tier and second-voice detector, subgroup FPR for every Phase 7 part | Consented recordings via `/record`, then per-region legal review |
| Commercial use of face weights | Retrain on consented recordings (MPIIFaceGaze is non-commercial) |
| Remote desktop (TC-03); collusion robust to heavier edits | Real answer data; a semantic similarity measure |
| Real exposure, outcome and funnel data | A pilot tenant with consent |
| Fully own-model voice interview | Our own speech-to-text (to score answers without the browser transcript) and our own voice; both need licensed speech data and training |
| Delivery feedback checked on real conditions | Consented recordings from laptop microphones and spontaneous answers |
| Legal sign-off | Counsel on L-01 to L-12 (`docs/phase0/07_legal_review.md`) |

## Records

- Decision log: `docs/decision_log.md` (D-001 to D-063).
- Model cards: `docs/model_cards/`.
- Datasheets: `docs/datasheets/`.
- Dataset registry: `data/registry.json`.
