# Datasheet: D-LIBRISPEECH-DEVCLEAN

- **What:** LibriSpeech dev-clean (OpenSLR 12, CC BY 4.0). Read audiobook speech. We use 40 speakers (20 F, 20 M) × 4 utterances.
- **Why here:** to check Dwarpal's signal-processing rules (second voice, loudspeaker playback, timing) on real voices. No model is trained on it.
- **Split:** thresholds calibrated on the first 20 speakers (sorted id); results reported on the other 20.
- **Gaps:** all read speech, so it cannot tell reading from speaking spontaneously; studio-quality audio; scenarios are made by splicing and filtering (simulated).
- **Integrity:** MD5 42e2234ba48799c1f50f24a7926300a1 matches OpenSLR's md5sum.txt.
