// The released integrity detector (Python). Timing and sizes only.
import { execFile } from 'node:child_process'
import path from 'node:path'
import { Refuse } from './security.js'

const ROOT = path.resolve(import.meta.dirname, '../../..')
let running = 0 // ponytail: global cap on Python processes; queue if reviews start being refused

export function review(events) {
  if (running >= 4) throw new Refuse(429, 'The Taiyaar Agent engine is busy. Try again in a few seconds.')
  running++
  return new Promise((resolve, reject) => {
    const child = execFile('python3', ['tools/taiyaar_engine.py'], { cwd: ROOT, timeout: 20000, maxBuffer: 1 << 20,
      env: { PATH: process.env.PATH, PYTHONDONTWRITEBYTECODE: '1' } }, (err, out) => {
      running--
      try { const r = JSON.parse(out); if (r.error) reject(new Refuse(400, r.error)); else resolve(r) }
      catch { reject(new Refuse(503, 'The Taiyaar Agent engine is not available' + (err ? ` (${err.code ?? 'error'})` : ''))) }
    })
    child.stdin.end(JSON.stringify({ events }))
  })
}
