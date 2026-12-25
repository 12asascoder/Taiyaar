# Question pack for counsel

Not legal advice. Jurisdiction status and sources are in [07_legal_review.md](../phase0/07_legal_review.md) (checked 2026-12-17; re-check before relying on it). **Please tell us the answer for: [launch region].**

## What the product does now
- Practice mode: anonymous, nothing stored about the learner on the server.
- Assessment mode: email and password; every code edit with time; focus, full-screen, screen-share-stopped and camera-name signals; submitted code; answers to follow-up questions; optional encrypted camera snapshots after consent; a named person's decision. Flags are shown with reasons. Nothing is rejected automatically.
- Research study mode: separate consent, random condition, evaluation only.
- Retention 30 days by default, per region; export and account deletion exist; snapshot and attempt views are logged.
- Marked "not for real hiring".

## Questions
| ID | Question | What we need back |
|---|---|---|
| L-01 | Is this a high-risk AI system under the EU AI Act, and which duties are ours versus the employer's? | Classification and duty list |
| L-02 | Are we a controller for volunteer studies? Are [these forms](../study/consent_forms.md) and the [privacy page](../../prep/web/src/pages/Legal.tsx) enough? | Redlines |
| L-03 | Are camera snapshots, and gaze or face features in research code, biometric data (BIPA, GDPR Art. 9, DPDP)? | Yes or no per region, and what follows |
| L-04 | Wording, retention and withdrawal for training on webcam video | Approved consent text |
| L-05 | Basis for collecting self-reported disability, assistive technology or skin tone to measure fairness | Basis, and separation required |
| L-06 | Could any gaze or presence check count as emotion recognition at work? We infer none | Confirm |
| L-07 | Licences of the public datasets and of models trained on them, for commercial use | Which must be removed or retrained |
| L-08 | May we hold and publish attack scripts, and do export rules apply to scores? | Limits |
| L-09 | Are unannounced decoy or canary tasks a deceptive practice? (None are in the app) | Notice wording if used |
| L-10 | Is waiving the camera and giving extra time enough accommodation, or is an equivalent alternative needed? | Required process |
| L-11 | May study participants use external AI tools if results stay evaluation-only? | Conditions |
| L-12 | Appeal rights and record retention per region (Colorado SB 26-189, GDPR Art. 22). There is **no in-app appeal yet** | Required process and timings |
