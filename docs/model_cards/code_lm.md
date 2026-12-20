# Model card: small code language model (`models/lm/gpt.pt`)

- **Purpose:** research only. It was built to generate solution variants for our own items in red-team simulations. It is not used in production or by any detector.
- **Origin:** random initialisation. Tokenizer, weights and baseline were all trained in this project.
- **Data:** D-CODE-PSF (Python standard library, PSF licence), 2.98 M training tokens. Not date-filtered (see datasheet).
- **Size:** 6.9 M parameters; 40 minutes of training on an Apple M3 Pro.
- **Results:** test cross-entropy 2.41 nats per token, against 3.51 for a 5-gram. pass@10 on 20 easy items is 15% [5, 36]. Details in `docs/phase4/README.md`.
- **Safety:** generated code runs only under sandbox-exec with network denied, isolated Python, a temporary folder and a 5 s limit. Only pass/fail counts leave the sandbox.
- **Known limitation:** a small in-house model will likely be much weaker than the tools real cheaters use. Detection recall measured against it must not be presented as recall against real LLM-assisted cheating. Validate with consented human red-team sessions.
