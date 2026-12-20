"""Phase 7 face layer on MPIIFaceGaze (15 people, laptop webcam, CC BY-NC-SA 4.0, research use).
Leave-people-out: train on p00-p10, validate on p11-p12, test on p13-p14 (faces never seen in training).

Measured on test people:
  landmarks : mean error normalised by eye-corner distance (NME), against predicting the mean landmarks
  gaze      : mean angular error (degrees), against predicting the mean gaze; through the full pipeline
              (predicted landmarks -> crop -> gaze), not only from ground-truth crops
  anomaly   : any-anomaly tier. Each test person's first 200 frames are their calibration; the threshold is set on
              validation people for 1% of normal frames. SIMULATED anomalies on later frames: eyes covered, lower face
              covered, face half out of the crop, and a different person's face (swapped crop).
Not measurable here: subgroup false positives (no demographics in this dataset), real temporal behaviour (frames are
sampled over days, not video), phone detection (no phones in the data).
Run: python3 studies/phase7_face.py -> results/phase7/face.json, models/face_landmarks.pt, models/face_gaze.pt
"""
import json
import os
import sys
import time

import numpy as np
import torch

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from twin import face as F  # noqa: E402
from twin.stats import wilson  # noqa: E402

TRAIN, VAL, TEST = range(0, 11), (11, 12), (13, 14)


def rate(k, n):
    lo, hi = wilson(k, n)
    return {"value": k / n, "ci_low": lo, "ci_high": hi, "k": int(k), "n": int(n)}


def ang(a, b):
    """Angular error (deg) between gaze given as (yaw, pitch) radians."""
    def vec(g):
        return np.stack([-np.cos(g[:, 1]) * np.sin(g[:, 0]), -np.sin(g[:, 1]), -np.cos(g[:, 1]) * np.cos(g[:, 0])], 1)
    c = np.clip((vec(a) * vec(b)).sum(1), -1, 1)
    return np.degrees(np.arccos(c))


def nme(p, t):
    p, t = p.reshape(-1, 6, 2) * [128, 72], t.reshape(-1, 6, 2) * [128, 72]
    iod = np.linalg.norm(t[:, 0] - t[:, 3], axis=1)
    return np.linalg.norm(p - t, axis=2).mean(1) / iod


def shift_aug(x, g):
    """Small random translations so the landmark net does not rely on exact framing."""
    dx, dy = (int(v) for v in torch.randint(-6, 7, (2,), generator=g))
    return torch.roll(x, (dy, dx), (2, 3))


def edits(crops, rng):
    c = crops.copy()
    out = {}
    e = c.copy(); e[:, 14:30, 6:58] = rng.integers(0, 40)                  # eyes covered (hand, object)
    out["eyes_covered"] = e
    m = c.copy(); m[:, 40:64, 10:54] = rng.integers(0, 60)                 # lower face covered (hand, phone)
    out["lower_face_covered"] = m
    h = np.zeros_like(c); h[:, :, 32:] = c[:, :, :32]; h[:, :, :32] = rng.integers(0, 255)   # half out of frame
    out["half_out_of_frame"] = h
    return out


