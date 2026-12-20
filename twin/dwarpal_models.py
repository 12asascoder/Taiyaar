"""Dwarpal models, trained from random initialisation in this project (rule 1):
- AI-voice detector: small CNN over a log-mel spectrogram (filterbank built here), trained on ASVspoof 2019 LA.
- AI-text detector: hashed character n-gram logistic regression (baseline), trained on HC3.
Training on other models' outputs (synthetic speech, ChatGPT answers) is allowed for these two detectors only (D-047).

Known limitation: these learn the AI systems in their training data (2019 speech synthesis, 2022 ChatGPT). Current
voice clones and chat models are much stronger, so recall measured here must not be presented as recall against
current AI tools. Validate with consented human red-team sessions.
"""
import zlib

import numpy as np
import torch
from torch import nn

SR = 16000
N_MELS, N_FFT, HOP = 64, 512, 160
CLIP_S = 4.0


def mel_filterbank(n_mels=N_MELS, n_fft=N_FFT, sr=SR, fmin=20, fmax=8000):
    mel = lambda f: 2595 * np.log10(1 + f / 700)
    imel = lambda m: 700 * (10 ** (m / 2595) - 1)
    pts = imel(np.linspace(mel(fmin), mel(fmax), n_mels + 2))
    bins = np.floor((n_fft + 1) * pts / sr).astype(int)
    fb = np.zeros((n_mels, n_fft // 2 + 1))
    for i in range(n_mels):
        a, b, c = bins[i], bins[i + 1], bins[i + 2]
        fb[i, a:b] = (np.arange(a, b) - a) / max(1, b - a)
        fb[i, b:c] = (c - np.arange(b, c)) / max(1, c - b)
    return fb.astype(np.float32)


_FB = torch.tensor(mel_filterbank())


def logmel(wave):
    """wave: 1-D float array at 16 kHz -> (N_MELS, frames) log-mel, fixed CLIP_S length (pad or centre-crop)."""
    n = int(CLIP_S * SR)
    w = np.zeros(n, np.float32)
    x = np.asarray(wave, np.float32)
    if len(x) >= n:
        s = (len(x) - n) // 2
        w[:] = x[s:s + n]
    else:
        w[:len(x)] = x
    spec = torch.stft(torch.tensor(w), N_FFT, HOP, window=torch.hann_window(N_FFT), return_complex=True).abs() ** 2
    return torch.log(_FB @ spec + 1e-6).numpy()


class VoiceCNN(nn.Module):
    def __init__(self):
        super().__init__()
        def blk(i, o):
            return nn.Sequential(nn.Conv2d(i, o, 3, padding=1), nn.BatchNorm2d(o), nn.ReLU(), nn.MaxPool2d(2))
        self.net = nn.Sequential(blk(1, 16), blk(16, 32), blk(32, 64), blk(64, 64),
                                 nn.AdaptiveAvgPool2d(1), nn.Flatten(), nn.Dropout(0.3), nn.Linear(64, 1))

    def forward(self, x):                   # x: (B, N_MELS, T); per-utterance mean/var normalisation
        x = (x - x.mean((1, 2), keepdim=True)) / (x.std((1, 2), keepdim=True) + 1e-5)
        return self.net(x[:, None]).squeeze(-1)


def train_voice(X, y, epochs=12, seed=0, device="cpu", batch=64, lr=1e-3):
    torch.manual_seed(seed)
    m = VoiceCNN().to(device)
    opt = torch.optim.AdamW(m.parameters(), lr=lr, weight_decay=1e-3)
    X, Y = torch.tensor(X), torch.tensor(y, dtype=torch.float32)
    pos = float(y.mean())
    pw = torch.tensor((1 - pos) / max(pos, 1e-6), device=device)       # class balance
    g = torch.Generator().manual_seed(seed)
    for _ in range(epochs):
        m.train()
        for idx in torch.randperm(len(Y), generator=g).split(batch):
            xb = X[idx].to(device)
            if torch.rand(1, generator=g).item() < 0.5:                   # light time-shift augmentation
                xb = torch.roll(xb, int(torch.randint(-50, 50, (1,), generator=g)), dims=2)
            loss = nn.functional.binary_cross_entropy_with_logits(m(xb), Y[idx].to(device), pos_weight=pw)
            opt.zero_grad()
            loss.backward()
            opt.step()
    return m


@torch.no_grad()
def predict_voice(m, X, device="cpu"):
    m.eval()
    return torch.cat([torch.sigmoid(m(torch.tensor(b).to(device))).cpu()
                      for b in np.array_split(X, max(1, len(X) // 256))]).numpy()


# ---------- AI text: hashed character n-grams + logistic regression ----------

DIM = 2 ** 18


def text_features(texts, n_range=(3, 5)):
    """Sparse rows as (indices, values) lists; L2-normalised counts of hashed lower-cased character n-grams."""
    rows = []
    for t in texts:
        t = " ".join(t.lower().split())
        idx = [zlib.crc32(t[i:i + n].encode()) % DIM for n in range(n_range[0], n_range[1] + 1)
               for i in range(len(t) - n + 1)]
        u, c = np.unique(np.array(idx, np.int64), return_counts=True)
        v = c / (np.linalg.norm(c) + 1e-9)
        rows.append((u, v.astype(np.float32)))
    return rows


def _batch(rows):
    ii = np.concatenate([np.full(len(r[0]), k) for k, r in enumerate(rows)])
    jj = np.concatenate([r[0] for r in rows])
    vv = np.concatenate([r[1] for r in rows])
    return torch.sparse_coo_tensor(np.stack([ii, jj]), vv, (len(rows), DIM))


def train_text(rows, y, epochs=5, lr=0.5, l2=1e-6, seed=0, batch=256):
    torch.manual_seed(seed)
    w = torch.zeros(DIM, requires_grad=True)
    b = torch.zeros(1, requires_grad=True)
    opt = torch.optim.Adagrad([w, b], lr=lr)
    Y = torch.tensor(y, dtype=torch.float32)
    rng = np.random.default_rng(seed)
    for _ in range(epochs):
        for idx in np.array_split(rng.permutation(len(rows)), max(1, len(rows) // batch)):
            X = _batch([rows[i] for i in idx])
            z = torch.sparse.mm(X, w[:, None])[:, 0] + b
            loss = nn.functional.binary_cross_entropy_with_logits(z, Y[idx]) + l2 * (w ** 2).sum()
            opt.zero_grad()
            loss.backward()
            opt.step()
    return {"w": w.detach(), "b": b.detach()}


@torch.no_grad()
def predict_text(model, rows):
    out = []
    for k in range(0, len(rows), 2048):
        X = _batch(rows[k:k + 2048])
        out.append(torch.sigmoid(torch.sparse.mm(X, model["w"][:, None])[:, 0] + model["b"]))
    return torch.cat(out).numpy()


def eer(scores, y):
    """Equal error rate and its threshold (y=1 is the AI class)."""
    order = np.argsort(-scores)
    s, yy = scores[order], y[order]
    tp = np.cumsum(yy)
    fp = np.cumsum(1 - yy)
    fnr = 1 - tp / max(1, yy.sum())
    fpr = fp / max(1, (1 - yy).sum())
    k = int(np.argmin(np.abs(fnr - fpr)))
    return float((fnr[k] + fpr[k]) / 2), float(s[k])
