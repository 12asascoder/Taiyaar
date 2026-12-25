// Smoke test for a running deployment: node scripts/smoke.mjs https://your-host
// It creates one throwaway account and deletes it again.
import assert from 'node:assert/strict'

const base = (process.argv[2] ?? 'http://localhost:8710').replace(/\/$/, '')
let cookie = '', csrf = ''
async function call(path, body) {
  const res = await fetch(base + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Cookie: cookie, 'X-CSRF-Token': csrf } })
  cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie
  return res
}
const step = name => console.log('ok', name)

assert.equal((await call('/healthz')).status, 200); step('health')
const home = await call('/')
assert.match(await home.text(), /Taiyaar/)
assert.match(home.headers.get('content-security-policy'), /script-src 'self'/); step('page and security headers')
assert.equal((await call('/privacy')).status, 200)
assert.equal((await call('/api/config')).status, 200); step('privacy page and config')
for (const path of ['/api/assessments', '/api/interview/tracks']) assert.equal((await call(path)).status, 401)
step('private endpoints refuse strangers')
const password = 'smoke-' + crypto.randomUUID()
const reg = await call('/api/auth/register', { email: `smoke-${Date.now()}@example.com`, password })
assert.equal(reg.status, 201)
csrf = (await reg.json()).csrf
assert.ok((await (await call('/api/interview/tracks')).json()).length); step('interview tracks')
const review = await call('/api/engine/coding-review', { events: [{ family: 'session', type: 'started', ts: 1, payload: {} },
  { family: 'editor', type: 'insert', ts: 2, payload: { n: 200, via: 'paste' } }, { family: 'editor', type: 'submitted', ts: 3, payload: { answer_len: 200 } }] })
assert.equal(typeof (await review.json()).score, 'number'); step('detector')
assert.equal((await call('/api/account/delete', { password })).status, 204); step('account create and delete (database writable)')
