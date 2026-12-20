# Model card: Dwarpal (voice and text integrity signals)

- **Owner:** this project. All weights start from random initialisation; features are computed in this project (no pretrained models, tokenizers or embeddings).
- **Parts:**
  - (1) AI-text: hashed character 3–5-gram logistic regression, trained on HC3. `models/dwarpal_text.pt`.
  - (2) AI-voice: small CNN on 64-band log-mel, trained on ASVspoof 2019 LA. `models/dwarpal_voice.pt`.
  - (3) Behaviour rules, no training: loudspeaker band share, second-voice clustering, answer timing.
- **Intended use:** produce review notes for a person, in shadow mode until the release gate passes. Never a decision; candidates can appeal; a speech or hearing accommodation exempts the candidate.
- **Not for:** identifying people, emotion or personality inference, any automatic action.
- **Results:** see `docs/phase7/README.md`.
  - Text: AUC 0.9995, but human false positives range from 0.2% to 18% by source domain.
  - Voice: EER 0.006 on 8 unseen speakers (2019 synthesis).
  - Second-voice rule: failed.
  - Honest sessions flagged by the behaviour rules: 20–40%.
- **Limitation:** a small in-house model will likely be much weaker than the tools real cheaters use. Recall against 2019/2022 public data must not be presented as recall against real AI-assisted cheating. Validate with consented human red-team sessions.
- **Data rule exception:** training on other models' outputs (HC3 ChatGPT answers, ASVspoof spoofs) was approved by the user for these detectors only (D-047).
- **Trace:** data SHA-256 values are in `data/registry.json`; seeds are fixed in the study scripts; results JSON includes the generation time.
