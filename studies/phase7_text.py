"""Phase 7, Dwarpal AI-text detector on HC3 (human vs ChatGPT answers, 2022-23).
Split by question (70/15/15 by hash), so no question appears in two splits. Threshold set on validation for at most
1% false positives on human answers, then measured once on test. Reported by source domain, and against a
length-only baseline (ChatGPT answers tend to be longer, so length alone may separate them).

Known limitation: trained on one 2022 chat model. Current models, paraphrasing tools and humans who edit AI text are
not represented, so recall here is not recall against current AI assistance. Human false positives may be higher for
non-native English writers; HC3 has no writer demographics, so that cannot be measured here.
Run: python3 studies/phase7_text.py -> results/phase7/text.json, models/dwarpal_text.pt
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


def rate(mask_flag, mask):
    k, n = int((mask_flag & mask).sum()), int(mask.sum())
    lo, hi = wilson(k, n)
    return {"value": k / n if n else None, "ci_low": lo, "ci_high": hi, "n": n}


def main():
    t0 = time.time()
    rows = json.load(open(os.path.join(ROOT, "data/prepared/text.json")))
    u = np.array([int(hashlib.sha256(q.encode()).hexdigest()[:8], 16) / 2 ** 32 for q, *_ in rows])
    split = np.where(u < 0.7, 0, np.where(u < 0.85, 1, 2))
    y = np.array([r[2] for r in rows])
    src = np.array([r[3] for r in rows])
    feats = M.text_features([r[1] for r in rows])
    idx = {k: np.where(split == k)[0] for k in range(3)}
    model = M.train_text([feats[i] for i in idx[0]], y[idx[0]])
    s = {k: M.predict_text(model, [feats[i] for i in idx[k]]) for k in (1, 2)}
    thr = threshold_at_fpr(s[1][y[idx[1]] == 0], 0.01)
    yt, st, srct = y[idx[2]], s[2], src[idx[2]]
    flag = st >= thr
    length = np.array([len(rows[i][1]) for i in idx[2]], float)
    lv = np.array([len(rows[i][1]) for i in idx[1]], float)
    lthr = threshold_at_fpr(lv[y[idx[1]] == 0], 0.01)
    res = {"generated_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "n": {k: int(len(v)) for k, v in idx.items()},
           "threshold": float(thr), "test": {
               "auc": auc(st, yt), "tpr_at_1pct_fpr": rate(flag, yt == 1), "fpr_human": rate(flag, yt == 0),
               "human_fpr_by_source": {d: rate(flag, (yt == 0) & (srct == d)) for d in sorted(set(srct))},
               "ai_recall_by_source": {d: rate(flag, (yt == 1) & (srct == d)) for d in sorted(set(srct))},
               "length_only_baseline": {"auc": auc(length, yt), "tpr_at_1pct_fpr": rate(length >= lthr, yt == 1)}},
           "limitation": __doc__.split("Known limitation: ")[1].split("Run:")[0].strip(), "wall_s": round(time.time() - t0, 1)}
    os.makedirs(os.path.join(ROOT, "results/phase7"), exist_ok=True)
    os.makedirs(os.path.join(ROOT, "models"), exist_ok=True)
    torch.save(model, os.path.join(ROOT, "models/dwarpal_text.pt"))
    json.dump(res, open(os.path.join(ROOT, "results/phase7/text.json"), "w"), indent=1)
    t = res["test"]
    print("auc", round(t["auc"], 4), "tpr@1%", t["tpr_at_1pct_fpr"], "fpr", t["fpr_human"])
    print("by source human fpr", {k: (round(v["value"], 4), v["n"]) for k, v in t["human_fpr_by_source"].items()})
    print("by source ai recall", {k: (round(v["value"], 4), v["n"]) for k, v in t["ai_recall_by_source"].items()})
    print("length baseline", t["length_only_baseline"]["auc"], t["length_only_baseline"]["tpr_at_1pct_fpr"]["value"])
    print("wall", res["wall_s"])


if __name__ == "__main__":
    main()
