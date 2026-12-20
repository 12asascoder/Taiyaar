# Requirements, architecture and ISO 23247 mapping

Source codes: **P** = prompt (governing), **A** = Doc A, **B** = Doc B (FR-/NFR- IDs refer to Doc B Part II).
Each requirement has an acceptance test that is written with the feature and runs before completion is reported.

## 1. Hard rules (apply to every phase)

| ID | Rule | Src | How it is checked |
|---|---|---|---|
| R-01 | No external model APIs. No pretrained weights, embeddings or tokenizers. Every weight starts from random init in this project. | P | CI test: dependency allow-list; network egress blocked in training jobs; every model card records `init=random, seed=…` |
| R-02 | Every dataset has a registry entry with source, licence, consent basis and allowed uses. Candidate data is never used for training without consent. No outputs from another model are used. | P | A loader refuses any dataset ID missing from `data/registry.yaml` or used outside its `allowed_uses` |
| R-03 | No invented numbers. Synthetic data is labelled. Anything not measured reads "insufficient evidence". | P | Report generator fails if a metric has no run ID; synthetic rows carry `synthetic=true` in storage |
| R-04 | No auto-reject. No emotion or personality inference. | P, B | Workflow test: no code path changes a candidate outcome without a human decision record |
| R-05 | Attackers run only in network-isolated sandboxes against systems we own. Exports are scores and labels only. | P, B | Sandbox has no egress; export schema allows only metric and label fields |
| R-06 | Every score is regenerable from data version, model version and seed. | P, B | Reproduction test re-runs a stored score and asserts equality (or equality within float tolerance, stated) |
| R-07 | Every score is shown with an interval. | P | UI and API contract: a score field without `ci_low`/`ci_high` is a schema error |
| R-08 | The known-limitation statement (in-house attacker is weaker than real cheating tools) appears on every recall figure. | P | Report template test |

## 2. Functional requirements by phase

| ID | Requirement | Src | Phase | Acceptance test |
|---|---|---|---|---|
| F-01 | One event schema for real and synthetic sessions; `synthetic` flag present in storage, absent from inference inputs | P, B FR-T2 | 1 | Inference feature builder raises if `synthetic` is in its input |
| F-02 | Reference host: item editor, settings, publish flow (candidate session player in Phase 3, D-014) | P | 1 | Draft created in host → event in gateway → world-model version bump → panel shows result |
| F-03 | Host plugin: draft, settings and publish events, scorecard panel, publish gate | P, A §6.7 | 1 | Same end-to-end test; gate shows "insufficient evidence" with no data |
| F-04 | Gateway and host adapter: signed events, tenant routing, idempotency | A §6.7 | 1 | Replayed or unsigned events are rejected |
| F-05 | Versioned world model (items, rules, scoring, population) shared by all modules | P, A §6.3 | 1 | Each write creates an immutable version; reads by version are stable |
| F-06 | Immutable audit log (hash-chained) | P, B | 1 | Tampering with one record breaks verification |
| F-07 | Consent service per data stream; missing consent drops the stream and logs the drop | B FR-T3 | 1 | Unit test per stream |
| F-08 | Tenant isolation, cost tracking per run, result cache keyed by (data, model, seed, config) | P, A §6.12 | 1 | Cross-tenant read test fails; cache hit test |
| F-09 | Bayesian IRT (2PL baseline) giving difficulty, discrimination and reliability with posterior intervals | P | 2 | Parameter recovery in simulation: coverage of 90% intervals within [0.85, 0.95] across ≥ 50 replications |
| F-10 | Synthetic candidate: generative statistical model of answers, timing and behaviour; sequence model only if the baseline fails a stated test | P | 2 | Posterior predictive checks; real-data check on a licensed response set |
| F-11 | Scripted attacks: in-editor paste (TC-02), answer reuse (TC-05), automation (TC-12) | P | 3 | Each attack produces schema-valid sessions with ground-truth labels |
| F-12 | Detector: gradient boosting baseline, then temporal transformer only if it beats the baseline on the dev set | P, B | 3 | Recall and FPR with Wilson intervals on the sealed holdout |
| F-13 | Sealed holdout vault: detector code cannot read holdout labels; it returns aggregates only | B FR-A4 | 3 | Access test from detector process fails |
| F-14 | Own language model: data pipeline, own tokenizer, pretraining, evaluation, sandboxed serving | P | 4 | Targets in the feasibility report §1.6 |
| F-15 | Fairness audit: FP by subgroup, release blocked if limits are exceeded | P, B | 5 | A model breaching the bound cannot be promoted |
| F-16 | Integrity Score vector and gated headline (Doc B Part II §8) | P, B | 5 | Recomputation from stored AttackRuns matches the report |
| F-17 | Publish gate: approve, warn or block an assessment version; audited human override | P, A | 5 | Gate test matrix |
| F-18 | Live gaze/phone module, shadow mode, fail-silent | P | after 3 (G) | Fault injection: module crash → exam continues, no flag |
| F-19 | Exposure (survival model), funnel and outcome (Monte Carlo, causal), workplace | P | 6 | Each module's own validation |
| F-20 | Two-way flow: real events update the twin; recommendations go back as proposals a person approves | P | 1 (wiring), 2+ | No recommendation changes host state without an approval record |
| F-21 | Calibration loop: observe → attribute → update → back-test on held-out data | P | 2+ | Back-test report per calibration |

