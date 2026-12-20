# Data plan

Every dataset gets an entry in `data/registry.yaml` (created in Phase 1) **before** any code reads it. The loader refuses unregistered datasets and any use not listed in `allowed_uses`.

## Registry fields

`id, name, source_url, licence, licence_verified_by/date, consent_basis, contains_personal_data, special_category, synthetic (bool), generated_by (model_id+seed, if synthetic), produced_by_external_model (must be false for training), allowed_uses [train|eval|calibration|none], region, retention, deletion_procedure, datasheet_path`

## Candidate datasets

Licence status **"to verify"** means I have not confirmed the licence text. Nothing marked "to verify" is downloaded or used until it is checked and logged.

| ID | Data | Purpose | Licence / consent | Status | Allowed uses |
|---|---|---|---|---|---|
| D-SYN-IRT | Synthetic responses from known IRT parameters | Phase 2 parameter recovery | Ours; synthetic | Ready to generate | train, eval |
| D-SYN-SESS | Synthetic sessions (honest and scripted attacks) from our generators | Phase 3 detector training and dev set | Ours; synthetic | Phase 2–3 | train, eval (holdout split sealed) |
| D-REAL-IRT-PUB | Small public real-response sets used in IRT teaching (e.g. the LSAT-7 and similar sets shipped in R psychometrics packages) | Phase 2 "checked on real responses" | Package licence (GPL family) | **to verify** | eval only |
| D-REAL-PILOT | Consented responses and sessions from a pilot on the reference host (colleagues, recruited volunteers) | Phase 2 real check, Phase 3 FPR on honest sessions | Explicit written consent; you are the controller | **Needs your decision** (Q4) | per consent form |
| D-RT-HUMAN | Consented human red-team sessions (people may use any tool, including external LLMs) | Real-world recall estimate | Consent plus a red-team agreement | Phase 3+ | **eval only**: these sessions can contain another model's output, so they never enter training |
| D-ITEMS | Our own item bank and reference solutions, written for this project | Items, answer-reuse corpus, code-model evaluation | Ours | Phase 1–2 | all |
| D-CODE-PRE | Permissively licensed source code (MIT, Apache-2.0, BSD) from a dataset with per-file licence metadata and an opt-out process (candidate: The Stack v2 permissive subset), restricted to files last modified **before 2021-06** to reduce the chance of LLM-written code | Phase 4 pretraining | Per-file licence plus dataset terms; attribution file kept | **to verify** | train |
| D-CODE-PSF | CPython standard library source | Phase 4 pretraining (small, clean) | PSF licence | to verify | train |
| D-GAZE-OWN | In-house consented webcam recordings for face, eye, gaze and phone models | Module G | Explicit consent, DPIA, per-region legal review | **Needs budget** (feasibility §2) | train, eval |
| D-GAZE-PUB | Public gaze datasets (MPIIGaze, ETH-XGaze, GazeCapture) | Evaluation baseline at most | **Believed non-commercial or research-only**: to verify | Probably excluded for a commercial product | none until verified |
| D-OBJ-PUB | Public object-detection sets with a phone class (e.g. COCO) | Phone detector pretraining | Annotations CC BY 4.0; images carry mixed Flickr licences and have no consent for this use | **to verify, legal review L-07** | none until verified |

**Explicitly excluded:** any pretrained checkpoint, embedding or tokenizer; any text or code produced by an external LLM (including "synthetic textbook" style data); candidate data without consent; personality or emotion datasets.

## Datasheets and model cards

- One datasheet per registry entry (`docs/datasheets/<id>.md`), using the *Datasheets for Datasets* headings: motivation, composition, collection, preprocessing, uses, distribution, maintenance.
- One model card per trained model (`docs/model_cards/<model>.md`): purpose, data IDs, init seed, metrics with intervals, subgroup results, known limits, and the R-08 limitation where relevant.

## Retention defaults

Raw video is never stored (gaze runs on the device). Derived signals are kept for the tenant's window, which defaults to 90 days for pilots. Synthetic data is regenerable from seed, so only summaries and labelled training sets are stored (Doc A §6.12). Deletion on request covers raw, curated and feature stores.

## Disk constraint (measured)

This Mac has **24 GiB free** of 460 GiB. That is enough for Phases 1–3 and for a pretraining corpus of up to about 1 B tokens (about 4 GB raw text plus 2 GB tokenised). A larger corpus or gaze video collection needs external or cloud storage.
