"""Adversary twin, part 2: session features and cheating detectors.

Detectors read events only through schema.inference_view (no synthetic flag). A detector output is a *review
recommendation with evidence*; it never rejects, fails or stops a candidate (rule 4).

Baseline: gradient-boosted trees (written here in NumPy, D-028). Challenger: a small temporal transformer over the
event sequence, trained from random initialisation. The challenger is used only if it beats the baseline on
validation (D-030).
"""
import json

import numpy as np

from twin.schema import inference_view
from twin.stats import wilson

FEATURES = ["dur_log", "t_first_insert", "chars_total_log", "paste_share", "n_paste", "max_paste_share",
            "comp_share", "max_comp", "del_ratio", "n_blur", "blur_share", "paste_after_blur", "key_ms_log",
            "key_cv", "burst_mean_log", "gap_long_share", "gap_cv", "linearity", "efficiency", "leak_sim"]


def shingles(text, k=3):
    t = text.split()
    return {tuple(t[i:i + k]) for i in range(len(t) - k + 1)}


def leak_similarity(answer, leak_texts):
    """Max Jaccard similarity of token 3-grams against known leaked solutions; NaN if there is no leak bank."""
    if not leak_texts:
        return float("nan")
    a = shingles(answer)
    return max(len(a & b) / max(1, len(a | b)) for b in map(shingles, leak_texts))


def features(events, leak_texts=None):
    ev = sorted((inference_view(e) for e in events), key=lambda e: e["ts"])
    t_start = ev[0]["ts"]
    t_end = ev[-1]["ts"]
    ins = [e for e in ev if e["type"] == "insert"]
    n = lambda via: [e["payload"]["n"] for e in ins if e["payload"]["via"] == via]
    total = max(1, sum(e["payload"]["n"] for e in ins))
    keyb = [e for e in ins if e["payload"]["via"] == "key"]
    kn = np.array([e["payload"]["n"] for e in keyb], float)
    km = np.array([e["payload"]["key_ms_mean"] for e in keyb], float)
    ks = np.array([e["payload"]["key_ms_sd"] for e in keyb], float)
    blur_t, blurs, last_focus, pab = 0.0, 0, None, 0
    for e in ev:
        if e["type"] == "blur":
            b0, blurs = e["ts"], blurs + 1
        elif e["type"] == "focus":
            blur_t += e["ts"] - b0
            last_focus = e["ts"]
        elif e["type"] == "insert" and e["payload"]["via"] == "paste" and last_focus is not None \
                and e["ts"] - last_focus < 3:
            pab += 1
    edit_ts = np.array([e["ts"] for e in ev if e["type"] in ("insert", "delete")])
    gaps = np.diff(edit_ts) if len(edit_ts) > 2 else np.array([0.0, 0.0])
    cum = np.cumsum([e["payload"]["n"] if e["type"] == "insert" else -e["payload"]["n"]
                     for e in ev if e["type"] in ("insert", "delete")]) if len(edit_ts) else np.array([0.0])
    lin = float(np.corrcoef(edit_ts, cum)[0, 1] ** 2) if len(edit_ts) > 2 and np.std(cum) > 0 else 1.0
    answer = next((e["payload"]["answer"] for e in ev if e["type"] == "submitted"), "")
    dur = max(1.0, t_end - t_start)
    f = {
        "dur_log": np.log(dur), "t_first_insert": (ins[0]["ts"] - t_start) / dur if ins else 1.0,
        "chars_total_log": np.log(total), "paste_share": sum(n("paste")) / total, "n_paste": len(n("paste")),
        "max_paste_share": max(n("paste"), default=0) / total, "comp_share": sum(n("composition")) / total,
        "max_comp": max(n("composition"), default=0),
        "del_ratio": sum(e["payload"]["n"] for e in ev if e["type"] == "delete") / total,
        "n_blur": blurs, "blur_share": blur_t / dur, "paste_after_blur": pab,
        "key_ms_log": np.log(np.average(km, weights=kn)) if len(kn) else np.nan,
        "key_cv": float(np.average(ks / np.maximum(km, 1e-6), weights=kn)) if len(kn) else np.nan,
        "burst_mean_log": np.log(kn.mean()) if len(kn) else np.nan,
        "gap_long_share": float(np.mean(gaps > 5)), "gap_cv": float(np.std(gaps) / max(np.mean(gaps), 1e-6)),
        "linearity": lin, "efficiency": len(answer) / total, "leak_sim": leak_similarity(answer, leak_texts),
    }
    return np.array([f[k] for k in FEATURES], float)