## 3. Non-functional requirements (Phase 1–5 scope)

| ID | Requirement | Note |
|---|---|---|
| N-01 | Fast tier: panel result in ≤ 5 s for a 40-item draft, 2,000 synthetic candidates, on this Mac | Target, to be measured in Phase 1–2 |
| N-02 | Deep tier runs in the background; panel shows which tier produced each number | A §6.4 |
| N-03 | Stale-score protection: every score carries the assessment version | A §6.7 |
| N-04 | Gaze module: < 10% CPU on a mid-range laptop, no network for video, failure never interrupts the exam | P |
| N-05 | WCAG 2.2 AA for reviewer and candidate UIs | B |
| N-06 | Doc B latency, availability and scale NFRs (p99 2 s ingestion, 10k sessions) | Deferred: reference host only until a real host exists |

## 4. Architecture (Phase 1 target)

```
 Reference host (FastAPI + small web UI)          Twin (same repo, separate process)
 ┌───────────────────────────────┐  signed events ┌──────────────────────────────────┐
 │ editor │ settings │ publish   │ ─────────────▶ │ gateway (auth, tenant, idempot.) │
 │ candidate session player      │                │   └─ host adapter → common schema│
 │ ┌─ plugin ──────────────────┐ │ ◀───────────── │ world model (versioned, SQLite)  │
 │ │ panels │ gate │ proposals │ │ scores+status  │ fast tier (in-process, seconds)  │
 │ └───────────────────────────┘ │                │ deep tier (job queue, background)│
 └───────────────────────────────┘                │ audit log │ consent │ cost │ cache │
     human approves proposals                     └──────────────────────────────────┘
```

Real and synthetic sessions enter through the same `ingest()`; the flag is written to storage and dropped before feature building.

## 5. ISO 23247 mapping (structural reference, adapted from manufacturing)

| ISO 23247 entity | In this twin | Fit |
|---|---|---|
| Observable manufacturing elements (OMEs) | Items, assessment versions, proctoring and scoring rules, sessions, and the candidate *population* (not individuals) | **Partial**: OMEs are physical assets. Here some OMEs are people, who have rights. They are observed only with consent and are never "controlled". |
| Data collection and device control domain | Host adapter, event hooks, telemetry SDK, gaze capture | **Partial**: "device control" becomes *proposals* that a person approves (rule 4). No actuation. |
| Digital twin core: operation and management | World-model versioning, calibration loop, scheduling, cache | Good fit |
| Digital twin core: application and service | Psychometric, adversary, fairness, exposure and funnel modules; Integrity Score | Good fit |
| Digital twin core: resource access and interchange | Gateway, Scores API, plugin contract | Good fit |
| User domain | Plugin panels, publish gate, reviewer console, reports | Good fit |
| Cross-system entity (data assurance, security, information exchange) | Consent service, audit log, tenant isolation, registry, sandbox | Good fit; we add **fairness** and **consent**, which ISO 23247 does not cover |

Where ISO 23247 does not fit, and what we do instead:
1. **Adversarial, non-stationary system.** Manufacturing physics does not change strategy. Attackers do. We add a versioned threat catalog, a sealed holdout and freshness dates.
2. **Unobservable ground truth.** A machine's state can be measured; successful cheating mostly cannot. Recall is measured only on labelled synthetic or consented red-team sessions, and stated as such.
3. **Humans as observed entities.** We add consent, minimisation, appeals and the no-auto-decision rule.
4. **Synchronisation.** ISO assumes near-real-time sensor sync. Here sync is event-driven (draft, publish, session end) plus scheduled recalibration.
5. **Fairness.** Not in ISO 23247. Added as a release gate.
