# Datasheet: D-MPIIFACEGAZE

- **What:** MPIIFaceGaze: 37,667 laptop-webcam images of 15 participants, with 6 facial landmarks, 3D head pose and gaze target.
- **Why here:** to train and test our own landmark, gaze and head-pose networks and the any-anomaly tier.
- **Prepared as:** greyscale 128×72 full frames plus 64×64 face crops from the landmarks; gaze turned into yaw and pitch.
- **Split:** by person: p00–p10 train, p11–p12 validation, p13–p14 test.
- **Gaps:** 15 people with no demographic labels, so subgroup false positives cannot be measured. Still frames sampled over days, not video. No phones or occlusions (anomalies are simulated). Participant consent procedure not documented in the archive.
- **Licence:** CC BY-NC-SA 4.0, **non-commercial**. Weights trained on it are research-only; retrain on consented recordings before any commercial use.
