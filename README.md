# Taiyaar

**Taiyaar** ("ready") is the main product. People use it to learn by building real projects, practise the technical round, and rehearse a spoken interview with the **Taiyaar Agent**. It also has an opt-in [assessment mode](#assessment-mode), which is **not for real hiring**. The app lives in `prep/` (React + Express), and the Taiyaar Agent engine behind it is the rest of this folder.

```bash
cd prep && npm start      # builds and serves http://localhost:8710
cd prep && npm test       # 54 tests: scorer, delivery, server, assessments, sandbox attacks
```

Details: `prep/README.md` (what each part does) and `docs/prep/DESIGN.md` (design and rules).

![Animated overview: learners use Taiyaar; an assessment host sends signed events to the digital twin; a person makes every decision](docs/diagrams/how-it-works.svg)

**Contents:** [How it works](#how-it-works) · [Assessment mode](#assessment-mode) · [Integrity](#assessment-integrity) · [Deploy](#deploy) · [Compared with industry products](#compared-with-industry-products) · [Completion checkpoints](#completion-checkpoints)

## How it works

### What runs where

```mermaid
flowchart LR
  subgraph Browser["Learner's browser"]
    UI[React app]
    W[Web Worker<br/>runs the learner's code]
    A[Delivery analyser<br/>pace and pauses]
  end
  subgraph Server["Deployed server (Docker)"]
    E[Express API]
    S[Coverage scorer]
    P[Python engine bridge]
    M[(integrity_gbm.json)]
  end
  UI --> W
  UI --> A
  UI -- answer text --> E --> S
  UI -- typing timing, paste sizes --> E --> P --> M
```

The diagram shows practice mode, where video never reaches our server, and audio does only if you choose Taiyaar's speech-to-text. With the opt-in speech-to-text on, the browser may send audio to its own provider.

### One interview turn and the coding review

```mermaid
sequenceDiagram
  actor L as Learner
  participant B as Browser
  participant S as Taiyaar server
  participant D as Integrity detector
  B->>L: asks a question
  L->>B: answers out loud
  B->>B: measures pace and pauses
  B->>S: transcript (opt-in only)
  S-->>B: covered points and a follow-up
  L->>B: writes code, submits
  B->>S: timing and sizes, never the code
  S->>D: 20 session features
  D-->>S: score and evidence
  S-->>B: "a person would review this" or "below threshold"
```

### The assessment twin loop

```mermaid
flowchart TD
  H[Assessment host] -- signed events --> G[Gateway<br/>tenant check, idempotent]
  G --> C{Consent?}
  C -- no --> X[Stream dropped and logged]
  C -- yes --> V[(Versioned world model<br/>+ hash-chained audit log)]
  V --> I[Item model] --> R[Recommendations]
  V --> T[Attack simulator + detectors] --> F{Release gates pass?}
  F -- no --> Z[Shadow mode:<br/>counted, not shown]
  F -- yes --> R
  R --> P([A person approves or rejects])
  P --> H
```

## Assessment mode

Separate from practice, and only for signed-in users.

- **Recruiter:** creates an assessment, grants extra time, replays how each answer was written and records a decision. Nothing is exported before that.
- **Candidate:** one server-chosen question at a time (40 in the bank), in Python, JavaScript, Java or C++, run in a sandbox against hidden tests, then follow-up questions about their code.
- **Proctored (opt-in, with consent):** also asks for full screen and screen sharing, and sends encrypted camera snapshots. The camera can be waived as an accommodation.
- **Admin:** sees how often each question was shown, gets a warning if it looks leaked, and can retire it.
- **Privacy:** data is deleted after 30 days by default. Users can export or delete their account.

## Assessment integrity

A flag is evidence for a person, never a verdict. Nothing is rejected automatically.

```mermaid
flowchart LR
  E[Signed edit log] --> R[Replay: does it rebuild the submitted code?]
  R --> F[Flags: paste, injected block, impossible or robotic typing, silent gap]
  R --> P[Process check: did the code develop like working it out?]
  R --> D[Released detector]
  C[Submitted code] --> S[Similarity to other candidates]
  S --> F
  P --> X[Context]
  D --> X
  F --> H([A named person decides])
  X --> H
  H -.follow-up questions and a changed requirement.- Q[Candidate explains]
```

**Measured on simulated sessions only** (1,000 held-out sessions per row; honest rows are false-positive rates, the rest are recall). Rebuild with `cd prep && node study/process_eval.mjs`, which prints the 95% intervals.

| Simulated session | Replay rules (raise a flag) | Released detector (context only) | Process check (context only) |
|---|---|---|---|
| Honest, typical | 0.0% | 20.0% | 0.0% |
| Honest, writes straight through | 0.0% | 14.5% | 1.1% |
| Honest, slow | 0.0% | 40.0% | 0.0% |
| Honest, dictation | 0.0% | 0.0% | 0.0% |
| Honest, long pauses | 0.0% | 35.0% | 0.0% |
| Pasted answer | 100% | 100% | 0.0% |
| Injected block | 100% | 0.0% | 0.0% |
| Retyped copy | 0.0% | 25.0% | 6.0% |
| Retyped, then edited | 0.0% | 40.0% | 1.0% |
| Retyped with human-like timing | 0.0% | 5.8% | 0.9% |
| Imitates revision (knows the checks) | 0.0% | 20.5% | 0.0% |

Read this before relying on any of it:
- **Retyping a copied answer is still mostly undetected.** The new process check catches about 6% of plain retyping and about 1% of better disguises.
- **The released detector does not transfer to assessment sessions.** It was released at 0.85% false positives on its own simulator, but marks 15–40% of honest ones here. It is shown to the reviewer and no longer raises a flag. Practice mode still shows the learner its score.
- The two simulators disagree, and both were written inside this project. Only consented sessions from real people can settle it.
- The process check was fitted on honest sessions only (never on cheating, per D-032).
- Code similarity and the question leak warning have no measured rates.
- The face anomaly tier still fails, and stays off: a fair test needs consented continuous recordings.

## Deploy

Only the Taiyaar app is deployable. The [Dockerfile](Dockerfile) ships the app and one detector, and leaves out the reference host, the attack simulator, recordings and the non-commercial face weights.

1. Push this repository to GitHub.
2. On [Render](https://render.com), choose **New > Blueprint** and pick the repository. [render.yaml](render.yaml) does the rest.
3. Open the URL Render gives you and check `/healthz`.

Any host that runs a Docker image works: set `PORT` if it needs a different one. The free Render plan sleeps when idle, so the first visit is slow.

**The reference host and `/record` must not be put on the internet:** they have no login.

**Assessment mode** needs Docker for its sandbox and a persistent disk (`DB_PATH`); the single container above has neither a sandbox nor, on free plans, a disk. Grant roles on the server with `node server/admin.js role <email> recruiter`. Settings: `CONTACT_EMAIL`, `PROCTOR_KEY` (32 random bytes, base64), `PAYMENT_WEBHOOK_SECRET`, `ATS_WEBHOOK_URL`, `ATS_WEBHOOK_SECRET`, `RETENTION_DAYS`, `RETENTION_BY_REGION`, `TRUST_PROXY`.

## Compared with industry products

From public comparison articles read on 2026-12-25, mostly third-party and not checked against the vendors. "Missing" means not in this repository.

| Common in current products | Here |
|---|---|
| Copy-paste, tab-switch and typing-pattern signals | Yes |
| A person reviews flags | Yes, by design |
| Code similarity between candidates | Yes, unvalidated |
| Rotating questions and watching for leaks | Partial: variants, exposure counts, solve-rate warning and retiring; no web monitoring |
| Screen sharing, screenshots, lockdown app | Partial: notices when sharing stops; **no screen capture or lockdown** |
| Webcam face checks during a test | **Missing**: snapshots for a person only |
| Government ID verification | **Missing**: adapter with a fake |
| Questions from a résumé or job description | Partial: matches a fixed skill list |
| Answer quality scoring | Partial: checks key points, unvalidated |
| Accounts, progress across devices, payments | Accounts and sync yes; **payments test-mode only** |
| Many coding languages and a large problem bank | Python, JavaScript, Java, C++; 40 assessment problems |
| Recruiter dashboard and applicant-tracking integrations | Dashboard and one signed webhook |
| Human mock interviewers | Booking only; no call or payment |

Sources: [platform comparison](https://prachub.com/resources/codesignal-vs-hackerrank-for-candidates-scoring-proctoring-question-formats-and-score-reports), [what interview platforms monitor](https://extrabrain.app/blog/what-interview-platforms-monitor/), [mock interview tools](https://four-leaf.ai/blog/best-mock-interview-platforms-2026), [with sources](https://thita.ai/blog/interview/best-ai-mock-interview-tools).

Some of these conflict with the project's rules (own models only, no emotion inference, nothing decided automatically), so adding them is a product decision.

## Completion checkpoints

Ticked means done and checked. Last updated 2026-12-25.

**1. Prototype**
- [x] Engine phases 0 to 7 built (see [Phase summary](#phase-summary))
- [x] Taiyaar app: lessons, system design, technical round, interview room
- [x] Automated tests: 98 engine, 54 app

**2. Public practice app**
- [x] Navigation, interview, editor, phone layout and error-leak bugs fixed
- [x] Docker image definition, health check, smoke test, privacy and contact pages (privacy text not yet approved; contact address not yet set)
- [x] CI green on GitHub: tests, dependency audit, image build and Docker sandbox attacks
- [ ] Deployed to a public URL and checked there
- [ ] Speaking, camera and microphone checked on real laptops and phones ([checklist](docs/device_checklist.md))
- [ ] Repository licence chosen ([options](docs/licence_options.md)); visibility confirmed (public today)

**3. Assessment mode**
- [x] Accounts, roles, server-owned questions, clock and scores, signed event log
- [x] Code sandbox for four languages, 40 questions, recruiter dashboard
- [x] Replay flags, process check, code similarity, leak warning (measured on simulation only, or not at all)
- [ ] A host with Docker and a persistent disk, so assessments can run
- [ ] Real identity, payment and applicant-tracking providers (fakes or a generic webhook today)
- [ ] Reliable detection of retyped answers

**4. Evidence** ([collection plan](docs/collection_plan.md))
- [x] Scoring script for red-team sessions: [redteam_eval.py](studies/redteam_eval.py)
- [x] Study mode with consent and export, [protocols](docs/study/protocols.md), [consent forms](docs/study/consent_forms.md) (drafts), [lawyer questions](docs/legal/lawyer_question_pack.md)
- [ ] Legal review (L-02, L-04, L-05, L-11)
- [ ] Rehearsal with 3 to 5 people
- [ ] Coding red-team study: recall and false-positive rate on real people
- [ ] At least 189 honest sessions for the false-positive gate
- [ ] Staged recordings for voice and face signals

**5. Use in real hiring** (not ready, and should not be used for it yet)
- [ ] All release gates pass, including disguised attacks (about 6% caught by the released detector on its own simulator)
- [ ] Legal sign-off per region (L-01 to L-12)
- [ ] A real host integration with authentication
- [ ] Face models retrained on commercially usable data

What still needs a person is in [BLOCKED.md](BLOCKED.md); threats and remaining risk in [THREATS.md](THREATS.md).

## What a learner gets

| Section | What it does |
|---|---|
| Learn by project | Choose a language, a stack and a project, then build it step by step: what it is, prerequisites, animated data flow, HLD, LLD, set up, walkthrough, and a live demo. Coding standards as Do / Don't pairs |
| System design | Building blocks, then TinyURL with a slider from 100 to 50 million users that changes the architecture and the traffic estimates |
| Technical round | 8 timed coding problems run against real tests in the browser, with hints and approaches; a concepts quiz |
| Interview round | A full-screen, voice-only interview room (below) |
| Practice languages | Technical problems in JavaScript (in the browser), or Python, Java and C++ (server sandbox) |
| Your own project | Paste a public GitHub link and answer questions about its parts, dependencies and files (rule-based, not an AI model) |
| Profile | Completion status for every activity, progress across devices, data export and deletion |
| Coaching (signed in) | Questions picked from a résumé or job description, and booking a human interviewer |

## The interview room

- **The Taiyaar Agent speaks, then listens.** It reads each question aloud (optional on-device voice) and opens the microphone when it finishes. Your turn ends after about 2.5 s of silence. Answers are spoken only; the chat is a read-only transcript.
- **Feedback and follow-ups** come from our own coverage model. It checks whether the answer covered the question's key points, checks the STAR structure, and asks a follow-up about what was missed. Delivery feedback (pace, pauses, time to first word) is measured on the device.
- **Coding environment.** An editor opens inside the room, on demand or as the last round of the technical tracks. When you submit, the Taiyaar Agent engine's trained integrity detector reviews the session through `tools/taiyaar_engine.py`. It receives only typing timing, paste sizes and switches away from the window, never your code. It describes what it saw and never decides anything.
- **Camera:** a self-view only, so the room feels real. Nothing is recorded, sent or analysed.
- **Sign-in:** the app needs an account. Progress is stored with it, and the Profile page shows what is completed and what is left.

**Exceptions to "own models only", all opt-in and off by default:**
- Taiyaar's speech-to-text (D-067), built on the third-party `distil-whisper/distil-small.en` model. The answer is sent to our server, transcribed there and deleted. It appears only when the server has the library and model installed (below).
- The browser's speech-to-text (D-056), needed to score *what* was said. Chrome and Edge may send the audio to Google or Microsoft. With it off, content is reported as insufficient evidence and only delivery is measured.
- The operating system's on-device voice for the agent (D-061). A cloud voice is never used.

**Limits of the Taiyaar side:**
- The coverage model checks key points, not correctness.
- The pace estimate correlates 0.71 with counted syllables on read speech and has not been checked on laptop microphones.
- The integrity detector was tested on synthetic sessions only (see the known limitation below).

## Speech-to-text (optional)

Built by Sarthak in `asr/`. To turn it on, install the library and fetch the model once, then restart the app:

```bash
pip install transformers
```

```bash
python3 -c "from huggingface_hub import snapshot_download as d; d('distil-whisper/distil-small.en', allow_patterns=['*.json', '*.txt', 'model.safetensors'])"
```

```bash
python3 asr/serve.py --check
```

No output from the last command means it is ready, and the interview room then offers **Taiyaar's speech-to-text**. Set `ASR=off` to disable it. English only. Checked once with computer-generated speech, which it transcribed correctly; accuracy on real voices and accents has not been measured. If the download stalls, run it again with `HF_HUB_DISABLE_XET=1`; it resumes.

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
python3 -m unittest discover -s tests -v   # 98 tests, about 30 s
python3 run.py 8701 8702                   # reference host on http://127.0.0.1:8701, twin on 8702
```

Studies (each writes JSON to `results/`): `studies/phase2_recovery.py`, `phase2_realdata.py`, `phase3_detectors.py`, `phase3b_collusion_harvest.py`, `phase4_lm.py prepare|train|eval`, `phase6_extensions.py`, `phase7_prepare.py face|voice|speech|text`, `phase7_text.py`, `phase7_voice.py`, `phase7_dwarpal.py`, `phase7_face.py`, `phase7_face_followup.py`, `redteam_eval.py labels.csv` (consented red-team sessions).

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
| Speech-to-text accuracy on real voices | Recordings across accents. The deployed image does not include the model |

## Records

- Decision log: `docs/decision_log.md` (D-001 to D-068).
- Model cards: `docs/model_cards/`.
- Datasheets: `docs/datasheets/`.
- Dataset registry: `data/registry.json`.
