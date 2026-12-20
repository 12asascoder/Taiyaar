"""Phase 7, Dwarpal AI-voice detector: small CNN on log-mel, random init, trained on ASVspoof 2019 LA (2 of 9 eval
shards; real speakers plus 2019-era synthetic and converted speech). Split by speaker (70/15/15 by hash), so test
speakers are unseen. Threshold on validation for at most 1% false positives on real (bonafide) speech.

Known limitation: 2019 speech synthesis is far weaker than current voice cloning, and these clips are clean studio
recordings, not laptop microphones in rooms. Recall here is not recall against current AI voices in interviews.
Speaker sex and accent are not in this package, so subgroup false positives cannot be measured here.
Run: python3 studies/phase7_voice.py -> results/phase7/voice.json, models/dwarpal_voice.pt
"""
import hashlib
import json
import os
import sys
import time

import numpy as np
import torch

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from twin import dwarpal_models as M  # noqa: E402
from twin.integrity import auc, threshold_at_fpr  # noqa: E402
from twin.stats import wilson  # noqa: E402


def rate(flag, mask):
    k, n = int((flag & mask).sum()), int(mask.sum())
    lo, hi = wilson(k, n)
    return {"value": k / n if n else None, "ci_low": lo, "ci_high": hi, "n": n}


def main():
    t0 = time.time()
    d = np.load(os.path.join(ROOT, "data/prepared/voice.npz"))
    X, y, spk = d["X"].astype(np.float32), d["y"], d["speaker"]
    u = np.array([int(hashlib.sha256(s.encode()).hexdigest()[:8], 16) / 2 ** 32 for s in spk])
    split = np.where(u < 0.7, 0, np.where(u < 0.85, 1, 2))
    dev = "mps" if torch.backends.mps.is_available() else "cpu"
    m = M.train_voice(X[split == 0], y[split == 0], device=dev)
    sv, st = (M.predict_voice(m, X[split == k], dev) for k in (1, 2))
    yv, yt = y[split == 1], y[split == 2]
    thr = threshold_at_fpr(sv[yv == 0], 0.01)
    flag = st >= thr
    e, _ = M.eer(st, yt)
    rng = np.random.default_rng(0)
    test_spk = spk[split == 2]
    us = np.unique(test_spk)
    boots = []
    for _ in range(300):                                  # speaker-cluster bootstrap for the EER
        pick = rng.choice(us, len(us))
        idx = np.concatenate([np.where(test_spk == s)[0] for s in pick])
        if len(set(yt[idx])) == 2:
            boots.append(M.eer(st[idx], yt[idx])[0])
    res = {"generated_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "device": dev,
           "n": {k: int((split == i).sum()) for i, k in enumerate(("train", "val", "test"))},
           "speakers": {k: int(len(set(spk[split == i]))) for i, k in enumerate(("train", "val", "test"))},
           "threshold": float(thr),
           "test": {"auc": auc(st, yt), "eer": e, "eer_ci95": np.quantile(boots, [0.025, 0.975]).tolist(),
                    "ai_voice_recall": rate(flag, yt == 1), "real_voice_fpr": rate(flag, yt == 0),
                    "real_voice_fpr_by_speaker": {s: rate(flag, (yt == 0) & (test_spk == s)) for s in us}},
           "limitation": __doc__.split("Known limitation: ")[1].split("Run:")[0].strip(),
           "wall_s": round(time.time() - t0, 1)}
    os.makedirs(os.path.join(ROOT, "results/phase7"), exist_ok=True)
    torch.save(m.state_dict(), os.path.join(ROOT, "models/dwarpal_voice.pt"))
    json.dump(res, open(os.path.join(ROOT, "results/phase7/voice.json"), "w"), indent=1)
    t = res["test"]
    print(res["n"], res["speakers"])
    print("auc", round(t["auc"], 4), "eer", round(t["eer"], 4), t["eer_ci95"], "recall", t["ai_voice_recall"], "fpr", t["real_voice_fpr"])
    print("per-speaker fpr", sorted(round(v["value"], 3) for v in t["real_voice_fpr_by_speaker"].values()))
    print("wall", res["wall_s"])


if __name__ == "__main__":
    main()
