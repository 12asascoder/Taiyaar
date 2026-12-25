# Architecture

## Components

| Component | Files | Trust |
|---|---|---|
| Browser app (React) | `prep/web/` | **Untrusted.** Anything it sends can be forged |
| App server (Express) | `prep/server/` | Trusted. Owns accounts, roles, time limits, question choice, hidden tests, scores, payment state |
| Database (`node:sqlite`) | `prep/server/lib/db.js`, `var/taiyaar.db` | Trusted; holds personal data |
| Code sandbox | `prep/server/lib/sandbox.js` | Runs **hostile** code: Docker in production, `sandbox-exec` on macOS for development, otherwise unavailable |
| Detector bridge | `tools/taiyaar_engine.py`, `models/integrity_gbm.json` | Trusted; advice only |
| External providers | `prep/server/lib/providers.js` | ID check, payments, applicant tracking. Fakes by default |
| Research engine | `twin/`, `host/`, `studies/` | Offline. The reference host has no login and is never deployed |

## Two modes

- **Practice (default):** sign-in required. JavaScript runs in a browser worker with its own no-network CSP; Python, Java and C++ run in the server sandbox. Progress is stored with the account.
- **Assessment (opt-in, signed in):** the server picks the problem and variant, keeps the hidden tests and the clock, runs code in the sandbox and keeps a signed event log. A person reviews every flag.

## Data flow (assessment)

```mermaid
flowchart LR
  B[Browser] -- login, CSRF token --> S[App server]
  S -- one problem, per-attempt key --> B
  B -- signed, numbered edit events --> S
  S --> L[(hash-chained event log)]
  B -- code --> S --> X[Sandbox: no network] --> S
  S --> R[replay + similarity + detector] --> F[flags with evidence]
  F --> H([Recruiter decides])
```

## Data

SQLite with numbered migrations. Attempts, events and snapshots are deleted after the retention period; accounts stay until deleted. Snapshots are AES-256-GCM with `PROCTOR_KEY`. Code and other fields are **not** encrypted at rest: use an encrypted disk.

## Trust boundaries

1. Browser → server: authentication, ownership, schema validation, rate limits, CSRF.
2. Server → sandbox: code and stdin go in; only capped output and an exit status come out.
3. Server → providers: secrets from the environment; incoming webhooks are signature-checked.
4. Candidate text, code, résumés and speech are data. No component executes or obeys them; scoring is deterministic.
