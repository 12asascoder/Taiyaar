"""Phase 7 face layer: our own models (random init) for facial landmarks, eye gaze and head pose, plus an
"any anomaly" tier. No emotion, expression or personality output exists anywhere in this module (D-048). No identity
template is stored: the anomaly tier compares a candidate only with their own calibration frames from the same
session, and both are discarded after the session.

Pipeline per webcam frame (on the candidate's device): downscaled grey frame -> LandmarkNet (6 points: eye and
mouth corners) -> face crop -> GazeNet (gaze yaw/pitch, head-pose rotation, and a feature vector) ->
  tier 1, sustained: gaze readings feed twin/gaze.py (calibration, quality, sustained patterns only);
  tier 2, any anomaly (D-047): a frame whose features are far from this candidate's calibration frames
          (Mahalanobis distance) is logged as an anomaly event with a plain description, for review.
Every output is a review item. Nothing stops, fails or rejects a candidate.
"""
import numpy as np
import torch
from torch import nn

FULL_HW = (72, 128)
CROP = 64


def _blk(i, o):
    return nn.Sequential(nn.Conv2d(i, o, 3, padding=1), nn.BatchNorm2d(o), nn.ReLU(), nn.MaxPool2d(2))


class LandmarkNet(nn.Module):
    """Full frame (1x72x128) -> 12 numbers: six (x, y) landmarks as fractions of frame width and height."""
    def __init__(self):
        super().__init__()
        self.f = nn.Sequential(_blk(1, 16), _blk(16, 32), _blk(32, 64), _blk(64, 96), nn.AdaptiveAvgPool2d((2, 4)),
                               nn.Flatten(), nn.Linear(96 * 8, 128), nn.ReLU(), nn.Linear(128, 12))

    def forward(self, x):
        return self.f(x)


class GazeNet(nn.Module):
    """Face crop (1x64x64) -> gaze (yaw, pitch) and head-pose rotation (3); .features() gives a 64-d vector."""
    def __init__(self):
        super().__init__()
        self.body = nn.Sequential(_blk(1, 32), _blk(32, 64), _blk(64, 96), _blk(96, 128), nn.AdaptiveAvgPool2d(1),
                                  nn.Flatten(), nn.Linear(128, 64), nn.ReLU())
        self.head = nn.Linear(64, 5)

    def features(self, x):
        return self.body(x)

    def forward(self, x):
        return self.head(self.body(x))


def norm_img(a):
    x = torch.tensor(np.asarray(a), dtype=torch.float32)[:, None] / 255
    return (x - x.mean((2, 3), keepdim=True)) / (x.std((2, 3), keepdim=True) + 1e-5)


def train(model, X, Y, epochs, device, seed=0, batch=128, lr=2e-3, augment=None):
    torch.manual_seed(seed)
    model = model.to(device)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, lr, total_steps=epochs * ((len(X) + batch - 1) // batch))
    Yt = torch.tensor(Y, dtype=torch.float32)
    g = torch.Generator().manual_seed(seed)
    for _ in range(epochs):
        model.train()
        for idx in torch.randperm(len(X), generator=g).split(batch):
            xb = norm_img(X[idx.numpy()])
            if augment:
                xb = augment(xb, g)
            loss = nn.functional.smooth_l1_loss(model(xb.to(device)), Yt[idx].to(device), beta=0.05)
            opt.zero_grad()
            loss.backward()
            opt.step()
            sched.step()
    return model


@torch.no_grad()
def predict(model, X, device, features=False):
    model.eval()
    out = []
    for k in range(0, len(X), 512):
        xb = norm_img(X[k:k + 512]).to(device)
        out.append((model.features(xb) if features else model(xb)).cpu())
    return torch.cat(out).numpy()


def crop_from_landmarks(frame, lm, size=CROP):
    """frame: (H, W) uint8 grey; lm: 12 numbers as fractions. Same rule as data preparation."""
    from PIL import Image
    H, W = frame.shape
    p = np.asarray(lm).reshape(6, 2) * [W, H]
    c = p.mean(0)
    half = max(4.0, 1.1 * max(np.ptp(p[:, 0]), np.ptp(p[:, 1])))
    img = Image.fromarray(frame).crop((c[0] - half, c[1] - half, c[0] + half, c[1] + half))
    return np.asarray(img.resize((size, size), Image.BILINEAR), np.uint8)


class AnomalyTier:
    """Per-session baseline from calibration frames; Mahalanobis distance with shrinkage."""
    def __init__(self, calib_features, shrink=0.2):
        F = np.asarray(calib_features, float)
        self.mu = F.mean(0)
        C = np.cov(F, rowvar=False)
        C = (1 - shrink) * C + shrink * np.eye(len(C)) * np.trace(C) / len(C)
        self.P = np.linalg.inv(C)

    def score(self, features):
        d = np.asarray(features, float) - self.mu
        return np.sqrt(np.einsum("ij,jk,ik->i", d, self.P, d))


def describe(gaze_deg, head_deg, score, threshold):
    """Plain description of an anomaly event. Describes what the camera saw, never a judgement."""
    out = []
    if score >= threshold:
        out.append("the face looked very different from this candidate's own calibration frames "
                   "(possible occlusion, lighting change, the face leaving the frame, or a different person)")
    if abs(gaze_deg[0]) > 30 or gaze_deg[1] < -25:
        out.append("eyes directed far off-screen")
    if abs(head_deg) > 35:
        out.append("head turned far to one side")
    return out
