"""Reference host: a minimal assessment platform to integrate against, because no
real host exists yet (decision D-003). It owns its own data; the twin plugin only
receives events and shows results."""
import html
import json
import os
import sqlite3
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs

from host import recorder
from host.plugin import TwinError

QUESTION_FORMAT = "topic | question | answer key | time limit in seconds"


class HostStore:
    def __init__(self, path=":memory:"):
        self.db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.lock = threading.Lock()
        self.db.execute("CREATE TABLE IF NOT EXISTS assessments(id TEXT PRIMARY KEY, doc TEXT, status TEXT)")

    def get(self, aid):
        with self.lock:
            row = self.db.execute("SELECT doc, status FROM assessments WHERE id=?", (aid,)).fetchone()
        return (json.loads(row[0]), row[1]) if row else (None, None)

    def put(self, doc, status):
        with self.lock:
            self.db.execute("INSERT OR REPLACE INTO assessments VALUES(?,?,?)", (doc["id"], json.dumps(doc), status))

    def all(self):
        with self.lock:
            rows = self.db.execute("SELECT doc, status FROM assessments ORDER BY rowid").fetchall()
        return [(json.loads(d), s) for d, s in rows]


def parse_questions(text):
    questions = []
    for n, line in enumerate((l for l in text.splitlines() if l.strip()), start=1):
        parts = [p.strip() for p in line.split("|")]
        if len(parts) != 4 or not parts[0] or not parts[1]:
            raise ValueError(f"Line {n}: expected '{QUESTION_FORMAT}'.")
        topic, text_, key, limit = parts
        if limit and not limit.isdigit():
            raise ValueError(f"Line {n}: time limit must be a whole number of seconds.")
        questions.append({"qid": f"q{n}", "topic": topic, "text": text_, "key": key,
                          "time_limit": int(limit) if limit else None})
    return questions


def questions_text(doc):
    return "\n".join(f"{q['topic']} | {q['text']} | {q['key']} | {q['time_limit'] or ''}" for q in doc["questions"])


e = html.escape

CSS = """body{font:15px/1.5 system-ui,sans-serif;margin:0;color:#1d1d1f;background:#f6f6f4}
header{background:#1d1d1f;color:#fff;padding:10px 24px}header a{color:#fff}
main{display:grid;grid-template-columns:1fr 380px;gap:24px;padding:24px;max-width:1200px}
section,aside{background:#fff;border:1px solid #ddd;border-radius:8px;padding:16px;margin-bottom:16px}
aside{border-color:#4b5bd6}label{display:block;font-weight:600;margin-top:8px}
input,select,textarea{width:100%;box-sizing:border-box;font:inherit;padding:6px;margin-top:4px}
textarea{min-height:160px;font-family:ui-monospace,monospace;font-size:13px}button{margin-top:10px;padding:6px 14px;font:inherit}
.msg{border-left:4px solid #4b5bd6;background:#eef0ff;padding:8px 12px;margin-bottom:16px}
.warn{border-left-color:#b26a00;background:#fff4e0}table{width:100%;border-collapse:collapse}
td{border-top:1px solid #eee;padding:4px 2px;vertical-align:top}.ie{color:#8a5a00}.meta{color:#555;font-size:12px}"""


def page(title, body):
    return (f"<!doctype html><html lang='en'><head><meta charset='utf-8'><title>{e(title)}</title>"
            f"<style>{CSS}</style></head><body><header><a href='/'>Reference host</a></header>{body}</body></html>")


def _fmt(s):
    return f"{s['value']:.3g} [{s['ci_low']:.3g}, {s['ci_high']:.3g}]"


def _simulated(s):
    sim = s.get("simulated")
    if not sim:
        return ""
    rows = []
    for k, v in sim.items():
        if isinstance(v, dict) and "value" in v:
            rows.append(f"{k.replace('_', ' ')} {_fmt(v)}")
        elif isinstance(v, dict):
            rows += [f"{k.replace('_', ' ')} {c} {_fmt(x)}" for c, x in v.items()]
        elif isinstance(v, float):
            rows.append(f"{k.replace('_', ' ')} {v:.2f}")
        else:
            rows.append(f"{k.replace('_', ' ')} {e(str(v))}")
    lim = f"<br>{e(s['limitation'])}" if s.get("limitation") else ""
    return f"<details><summary>Simulated only (synthetic sessions)</summary><p class='meta'>{'<br>'.join(rows)}{lim}</p></details>"


