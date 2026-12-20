# Datasheet: D-ASVSPOOF19-LA

- **What:** ASVspoof 2019 Logical Access evaluation audio, shards 0 and 1 of 9 from a Hugging Face parquet mirror (ODC-By). 15,832 clips from 67 speakers; 89.5% are spoofed (2019 text-to-speech and voice conversion), the rest real.
- **Why here:** to train and test Dwarpal's AI-voice detector. The user relaxed rule 2 for this detector only (D-047).
- **Prepared as:** decoded with macOS afconvert to 16 kHz mono, then 4-second log-mel (64 bands) features computed in this project. No pretrained front end.
- **Split:** by speaker (hash), 49/10/8 speakers for train/validation/test.
- **Gaps:** clean studio audio; 2019 synthesis methods; no speaker sex or accent fields, so subgroup false positives cannot be measured.
- **Licence:** ODC-By 1.0; attribution to the ASVspoof 2019 organisers and VCTK.
