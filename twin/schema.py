"""One event schema for real and synthetic sessions, plus the score contract.

Rule: production inference never sees the `synthetic` flag. Feature code must read
events only through `inference_view()`.
"""

import hashlib
import hmac

SCHEMA_VERSION = "1.0"
MAX_CLOCK_SKEW_S = 300


def sign(secret, method, path, ts, body):
    """Plugin contract: HMAC-SHA256 over method, path, timestamp and body."""
    return hmac.new(secret.encode(), f"{method}\n{path}\n{ts}\n".encode() + body, hashlib.sha256).hexdigest()

# Host (authoring) families carry no candidate data. Candidate families need consent per stream.
HOST_FAMILIES = {"host.draft", "host.settings", "host.publish"}
CANDIDATE_FAMILIES = {"editor", "focus", "env", "net", "session", "gaze"}
FAMILIES = HOST_FAMILIES | CANDIDATE_FAMILIES

_FIELDS = {"event_id": str, "tenant_id": str, "family": str, "type": str,
           "schema_version": str, "ts": float, "payload": dict, "synthetic": bool}


class SchemaError(ValueError):
    pass


def validate(ev):
    for name, typ in _FIELDS.items():
        if name not in ev:
            raise SchemaError(f"missing field {name}")
        val = ev[name]
        if typ is float and isinstance(val, int) and not isinstance(val, bool):
            val = float(val)
        if not isinstance(val, typ) or (typ is not bool and isinstance(val, bool)):
            raise SchemaError(f"field {name} must be {typ.__name__}")
    extra = set(ev) - set(_FIELDS)
    if extra:
        raise SchemaError(f"unknown fields {sorted(extra)}")
    if ev["family"] not in FAMILIES:
        raise SchemaError(f"unknown family {ev['family']}")
    if ev["schema_version"].split(".")[0] != SCHEMA_VERSION.split(".")[0]:
        raise SchemaError(f"unsupported schema major version {ev['schema_version']}")
    if ev["family"] in CANDIDATE_FAMILIES and not ev["payload"].get("subject_ref"):
        raise SchemaError("candidate events need payload.subject_ref (pseudonymous)")
    return ev


def inference_view(ev):
    """The only view of an event that feature and inference code may use."""
    return {k: v for k, v in ev.items() if k != "synthetic"}


def insufficient(reason):
    return {"value": None, "ci_low": None, "ci_high": None,
            "status": "insufficient_evidence", "reason": reason}


def estimate(value, ci_low, ci_high, level=0.95):
    """A measured score. Every score carries an interval (R-07)."""
    if ci_low is None or ci_high is None or not ci_low <= value <= ci_high:
        raise SchemaError("a score needs an interval that contains it")
    return {"value": value, "ci_low": ci_low, "ci_high": ci_high, "level": level, "status": "ok"}
