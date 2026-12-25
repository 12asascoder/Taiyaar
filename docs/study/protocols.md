# Study protocols (draft, nothing has been run)

Do not recruit until counsel has answered L-02, L-04, L-05 and L-11 ([lawyer pack](../legal/lawyer_question_pack.md)). Background and sample-size arithmetic: [collection plan](../collection_plan.md). Consent text: [consent forms](consent_forms.md).

## Common rules
- Volunteers only, 18 or over, never applicants, students being graded or your own reports.
- Before the first session, write down and date: detector sha256, threshold, pass rule, who is excluded and why. Do not change them afterwards.
- Evaluation only. Never train or tune on these sessions.
- Run the app on an HTTPS host with a working sandbox. Create the assessment with **Research study** ticked: it takes consent and assigns the condition at random.
- Export before the retention period ends (30 days): `node server/admin.js export-study <new-folder>`, then `python3 studies/redteam_eval.py <folder>/labels.csv <folder>/study.db`.
- Keep `study.db` and `labels.csv` off the repository. Participants appear as `P<number>`.

## 1. Rehearsal (3 to 5 people)
Each does 2 problems in study mode and 1 proctored assessment. Watch them, note every confusion, failure and false flag. Fix, then repeat for anything that broke. **These sessions are thrown away.** Done when a person can join, finish, export and delete their data without help.

## 2. Coding red-team (about 40 people, 4 problems each)
Set problems = 4. The app assigns honest (half), free cheating (quarter) or disguise (quarter) at random per problem. After the session, ask each person per problem what they actually did; record mismatches and report results with and without them. Report recall for `cheat` and `disguise` and the flag rate for `honest`, each with n, people and a 95% interval.

## 3. Honest sessions (at least 189 with no false flag)
Study mode cannot fix the condition, so create a separate, non-study assessment, give everyone the honest instruction in writing, and take consent on paper form B. 189 sessions with zero flags bounds the false-positive rate at 2%; any flag raises the number needed (280 at a true rate of 0.5%). Recruit slow typists, screen-reader and dictation users, and people on poor connections deliberately, and report them as groups. Export needs research consent stored in the app, so **this study needs a small "honest only" option before it can be exported: not built.**

## 4. Staged recordings (20 to 30 people)
`python3 host/run.py`, open `/record` on this computer. Six scenarios per person, own-type laptop, ordinary rooms, mixed lighting, skin tones and accents. The training box is separate and optional. Anyone else heard or seen consents on their own form.
