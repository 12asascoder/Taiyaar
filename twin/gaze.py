"""Phase 6: gaze and phone module, a separate live module in SHADOW MODE.

This file is the decision layer only. It consumes per-frame gaze estimates (yaw, pitch, tracking confidence) and
optional phone-detection results that an ON-DEVICE estimator would produce; video never leaves the device and is
never seen here. No gaze estimator or phone detector has been trained: that needs consented, on-device data
collection and per-region legal review (L-items in docs/phase0/07_legal_review.md). Until then every accuracy and
fairness figure is "insufficient evidence".

Rules from the brief, all enforced here and tested:
- On-screen calibration before each exam; poor calibration or tracking -> "gaze unavailable", and no flag.
- Flags only on sustained patterns (several long episodes), never a single glance.
- Wording: "repeated downward off-screen gaze"; "phone detected" only when a phone is visible in the frame.
- Never stops, fails or rejects a candidate; failure of this module never interrupts the exam.
- Accommodation exemptions disable the rules for that candidate. Explicit consent is required.
- Release is blocked if subgroup false-positive limits are exceeded (trust.detector_release_allowed).
- No emotion or personality inference.
"""
import math

CAL_MAX_ERROR_DEG = 4.0
MIN_CONFIDENCE = 0.6
MAX_LOW_QUALITY_SHARE = 0.3
DOWN_PITCH_DEG = -20.0          # below the screen's bottom edge
OFF_YAW_DEG = 35.0
MIN_EPISODE_S = 3.0             # a glance is shorter than this and is ignored
MIN_EPISODES = 4                # sustained pattern: at least this many long episodes ...
WINDOW_S = 600.0                # ... within this window
EXEMPTIONS = {"screen_reader", "looks_at_keyboard_to_type", "nystagmus_or_low_vision", "uses_notes_permitted"}


def calibrate(targets, measured):
    """targets / measured: lists of (yaw, pitch) in degrees for the on-screen calibration dots."""
    errs = [math.hypot(a[0] - b[0], a[1] - b[1]) for a, b in zip(targets, measured)]
    err = sum(errs) / len(errs) if errs else float("inf")
    return {"mean_error_deg": err, "ok": err <= CAL_MAX_ERROR_DEG}


def _episodes(frames):
    eps, start, last = [], None, None
    for f in frames:
        off = f["conf"] >= MIN_CONFIDENCE and (f["pitch"] <= DOWN_PITCH_DEG and abs(f["yaw"]) < OFF_YAW_DEG)
        if off and start is None:
            start = f["t"]
        if not off and start is not None:
            eps.append((start, last))
            start = None
        last = f["t"]
    if start is not None:
        eps.append((start, last))
    return [(a, b) for a, b in eps if b - a >= MIN_EPISODE_S]


def assess(frames, calibration, consent, accommodations=(), phone_frames=()):
    """Return a shadow-mode result. Never raises: any internal failure becomes 'gaze unavailable'."""
    try:
        return _assess(frames, calibration, consent, set(accommodations), phone_frames)
    except Exception as exc:                                   # the exam must never be interrupted by this module
        return {"status": "gaze_unavailable", "reason": f"module error ({type(exc).__name__})", "flag": False,
                "shadow": True}


def _assess(frames, calibration, consent, accommodations, phone_frames):
    base = {"shadow": True, "flag": False, "evidence": [],
            "note": "Shadow mode: not shown to reviewers and never used to stop, fail or reject anyone."}
    if not consent:
        return {**base, "status": "gaze_unavailable", "reason": "no explicit consent for gaze processing"}
    if accommodations & EXEMPTIONS:
        return {**base, "status": "exempt", "reason": "accommodation on file; gaze rules disabled"}
    if not calibration or not calibration["ok"]:
        return {**base, "status": "gaze_unavailable", "reason": "calibration failed or missing"}
    if not frames or sum(f["conf"] < MIN_CONFIDENCE for f in frames) / len(frames) > MAX_LOW_QUALITY_SHARE:
        return {**base, "status": "gaze_unavailable", "reason": "tracking quality too low"}
    eps = _episodes(sorted(frames, key=lambda f: f["t"]))
    sustained = any(sum(1 for a, _ in eps if s <= a < s + WINDOW_S) >= MIN_EPISODES for s, _ in eps)
    evidence = []
    if sustained:
        evidence.append(f"repeated downward off-screen gaze ({len(eps)} episodes of {MIN_EPISODE_S:.0f} s or longer)")
    phone = [p for p in phone_frames if p.get("phone_visible") is True]
    if phone:
        evidence.append(f"phone detected: a phone was visible in the frame at {len(phone)} moment(s)")
    return {**base, "status": "ok", "flag": bool(evidence), "evidence": evidence, "n_long_episodes": len(eps)}
