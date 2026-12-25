# Taiyaar: learn by building, then get interview ready

React + Express app inside Taiyaar Agent. Design: `docs/prep/DESIGN.md`.

```bash
cd prep
npm start        # builds the React app and serves it with the API on http://localhost:8710
npm test         # 14 tests: scorer, delivery analyser, server endpoints, engine link
```

| Section | What works |
|---|---|
| Learn by project | 2 languages, 3 stacks, 3 complete projects (React CRUD, Express API, Python CLI). Steps: what is it, prerequisites, animated flow, HLD, LLD, set up, walkthrough, try it live |
| Standards | React and Node Do / Don't rules with copyable code |
| System design | 8 building blocks; TinyURL with a 100 → 50 million users slider that changes the architecture and the traffic estimates |
| Technical round | 8 problems run against tests in a Web Worker (2 s limit), timer, hints, approach; 10-question quiz |
| Interview round | Full-screen voice room: the Taiyaar Agent speaks (opt-in on-device voice), listens hands-free, scores the answer with our own coverage model and follows up. Self-view camera (not analysed), read-only transcript, no typed answers. Technical tracks end with a coding exercise; the Taiyaar Agent engine's integrity detector reviews the coding session live (`tools/taiyaar_engine.py`) |

## Models and measurements

- **Coverage model** (`shared/scorer.js`): deterministic character n-gram matching against rubric points. No learned weights; there is no licensed interview data to train one. It checks whether key points were mentioned, not whether the answer is correct.
- **Pace estimate** (`web/src/lib/delivery.ts`): loudness peaks per second of speech. Checked against syllables counted from transcripts on 157 LibriSpeech read-speech recordings from 40 speakers (`scripts/validate-pace.ts`, `results/prep/pace_validation.json`):
  - correlation 0.71, speaker-bootstrap 95% interval [0.50, 0.82];
  - mean ratio 1.05 (women 1.04, men 1.06).
  - **Not checked** on laptop microphones or spontaneous speech.
- **Pause measures:** exact by construction (energy threshold), checked on synthetic signals in the tests.
- **Browser transcript:** opt-in and off by default (D-056). Not our model. Filler and repeat counts are lower bounds, because recognisers often drop them.

## Privacy

Practice history stays in the browser's localStorage. The server keeps only each browser's demo task list, in memory.
