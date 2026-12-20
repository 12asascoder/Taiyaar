"""Twin gateway and engine entry point.

Gateway: verifies signatures, resolves the tenant, enforces idempotency and consent.
Host adapters map each host's native events onto the common schema, so the engine
never sees host-specific shapes. The fast tier is the Phase 1 structural scorecard:
it reports facts and marks every model-based score "insufficient evidence" until
the models that produce it exist.
"""
import hmac
import json
import os
import time
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from twin import integrity, psychometrics, trust
from twin.schema import (CANDIDATE_FAMILIES, HOST_FAMILIES, MAX_CLOCK_SKEW_S, SCHEMA_VERSION, SchemaError,
                         insufficient, sign, validate)
from twin.store import canon, sha

FAST_MODEL_VERSION = "fast-0.3-trust"
MODELS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "models")
GATE_DEFAULTS = {"block_if_reliability_upper_below": 0.5, "warn_if_reliability_lower_below": 0.7}


def load_release():
    p = Path(MODELS, "integrity_release.json")
    return json.loads(p.read_text()) if p.exists() else None


def _trust_scores(release):
    """Integrity and fairness for the scorecard. Synthetic-only evidence is shown, labelled, never as a headline."""
    if not release:
        return (insufficient("no integrity detector has been tested"),
                insufficient("no fairness audit: no detector has been tested"))
    sc = trust.integrity_score(release)
    worst = max(sc["fpr_by_subgroup"].items(), key=lambda kv: kv[1]["value"])
    allowed = trust.detector_release_allowed(sc)
    integ = {**insufficient(sc["headline_withheld"] + "; evidence is simulated only") ,
             "simulated": {k: sc[k] for k in ("coverage", "recall", "fpr", "residual_risk", "last_tested",
                                              "not_tested")}, "limitation": sc["limitation"]}
    fair = {**insufficient("simulated only; " + ("detector blocked: " + "; ".join(allowed["reasons"])
                                                  if not allowed["allowed"] else "subgroup limits met in simulation")),
            "simulated": {"worst_subgroup": worst[0], "worst_subgroup_fpr": worst[1], "overall_fpr": sc["fpr"]}}
    return integ, fair


REVIEW_NOTE = ("Review recommendation only, not a finding. Nothing happens to the candidate unless a person decides; "
               "the candidate can appeal. Behavioural evidence never proves cheating.")


# ---------- host adapters ----------

def _refhost_assessment(a):
    return {"assessment_id": a["id"], "title": a["title"],
            "items": [{"item_id": q["qid"], "topic": q["topic"], "prompt": q["text"],
                       "answer_key": q.get("key") or None, "time_limit_s": q.get("time_limit")}
                      for q in a["questions"]],
            "settings": a.get("config", {})}


def refhost_adapter(tenant_id, body):
    kind = body["kind"]
    family, payload = {
        "draft_saved": ("host.draft", lambda: {"assessment": _refhost_assessment(body["assessment"])}),
        "settings_changed": ("host.settings", lambda: {"assessment": _refhost_assessment(body["assessment"])}),
        "publish_requested": ("host.publish", lambda: {"assessment": _refhost_assessment(body["assessment"])}),
        "published": ("host.publish", lambda: {k: body.get(k) for k in
                                               ("assessment_id", "gate_decision", "acknowledged_by", "override_reason")}),
    }[kind]
    return {"event_id": body["event_id"], "tenant_id": tenant_id, "family": family, "type": kind,
            "schema_version": SCHEMA_VERSION, "ts": float(body["ts"]), "payload": payload(), "synthetic": False}


ADAPTERS = {"refhost": refhost_adapter}


# ---------- engine ----------

