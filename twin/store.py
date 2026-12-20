"""Twin storage: events, hash-chained audit log, versioned world model, consent,
result cache, run cost records and proposals. Every row is keyed by tenant."""
import hashlib
import json
import sqlite3
import threading
import time

DDL = """
CREATE TABLE IF NOT EXISTS tenants(tenant_id TEXT PRIMARY KEY, secret TEXT NOT NULL, host TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events(event_id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, family TEXT, type TEXT,
  schema_version TEXT, ts REAL, payload TEXT, synthetic INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL, tenant_id TEXT, actor TEXT,
  action TEXT, detail TEXT, prev_hash TEXT, hash TEXT);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit
  BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit
  BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TABLE IF NOT EXISTS world(tenant_id TEXT, kind TEXT, key TEXT, version INTEGER, content TEXT,
  content_hash TEXT, ts REAL, PRIMARY KEY(tenant_id, kind, key, version));
CREATE TABLE IF NOT EXISTS consent(tenant_id TEXT, subject_ref TEXT, stream TEXT, granted INTEGER, basis TEXT,
  ts REAL, PRIMARY KEY(tenant_id, subject_ref, stream));
CREATE TABLE IF NOT EXISTS cache(cache_key TEXT PRIMARY KEY, tenant_id TEXT, result TEXT);
CREATE TABLE IF NOT EXISTS runs(run_id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id TEXT, scenario TEXT,
  tier TEXT, cache_key TEXT, cache_hit INTEGER, wall_ms REAL, cpu_ms REAL, ts REAL);
CREATE TABLE IF NOT EXISTS proposals(proposal_id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id TEXT,
  assessment_id TEXT, assessment_version INTEGER, kind TEXT, body TEXT, status TEXT DEFAULT 'pending',
  decided_by TEXT, decided_at REAL);
"""


