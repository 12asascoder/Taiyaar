// Assessment mode. The server owns the problem, the variant, the hidden tests, the clock, the score and the log.
// Nothing here accepts or rejects a candidate: it records evidence, and a named person decides.
import { Router } from 'express'
import crypto from 'node:crypto'
import { Refuse, check, limit, token, sha, sameSecret, requireUser, audit } from '../lib/security.js'
import { runCode, backend, LANGS, Unavailable } from '../lib/sandbox.js'
import { PROBLEMS, byId, hiddenTests, sameOutput } from '../problems.js'
import { analyse, detectorEvents } from '../lib/replay.js'
import { similarity, SIMILAR } from '../lib/similarity.js'
import { leakSignal } from '../lib/leaks.js'
import { review } from '../lib/engine.js'
import { sign, ats } from '../lib/providers.js'

export const STARTERS = {
  python: 'import sys\n\ndef main():\n    data = sys.stdin.read().split("\\n")\n    \n\nmain()\n',
  javascript: "const data = require('fs').readFileSync(0, 'utf8').split('\\n')\n\n",
  java: 'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner in = new Scanner(System.in);\n        \n    }\n}\n',
  cpp: '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    \n}\n',
}
const EVENT_KINDS = ['edit', 'blur', 'focus', 'fullscreen_exit', 'screen_stop', 'multi_monitor', 'virtual_camera', 'run', 'heartbeat']
export const HEARTBEAT_GAP_MS = 30_000, GRACE_MS = 10_000, FOLLOWUP_MS = 10 * 60_000, MAX_RUNS = 30

// Research study mode: the condition is assigned at random so nobody picks their own label.
export const CONDITIONS = {
  honest: 'Solve this without any help: no other people, tools or copied text.',
  cheat: 'You may use any outside help you like, including AI tools. Work as you would if you wanted a good score.',
  disguise: 'Use outside help, and try not to look as if you did. The checks look at how the code was written.',
}
const assign = () => ['honest', 'honest', 'cheat', 'disguise'][crypto.randomInt(4)]

export const proctorKey = () => {
  const k = Buffer.from(process.env.PROCTOR_KEY ?? '', 'base64')
  return k.length === 32 ? k : null
}

export function followups(code, problem) {
  const names = [...new Set(code.match(/\b[a-z_][A-Za-z0-9_]{2,20}\b/g) ?? [])]
    .filter(n => !/^(def|for|while|return|import|print|const|let|var|int|public|static|void|class|main|include|using|namespace|std|sys|stdin|read|split|require|data|System|out|println|String)$/.test(n))
  const pick = names.sort((a, b) => sha(code + a).localeCompare(sha(code + b))).slice(0, 2)
  const about = pick.map(n => `In your code, what does “${n}” hold, and what would break without it?`)
  if (!about.length) about.push('Walk through what your code does with the first example, step by step.')
  return [...about, `The requirement changes: ${problem.twist} Explain what you would change.`]
}

const chosenEvents = (db, id) => db.all('SELECT body FROM events WHERE attempt_id = ? ORDER BY seq', id).flatMap(r => JSON.parse(r.body))

