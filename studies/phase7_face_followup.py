"""Phase 7 face follow-up, on the saved models (no retraining):
  (a) per-session gaze calibration: on test people, fit an affine correction from 9 frames whose true gaze is
      closest to a 3x3 grid (standing in for 9 on-screen calibration dots), then measure error on all other frames.
      This is what twin/gaze.py's on-screen calibration would do before each exam.
  (b) anomaly tier on pixels: the first run used gaze features, which are trained to ignore identity and
      occlusion. Here: 16x16 contrast-normalised crop pixels, same per-session Mahalanobis baseline and same
      validation-chosen 1% threshold. Simulated anomalies as before.
Run: python3 studies/phase7_face_followup.py -> results/phase7/face_followup.json
"""
import json
import os
import sys

import numpy as np
import torch

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "studies"))
from phase7_face import TEST, VAL, ang, edits, rate  # noqa: E402
from twin import face as F  # noqa: E402


def grid_frames(g, k=3):
    """Indices of frames whose true gaze is nearest to a k x k grid over the person's gaze range."""
    lo, hi = np.quantile(g, 0.1, 0), np.quantile(g, 0.9, 0)
    pts = [(lo[0] + (hi[0] - lo[0]) * i / (k - 1), lo[1] + (hi[1] - lo[1]) * j / (k - 1)) for i in range(k) for j in range(k)]
    return np.unique([int(np.argmin(((g - p) ** 2).sum(1))) for p in pts])


def pix(crops):
    x = crops.reshape(len(crops), 16, 4, 16, 4).mean((2, 4)).reshape(len(crops), -1).astype(float)
    return (x - x.mean(1, keepdims=True)) / (x.std(1, keepdims=True) + 1e-6)


def main():
    d = np.load(os.path.join(ROOT, "data/prepared/face.npz"))
    person, crop, gaze = d["person"], d["crop"], d["gaze"]
    dev = "mps" if torch.backends.mps.is_available() else "cpu"
    gz = F.GazeNet()
    gz.load_state_dict(torch.load(os.path.join(ROOT, "models/face_gaze.pt")))
    gz.to(dev)
    res = {"calibration": {}, "pixel_anomaly": {}}
    for p in TEST:
        idx = np.where(person == p)[0]
        pred = F.predict(gz, crop[idx], dev)[:, :2]
        cal = grid_frames(gaze[idx])
        rest = np.setdiff1d(np.arange(len(idx)), cal)
        A = np.column_stack([pred[cal], np.ones(len(cal))])
        coef, *_ = np.linalg.lstsq(A, gaze[idx][cal], rcond=None)
        corrected = np.column_stack([pred[rest], np.ones(len(rest))]) @ coef
        res["calibration"][int(p)] = {"dots": int(len(cal)),
                                      "error_deg_before": float(ang(pred[rest], gaze[idx][rest]).mean()),
                                      "error_deg_after": float(ang(corrected, gaze[idx][rest]).mean()),
                                      "error_on_dots_before": float(ang(pred[cal], gaze[idx][cal]).mean())}
    rng = np.random.default_rng(0)

    def scores(p, extra):
        idx = np.where(person == p)[0]
        tier = F.AnomalyTier(pix(crop[idx[:200]]))
        out = {"normal": tier.score(pix(crop[idx[200:]]))}
        if extra:
            for k, v in edits(crop[idx[200:]], rng).items():
                out[k] = tier.score(pix(v))
            other = [q for q in TEST if q != p][0]
            out["different_person"] = tier.score(pix(crop[np.where(person == other)[0][200:200 + len(idx) - 200]]))
        return out

    thr = float(np.quantile(np.concatenate([scores(p, False)["normal"] for p in VAL]), 0.99))
    agg = {}
    for p in TEST:
        for k, v in scores(p, True).items():
            agg.setdefault(k, []).append(v)
    res["pixel_anomaly"] = {"threshold": thr, **{k: rate(int((np.concatenate(v) >= thr).sum()), len(np.concatenate(v)))
                                                 for k, v in agg.items()}}
    json.dump(res, open(os.path.join(ROOT, "results/phase7/face_followup.json"), "w"), indent=1)
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