def render_panel(sc, proposals, aid):
    out = ["<aside aria-label='Digital twin panel'><h2>Digital twin</h2>"]
    if sc and sc.get("degraded"):
        age = f" Showing the last known scorecard from {sc['age_s']} s ago." if sc["last_known"] else ""
        out.append(f"<p class='msg warn' role='status'>Twin unavailable: {e(sc['error'])}.{age}</p>")
        sc = sc["last_known"]
    if not sc:
        out.append("<p>Not scored yet. Save the draft to get a scorecard.</p></aside>")
        return "".join(out)
    out.append(f"<p class='meta'>Fast tier · assessment version {sc['assessment_version']} · data "
               f"{e(sc['data_version'][:12])} · model {e(sc['model_version'])} · seed {sc['seed']}</p>")
    f = sc["facts"]
    out.append(f"<p>{f['n_items']} items · total time limit {f['total_time_limit_s']} s</p><table>")
    if sc.get("note"):
        out.append(f"<p class='msg warn' role='note'>{e(sc['note'])}</p>")
    for name, s in sc["scores"].items():
        val = (f"{_fmt(s)} <span class='meta'>95% interval · {e(s.get('meaning', ''))}</span>"
               if s["status"] == "ok" else f"<span class='ie'>Insufficient evidence</span>: {e(s['reason'])}"
               + _simulated(s))
        out.append(f"<tr><td>{e(name.replace('_', ' ').capitalize())}</td><td>{val}</td></tr>")
    out.append("</table>")
    if sc.get("items"):
        out.append("<h3>Items</h3><table><tr><td>Item</td><td>Difficulty</td><td>Discrimination</td></tr>")
        for it in sc["items"]:
            out.append(f"<tr><td>{e(it['item_id'])}</td><td>{_fmt(it['difficulty'])}</td>"
                       f"<td>{_fmt(it['discrimination'])}</td></tr>")
        out.append("</table>")
    out.append(f"<h3>Candidate sessions</h3><p><a href='/take/{e(aid)}'>Open the candidate page</a></p>"
               f"<form method='post' action='/a/{e(aid)}/integrity'><button>Run integrity review</button></form>")
    out.append("<h3>Recommendations</h3><p class='meta'>Nothing changes until a person approves it.</p>")
    if not proposals:
        out.append("<p>None.</p>")
    for p in proposals:
        b = p["body"]
        what = b.get("item_id") or b.get("session_id") or ""
        why = b.get("reason") or "; ".join(b.get("evidence", [])) or b.get("text", "")
        out.append(f"<div><p>{e(p['kind'].replace('_', ' '))} · {e(what)}: {e(why)} "
                   f"<span class='meta'>(version {p['assessment_version']}, {e(p['status'])}"
                   f"{' by ' + e(p['decided_by']) if p['decided_by'] else ''})</span></p>")
        if p["status"] == "pending":
            out.append(f"<form method='post' action='/a/{e(aid)}/proposals/{p['proposal_id']}'>"
                       f"<label>Your name<input name='decided_by' required></label>"
                       f"<button name='decision' value='approved'>Approve</button> "
                       f"<button name='decision' value='rejected'>Reject</button></form>")
        out.append("</div>")
    out.append("</aside>")
    return "".join(out)


def render_editor(doc, status, panel, msg=None, warn=False):
    c = doc["config"]
    opts = "".join(f"<option{' selected' if c.get('proctoring') == o else ''}>{o}</option>" for o in ("off", "basic"))
    note = f"<p class='msg{' warn' if warn else ''}' role='status'>{e(msg)}</p>" if msg else ""
    return page(doc["title"], f"""<main><div>{note}<h1>{e(doc['title'])} <small>({e(status)})</small></h1>
<section><h2>Editor</h2><form method='post' action='/a/{e(doc['id'])}/save'>
<label>Title<input name='title' value='{e(doc['title'])}' required></label>
<label>Questions, one per line: <code>{e(QUESTION_FORMAT)}</code>
<textarea name='questions'>{e(questions_text(doc))}</textarea></label><button>Save draft</button></form></section>
<section><h2>Settings</h2><form method='post' action='/a/{e(doc['id'])}/settings'>
<label>Cutoff score<input name='cutoff' type='number' min='0' value='{e(str(c.get('cutoff') or ''))}'></label>
<label>Proctoring<select name='proctoring'>{opts}</select></label><button>Save settings</button></form></section>
<section><h2>Publish</h2><form method='post' action='/a/{e(doc['id'])}/publish'>
<label>Your name (needed if the twin warns)<input name='ack_name'></label>
<label>Override reason (needed if the twin blocks)<input name='override_reason'></label>
<button>Request publish</button></form></section></div>{panel}</main>""")


