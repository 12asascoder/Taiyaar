"""Phase 3b tests: candidate session player end to end, retention, collusion, harvesting."""
import json
from pathlib import Path
import numpy as np
import threading
import unittest
import urllib.parse
import urllib.request

from host.plugin import Plugin
from host.refhost import HostStore, serve as serve_host
from twin import adversary as A, integrity as I
from twin.gateway import Twin, serve as serve_twin
from twin.store import Store


def start(server):
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{server.server_address[1]}"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


class PlayerTests(unittest.TestCase):
    def setUp(self):
        self.s = Store()
        self.s.add_tenant("t1", "sec", "refhost")
        self.twin = Twin(self.s)
        self.tsrv = serve_twin(self.twin)
        self.plugin = Plugin(start(self.tsrv), "t1", "sec")
        self.host = HostStore()
        self.hsrv = serve_host(self.host, self.plugin)
        self.base = start(self.hsrv)
        self.opener = urllib.request.build_opener(NoRedirect)

    def tearDown(self):
        for s in (self.tsrv, self.hsrv):
            s.shutdown()
            s.server_close()

    def post(self, path, data=None, raw=None, ctype="application/x-www-form-urlencoded"):
        body = raw if raw is not None else urllib.parse.urlencode(data or {}).encode()
        req = urllib.request.Request(self.base + path, data=body, headers={"Content-Type": ctype})
        try:
            with self.opener.open(req) as r:
                return r.status, r.headers.get("Location"), r.read().decode()
        except urllib.error.HTTPError as e:
            with e:
                return e.code, e.headers.get("Location"), e.read().decode()

    def get(self, path):
        with urllib.request.urlopen(self.base + path) as r:
            return r.read().decode()

    def test_consent_events_submit_appeal(self):
        self.post("/new", {"title": "Screen"})
        aid = self.host.all()[0][0]["id"]
        self.post(f"/a/{aid}/save", {"title": "Screen", "questions": "python | Reverse s | s[::-1] | 300"})
        self.assertIn("timing and amounts", self.get(f"/take/{aid}"))
        code, loc, _ = self.post(f"/take/{aid}/start", {})                 # no consent box ticked
        self.assertEqual(code, 200)
        code, loc, _ = self.post(f"/take/{aid}/start", {"consent": "yes"})
        self.assertEqual(code, 303)
        subject = loc.split("/")[3]
        self.assertTrue(self.s.has_consent("t1", subject, "editor"))
        page = self.get(loc)
        self.assertIn("keydown", page)
        self.assertNotIn("e.key)", page)                                    # key identities are never sent
        sid = f"{subject}-q1"
        evs = [{"event_id": f"x-{i}", "family": f, "type": t, "ts": 1000.0 + i,
                "payload": {"item_id": "q1", "subject_ref": "spoofed", "synthetic": True, **p}}
               for i, (f, t, p) in enumerate([("session", "started", {}), ("editor", "insert",
                                              {"n": 12, "via": "key", "key_ms_mean": 160.0, "key_ms_sd": 70.0}),
                                             ("editor", "insert", {"n": 300, "via": "paste"}),
                                             ("focus", "blur", {}), ("focus", "focus", {})])]
        evs.append({"event_id": "bad", "family": "host.draft", "type": "x", "ts": 1.0, "payload": {"item_id": "q1"}})
        code, _, body = self.post(f"/take/{aid}/{subject}/events", raw=json.dumps({"events": evs}).encode(),
                                  ctype="application/json")
        self.assertEqual((code, json.loads(body)["accepted"]), (200, 5))
        rows = self.s.q("SELECT payload, synthetic FROM events WHERE family IN ('editor','focus','session')")
        for payload, synthetic in rows:
            p = json.loads(payload)
            self.assertEqual((p["subject_ref"], p["session_id"], synthetic), (subject, sid, 0))
        code, loc, _ = self.post(f"/take/{aid}/{subject}/0/submit", {"answer": "s[::-1]"})
        self.assertTrue(loc.endswith("/done"))
        resp = [json.loads(p) for (p,) in self.s.q("SELECT payload FROM events WHERE type='response'")]
        self.assertEqual(resp[0]["correct"], 1)
        r = self.twin.integrity_review("t1", aid)
        self.assertEqual(r["n_sessions"], 1)
        _, _, page = self.post(f"/take/{aid}/{subject}/appeal", {"session_id": sid, "text": "I pasted my own notes."})
        self.assertIn("sent to a person", page)
        self.assertEqual([p["kind"] for p in self.s.proposals("t1", aid) if p["kind"] == "appeal"], ["appeal"])

    def test_exam_continues_when_twin_is_down(self):
        self.post("/new", {"title": "Screen"})
        aid = self.host.all()[0][0]["id"]
        self.post(f"/a/{aid}/save", {"title": "Screen", "questions": "python | Q | k | 60"})
        self.tsrv.shutdown()
        self.tsrv.server_close()
        self.tsrv = serve_twin(self.twin)                                    # placeholder so tearDown works
        start(self.tsrv)
        self.plugin.url = "http://127.0.0.1:9"                               # nothing listens here
        code, loc, _ = self.post(f"/take/{aid}/start", {"consent": "yes"})
        self.assertEqual(code, 303)
        self.assertIn("Your answer", self.get(loc))
        code, loc, _ = self.post(loc.replace(self.base, "") + "/submit", {"answer": "x"})
        self.assertEqual(code, 303)


