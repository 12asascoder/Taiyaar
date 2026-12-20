# Phase 0: Design (awaiting approval)

Exit test: **you approve scope and budget.** No code beyond a benchmark script has been written.

| File | Contents |
|---|---|
| [01_requirements.md](01_requirements.md) | Hard rules, functional and non-functional requirements with acceptance tests, architecture, ISO 23247 mapping and where it does not fit |
| [02_conflicts.md](02_conflicts.md) | 17 conflicts between Doc A, Doc B and the prompt, with resolutions |
| [03_threat_catalog.md](03_threat_catalog.md) | Threat catalog v0.1 (16 classes) and the known-limitation statement |
| [04_data_plan.md](04_data_plan.md) | Dataset registry design, candidate datasets and licence status, exclusions |
| [05_feasibility_report.md](05_feasibility_report.md) | Code/dialogue model and gaze/phone models: data, size, compute, expected capability, verdict, targets |
| [06_risks.md](06_risks.md) | Risk register |
| [07_legal_review.md](07_legal_review.md) | Current-law status and questions for counsel |
| [../decision_log.md](../decision_log.md) | Decisions and assumptions |
| [../../tools/bench_mps.py](../../tools/bench_mps.py) | Benchmark behind the measured compute figures |

## Status

**Works (measured):** compute benchmark on this Mac. A 33.6 M-param decoder trains at 11,157 tokens/s; matmul reaches 3.29 TFLOPS fp32.
**Simulated only:** nothing yet.
**Missing:** everything from Phase 1 on. No recall, FPR or IRT figure exists, so all of them read "not measured".

## Key findings

1. **The documents rely on external LLMs throughout** (attackers, graders, stakeholder agents, frontier-LLM item checks). Rule 1 removes all of that. Consequence: we cannot measure whether frontier LLMs solve our items, and recall against real LLM cheating stays "insufficient evidence" until consented red-team data exists.
2. **A general own code/dialogue model is not supportable** at this budget. I propose a narrow solution-variant generator (Tier M, 34 M params, about 17 h on this Mac), with pre-registered targets T1–T5 and a stop rule.
3. **Gaze and phone monitoring is a data-and-legal project, not a compute one.** Models are small and run on the device. A credible subgroup FPR needs roughly 900–5,500 consented honest sessions, plus a DPIA and per-region review.
4. **The law changed in 2026.** EU high-risk employment obligations now start 2 Dec 2027; Colorado replaced its AI Act with SB 26-189, effective 1 Jan 2027; India's DPDP core duties start May 2027.

## Decisions I need from you

| # | Question | My default if you only say "approved" |
|---|---|---|
| Q1 | **Compute budget:** (a) this Mac only, US$0; (b) plus up to about US$200 of cloud GPU for Phase 4 Tier L; (c) more | (a); I ask again before Phase 4 if Tier M misses its targets |
| Q2 | **Team:** just you and me? (Doc B assumes about 20 people) | Yes |
| Q3 | **Launch region** for legal review: EU, US (which states), India, other? | No launch; pilot only, with legal items open |
| Q4 | **Real data:** may I plan a consented volunteer pilot on the reference host (Phase 2 real-response check, Phase 3 honest-session FPR)? Who is the data controller? | Use public response sets only; Phase 2 real check reports "insufficient evidence" if they are too small |
| Q5 | **Gaze module data collection** (paid, consented participants): fund it, or keep module G at design stage? | Design stage only |
| Q6 | **Approve the Phase 4 narrowing** (D-005) and targets T1–T5 | Approved as written |
| Q7 | **Storage:** 24 GiB free on this Mac. Is external or cloud storage available before Phase 4? | Stay within 1 B tokens |

On approval I start Phase 1: schema, reference host, plugin, gateway, world model and audit log, with the exit test "a draft event flows end to end".
