# Items for legal review

**This is not legal advice.** It lists questions for counsel, with the current-law status as found on 2026-12-17. The launch region is **not yet chosen** (Q3 in the README), so nothing here is final. Sources found by web search are linked; items marked *(from memory)* were not re-checked today.

## Current-law status (as found 2026-12-17)

| Jurisdiction | Status | Source |
|---|---|---|
| EU AI Act | Employment systems are Annex III high-risk. The Digital Omnibus (reported as Regulation (EU) 2026/1744, in force 27 July 2026) moved Annex III obligations from 2 Aug 2026 to **2 Dec 2027**. Prohibited practices (including emotion recognition in the workplace) and AI-literacy duties were not delayed. Sources disagree on a transition grace period: **check the Official Journal text.** | [Gibson Dunn](https://www.gibsondunn.com/eu-ai-act-omnibus-agreement-postponed-high-risk-deadlines-and-other-key-changes/), [CSA research note](https://labs.cloudsecurityalliance.org/research/csa-research-note-eu-ai-act-omnibus-vii-deadline-delay-20260/), [DLA Piper](https://knowledge.dlapiper.com/dlapiperknowledge/globalemploymentlatestdevelopments/2026/The-Digital-AI-Omnibus-Proposed-deferral-of-high-risk-AI-obligations-under-the-AI-Act) |
| Colorado | SB 24-205 was delayed to 30 June 2026, then repealed and re-enacted by **SB 26-189** (signed 14 May 2026, effective **1 Jan 2027**), covering job applicants resident in Colorado. Only one source found for SB 26-189: **verify the enacted text.** | [EBG Law](https://www.ebglaw.com/workforce-bulletin/inside-colorados-senate-bill-26-189-impacts-and-implications-for-employers), [Greenberg Traurig](https://www.gtlaw.com/en/insights/2025/9/colorado-delays-comprehensive-ai-law-with-further-changes-anticipated) |
| India | DPDP Rules 2025 are phased: consent-manager provisions from about 13–14 Nov 2026; core obligations (consent, notice, rights, security, erasure) from about **13 May 2027**. Verify against the Gazette. | [Taxmann](https://www.taxmann.com/post/blog/analysis-indias-dpdp-act-and-rules/), [YourStory](https://yourstory.com/2025/11/digital-personal-data-protection-dpdp-rules-2025-rollout-over-18-months) |
| New York City | Local Law 144: independent bias audit, candidate notice, published summary *(from memory)* | Doc B §8 |
| Illinois | BIPA: written consent and retention schedule for biometric identifiers. HB 3773 (AI in employment decisions, Human Rights Act) effective 1 Jan 2026 *(from memory)* | Doc B §8 |
| EU, UK | GDPR / UK GDPR: lawful basis, DPIA, Art. 9 special-category data, Art. 22 automated decisions *(from memory)* | Doc B §12 |

## Questions for counsel

| ID | Question | Blocks |
|---|---|---|
| L-01 | Is the twin (or its publish gate and detectors) a high-risk AI system under the EU AI Act, and which provider or deployer duties fall on us versus the host? | 5 |
| L-02 | Does the Phase 1–3 pilot with consented volunteers on our reference host make us a controller? What consent form and notice are needed? | 2, 3 |
| L-03 | Are gaze, head-pose and face-region features "biometric identifiers" or "biometric data" (BIPA, GDPR Art. 9, DPDP) when processed only on the device and never used for identification? | G |
| L-04 | Raw webcam video for *training* the gaze models: consent wording, retention, storage location, and the right to withdraw after training | G |
| L-05 | Collecting self-reported subgroup attributes (disability, assistive tech, skin tone) to measure FPR: lawful basis and separation from scoring | 3, 5, G |
| L-06 | Does gaze-based off-screen detection risk falling under the EU ban on emotion recognition in the workplace? (We infer no emotion, only gaze direction: confirm.) | G |
| L-07 | Licences for D-CODE-PRE, D-OBJ-PUB and the public gaze sets for commercial training | 4, G |
| L-08 | Dual-use: can we hold attack scripts at all in a given region, and what export rules apply to scores and labels? | 3 |
| L-09 | Honeypots and canary tasks: are they a deceptive practice toward candidates? What notice is needed? | 3 |
| L-10 | Disability accommodations: is offering an exemption from gaze monitoring enough under ADA / Equality Act / RPwD Act, or must an equivalent alternative be offered? | G |
| L-11 | Consented red-team sessions in which people use external LLMs: confirm that keeping them **evaluation-only** satisfies rule 2 and the external tools' terms | 3 |
| L-12 | Candidate appeal rights and record retention per region (Colorado SB 26-189, GDPR Art. 22) | 5 |
