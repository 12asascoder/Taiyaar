// Express API + static host. Stores nothing about learners; scoring is our own deterministic model.
import express from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { score } from '../shared/scorer.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const bank = JSON.parse(readFileSync(path.join(here, '../shared/interview.json'), 'utf8'))
const app = express()
app.use((_req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()' })
  next()
})
app.use(express.json({ limit: '1mb' }))
app.get('/healthz', (_req, res) => res.json({ ok: true }))

app.get('/api/interview/tracks', (_req, res) =>
  res.json(bank.tracks.map(t => ({ id: t.id, title: t.title, blurb: t.blurb,
    questions: t.questions.map(q => ({ id: q.id, text: q.text, kind: q.kind, tip: q.tip })) }))))

app.post('/api/interview/score', (req, res) => {
  const { track, question, answer } = req.body ?? {}
  const t = bank.tracks.find(x => x.id === track)
  const q = t?.questions.find(x => x.id === question)
  if (!q || typeof answer !== 'string') return res.status(400).json({ error: 'unknown question or missing answer' })
  res.json(score(q, answer.slice(0, 8000)))
})

// Taiyaar Agent engine: its released integrity detector reviews a coding session (timing and sizes only, no code text).
const ENGINE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
// Each review starts a Python process, so cap how many run at once.
// ponytail: one global cap; add per-client rate limits if the public site is abused
let reviewing = 0
app.post('/api/engine/coding-review', (req, res) => {
  const events = req.body?.events
  if (!Array.isArray(events) || !events.length || events.length > 20000) return res.status(400).json({ error: 'events must be a non-empty list' })
  const clean = events.map(e => ({ family: String(e?.family ?? ''), type: String(e?.type ?? ''), ts: Number(e?.ts),
    payload: e?.type === 'submitted' ? { answer: 'x'.repeat(Math.min(20000, Math.max(0, Number(e?.payload?.answer_len) || 0))) }
      : { n: Number(e?.payload?.n) || 0, via: String(e?.payload?.via ?? ''), key_ms_mean: Number(e?.payload?.key_ms_mean) || 0, key_ms_sd: Number(e?.payload?.key_ms_sd) || 0 } }))
  if (reviewing >= 4) return res.status(429).json({ error: 'The Taiyaar Agent engine is busy. Try again in a few seconds.' })
  reviewing++
  const child = execFile('python3', ['tools/taiyaar_engine.py'], { cwd: ENGINE_ROOT, timeout: 20000, maxBuffer: 1 << 20 }, (err, out) => {
    reviewing--
    try { const r = JSON.parse(out); return res.status(r.error ? 400 : 200).json(r) }
    catch { return res.status(503).json({ error: 'The Taiyaar Agent engine is not available' + (err ? ` (${err.code ?? err.message})` : '') }) }
  })
  child.stdin.end(JSON.stringify({ events: clean }))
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
app.use(express.static(dist))
app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')))

// Errors (e.g. malformed JSON) must not send stack traces or local paths to the client.
app.use((err, _req, res, _next) => {
  const status = err.status ?? 500
  if (status >= 500) console.error(err)
  res.status(status).json({ error: status < 500 ? 'invalid request' : 'server error' })
})

const port = Number(process.env.PORT ?? 8710)
const host = process.env.HOST ?? '127.0.0.1' // the Docker image sets 0.0.0.0
app.listen(port, host, () => console.log(`Taiyaar on http://localhost:${port}`))
