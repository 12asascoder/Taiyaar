"""stdin: one JSON list of detector events per line. stdout: 1 if the released detector would send it to review, else 0."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from twin import integrity  # noqa: E402

rel = json.loads((ROOT / "models/integrity_release.json").read_text())
model = integrity.GBM.from_json((ROOT / "models/integrity_gbm.json").read_text())
for line in sys.stdin:
    x = integrity.features(json.loads(line))
    print(int(float(model.predict(x[None])[0]) >= rel["threshold"]))
