# Plan

Order: A ship practice app, B foundations, C integrity, D product, E evidence. Each: tests (normal, failure, abuse), smallest implementation, attack script kept as a test, commit, `PROGRESS.md`.

Decisions
- No new runtime dependencies: `node:sqlite`, `node:crypto` (scrypt, HMAC, AES-GCM) and the standard library.
- Problems are stdin/stdout programs, so Python, JavaScript, Java and C++ need no per-language harness. Inputs are generated per attempt from a server seed.
- The sandbox fails closed: without Docker (or macOS `sandbox-exec` in development) assessment mode refuses to run code.
- The released detector and every release gate are unchanged. The sealed holdout is not opened again.

Where the code differs from the brief
- Commit `1752f92` already contains the deploy files; "expected 96 engine, 14 app" matched.
- The face layer is research code in `twin/`; it is not part of the app.
- Disguised-typing recall cannot be improved honestly on the simulator: it models no document positions, and D-032 forbids training on the disguised variants. The countermeasures here are replay observations and follow-up questions, unvalidated.
