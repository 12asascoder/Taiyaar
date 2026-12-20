"""Phase 3: train and test cheating detectors on synthetic sessions, with a sealed holdout.

All data is SYNTHETIC (twin/adversary.py). Known limitation, stated in every output: a small in-house model will
likely be much weaker than the tools real cheaters use. Detection recall measured here must not be presented as
recall against real LLM-assisted cheating. Validate with consented human red-team sessions.

Order, enforced by this script:
 1. Seal: generate the holdout (new items, every variant including holdout-only TC-11 variants), write it to
    data/sealed/, record its SHA-256 and time in results/phase3/seal.json. Nothing is trained yet.
 2. Train the baseline (gradient boosting) and the challenger (temporal transformer) on the training cohort.
 3. Choose the decision threshold on the validation cohort so that EVERY subgroup's FPR is at most 1% on honest
    sessions (D-045; was overall FPR in D-029). Honest subgroups are equally weighted in training. Subgroup labels
    are used only for training weights and calibration, never at inference.
 4. Pick the production detector on validation only (D-030).
 5. Open the holdout once, verify its hash, log the access, and report both detectors.

Run: python3 studies/phase3_detectors.py
"""
import hashlib
import json
import os
import sys
import time

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from twin import adversary as A, integrity as I  # noqa: E402

LIMITATION = ("A small in-house model will likely be much weaker than the tools real cheaters use. Detection recall "
              "measured against it must not be presented as recall against real LLM-assisted cheating. Validate "
              "with consented human red-team sessions.")
TARGET_FPR = 0.01
NO_BANK_SHARE = 0.2
SIZES = {"train": (8000, 101), "val": (12000, 202), "holdout": (15000, 303)}
SEALED = os.path.join(ROOT, "data/sealed/phase3_holdout.npz")
OUT = os.path.join(ROOT, "results/phase3")


def build(name, holdout=False):
    from twin import seqdetector as S
    n, seed = SIZES[name]
    rng = np.random.default_rng([seed, 7])
    rows = A.cohort(n, 0.4, seed, holdout=holdout)
    X, tok, xs, labs = [], [], [], []
    for ev, lab in rows:
        bank = None if rng.random() < NO_BANK_SHARE else [A._answer_text(t) for t in lab["item"].leaks]
        X.append(I.features(ev, bank))
        t, x = S.encode(ev, bank)
        tok.append(t)
        xs.append(x)
        labs.append({k: lab[k] for k in ("label", "variant", "subgroup", "session_id")})
    return {"X": np.array(X), "tok": np.array(tok), "x": np.array(xs), "labels": labs,
            "y": np.array([l["label"] != "honest" for l in labs], float)}


def balanced_weights(d):
    """Equal total weight for each honest subgroup; attack sessions keep weight 1."""
    sub = np.array([l["subgroup"] for l in d["labels"]])
    w = np.ones(len(d["y"]))
    honest = d["y"] == 0
    for g in A.SUBGROUPS:
        m = honest & (sub == g)
        w[m] = honest.sum() / len(A.SUBGROUPS) / m.sum()
    return w


def sha_file(p):
    return hashlib.sha256(open(p, "rb").read()).hexdigest()


def main():
    import torch
    from twin import seqdetector as S
    torch.set_num_threads(max(1, (os.cpu_count() or 2) - 1))
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(os.path.dirname(SEALED), exist_ok=True)
    os.makedirs(os.path.join(ROOT, "models"), exist_ok=True)
    t0 = time.time()

    # 1. seal
    h = build("holdout", holdout=True)
    np.savez_compressed(SEALED, X=h["X"], tok=h["tok"], x=h["x"], y=h["y"],
                        labels=np.array(json.dumps(h["labels"])))
    seal = {"path": "data/sealed/phase3_holdout.npz", "sha256": sha_file(SEALED),
            "sealed_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "n": len(h["y"]), "generator_seed": SIZES["holdout"][1]}
    json.dump(seal, open(os.path.join(OUT, "seal.json"), "w"), indent=1)
    del h
    print("sealed", seal)

    # 2. train
    tr, va = build("train"), build("val")
    t1 = time.time()
    gbm = I.GBM().fit(tr["X"], tr["y"], balanced_weights(tr))
    gbm_s = time.time() - t1
    t1 = time.time()
    seq = S.train(tr["tok"], tr["x"], tr["y"])
    seq_s = time.time() - t1

    # 3. thresholds on validation
    val = {}
    for name, score in (("gbm", gbm.predict(va["X"])), ("transformer", S.predict(seq, va["tok"], va["x"]))):
        sub = np.array([l["subgroup"] for l in va["labels"]])
        thr = max(I.threshold_at_fpr(score[(va["y"] == 0) & (sub == g)], TARGET_FPR) for g in A.SUBGROUPS)
        val[name] = I.report(score, va["labels"], thr)
    # 4. choose on validation: mean recall over classes at the 1% FPR threshold; ties go to the simpler model
    mean_rec = {k: float(np.mean([r["value"] for r in v["recall"].values()])) for k, v in val.items()}
    chosen = "transformer" if mean_rec["transformer"] > mean_rec["gbm"] + 0.01 else "gbm"

    open(os.path.join(ROOT, "models/integrity_gbm.json"), "w").write(gbm.to_json())
    torch.save(seq.state_dict(), os.path.join(ROOT, "models/integrity_seq.pt"))
    models = {"gbm": sha_file(os.path.join(ROOT, "models/integrity_gbm.json")),
              "transformer": sha_file(os.path.join(ROOT, "models/integrity_seq.pt"))}

    # 5. open the holdout once
    assert sha_file(SEALED) == seal["sha256"], "sealed holdout changed"
    with open(os.path.join(OUT, "holdout_access.jsonl"), "a") as f:
        f.write(json.dumps({"opened_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "by": "studies/phase3_detectors.py",
                            "models": models}) + "\n")
    z = np.load(SEALED)
    labs = json.loads(str(z["labels"]))
    hold = {"gbm": I.report(gbm.predict(z["X"]), labs, val["gbm"]["threshold"]),
            "transformer": I.report(S.predict(seq, z["tok"], z["x"]), labs, val["transformer"]["threshold"])}

    res = {"generated_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "synthetic": True, "limitation": LIMITATION,
           "target_fpr": TARGET_FPR, "threshold_rule": "max over subgroups of the 1%-FPR threshold on validation", "training_weights": "honest subgroups balanced", "sizes": SIZES, "seal": seal, "models": models,
           "train_seconds": {"gbm": round(gbm_s, 1), "transformer": round(seq_s, 1)},
           "validation": val, "validation_mean_recall": mean_rec, "chosen": chosen, "holdout": hold,
           "wall_s": round(time.time() - t0, 1)}
    json.dump(res, open(os.path.join(OUT, "detectors.json"), "w"), indent=1)
    json.dump({"chosen": chosen, "threshold": val[chosen]["threshold"], "model_sha256": models[chosen],
               "tested_at": res["generated_at"], "holdout": hold[chosen], "limitation": LIMITATION},
              open(os.path.join(ROOT, "models/integrity_release.json"), "w"), indent=1)
    for k in ("gbm", "transformer"):
        r = hold[k]
        print(k, "AUC", round(r["auc"], 4), "FPR", r["fpr"]["value"],
              {c: round(v["value"], 3) for c, v in r["recall_by_variant"].items()},
              {g: round(v["value"], 4) for g, v in r["fpr_by_subgroup"].items()})
    print("val mean recall", mean_rec, "chosen", chosen, "wall", res["wall_s"])


if __name__ == "__main__":
    main()
