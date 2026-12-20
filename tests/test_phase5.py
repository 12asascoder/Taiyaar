"""Phase 5 tests: Integrity Score, release gates, wording guard, publish thresholds, appeals and erasure."""
import datetime as dt
import json
import unittest
from pathlib import Path

from twin import adversary as A, trust
from twin.gateway import Twin, load_release
from twin.schema import SCHEMA_VERSION
from twin.store import Store


def fake_release(fpr_sub=None, tested_at="2026-12-17", recall_lo=0.9):
    r = lambda v, lo, hi, n=1000: {"value": v, "ci_low": lo, "ci_high": hi, "k": int(v * n), "n": n}
    sub = fpr_sub or {"a": 0.010, "b": 0.011}
    return {"tested_at": tested_at, "model_sha256": "x", "threshold": 0.5, "limitation": "L",
            "holdout": {"recall": {c: r(0.95, recall_lo, 0.99) for c in ("TC-02", "TC-05", "TC-12")},
                        "recall_by_variant": {v: r(0.9, 0.85, 0.95) for v in trust.TC11_VARIANTS},
                        "fpr": r(0.01, 0.008, 0.012),
                        "fpr_by_subgroup": {g: r(v, v * 0.7, v * 1.3) for g, v in sub.items()}}}


class IntegrityScoreTests(unittest.TestCase):
    TODAY = dt.date(2026, 12, 19)

    def test_no_headline_on_synthetic_evidence(self):
        s = trust.integrity_score(fake_release(), "synthetic", self.TODAY)
        self.assertIsNone(s["headline"])
        self.assertEqual(s["failing_gates"], ["evidence"])

    def test_headline_only_when_all_gates_pass(self):
        s = trust.integrity_score(fake_release(), "human_red_team", self.TODAY)
        self.assertIsNotNone(s["headline"])
        self.assertEqual(s["headline"], round(100 * (1 - s["residual_risk"])))

    def test_each_gate_can_withhold(self):
        cases = [fake_release(fpr_sub={"a": 0.01, "b": 0.02}), fake_release(tested_at="2026-01-01"),
                 fake_release(recall_lo=0.3)]
        for rel, gate in zip(cases, ("subgroup_fpr", "recent", "recall")):
            s = trust.integrity_score(rel, "human_red_team", self.TODAY)
            self.assertIn(gate, s["failing_gates"])
            self.assertIsNone(s["headline"])

    def test_untested_classes_count_as_full_residual_risk(self):
        s = trust.integrity_score(fake_release(), "human_red_team", self.TODAY)
        self.assertLess(s["coverage"], 1)
        self.assertGreater(s["residual_risk"], 1 - s["coverage"] - 1e-9)
        self.assertIn("TC-13", s["not_tested"])

    def test_fairness_limit_blocks_detector_release(self):
        s = trust.integrity_score(fake_release(fpr_sub={"a": 0.01, "fast": 0.03}), "synthetic", self.TODAY)
        self.assertFalse(trust.detector_release_allowed(s)["allowed"])

    def test_real_release_gate_matches_its_subgroup_ratios(self):
        rel = load_release()
        if not rel:
            self.skipTest("run studies/phase3_detectors.py first")
        s = trust.integrity_score(rel)
        h = rel["holdout"]
        worst = max(v["value"] for v in h["fpr_by_subgroup"].values()) / h["fpr"]["value"]
        self.assertEqual(trust.detector_release_allowed(s)["allowed"],
                         worst <= trust.GATES["max_subgroup_fpr_ratio"] and h["fpr"]["ci_high"] <= trust.GATES["max_fpr_upper"])


class WordingTests(unittest.TestCase):
    def test_banned_phrases(self):
        for t in ("This test is cheat-proof", "cheatproof", "candidate is a cheater", "We guarantee", "emotion score", "auto-reject"):
            with self.assertRaises(ValueError):
                trust.check_wording(t)
        trust.check_wording("repeated downward off-screen gaze")

    def test_scorecard_and_panel_text_pass_guard(self):
        from host.refhost import render_panel
        store = Store()
        store.add_tenant("t", "s", "refhost")
        twin = Twin(store)
        a = {"assessment_id": "a1", "title": "T", "settings": {},
             "items": [{"item_id": "q1", "topic": "x", "prompt": "p", "answer_key": "k", "time_limit_s": 60}]}
        twin._observe("t", a)
        sc = twin.scorecard("t", "a1")
        trust.check_wording(json.dumps(sc))
        trust.check_wording(render_panel(sc, [], "a1"))
        for name in ("integrity", "fairness"):
            self.assertIn(sc["scores"][name]["status"], ("insufficient_evidence",))


class GateTests(unittest.TestCase):
    def _twin_with_reliability(self, lo, hi, thresholds=None):
        store = Store()
        store.add_tenant("t", "s", "refhost")
        twin = Twin(store)
        twin._observe("t", {"assessment_id": "a1", "title": "T", "settings": {"gate_thresholds": thresholds or {}},
                            "items": [{"item_id": "q1", "topic": "x", "prompt": "p", "answer_key": "k",
                                       "time_limit_s": 60}]})
        real = twin.fast_tier

        def patched(*a, **k):
            sc = real(*a, **k)
            sc["scores"]["reliability"] = {"value": (lo + hi) / 2, "ci_low": lo, "ci_high": hi, "status": "ok"}
            return sc
        twin.fast_tier = patched
        return twin

    def test_block_warn_thresholds(self):
        self.assertEqual(self._twin_with_reliability(0.2, 0.4).gate("t", "a1", 1)["decision"], "block")
        g = self._twin_with_reliability(0.6, 0.8).gate("t", "a1", 1)
        self.assertEqual(g["decision"], "warn")
        self.assertTrue(any("reliability" in r for r in g["reasons"]))
        g = self._twin_with_reliability(0.2, 0.4, {"block_if_reliability_upper_below": 0.3}).gate("t", "a1", 1)
        self.assertEqual(g["decision"], "warn")


class CandidateRightsTests(unittest.TestCase):
    def setUp(self):
        self.store = Store()
        self.store.add_tenant("t", "s", "refhost")
        self.twin = Twin(self.store)
        ev, lab = A.cohort(1, 0.0, seed=2)[0]
        self.subject, self.sid = ev[0]["payload"]["subject_ref"], ev[0]["payload"]["session_id"]
        for fam in ("editor", "focus", "session"):
            self.store.set_consent("t", self.subject, fam, True, "synthetic generator")
        for e in ev:
            self.twin.ingest("t", None, event={**e, "tenant_id": "t"})

    def test_appeal_creates_human_item(self):
        out = self.twin.appeal("t", self.subject, self.sid, "I use a fast keyboard layout.")
        p = self.store.proposals("t", "a-sandbox")[0]
        self.assertEqual((p["proposal_id"], p["kind"], p["status"]), (out["appeal_id"], "appeal", "pending"))
        with self.assertRaises(ValueError):
            self.twin.appeal("t", "someone-else", self.sid, "x")

    def test_erasure_removes_data_keeps_audit_fact(self):
        out = self.twin.erase_subject("t", self.subject, "DPO")
        self.assertGreater(out["events_deleted"], 0)
        self.assertEqual(self.store.q("SELECT COUNT(*) FROM events")[0][0], 0)
        self.assertFalse(self.store.has_consent("t", self.subject, "editor"))
        rec = [r for r in self.store.audit_records("t") if r["action"] == "subject.erased"][0]
        self.assertNotIn(self.subject, json.dumps(rec))
        self.assertTrue(self.store.verify_audit())
