import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { signIn, anonymous } from './signin.js'

const PORT = 8799, base = `http://localhost:${PORT}`
let proc
before(async () => {
  proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT), DB_PATH: ':memory:' } })
  await new Promise((ok, bad) => { proc.stdout.on('data', ok); proc.on('exit', bad) })
  await signIn(base)
})
after(() => proc.kill())

test('tracks hide rubric points from the browser', async () => {
  const tracks = await (await fetch(base + '/api/interview/tracks')).json()
  assert.equal(tracks.length, 3)
  assert.equal(tracks[0].questions[0].points, undefined)
})

test('scoring validates input and returns a follow-up', async () => {
  const bad = await fetch(base + '/api/interview/score', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"track":"x"}' })
  assert.equal(bad.status, 400)
  const r = await (await fetch(base + '/api/interview/score', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ track: 'backend', question: 'be-rest', answer: 'POST /tasks returns 201, DELETE /tasks/:id returns 204 and is idempotent.' }) })).json()
  assert.ok(r.coverage > 0 && r.followup)
})

test('demo task API: 201, 400, 404, 204', async () => {
  const j = { 'Content-Type': 'application/json' }
  assert.equal((await fetch(base + '/api/demo/tasks', { method: 'POST', headers: j, body: '{"title":"  "}' })).status, 400)
  const created = await fetch(base + '/api/demo/tasks', { method: 'POST', headers: j, body: '{"title":"Write tests"}' })
  assert.equal(created.status, 201)
  const t = await created.json()
  assert.equal((await fetch(base + '/api/demo/tasks/' + t.id, { method: 'PATCH', headers: j, body: '{"done":true}' })).status, 200)
  assert.equal((await fetch(base + '/api/demo/tasks/nope', { method: 'PATCH', headers: j, body: '{}' })).status, 404)
  assert.equal((await fetch(base + '/api/demo/tasks/' + t.id, { method: 'DELETE' })).status, 204)
  assert.equal((await fetch(base + '/api/demo/tasks/' + t.id, { method: 'DELETE' })).status, 204)
})

test('client routes serve the app', async () => {
  const res = await fetch(base + '/learn/javascript/react/crud-task-manager/3')
  assert.equal(res.status, 200)
  assert.match(await res.text(), /<div id="root">/)
})

test('Taiyaar Agent engine reviews a coding session: pasted above threshold, typed below, bad input 400', async () => {
  const j = { 'Content-Type': 'application/json' }, t = 1000
  const post = ev => fetch(base + '/api/engine/coding-review', { method: 'POST', headers: j, body: JSON.stringify({ events: ev }) })
  assert.equal((await post([])).status, 400)
  const pasted = await (await post([{ family: 'session', type: 'started', ts: t, payload: {} },
    { family: 'focus', type: 'blur', ts: t + 5, payload: {} }, { family: 'focus', type: 'focus', ts: t + 60, payload: {} },
    { family: 'editor', type: 'insert', ts: t + 61, payload: { n: 300, via: 'paste' } },
    { family: 'editor', type: 'submitted', ts: t + 70, payload: { answer_len: 300 } }])).json()
  assert.equal(pasted.above_threshold, true)
  assert.ok(pasted.evidence.some(e => e.includes('paste')))
  assert.match(pasted.limitation, /much weaker/)
  const typed = [{ family: 'session', type: 'started', ts: t, payload: {} }]
  for (let i = 0; i < 30; i++) typed.push({ family: 'editor', type: 'insert', ts: t + 5 + i * 4, payload: { n: 12, via: 'key', key_ms_mean: 180 + (i % 7) * 20, key_ms_sd: 90 } })
  typed.push({ family: 'editor', type: 'submitted', ts: t + 130, payload: { answer_len: 300 } })
  const r = await (await post(typed)).json()
  assert.equal(r.above_threshold, false)
  assert.deepEqual(r.evidence, [])
})

test('malformed JSON gets a plain error, with no stack trace or paths', async () => {
  const res = await fetch(base + '/api/interview/score', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' })
  assert.equal(res.status, 400)
  assert.deepEqual(await res.json(), { error: 'invalid request' })
})

test('demo tasks are private to each browser', async () => {
  const h = id => ({ 'Content-Type': 'application/json', 'X-Demo-Id': id })
  await fetch(base + '/api/demo/tasks', { method: 'POST', headers: h('a'), body: '{"title":"mine"}' })
  assert.equal((await (await fetch(base + '/api/demo/tasks', { headers: h('b') })).json()).length, 0)
  assert.equal((await (await fetch(base + '/api/demo/tasks', { headers: h('a') })).json()).length, 1)
  assert.equal((await fetch(base + '/healthz')).status, 200)
})

test('the API refuses anyone who is not signed in, and cross-site writes', async () => {
  for (const [method, path] of [['GET', '/api/interview/tracks'], ['POST', '/api/interview/score'], ['POST', '/api/engine/coding-review'],
    ['GET', '/api/demo/tasks'], ['POST', '/api/repo'], ['POST', '/api/transcribe'], ['POST', '/api/practice/run']])
    assert.equal((await anonymous(base + path, { method })).status, 401, path)
  assert.equal((await fetch(base + '/api/repo', { method: 'POST', headers: { Origin: 'https://evil.example' } })).status, 403)
  assert.equal((await anonymous(base + '/api/config')).status, 200)
})

test('email-only sign-in exists only in demo mode', async () => {
  const demo = (url, email) => anonymous(url + '/api/auth/demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) })
  assert.equal((await demo(base, 'a@example.test')).status, 404)
  const other = `http://localhost:${PORT - 1}`
  const p = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT - 1), DB_PATH: ':memory:', DEMO_LOGIN: '1' } })
  try {
    await new Promise((ok, bad) => { p.stdout.on('data', ok); p.on('exit', bad) })
    for (let i = 0; i < 2; i++) assert.equal((await demo(other, 'a@example.test')).status, 200) // new, then returning
    assert.equal((await demo(other, 'not-an-email')).status, 400)
  } finally { p.kill() }
})