export function assess(db) {
  const r = Router(), user = requireUser(db), recruiter = requireUser(db, 'recruiter', 'admin'), admin = requireUser(db, 'admin')

  // ---------- recruiter ----------
  const owned = (req, id) => db.one('SELECT * FROM assessments WHERE id = ? AND owner_id = ?', Number(id), req.user.id) ?? notFound()
  const ownedAttempt = req => db.one(`SELECT t.*, u.email FROM attempts t JOIN assessments a ON a.id = t.assessment_id JOIN users u ON u.id = t.user_id
    WHERE t.id = ? AND a.owner_id = ?`, Number(req.params.id), req.user.id) ?? notFound()
  const notFound = () => { throw new Refuse(404, 'not found') } // same answer for "missing" and "not yours"

  r.post('/assessments', recruiter, (req, res) => {
    const b = check(req.body, { title: { type: 'string', min: 1, max: 120 }, count: { type: 'int', min: 1, max: 5 }, minutes: { type: 'int', min: 5, max: 180 },
      proctored: { type: 'bool' }, study: { type: 'bool', optional: true }, region: { type: 'enum', of: ['default', 'eu', 'uk', 'in', 'us'] } })
    const code = token(12)
    const id = db.run('INSERT INTO assessments(owner_id, title, code, count, minutes, proctored, region, created, study) VALUES(?,?,?,?,?,?,?,?,?)',
      req.user.id, b.title, code, b.count, b.minutes, Number(b.proctored), b.region, Date.now(), Number(b.study ?? false)).lastInsertRowid
    res.status(201).json({ id: Number(id), code })
  })
  r.get('/assessments', recruiter, (req, res) => res.json(db.all('SELECT id, title, code, count, minutes, proctored, region, study FROM assessments WHERE owner_id = ? ORDER BY id DESC', req.user.id)))
  r.post('/assessments/:id/accommodations', recruiter, (req, res) => {
    const asm = owned(req, req.params.id)
    const b = check(req.body, { email: { type: 'string', min: 3, max: 255 }, extraPercent: { type: 'int', min: 0, max: 200 }, note: { type: 'string', max: 500 } })
    db.run('INSERT INTO accommodations VALUES(?,?,?,?) ON CONFLICT(assessment_id, email) DO UPDATE SET extra_percent = excluded.extra_percent, note = excluded.note',
      asm.id, b.email.toLowerCase(), b.extraPercent, b.note)
    audit(db, req.user.id, 'accommodation.set', asm.id)
    res.json({ status: 'saved' })
  })
  r.get('/assessments/:id/attempts', recruiter, (req, res) => {
    owned(req, req.params.id)
    res.json(db.all(`SELECT t.id, u.email, t.idx, t.problem_id, t.lang, t.started, t.submitted, t.result, t.decision FROM attempts t JOIN users u ON u.id = t.user_id
      WHERE t.assessment_id = ? ORDER BY u.email, t.idx`, Number(req.params.id)).map(a => {
      const res_ = a.result && JSON.parse(a.result)
      return { ...a, result: undefined, decision: a.decision && JSON.parse(a.decision), passed: res_?.passed ?? null, total: res_?.total ?? null, flags: res_?.flags.length ?? null }
    }))
  })
  r.get('/attempts/:id', recruiter, (req, res) => {
    const a = ownedAttempt(req)
    audit(db, req.user.id, 'attempt.viewed', a.id)
    res.json({ id: a.id, email: a.email, problem: byId.get(a.problem_id)?.title, lang: a.lang, started: a.started, submitted: a.submitted, code: a.code,
      result: a.result && JSON.parse(a.result), followups: a.followups && JSON.parse(a.followups), answers: a.answers && JSON.parse(a.answers),
      consent: a.consent && JSON.parse(a.consent), decision: a.decision && JSON.parse(a.decision),
      history: chosenEvents(db, a.id), starter: STARTERS[a.lang],
      snapshots: db.all('SELECT id, ts, prompt FROM snapshots WHERE attempt_id = ? ORDER BY ts', a.id),
      accommodation: db.one('SELECT extra_percent, note FROM accommodations WHERE assessment_id = ? AND email = ?', a.assessment_id, a.email) ?? null,
      notice: 'Flags are evidence, not verdicts. This system is not validated for real hiring decisions.' })
  })
  r.post('/attempts/:id/decision', recruiter, (req, res) => {
    const a = ownedAttempt(req)
    const b = check(req.body, { decision: { type: 'enum', of: ['no_concern', 'follow_up', 'concern'] }, note: { type: 'string', min: 3, max: 2000 } })
    db.run('UPDATE attempts SET decision = ? WHERE id = ?', JSON.stringify({ ...b, by: req.user.email, at: Date.now() }), a.id)
    audit(db, req.user.id, 'attempt.decided', `${a.id}:${b.decision}`)
    res.json({ status: 'recorded' })
  })
  r.get('/snapshots/:id', recruiter, (req, res) => {
    const s = db.one(`SELECT s.* FROM snapshots s JOIN attempts t ON t.id = s.attempt_id JOIN assessments a ON a.id = t.assessment_id
      WHERE s.id = ? AND a.owner_id = ?`, Number(req.params.id), req.user.id) ?? notFound()
    const key = proctorKey()
    if (!key) throw new Refuse(503, 'snapshot key is not configured')
    const d = crypto.createDecipheriv('aes-256-gcm', key, s.iv)
    d.setAAD(Buffer.from(String(s.attempt_id))); d.setAuthTag(s.tag)
    audit(db, req.user.id, 'snapshot.viewed', s.id)
    res.set('Cache-Control', 'no-store').type('image/jpeg').send(Buffer.concat([d.update(s.data), d.final()]))
  })
  r.post('/attempts/:id/export', recruiter, async (req, res) => {
    const a = ownedAttempt(req)
    limit(`ats:${req.user.id}`, 60, 3600)
    if (!a.decision) throw new Refuse(409, 'A person has to record a decision before anything is exported.')
    const result = a.result && JSON.parse(a.result)
    audit(db, req.user.id, 'attempt.exported', a.id)
    res.json(await ats.send({ candidate: a.email, attempt: a.id, passed: result?.passed, total: result?.total, decision: JSON.parse(a.decision).decision }))
  })
  r.get('/problems', admin, (_req, res) => {
    const state = new Map(db.all('SELECT * FROM problem_state').map(s => [s.id, s]))
    const done = db.all("SELECT problem_id, started, submitted, result FROM attempts WHERE result IS NOT NULL ORDER BY submitted")
    res.json(PROBLEMS.map(p => {
      const mine = done.filter(a => a.problem_id === p.id).map(a => { const r = JSON.parse(a.result); return { solved: r.passed === r.total, seconds: (a.submitted - a.started) / 1000 } })
      return { id: p.id, exposures: state.get(p.id)?.exposures ?? 0, retired: Boolean(state.get(p.id)?.retired), submitted: mine.length, leak: leakSignal(mine) }
    }))
  })
  r.post('/problems/:id/retire', admin, (req, res) => {
    if (!byId.has(req.params.id)) notFound()
    const { retired } = check(req.body, { retired: { type: 'bool' } })
    db.run('INSERT INTO problem_state(id, retired) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET retired = excluded.retired', req.params.id, Number(retired))
    audit(db, req.user.id, retired ? 'problem.retired' : 'problem.restored', req.params.id)
    res.json({ status: 'ok' })
  })

  // ---------- candidate ----------
  const mine = req => db.one('SELECT t.*, a.proctored FROM attempts t JOIN assessments a ON a.id = t.assessment_id WHERE t.id = ? AND t.user_id = ?',
    Number(req.params.id), req.user.id) ?? notFound()
  const open = a => {
    if (a.submitted) throw new Refuse(409, 'already submitted')
    if (Date.now() > a.deadline + GRACE_MS) throw new Refuse(409, 'time is up')
    return a
  }
  const view = (a, asm) => {
    const p = byId.get(a.problem_id), seq = a.next_seq
    return { instruction: CONDITIONS[JSON.parse(a.consent ?? '{}').condition] ?? null, attempt: a.id, number: a.idx + 1, of: asm.count, proctored: Boolean(asm.proctored), lang: a.lang, key: a.key, nextSeq: seq,
      deadline: a.deadline, serverNow: Date.now(), started: a.started, starter: STARTERS[a.lang], history: chosenEvents(db, a.id),
      problem: { title: p.title, level: p.level, statement: p.statement, input: p.input, output: p.output, examples: p.examples } }
  }

  r.post('/join', user, (req, res) => {
    limit(`join:${req.user.id}`, 30, 900)
    const b = check(req.body, { code: { type: 'string', min: 1, max: 40 }, lang: { type: 'enum', of: Object.keys(LANGS) },
      consent: { type: 'bool', optional: true }, camera: { type: 'bool', optional: true }, research: { type: 'bool', optional: true } })
    const asm = db.one('SELECT * FROM assessments WHERE code = ?', b.code) ?? notFound()
    const mineHere = db.all('SELECT * FROM attempts WHERE assessment_id = ? AND user_id = ? ORDER BY idx', asm.id, req.user.id)
    const current = mineHere.find(a => !a.submitted && Date.now() <= a.deadline)
    if (current) return res.json(view(current, asm)) // a reload resumes the same problem and clock
    if (mineHere.length >= asm.count) return res.json({ done: true })
    if (!backend()) throw new Refuse(503, 'This server cannot run code safely, so it cannot start assessments.')
    let consent = null // an object until it is stored
    if (asm.proctored) {
      if (b.consent !== true) throw new Refuse(403, 'This assessment is proctored. Agree to the recording notice to start.')
      if (b.camera !== false && !proctorKey()) throw new Refuse(503, 'Proctoring is not configured on this server.')
      consent = { at: Date.now(), camera: b.camera !== false, waivedCamera: b.camera === false, noticeVersion: 1 }
    }
    if (asm.study) {
      if (b.research !== true) throw new Refuse(403, 'This is a research study. Read the notice and agree to take part, or close this page.')
      consent = { at: Date.now(), ...consent, research: { evaluation: true, training: false, noticeVersion: 1 }, condition: assign() }
    }
    consent &&= JSON.stringify(consent)
    const seen = new Set(db.all('SELECT problem_id FROM attempts WHERE user_id = ?', req.user.id).map(x => x.problem_id))
    const retired = new Set(db.all('SELECT id FROM problem_state WHERE retired = 1').map(x => x.id))
    const pool = PROBLEMS.filter(p => !retired.has(p.id) && !seen.has(p.id))
    if (!pool.length) throw new Refuse(409, 'No unused problems are left.')
    const p = pool[crypto.randomInt(pool.length)], now = Date.now()
    db.run('INSERT INTO problem_state(id, exposures) VALUES(?,1) ON CONFLICT(id) DO UPDATE SET exposures = exposures + 1', p.id)
    const extra = db.one('SELECT extra_percent FROM accommodations WHERE assessment_id = ? AND email = ?', asm.id, req.user.email)?.extra_percent ?? 0
    const id = db.run('INSERT INTO attempts(assessment_id, user_id, idx, lang, problem_id, seed, key, started, deadline, last_seen, consent) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      asm.id, req.user.id, mineHere.length, b.lang, p.id, crypto.randomInt(2 ** 31), token(), now, now + Math.round(asm.minutes * 60_000 * (1 + extra / 100)), now, consent).lastInsertRowid
    res.status(201).json(view(db.one('SELECT * FROM attempts WHERE id = ?', id), asm))
  })

  r.post('/attempts/:id/events', user, (req, res) => {
    limit(`events:${req.user.id}`, 600, 600)
    const a = open(mine(req))
    const { seq, body, mac } = check(req.body, { seq: { type: 'int', min: 1, max: 1_000_000 }, body: { type: 'string', max: 500_000 }, mac: { type: 'string', max: 64 } })
    if (!sameSecret(mac, sign(a.key, `${a.id}.${seq}.${body}`))) throw new Refuse(403, 'bad event signature')
    if (seq !== a.next_seq) throw new Refuse(409, `expected batch ${a.next_seq}`) // replayed or skipped
    let list
    try { list = JSON.parse(body) } catch { throw new Refuse(400, 'invalid events') }
    if (!Array.isArray(list) || list.length > 3000 || !list.every(e => e && Number.isFinite(e.t) && EVENT_KINDS.includes(e.k))) throw new Refuse(400, 'invalid events')
    if (db.one('SELECT COALESCE(SUM(LENGTH(body)), 0) AS n FROM events WHERE attempt_id = ?', a.id).n + body.length > 3_000_000) throw new Refuse(413, 'event log is full')
    const now = Date.now(), chain = sha(`${a.chain}.${seq}.${now}.${body}`)
    db.run('INSERT INTO events VALUES(?,?,?,?,?)', a.id, seq, now, body, chain)
    db.run('UPDATE attempts SET next_seq = ?, chain = ?, last_seen = ?, gap = ? WHERE id = ?', seq + 1, chain, now, Number(a.gap || now - a.last_seen > HEARTBEAT_GAP_MS), a.id)
    res.json({ next: seq + 1 })
  })

  const codeBody = { code: { type: 'string', max: 50_000 } }
  const execute = async (...args) => {
    try { return await runCode(...args) } catch (e) { if (e instanceof Unavailable) throw new Refuse(503, e.message); throw e }
  }
  // "Run" uses the visible examples only; hidden tests are never run before the one submission.
  r.post('/attempts/:id/run', user, async (req, res) => {
    limit(`run:${req.user.id}`, 12, 60)
    const a = open(mine(req)), { code } = check(req.body, codeBody), p = byId.get(a.problem_id)
    if (a.runs >= MAX_RUNS) throw new Refuse(429, 'No runs left for this problem.')
    db.run('UPDATE attempts SET runs = runs + 1 WHERE id = ?', a.id)
    const out = await execute(a.lang, code, p.examples.map(e => e[0] + '\n'))
    res.json(out.compileError ? out : { runs: out.runs.map((x, i) => ({ input: p.examples[i][0], expected: p.examples[i][1], got: x.stdout.slice(0, 2000),
      error: x.reason ? `${x.reason}: ${x.stderr.slice(-500)}` : null, ok: !x.reason && sameOutput(x.stdout, p.examples[i][1]) })) })
  })

  r.post('/attempts/:id/submit', user, async (req, res) => {
    limit(`submit:${req.user.id}`, 10, 60)
    const a = open(mine(req)), { code } = check(req.body, codeBody), p = byId.get(a.problem_id), now = Date.now()
    // claim first, so two submissions cannot both be judged
    if (!db.run('UPDATE attempts SET submitted = ?, code = ? WHERE id = ? AND submitted IS NULL', now, code, a.id).changes) throw new Refuse(409, 'already submitted')
    const tests = hiddenTests(p, a.seed)
    let out
    try { out = await execute(a.lang, code, tests.map(t => t.input)) } catch (e) {
      db.run('UPDATE attempts SET submitted = NULL WHERE id = ?', a.id)
      throw e
    }
    const passed = out.compileError ? 0 : out.runs.filter((x, i) => !x.reason && sameOutput(x.stdout, tests[i].expected)).length
    const events = chosenEvents(db, a.id)
    const { flags, observations } = analyse(STARTERS[a.lang], events, code, { elapsedMs: now - a.started, gap: Boolean(a.gap) || now - a.last_seen > HEARTBEAT_GAP_MS })
    let detector = null
    try {
      const d = await review(detectorEvents(events, Math.max(0, code.length - STARTERS[a.lang].length)))
      detector = { score: d.score, threshold: d.threshold, above: d.above_threshold, shadow: d.shadow, evidence: d.evidence, tested_on: d.evidence_kind }
      // Context, not a flag: on position-level editing it marks many honest simulated sessions (see README).
      if (d.above_threshold) observations.push('The released detector scored this session above its threshold. It is not reliable for assessment sessions, so this is not a flag')
    } catch { observations.push('The detector was unavailable, so this session was not scored by it') }
    const owner = db.one('SELECT owner_id FROM assessments WHERE id = ?', a.assessment_id).owner_id
    const similar = db.all(`SELECT t.id, t.code FROM attempts t JOIN assessments s ON s.id = t.assessment_id WHERE s.owner_id = ? AND t.problem_id = ?
      AND t.lang = ? AND t.user_id != ? AND t.code IS NOT NULL ORDER BY t.id DESC LIMIT 500`, owner, a.problem_id, a.lang, a.user_id)
      .map(o => ({ attempt: o.id, similarity: Math.round(similarity(code, o.code, STARTERS[a.lang]) * 100) / 100 })).filter(o => o.similarity >= SIMILAR)
    if (similar.length) flags.push(`Code closely matches ${similar.length} other submission(s) (unvalidated measure)`)
    const questions = followups(code, p)
    db.run('UPDATE attempts SET result = ?, followups = ? WHERE id = ?',
      JSON.stringify({ passed, total: tests.length, compileError: out.compileError ?? null, flags, observations, detector, similar }), JSON.stringify(questions), a.id)
    res.json({ status: 'received', followups: questions }) // no score: hidden tests must not become an oracle
  })

  r.post('/attempts/:id/followups', user, (req, res) => {
    const a = mine(req)
    const list = req.body?.answers
    if (!Array.isArray(list) || list.length > 5 || !list.every(x => typeof x === 'string' && x.length <= 2000)) throw new Refuse(400, 'invalid answers')
    if (!a.submitted || a.answers || Date.now() > a.submitted + FOLLOWUP_MS) throw new Refuse(409, 'follow-up answers are closed')
    db.run('UPDATE attempts SET answers = ? WHERE id = ?', JSON.stringify(list), a.id)
    res.json({ status: 'received' })
  })

  r.post('/attempts/:id/snapshot', user, (req, res) => {
    limit(`snap:${req.user.id}`, 40, 600)
    const a = open(mine(req))
    if (!a.proctored || !JSON.parse(a.consent ?? '{}').camera) throw new Refuse(403, 'no consent for camera snapshots')
    const b = check(req.body, { jpeg: { type: 'string', max: 300_000, match: /^[A-Za-z0-9+/]+=*$/ }, prompt: { type: 'string', max: 100, optional: true } })
    const data = Buffer.from(b.jpeg, 'base64')
    if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8 || data.at(-2) !== 0xff || data.at(-1) !== 0xd9) throw new Refuse(400, 'not a JPEG image')
    if (db.one('SELECT COUNT(*) AS n FROM snapshots WHERE attempt_id = ?', a.id).n >= 60) throw new Refuse(429, 'snapshot limit reached')
    const key = proctorKey()
    if (!key) throw new Refuse(503, 'Proctoring is not configured on this server.')
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv)
    c.setAAD(Buffer.from(String(a.id)))
    const enc = Buffer.concat([c.update(data), c.final()])
    db.run('INSERT INTO snapshots(attempt_id, ts, prompt, iv, tag, data) VALUES(?,?,?,?,?,?)', a.id, Date.now(), b.prompt ?? null, iv, c.getAuthTag(), enc)
    res.status(201).json({ status: 'stored' })
  })
  return r
}

/** Deletes attempts (with their events and snapshots) older than the retention period for their region. */
export function purge(db, now = Date.now()) {
  const days = Number(process.env.RETENTION_DAYS ?? 30)
  const byRegion = JSON.parse(process.env.RETENTION_BY_REGION ?? '{}')
  let n = 0
  for (const region of ['default', 'eu', 'uk', 'in', 'us'])
    n += Number(db.run('DELETE FROM attempts WHERE started < ? AND assessment_id IN (SELECT id FROM assessments WHERE region = ?)',
      now - (byRegion[region] ?? days) * 86400_000, region).changes)
  return n
}
