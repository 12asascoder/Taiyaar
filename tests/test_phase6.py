"""Phase 6 tests: gaze module rules (shadow mode), exposure model, funnel and causal estimators."""
import unittest

import numpy as np

from twin import exposure, funnel, gaze, trust

CAL = gaze.calibrate([(0, 0), (10, 5)], [(1, 0), (10, 6)])


def stream(seconds, episodes=(), conf=0.95, hz=5):
    """Synthetic gaze: on-screen, with downward episodes given as (start_s, length_s)."""
    frames = []
    for i in range(int(seconds * hz)):
        t = i / hz
        down = any(a <= t < a + n for a, n in episodes)
        frames.append({"t": t, "yaw": 2.0, "pitch": -30.0 if down else 0.0, "conf": conf})
    return frames


class GazeRuleTests(unittest.TestCase):
    def test_single_glances_never_flag(self):
        r = gaze.assess(stream(900, [(t, 1.5) for t in range(10, 890, 20)]), CAL, consent=True)
        self.assertEqual((r["status"], r["flag"]), ("ok", False))

    def test_one_long_look_does_not_flag(self):
        self.assertFalse(gaze.assess(stream(900, [(100, 20)]), CAL, True)["flag"])

    def test_sustained_pattern_flags_with_required_wording(self):
        r = gaze.assess(stream(900, [(60, 5), (160, 6), (260, 4), (360, 5)]), CAL, True)
        self.assertTrue(r["flag"])
        self.assertIn("repeated downward off-screen gaze", r["evidence"][0])
        self.assertFalse(any("phone" in e for e in r["evidence"]))
        trust.check_wording(str(r))

    def test_phone_only_when_visible(self):
        r = gaze.assess(stream(60), CAL, True, phone_frames=[{"t": 10, "phone_visible": False}])
        self.assertFalse(r["flag"])
        r = gaze.assess(stream(60), CAL, True, phone_frames=[{"t": 10, "phone_visible": True}])
        self.assertTrue(r["flag"])
        self.assertTrue(r["evidence"][0].startswith("phone detected"))

    def test_poor_quality_or_calibration_means_unavailable_and_no_flag(self):
        many = [(60, 5), (160, 6), (260, 4), (360, 5)]
        bad_cal = gaze.calibrate([(0, 0)], [(12, 0)])
        for r in (gaze.assess(stream(900, many), bad_cal, True), gaze.assess(stream(900, many, conf=0.3), CAL, True),
                  gaze.assess(stream(900, many), None, True), gaze.assess(stream(900, many), CAL, consent=False)):
            self.assertEqual((r["status"], r["flag"]), ("gaze_unavailable", False))

    def test_exemption_disables_rules(self):
        r = gaze.assess(stream(900, [(60, 5), (160, 6), (260, 4), (360, 5)]), CAL, True,
                        accommodations=["looks_at_keyboard_to_type"])
        self.assertEqual((r["status"], r["flag"]), ("exempt", False))

    def test_module_failure_never_raises(self):
        r = gaze.assess([{"t": 0}], CAL, True)            # malformed frame
        self.assertEqual((r["status"], r["flag"]), ("gaze_unavailable", False))

    def test_always_shadow_and_never_an_action(self):
        r = gaze.assess(stream(900, [(60, 5), (160, 6), (260, 4), (360, 5)]), CAL, True)
        self.assertTrue(r["shadow"])
        for word in ("stop", "fail", "reject", "terminate"):
            self.assertNotIn(word, " ".join(r["evidence"]).lower())


class ExposureTests(unittest.TestCase):
    def test_fit_recovers_and_proposes_rotation(self):
        x, ev = exposure.simulate(2000, 1.5, 2000, seed=1)
        f = exposure.weibull_fit_ci(x, ev, n_boot=100)
        self.assertAlmostEqual(f["shape"], 1.5, delta=0.15)
        self.assertAlmostEqual(f["scale"], 2000, delta=150)
        props = exposure.rotation_proposals(f, {"old": 2500, "new": 10}, planned=500)
        self.assertEqual([p["item_id"] for p in props], ["old"])
        self.assertIn("a person decides", props[0]["reason"])

    def test_kaplan_meier_agrees_with_weibull(self):
        x, ev = exposure.simulate(3000, 1.5, 2000, seed=2)
        t, s = exposure.kaplan_meier(x, ev)
        f = exposure.weibull_fit(x, ev)
        i = np.searchsorted(t, 1500)
        self.assertAlmostEqual(s[i], np.exp(-(t[i] / f["scale"]) ** f["shape"]), delta=0.03)

    def test_no_events_is_an_error_not_a_guess(self):
        with self.assertRaises(ValueError):
            exposure.weibull_fit([1, 2, 3], [0, 0, 0])


class FunnelCausalTests(unittest.TestCase):
    def test_ipw_removes_confounding(self):
        X, t, y = funnel.simulate_observational(5000, 0.5, seed=3)
        self.assertGreater(y[t == 1].mean() - y[t == 0].mean(), 0.8)
        a = funnel.ate(X, t, y, "ipw", n_boot=100)
        self.assertLess(a["ci_low"], 0.5)
        self.assertGreater(a["ci_high"], 0.5)

    def test_funnel_screen_flags_disparity_for_review_only(self):
        r = funnel.simulate_funnel(4000, 0.5, 0.8, group_shift=-0.5, reps=50)
        self.assertEqual(r["four_fifths_screen"], "flag for review")
        self.assertLessEqual(r["pass"]["ci_low"], r["pass"]["value"])
