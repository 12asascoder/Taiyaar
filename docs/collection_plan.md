# Real-data collection plan (draft, 2026-12-25)

**Status: draft. Nothing has been collected. Do not recruit until the "Before the first session" list is done.** Not legal advice.

## What it can unlock

| Question | Study |
|---|---|
| Does the integrity detector catch people, not scripts? | 1. Coding red-team |
| How often does it wrongly flag honest people? | 1 |
| Do the Dwarpal and face signals work on real rooms and laptops? | 2. Staged recordings |

A headline Integrity Score also needs every other gate to pass (`twin/trust.py`). Disguised attacks (TC-11) are caught about 7% of the time today, and the gate needs a lower bound of 50%. **More data will measure that failure, not fix it.**

## Sample sizes (Wilson 95%, computed for the existing gates)

| Gate | Needs |
|---|---|
| FPR upper bound ≤ 2% | 189 honest sessions with no false flag; 280 at a true rate of 0.5%; 718 at 1% |
| Recall lower bound ≥ 0.5 | per attack class: 8 if true recall is 0.9, 11 at 0.8, 21 at 0.7, 91 at 0.6 |
| Subgroup FPR within ±5 points | about 73 honest sessions per subgroup (feasibility §2.2) |

Sessions from one person are correlated, so these are floors. Report intervals clustered by participant.

## Stage 0: rehearsal (3–5 people you know)

Run both studies end to end. Fix what breaks. These sessions are not used as evidence.

## Study 1: coding red-team (first, because it can move a gate)

- **Who:** about 40 volunteers, 4 questions each (about 30 minutes).
- **Conditions,** assigned at random per question: honest; free cheating (any tool, including external LLMs); disguise (told how checks work in general, asked to avoid being flagged).
- **Yield:** with 2 honest, 1 free and 1 disguise question each: 80 honest, 40 free, 40 disguise sessions. Enough for a first recall estimate, **not** for the FPR gate, which needs at least 189 honest sessions (about 95 people at this design).
- **Label:** the assigned condition, plus the participant's own report of what they did.
- **Use:** evaluation only, never training (D-009).
- **Pre-register** the detector hash, threshold and pass rule before the first session.

## Study 2: staged recordings (second, shadow mode either way)

- **Who:** 20–30 volunteers, all six scenarios in `host/recorder.py`, on their own-type laptops in ordinary rooms.
- **Gives:** a first real measurement of loudspeaker, second-voice, reading-aloud and occlusion signals. Too small for subgroup claims.

## Before the first session

1. **Legal:** counsel on L-02 (consent and notice), L-04 (video for training), L-05 (subgroup attributes), L-11 (external LLM use). Pick the region.
2. **Consent text** must add: minimum age 18; who holds the data and how to reach them; a fixed deletion date (today: "until end of study"); separate yes/no for evaluation and for training; consent from the second person recorded under their own name.
3. **Ethics:** voluntary, no effect on anyone's job or grade; avoid recruiting your own reports.

## Code gaps to close first

| Gap | Why it matters |
|---|---|
| Participant ID and condition live in a hand-written `labels.csv` (`studies/redteam_eval.py`) | No random assignment in the app; a typo drops a session (the script lists the missing ones) |
| Intervals are not clustered by participant, and no leaked-answer bank is loaded | Intervals read too narrow; answer-reuse cheating is under-detected |
| `integrity_score` reads only the holdout report | No way to feed it human red-team results |
| Recorder `load()` is used by no study | Recordings would not be measured |
| Reference host listens on this Mac only | Every participant sits at this machine, or it needs hosting with authentication and HTTPS |

## Cost and time

Money: participant fees and legal review are not in the US$0 compute budget, so both are your call. Study 1 is about 20 participant-hours plus setup.