class Twin:
    def __init__(self, store, seed=0):
        self.store, self.seed = store, seed

    def ingest(self, tenant_id, body, event=None):
        """Real host events arrive as `body`; synthetic generators pass a common-schema `event`."""
        _, host = self.store.tenant(tenant_id)
        ev = validate(event if event is not None else ADAPTERS[host](tenant_id, body))
        if ev["tenant_id"] != tenant_id:
            raise SchemaError("event tenant does not match the authenticated tenant")
        if ev["family"] in CANDIDATE_FAMILIES and not self.store.has_consent(
                tenant_id, ev["payload"]["subject_ref"], ev["family"]):
            self.store.audit(tenant_id, "gateway", "stream.dropped",
                             {"event_id": ev["event_id"], "family": ev["family"], "reason": "no consent"})
            return {"status": "dropped", "reason": f"no consent for stream {ev['family']}"}
        if not self.store.insert_event(ev):
            return {"status": "duplicate", "event_id": ev["event_id"]}
        if ev["family"] in HOST_FAMILIES:       # candidate telemetry is stored, not audited event by event
            self.store.audit(tenant_id, "gateway", "event.received",
                             {"event_id": ev["event_id"], "family": ev["family"], "type": ev["type"]})
        p = ev["payload"]
        if ev["type"] in ("draft_saved", "settings_changed"):
            version = self._observe(tenant_id, p["assessment"])
            return {"status": "accepted", "assessment_version": version,
                    "scorecard": self.fast_tier(tenant_id, p["assessment"]["assessment_id"], version)}
        if ev["type"] == "publish_requested":
            version = self._observe(tenant_id, p["assessment"])
            return {"status": "accepted", "gate": self.gate(tenant_id, p["assessment"]["assessment_id"], version)}
        if ev["type"] == "published":
            self.store.audit(tenant_id, p.get("acknowledged_by") or "host", "assessment.published", p)
        return {"status": "accepted"}

    def _observe(self, tenant_id, assessment):
        version, h, new = self.store.world_put(tenant_id, "assessment", assessment["assessment_id"], assessment)
        if new:
            self.store.audit(tenant_id, "twin", "world.version",
                             {"assessment_id": assessment["assessment_id"], "version": version, "content_hash": h})
        return version

    def _fast(self, assessment_id, w, cal):
        items = w["content"]["items"]
        scores, item_scores, note = psychometrics.predict(w["content"], cal and cal["content"], self.seed)
        return {
            "assessment_id": assessment_id, "assessment_version": w["version"],
            "calibration_version": cal and cal["version"],
            "data_version": sha(canon([w["content_hash"], cal and cal["content_hash"]])),
            "model_version": FAST_MODEL_VERSION, "seed": self.seed, "tier": "fast",
            "facts": {"n_items": len(items),
                      "total_time_limit_s": sum(i["time_limit_s"] or 0 for i in items),
                      "items_without_answer_key": [i["item_id"] for i in items if not i["answer_key"]]},
            "scores": {**scores, **dict(zip(("integrity", "fairness"), _trust_scores(load_release())))},
            "items": item_scores, "note": note,
        }

    def fast_tier(self, tenant_id, assessment_id, version):
        w = self.store.world_get(tenant_id, "assessment", assessment_id, version)
        cal = self.store.world_get(tenant_id, "calibration", assessment_id)
        rel = load_release()
        key = sha(canon([tenant_id, assessment_id, w["content_hash"], cal and cal["content_hash"],
                         FAST_MODEL_VERSION, self.seed, rel and rel["model_sha256"]]))
        t0, c0 = time.perf_counter(), time.process_time()
        result = self.store.cache_get(tenant_id, key)
        hit = result is not None
        if not hit:
            result = self._fast(assessment_id, w, cal)
            self.store.cache_put(tenant_id, key, result)
            for item_id in result["facts"]["items_without_answer_key"]:
                pid = self.store.add_proposal(tenant_id, assessment_id, version, "add_answer_key",
                                              {"item_id": item_id,
                                               "reason": "Scoring cannot be simulated for an item without an answer key."})
                self.store.audit(tenant_id, "twin", "proposal.created", {"proposal_id": pid, "item_id": item_id})
        self.store.record_run(tenant_id, "draft_scorecard", "fast", key, hit,
                              (time.perf_counter() - t0) * 1000, (time.process_time() - c0) * 1000)
        return result

    def regenerate(self, tenant_id, result):
        """Traceability: rebuild a score from its data version, model version and seed, bypassing the cache."""
        w = self.store.world_get(tenant_id, "assessment", result["assessment_id"], result["assessment_version"])
        cal = result["calibration_version"] and self.store.world_get(
            tenant_id, "calibration", result["assessment_id"], result["calibration_version"])
        if w is None or result["model_version"] != FAST_MODEL_VERSION or result["data_version"] != sha(
                canon([w["content_hash"], cal and cal["content_hash"]])):
            return None
        return Twin(self.store, seed=result["seed"])._fast(result["assessment_id"], w, cal)

    def calibrate(self, tenant_id, assessment_id, include_synthetic=False, **kw):
        """Deep tier: refit the item model from response events. Runs in the caller's thread."""
        return psychometrics.calibrate(self.store, tenant_id, assessment_id, include_synthetic, seed=self.seed, **kw)

    def integrity_review(self, tenant_id, assessment_id):
        """Deep tier: score each candidate session of an assessment and propose a human review for sessions above
        the release threshold. Never rejects, fails or stops anyone (rule 4). If the detector fails its fairness or
        FPR release gate it runs in shadow mode: scores are computed and counted, but no reviewer sees a flag."""
        rel = load_release()
        if not rel:
            return insufficient("no released integrity detector")
        release_gate = trust.detector_release_allowed(trust.integrity_score(rel))
        shadow = not release_gate["allowed"]
        model = integrity.GBM.from_json(Path(MODELS, "integrity_gbm.json").read_text())
        bank = self.store.world_get(tenant_id, "leak_bank", assessment_id)
        bank = bank["content"] if bank else {}
        sessions = {}
        for eid, fam, typ, ts, payload in self.store.q(
                "SELECT event_id, family, type, ts, payload FROM events WHERE tenant_id=? AND family IN "
                "('editor','focus','session') AND type != 'response' ORDER BY ts", (tenant_id,)):
            p = json.loads(payload)
            if p.get("assessment_id") == assessment_id and p.get("session_id"):
                sessions.setdefault(p["session_id"], []).append(
                    {"event_id": eid, "family": fam, "type": typ, "ts": ts, "payload": p})
        flagged = []
        for sid, ev in sessions.items():
            if not any(e["type"] == "submitted" for e in ev):
                continue
            x = integrity.features(ev, bank.get(ev[0]["payload"]["item_id"]))
            score = float(model.predict(x[None])[0])
            if score >= rel["threshold"]:
                flagged.append(sid)
                if shadow:
                    continue
                pid = self.store.add_proposal(tenant_id, assessment_id, None, "review_session", {
                    "session_id": sid, "subject_ref": ev[0]["payload"]["subject_ref"], "score": round(score, 3),
                    "evidence": integrity.evidence(x), "note": REVIEW_NOTE, "detector_sha256": rel["model_sha256"]})
                self.store.audit(tenant_id, "twin", "proposal.created", {"proposal_id": pid, "session_id": sid})
        self.store.audit(tenant_id, "twin", "integrity.review_run",
                         {"assessment_id": assessment_id, "n_sessions": len(sessions), "n_above_threshold": len(flagged),
                          "shadow": shadow, "release_gate": release_gate})
        return {"n_sessions": len(sessions), "n_flagged_for_review": 0 if shadow else len(flagged),
                "flagged": [] if shadow else flagged, "shadow": shadow,
                "shadow_above_threshold": len(flagged) if shadow else 0, "release_gate": release_gate,
                "detector_sha256": rel["model_sha256"], "note": REVIEW_NOTE}

    def consent(self, tenant_id, subject_ref, streams, granted, basis):
        for st in streams:
            if st not in CANDIDATE_FAMILIES:
                raise ValueError(f"unknown stream {st}")
            self.store.set_consent(tenant_id, subject_ref, st, granted, basis)
        self.store.audit(tenant_id, subject_ref, "consent.recorded",
                         {"streams": sorted(streams), "granted": granted, "basis": basis})
        return {"status": "recorded", "streams": sorted(streams), "granted": granted}

    def candidate_events(self, tenant_id, events):
        """Real candidate telemetry from the host's session player. The host cannot mark events synthetic."""
        out = {"accepted": 0, "duplicate": 0, "dropped": 0}
        for ev in events:
            if ev.get("family") not in CANDIDATE_FAMILIES:
                raise SchemaError(f"not a candidate family: {ev.get('family')}")
            r = self.ingest(tenant_id, None, event={
                "event_id": str(ev["event_id"]), "tenant_id": tenant_id, "family": ev["family"], "type": ev["type"],
                "schema_version": SCHEMA_VERSION, "ts": float(ev["ts"]), "payload": ev["payload"], "synthetic": False})
            out[r["status"]] = out.get(r["status"], 0) + 1
        return out

    def apply_retention(self, tenant_id, max_age_days, now=None):
        """Delete candidate telemetry older than max_age_days. Host events, the world model and the audit log stay."""
        cutoff = (now or time.time()) - max_age_days * 86400
        fams = tuple(sorted(CANDIDATE_FAMILIES))
        n = self.store.q(f"SELECT COUNT(*) FROM events WHERE tenant_id=? AND ts<? AND family IN ({','.join('?' * len(fams))})",
                         (tenant_id, cutoff, *fams))[0][0]
        self.store.q(f"DELETE FROM events WHERE tenant_id=? AND ts<? AND family IN ({','.join('?' * len(fams))})",
                     (tenant_id, cutoff, *fams))
        self.store.audit(tenant_id, "twin", "retention.applied", {"max_age_days": max_age_days, "events_deleted": n})
        return {"events_deleted": n}

    def appeal(self, tenant_id, subject_ref, session_id, text):
        """A candidate contests a review flag or score. Creates a pending item that only a person can decide."""
        if not (text or "").strip():
            raise ValueError("an appeal needs a text")
        sess = self.store.q("SELECT payload FROM events WHERE tenant_id=? AND family='session' AND type='started'",
                            (tenant_id,))
        aid = next((json.loads(p)["assessment_id"] for (p,) in sess
                    if json.loads(p).get("session_id") == session_id and json.loads(p)["subject_ref"] == subject_ref), None)
        if aid is None:
            raise ValueError("no such session for this candidate")
        pid = self.store.add_proposal(tenant_id, aid, None, "appeal",
                                      {"session_id": session_id, "subject_ref": subject_ref, "text": text.strip(),
                                       "note": "A person must review this appeal before any outcome stands."})
        self.store.audit(tenant_id, subject_ref, "appeal.filed", {"proposal_id": pid, "session_id": session_id})
        return {"status": "filed", "appeal_id": pid}

    def erase_subject(self, tenant_id, subject_ref, requested_by):
        """Right to erasure: delete a candidate's events and consent. The audit log keeps that it happened,
        not the data."""
        n = self.store.erase_subject(tenant_id, subject_ref)
        self.store.audit(tenant_id, requested_by, "subject.erased", {"subject_ref_sha": sha(subject_ref)[:16],
                                                                      "events_deleted": n})
        return {"status": "erased", "events_deleted": n}

    def gate(self, tenant_id, assessment_id, version):
        """Publish gate for exactly the version being published. Block needs a named person and an override
        reason; warn needs a named person; thresholds can be set per assessment (settings.gate_thresholds)."""
        sc = self.fast_tier(tenant_id, assessment_id, version)
        w = self.store.world_get(tenant_id, "assessment", assessment_id, version)
        th = {**GATE_DEFAULTS, **(w["content"].get("settings", {}).get("gate_thresholds") or {})}
        reasons = [f"{name}: {s['reason']}" for name, s in sc["scores"].items() if s["status"] != "ok"]
        blocks = []
        rel = sc["scores"].get("reliability", {})
        if rel.get("status") == "ok":
            if rel["ci_high"] < th["block_if_reliability_upper_below"]:
                blocks.append(f"reliability: whole 95% interval below {th['block_if_reliability_upper_below']}")
            elif rel["ci_low"] < th["warn_if_reliability_lower_below"]:
                reasons.append(f"reliability: interval reaches below {th['warn_if_reliability_lower_below']}")
        reasons = blocks + reasons
        decision = "block" if blocks else "warn" if reasons else "approve"
        self.store.audit(tenant_id, "twin", "gate.decision",
                         {"assessment_id": assessment_id, "version": version, "decision": decision})
        return {"decision": decision, "reasons": reasons, "assessment_version": version, "scorecard": sc}

    def scorecard(self, tenant_id, assessment_id):
        w = self.store.world_get(tenant_id, "assessment", assessment_id)
        return self.fast_tier(tenant_id, assessment_id, w["version"]) if w else None

    def decide(self, tenant_id, proposal_id, decision, decided_by):
        if decision not in ("approved", "rejected") or not (decided_by or "").strip():
            raise ValueError("a decision needs approved/rejected and the name of the person deciding")
        if not self.store.decide_proposal(tenant_id, proposal_id, decision, decided_by.strip()):
            raise ValueError("proposal not found or already decided")
        self.store.audit(tenant_id, decided_by.strip(), "proposal.decided",
                         {"proposal_id": proposal_id, "decision": decision})
        return {"status": decision}


