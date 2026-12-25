"""Phase 1 tests. Run: python3 -m unittest discover -s tests -v"""
import tempfile
import os
import json
import threading
import time
import unittest
import urllib.request
from urllib.parse import urlencode

from host.plugin import Plugin, TwinError
from host.refhost import HostStore, parse_questions, serve as serve_host
from twin.gateway import Twin, serve as serve_twin
from twin.schema import SCHEMA_VERSION, SchemaError, estimate, inference_view, sign, validate
from twin.store import Store

SECRET = "x" * 64


def event(**over):
    ev = {"event_id": "e1", "tenant_id": "t1", "family": "editor", "type": "insert", "schema_version": SCHEMA_VERSION,
          "ts": 1.0, "payload": {"subject_ref": "c-001", "chars": 3}, "synthetic": True}
    ev.update(over)
    return ev


def start(server):
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{server.server_address[1]}"


class SchemaTests(unittest.TestCase):
    def test_valid_event_passes(self):
        validate(event())

    def test_missing_and_unknown_fields_rejected(self):
        ev = event()
        del ev["synthetic"]
        self.assertRaises(SchemaError, validate, ev)
        self.assertRaises(SchemaError, validate, event(extra=1))

    def test_types_and_family(self):
        self.assertRaises(SchemaError, validate, event(synthetic=1))
        self.assertRaises(SchemaError, validate, event(family="webcam"))
        self.assertRaises(SchemaError, validate, event(schema_version="2.0"))

    def test_candidate_event_needs_pseudonymous_subject(self):
        self.assertRaises(SchemaError, validate, event(payload={"chars": 3}))

    def test_inference_never_sees_synthetic_flag(self):
        self.assertNotIn("synthetic", inference_view(event()))

    def test_score_needs_interval(self):
        self.assertRaises(SchemaError, estimate, 0.5, None, 0.7)
        self.assertRaises(SchemaError, estimate, 0.9, 0.1, 0.7)
        self.assertEqual(estimate(0.5, 0.4, 0.6)["status"], "ok")


class StoreTests(unittest.TestCase):
    def setUp(self):
        self.s = Store()

    def test_audit_chain_and_append_only(self):
        for i in range(3):
            self.s.audit("t1", "a", "act", {"i": i})
        self.assertTrue(self.s.verify_audit())
        with self.assertRaises(Exception):
            self.s.q("UPDATE audit SET detail='{}' WHERE seq=2")
        self.s.q("DROP TRIGGER audit_no_update")          # simulate an attacker with raw DB access
        self.s.q("UPDATE audit SET detail='{\"i\":9}' WHERE seq=2")
        self.assertFalse(self.s.verify_audit())

    def test_world_versions_are_immutable(self):
        v1, h1, new1 = self.s.world_put("t1", "assessment", "a", {"x": 1})
        v1b, _, new1b = self.s.world_put("t1", "assessment", "a", {"x": 1})
        v2, h2, _ = self.s.world_put("t1", "assessment", "a", {"x": 2})
        self.assertEqual((v1, new1, v1b, new1b, v2), (1, True, 1, False, 2))
        self.assertEqual(self.s.world_get("t1", "assessment", "a", 1)["content"], {"x": 1})
        self.assertEqual(self.s.world_get("t1", "assessment", "a")["content"], {"x": 2})
        self.assertIsNone(self.s.world_get("t2", "assessment", "a"))


class TwinTests(unittest.TestCase):
    def setUp(self):
        self.s = Store()
        self.s.add_tenant("t1", SECRET, "refhost")
        self.t = Twin(self.s)

    def test_missing_consent_drops_stream_and_logs_it(self):
        r = self.t.ingest("t1", None, event=event())
        self.assertEqual(r["status"], "dropped")
        self.assertEqual(self.s.q("SELECT COUNT(*) FROM events")[0][0], 0)
        self.assertEqual(self.s.audit_records("t1")[-1]["action"], "stream.dropped")

    def test_synthetic_session_uses_same_path_with_consent(self):
        self.s.set_consent("t1", "c-001", "editor", True, "synthetic generator")
        self.assertEqual(self.t.ingest("t1", None, event=event())["status"], "accepted")
        self.assertEqual(self.t.ingest("t1", None, event=event())["status"], "duplicate")

    def test_event_for_other_tenant_rejected(self):
        self.assertRaises(SchemaError, self.t.ingest, "t1", None, event(tenant_id="t2"))

    def test_proposal_needs_named_person(self):
        self.t.ingest("t1", {"event_id": "d1", "ts": 1, "kind": "draft_saved", "assessment": {
            "id": "a", "title": "A", "config": {}, "questions": [
                {"qid": "q1", "topic": "x", "text": "y", "key": "", "time_limit": None}]}})
        pid = self.s.proposals("t1", "a")[0]["proposal_id"]
        self.assertRaises(ValueError, self.t.decide, "t1", pid, "approved", " ")
        self.assertRaises(ValueError, self.t.decide, "t1", pid, "auto", "Ann")
        self.t.decide("t1", pid, "approved", "Ann")
        self.assertRaises(ValueError, self.t.decide, "t1", pid, "rejected", "Ann")   # already decided


