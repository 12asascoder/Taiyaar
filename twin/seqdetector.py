"""Challenger detector: a small temporal transformer over a session's event sequence, randomly initialised and
trained here (rule 1). Reads events through inference_view only."""
import numpy as np
import torch
from torch import nn

from twin.integrity import leak_similarity
from twin.schema import inference_view

TYPES = {"started": 1, "submitted": 2, "blur": 3, "focus": 4, "delete": 5, "key": 6, "paste": 7, "composition": 8}
MAX_LEN = 96
N_CONT = 5


def encode(events, leak_texts=None):
    ev = sorted((inference_view(e) for e in events), key=lambda e: e["ts"])[-MAX_LEN:]
    tok = np.zeros(MAX_LEN, np.int64)
    x = np.zeros((MAX_LEN, N_CONT), np.float32)
    prev = ev[0]["ts"]
    for i, e in enumerate(ev):
        p = e["payload"]
        tok[i] = TYPES[p["via"]] if e["type"] == "insert" else TYPES[e["type"]]
        km = p.get("key_ms_mean")
        x[i] = [np.log1p(p.get("n", 0)), np.log1p(e["ts"] - prev), np.log(km) if km else 0.0,
                p["key_ms_sd"] / km if km else 0.0, 0.0]
        prev = e["ts"]
    answer = next((e["payload"]["answer"] for e in ev if e["type"] == "submitted"), "")
    sim = leak_similarity(answer, leak_texts)
    x[:, 4] = -1.0 if sim != sim else sim          # -1 marks "no leak bank"
    return tok, x


class SeqDetector(nn.Module):
    def __init__(self, d=64, heads=4, layers=2):
        super().__init__()
        self.tok = nn.Embedding(len(TYPES) + 1, d, padding_idx=0)
        self.cont = nn.Linear(N_CONT, d)
        self.pos = nn.Parameter(torch.zeros(MAX_LEN + 1, d))
        self.cls = nn.Parameter(torch.zeros(1, 1, d))
        layer = nn.TransformerEncoderLayer(d, heads, 4 * d, dropout=0.1, batch_first=True)
        self.enc = nn.TransformerEncoder(layer, layers)
        self.head = nn.Linear(d, 1)

    def forward(self, tok, x):
        h = self.tok(tok) + self.cont(x)
        h = torch.cat([self.cls.expand(len(h), -1, -1), h], 1) + self.pos
        pad = torch.cat([torch.zeros(len(tok), 1, dtype=torch.bool), tok == 0], 1)
        return self.head(self.enc(h, src_key_padding_mask=pad)[:, 0]).squeeze(-1)


def train(tok, x, y, epochs=15, seed=0, lr=2e-3, batch=128):
    torch.manual_seed(seed)
    m = SeqDetector()
    opt = torch.optim.AdamW(m.parameters(), lr=lr, weight_decay=0.01)
    T, X, Y = torch.tensor(tok), torch.tensor(x), torch.tensor(y, dtype=torch.float32)
    g = torch.Generator().manual_seed(seed)
    for _ in range(epochs):
        m.train()
        for idx in torch.randperm(len(Y), generator=g).split(batch):
            loss = nn.functional.binary_cross_entropy_with_logits(m(T[idx], X[idx]), Y[idx])
            opt.zero_grad()
            loss.backward()
            opt.step()
    return m


@torch.no_grad()
def predict(m, tok, x):
    m.eval()
    return torch.sigmoid(torch.cat([m(torch.tensor(t), torch.tensor(v))
                                    for t, v in zip(np.array_split(tok, max(1, len(tok) // 512)),
                                                    np.array_split(x, max(1, len(x) // 512)))])).numpy()
