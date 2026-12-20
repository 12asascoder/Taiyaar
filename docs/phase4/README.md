# Phase 4: Own language model (code only)

> **Known limitation.** A small in-house model will likely be much weaker than the tools real cheaters use. Detection recall measured against it must not be presented as recall against real LLM-assisted cheating. Validate with consented human red-team sessions.

Everything here starts from random initialisation and is trained in this project:
- a byte-level BPE tokenizer;
- a Kneser–Ney 5-gram baseline;
- a decoder-only transformer (`twin/lm.py`).

No pretrained weights, tokenizer or embeddings were used, and nothing was downloaded.

```bash
python3 studies/phase4_lm.py prepare   # about 20 s
python3 studies/phase4_lm.py train     # 40 min on this Mac (MPS)
python3 studies/phase4_lm.py eval      # about 1 min
```

## Data

- **Training data:** D-CODE-PSF, the Python 3.14 standard library already on this Mac (PSF licence). 752 files, split by file: 2.98 M training, 0.29 M validation and 0.39 M test tokens.
- **Shortfall:** that is **about 0.4% of the 0.68 B tokens planned** for Tier M. The planned main corpus needs a download that you have not approved (D-028), so the model is far smaller than Tier M.
- **Evaluation items:** D-ITEMS-EASY, 20 easy items. They are used for evaluation only (they were written by an AI assistant, so rule 2 forbids training on them).

## Model and training

- **Model:** 6.9 M parameters (6 layers, width 256, 8 heads, 256-token context, tied embeddings, dropout 0.1).
- **Training:** AdamW with cosine decay, seed 0, 7,548 steps, 61 M tokens (about 21 passes over the data), 40 minutes.
- **Checkpoint:** the best validation loss was 2.88 nats per token, at step 7,000. Training loss reached about 1.7, so the model is memorising: more data, not more steps, is the limit.

## Results against the targets fixed in Phase 0

| Target | Result | Verdict |
|---|---|---|
| T1 tokenizer ≥ 3 bytes per token on held-out code | 3.49 | **pass** |
| T2 cross-entropy below a Kneser–Ney 5-gram on test, 95% interval | 2.41 against 3.51 nats per token; gain 1.10 [1.08, 1.13] | **pass** |
| T3 pass@10 ≥ 30% on easy items, and ≥ 3 new passing variants per item | 15% [5, 36] (3 of 20 items); 1 new variant in total | **fail** |
| T4 detector trained with model-made pastes is at least as good | the simulator's paste features ignore answer content, so this cannot be tested | **insufficient evidence** |
| T5 generated code runs with no network | sandbox-exec with network denied; network check blocked; only counts leave the sandbox | **pass** |

## What this means

- The model has learned Python well beyond a 5-gram model, but it cannot reliably write even trivial functions. It is **far weaker than the tools real cheaters use**.
- Tier L on a rented GPU is ruled out: no money is to be spent on runs (D-043). T3 stays failed, and the target is not lowered. The only free route left is a licensed code corpus download (it needs your permission) followed by a longer run on this Mac.
- The model is **not used** by any detector or attack script. Phase 3's attacks remain scripted.
- **No dialogue model was built.** No licensed dialogue corpus exists here; see feasibility report §1.3.