class GatewayHttpTests(unittest.TestCase):
    def setUp(self):
        self.s = Store()
        self.s.add_tenant("t1", SECRET, "refhost")
        self.s.add_tenant("t2", "y" * 64, "refhost")
        self.srv = serve_twin(Twin(self.s))
        self.url = start(self.srv)
        self.p1 = Plugin(self.url, "t1", SECRET)

    def tearDown(self):
        self.srv.shutdown()
        self.srv.server_close()

    def doc(self):
        return {"id": "a1", "title": "A", "config": {}, "questions": [
            {"qid": "q1", "topic": "py", "text": "?", "key": "k", "time_limit": 60}]}

    def test_bad_signature_rejected(self):
        with self.assertRaises(TwinError) as cm:
            Plugin(self.url, "t1", "wrong")._call("GET", "/v1/assessments/a1/scorecard")
        self.assertEqual(cm.exception.code, 401)

    def test_stale_timestamp_rejected(self):
        ts = str(int(time.time()) - 3600)
        req = urllib.request.Request(self.url + "/v1/assessments/a1/scorecard", headers={
            "X-Tenant": "t1", "X-Timestamp": ts, "X-Signature": sign(SECRET, "GET", "/v1/assessments/a1/scorecard", ts, b"")})
        with self.assertRaises(urllib.error.HTTPError) as cm:
            urllib.request.urlopen(req)
        cm.exception.close()
        self.assertEqual(cm.exception.code, 401)

    def test_tenant_isolation(self):
        self.p1.draft_saved(self.doc())
        p2 = Plugin(self.url, "t2", "y" * 64)
        self.assertIsNone(p2.scorecard("a1"))                     # 404 for another tenant
        self.assertEqual(p2.proposals("a1"), [])
        self.assertIsNotNone(self.p1.scorecard("a1"))

    def test_outbox_survives_a_host_restart(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "outbox.json")
            Plugin("http://127.0.0.1:9", "t1", SECRET, timeout=0.5, outbox_path=path).published("a1", "warn", "me", "")
            self.assertEqual(len(Plugin("http://127.0.0.1:9", "t1", SECRET, outbox_path=path).outbox), 1)

    def test_degraded_mode_and_outbox(self):
        dead = Plugin("http://127.0.0.1:9", "t1", SECRET, timeout=0.5)
        self.assertTrue(dead.draft_saved(self.doc())["degraded"])
        g = dead.publish_requested(self.doc())
        self.assertEqual((g["decision"], g["degraded"]), ("warn", True))
        self.assertEqual(len(dead.outbox), 2)
        dead.url = self.url                                        # twin comes back
        dead.draft_saved(self.doc())
        self.assertEqual(dead.outbox, [])
        self.assertEqual(self.s.q("SELECT COUNT(*) FROM events WHERE tenant_id='t1'")[0][0], 3)


    def test_rejected_event_does_not_block_later_events(self):
        bad = self.doc()
        del bad["questions"]
        with self.assertRaises(TwinError) as cm:
            self.p1._event("draft_saved", assessment=bad)
        self.assertEqual((cm.exception.code, self.p1.outbox), (400, []))
        self.assertIsNotNone(self.p1.draft_saved(self.doc()).get("assessment_version"))