PLAYER_JS = """
(() => {
  const cfg = JSON.parse(document.getElementById('cfg').textContent);
  const box = document.getElementById('answer');
  let n = 0, queue = [], burst = null, dels = 0, lastKey = 0;
  const page = Math.random().toString(36).slice(2, 10);   // unique per page load, so a reload never reuses event ids
  const now = () => Date.now() / 1000;
  const emit = (family, type, extra) => queue.push({event_id: cfg.session_id + '-' + page + 'x' + (n++), family, type, ts: now(),
    payload: Object.assign({item_id: cfg.item_id, session_id: cfg.session_id}, extra || {})});
  const flushBurst = () => {
    if (burst && burst.iv.length) {
      const m = burst.iv.reduce((a, b) => a + b, 0) / burst.iv.length;
      const sd = Math.sqrt(burst.iv.reduce((a, b) => a + (b - m) * (b - m), 0) / burst.iv.length);
      emit('editor', 'insert', {n: burst.n, via: 'key', key_ms_mean: Math.round(m * 10) / 10, key_ms_sd: Math.round(sd * 10) / 10});
    } else if (burst && burst.n) {
      emit('editor', 'insert', {n: burst.n, via: 'key', key_ms_mean: 150, key_ms_sd: 0});
    }
    burst = null;
    if (dels) { emit('editor', 'delete', {n: dels}); dels = 0; }
  };
  const send = (keepalive) => {
    if (!queue.length) return;
    const body = JSON.stringify({events: queue.splice(0)});
    fetch(cfg.events_url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body, keepalive}).catch(() => {});
  };
  // Only timing and sizes are recorded: never which keys were pressed.
  box.addEventListener('keydown', (e) => {
    const t = performance.now();
    if (e.key === 'Backspace' || e.key === 'Delete') { if (burst) { const d = dels; dels = 0; flushBurst(); dels = d; } dels++; lastKey = t; return; }
    if (e.key.length !== 1 && e.key !== 'Enter' && e.key !== 'Tab') return;
    if (dels) { const b = burst; burst = null; flushBurst(); burst = b; }
    if (!burst || t - lastKey > 1000) { flushBurst(); burst = {n: 0, iv: []}; }
    else burst.iv.push(t - lastKey);
    burst.n++; lastKey = t;
  });
  box.addEventListener('paste', (e) => { flushBurst(); emit('editor', 'insert', {n: (e.clipboardData.getData('text') || '').length, via: 'paste'}); });
  box.addEventListener('compositionend', (e) => { flushBurst(); emit('editor', 'insert', {n: (e.data || '').length, via: 'composition'}); });
  // Text inserted with no key press (dictation, autofill, drag-and-drop) is counted too, by size only.
  // Dictation maps to 'composition', the channel the detector models for speech-to-text users.
  box.addEventListener('input', (e) => {
    const t = e.inputType || '', k = (e.data || '').length;
    if (e.isComposing || t === 'insertFromPaste' || !t.startsWith('insert') || performance.now() - lastKey < 100) return;
    if (t === 'insertFromDrop') { flushBurst(); emit('editor', 'insert', {n: k || 1, via: 'paste'}); return; }
    if (k) { flushBurst(); emit('editor', 'insert', {n: k, via: 'composition'}); }
  });
  window.addEventListener('blur', () => { flushBurst(); emit('focus', 'blur'); });
  window.addEventListener('focus', () => emit('focus', 'focus'));
  emit('session', 'started', {assessment_id: cfg.assessment_id});
  setInterval(() => { if (burst && performance.now() - lastKey > 1000) flushBurst(); send(false); }, 3000);
  document.getElementById('submit-form').addEventListener('submit', () => { flushBurst(); send(true); });
})();
"""


