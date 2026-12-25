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
app.use(express.json({ limit: '1mb' }))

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
app.post('/api/engine/coding-review', (req, res) => {
  const events = req.body?.events
  if (!Array.isArray(events) || !events.length || events.length > 20000) return res.status(400).json({ error: 'events must be a non-empty list' })
  const clean = events.map(e => ({ family: String(e?.family ?? ''), type: String(e?.type ?? ''), ts: Number(e?.ts),
    payload: e?.type === 'submitted' ? { answer: 'x'.repeat(Math.min(20000, Math.max(0, Number(e?.payload?.answer_len) || 0))) }
      : { n: Number(e?.payload?.n) || 0, via: String(e?.payload?.via ?? ''), key_ms_mean: Number(e?.payload?.key_ms_mean) || 0, key_ms_sd: Number(e?.payload?.key_ms_sd) || 0 } }))
  const child = execFile('python3', ['tools/taiyaar_engine.py'], { cwd: ENGINE_ROOT, timeout: 20000, maxBuffer: 1 << 20 }, (err, out) => {
    try { const r = JSON.parse(out); return res.status(r.error ? 400 : 200).json(r) }
    catch { return res.status(503).json({ error: 'The Taiyaar Agent engine is not available' + (err ? ` (${err.code ?? err.message})` : '') }) }
  })
  child.stdin.end(JSON.stringify({ events: clean }))
})

// Demo task API for the "Try it live" step. In memory, shared, capped; holds no personal data.
let demo = []
const findDemo = id => demo.find(t => t.id === id)
app.get('/api/demo/tasks', (_req, res) => res.json(demo))
app.get('/api/demo/tasks/:id', (req, res) => findDemo(req.params.id) ? res.json(findDemo(req.params.id)) : res.status(404).json({ error: 'not found' }))
app.post('/api/demo/tasks', (req, res) => {
  const title = String(req.body?.title ?? '').trim().slice(0, 120)
  if (!title) return res.status(400).json({ error: 'title is required' })
  if (demo.length >= 50) demo.shift()
  const task = { id: crypto.randomUUID(), title, done: false }
  demo.push(task)
  res.status(201).json(task)
})
app.patch('/api/demo/tasks/:id', (req, res) => {
  const t = findDemo(req.params.id)
  if (!t) return res.status(404).json({ error: 'not found' })
  if (typeof req.body?.done === 'boolean') t.done = req.body.done
  if (typeof req.body?.title === 'string' && req.body.title.trim()) t.title = req.body.title.trim().slice(0, 120)
  res.json(t)
})
app.delete('/api/demo/tasks/:id', (req, res) => { demo = demo.filter(t => t.id !== req.params.id); res.status(204).end() })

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
app.listen(port, '127.0.0.1', () => console.log(`Taiyaar on http://localhost:${port}`))