def evidence(x):
    """Plain-language evidence for a reviewer. Describes behaviour; never a judgement about the person."""
    f = dict(zip(FEATURES, x))
    out = []
    if f["paste_share"] > 0.3:
        out.append(f"{f['paste_share']:.0%} of inserted text arrived by paste ({int(f['n_paste'])} pastes)")
    if f["paste_after_blur"]:
        out.append(f"{int(f['paste_after_blur'])} paste(s) within 3 s of returning to the editor")
    if f["leak_sim"] == f["leak_sim"] and f["leak_sim"] > 0.3:
        out.append(f"answer overlaps a known leaked solution (similarity {f['leak_sim']:.2f})")
    if f["key_cv"] == f["key_cv"] and f["key_cv"] < 0.2:
        out.append(f"unusually regular keystroke timing (variation {f['key_cv']:.2f})")
    if f["n_blur"] >= 5:
        out.append(f"left the editor {int(f['n_blur'])} times")
    return out or ["no single dominant signal; combined pattern"]


# ---------- baseline: histogram gradient boosting (logistic loss) ----------

class GBM:
    def __init__(self, n_trees=300, depth=3, lr=0.1, n_bins=32, min_leaf=20, l2=1.0, seed=0):
        self.p = dict(n_trees=n_trees, depth=depth, lr=lr, n_bins=n_bins, min_leaf=min_leaf, l2=l2, seed=seed)

    def _bin(self, X):
        B = np.zeros(X.shape, np.int64)                       # bin 0 is reserved for missing values
        for j, e in enumerate(self.edges):
            B[:, j] = np.where(np.isnan(X[:, j]), 0, 1 + np.searchsorted(e, X[:, j], side="right"))
        return B

    def fit(self, X, y, w=None):
        p = self.p
        self.edges = [np.unique(np.nanquantile(X[:, j], np.linspace(0, 1, p["n_bins"] + 1)[1:-1]))
                      if np.isfinite(X[:, j]).any() else np.array([]) for j in range(X.shape[1])]
        B = self._bin(X)
        nb = p["n_bins"] + 1
        w = np.ones(len(y)) if w is None else w
        self.base = float(np.log((np.average(y, weights=w) + 1e-6) / (1 - np.average(y, weights=w) + 1e-6)))
        F = np.full(len(y), self.base)
        self.trees = []
        for _ in range(p["n_trees"]):
            pr = 1 / (1 + np.exp(-F))
            g, h = w * (pr - y), w * pr * (1 - pr)
            tree = self._grow(B, g, h, np.arange(len(y)), 0, nb)
            self.trees.append(tree)
            F += p["lr"] * self._apply(tree, B)
        return self

    def _grow(self, B, g, h, idx, d, nb):
        G, H = g[idx].sum(), h[idx].sum()
        leaf = {"v": float(-G / (H + self.p["l2"]))}
        if d == self.p["depth"] or len(idx) < 2 * self.p["min_leaf"]:
            return leaf
        best = (0.0, None)
        for j in range(B.shape[1]):
            bj = B[idx, j]
            gs, hs, cs = (np.cumsum(np.bincount(bj, weights=x, minlength=nb)) for x in (g[idx], h[idx], np.ones(len(idx))))
            ok = (cs >= self.p["min_leaf"]) & (len(idx) - cs >= self.p["min_leaf"])
            l2 = self.p["l2"]
            gain = gs ** 2 / (hs + l2) + (G - gs) ** 2 / (H - hs + l2) - G ** 2 / (H + l2)
            gain[~ok] = 0
            k = int(np.argmax(gain))
            if gain[k] > best[0]:
                best = (float(gain[k]), (j, k))
        if best[1] is None:
            return leaf
        j, k = best[1]
        m = B[idx, j] <= k
        return {"f": j, "b": k, "l": self._grow(B, g, h, idx[m], d + 1, nb),
                "r": self._grow(B, g, h, idx[~m], d + 1, nb)}

    def _apply(self, t, B):
        if "v" in t:
            return np.full(len(B), t["v"])
        m = B[:, t["f"]] <= t["b"]
        out = np.empty(len(B))
        out[m], out[~m] = self._apply(t["l"], B[m]), self._apply(t["r"], B[~m])
        return out

    def predict(self, X):
        B = self._bin(np.asarray(X, float))
        return 1 / (1 + np.exp(-(self.base + self.p["lr"] * sum(self._apply(t, B) for t in self.trees))))

    def to_json(self):
        return json.dumps({"p": self.p, "edges": [e.tolist() for e in self.edges], "base": self.base,
                           "trees": self.trees, "features": FEATURES})

    @classmethod
    def from_json(cls, s):
        d = json.loads(s)
        assert d["features"] == FEATURES, "feature list changed; retrain"
        m = cls(**d["p"])
        m.edges, m.base, m.trees = [np.array(e) for e in d["edges"]], d["base"], d["trees"]
        return m


