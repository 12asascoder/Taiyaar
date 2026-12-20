"""Phase 3 tests: attack sandbox, features, detectors, metrics and the review path. All data is synthetic."""
import ast
import os
import socket
import unittest
from pathlib import Path

import numpy as np

from twin import adversary as A, integrity as I
from twin.gateway import Twin
from twin.schema import validate
from twin.store import Store

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class SandboxTests(unittest.TestCase):
    def test_attack_module_imports_nothing_networked(self):
        tree = ast.parse(Path(ROOT, "twin/adversary.py").read_text())
        names = {a.name.split(".")[0] for n in ast.walk(tree) if isinstance(n, (ast.Import, ast.ImportFrom))
                 for a in getattr(n, "names", [])} | {n.module.split(".")[0] for n in ast.walk(tree)
                                                     if isinstance(n, ast.ImportFrom) and n.module}
        self.assertFalse(names & {"socket", "urllib", "http", "requests", "httpx", "subprocess", "ssl",
                                  "asyncio", "multiprocessing", "playwright", "selenium"}, names)

    def test_runs_with_network_disabled(self):
        real = socket.socket
        socket.socket = lambda *a, **k: (_ for _ in ()).throw(RuntimeError("network blocked in sandbox"))
        try:
            rows = A.cohort(40, 0.5, seed=9, holdout=True)
        finally:
            socket.socket = real
        self.assertEqual(len(rows), 40)

    def test_events_follow_schema_and_carry_no_labels(self):
        for ev, lab in A.cohort(30, 0.5, seed=3, holdout=True):
            for e in ev:
                validate(e)
                self.assertNotIn("label", e["payload"])
                self.assertNotIn("variant", e["payload"])
            self.assertIn(lab["label"], A.CLASSES)

    def test_training_cohort_has_no_holdout_only_variants(self):
        held = {v for c in A.VARIANTS.values() for v, h in c.items() if h}
        self.assertFalse({l["variant"] for _, l in A.cohort(300, 0.9, seed=4)} & held)


class FeatureTests(unittest.TestCase):
    def test_features_ignore_synthetic_flag(self):
        ev, lab = A.cohort(1, 1.0, seed=5)[0]
        flipped = [{**e, "synthetic": False} for e in ev]
        bank = [A._answer_text(t) for t in lab["item"].leaks]
        np.testing.assert_array_equal(I.features(ev, bank), I.features(flipped, bank))

    def test_no_leak_bank_is_missing_not_zero(self):
        ev, _ = A.cohort(1, 0.0, seed=6)[0]
        self.assertTrue(np.isnan(I.features(ev, None)[I.FEATURES.index("leak_sim")]))

    def test_leak_similarity(self):
        self.assertEqual(I.leak_similarity("a b c d", ["a b c d"]), 1.0)
        self.assertEqual(I.leak_similarity("a b c d", ["e f g h"]), 0.0)


class DetectorTests(unittest.TestCase):
    def test_gbm_learns_and_roundtrips(self):
        rng = np.random.default_rng(0)
        X = rng.normal(size=(2000, 3))
        X[rng.random(2000) < 0.1, 1] = np.nan
        y = ((X[:, 0] > 0.5) | (np.nan_to_num(X[:, 1]) > 1)).astype(float)
        m = I.GBM(n_trees=60).fit(X[:1500], y[:1500])
        s = m.predict(X[1500:])
        self.assertGreater(I.auc(s, y[1500:].astype(int)), 0.97)
        np.testing.assert_allclose(I.GBM.from_json(m.to_json()).predict(X[1500:]), s)

    def test_threshold_respects_fpr(self):
        s = np.random.default_rng(1).random(10000)
        thr = I.threshold_at_fpr(s, 0.01)
        self.assertLessEqual(np.mean(s >= thr), 0.01)

    def test_report_has_intervals_per_class_and_subgroup(self):
        labels = [{"label": l, "variant": "v", "subgroup": g} for l in ("honest", "TC-02") for g in ("x", "y")] * 10
        r = I.report(np.linspace(0, 1, 40), labels, 0.5)
        for v in list(r["recall"].values()) + list(r["fpr_by_subgroup"].values()) + [r["fpr"]]:
            self.assertLessEqual(v["ci_low"], v["value"])
            self.assertLessEqual(v["value"], v["ci_high"])


@unittest.skipUnless(os.path.exists(os.path.join(ROOT, "models/integrity_release.json")),
                     "run studies/phase3_detectors.py first")
class ReviewPathTests(unittest.TestCase):
    def test_flags_become_review_proposals_never_rejections(self):
        store = Store()
        store.add_tenant("t", "s", "refhost")
        twin = Twin(store)
        rows = A.cohort(60, 0.5, seed=21)
        bank = {}
        for ev, lab in rows:
            bank[lab["item"].item_id] = [A._answer_text(t) for t in lab["item"].leaks]
            subj = ev[0]["payload"]["subject_ref"]
            for fam in ("editor", "focus", "session"):
                store.set_consent("t", subj, fam, True, "synthetic generator")
            for e in ev:
                twin.ingest("t", None, event={**e, "tenant_id": "t"})
        store.world_put("t", "leak_bank", "a-sandbox", bank)
        # a detector that fails its release gate runs in shadow mode: no flags shown
        from unittest import mock
        with mock.patch("twin.trust.detector_release_allowed", return_value={"allowed": False, "reasons": ["x"]}):
            shadow = twin.integrity_review("t", "a-sandbox")
        self.assertTrue(shadow["shadow"])
        self.assertEqual((shadow["n_flagged_for_review"], store.proposals("t", "a-sandbox")), (0, []))
        with mock.patch("twin.trust.detector_release_allowed", return_value={"allowed": True, "reasons": []}):
            out = twin.integrity_review("t", "a-sandbox")
        self.assertEqual(out["n_sessions"], 60)
        props = store.proposals("t", "a-sandbox")
        self.assertEqual(len(props), out["n_flagged_for_review"])
        attacks = {l["session_id"] for _, l in rows if l["label"] != "honest"}
        self.assertGreater(len(set(out["flagged"]) & attacks), 0.8 * len(attacks))
        text = str(props).lower()
        for banned in ("reject", "cheat-proof", "cheater", "disqualif", "emotion", "personality"):
            self.assertNotIn(banned, text)
        self.assertTrue(all(p["kind"] == "review_session" for p in props))
        self.assertEqual(len(store.q("SELECT 1 FROM events WHERE tenant_id='t'")), sum(len(e) for e, _ in rows))
