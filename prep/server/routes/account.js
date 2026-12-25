// Accounts, progress, privacy rights, test-mode payments, interviewer booking, questions from a résumé or job ad.
import express, { Router } from 'express'
import crypto from 'node:crypto'
import { promisify } from 'node:util'
import { Refuse, check, limit, sameSecret, sameOrigin, startSession, endSession, requireUser, audit } from '../lib/security.js'
import { runPractice } from '../lib/practice.js'
import { Unavailable } from '../lib/sandbox.js'
import { payments, identity } from '../lib/providers.js'
import { score } from '../../shared/scorer.js'

const scrypt = promisify(crypto.scrypt)
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/

// Skills we can ask about. The résumé or job text only selects from this list; it is never copied into a question.
export const SKILLS = ['react', 'node', 'python', 'java', 'c++', 'sql', 'docker', 'kubernetes', 'aws', 'testing', 'api', 'git',
  'typescript', 'javascript', 'machine learning', 'data analysis', 'leadership', 'agile', 'security', 'linux']
export function questionsFrom(text) {
  const low = text.toLowerCase()
  return SKILLS.filter(s => new RegExp(`(^|[^a-z0-9+])${s.replace(/\+/g, '\\+')}($|[^a-z0-9+])`).test(low)).slice(0, 8)
    .map(skill => ({ skill, text: `Tell me about a time you used ${skill} to solve a real problem. What did you do, and what happened?` }))
}

/** Webhook route: needs the raw bytes, so it is mounted before the JSON parser. Authenticated by signature. */
export const paymentWebhook = db => [express.raw({ type: '*/*', limit: '20kb' }), (req, res) => {
  limit(`hook:${req.ip}`, 60, 60)
  const raw = req.body?.toString() ?? ''
  if (!payments.verify(raw, req.get('x-signature'))) throw new Refuse(401, 'bad signature')
  let e
  try { e = JSON.parse(raw) } catch { throw new Refuse(400, 'invalid JSON') }
  e = check(e, { id: { type: 'string', max: 100 }, type: { type: 'enum', of: ['checkout.completed'] }, user: { type: 'int', min: 1, max: 2 ** 40 } })
  if (db.one('SELECT 1 AS x FROM webhooks WHERE id = ?', e.id)) return res.json({ status: 'duplicate' })
  db.run('INSERT INTO webhooks VALUES(?,?)', e.id, Date.now())
  db.run("UPDATE users SET plan = 'paid_test' WHERE id = ?", e.user)
  audit(db, e.user, 'payment.test_completed', e.id)
  res.json({ status: 'ok' })
}]

