import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "studies"))
import face_retrain as fr  # noqa: E402

OK = {"id": "D-OK", "licence": "Ours", "allowed_uses": ["train"], "commercial_use": True, "contains_personal_data": True}


class FaceRetrainTests(unittest.TestCase):
    def test_gate_refuses_unlisted_noncommercial_and_unconsented_data(self):
        self.assertTrue(fr.refusals({"dataset": "nope"}, {}))
        nc = dict(OK, licence="CC BY-NC-SA 4.0")
        self.assertIn("licence is non-commercial or unverified", fr.refusals({"dataset": "D-OK"}, {"D-OK": nc}))
        self.assertIn("no consent record that allows training", fr.refusals({"dataset": "D-OK"}, {"D-OK": OK}))
        real = json.loads((Path(__file__).parent.parent / "data/registry.json").read_text())["datasets"]
        for d in real:  # nothing in today's registry is cleared for commercial face training
            self.assertTrue(fr.refusals({"dataset": d["id"]}, {d["id"]: d}), d["id"])

    def test_pipeline_runs_on_cleared_data(self):
        # simulated noise, only to show the pipeline runs; it says nothing about model quality
        with tempfile.TemporaryDirectory() as tmp:
            t, rng = Path(tmp), np.random.default_rng(0)
            np.savez(t / "d.npz", full=rng.integers(0, 255, (8, 72, 128), np.uint8), lm=rng.random((8, 12)),
                     crop=rng.integers(0, 255, (8, 64, 64), np.uint8), gaze=rng.random((8, 2)), headpose=rng.random((8, 3)))
            (t / "consent.json").write_text(json.dumps({"training": True}))
            (t / "reg.json").write_text(json.dumps({"datasets": [OK]}))
            (t / "m.json").write_text(json.dumps({"sources": [{"dataset": "D-OK", "npz": str(t / "d.npz"), "consent": str(t / "consent.json")}]}))
            fr.main([str(t / "m.json"), "--epochs", "1", "--out", tmp, "--registry", str(t / "reg.json")])
            self.assertTrue((t / "face_gaze_commercial.pt").is_file())


if __name__ == "__main__":
    unittest.main()
