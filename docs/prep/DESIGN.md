# Taiyaar: learning and interview-prep platform (design)

Updated 2026-12-20: Taiyaar is the main product; Taiyaar Agent is the engine behind it. Speaking drills page removed (delivery feedback remains in the mock interview). Visual style: Apple-like.

"Taiyaar" (ready). It lives in `prep/` inside Taiyaar Agent and follows the project rules: own models only, no external AI services, no emotion or personality inference, and nothing decided automatically about anyone.
One exception was approved by the user (D-056): an **opt-in** browser speech-to-text transcript in mock interviews, with a notice that the browser may send the audio to its provider.

## Page map

| Route | What it does |
|---|---|
| `/` | Home: Learn by project · System design · Technical round · Interview round |
| `/projects` | 1. Choose a language → 2. choose a stack → 3. choose a project |
| `/projects/:lang/:stack/:project` | Lesson stepper: What is it · Prerequisites · How it flows (animated CRUD) · HLD & components · LLD · Set up · Walkthrough · Try it live |
| `/standards/:stack` | Coding standards as Do / Don't code pairs with Copy buttons |
| `/systems` | Building blocks, then TinyURL with a users slider (100 → 50 million) that changes the architecture |
| `/technical` | Coding problems run against tests in a Web Worker, with a timer; concept quiz with explanations |
| `/interview` | Mock interview by track: question → spoken and/or typed answer → own-model feedback and a follow-up → session summary |

## Own models (no training data, so no trained weights yet)

- **Answer coverage model** (`prep/shared/scorer.js`, served by Express): splits the answer into sentences and compares each with the question's rubric points using hashed character 3–5-gram cosine similarity. It reports which points are covered, picks the follow-up for the first missing point, and checks STAR structure (situation, task, action, result) from cue phrases. It is deterministic and has no learned weights. There is no licensed interview data to train on, and the project's own language model is too weak to generate follow-ups (Phase 4 T3 failed).
- **Delivery signals** (`prep/web/src/lib/delivery.ts`, in the browser, on the device): energy voice-activity detection, pause count and lengths, longest silence, speaking-time share, and a speech-rate proxy (syllable-like energy peaks per second). With the transcript on, it also counts filler words and repeated words.
- **Wording:** delivery feedback describes measurements ("3 pauses over 2 s"). It never labels a person (no "nervous", "not confident", "stammerer"). Disfluency is normal, and stuttering is not a flaw; every delivery metric can be switched off.

## Data

Practice history stays in the browser (`localStorage`). The server stores nothing about the learner. Lessons, problems and question banks were authored for this project by the engineering assistant (Claude). They are used as **content**, never as training data (rule 2; registry D-PREP-CONTENT).
