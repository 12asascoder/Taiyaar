"""Phase 2 tests (item model, synthetic candidates, calibration, fast tier). All data here is synthetic.
The full 50-replication recovery gate is studies/phase2_recovery.py (about 3 minutes)."""
import time
import unittest

import numpy as np

from twin import irt, psychometrics, synthetic
from twin.gateway import Twin
from twin.schema import SCHEMA_VERSION
from twin.store import Store

RNG = np.random.default_rng(11)
J = 10
A_TRUE = np.exp(RNG.normal(0, 0.3, J))
D_TRUE = RNG.normal(0, 1, J)
BETA, ALPHA = RNG.normal(4, 0.5, J), RNG.uniform(1.5, 3, J)


class ItemModelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sim = irt.simulate(A_TRUE, D_TRUE, 1000, seed=5, beta=BETA, alpha=ALPHA)
        cls.post, cls.diag, cls.ok = irt.fit_2pl_converged(cls.sim["Y"], seed=1)

    def test_converges_and_recovers(self):
        self.assertTrue(self.ok, self.diag)
        d_hat = (irt.pooled(self.post["b"]) / irt.pooled(self.post["a"])).mean(0)
        self.assertGreater(np.corrcoef(d_hat, D_TRUE)[0, 1], 0.95)
        self.assertLess(np.sqrt(((d_hat - D_TRUE) ** 2).mean()), 0.25)

    def test_same_seed_same_draws(self):
        p1 = irt.fit_2pl(self.sim["Y"][:200], n_iter=200, burn=100, seed=3)
        p2 = irt.fit_2pl(self.sim["Y"][:200], n_iter=200, burn=100, seed=3)
        self.assertTrue(np.array_equal(p1["a"], p2["a"]))

    def test_missing_responses_allowed(self):
        Y = self.sim["Y"][:300].copy()
        Y[np.random.default_rng(0).random(Y.shape) < 0.2] = np.nan
        post = irt.fit_2pl(Y, n_iter=300, burn=100, seed=0)
        self.assertTrue(np.isfinite(post["a"]).all())

    def test_timing_model_recovers(self):
        rt = irt.fit_rt(np.log(self.sim["T"]), seed=0)
        self.assertLess(np.sqrt(((irt.pooled(rt["beta"]).mean(0) - BETA) ** 2).mean()), 0.05)

    def test_expected_p_correct_closed_form(self):
        theta = np.random.default_rng(0).standard_normal(400000)
        mc = irt.ndtr(1.3 * theta - 0.4).mean()
        self.assertAlmostEqual(float(irt.expected_p_correct(np.array(1.3), np.array(0.4))), mc, places=2)

    def test_reliability_grows_with_length(self):
        r = [irt.marginal_reliability(np.ones(k), np.zeros(k), np.random.default_rng(0), m=4000) for k in (1, 5, 40)]
        self.assertTrue(r[0] < r[1] < r[2] < 1)

    def test_model_checks(self):
        ppc = irt.ppc(self.post, self.sim["Y"])
        self.assertTrue(all(0.05 <= v <= 0.95 for v in ppc.values()), ppc)
        test = irt.simulate(A_TRUE, D_TRUE, 300, seed=99)["Y"]
        bt = irt.heldout_backtest(self.post, self.sim["Y"], test)
        self.assertGreater(bt["ci_low"], 0)           # beats the independent-items baseline

    def test_ppc_flags_misfit(self):
        """Two independent abilities: a one-dimensional model should under-predict sum-score variance."""
        rng = np.random.default_rng(4)
        th = rng.standard_normal((800, 2))
        Y = (rng.random((800, 10)) < irt.ndtr(np.where(np.arange(10) < 5, 2 * th[:, :1], 2 * th[:, 1:]))).astype(float)
        post = irt.fit_2pl(Y, n_iter=1000, burn=400, seed=0)
        self.assertLess(irt.ppc(post, Y)["ppp_sum_score_variance"], 0.05)


def _twin_with_assessment():
    s = Store()
    s.add_tenant("t1", "x" * 64, "refhost")
    t = Twin(s)
    t.ingest("t1", {"event_id": "d1", "ts": 1, "kind": "draft_saved", "assessment": {
        "id": "a1", "title": "A", "config": {}, "questions": [
            {"qid": f"q{j}", "topic": "t", "text": f"question {j}", "key": f"k{j}", "time_limit": 60}
            for j in range(J)]}})
    return s, t


class CalibrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.s, cls.t = _twin_with_assessment()
        synthetic.ingest_cohort(cls.t, "t1", "a1", A_TRUE, D_TRUE, 400, seed=7, beta=BETA, alpha=ALPHA)
        cls.cal = cls.t.calibrate("t1", "a1", include_synthetic=True, min_persons=320)

    def test_real_only_by_default(self):
        s, t = _twin_with_assessment()
        synthetic.ingest_cohort(t, "t1", "a1", A_TRUE, D_TRUE, 50, seed=1)
        r = t.calibrate("t1", "a1")
        self.assertEqual((r["status"], r["n_persons"]), ("insufficient_data", 0))

    def test_below_minimum_is_insufficient(self):
        self.assertEqual(psychometrics.MIN_PERSONS, 1000)
        s, t = _twin_with_assessment()
        synthetic.ingest_cohort(t, "t1", "a1", A_TRUE, D_TRUE, 50, seed=1)
        r = t.calibrate("t1", "a1", include_synthetic=True)
        self.assertEqual(r["status"], "insufficient_data")
        self.assertEqual(t.scorecard("t1", "a1")["scores"]["reliability"]["status"], "insufficient_evidence")

    def test_calibration_feeds_scorecard_with_intervals_and_label(self):
        self.assertEqual(self.cal["status"], "ok", self.cal)
        self.assertEqual(self.cal["n_synthetic_responses"], 400 * J)
        self.assertGreater(self.cal["backtest"]["ci_low"], 0)
        sc = self.t.scorecard("t1", "a1")
        self.assertIn("SYNTHETIC", sc["note"])
        truth = synthetic.true_scorecard(A_TRUE, D_TRUE, BETA, ALPHA)
        for name in ("difficulty", "reliability", "time_to_complete"):
            s = sc["scores"][name]
            self.assertEqual(s["status"], "ok")
            self.assertLessEqual(s["ci_low"], s["value"])
            self.assertLessEqual(s["value"], s["ci_high"])
            # one replication: truth should be near the interval (coverage is tested in the study)
            width = s["ci_high"] - s["ci_low"]
            self.assertLess(abs(s["value"] - truth[name]), 2 * width + 1e-9, (name, s, truth[name]))
        self.assertEqual(len(sc["items"]), J)

    def test_edited_item_makes_prediction_insufficient(self):
        s, t = _twin_with_assessment()
        cal = s.world_get("t1", "calibration", "a1") or None
        self.assertIsNone(cal)
        w = self.s.world_get("t1", "assessment", "a1")["content"]
        edited = {**w, "items": [{**w["items"][0], "prompt": "changed"}] + w["items"][1:]}
        c = self.s.world_get("t1", "calibration", "a1")["content"]
        scores, items, _ = psychometrics.predict(edited, c, seed=0)
        self.assertIn("1 of 10 items are new or edited", scores["difficulty"]["reason"])

    def test_scorecard_regenerates_exactly(self):
        sc = self.t.scorecard("t1", "a1")
        self.assertEqual(self.t.regenerate("t1", sc), sc)

    def test_fast_tier_latency(self):
        w = self.s.world_get("t1", "assessment", "a1")
        cal = self.s.world_get("t1", "calibration", "a1")
        t0 = time.perf_counter()
        self.t._fast("a1", w, cal)
        self.assertLess(time.perf_counter() - t0, 5.0)        # N-01

    def test_response_without_consent_dropped(self):
        r = self.t.ingest("t1", None, event={
            "event_id": "x1", "tenant_id": "t1", "family": "session", "type": "response",
            "schema_version": SCHEMA_VERSION, "ts": 0.0, "synthetic": False,
            "payload": {"subject_ref": "real-1", "assessment_id": "a1", "assessment_version": 1,
                        "item_id": "q0", "correct": 1}})
        self.assertEqual(r["status"], "dropped")

    def test_calibration_is_audited_and_costed(self):
        actions = [r for r in self.s.audit_records("t1") if r["action"] == "calibration.completed"]
        self.assertTrue(actions)
        self.assertTrue(any(r[0] == "calibration" and r[1] == "deep" for r in self.s.runs("t1")))


if __name__ == "__main__":
    unittest.main()
