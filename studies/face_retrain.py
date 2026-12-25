"""Retrain the face landmark and gaze networks on data that is allowed for commercial training, and nothing else.

Usage: python3 studies/face_retrain.py manifest.json [--epochs 12] [--out models]
manifest.json: {"sources": [{"dataset": "<id in data/registry.json>", "npz": "path", "consent": "path/consent.json"}]}
  npz holds full (n,72,128), lm (n,12), crop (n,64,64), gaze (n,2), headpose (n,3), as phase7_prepare.py writes.
  "consent" is required for recordings of people: that record must say training is allowed.
Every source is checked before any file is read. The outputs are new *_commercial.pt files; releasing them still needs
the evaluation and release gates. Today no source passes (see BLOCKED.md): the existing gaze data is non-commercial.
"""
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
BARRED = ("non-commercial", "noncommercial", "cc by-nc", "research only", "to verify", "not stated", "not verified")


def refusals(source, registry):
    """Reasons this source may not be used for commercial training. Empty means allowed."""
    entry = registry.get(source.get("dataset"))
    if not entry:
        return ["dataset is not listed in data/registry.json"]
    why = []
    if "train" not in entry.get("allowed_uses", []):
        why.append("registry does not allow training")
    if entry.get("commercial_use") is not True:
        why.append("registry does not record commercial use as allowed")
    licence = f"{entry.get('licence', '')} {entry.get('licence_verified_by', '')}".lower()
    if any(word in licence for word in BARRED):
        why.append("licence is non-commercial or unverified")
    if entry.get("contains_personal_data"):
        path = source.get("consent")
        record = json.loads(Path(path).read_text()) if path and Path(path).is_file() else {}
        if record.get("training") is not True:
            why.append("no consent record that allows training")
    return why


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("manifest")
    ap.add_argument("--epochs", type=int, default=12)
    ap.add_argument("--out", default=str(ROOT / "models"))
    ap.add_argument("--registry", default=str(ROOT / "data/registry.json"))
    args = ap.parse_args(argv)
    registry = {d["id"]: d for d in json.loads(Path(args.registry).read_text())["datasets"]}
    sources = json.loads(Path(args.manifest).read_text())["sources"]
    bad = {str(s.get("dataset")): r for s in sources if (r := refusals(s, registry))}
    if bad or not sources:
        sys.exit("refused: " + (json.dumps(bad) if bad else "the manifest lists no data"))

    import numpy as np
    from twin import face as F  # torch is only needed once the data has been cleared
    parts = [np.load(s["npz"]) for s in sources]
    full, lm, crop, gaze, hp = (np.concatenate([p[k] for p in parts]) for k in ("full", "lm", "crop", "gaze", "headpose"))
    out = Path(args.out)
    for name, net, x, y in (("face_landmarks_commercial.pt", F.LandmarkNet(), full, lm),
                            ("face_gaze_commercial.pt", F.GazeNet(), crop, np.column_stack([gaze, hp]))):
        if (out / name).exists():
            sys.exit(f"refused: {out / name} already exists")
        trained = F.train(net, x, y, epochs=args.epochs, device="cpu")
        import torch
        torch.save(trained.state_dict(), out / name)
        print("wrote", out / name)


if __name__ == "__main__":
    main()
