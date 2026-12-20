"""Synthetic candidate cohorts sent through the same ingest path as real sessions.

Every event is marked synthetic=True in storage. Each synthetic subject gets a consent record with basis
"synthetic generator", so the consent check is the same code path for real and synthetic subjects.
"""
import numpy as np

from twin import irt
from twin.schema import SCHEMA_VERSION


def ingest_cohort(twin, tenant_id, assessment_id, a, d, n, seed, beta=None, alpha=None, prefix="syn"):
    """Simulate n candidates with known parameters on the latest assessment version and ingest their
    responses. Returns the simulation (true abilities etc.) for checking."""
    w = twin.store.world_get(tenant_id, "assessment", assessment_id)
    items = w["content"]["items"]
    sim = irt.simulate(a, d, n, seed, beta=beta, alpha=alpha)
    for i in range(n):
        subject = f"{prefix}-{seed}-{i}"
        twin.store.set_consent(tenant_id, subject, "session", True, "synthetic generator")
        for j, item in enumerate(items):
            payload = {"subject_ref": subject, "assessment_id": assessment_id, "assessment_version": w["version"],
                       "item_id": item["item_id"], "correct": int(sim["Y"][i, j])}
            if "T" in sim:
                payload["time_s"] = round(float(sim["T"][i, j]), 3)
            twin.ingest(tenant_id, None, event={
                "event_id": f"{subject}-{item['item_id']}", "tenant_id": tenant_id, "family": "session",
                "type": "response", "schema_version": SCHEMA_VERSION, "ts": 0.0, "payload": payload,
                "synthetic": True})
    return sim


def true_scorecard(a, d, beta=None, alpha=None, tau_sd=0.3, seed=0, m=20000):
    """Ground truth for a synthetic cohort, to compare with the twin's predictions."""
    a, d = np.asarray(a), np.asarray(d)
    out = {"difficulty": float(irt.expected_p_correct(a, a * d).mean()),
           "reliability": irt.marginal_reliability(a, a * d, np.random.default_rng(seed), m=m)}
    if beta is not None:
        out["time_to_complete"] = float(irt.expected_time(np.asarray(beta), np.asarray(alpha), tau_sd ** 2).sum())
    return out
