import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from studies.redteam_eval import evaluate  # noqa: E402


class RedTeamEval(unittest.TestCase):
    def test_rates_per_condition_and_missing_sessions(self):
        done = [{"type": "submitted"}]
        rows = [{"participant": "p1", "session_id": "a", "condition": "honest"},
                {"participant": "p1", "session_id": "b", "condition": "cheat"},
                {"participant": "p2", "session_id": "gone", "condition": "cheat"}]
        r = evaluate(rows, {"a": done, "b": done + [{"type": "x"}]}, lambda ev: len(ev) / 2, 0.9)
        self.assertEqual(r["conditions"]["honest"]["flagged"], 0)
        self.assertEqual((r["conditions"]["cheat"]["flagged"], r["conditions"]["cheat"]["sessions"]), (1, 1))
        self.assertEqual(r["missing_or_unsubmitted"], ["gone"])


if __name__ == "__main__":
    unittest.main()