# ---------- metrics ----------

def threshold_at_fpr(scores_honest, fpr):
    """Smallest threshold whose false-positive rate on honest sessions is at most fpr."""
    s = np.sort(scores_honest)[::-1]
    k = int(np.floor(fpr * len(s)))
    return float(s[k]) + 1e-12 if k < len(s) else float(s[-1])


def auc(scores, y):
    order = np.argsort(scores)
    r = np.empty(len(scores))
    r[order] = np.arange(1, len(scores) + 1)
    n1 = y.sum()
    return float((r[y == 1].sum() - n1 * (n1 + 1) / 2) / (n1 * (len(y) - n1)))


def report(scores, labels, thr):
    """Recall per class and variant, FPR overall and per subgroup, each with a Wilson 95% interval."""
    flag = scores >= thr
    out = {"threshold": thr, "recall": {}, "recall_by_variant": {}, "fpr": {}, "fpr_by_subgroup": {}}

    def rate(mask):
        k, n = int(flag[mask].sum()), int(mask.sum())
        lo, hi = wilson(k, n) if n else (None, None)
        return {"value": k / n if n else None, "ci_low": lo, "ci_high": hi, "k": k, "n": n}

    lab = np.array([l["label"] for l in labels])
    var = np.array([f"{l['label']}/{l['variant']}" for l in labels])
    sub = np.array([l["subgroup"] for l in labels])
    for c in sorted(set(lab) - {"honest"}):
        out["recall"][c] = rate(lab == c)
    for v in sorted(set(var[lab != "honest"])):
        out["recall_by_variant"][v] = rate(var == v)
    out["fpr"] = rate(lab == "honest")
    for g in sorted(set(sub)):
        out["fpr_by_subgroup"][g] = rate((lab == "honest") & (sub == g))
    out["auc"] = auc(scores, (lab != "honest").astype(int))
    return out


# ---------- Phase 3b: collusion (TC-06) and harvesting (TC-15) ----------

def collusion_pairs(rows, threshold):
    """rows: (session_id, item_id, answer, submit_ts). Returns pairs on the same item whose answers' 3-gram Jaccard
    similarity is >= threshold, as review candidates with evidence. O(n^2) per item."""
    # ponytail: all-pairs per item; switch to MinHash/LSH when an item has more than ~5,000 submissions
    by_item = {}
    for sid, item, ans, ts in rows:
        by_item.setdefault(item, []).append((sid, shingles(ans), ts))
    pairs = []
    for item, sess in by_item.items():
        for i in range(len(sess)):
            for j in range(i + 1, len(sess)):
                a, b = sess[i][1], sess[j][1]
                sim = len(a & b) / max(1, len(a | b))
                if sim >= threshold:
                    pairs.append({"a": sess[i][0], "b": sess[j][0], "item_id": item, "similarity": round(sim, 3),
                                  "minutes_apart": round(abs(sess[i][2] - sess[j][2]) / 60, 1),
                                  "evidence": f"answers to the same question overlap strongly (similarity {sim:.2f})"})
    return pairs


def pair_similarities(rows):
    by_item, out = {}, []
    for sid, item, ans, ts, lab in rows:
        by_item.setdefault(item, []).append((lab, shingles(ans)))
    for sess in by_item.values():
        for i in range(len(sess)):
            for j in range(i + 1, len(sess)):
                a, b = sess[i][1], sess[j][1]
                same_ring = sess[i][0] == sess[j][0] and sess[i][0] != "honest"
                both_honest = sess[i][0] == "honest" and sess[j][0] == "honest"
                out.append((len(a & b) / max(1, len(a | b)), same_ring, both_honest))
    return out


HARVEST_RULE = {"min_sessions": 6, "min_empty_share": 0.5, "max_median_s": 180}


def harvesting_flags(accounts):
    r = HARVEST_RULE
    return [a for a in accounts if a[1] >= r["min_sessions"] and a[2] >= r["min_empty_share"] and a[3] <= r["max_median_s"]]
