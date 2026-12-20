# Phase 1: Foundations (awaiting approval)

**Exit test: a draft event flows end to end. Result: passed** (`EndToEnd.test_draft_flows_end_to_end`). It was also checked by hand in the browser on 2026-12-17.

## How to run

```bash
python3 -m unittest discover -s tests -v
python3 run.py          # reference host http://127.0.0.1:8701, twin gateway http://127.0.0.1:8702
```

The code uses only the Python standard library (D-007). There are about 1,000 lines across `twin/`, `host/`, `run.py` and `tests/`.

## What was built

| Piece | File | What it does |
|---|---|---|
| Event schema | `twin/schema.py` | One schema for real and synthetic events. `inference_view()` strips the synthetic flag. A score without an interval is a schema error. Plugin signing contract. |
| Store | `twin/store.py` | Tenant-keyed SQLite: events (idempotent), hash-chained audit log with append-only triggers, versioned world model, consent per stream, result cache, run cost records, proposals |
| Gateway, host adapter, engine | `twin/gateway.py` | HMAC signature with a 5-minute clock window, tenant routing, consent check, reference-host adapter, fast-tier structural scorecard, publish gate, proposal decisions, score regeneration |
| Reference host | `host/refhost.py` | Assessment list, editor, settings, publish form, twin panel |
| Plugin | `host/plugin.py` | Signed events, scorecard and proposals panel, publish gate, degraded mode, ordered outbox |

## Evidence (20 tests, all passing)

| Requirement | Test |
|---|---|
| F-01 one schema; synthetic flag never reaches inference | `SchemaTests`, `test_synthetic_session_uses_same_path_with_consent` |
| F-02/F-03 host, plugin, panel, gate | `EndToEnd.test_draft_flows_end_to_end` steps 1, 3, 6 |
| F-04 signed events, tenant routing, idempotency | `test_bad_signature_rejected`, `test_stale_timestamp_rejected`, duplicate check, `test_event_for_other_tenant_rejected` |
| F-05 versioned world model | `test_world_versions_are_immutable`, end-to-end step 8 |
| F-06 immutable audit log | `test_audit_chain_and_append_only`: the database refuses updates, and tampering after bypassing that is detected |
| F-07 consent per stream | `test_missing_consent_drops_stream_and_logs_it` |
| F-08 tenant isolation, cache, cost | `test_tenant_isolation`, end-to-end step 4 |
| F-20 recommendations need a named person | `test_proposal_needs_named_person`, end-to-end step 5 |
| R-06 traceability | end-to-end step 9: the score regenerates exactly from data version, model version and seed |
| Degraded mode never breaks the host; no event lost | `test_degraded_mode_and_outbox`, `test_rejected_event_does_not_block_later_events` |

A bug found by the tests and fixed: when the twin was down, the plugin dropped the newest event if delivering older queued events failed. Events are now queued first and delivered in order. A regression test covers it.

Measured on the live run: a fast-tier scorecard for a 3-item draft took 1.2 ms wall time on a cache miss and 0.02 ms on a hit. This is a structural summary, not a model run, so it says nothing yet about the Phase 2 latency target (N-01).

## Works / simulated only / missing

**Works:** everything in the table above, between two local processes over real HTTP.

**Simulated only:** the marketplace install (`run.py` creates the tenant and shared secret). Synthetic sessions are only tested through the `ingest(event=…)` path; no generator exists yet.

**Missing, by design for now:**
- Every model-based score (difficulty, reliability, integrity, fairness) reads "insufficient evidence". No model exists until Phase 2.
- The publish gate can only approve or warn, because no score can fail a threshold yet (D-015).
- The candidate session player (moved to Phase 3, D-014).
- The deep tier and its job queue. Nothing needs background runs until Phase 2–3.
- A persistent outbox (D-016).
- Retention and deletion workflow. No candidate data exists yet; it is built with the Phase 3 pilot data.
- HTTPS. Local only.

## Decisions taken in this phase

D-014 to D-017 in [../decision_log.md](../decision_log.md).

## Next: Phase 2, psychometric twin

Bayesian 2PL item model and synthetic candidates. The exit test is to recover known parameters in simulation, then check on real responses. Per Q4 the real check uses public response sets only. Their licences must be verified first, and if they are too small the result will read "insufficient evidence".
