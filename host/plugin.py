"""Thin twin plugin that runs inside the host. It sends signed events and reads
results. It never blocks the host: if the twin is unreachable it reports degraded
mode and keeps unsent events in an outbox."""
import json
import os
import time
import urllib.error
import urllib.request
import uuid

from twin.schema import sign


def _candidate(method):
    """Candidate-side calls never raise into the exam page: on failure the exam continues and the error is returned."""
    def wrapped(self, *a, **k):
        try:
            return method(self, *a, **k)
        except TwinError as e:
            return {"status": "twin_unavailable", "error": str(e)}
    return wrapped


class Plugin:
    def __init__(self, gateway_url, tenant_id, secret, fail_policy="warn", timeout=3, outbox_path=None):
        self.url, self.tenant_id, self.secret = gateway_url.rstrip("/"), tenant_id, secret
        self.fail_policy, self.timeout = fail_policy, timeout
        self.outbox_path = outbox_path   # unsent events survive a host restart when set
        self.outbox = []
        if outbox_path and os.path.exists(outbox_path):
            with open(outbox_path) as f:
                self.outbox = json.load(f)
        self.last_known = {}    # assessment_id -> (time, scorecard)

    def _call(self, method, path, body=None):
        data = json.dumps(body).encode() if body is not None else b""
        ts = str(int(time.time()))
        req = urllib.request.Request(self.url + path, data=data if body is not None else None, method=method, headers={
            "Content-Type": "application/json", "X-Tenant": self.tenant_id, "X-Timestamp": ts,
            "X-Signature": sign(self.secret, method, path, ts, data)})
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            with e:
                detail = e.read().decode(errors="replace")
            raise TwinError(f"twin rejected the request ({e.code}): {detail}", e.code) from e
        except OSError as e:
            raise TwinError(f"twin unreachable: {e}") from e

    def _save_outbox(self):
        if not self.outbox_path:
            return
        tmp = self.outbox_path + ".tmp"
        with open(tmp, "w") as f:
            json.dump(self.outbox, f)
        os.replace(tmp, self.outbox_path)

    def _event(self, kind, **fields):
        """Queue first, then deliver everything in order, so no event is lost while the twin is down.
        Resends are safe: the gateway is idempotent on event_id. A 4xx means the event itself is bad:
        it is removed so it cannot block later events, and the error is raised to the caller."""
        self.outbox.append({"event_id": uuid.uuid4().hex, "ts": time.time(), "kind": kind, **fields})
        self._save_outbox()
        while self.outbox:
            try:
                r = self._call("POST", "/v1/events", self.outbox[0])
            except TwinError as e:
                if e.code and 400 <= e.code < 500:
                    self.outbox.pop(0)
                    self._save_outbox()
                raise
            self.outbox.pop(0)
            self._save_outbox()
        return r

    def _degraded(self, assessment_id, err):
        seen = self.last_known.get(assessment_id)
        return {"degraded": True, "error": str(err), "last_known": seen and seen[1],
                "age_s": seen and round(time.time() - seen[0])}

    def _remember(self, assessment_id, scorecard):
        self.last_known[assessment_id] = (time.time(), scorecard)
        return scorecard

    # host hooks
    def draft_saved(self, assessment):
        return self._send_assessment("draft_saved", assessment)

    def settings_changed(self, assessment):
        return self._send_assessment("settings_changed", assessment)

    def _send_assessment(self, kind, assessment):
        try:
            return self._event(kind, assessment=assessment)
        except TwinError as e:
            return self._degraded(assessment["id"], e)

    def publish_requested(self, assessment):
        try:
            gate = self._event("publish_requested", assessment=assessment).get("gate")
            if gate is None:
                raise TwinError("twin returned no gate decision")
            return gate
        except TwinError as e:
            return {"decision": self.fail_policy, "degraded": True,
                    "reasons": [f"{e}. Gate follows the tenant's fail policy: {self.fail_policy}."]}

    def published(self, assessment_id, gate_decision, acknowledged_by, override_reason):
        """Returns None on success, or an error message to show (the event stays in the outbox)."""
        try:
            self._event("published", assessment_id=assessment_id, gate_decision=gate_decision,
                        acknowledged_by=acknowledged_by, override_reason=override_reason)
        except TwinError as e:
            return f"Published on the host, but the twin was not notified yet ({e}). It will be resent."

    # panels
    def scorecard(self, assessment_id):
        try:
            return self._remember(assessment_id, self._call("GET", f"/v1/assessments/{assessment_id}/scorecard"))
        except TwinError as e:
            return None if e.code == 404 else self._degraded(assessment_id, e)

    def proposals(self, assessment_id):
        try:
            return self._call("GET", f"/v1/assessments/{assessment_id}/proposals")
        except TwinError:
            return []

    # candidate session player
    @_candidate
    def consent(self, subject_ref, streams, granted=True):
        return self._call("POST", "/v1/consent", {"subject_ref": subject_ref, "streams": streams, "granted": granted,
                                                  "basis": "candidate consent form on the reference host"})

    @_candidate
    def candidate_events(self, events):
        return self._call("POST", "/v1/candidate_events", {"events": events})

    @_candidate
    def appeal(self, subject_ref, session_id, text):
        return self._call("POST", "/v1/appeals", {"subject_ref": subject_ref, "session_id": session_id, "text": text})

    def integrity_review(self, assessment_id):
        return self._call("POST", f"/v1/assessments/{assessment_id}/integrity_review", {})

    def decide(self, proposal_id, decision, decided_by):
        return self._call("POST", f"/v1/proposals/{proposal_id}/decision",
                          {"decision": decision, "decided_by": decided_by})


class TwinError(Exception):
    def __init__(self, msg, code=None):
        super().__init__(msg)
        self.code = code
