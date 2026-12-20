"""Phase 4 tests: own tokenizer, KN baseline, model from random init, sandboxed execution."""
import os
import sys
import unittest

import numpy as np
import torch

from twin import lm

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "studies"))
import phase4_lm  # noqa: E402

TEXT = "def add(a, b):\n    return a + b\n\n\nclass Point:\n    x = 1\n" * 20


class LMTests(unittest.TestCase):
    def test_bpe_roundtrip_and_compression(self):
        b = lm.BPE.train(TEXT, 400)
        ids = b.encode(TEXT)
        self.assertEqual(b.decode(ids), TEXT)
        self.assertGreater(len(TEXT) / len(ids), 1.5)   # T1 (>= 3 on held-out code) is measured in the study
        self.assertEqual(b.decode(b.encode("unseen ünïcode")), "unseen ünïcode")

    def test_kn5_is_a_distribution(self):
        b = lm.BPE.train(TEXT, 300)
        kn = lm.KN5(np.array(b.encode(TEXT)), b.vocab_size)
        for ctx in ([1, 2, 3, 4], b.encode(TEXT)[:4]):
            tot = sum(np.exp(kn.logprob(np.array(ctx + [w])))[0] for w in range(b.vocab_size))
            self.assertAlmostEqual(tot, 1.0, places=6)

    def test_model_starts_random_and_is_causal(self):
        torch.manual_seed(0)
        m = lm.GPT(300, d=32, layers=1, heads=2, ctx=16).eval()
        x = torch.randint(0, 300, (1, 10))
        y = x.clone()
        y[0, 7] = (y[0, 7] + 1) % 300
        self.assertTrue(torch.allclose(m(x)[0, :7], m(y)[0, :7], atol=1e-5))

    def test_sandbox_blocks_network_and_runs_code(self):
        self.assertTrue(phase4_lm.run_sandboxed("assert 1 + 1 == 2"))
        self.assertFalse(phase4_lm.run_sandboxed("import socket\nsocket.create_connection(('1.1.1.1', 80), timeout=3)"))
        self.assertFalse(phase4_lm.run_sandboxed("while True: pass", timeout=1))