class RetentionTests(unittest.TestCase):
    def test_old_candidate_events_deleted_host_events_kept(self):
        s = Store()
        s.add_tenant("t", "s", "refhost")
        tw = Twin(s)
        ev, _ = A.cohort(1, 0.0, seed=1)[0]
        for fam in ("editor", "focus", "session"):
            s.set_consent("t", ev[0]["payload"]["subject_ref"], fam, True, "synthetic generator")
        for e in ev:
            tw.ingest("t", None, event={**e, "tenant_id": "t"})
        s.insert_event({"event_id": "h1", "tenant_id": "t", "family": "host.draft", "type": "draft_saved",
                        "schema_version": "1.0", "ts": 0.0, "payload": {}, "synthetic": False})
        out = tw.apply_retention("t", 30, now=100 * 86400)
        self.assertEqual(out["events_deleted"], len(ev))
        self.assertEqual(s.q("SELECT event_id FROM events"), [("h1",)])
        self.assertTrue(s.verify_audit())


class CollusionHarvestTests(unittest.TestCase):
    def test_ring_found_honest_mostly_not(self):
        rows = A.collusion_cohort(200, 5, seed=4)
        pairs = I.collusion_pairs([(a, b, c, d) for a, b, c, d, _ in rows], 0.34)
        lab = {a: l for a, _, _, _, l in rows}
        ring_pairs = [p for p in pairs if lab[p["a"]] == lab[p["b"]] != "honest"]
        self.assertGreater(len(ring_pairs), 0)
        self.assertLess(len(pairs) - len(ring_pairs), 0.1 * len(pairs) + 3)
        self.assertIn("overlap", pairs[0]["evidence"])

    def test_harvesting_rule(self):
        acc = A.harvesting_accounts(500, 20, seed=5)
        flagged = {a[0] for a in I.harvesting_flags(acc)}
        self.assertGreater(sum(a[0] in flagged for a in acc if a[4] == "TC-15"), 15)
        self.assertLessEqual(sum(a[0] in flagged for a in acc if a[4] == "honest"), 2)


class RecorderTests(unittest.TestCase):
    def setUp(self):
        import tempfile
        from host import recorder
        self.R = recorder
        self.dir = tempfile.mkdtemp()
        self.hsrv = serve_host(HostStore(), Plugin("http://127.0.0.1:9", "t", "s"), record_dir=self.dir)
        self.base = start(self.hsrv)
        self.opener = urllib.request.build_opener(NoRedirect)

    def tearDown(self):
        import shutil
        self.hsrv.shutdown()
        self.hsrv.server_close()
        shutil.rmtree(self.dir)

    post = PlayerTests.post

    def test_consent_clip_load_withdraw(self):
        R = self.R
        self.assertEqual(self.post("/record/start", {})[0], 200)               # no consent: form again
        code, loc, _ = self.post("/record/start", {"consent": "yes", "glasses": "yes"})
        rid = loc.rsplit("/", 1)[1]
        self.assertEqual(json.loads(Path(f"{self.dir}/{rid}/consent.json").read_text())["glasses"], True)
        frames = np.random.default_rng(0).integers(0, 255, (10, R.H, R.W), dtype=np.uint8)
        audio = (np.sin(np.arange(R.SR) / 8) * 9000).astype("<i2")
        self.assertEqual(self.post(f"/record/{rid}/clip/honest/video?frames=10", raw=frames.tobytes(),
                                   ctype="application/octet-stream")[0], 200)
        self.assertEqual(self.post(f"/record/{rid}/clip/honest/audio", raw=audio.tobytes(),
                                   ctype="application/octet-stream")[0], 200)
        for bad in (f"/record/{rid}/clip/../../x/video?frames=10", f"/record/{rid}/clip/emotion/video?frames=10",
                    "/record/rec-000000000000/clip/honest/video?frames=10", f"/record/{rid}/clip/honest/video?frames=9"):
            self.assertIn(self.post(bad, raw=frames.tobytes(), ctype="application/octet-stream")[0], (400, 404), bad)
        (consent, scn, f, a), = list(R.load(self.dir))
        self.assertEqual((scn, f.shape), ("honest", (10, R.H, R.W)))
        self.assertTrue(np.array_equal(f, frames))
        self.assertAlmostEqual(float(a[5]), audio[5] / 32768, places=6)
        self.assertIn("deleted", self.post(f"/record/{rid}/withdraw", {})[2])
        self.assertEqual(list(R.load(self.dir)), [])


class PageConfigTests(unittest.TestCase):
    def test_script_config_is_valid_json(self):
        """Regression: config inside <script type=application/json> must not be HTML-escaped (browsers don't decode it)."""
        from host import recorder
        from host.refhost import render_item
        doc = {"id": "a1", "title": "T", "questions": [{"qid": "q1", "topic": "t", "text": "</script><b>", "key": "k"}]}
        for page in (render_item(doc, "cand-x", 0), recorder.render_session("rec-0123456789ab")):
            cfg = page.split("id='cfg'>", 1)[1].split("</script>", 1)[0]
            self.assertIsInstance(json.loads(cfg), dict)
