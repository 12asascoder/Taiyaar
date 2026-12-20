"""Export 20 ms loudness frames + transcript syllable counts for the 160 LibriSpeech utterances in
data/prepared/speech.npz (same file order as studies/phase7_prepare.py speech) so the browser's pace estimate
(prep/web/src/lib/delivery.ts) can be checked against counted syllables. Writes results/prep/pace_frames.json."""
import json
import os
import re

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.path.join(ROOT, "data/raw/librispeech/LibriSpeech/dev-clean")


def syllables(word):
    w = word.lower().strip("'")
    groups = re.findall(r"[aeiouy]+", w)
    n = len(groups) - (1 if w.endswith("e") and not w.endswith(("le", "ee")) and len(groups) > 1 else 0)
    return max(1, n)


d = np.load(os.path.join(ROOT, "data/prepared/speech.npz"))
files = []
for spk in sorted(os.listdir(BASE))[:40]:
    fs = sorted(os.path.join(r, f) for r, _, x in os.walk(os.path.join(BASE, spk)) for f in x if f.endswith(".flac"))
    files += fs[:4]
trans = {}
for r, _, x in os.walk(BASE):
    for f in x:
        if f.endswith(".trans.txt"):
            for line in open(os.path.join(r, f)):
                uid, text = line.strip().split(" ", 1)
                trans[uid] = text
out = []
win, hop = 341, 320                     # ~21 ms window every 20 ms, like the browser analyser
for i, path in enumerate(files):
    w = d[f"w{i}"].astype(np.float64)
    n = 1 + (len(w) - win) // hop
    rms = np.sqrt(np.array([np.mean(w[k * hop:k * hop + win] ** 2) for k in range(n)]))
    text = trans[os.path.basename(path)[:-5]]
    out.append({"speaker": str(d["speaker"][i]), "sex": str(d["sex"][i]), "rms": np.round(rms, 5).tolist(),
                "syllables": sum(syllables(x) for x in text.split()), "words": len(text.split())})
json.dump(out, open(os.path.join(ROOT, "results/prep/pace_frames.json"), "w"))
print(len(out))