def render_consent(doc):
    return page("Before you start", f"""<main><div><section><h1>{e(doc['title'])}</h1>
<h2>What this session records</h2>
<ul><li>Your answers.</li>
<li>Typing <b>timing and amounts</b> (for example "40 characters in 8 seconds", "a paste of 300 characters"). Never which keys you press.</li>
<li>When you leave and return to this window.</li></ul>
<p>No camera, microphone or screen recording. These records help a person review the assessment's integrity.
<b>Nothing is decided automatically</b>: any concern goes to a person, and you can appeal after you finish.
You can ask for your data to be deleted.</p>
<form method='post' action='/take/{e(doc['id'])}/start'>
<label><input type='checkbox' name='consent' value='yes' required style='width:auto'> I agree to these records being made for this assessment.</label>
<button>Start</button></form></section></div></main>""")


def render_item(doc, subject, k):
    q = doc["questions"][k]
    sid = f"{subject}-{q['qid']}"
    cfg = json.dumps({"assessment_id": doc["id"], "item_id": q["qid"], "session_id": sid,
                      "events_url": f"/take/{doc['id']}/{subject}/events"})
    limit = f" · time limit {q['time_limit']} s" if q.get("time_limit") else ""
    return page(f"Question {k + 1}", f"""<main><div><section>
<p class='meta'>Question {k + 1} of {len(doc['questions'])} · {e(q['topic'])}{limit}</p><h1>{e(q['text'])}</h1>
<form id='submit-form' method='post' action='/take/{e(doc['id'])}/{e(subject)}/{k}/submit'>
<label for='answer'>Your answer</label><textarea id='answer' name='answer' autocomplete='off' spellcheck='false'></textarea>
<button>Submit answer</button></form></section></div></main>
<script type='application/json' id='cfg'>{cfg.replace('<', '\\u003c')}</script><script>{PLAYER_JS}</script>""")


def render_done(doc, subject, msg=None):
    opts = "".join(f"<option value='{e(subject)}-{e(q['qid'])}'>Question {i + 1}: {e(q['text'][:60])}</option>"
                   for i, q in enumerate(doc["questions"]))
    note = f"<p class='msg' role='status'>{e(msg)}</p>" if msg else ""
    return page("Finished", f"""<main><div>{note}<section><h1>Thank you, you have finished.</h1>
<p>If a reviewer raises a concern about any part of your session, a person decides what happens, and you can
contest it below at any time.</p>
<form method='post' action='/take/{e(doc['id'])}/{e(subject)}/appeal'>
<label>Which question<select name='session_id'>{opts}</select></label>
<label>What should the reviewer know?<textarea name='text' required></textarea></label>
<button>Send appeal</button></form></section></div></main>""")


