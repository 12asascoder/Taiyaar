// The endpoint and worker handling, with a stand-in for the model (the real one is a large download).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync, readdirSync, rmSync } from 'node:fs'
import os from 'node:os'
import { signIn } from './signin.js'
import path from 'node:path'

const dir = mkdtempSync(path.join(os.tmpdir(), 'asr-test-')), fake = path.join(dir, 'fake.py'), PORT = 8796
writeFileSync(fake, `import sys, json, os
if "--check" in sys.argv: sys.exit(0)
print(json.dumps({"ready": True}), flush=True)
for line in sys.stdin:
    data = open(line.strip(), "rb").read()
    if data.endswith(b"CRASH"): sys.exit(1)
    print(json.dumps({"error": "x"} if data.endswith(b"BAD") else {"text": "heard %d bytes" % len(data)}), flush=True)
`)
let proc
before(async () => {
  proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT), DB_PATH: ':memory:', ASR_SCRIPT: fake, ASR: 'on', TMPDIR: dir } })
  await new Promise((ok, bad) => { proc.stdout.on('data', ok); proc.on('exit', bad) })
  await signIn(`http://localhost:${PORT}`)
})
after(() => { proc.kill(); rmSync(dir, { recursive: true, force: true }) })

const wav = tail => Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVE'), Buffer.alloc(40), Buffer.from(tail)])
const send = async (body, headers = {}) => {
  const res = await fetch(`http://localhost:${PORT}/api/transcribe`, { method: 'POST', headers: { 'Content-Type': 'audio/wav', ...headers }, body })
  return { status: res.status, ...await res.json() }
}

test('transcribes, rejects junk, survives a worker crash and keeps no audio', async () => {
  assert.equal((await (await fetch(`http://localhost:${PORT}/api/config`)).json()).speechToText, true)
  assert.match((await send(wav('ok'))).text, /^heard \d+ bytes$/)
  assert.equal((await send(Buffer.from('not audio at all, just text that is long enough to pass length checks'))).status, 400)
  assert.equal((await send(wav('BAD'))).status, 400)
  assert.equal((await send(wav('CRASH'))).status, 503)
  assert.equal((await send(wav('ok'))).status, 200)
  assert.equal((await send(wav('ok'), { Origin: 'https://evil.example' })).status, 403)
  assert.equal((await send(Buffer.alloc(11_000_000))).status, 413)
  assert.deepEqual(readdirSync(dir).filter(n => n.startsWith('asr-')), [], 'audio is deleted')
})
