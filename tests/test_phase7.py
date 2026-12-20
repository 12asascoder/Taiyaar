"""Phase 7 tests: Dwarpal signals, AI-text/voice model plumbing, face anomaly tier, wording, release state."""
import unittest

import numpy as np
import torch

from twin import dwarpal as D, dwarpal_models as M, face as F
from twin.trust import check_wording

SR = 16000


def voice(f0, seconds, seed, formant=1.0):
    """Harmonic 'voice' with syllable-like on/off envelope; formant scales the spectral tilt."""
    rng = np.random.default_rng(seed)
    t = np.arange(int(seconds * SR)) / SR
    f = f0 * (1 + 0.05 * np.sin(2 * np.pi * 3 * t))
    ph = 2 * np.pi * np.cumsum(f) / SR
    x = sum(np.sin(k * ph) / k ** formant for k in range(1, 12))
    env = (np.sin(2 * np.pi * 4 * t) > -0.3).astype(float)
    return (0.3 * x * env + 0.003 * rng.standard_normal(len(t))).astype(np.float32)


class DwarpalTests(unittest.TestCase):
    def test_review_never_raises_and_is_shadow(self):
        for bad in ([], [(np.zeros(10, np.float32), 0.0)], [(None, 1.0)], "x"):
            r = D.review(bad)
            self.assertFalse(r["flag"])
            self.assertTrue(r["shadow"])
            self.assertIn("a person decides", r["note"])

    def test_exemption(self):
        self.assertEqual(D.review([(voice(120, 3, 0), 1.0)] * 5, ["speech_or_hearing_accommodation"])["status"], "exempt")

    def test_loudspeaker_lowers_band_ratio(self):
        from studies.phase7_dwarpal import speaker_filter
        x = voice(120, 4, 1)
        y = speaker_filter(x)
        # mechanism only; the threshold itself is validated on real speech in studies/phase7_dwarpal.py
        self.assertLess(D.band_ratio(y), D.band_ratio(x) / 3)

    def test_second_voice_score_orders(self):
        one = np.concatenate([voice(120, 4, 2), voice(120, 4, 3)])
        two = np.concatenate([voice(120, 4, 2), voice(240, 4, 3, formant=2.5)])
        self.assertGreater(D.second_voice_score(two), D.second_voice_score(one))
        self.assertIsNone(D.second_voice_score(np.zeros(SR, np.float32)))

    def test_evidence_wording(self):
        quiet = np.zeros(int(9 * SR), np.float32)
        r = D.review([(np.concatenate([quiet, voice(120, 5, k)]), 1.0) for k in range(5)])
        for line in r["evidence"]:
            check_wording(line)                      # raises on forbidden wording


class ModelPlumbingTests(unittest.TestCase):
    def test_text_model_learns_style(self):
        a = ["Certainly! Here is a clear overview of the topic. In summary, it depends." for _ in range(60)]
        h = ["idk tbh, i tried it once and it kinda worked lol" for _ in range(60)]
        f = M.text_features(a + h)
        m = M.train_text(f, np.array([1] * 60 + [0] * 60), epochs=3)
        s = M.predict_text(m, M.text_features(["Certainly! In summary, here is an overview.", "lol idk i tried it"]))
        self.assertGreater(s[0], s[1])

    def test_eer(self):
        e, _ = M.eer(np.array([0.1, 0.2, 0.8, 0.9]), np.array([0, 0, 1, 1]))
        self.assertEqual(e, 0.0)
        e, _ = M.eer(np.array([0.9, 0.8, 0.2, 0.1]), np.array([0, 0, 1, 1]))
        self.assertEqual(e, 1.0)

    def test_voice_cnn_shapes(self):
        x = M.logmel(voice(120, 2, 4))
        self.assertEqual(x.ndim, 2)
        self.assertEqual(M.predict_voice(M.VoiceCNN().eval(), x[None].astype(np.float32)).shape, (1,))


class FaceTests(unittest.TestCase):
    def test_models_have_no_emotion_head(self):
        torch.manual_seed(0)
        self.assertEqual(F.GazeNet()(torch.zeros(2, 1, 64, 64)).shape, (2, 5))     # gaze 2 + head pose 3
        self.assertEqual(F.LandmarkNet()(torch.zeros(2, 1, 72, 128)).shape, (2, 12))
        src = open(F.__file__).read().split('"""', 2)[2].lower()     # code after the module docstring
        for word in ("happy", "angry", "fear", "valence", "arousal", "personality"):
            self.assertNotIn(word, src)

    def test_anomaly_tier(self):
        rng = np.random.default_rng(0)
        calib = rng.normal(0, 1, (200, 64))
        tier = F.AnomalyTier(calib)
        normal = tier.score(rng.normal(0, 1, (500, 64)))
        odd = tier.score(rng.normal(3, 1, (50, 64)))
        self.assertGreater(np.median(odd), np.quantile(normal, 0.99))

    def test_describe_wording(self):
        for line in F.describe((40, -30), 50, 99, 10):
            check_wording(line)                      # raises on forbidden wording
        self.assertEqual(F.describe((0, 0), 0, 1, 10), [])

    def test_crop(self):
        frame = np.random.default_rng(0).integers(0, 255, (72, 128), dtype=np.uint8)
        lm = np.array([.4, .4, .45, .4, .55, .4, .6, .4, .45, .6, .55, .6])
        self.assertEqual(F.crop_from_landmarks(frame, lm).shape, (64, 64))


if __name__ == "__main__":
    unittest.main()
