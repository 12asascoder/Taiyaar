// Express API + static host. Stores nothing about learners; scoring is our own deterministic model.
import express from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import crypto from 'node:crypto'
import { score } from '../shared/scorer.js'
import { openDb } from './lib/db.js'
import { headers, limit, sameOrigin, signedIn, Refuse } from './lib/security.js'
import * as asr from './lib/asr.js'
import { questionsFor } from './lib/repo.js'
import { review } from './lib/engine.js'
import { account, paymentWebhook } from './routes/account.js'
import { assess, purge } from './routes/assess.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const bank = JSON.parse(readFileSync(path.join(here, '../shared/interview.json'), 'utf8'))
const app = express()
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY)) // hops of trusted reverse proxy
app.disable('x-powered-by')
app.use(headers)
const db = openDb()
purge(db)
setInterval(() => purge(db), 3600_000).unref()
app.post('/api/pay/webhook', ...paymentWebhook(db)) // signature-authenticated; needs the raw body
app.use(express.json({ limit: '1mb' }))
app.get('/healthz', (_req, res) => res.json({ ok: true }))
app.get('/api/config', async (_req, res) => res.json({ contact: process.env.CONTACT_EMAIL ?? null, speechToText: await asr.available(), demoLogin: process.env.DEMO_LOGIN === '1' }))
// Everything below needs a signed-in user, except signing in and the two things shown before it.
const gate = signedIn(db), OPEN = /^\/(auth\/|config$)/
app.use('/api', (req, res, next) => OPEN.test(req.path) ? next() : gate(req, res, next))
// one answer of up to about five minutes per request
app.post('/api/transcribe', (req, _res, next) => { sameOrigin(req); limit(`asr:${req.ip}`, 30, 600); next() }, express.raw({ type: 'audio/wav', limit: '10mb' }),
  async (req, res) => res.json({ text: await asr.transcribe(req.body) }))
process.on('exit', asr.stop)
app.post('/api/repo', express.json({ limit: '2kb' }), async (req, res) => {
  sameOrigin(req); limit(`repo:${req.ip}`, 10, 600)
  res.json(await questionsFor(req.body?.url))
})
app.use('/api', account(db), assess(db))

app.get('/api/interview/tracks', (_req, res) =>
  res.json(bank.tracks.map(t => ({ id: t.id, title: t.title, blurb: t.blurb,
    questions: t.questions.map(q => ({ id: q.id, text: q.text, kind: q.kind, tip: q.tip })) }))))

app.post('/api/interview/score', (req, res) => {
  limit(`interview:${req.ip}`, 120, 600)
  const { track, question, answer } = req.body ?? {}
  const t = bank.tracks.find(x => x.id === track)
  const q = t?.questions.find(x => x.id === question)
  if (!q || typeof answer !== 'string') return res.status(400).json({ error: 'unknown question or missing answer' })
  res.json(score(q, answer.slice(0, 8000)))
})

// Practice review by the released detector (timing and sizes only, no code text).
app.post('/api/engine/coding-review', async (req, res) => {
  limit(`review:${req.ip}`, 20, 600)
  const events = req.body?.events
  if (!Array.isArray(events) || !events.length || events.length > 20000) return res.status(400).json({ error: 'events must be a non-empty list' })
  const clean = events.map(e => ({ family: String(e?.family ?? ''), type: String(e?.type ?? ''), ts: Number(e?.ts),
    payload: e?.type === 'submitted' ? { answer: 'x'.repeat(Math.min(20000, Math.max(0, Number(e?.payload?.answer_len) || 0))) }
      : { n: Number(e?.payload?.n) || 0, via: String(e?.payload?.via ?? ''), key_ms_mean: Number(e?.payload?.key_ms_mean) || 0, key_ms_sd: Number(e?.payload?.key_ms_sd) || 0 } }))
  res.json(await review(clean))
})

// Demo task API for the "Try it live" step. In memory, capped. Each browser sends a random id and sees only its own
// tasks, so a public deployment never shows one stranger's text to another.
const demos = new Map()
const demoFor = req => {
  const key = String(req.get('x-demo-id') ?? '').slice(0, 64)
  if (!demos.has(key)) {
    if (demos.size >= 1000) demos.delete(demos.keys().next().value)
    demos.set(key, [])
  }
  return demos.get(key)
}
const findDemo = req => demoFor(req).find(t => t.id === req.params.id)
app.get('/api/demo/tasks', (req, res) => res.json(demoFor(req)))
app.get('/api/demo/tasks/:id', (req, res) => findDemo(req) ? res.json(findDemo(req)) : res.status(404).json({ error: 'not found' }))
app.post('/api/demo/tasks', (req, res) => {
  limit(`demo:${req.ip}`, 60, 600)
  const title = String(req.body?.title ?? '').trim().slice(0, 120)
  if (!title) return res.status(400).json({ error: 'title is required' })
  const list = demoFor(req)
  if (list.length >= 50) list.shift()
  const task = { id: crypto.randomUUID(), title, done: false }
  list.push(task)
  res.status(201).json(task)
})
app.patch('/api/demo/tasks/:id', (req, res) => {
  const t = findDemo(req)
  if (!t) return res.status(404).json({ error: 'not found' })
  if (typeof req.body?.done === 'boolean') t.done = req.body.done
  if (typeof req.body?.title === 'string' && req.body.title.trim()) t.title = req.body.title.trim().slice(0, 120)
  res.json(t)
})
app.delete('/api/demo/tasks/:id', (req, res) => {
  const list = demoFor(req), i = list.findIndex(t => t.id === req.params.id)
  if (i >= 0) list.splice(i, 1)
  res.status(204).end()
})

const dist = path.join(here, '../dist')
// The practice code runner gets its own policy: it may evaluate code, and may not use the network at all.
app.use(express.static(dist, { setHeaders: (res, file) => { if (file.endsWith('runner-worker.js')) res.set('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-eval'") } }))
app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')))

// Errors (e.g. malformed JSON) must not send stack traces or local paths to the client.
app.use((err, _req, res, _next) => {
  const status = err.status ?? 500
  const ours = err instanceof Refuse // our own messages are safe to show; anything else is not
  if (status >= 500 && !ours) console.error(err.message)
  res.status(status).json({ error: ours ? err.message : status < 500 ? 'invalid request' : 'server error' })
})

const port = Number(process.env.PORT ?? 8710)
const host = process.env.HOST ?? '127.0.0.1' // the Docker image sets 0.0.0.0
app.listen(port, host, () => console.log(`Taiyaar on http://localhost:${port}`))