# ---------- HTTP ----------

def make_handler(twin):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def _send(self, code, obj):
            data = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _tenant(self, body):
            tenant_id, ts = self.headers.get("X-Tenant", ""), self.headers.get("X-Timestamp", "")
            t = twin.store.tenant(tenant_id)
            if not t or not ts.isdigit() or abs(time.time() - int(ts)) > MAX_CLOCK_SKEW_S:
                return None
            ok = hmac.compare_digest(sign(t[0], self.command, self.path, ts, body), self.headers.get("X-Signature", ""))
            return tenant_id if ok else None

        def _handle(self):
            body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
            tenant_id = self._tenant(body)
            if tenant_id is None:
                return self._send(401, {"error": "bad signature, timestamp or tenant"})
            parts = self.path.split("?")[0].strip("/").split("/")
            try:
                if self.command == "POST" and parts == ["v1", "events"]:
                    return self._send(200, twin.ingest(tenant_id, json.loads(body)))
                if self.command == "GET" and len(parts) == 4 and parts[:2] == ["v1", "assessments"]:
                    if parts[3] == "scorecard":
                        sc = twin.scorecard(tenant_id, parts[2])
                        return self._send(200, sc) if sc else self._send(404, {"error": "unknown assessment"})
                    if parts[3] == "proposals":
                        return self._send(200, twin.store.proposals(tenant_id, parts[2]))
                if self.command == "POST" and parts == ["v1", "consent"]:
                    req = json.loads(body)
                    return self._send(200, twin.consent(tenant_id, req["subject_ref"], req["streams"],
                                                        bool(req["granted"]), req.get("basis") or "candidate consent form"))
                if self.command == "POST" and parts == ["v1", "candidate_events"]:
                    return self._send(200, twin.candidate_events(tenant_id, json.loads(body)["events"]))
                if self.command == "POST" and len(parts) == 4 and parts[:2] == ["v1", "assessments"] \
                        and parts[3] == "integrity_review":
                    return self._send(200, twin.integrity_review(tenant_id, parts[2]))
                if self.command == "POST" and parts == ["v1", "appeals"]:
                    req = json.loads(body)
                    return self._send(200, twin.appeal(tenant_id, req.get("subject_ref"), req.get("session_id"),
                                                       req.get("text")))
                if self.command == "POST" and len(parts) == 4 and parts[:2] == ["v1", "subjects"] and parts[3] == "erase":
                    req = json.loads(body)
                    return self._send(200, twin.erase_subject(tenant_id, parts[2], req.get("requested_by") or "host"))
                if self.command == "POST" and len(parts) == 4 and parts[:2] == ["v1", "proposals"] \
                        and parts[3] == "decision" and parts[2].isdigit():
                    req = json.loads(body)
                    return self._send(200, twin.decide(tenant_id, int(parts[2]), req.get("decision"), req.get("decided_by")))
            except (SchemaError, KeyError, ValueError, TypeError) as e:
                return self._send(400, {"error": f"{type(e).__name__}: {e}"})
            self._send(404, {"error": "not found"})

        do_GET = do_POST = _handle
    return Handler


def serve(twin, port=0):
    return ThreadingHTTPServer(("127.0.0.1", port), make_handler(twin))
