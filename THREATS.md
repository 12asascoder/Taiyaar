# Threats, controls and remaining risk

No system is cheat-proof. A flag is evidence for a person, never a verdict. Paths are under `prep/server/` unless shown. "Remaining" is what still works for an attacker.

## Cheating

| Threat | Controls | Remaining risk |
|---|---|---|
| Paste, drop, injected or auto-typed code | Edit log replayed on the server; large inserts, speed, even timing, no revision (`lib/replay.js`); released detector as context | Scripts that imitate human timing |
| Retyping a copied answer | Replay observations (unvalidated); follow-up questions and a live requirement change (`routes/assess.js`) | **High.** The process check catches about 6% of plain retyping and 1% of disguises in simulation; someone who imitates revision is missed |
| Second device, earpiece, another person, AI overlay | Follow-ups about the candidate's own code; oral explanation by the reviewer | **High.** A browser cannot see these |
| Tab switch, focus loss, extra monitor, screen share stopped | Logged as signals, shown to the reviewer | Innocent causes are common; a second device leaves none |
| Impersonation, replay, virtual camera, voice proxy, deepfake | Vendor ID adapter (fake by default), random liveness prompts, snapshots for human review, virtual-camera label hint | **High.** All can be bypassed; no vendor is connected |
| Question leaks | 40 parameterised problems, hidden tests generated on the server, one at a time, exposure counts, solve-rate and speed warning, retire switch (`problems.js`, `lib/leaks.js`) | The problem statement and method can still be shared |
| Collusion | Token fingerprints that ignore names, comments and starter code (`lib/similarity.js`) | Restructured code; short problems converge honestly |

## Tampering

| Threat | Controls | Remaining risk |
|---|---|---|
| Forged, dropped, replayed events | Per-attempt HMAC key, sequence numbers, server time, hash chain, heartbeat gap flag; replayed edits must equal the submitted code | The key is in the browser: a custom client can fabricate a consistent, human-looking history |
| Editing timers, scores, ids, payment state | All held and checked on the server; ownership on every query | Bugs; covered by tests |

## Attacks on the platform

| Threat | Controls | Remaining risk |
|---|---|---|
| Sandbox escape, fork bomb, huge output | `lib/sandbox.js`: no network, non-root, read-only, CPU, memory, process and output limits; fails closed | Kernel or runtime bugs. The macOS development sandbox does not limit memory for every language |
| Prompt injection in answers or résumés | No generative model and no tools: deterministic matching only | Keyword stuffing raises a coverage score |
| Account takeover, other users' records | scrypt, rate limits, HttpOnly SameSite cookies, ownership checks | No email verification, password reset or second factor |
| Injection, XSS, CSRF | Parameterised SQL, schema validation, CSP, React escaping, CSRF token and Origin check | New code paths |
| Malicious uploads | One upload type (JPEG snapshot), size and magic checks, encrypted, never served as HTML | Image-decoder bugs in the reviewer's browser |
| Webhook forgery | HMAC and event-id replay check | Secret leakage |
| Cost abuse | Per-user and per-address limits, run caps per attempt | Many addresses; limits are per server process |
| Vulnerable dependencies, committed secrets | CI: `npm audit`, secret scan | Unknown vulnerabilities |

## Known weaknesses

- Ten wrong passwords lock an email out for 15 minutes, so someone who knows an address can lock its owner out.
- Several accounts can harvest problems; nothing ties one person to one account.
- The macOS development sandbox does not enforce the 256 MB limit. Production must use Docker, which does (not yet run).
- Deleting a recruiter account deletes their assessments and candidates' attempts.

## Fairness

Slow typing, screen readers, dictation, poor networks, shared rooms and low light must not count against anyone. The camera can be waived and extra time granted; no face or voice judgment is automated. Some flags can hit honest people: dictation and assistive technology insert text without key presses, pasting one's own code is a paste, and a lost connection is a heartbeat gap. On simulated position-level sessions the released detector marks 15–40% of honest ones, so it is context only in assessments. There is **no measured false-positive rate on real people** for any signal.