class EndToEnd(unittest.TestCase):
    """Phase 1 exit test: a draft event flows end to end."""

    def setUp(self):
        self.s = Store()
        self.s.add_tenant("t1", SECRET, "refhost")
        self.twin = Twin(self.s)
        self.tsrv = serve_twin(self.twin)
        self.plugin = Plugin(start(self.tsrv), "t1", SECRET)
        self.host = HostStore()
        self.hsrv = serve_host(self.host, self.plugin)
        self.base = start(self.hsrv)

    def tearDown(self):
        for srv in (self.tsrv, self.hsrv):
            srv.shutdown()
            srv.server_close()

    def post(self, path, **form):
        req = urllib.request.Request(self.base + path, data=urlencode(form).encode(), method="POST")
        with urllib.request.urlopen(req) as r:
            return r.read().decode()

    def test_draft_flows_end_to_end(self):
        self.post("/new", title="Backend screen")
        aid = self.host.all()[0][0]["id"]

        # 1. author saves a draft in the host editor
        page = self.post(f"/a/{aid}/save", title="Backend screen",
                         questions="python | Reverse a string | s[::-1] | 300\nsql | Count rows in t |  | 120")
        # 2. the twin received one real (non-synthetic) draft event and versioned the world model
        self.assertEqual(self.s.q("SELECT family, type, synthetic FROM events"), [("host.draft", "draft_saved", 0)])
        w = self.s.world_get("t1", "assessment", aid)
        self.assertEqual((w["version"], len(w["content"]["items"])), (1, 2))
        # 3. the panel in the host shows the versioned scorecard, honestly empty
        self.assertIn("assessment version 1", page)
        self.assertIn("Insufficient evidence", page)
        self.assertIn("420 s", page)
        # 4. cost tracked and cache used (panel re-read hits the cache)
        runs = self.s.runs("t1")
        self.assertEqual(runs[0][:3], ("draft_scorecard", "fast", 0))
        self.assertTrue(any(r[2] == 1 for r in runs))
        # 5. recommendation flows back and needs a named person
        props = self.s.proposals("t1", aid)
        self.assertEqual([(p["body"]["item_id"], p["status"]) for p in props], [("q2", "pending")])
        self.post(f"/a/{aid}/proposals/{props[0]['proposal_id']}", decision="approved", decided_by="Reviewer A")
        self.assertEqual(self.s.proposals("t1", aid)[0]["decided_by"], "Reviewer A")
        # 6. publish gate warns without evidence; publishing needs a named acknowledgement
        page = self.post(f"/a/{aid}/publish")
        self.assertIn("Publish gate: warn", page)
        self.assertEqual(self.host.get(aid)[1], "draft")
        self.post(f"/a/{aid}/publish", ack_name="Author B")
        self.assertEqual(self.host.get(aid)[1], "published")
        # 7. audit log is complete and intact
        actions = [r["action"] for r in self.s.audit_records("t1")]
        for a in ("event.received", "world.version", "proposal.created", "proposal.decided",
                  "gate.decision", "assessment.published"):
            self.assertIn(a, actions)
        published = [r for r in self.s.audit_records("t1") if r["action"] == "assessment.published"][0]
        self.assertEqual((published["actor"], published["detail"]["gate_decision"]), ("Author B", "warn"))
        self.assertTrue(self.s.verify_audit())
        # 8. stale-score protection: an edit makes a new version and a new score
        page = self.post(f"/a/{aid}/save", title="Backend screen",
                         questions="python | Reverse a string | s[::-1] | 300")
        self.assertIn("assessment version 2", page)
        # 9. traceability: the stored score regenerates exactly from data version, model version and seed
        sc = self.twin.scorecard("t1", aid)
        self.assertEqual(self.twin.regenerate("t1", sc), sc)

    def test_bad_question_line_shows_error_and_sends_nothing(self):
        self.post("/new", title="X")
        aid = self.host.all()[0][0]["id"]
        page = self.post(f"/a/{aid}/save", title="X", questions="only two | parts")
        self.assertIn("Line 1: expected", page)
        self.assertEqual(self.s.q("SELECT COUNT(*) FROM events")[0][0], 0)


class ParseTests(unittest.TestCase):
    def test_parse_questions(self):
        q = parse_questions("a | b | c | 30\n\nd | e |  | ")
        self.assertEqual([(x["qid"], x["key"], x["time_limit"]) for x in q], [("q1", "c", 30), ("q2", "", None)])
        self.assertRaises(ValueError, parse_questions, "a | b | c | soon")


if __name__ == "__main__":
    unittest.main()
