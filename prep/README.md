# Taiyaar: learn by building, then get interview ready

React + Express app inside Taiyaar Agent. Design: `docs/prep/DESIGN.md`.

```bash
cd prep
npm start        # builds the React app and serves it with the API on http://localhost:8710
npm test         # 55 tests: scorer, delivery, server, sign-in, assessments, sandbox, speech-to-text worker
```

The app needs a sign-in. `npm start` is in demo mode (any email, no password); `DEMO_LOGIN=0 npm start` asks for real passwords.

```bash
node server/admin.js role <email> recruiter   # or admin
```

| Section | What works |
|---|---|
| Learn by project | Questions about your own public GitHub repository, built by fixed rules (`server/lib/repo.js`); also 2 languages, 3 stacks, 3 complete projects (React CRUD, Express API, Python CLI). Steps: what is it, prerequisites, animated flow, HLD, LLD, set up, walkthrough, try it live |
| Standards | React and Node Do / Don't rules with copyable code |
| System design | 8 building blocks; TinyURL with a 100 → 50 million users slider that changes the architecture and the traffic estimates |
| Technical round | 8 problems with timer, hints and approach. JavaScript runs in a Web Worker (2 s limit); Python, Java and C++ run in the server sandbox (`server/lib/practice.js`). 10-question quiz |
| Profile | Completion status for every activity; sync, export and deletion |
| Interview round | Full-screen voice room: the Taiyaar Agent speaks (opt-in on-device voice), listens hands-free, scores the answer with our own coverage model and follows up. Self-view camera (not analysed), read-only transcript, no typed answers. Technical tracks end with a coding exercise; the Taiyaar Agent engine's integrity detector reviews the coding session live (`tools/taiyaar_engine.py`) |

## Models and measurements

- **Coverage model** (`shared/scorer.js`): deterministic character n-gram matching against rubric points. No learned weights; there is no licensed interview data to train one. It checks whether key points were mentioned, not whether the answer is correct.
- **Pace estimate** (`web/src/lib/delivery.ts`): loudness peaks per second of speech. Checked against syllables counted from transcripts on 157 LibriSpeech read-speech recordings from 40 speakers (`scripts/validate-pace.ts`, `results/prep/pace_validation.json`):
  - correlation 0.71, speaker-bootstrap 95% interval [0.50, 0.82];
  - mean ratio 1.05 (women 1.04, men 1.06).
  - **Not checked** on laptop microphones or spontaneous speech.
- **Pause measures:** exact by construction (energy threshold), checked on synthetic signals in the tests.
- **Server speech-to-text:** opt-in and off by default (D-067). The third-party `distil-whisper/distil-small.en` model in `../asr/`; setup is in the [root README](../README.md#speech-to-text-optional). Accuracy on real voices is not measured.
- **Browser transcript:** opt-in and off by default (D-056). Not our model. Filler and repeat counts are lower bounds, because recognisers often drop them.

## Privacy

Sign-in is required (D-068). The server stores the email, a password hash and synced progress, including practice code; it is cleared from the browser on sign-out. Demo tasks are kept in memory only. A recorded answer sent for speech-to-text is deleted after transcription. Assessment data is described on the app's Privacy page.