def make_handler(store, plugin, record_dir=None):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def _html(self, code, body):
            data = body.encode()
            self.send_response(code)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _redirect(self, to):
            self.send_response(303)
            self.send_header("Location", to)
            self.end_headers()

        def _editor(self, doc, status, msg=None, warn=False):
            panel = render_panel(plugin.scorecard(doc["id"]), plugin.proposals(doc["id"]), doc["id"])
            self._html(200, render_editor(doc, status, panel, msg, warn))

        def do_GET(self):
            parts = self.path.split("?")[0].strip("/").split("/")
            if parts == [""]:
                rows = "".join(f"<li><a href='/a/{e(d['id'])}'>{e(d['title'])}</a> ({e(s)})</li>" for d, s in store.all())
                return self._html(200, page("Assessments", f"""<main><div><section><h1>Assessments</h1>
<ul>{rows or '<li>None yet.</li>'}</ul><form method='post' action='/new'><label>New assessment title
<input name='title' required></label><button>Create</button></form>""" + (
                    "<p><a href='/record'>Consented recording for integrity research</a></p>" if record_dir else "")
                    + "</section></div></main>"))
            if len(parts) == 2 and parts[0] == "a":
                doc, status = store.get(parts[1])
                if doc:
                    return self._editor(doc, status)
            if parts[0] == "record" and record_dir:
                if parts == ["record"]:
                    return self._html(200, page("Consented recording", recorder.render_form()))
                if len(parts) == 2 and recorder._ID.match(parts[1]) and \
                        os.path.isdir(os.path.join(record_dir, parts[1])):
                    return self._html(200, page("Recording session", recorder.render_session(parts[1])))
            if parts[0] == "take" and len(parts) >= 2:
                doc, _ = store.get(parts[1])
                if doc and len(parts) == 2:
                    return self._html(200, render_consent(doc))
                if doc and len(parts) == 4 and parts[3].isdigit() and int(parts[3]) < len(doc["questions"]):
                    return self._html(200, render_item(doc, parts[2], int(parts[3])))
                if doc and len(parts) == 4 and parts[3] == "done":
                    return self._html(200, render_done(doc, parts[2]))
            self._html(404, page("Not found", "<main><p>Not found.</p></main>"))

        def do_POST(self):
            body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
            path, _, query = self.path.partition("?")
            parts = path.strip("/").split("/")
            if parts[0] == "record" and record_dir:
                return self._record(parts, body, parse_qs(query))
            raw = body.decode()
            if parts[0] == "take":
                return self._take(parts, raw)
            form = {k: v[0] for k, v in parse_qs(raw).items()}
            if parts == ["new"] and form.get("title", "").strip():
                doc = {"id": uuid.uuid4().hex[:8], "title": form["title"].strip(), "questions": [],
                       "config": {"cutoff": None, "proctoring": "off"}}
                store.put(doc, "draft")
                return self._redirect(f"/a/{doc['id']}")
            doc, status = store.get(parts[1]) if len(parts) >= 3 and parts[0] == "a" else (None, None)
            if not doc:
                return self._html(404, page("Not found", "<main><p>Not found.</p></main>"))
            action = parts[2]
            if action == "save":
                try:
                    doc["questions"] = parse_questions(form.get("questions", ""))
                except ValueError as err:
                    return self._editor(doc, status, str(err), warn=True)
                doc["title"] = form.get("title", doc["title"]).strip() or doc["title"]
                store.put(doc, "draft")
                plugin.draft_saved(doc)
                return self._editor(doc, "draft", "Draft saved.")
            if action == "settings":
                cutoff = form.get("cutoff", "").strip()
                if cutoff and not cutoff.isdigit():
                    return self._editor(doc, status, "Cutoff must be a whole number.", warn=True)
                doc["config"] = {"cutoff": int(cutoff) if cutoff else None,
                                 "proctoring": form.get("proctoring") if form.get("proctoring") in ("off", "basic") else "off"}
                store.put(doc, "draft")
                plugin.settings_changed(doc)
                return self._editor(doc, "draft", "Settings saved.")
            if action == "publish":
                g = plugin.publish_requested(doc)
                ack, reason = form.get("ack_name", "").strip(), form.get("override_reason", "").strip()
                missing = (g["decision"] in ("warn", "block") and not ack) or (g["decision"] == "block" and not reason)
                detail = " ".join(g["reasons"])
                if missing:
                    need = "your name and an override reason" if g["decision"] == "block" else "your name"
                    return self._editor(doc, status, f"Publish gate: {g['decision']}. {detail} "
                                                     f"To publish anyway, enter {need}.", warn=True)
                store.put(doc, "published")
                err = plugin.published(doc["id"], g["decision"], ack or None, reason or None)
                return self._editor(doc, "published", f"Published (gate: {g['decision']}). {err or ''}".strip(),
                                    warn=bool(err))
            if action == "integrity":
                try:
                    r = plugin.integrity_review(doc["id"])
                except TwinError as err:
                    return self._editor(doc, status, f"Integrity review not run: {err}", warn=True)
                if r.get("status") == "insufficient_evidence":
                    return self._editor(doc, status, f"Integrity review: {r['reason']}", warn=True)
                mode = " (shadow mode: the detector has not passed its release gate, so no flags are shown)" \
                    if r["shadow"] else ""
                return self._editor(doc, status, f"Integrity review ran on {r['n_sessions']} sessions; "
                                                 f"{r['n_flagged_for_review']} sent for human review{mode}.")
            if action == "proposals" and len(parts) == 4 and parts[3].isdigit():
                try:
                    plugin.decide(int(parts[3]), form.get("decision"), form.get("decided_by", ""))
                    return self._editor(doc, status, "Decision recorded.")
                except TwinError as err:
                    return self._editor(doc, status, f"Decision not recorded: {err}", warn=True)
            self._html(404, page("Not found", "<main><p>Not found.</p></main>"))
        def _json(self, code, obj):
            data = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _record(self, parts, body, query):
            if parts == ["record", "start"]:
                form = {k: v[0] for k, v in parse_qs(body.decode()).items()}
                if form.get("consent") != "yes":
                    return self._html(200, page("Consented recording", recorder.render_form()))
                return self._redirect(f"/record/{recorder.start(record_dir, form)}")
            if len(parts) == 3 and parts[2] == "withdraw":
                ok = recorder.withdraw(record_dir, parts[1])
                return self._html(200, page("Withdrawn", "<main><div><section><h1>" + (
                    "Your recordings and consent record were deleted." if ok else "Nothing to delete.")
                    + "</h1></section></div></main>"))
            if len(parts) == 5 and parts[2] == "clip":
                try:
                    frames = int(query.get("frames", ["-1"])[0])
                except ValueError:
                    frames = -1
                err = recorder.save_clip(record_dir, parts[1], parts[3], parts[4], body, frames)
                return self._json(400 if err else 200, {"error": err} if err else {"saved": True})
            return self._html(404, page("Not found", "<main><p>Not found.</p></main>"))

        def _take(self, parts, raw):
            """Candidate pages. A twin failure never stops the candidate."""
            doc, _ = store.get(parts[1]) if len(parts) >= 2 else (None, None)
            if not doc:
                return self._html(404, page("Not found", "<main><p>Not found.</p></main>"))
            aid = doc["id"]
            if len(parts) == 3 and parts[2] == "start":
                if parse_qs(raw).get("consent") != ["yes"]:
                    return self._html(200, render_consent(doc))
                subject = "cand-" + uuid.uuid4().hex[:12]           # pseudonymous reference
                plugin.consent(subject, ["session", "editor", "focus"])
                return self._redirect(f"/take/{aid}/{subject}/0")
            if len(parts) < 4:
                return self._html(404, page("Not found", "<main><p>Not found.</p></main>"))
            subject = parts[2]
            qids = {q["qid"] for q in doc["questions"]}
            if parts[3] == "events":
                try:
                    events = json.loads(raw)["events"]
                except (ValueError, KeyError):
                    return self._json(400, {"error": "bad events"})
                clean = []
                for ev in events[:500]:
                    p = ev.get("payload") or {}
                    if ev.get("family") not in ("editor", "focus", "session") or p.get("item_id") not in qids:
                        continue
                    # identity fields come from the server, not from the page
                    p.update(subject_ref=subject, assessment_id=aid, session_id=f"{subject}-{p['item_id']}")
                    clean.append({"event_id": f"{p['session_id']}-{str(ev.get('event_id', '')).rsplit('-', 1)[-1]}",
                                  "family": ev["family"], "type": str(ev.get("type")), "ts": float(ev.get("ts", 0)),
                                  "payload": p})
                return self._json(200, plugin.candidate_events(clean))
            if parts[3] == "appeal":
                form = {k: v[0] for k, v in parse_qs(raw).items()}
                r = plugin.appeal(subject, form.get("session_id", ""), form.get("text", ""))
                ok = r.get("status") == "filed"
                return self._html(200, render_done(doc, subject, "Your appeal was sent to a person for review." if ok
                                                   else "Your appeal could not be sent right now; please try again "
                                                        "later or contact the organiser."))
            if len(parts) == 5 and parts[3].isdigit() and parts[4] == "submit":
                k = int(parts[3])
                q = doc["questions"][k]
                answer = parse_qs(raw).get("answer", [""])[0]
                base = {"subject_ref": subject, "assessment_id": aid, "item_id": q["qid"],
                        "session_id": f"{subject}-{q['qid']}"}
                evs = [{"event_id": f"{base['session_id']}-submitted", "family": "session", "type": "submitted",
                        "ts": time.time(), "payload": {**base, "answer": answer}}]
                sc = plugin.scorecard(aid)
                if q.get("key") and sc and not sc.get("degraded"):
                    evs.append({"event_id": f"{base['session_id']}-response", "family": "session", "type": "response",
                                "ts": evs[0]["ts"], "payload": {**base, "assessment_version": sc["assessment_version"],
                                                                "correct": int(" ".join(answer.split()) ==
                                                                               " ".join(q["key"].split()))}})
                plugin.candidate_events(evs)
                nxt = f"/take/{aid}/{subject}/{k + 1}" if k + 1 < len(doc["questions"]) else f"/take/{aid}/{subject}/done"
                return self._redirect(nxt)
            return self._html(404, page("Not found", "<main><p>Not found.</p></main>"))
    return Handler


def serve(store, plugin, port=0, record_dir=None):
    return ThreadingHTTPServer(("127.0.0.1", port), make_handler(store, plugin, record_dir))
