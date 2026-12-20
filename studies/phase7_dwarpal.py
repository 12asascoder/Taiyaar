"""Phase 7, Dwarpal behaviour signals on REAL speech (LibriSpeech dev-clean, 40 speakers) in SIMULATED scenarios:
  second voice  = one speaker's utterance followed by a different speaker's (detection), against two utterances
                  of the same speaker (false positives); reported by speaker-sex pairing
  loudspeaker   = the same speech passed through a small-loudspeaker filter (cuts below ~350 Hz), against direct
  session flag  = 5 honest answers with natural latencies: how often does Dwarpal flag an honest session?
  latency rule  = mechanical check only. LibriSpeech is all read speech, so reading-aloud cadence cannot be
                  validated here (insufficient evidence until consented recordings exist).
Thresholds were calibrated on the first 20 speakers (sorted id); this study reports only the other 20 (D-051).
Run: python3 studies/phase7_dwarpal.py -> results/phase7/dwarpal_behaviour.json
"""
import json
import os
import sys

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from twin import dwarpal as D  # noqa: E402
from twin.stats import wilson  # noqa: E402

SR = 16000


def rate(k, n):
    lo, hi = wilson(k, n)
    return {"value": k / n if n else None, "ci_low": lo, "ci_high": hi, "k": int(k), "n": int(n)}


def speaker_filter(x):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    h = 1 / (1 + (350 / np.maximum(f, 1)) ** 4) * (1 + 0.6 * np.exp(-((f - 2500) / 600) ** 2))   # high-pass + resonance
    return np.fft.irfft(X * h, len(x))


def main():
    d = np.load(os.path.join(ROOT, "data/prepared/speech.npz"))
    spk, sex = d["speaker"], d["sex"]
    waves = [d[f"w{i}"] for i in range(len(spk))]
    rng = np.random.default_rng(0)
    gap = np.zeros(int(0.3 * SR), np.float32)
    by = {}
    for i, s in enumerate(spk):
        by.setdefault(s, []).append(i)
    # thresholds in twin/dwarpal.py were calibrated on the first 20 speakers; everything below uses the other 20
    speakers = sorted(by)[20:]
    sv = {"same": {}, "different": {}}
    ratio_direct, ratio_spk = {}, {}
    for s in speakers:
        a, b = by[s][0], by[s][1]
        same = np.concatenate([waves[a], gap, waves[b]])
        sv["same"].setdefault(str(sex[a]), []).append(D.second_voice(same)[0])
        t = speakers[(speakers.index(s) + 1 + rng.integers(len(speakers) - 1)) % len(speakers)]
        other = by[t][0]
        mix = np.concatenate([waves[a], gap, waves[other]])
        key = "".join(sorted(str(sex[a]) + str(sex[other])))
        sv["different"].setdefault(key, []).append(D.second_voice(mix)[0])
        for i in by[s]:
            ratio_direct.setdefault(str(sex[i]), []).append(D.band_ratio(waves[i]))
            ratio_spk.setdefault(str(sex[i]), []).append(D.band_ratio(speaker_filter(waves[i])))
    res = {"synthetic_scenarios_on_real_speech": True, "test_speakers": len(speakers),
           "second_voice_detection_by_sex_pair": {k: rate(sum(v), len(v)) for k, v in sv["different"].items()},
           "second_voice_false_positive_by_sex": {k: rate(sum(v), len(v)) for k, v in sv["same"].items()},
           "loudspeaker_detection_by_sex": {k: rate(sum(r < D.LOUDSPEAKER_RATIO for r in v), len(v)) for k, v in ratio_spk.items()},
           "loudspeaker_false_positive_by_sex": {k: rate(sum(r < D.LOUDSPEAKER_RATIO for r in v), len(v)) for k, v in ratio_direct.items()}}
    # honest sessions: 5 answers by one speaker, natural latencies (lognormal, median 2 s)
    flags = {}
    for s in speakers:
        answers = []
        for k in range(5):
            w = waves[by[s][k % len(by[s])]]
            lat = float(rng.lognormal(np.log(2.0), 0.6))
            answers.append((np.concatenate([np.zeros(int((1 + lat) * SR), np.float32), w]), 1.0))
        flags.setdefault(str(sex[by[s][0]]), []).append(D.review(answers)["flag"])
    res["honest_session_flag_rate_by_sex"] = {k: rate(sum(v), len(v)) for k, v in flags.items()}
    # mechanical latency check: 9 s silent waits before 3 of 5 answers
    s = speakers[0]
    ans = [(np.concatenate([np.zeros(int((1 + (9 if k < 3 else 1.5)) * SR), np.float32), waves[by[s][k % 4]]]), 1.0)
           for k in range(5)]
    r = D.review(ans)
    res["latency_rule_mechanical"] = {"flag": r["flag"], "evidence": r["evidence"],
                                      "speech_share": [t["speech_share"] for t in r["signals"]["timing"]]}
    res["reading_cadence"] = "insufficient evidence: all LibriSpeech audio is read speech; needs consented spontaneous vs read recordings"
    os.makedirs(os.path.join(ROOT, "results/phase7"), exist_ok=True)
    json.dump(res, open(os.path.join(ROOT, "results/phase7/dwarpal_behaviour.json"), "w"), indent=1)
    for k, v in res.items():
        if isinstance(v, dict):
            print(k, {a: (round(b["value"], 3), b["n"]) if isinstance(b, dict) and "value" in b else b for a, b in v.items()})
        else:
            print(k, v)


if __name__ == "__main__":
    main()
