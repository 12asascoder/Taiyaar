# Blocked: needs a person

Where a service is missing the app uses a local fake or refuses, and says so.

| Item | Why blocked | Next action (yours) | Meanwhile |
|---|---|---|---|
| Push latest commits | You control what goes to the public repository | `git push`, then check the three CI jobs | Verified locally only |
| Image build and Docker sandbox | No Docker on this Mac | The push runs both in CI | Unverified |
| Hosting for assessments | Needs a host that can run Docker sandboxes and keep a disk. Render's free plan does neither, and costs may apply elsewhere | Choose and pay for a host, or deploy practice only | Container refuses to start assessments; accounts there are lost on redeploy |
| Contact address | Not mine to choose | Set `CONTACT_EMAIL` | Page says none is set |
| Licence and repository visibility | Your decision | Read [licence options](docs/licence_options.md) | Nothing applied |
| Legal L-01 to L-12, privacy text, consent forms | Lawyer | Send [the pack](docs/legal/lawyer_question_pack.md) | Marked "not for real hiring" |
| Identity vendor | Account and money | Pick one; replace `identity` in `prep/server/lib/providers.js` | Fake: always "not verified" |
| Payment provider | Account, money, pricing | Pick one; replace `payments` | Signed test-mode webhook only |
| Applicant tracking system | No target system chosen | Set `ATS_WEBHOOK_URL` and `ATS_WEBHOOK_SECRET` | Recorded by fake |
| Email verification, password reset | Needs a mail service | Pick one | Neither exists |
| Human studies (rehearsal, red-team, 189 honest, recordings) | People and consent | [Protocols](docs/study/protocols.md) | No real-world accuracy figure exists |
| Face anomaly tier (fails) | Needs consented continuous recordings; current data cannot show the problem is fixed | Run study 4 | Stays off, research code only |
| Face presence check during a test | No face model here is cleared for commercial use | Collect training-consented data, then `studies/face_retrain.py` | Snapshots are for human eyes only |
| Device checks (camera, mic, phones, screen share) | Physical devices | [Checklist](docs/device_checklist.md) | Not done |
| Pillow CVE-2026-137940 | No fixed release yet; exempted in CI (unused function, not deployed) | Upgrade and drop the exemption when one exists | Study scripts only |
| Speech-to-text model | A new download needs your yes | `pip install transformers` and fetch `distil-whisper/distil-small.en` (README) | Room offers browser speech or none |
| `@types/react`, `pip-audit` locally | New downloads need your yes | Say if I may | Frontend is not type-checked; audit runs in CI |
