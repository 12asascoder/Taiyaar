"""Phase 4: our own small code language model. Everything here starts from random initialisation (rule 1):
the tokenizer is a byte-level BPE trained here, the baseline is a Kneser-Ney 5-gram counted here, and the
transformer is trained here. No pretrained weights, embeddings or tokenizers are loaded.
"""
import heapq
import math
import re
from collections import Counter, defaultdict

import numpy as np
import torch
from torch import nn

# ---------- tokenizer: byte-level BPE ----------

PRETOK = re.compile(r" ?[A-Za-z_][A-Za-z_0-9]*| ?[0-9]+| ?[^\sA-Za-z_0-9]+|\n|[ \t]+(?=\S)|\s+")


class BPE:
    def __init__(self, merges=()):
        self.merges = [tuple(m) for m in merges]
        self.rank = {m: i for i, m in enumerate(self.merges)}
        self._cache = {}

    @property
    def vocab_size(self):
        return 256 + len(self.merges)

    @classmethod
    def train(cls, text, vocab_size):
        """Standard BPE over pre-tokenised words, with a lazy max-heap of pair counts."""
        words = Counter(PRETOK.findall(text))
        seqs = [list(w.encode()) for w in words]
        freq = list(words.values())
        pairs, where = Counter(), defaultdict(set)
        for i, s in enumerate(seqs):
            for p in zip(s, s[1:]):
                pairs[p] += freq[i]
                where[p].add(i)
        heap = [(-c, p) for p, c in pairs.items()]
        heapq.heapify(heap)
        merges = []
        while len(merges) < vocab_size - 256 and heap:
            c, p = heapq.heappop(heap)
            if -c != pairs.get(p, 0) or -c < 2:
                continue
            new = 256 + len(merges)
            merges.append(p)
            changed = Counter()
            for i in list(where[p]):
                s, f = seqs[i], freq[i]
                for q in zip(s, s[1:]):
                    changed[q] -= f
                j, out = 0, []
                while j < len(s):
                    if j + 1 < len(s) and (s[j], s[j + 1]) == p:
                        out.append(new)
                        j += 2
                    else:
                        out.append(s[j])
                        j += 1
                seqs[i] = out
                for q in zip(out, out[1:]):
                    changed[q] += f
                    where[q].add(i)
            for q, d in changed.items():
                if d:
                    pairs[q] += d
                    heapq.heappush(heap, (-pairs[q], q))
            del pairs[p], where[p]
        return cls(merges)

    def _word(self, w):
        if w in self._cache:
            return self._cache[w]
        s = list(w.encode())
        while len(s) > 1:
            r = [(self.rank.get(q, 1 << 30), k) for k, q in enumerate(zip(s, s[1:]))]
            best, k = min(r)
            if best == 1 << 30:
                break
            s = s[:k] + [256 + best] + s[k + 2:]
        self._cache[w] = s
        return s

    def encode(self, text):
        return [t for w in PRETOK.findall(text) for t in self._word(w)]

    def decode(self, ids):
        table = [bytes([i]) for i in range(256)]
        for a, b in self.merges:
            table.append(table[a] + table[b])
        return b"".join(table[i] for i in ids).decode("utf-8", "replace")


# ---------- baseline: interpolated Kneser-Ney 5-gram ----------

_MULT = np.array([0x9E3779B97F4A7C15, 0xC2B2AE3D27D4EB4F, 0x165667B19E3779F9, 0xD6E8FEB86659FD93,
                  0xFF51AFD7ED558CCD], dtype=np.uint64)


def _hash(cols):
    # ponytail: 64-bit hashed n-gram keys; collision odds ~1e-7 at these sizes, exact keys if vocab or N grows
    h = np.zeros(len(cols[0]), np.uint64)
    with np.errstate(over="ignore"):
        for k, c in enumerate(cols):
            h = (h ^ (c.astype(np.uint64) + np.uint64(k + 1))) * _MULT[k]
    return h


class _Table:
    def __init__(self, keys):
        self.k, self.c = np.unique(keys, return_counts=True)

    def get(self, keys):
        i = np.clip(np.searchsorted(self.k, keys), 0, len(self.k) - 1)
        return np.where(self.k[i] == keys, self.c[i], 0).astype(float)


