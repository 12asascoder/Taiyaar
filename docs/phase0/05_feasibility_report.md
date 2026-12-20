# Feasibility report: own code/dialogue model and gaze/phone models

Every model starts from random initialisation (rule 1). Figures are labelled **measured** (run here, reproducible with `tools/bench_mps.py`), **derived** (arithmetic on measured figures), or **assumed** (needs your confirmation or a price check).

## 0. Compute on hand (measured, 2026-12-17)

| Item | Value |
|---|---|
| Machine | Apple M3 Pro, 11 CPU cores, 14-core GPU, 18 GiB unified memory, PyTorch 2.15 with MPS |
| Free disk | 24 GiB |
| Matmul 4096² | 3.29 TFLOPS fp32, 3.88 TFLOPS fp16 |
| Decoder training, 33.6 M params, seq 256, batch 32, fp32 | **11,157 tokens/s**, about 2.25 effective TFLOPS (6·N·D, attention FLOPs not counted) |

## 1. Code and dialogue model

### 1.1 What the prompt asks it to do, and whether it needs a generative model

| Use | Needs a generative LM? | Simplest method that could pass |
|---|---|---|
| Attack agent for Phase 3 (paste, reuse, automation) | **No** | Scripts that replay our own reference solutions with parametric timing and edit noise |
| Variety in pasted or relayed code, so detectors do not overfit to the item bank | Yes, narrowly | Small decoder that generates solution *variants* for our own items |
| Answer-reuse similarity and grading support | No | Token winnowing (MOSS-style fingerprints) plus unit tests. A small contrastive code encoder only if winnowing fails its test |
| Stakeholder agents (workplace, Phase 6) | Not to meet Doc B's consistency requirement | Retrieval over a fixed facts sheet with templated answers. This is deterministic and consistent by construction |
| Rubric grading of free text | Not feasible at our scale | Automated checks plus human raters |

### 1.2 Sizes and compute (derived from the measured throughput)

Token budget is about 20 tokens per parameter.

| Tier | Params | Tokens | Compute (6ND) | This Mac | Rented single A100-class GPU (assumed ~1.1×10¹⁴ effective FLOP/s) |
|---|---|---|---|---|---|
| S | 10 M | 0.2 B | 1.2×10¹⁶ | about 1.5–3 h | minutes |
| **M (recommended first)** | 34 M | 0.68 B | 1.4×10¹⁷ | **about 17 h** (measured config) | under 1 h |
| L | 125 M | 2.5 B | 1.9×10¹⁸ | about 10 days (impractical) | about 5 h |
| XL | 350 M | 7 B | 1.5×10¹⁹ | no | about 37 GPU-h; needs about 30 GB disk, more than is free |

GPU rental price is **assumed** at US$1.5–4 per GPU-hour. Check it at purchase. On that assumption, Tier L costs roughly US$10–40 for one training run, and Tier XL roughly US$60–150, plus evaluation and reruns (budget ×3).

### 1.3 Data needed

Tiers S and M need 0.2–0.7 B tokens of permissively licensed code (D-CODE-PRE plus D-CODE-PSF), restricted to files from before mid-2021 to reduce the chance of LLM-written code. That is about 3 GB raw, which fits on disk. Our own item bank (D-ITEMS) is used for fine-tuning and evaluation. The tokenizer is our own byte-level BPE with an 8k–16k vocabulary, trained on the training split only.

No licensed corpus of technical-stakeholder dialogue of useful size is known to me. A generative dialogue model would need one.

### 1.4 Expected capability (an estimate, not a result)

Published code models trained from scratch at 100–200 M parameters report single-digit pass@1 on HumanEval-style benchmarks. Tiers S and M should be expected to:
- produce syntactically valid code most of the time;
- solve easy items from our own bank only when fine-tuned on that bank's reference solutions;
- be **far weaker than the tools real cheaters use**. A detector trained against it says nothing about recall against real LLM-assisted cheating (R-08).

A generative dialogue model at these sizes will not stay consistent or factual enough for a candidate-facing stakeholder agent.

### 1.5 Verdict

A **general** code and dialogue model is **not supportable** at a laptop-plus-modest-cloud budget, and would not be useful enough to justify its cost. I propose a narrower task:

1. **Phase 3 attackers are scripted.** No language model is needed to start.
2. **Phase 4 builds the narrow model:** a Tier M decoder that generates *solution variants for our own items*, used to diversify paste and relay attacks. It goes to Tier L on cloud only if Tier M misses its targets **and** the loss curve still slopes down.
3. Similarity uses winnowing first. A small code encoder is built only if winnowing fails its test.
4. Stakeholder agents use facts-sheet retrieval. A generative model is deferred until a licensed dialogue corpus exists.

### 1.6 Phase 4 targets (proposed; you approve them now, before any training)

| ID | Target | Baseline it must beat |
|---|---|---|
| T1 | Own BPE tokenizer, reproducible from seed; compression ≥ 3 bytes per token on held-out code | Byte-level encoding (1 byte per token) |
| T2 | Held-out per-token cross-entropy lower than a Kneser-Ney 5-gram trained on the same split, with bootstrap 95% interval | KN 5-gram |
| T3 | On items in our bank's easy tier: pass@10 ≥ 30%, and ≥ 3 passing samples per item whose AST differs from the reference solution | Reference-replay script (0 novel variants) |
| T4 | Detector trained with variant pastes has TC-02 holdout recall at least as high as without, at the same FPR (intervals reported) | Detector trained on replayed references only |
| T5 | Serving runs in a no-egress sandbox; only labels and metrics leave it | n/a |

If T2 or T3 fails at Tier L, we stop and report it. We do not lower the targets after the fact.

## 2. Gaze, eye, face and phone models (module G, after Phase 3)

### 2.1 Simplest task that meets the flag rule

The flag needs only frame-level states: `on-screen`, `off-screen-down`, `off-screen-other`, `gaze-unavailable`. It does not need precise gaze angles. Pipeline:

| Model | Size (estimate) | Notes |
|---|---|---|
| Face and eye-region localiser | 0.3–1 M params | The webcam frames one person, so this is far easier than general face detection |
| Head-pose and gaze-state classifier | 1–3 M params | Personalised by the pre-exam calibration (look at on-screen dots; labels come free) |
| Phone detector | 2–5 M params | "Phone detected" only when a phone is visible in the frame |
| Quality gate | tiny | Low light, blur, occlusion or failed calibration → `gaze-unavailable`, and no flag |

Everything runs on the device in the browser (ONNX Runtime Web or WebGPU, as an inference library only). Training compute is **small**: hours on this Mac per model (estimate). **Data, not compute, is the bottleneck.**

### 2.2 Data needed (D-GAZE-OWN)

- **Coverage cells:** skin tone (Monk scale, grouped into 4 bins) × glasses (none, clear, reflective) × lighting (4 conditions) × camera class (at least 4 webcam types), plus participants with eye conditions, assistive technology, and people who look at the keyboard while typing.
- **Training:** about 200–400 consented participants × about 20 minutes of scripted tasks: calibration dots, typing, looking at a desk phone, looking at notes, and normal solving. Gaze-state labels come from the script. Phone boxes need manual annotation of a sampled subset of frames.
- **FPR by subgroup (the release gate):** sessions, not frames, are the unit, because frames are correlated. To report a subgroup FPR near 5% with a Wilson 95% half-width of ±5 points needs about **73 honest sessions per subgroup**. ±2 points needs about **456**. With about 12 subgroups that is roughly 900 to 5,500 honest pilot sessions. This is the main cost.
- Training frames are raw video. Production stays on the device, but **training does not**, so the training set needs its own consent wording, storage enclave, retention and DPIA (legal items L-03, L-04).
- Public gaze datasets that I know of are non-commercial or research-only (licence still to verify). They are excluded until checked.

### 2.3 Budget formula (prices are yours to set)

`cost ≈ participants × (session fee + recruitment) + annotated frames × per-frame rate + pilot sessions × session fee + legal review per region + about 50 GPU-h (assumed; optional, mostly fits on this Mac)`

### 2.4 Verdict

Feasible technically. **Not feasible without a funded, consented data collection** and a per-region legal review. Until that exists, module G stays at design stage. Even after it exists, it runs in shadow mode until its subgroup FPR is validated.

## 3. Psychometric, detector, exposure and funnel models

These are cheap. Bayesian 2PL IRT (a general inference library such as PyMC or NumPyro; these ship no pretrained weights, so rule 1 allows them), gradient boosting, survival models and Monte Carlo should train in seconds to minutes on this Mac (estimate). No budget is needed beyond time.
