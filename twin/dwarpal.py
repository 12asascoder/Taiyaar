"""Dwarpal ("gatekeeper"): the interview voice layer (Phase 7).

Two parts:
1. Behaviour signals from the candidate's audio, by signal processing written here (no pretrained parts):
   voice activity, pitch, a second voice in the room, sound played through a loudspeaker, and answer latency and
   fluency patterns. Flags need a sustained pattern across answers.
2. AI-voice and AI-text detectors (twin/dwarpal_models.py), trained from scratch on licensed public data.

Every output is a REVIEW FLAG with plain evidence for a person. Nothing here stops, fails or rejects a candidate,
identifies who is speaking (no voiceprints), or infers emotion or personality. Audio is processed on the device it
was recorded on; only flags and evidence strings leave it.
"""
import numpy as np

SR = 16000
FRAME, HOP = 400, 160                      # 25 ms frames, 10 ms hop


def frames(x):
    n = 1 + max(0, (len(x) - FRAME) // HOP)
    idx = np.arange(FRAME)[None, :] + HOP * np.arange(n)[:, None]
    return x[idx] * np.hanning(FRAME)


def vad(x):
    """Energy voice-activity detection with an adaptive noise floor. Returns a boolean per 10 ms frame."""
    e = 10 * np.log10(np.mean(frames(x) ** 2, 1) + 1e-12)
    floor = np.percentile(e, 10)
    speech = e > max(floor + 12, -60)
    k = 15                                 # smooth: fill gaps shorter than 150 ms
    s = np.convolve(speech.astype(float), np.ones(k) / k, "same") > 0.3
    return s


def pitch(x):
    """Per-frame F0 (Hz) by normalised autocorrelation in 60–400 Hz; 0 where unvoiced."""
    F = frames(x)
    lo, hi = SR // 400, SR // 60
    spec = np.fft.rfft(F, 2 * FRAME)
    ac = np.fft.irfft(np.abs(spec) ** 2)[:, :FRAME]
    ac = ac / (ac[:, :1] + 1e-12)
    lag = lo + np.argmax(ac[:, lo:hi], 1)
    strength = ac[np.arange(len(ac)), lag]
    return np.where(strength > 0.45, SR / lag, 0.0)


def band_ratio(x):
    """Share of speech energy in 80-250 Hz (of 80-4000 Hz). Small loudspeakers (phones, laptops) reproduce little of
    it. A per-speaker fundamental-frequency version was tried and dropped: when a loudspeaker removes the
    fundamental, the pitch tracker locks onto the next harmonic (D-051). The threshold is set so neither sex exceeds
    2% false positives on calibration speakers."""
    sp = np.abs(np.fft.rfft(frames(x), axis=1)) ** 2
    f = np.fft.rfftfreq(FRAME, 1 / SR)
    v = vad(x)[: len(sp)]
    if v.sum() < 50:
        return float("nan")
    s = sp[v]
    return float(s[:, (f >= 80) & (f < 250)].sum() / (s[:, (f >= 80) & (f < 4000)].sum() + 1e-12))


_FB = None


def _logmel_frames(x):
    global _FB
    if _FB is None:
        from twin.dwarpal_models import mel_filterbank
        _FB = mel_filterbank(n_mels=40, n_fft=FRAME)
    p = np.abs(np.fft.rfft(frames(x), FRAME, axis=1)) ** 2
    return np.log(p @ _FB.T + 1e-8)


def segment_vectors(x, win_s=1.5):
    """Mean log-mel spectral shape of each 1.5 s stretch of speech (speech frames only, mean-normalised)."""
    lm = _logmel_frames(x)
    v = vad(x)[: len(lm)]
    sp = lm[v]
    if len(sp) < 2 * int(win_s * 100):
        return None
    sp = sp - sp.mean(0)
    w = int(win_s * 100)
    return np.array([sp[i:i + w].mean(0) for i in range(0, len(sp) - w + 1, w)])


SECOND_VOICE_SCORE = 2.2      # calibrated on LibriSpeech calibration speakers (first 20): above every same-speaker score


def second_voice_score(x):
    """Two-cluster separation of segment spectral shapes: between-centroid distance over within-cluster spread.
    Spectral shape differs between people more reliably than pitch alone. Not a voiceprint: nothing is stored or
    compared across sessions."""
    V = segment_vectors(x)
    if V is None or len(V) < 4:
        return None
    c = V[[0, -1]].copy()
    for _ in range(20):
        a = np.linalg.norm(V[:, None] - c[None], axis=2).argmin(1)
        if len(set(a)) < 2:
            return 0.0
        c = np.array([V[a == k].mean(0) for k in range(2)])
    if min(np.bincount(a)) < 2:
        return 0.0
    within = np.mean([np.linalg.norm(V[a == k] - c[k], axis=1).mean() for k in range(2)])
    return float(np.linalg.norm(c[0] - c[1]) / (within + 1e-9))


def second_voice(x):
    s = second_voice_score(x)
    if s is None:
        return False, {"reason": "too little speech"}
    return s >= SECOND_VOICE_SCORE, {"score": s}


def answer_timing(x, question_end_s):
    """Latency from the end of the question to speech onset, the speaking share after onset, and pause regularity."""
    v = vad(x)
    t = np.arange(len(v)) * HOP / SR
    after = v[t >= question_end_s]
    if not after.any():
        return {"latency_s": None, "speech_share": 0.0, "pause_cv": None}
    onset = int(np.argmax(after))
    seg = after[onset:]
    # pause lengths inside the answer
    edges = np.diff(np.concatenate([[1], seg.astype(int), [1]]))
    starts, ends = np.where(edges == -1)[0], np.where(edges == 1)[0]
    pauses = (ends - starts) * HOP / SR
    pauses = pauses[pauses >= 0.2]
    return {"latency_s": onset * HOP / SR, "speech_share": float(seg.mean()),
            "pause_cv": float(pauses.std() / pauses.mean()) if len(pauses) > 2 else None}


# Release state: shadow until subgroup false-positive limits pass on consented interview recordings. On held-out
# LibriSpeech speakers honest 5-answer sessions were flagged 20-40% of the time (results/phase7/dwarpal_behaviour.json).
RELEASED = False
LATENCY_S = 6.0          # long silent wait before answering ...
FLUENT_SHARE = 0.85      # ... followed by unusually continuous speech
MIN_ANSWERS = 3          # in at least this many answers -> sustained pattern
LOUDSPEAKER_RATIO = 0.018    # calibrated on LibriSpeech calibration speakers (first 20), worst-sex 2% quantile


def review(answers, exemptions=()):
    """answers: list of (waveform, question_end_s). Returns a review result; never an action on the candidate."""
    base = {"flag": False, "evidence": [], "shadow": not RELEASED,
            "note": "Review flag only; a person decides. Nothing happens to the candidate automatically, and the "
                    "candidate can appeal." + ("" if RELEASED else " Shadow mode: not shown to reviewers.")}
    if "speech_or_hearing_accommodation" in exemptions:
        return {**base, "status": "exempt"}
    try:
        timing = [answer_timing(x, q) for x, q in answers]
        waits = sum(1 for t in timing if t["latency_s"] is not None and t["latency_s"] >= LATENCY_S
                    and t["speech_share"] >= FLUENT_SHARE)
        voices = [second_voice(x)[0] for x, _ in answers]
        ratios = [band_ratio(x) for x, _ in answers]
    except Exception as exc:                # the interview must never be interrupted by this layer
        return {**base, "status": "unavailable", "reason": f"audio analysis error ({type(exc).__name__})"}
    ev = []
    if waits >= MIN_ANSWERS:
        ev.append(f"in {waits} answers, a silent wait of {LATENCY_S:.0f} s or more was followed by unusually "
                  "continuous speech (a pattern consistent with reading a prepared answer)")
    if sum(voices) >= 2:
        ev.append(f"a second voice with a clearly different pitch was heard during {sum(voices)} answers")
    low = [r for r in ratios if r == r and r < LOUDSPEAKER_RATIO]
    if len(low) >= 2:
        ev.append(f"in {len(low)} answers the speech lacked low frequencies, as sound played through a small "
                  "loudspeaker does")
    return {**base, "status": "ok", "flag": bool(ev), "evidence": ev,
            "signals": {"timing": timing, "second_voice": voices, "low_band_ratio": ratios}}
