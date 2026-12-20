# Datasheet: D-HC3

- **What:** HC3 English, 85,449 answers (31.5% ChatGPT, Dec 2022/Jan 2023) to questions from five sources: reddit_eli5, open_qa, wiki_csai, medicine, finance.
- **Why here:** to train and test Dwarpal's AI-text detector (for typed answers or transcripts). The user relaxed rule 2 for this detector only (D-047).
- **Prepared as:** (question, answer, label, source) rows. Features are hashed character 3–5-grams; no tokenizer or embeddings from elsewhere.
- **Split:** by question hash (70/15/15), so no question is shared between splits.
- **Gaps:** one 2022 model; no paraphrased or human-edited AI text; no writer demographics (non-native writers are a known false-positive risk that cannot be measured here). Human answers come from web forums, not interviews.
- **Licence:** CC BY-SA 4.0 per the dataset card. Underlying sources have their own terms. Whether ShareAlike applies to trained weights is a legal-review item.
