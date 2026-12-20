"""Phase 7 data preparation (run once; outputs in data/prepared/, never committed anywhere).

  python3 studies/phase7_prepare.py face    # MPIIFaceGaze -> small grayscale frames, face crops, labels
  python3 studies/phase7_prepare.py voice   # ASVspoof 2019 LA (2 shards) -> log-mel clips, labels, speakers
  python3 studies/phase7_prepare.py speech  # LibriSpeech dev-clean -> 16 kHz mono float arrays (subset)
  python3 studies/phase7_prepare.py text    # HC3 -> (question, answer, is_ai, source) rows

Audio is decoded with macOS afconvert (no extra library). Untrusted files are only read as data.
"""
import json
import os
import subprocess
import sys
import tempfile
import wave
from concurrent.futures import ProcessPoolExecutor

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
RAW = os.path.join(ROOT, "data/raw")
OUT = os.path.join(ROOT, "data/prepared")
FULL = (128, 72)                 # full-frame size for the landmark model (keeps 16:9)
CROP = 64


def decode_audio(path_or_bytes, suffix=".flac"):
    with tempfile.TemporaryDirectory() as d:
        src = path_or_bytes
        if isinstance(path_or_bytes, (bytes, bytearray)):
            src = os.path.join(d, "in" + suffix)
            with open(src, "wb") as f:
                f.write(path_or_bytes)
        dst = os.path.join(d, "out.wav")
        subprocess.run(["/usr/bin/afconvert", "-f", "WAVE", "-d", "LEI16@16000", "-c", "1", src, dst],
                       check=True, capture_output=True)
        with wave.open(dst) as w:
            x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
            assert w.getframerate() == 16000
    return x


# ---------- face ----------

def _face_one(args):
    from PIL import Image
    pdir, line = args
    f = line.split()
    img = Image.open(os.path.join(pdir, f[0])).convert("L")
    W, H = img.size
    lm = np.array(f[3:15], float).reshape(6, 2)
    full = np.asarray(img.resize(FULL, Image.BILINEAR), np.uint8)
    c = lm.mean(0)
    half = 1.1 * max(np.ptp(lm[:, 0]), np.ptp(lm[:, 1]))
    crop = np.asarray(img.crop((c[0] - half, c[1] - half, c[0] + half, c[1] + half)).resize((CROP, CROP), Image.BILINEAR), np.uint8)
    fc, gt = np.array(f[21:24], float), np.array(f[24:27], float)
    g = (gt - fc) / np.linalg.norm(gt - fc)
    gaze = [np.arctan2(-g[0], -g[2]), np.arcsin(-g[1])]       # yaw, pitch (radians), camera frame
    return full, crop, (lm / [W, H]).ravel().astype(np.float32), np.array(gaze, np.float32), \
        np.array(f[15:18], np.float32)


def face():
    base = os.path.join(RAW, "mpiifacegaze/MPIIFaceGaze")
    jobs, person = [], []
    for p in range(15):
        pdir = os.path.join(base, f"p{p:02d}")
        for line in open(os.path.join(pdir, f"p{p:02d}.txt")):
            if line.strip():
                jobs.append((pdir, line))
                person.append(p)
    with ProcessPoolExecutor() as ex:
        rows = list(ex.map(_face_one, jobs, chunksize=64))
    os.makedirs(OUT, exist_ok=True)
    np.savez(os.path.join(OUT, "face.npz"), full=np.stack([r[0] for r in rows]), crop=np.stack([r[1] for r in rows]),
             lm=np.stack([r[2] for r in rows]), gaze=np.stack([r[3] for r in rows]),
             headpose=np.stack([r[4] for r in rows]), person=np.array(person))
    print("face", len(rows))


# ---------- voice ----------

def _voice_one(audio_bytes):
    from twin.dwarpal_models import logmel
    return logmel(decode_audio(audio_bytes)).astype(np.float16)


def voice():
    import pyarrow.parquet as pq
    feats, labels, speakers, utts = [], [], [], []
    for shard in ("test-00000-of-00009.parquet", "test-00001-of-00009.parquet"):
        t = pq.read_table(os.path.join(RAW, "asvspoof2019_la", shard)).to_pylist()
        with ProcessPoolExecutor() as ex:
            feats += list(ex.map(_voice_one, [r["audio"]["bytes"] for r in t], chunksize=32))
        for r in t:
            notes = json.loads(r["notes"])
            labels.append(int(r["label"]))
            speakers.append(notes["speaker_id"])
            utts.append(notes["utterance_id"])
    lab = __import__("pyarrow.parquet", fromlist=["x"]).read_table(os.path.join(RAW, "asvspoof2019_la/labels.parquet")).to_pylist()
    os.makedirs(OUT, exist_ok=True)
    np.savez(os.path.join(OUT, "voice.npz"), X=np.stack(feats), y=np.array(labels), speaker=np.array(speakers),
             utt=np.array(utts))
    json.dump(lab[:5], open(os.path.join(OUT, "voice_labels_sample.json"), "w"), indent=1, default=str)
    print("voice", len(labels), "spoof share", np.mean(labels))


# ---------- speech (LibriSpeech, for Dwarpal behaviour checks) ----------

def speech(max_speakers=40, per_speaker=4):
    base = os.path.join(RAW, "librispeech/LibriSpeech/dev-clean")
    chosen = []
    for spk in sorted(os.listdir(base))[:max_speakers]:
        files = sorted(os.path.join(r, f) for r, _, fs in os.walk(os.path.join(base, spk)) for f in fs if f.endswith(".flac"))
        chosen += [(spk, f) for f in files[:per_speaker]]
    with ProcessPoolExecutor() as ex:
        waves = list(ex.map(decode_audio, [f for _, f in chosen]))
    gender = {}
    for line in open(os.path.join(RAW, "librispeech/LibriSpeech/SPEAKERS.TXT")):
        if line[0] != ";" and "|" in line:
            p = [x.strip() for x in line.split("|")]
            gender[p[0]] = p[1]
    os.makedirs(OUT, exist_ok=True)
    np.savez(os.path.join(OUT, "speech.npz"), speaker=np.array([s for s, _ in chosen]),
             sex=np.array([gender.get(s, "?") for s, _ in chosen]),
             **{f"w{i}": w for i, w in enumerate(waves)})
    print("speech", len(waves))


# ---------- text ----------

def text():
    rows = []
    for line in open(os.path.join(RAW, "hc3/all.jsonl"), encoding="utf-8"):
        r = json.loads(line)
        for a in r.get("human_answers") or []:
            rows.append((r["question"], a, 0, r.get("source", "")))
        for a in r.get("chatgpt_answers") or []:
            rows.append((r["question"], a, 1, r.get("source", "")))
    os.makedirs(OUT, exist_ok=True)
    json.dump(rows, open(os.path.join(OUT, "text.json"), "w"))
    print("text", len(rows), "ai share", np.mean([r[2] for r in rows]))


if __name__ == "__main__":
    {"face": face, "voice": voice, "speech": speech, "text": text}[sys.argv[1]]()
