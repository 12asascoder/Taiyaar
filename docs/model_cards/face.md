# Model card: face layer (landmarks, gaze, head pose, any-anomaly tier)

- **Owner:** this project. LandmarkNet and GazeNet are small CNNs trained from random initialisation on MPIIFaceGaze. `models/face_landmarks.pt`, `models/face_gaze.pt`.
- **Outputs:** 6 landmarks (eye and mouth corners), gaze yaw and pitch, head-pose rotation, and a 64-number feature vector for the anomaly tier.
  - No emotion, expression, personality or identity output.
  - No identity template: the anomaly tier compares a candidate only with their own calibration frames from the same session.
- **Use:**
  - Gaze readings feed `twin/gaze.py`: calibration, "gaze unavailable" when quality is poor, and flags only on sustained patterns, worded "repeated downward off-screen gaze".
  - The anomaly tier may log single events, as approved in D-047, with plain descriptions of what the camera saw.
  - Everything is a review item in shadow mode. Gaze failure never interrupts the exam.
- **Licence:** trained on CC BY-NC-SA 4.0 data, so **research only, non-commercial** (D-053).
- **Results:** see `docs/phase7/README.md` section 4.
- **Not measurable yet:** subgroup false positives (the dataset has no demographics), behaviour over time (still frames, not video), phone detection (no phones in the data). Release is blocked until these are measured on consented recordings.
