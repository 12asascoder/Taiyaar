"""Phase 5 trust layer: Integrity Score, release gates, fairness limits and wording guard.

Integrity Score = coverage, recall per attack class with intervals, FPR overall and by subgroup, residual risk and
date of last test. A single headline number is shown only when every gate passes. Synthetic-only evidence never
passes the evidence gate, so today there is no headline (by design, not by omission).
"""
import datetime as dt
import re

# Threat catalog weights (docs/phase0/03_threat_catalog.md): H=3, M=2, L=1; placeholder analyst estimates.
CATALOG = {"TC-01": 3, "TC-02": 3, "TC-03": 3, "TC-05": 3, "TC-06": 2, "TC-07": 2, "TC-11": 3, "TC-12": 3,
           "TC-13": 3, "TC-14": 2, "TC-15": 2, "TC-16": 2}
DEFERRED = {"TC-04", "TC-08", "TC-09", "TC-10"}           # media and identity attacks, deferred by the brief
TC11_VARIANTS = ("TC-02/retype", "TC-05/heavy_edit", "TC-12/humanised")

GATES = {
    "min_recall_lower": 0.5,        # each tested class: lower 95% bound of recall
    "max_fpr_upper": 0.02,          # overall FPR: upper 95% bound
    "max_subgroup_fpr_ratio": 1.5,  # each subgroup FPR / overall FPR (point estimates)
    "max_test_age_days": 90,
    "evidence": "consented human red-team or real reviewed sessions",
}

BANNED = [r"cheat[\s-]*proof", r"\bcaught cheating", r"\bis a cheater", r"\bguarantee", r"\bundetectable", r"\bimpossible to cheat",
          r"\bemotion", r"\bpersonality", r"\bauto[\s-]*reject"]


def check_wording(text):
    """Raise if outward text makes a claim the project forbids."""
    for pat in BANNED:
        if re.search(pat, text, re.I):
            raise ValueError(f"forbidden wording: {pat}")
    return text


def _ci(r):
    return {"value": r["value"], "ci_low": r["ci_low"], "ci_high": r["ci_high"], "n": r["n"]}


def integrity_score(release, evidence_kind="synthetic", today=None):
    """release: models/integrity_release.json (holdout report of the released detector)."""
    h = release["holdout"]
    today = today or dt.date.today()
    tested = dict(h["recall"])
    v = h["recall_by_variant"]
    if all(k in v for k in TC11_VARIANTS):            # TC-11 is measured on its holdout-only variants
        k = sum(v[x]["k"] for x in TC11_VARIANTS)
        n = sum(v[x]["n"] for x in TC11_VARIANTS)
        from twin.stats import wilson
        lo, hi = wilson(k, n)
        tested["TC-11"] = {"value": k / n, "ci_low": lo, "ci_high": hi, "k": k, "n": n}
    w_all = sum(CATALOG.values())
    coverage = sum(CATALOG[c] for c in tested if c in CATALOG) / w_all
    residual = (sum(CATALOG[c] * (1 - tested[c]["ci_low"]) for c in tested if c in CATALOG)
                + sum(w for c, w in CATALOG.items() if c not in tested)) / w_all
    overall = h["fpr"]
    tested_at = dt.date.fromisoformat(release["tested_at"][:10])
    gates = {
        "recall": {c: tested[c]["ci_low"] >= GATES["min_recall_lower"] for c in tested},
        "fpr": overall["ci_high"] <= GATES["max_fpr_upper"],
        "subgroup_fpr": {g: (s["value"] / overall["value"] if overall["value"] else 0) <= GATES["max_subgroup_fpr_ratio"]
                         for g, s in h["fpr_by_subgroup"].items()},
        "recent": (today - tested_at).days <= GATES["max_test_age_days"],
        "evidence": evidence_kind == "human_red_team",
    }
    failing = [k for k, g in gates.items() if not (all(g.values()) if isinstance(g, dict) else g)]
    out = {
        "coverage": coverage, "coverage_note": "weighted share of non-deferred threat classes tested",
        "recall": {c: _ci(r) for c, r in tested.items()},
        "fpr": _ci(overall), "fpr_by_subgroup": {g: _ci(s) for g, s in h["fpr_by_subgroup"].items()},
        "residual_risk": residual,
        "residual_risk_note": "weighted share of threat risk not covered, using the lower recall bound; "
                              "untested classes count in full",
        "last_tested": release["tested_at"], "evidence_kind": evidence_kind,
        "not_tested": sorted(set(CATALOG) - set(tested)), "deferred": sorted(DEFERRED),
        "gates": gates, "failing_gates": failing,
        "headline": round(100 * (1 - residual)) if not failing else None,
        "limitation": release.get("limitation", ""),
    }
    if failing:
        out["headline_withheld"] = "no headline number: gates not met (" + ", ".join(failing) + ")"
    return out


def detector_release_allowed(score):
    """A detector may run in production (even in review-only mode) only if fairness and FPR gates pass."""
    g = score["gates"]
    reasons = []
    if not all(g["subgroup_fpr"].values()):
        bad = [k for k, ok in g["subgroup_fpr"].items() if not ok]
        reasons.append(f"subgroup false-positive limit exceeded: {', '.join(bad)}")
    if not g["fpr"]:
        reasons.append("overall false-positive rate above limit")
    return {"allowed": not reasons, "reasons": reasons}