class KN5:
    """Interpolated Kneser-Ney (absolute discount D) with continuation counts for lower orders."""
    def __init__(self, tokens, V, n=5, D=0.75):
        t = np.asarray(tokens, np.int64)
        self.n, self.V, self.D = n, V, D
        self.cw, self.ch, self.fh = {}, {}, {}
        for k in range(1, n + 1):
            if k == n:                                   # raw counts at the highest order
                cols = [t[i:len(t) - k + 1 + i] for i in range(k)]
                g, h = _hash(cols), _hash(cols[:-1]) if k > 1 else None
            else:                                        # continuation counts: distinct left extensions
                ext = [t[i:len(t) - k + i] for i in range(k + 1)]
                _, first = np.unique(_hash(ext), return_index=True)
                g = _hash([c[first] for c in ext[1:]])
                h = _hash([c[first] for c in ext[1:-1]]) if k > 1 else None
            self.cw[k] = _Table(g)
            if k > 1:
                self.ch[k] = _Table(h)                   # c(h) or N1+(. h .)
                _, fi = np.unique(g, return_index=True)
                self.fh[k] = _Table(h[fi])               # N1+(h .)
        self.total1 = self.cw[1].c.sum()

    def logprob(self, tokens):
        """Natural-log probability of tokens[i] given the previous n-1 tokens, for i >= n-1."""
        t = np.asarray(tokens, np.int64)
        m = len(t) - self.n + 1
        cols_all = [t[i:i + m] for i in range(self.n)]
        p = (self.cw[1].get(_hash([cols_all[-1]])) + 1) / (self.total1 + self.V)
        for k in range(2, self.n + 1):
            cols = cols_all[self.n - k:]
            c_hw, c_h, f_h = self.cw[k].get(_hash(cols)), self.ch[k].get(_hash(cols[:-1])), self.fh[k].get(_hash(cols[:-1]))
            with np.errstate(divide="ignore", invalid="ignore"):
                pk = np.maximum(c_hw - self.D, 0) / c_h + self.D * f_h / c_h * p
            p = np.where(c_h > 0, pk, p)
        return np.log(p)


# ---------- transformer decoder ----------

class Block(nn.Module):
    def __init__(self, d, h, drop):
        super().__init__()
        self.ln1, self.ln2 = nn.LayerNorm(d), nn.LayerNorm(d)
        self.attn = nn.MultiheadAttention(d, h, dropout=drop, batch_first=True)
        self.mlp = nn.Sequential(nn.Linear(d, 4 * d), nn.GELU(), nn.Linear(4 * d, d), nn.Dropout(drop))

    def forward(self, x, mask):
        a = self.ln1(x)
        x = x + self.attn(a, a, a, attn_mask=mask, need_weights=False)[0]
        return x + self.mlp(self.ln2(x))


class GPT(nn.Module):
    def __init__(self, V, d=256, layers=6, heads=8, ctx=256, drop=0.1):
        super().__init__()
        self.ctx = ctx
        self.emb = nn.Embedding(V, d)
        self.pos = nn.Embedding(ctx, d)
        self.drop = nn.Dropout(drop)
        self.blocks = nn.ModuleList(Block(d, heads, drop) for _ in range(layers))
        self.ln = nn.LayerNorm(d)
        self.head = nn.Linear(d, V, bias=False)
        self.head.weight = self.emb.weight
        self.apply(lambda m: nn.init.normal_(m.weight, 0, 0.02) if isinstance(m, (nn.Linear, nn.Embedding)) else None)

    def forward(self, idx):
        T = idx.shape[1]
        mask = torch.triu(torch.full((T, T), float("-inf"), device=idx.device), 1)
        x = self.drop(self.emb(idx) + self.pos(torch.arange(T, device=idx.device)))
        for b in self.blocks:
            x = b(x, mask)
        return self.head(self.ln(x))

    @torch.no_grad()
    def sample(self, prompt, n_new, temperature=0.8, top_p=0.95, gen=None, stop=None):
        idx = torch.tensor([prompt], device=self.head.weight.device)
        for _ in range(n_new):
            logits = self(idx[:, -self.ctx:])[0, -1] / temperature
            probs = torch.softmax(logits.float(), -1)
            sp, si = torch.sort(probs, descending=True)
            keep = torch.cumsum(sp, 0) - sp < top_p
            sp = sp * keep
            nxt = si[torch.multinomial((sp / sp.sum()).cpu(), 1, generator=gen).to(si.device)]
            idx = torch.cat([idx, nxt.view(1, 1)], 1)
            if stop and stop(idx[0, len(prompt):].tolist()):
                break
        return idx[0, len(prompt):].tolist()


def n_params(m):
    return sum(p.numel() for p in m.parameters())
