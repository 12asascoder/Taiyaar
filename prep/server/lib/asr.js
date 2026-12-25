// Sarthak's speech-to-text (asr/), run on this server by one long-lived Python worker. A third-party model
// (decision D-067). Audio is written to a private temporary file, transcribed, and deleted at once.
import { spawn, execFile } from 'node:child_process'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { Refuse } from './security.js'

const script = () => process.env.ASR_SCRIPT ?? path.resolve(import.meta.dirname, '../../../asr/serve.py')
const env = () => ({ PATH: process.env.PATH, HOME: process.env.HOME, PYTHONDONTWRITEBYTECODE: '1' })

let ready
/** True only if the library and the model are already on this machine. Asked once. */
export const available = () => ready ??= new Promise(resolve => {
  if (process.env.ASR === 'off') return resolve(false)
  execFile('python3', [script(), '--check'], { env: env(), timeout: 30_000 }, err => resolve(!err))
})

let worker, waiting = null, queued = 0, chain = Promise.resolve()

function start() {
  const child = spawn('python3', [script()], { env: env(), stdio: ['pipe', 'pipe', 'ignore'] })
  const settle = (value, error) => { const w = waiting; waiting = null; if (w) error ? w.reject(error) : w.resolve(value) }
  readline.createInterface({ input: child.stdout }).on('line', line => {
    let m
    try { m = JSON.parse(line) } catch { return } // library chatter
    if (m.ready) return
    settle(m.text, m.error && new Refuse(400, 'That audio could not be transcribed.'))
  })
  const gone = () => { if (worker === child) worker = null; settle(null, new Refuse(503, 'Speech-to-text stopped. Try again.')) }
  child.on('exit', gone).on('error', gone)
  child.stdin.on('error', () => {})
  return child
}

const isWav = b => b.length > 44 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WAVE'

export async function transcribe(audio) {
  if (!await available()) throw new Refuse(503, 'Speech-to-text is not installed on this server.')
  if (!Buffer.isBuffer(audio) || !isWav(audio)) throw new Refuse(400, 'expected WAV audio')
  // ponytail: one model, one request at a time; add workers or a GPU if people start waiting
  if (queued >= 4) throw new Refuse(429, 'Speech-to-text is busy. Try again in a moment.')
  queued++
  const run = chain.then(async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'asr-'))
    try {
      const file = path.join(dir, 'answer.wav')
      await writeFile(file, audio, { mode: 0o600 })
      worker ??= start()
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => worker?.kill('SIGKILL'), 120_000)
        waiting = { resolve: v => { clearTimeout(timer); resolve(v) }, reject: e => { clearTimeout(timer); reject(e) } }
        worker.stdin.write(file + '\n')
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
  chain = run.catch(() => {})
  try { return await run } finally { queued-- }
}

export const stop = () => worker?.kill()