export function account(db) {
  const r = Router(), user = requireUser(db)
  const creds = { email: { type: 'string', max: 255, match: EMAIL }, password: { type: 'string', min: 10, max: 200 } }
  const hash = (pw, salt) => scrypt(pw, salt, 32)

  r.post('/auth/register', async (req, res) => {
    sameOrigin(req)
    const { email, password } = check(req.body, creds)
    limit(`register:${req.ip}`, 20, 3600)
    const salt = crypto.randomBytes(16), pass = await hash(password, salt)
    let id
    try { id = db.run('INSERT INTO users(email, pass, salt, created) VALUES(?,?,?,?)', email.toLowerCase(), pass, salt, Date.now()).lastInsertRowid }
    catch { throw new Refuse(409, 'Could not create that account.') }
    audit(db, Number(id), 'auth.register')
    res.status(201).json({ email: email.toLowerCase(), role: 'candidate', csrf: startSession(db, res, id) })
  })

  // Display mode only (DEMO_LOGIN=1, set by `npm start`, never by the Docker image): an email alone signs in.
  // Staff accounts hold other people's data, so those still need their password.
  r.get('/auth/mode', (_req, res) => res.json({ demo: process.env.DEMO_LOGIN === '1' }))
  r.post('/auth/demo', async (req, res) => {
    if (process.env.DEMO_LOGIN !== '1') throw new Refuse(404, 'not found')
    sameOrigin(req)
    const email = check(req.body, { email: creds.email }).email.toLowerCase()
    limit(`demo-login:${req.ip}`, 60, 900)
    const found = () => db.one('SELECT id, email, role FROM users WHERE email = ?', email)
    if (!found()) {
      const salt = crypto.randomBytes(16)
      db.run('INSERT OR IGNORE INTO users(email, pass, salt, created) VALUES(?,?,?,?)', email, await hash(crypto.randomUUID(), salt), salt, Date.now())
    }
    const u = found()
    if (u.role !== 'candidate') throw new Refuse(403, 'This account needs its password.')
    audit(db, u.id, 'auth.demo')
    res.json({ email: u.email, role: u.role, csrf: startSession(db, res, u.id) })
  })

  r.post('/auth/login', async (req, res) => {
    sameOrigin(req)
    const { email, password } = check(req.body, creds)
    limit(`login-ip:${req.ip}`, 30, 900)
    limit(`login:${email.toLowerCase()}`, 8, 900)
    const u = db.one('SELECT * FROM users WHERE email = ?', email.toLowerCase())
    const got = await hash(password, u?.salt ?? Buffer.alloc(16)) // hash even for unknown emails, so timing tells nothing
    if (!u || !sameSecret(got.toString('hex'), Buffer.from(u.pass).toString('hex'))) {
      audit(db, u?.id ?? null, 'auth.failed')
      throw new Refuse(401, 'Wrong email or password.')
    }
    res.json({ email: u.email, role: u.role, csrf: startSession(db, res, u.id) })
  })

  r.get('/auth/me', user, (req, res) => res.json({ email: req.user.email, role: req.user.role, plan: req.user.plan, csrf: req.user.csrf }))
  // practice problems in Python, Java or C++: running code on the server needs a signed-in user
  r.post('/practice/run', user, async (req, res) => {
    limit(`practice:${req.user.id}`, 30, 600)
    try { res.json(await runPractice(req.body ?? {})) } catch (e) { if (e instanceof Unavailable) throw new Refuse(503, e.message); throw e }
  })
  r.post('/auth/logout', user, (req, res) => { endSession(db, req, res); res.status(204).end() })

  r.get('/progress', user, (req, res) => res.json(JSON.parse(db.one('SELECT data FROM progress WHERE user_id = ?', req.user.id)?.data ?? '{}')))
  r.put('/progress', user, (req, res) => {
    const data = req.body
    const allowed = k => /^(solved|quiz|interviews|dark|lesson:[\w/.-]{1,120}(:pre)?|code:[\w-]{1,60}|lang|repos|systems|demo:tasks)$/.test(k)
    if (!data || typeof data !== 'object' || Array.isArray(data) || !Object.keys(data).every(allowed) || JSON.stringify(data).length > 200_000) throw new Refuse(400, 'invalid progress')
    db.run('INSERT INTO progress VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data', req.user.id, JSON.stringify(data))
    res.status(204).end()
  })

  r.get('/account/export', user, (req, res) => {
    const id = req.user.id
    audit(db, id, 'account.export')
    res.attachment('my-data.json').json({
      account: db.one('SELECT email, role, plan, created FROM users WHERE id = ?', id),
      progress: JSON.parse(db.one('SELECT data FROM progress WHERE user_id = ?', id)?.data ?? '{}'),
      attempts: db.all('SELECT id, problem_id, lang, started, submitted, code, result, followups, answers, consent, decision FROM attempts WHERE user_id = ?', id),
      events: db.all('SELECT e.attempt_id, e.seq, e.server_ts, e.body FROM events e JOIN attempts a ON a.id = e.attempt_id WHERE a.user_id = ?', id),
      snapshots: db.all('SELECT s.id, s.attempt_id, s.ts, s.prompt FROM snapshots s JOIN attempts a ON a.id = s.attempt_id WHERE a.user_id = ?', id),
      bookings: db.all('SELECT id, starts FROM slots WHERE booked_by = ?', id),
    })
  })
  r.post('/account/delete', user, async (req, res) => {
    limit(`delete:${req.user.id}`, 5, 900)
    const { password } = check(req.body, { password: creds.password })
    const u = db.one('SELECT pass, salt FROM users WHERE id = ?', req.user.id)
    if (!sameSecret((await hash(password, u.salt)).toString('hex'), Buffer.from(u.pass).toString('hex'))) throw new Refuse(403, 'Wrong password.')
    endSession(db, req, res)
    db.run('DELETE FROM users WHERE id = ?', req.user.id) // cascades to attempts, events, snapshots, progress
    audit(db, req.user.id, 'account.deleted')
    res.status(204).end()
  })

  r.post('/pay/checkout', user, async (req, res) => { limit(`pay:${req.user.id}`, 10, 3600); res.json(await payments.checkout(req.user.id)) })
  r.post('/identity/check', user, async (req, res) => { limit(`id:${req.user.id}`, 5, 3600); res.json(await identity.check(req.user.id)) })

  r.post('/questions', user, (req, res) => {
    limit(`questions:${req.user.id}`, 30, 3600)
    res.json({ validated: false, questions: questionsFrom(check(req.body, { text: { type: 'string', min: 1, max: 20000 } }).text) })
  })
  r.post('/questions/score', user, (req, res) => {
    limit(`score:${req.user.id}`, 120, 3600)
    const { answer } = check(req.body, { answer: { type: 'string', max: 8000 } })
    res.json({ ...score({ kind: 'behavioural', points: [], followup: 'What would you do differently next time?' }, answer), validated: false })
  })

  r.post('/slots', requireUser(db, 'interviewer'), (req, res) => {
    const { starts } = check(req.body, { starts: { type: 'int', min: Date.now(), max: Date.now() + 90 * 86400_000 } })
    res.status(201).json({ id: Number(db.run('INSERT INTO slots(interviewer_id, starts) VALUES(?,?)', req.user.id, starts).lastInsertRowid) })
  })
  r.get('/slots', user, (req, res) => res.json(db.all(`SELECT id, starts, booked_by = ?1 AS mine, interviewer_id = ?1 AS teaching, booked_by IS NOT NULL AS booked
    FROM slots WHERE starts > ?2 AND (booked_by IS NULL OR booked_by = ?1 OR interviewer_id = ?1) ORDER BY starts LIMIT 100`, req.user.id, Date.now())))
  r.post('/slots/:id/book', user, (req, res) => {
    limit(`book:${req.user.id}`, 10, 3600)
    const done = db.run('UPDATE slots SET booked_by = ? WHERE id = ? AND booked_by IS NULL AND starts > ? AND interviewer_id != ?', req.user.id, Number(req.params.id), Date.now(), req.user.id)
    if (!done.changes) throw new Refuse(409, 'That time is not available.')
    res.json({ status: 'booked' })
  })
  return r
}
