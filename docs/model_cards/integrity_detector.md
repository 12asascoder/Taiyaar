# Model card: integrity detector (gradient boosting, `models/integrity_gbm.json`)

- **Use:** ranks coding sessions for **human review**. Output is a proposal with evidence. It never rejects, fails or stops anyone.
- **Not for:** automated decisions, or inferring emotion, personality or intent.
- **Training data:** D-SYN-SESSIONS (synthetic, `twin/adversary.py`, seeds 101 and 202). There is no real data.
- **Inputs:** 20 behavioural features computed from events through `inference_view`, which never shows the synthetic flag.
- **Method:** histogram gradient boosting, 300 depth-3 trees, written in NumPy. The challenger transformer was not released (D-030).
- **Results:** `docs/phase3/README.md` and `results/phase3/detectors.json`. Disguised variants are caught 6–7% of the time. Fast-typist FPR is 2.1% against 0.9% for standard typists.
- **Known limitation:** a small in-house model will likely be much weaker than the tools real cheaters use. Detection recall measured against it must not be presented as recall against real LLM-assisted cheating. Validate with consented human red-team sessions.
- **Fairness:** blocked for release by the Phase 5 gate until the subgroup FPR disparity is resolved and tested on consented data.