def main():
    t0 = time.time()
    d = np.load(os.path.join(ROOT, "data/prepared/face.npz"))
    person = d["person"]
    sel = {k: np.isin(person, v) for k, v in (("train", TRAIN), ("val", VAL), ("test", TEST))}
    dev = "mps" if torch.backends.mps.is_available() else "cpu"
    full, crop, lm, gaze, hp = d["full"], d["crop"], d["lm"], d["gaze"], d["headpose"]
    tr = np.where(sel["train"])[0]
    lmnet = F.train(F.LandmarkNet(), full[tr], lm[tr], epochs=12, device=dev, augment=None)
    gznet = F.train(F.GazeNet(), crop[tr], np.column_stack([gaze[tr], hp[tr]]), epochs=12, device=dev)
    res = {"generated_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "device": dev,
           "split_people": {"train": list(TRAIN), "val": list(VAL), "test": list(TEST)},
           "n_frames": {k: int(v.sum()) for k, v in sel.items()}}
    te = np.where(sel["test"])[0]
    p_lm = F.predict(lmnet, full[te], dev)
    e_lm = nme(p_lm, lm[te])
    e_lm0 = nme(np.repeat(lm[tr].mean(0, keepdims=True), len(te), 0), lm[te])
    pipe_crops = np.stack([F.crop_from_landmarks(full[i], p) for i, p in zip(te, p_lm)])
    # the full-resolution crop is not available from the 128x72 frame; this pipeline crop is low-resolution
    g_true = F.predict(gznet, crop[te], dev)
    g_pipe = F.predict(gznet, pipe_crops, dev)
    e_g = ang(g_true[:, :2], gaze[te])
    e_gp = ang(g_pipe[:, :2], gaze[te])
    e_g0 = ang(np.repeat(gaze[tr].mean(0, keepdims=True), len(te), 0), gaze[te])
    res["landmarks"] = {"nme_mean": float(e_lm.mean()), "nme_median": float(np.median(e_lm)),
                        "baseline_mean_shape_nme": float(e_lm0.mean()),
                        "share_nme_below_0.1": float((e_lm < 0.1).mean())}
    res["gaze"] = {"angular_error_deg_full_res_crop": float(e_g.mean()),
                   "angular_error_deg_pipeline_low_res_crop": float(e_gp.mean()),
                   "baseline_mean_gaze_deg": float(e_g0.mean()),
                   "per_person_full_res": {int(p): float(e_g[person[te] == p].mean()) for p in TEST}}
    # anomaly tier
    rng = np.random.default_rng(0)

    def person_scores(p, extra=None):
        idx = np.where(person == p)[0]
        calib, rest = idx[:200], idx[200:]
        tier = F.AnomalyTier(F.predict(gznet, crop[calib], dev, features=True))
        out = {"normal": tier.score(F.predict(gznet, crop[rest], dev, features=True))}
        if extra:
            for name, arr in edits(crop[rest], rng).items():
                out[name] = tier.score(F.predict(gznet, arr, dev, features=True))
            other = [q for q in TEST if q != p][0]
            oth = np.where(person == other)[0][200:200 + len(rest)]
            out["different_person"] = tier.score(F.predict(gznet, crop[oth], dev, features=True))
        return out

    val_normal = np.concatenate([person_scores(p)["normal"] for p in VAL])
    thr = float(np.quantile(val_normal, 0.99))
    agg = {}
    for p in TEST:
        for k, v in person_scores(p, extra=True).items():
            agg.setdefault(k, []).append(v)
    res["anomaly"] = {"threshold": thr, "calibration_frames": 200,
                      "normal_frame_flag_rate": rate(int((np.concatenate(agg["normal"]) >= thr).sum()),
                                                     len(np.concatenate(agg["normal"]))),
                      "detection_simulated": {k: rate(int((np.concatenate(v) >= thr).sum()), len(np.concatenate(v)))
                                              for k, v in agg.items() if k != "normal"}}
    res["not_measurable"] = ["subgroup false positives (no demographics)", "temporal behaviour (not video)",
                             "phone detection (no phones in data)"]
    res["wall_s"] = round(time.time() - t0, 1)
    torch.save(lmnet.state_dict(), os.path.join(ROOT, "models/face_landmarks.pt"))
    torch.save(gznet.state_dict(), os.path.join(ROOT, "models/face_gaze.pt"))
    os.makedirs(os.path.join(ROOT, "results/phase7"), exist_ok=True)
    json.dump(res, open(os.path.join(ROOT, "results/phase7/face.json"), "w"), indent=1)
    print(json.dumps({k: v for k, v in res.items() if k not in ("split_people",)}, indent=1))


if __name__ == "__main__":
    main()