def canon(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"))


def sha(text):
    return hashlib.sha256(text.encode()).hexdigest()


class Store:
    # ponytail: one SQLite connection behind one lock; move to Postgres if write load needs it
    def __init__(self, path=":memory:"):
        self.db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.lock = threading.RLock()
        self.db.executescript(DDL)

    def __del__(self):
        self.db.close()

    def q(self, sql, args=()):
        with self.lock:
            return self.db.execute(sql, args).fetchall()

    # tenants
    def add_tenant(self, tenant_id, secret, host):
        self.q("INSERT INTO tenants VALUES(?,?,?)", (tenant_id, secret, host))

    def tenant(self, tenant_id):
        rows = self.q("SELECT secret, host FROM tenants WHERE tenant_id=?", (tenant_id,))
        return rows[0] if rows else None

    # events (idempotent on event_id)
    def insert_event(self, ev):
        with self.lock:
            try:
                self.db.execute("INSERT INTO events VALUES(?,?,?,?,?,?,?,?)",
                                (ev["event_id"], ev["tenant_id"], ev["family"], ev["type"],
                                 ev["schema_version"], ev["ts"], canon(ev["payload"]), int(ev["synthetic"])))
                return True
            except sqlite3.IntegrityError:
                return False

    # audit log: each record hashes the previous one
    def audit(self, tenant_id, actor, action, detail):
        with self.lock:
            prev = self.db.execute("SELECT hash FROM audit ORDER BY seq DESC LIMIT 1").fetchone()
            prev = prev[0] if prev else "0" * 64
            ts, detail_text = time.time(), canon(detail)
            h = sha(prev + canon([ts, tenant_id, actor, action, detail_text]))
            self.db.execute("INSERT INTO audit(ts,tenant_id,actor,action,detail,prev_hash,hash) VALUES(?,?,?,?,?,?,?)",
                            (ts, tenant_id, actor, action, detail_text, prev, h))
            return h

    def verify_audit(self):
        prev = "0" * 64
        for ts, tenant_id, actor, action, detail, prev_hash, h in self.q(
                "SELECT ts,tenant_id,actor,action,detail,prev_hash,hash FROM audit ORDER BY seq"):
            if prev_hash != prev or h != sha(prev + canon([ts, tenant_id, actor, action, detail])):
                return False
            prev = h
        return True

    def audit_records(self, tenant_id):
        return [{"action": a, "actor": b, "detail": json.loads(c)} for a, b, c in self.q(
            "SELECT action, actor, detail FROM audit WHERE tenant_id=? ORDER BY seq", (tenant_id,))]

    # world model: immutable versions; identical content does not create a new version
    def world_put(self, tenant_id, kind, key, content):
        with self.lock:
            text = canon(content)
            h = sha(text)
            row = self.db.execute("SELECT version, content_hash FROM world WHERE tenant_id=? AND kind=? AND key=? "
                                  "ORDER BY version DESC LIMIT 1", (tenant_id, kind, key)).fetchone()
            if row and row[1] == h:
                return row[0], h, False
            version = (row[0] if row else 0) + 1
            self.db.execute("INSERT INTO world VALUES(?,?,?,?,?,?,?)", (tenant_id, kind, key, version, text, h, time.time()))
            return version, h, True

    def world_get(self, tenant_id, kind, key, version=None):
        sql = "SELECT version, content, content_hash FROM world WHERE tenant_id=? AND kind=? AND key=?"
        args = [tenant_id, kind, key]
        if version is not None:
            sql, args = sql + " AND version=?", args + [version]
        rows = self.q(sql + " ORDER BY version DESC LIMIT 1", args)
        if not rows:
            return None
        return {"version": rows[0][0], "content": json.loads(rows[0][1]), "content_hash": rows[0][2]}

    # consent per (subject, stream)
    def set_consent(self, tenant_id, subject_ref, stream, granted, basis):
        self.q("INSERT OR REPLACE INTO consent VALUES(?,?,?,?,?,?)",
               (tenant_id, subject_ref, stream, int(granted), basis, time.time()))

    def has_consent(self, tenant_id, subject_ref, stream):
        rows = self.q("SELECT granted FROM consent WHERE tenant_id=? AND subject_ref=? AND stream=?",
                      (tenant_id, subject_ref, stream))
        return bool(rows and rows[0][0])

    # cache and cost
    def cache_get(self, tenant_id, key):
        rows = self.q("SELECT result FROM cache WHERE cache_key=? AND tenant_id=?", (key, tenant_id))
        return json.loads(rows[0][0]) if rows else None

    def cache_put(self, tenant_id, key, result):
        self.q("INSERT OR REPLACE INTO cache VALUES(?,?,?)", (key, tenant_id, canon(result)))

    def record_run(self, tenant_id, scenario, tier, key, hit, wall_ms, cpu_ms):
        self.q("INSERT INTO runs(tenant_id,scenario,tier,cache_key,cache_hit,wall_ms,cpu_ms,ts) VALUES(?,?,?,?,?,?,?,?)",
               (tenant_id, scenario, tier, key, int(hit), wall_ms, cpu_ms, time.time()))

    def runs(self, tenant_id):
        return self.q("SELECT scenario, tier, cache_hit, wall_ms, cpu_ms FROM runs WHERE tenant_id=? ORDER BY run_id",
                      (tenant_id,))

    # proposals: recommendations a person must approve
    def erase_subject(self, tenant_id, subject_ref):
        with self.lock:
            ids = [r[0] for r in self.db.execute("SELECT event_id, payload FROM events WHERE tenant_id=?", (tenant_id,))
                   if json.loads(r[1]).get("subject_ref") == subject_ref]
            self.db.executemany("DELETE FROM events WHERE event_id=?", [(i,) for i in ids])
            self.db.execute("DELETE FROM consent WHERE tenant_id=? AND subject_ref=?", (tenant_id, subject_ref))
            return len(ids)

    def add_proposal(self, tenant_id, assessment_id, version, kind, body):
        with self.lock:
            cur = self.db.execute("INSERT INTO proposals(tenant_id,assessment_id,assessment_version,kind,body) "
                                  "VALUES(?,?,?,?,?)", (tenant_id, assessment_id, version, kind, canon(body)))
            return cur.lastrowid

    def proposals(self, tenant_id, assessment_id):
        cols = ("proposal_id", "assessment_version", "kind", "body", "status", "decided_by")
        rows = self.q("SELECT proposal_id,assessment_version,kind,body,status,decided_by FROM proposals "
                      "WHERE tenant_id=? AND assessment_id=? ORDER BY proposal_id", (tenant_id, assessment_id))
        return [dict(zip(cols, r[:3] + (json.loads(r[3]),) + r[4:])) for r in rows]

    def decide_proposal(self, tenant_id, proposal_id, decision, decided_by):
        with self.lock:
            cur = self.db.execute("UPDATE proposals SET status=?, decided_by=?, decided_at=? WHERE proposal_id=? "
                                  "AND tenant_id=? AND status='pending'",
                                  (decision, decided_by, time.time(), proposal_id, tenant_id))
            return cur.rowcount == 1
