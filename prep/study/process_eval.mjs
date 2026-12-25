// Fits the process check on honest DEVELOPMENT sessions only, then measures every signal on HELD-OUT sessions
// (other seeds). Run: node study/process_eval.mjs [--fit]. All sessions are simulated.
import { writeFileSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { analyse, replay, detectorEvents } from '../server/lib/replay.js'
import { features, score, check, NAMES } from '../server/lib/process.js'
import { session, HONEST, ATTACKS } from './editsim.js'

const MODEL = new URL('../server/lib/process_model.json', import.meta.url)
const SEEDS = { dev: 1_000_000, heldout: 77_000_000 } // moved after each fix that an earlier held-out run prompted

export function fit(n = 1000) {
  const rows = HONEST.flatMap((k, j) => Array.from({ length: n }, (_, i) => features('', session(k, SEEDS.dev + j * 10_000 + i))).filter(Boolean))
  const honest = Object.fromEntries(Object.keys(NAMES).map(k => [k, rows.map(r => r[k]).sort((a, b) => a - b).filter((_, i) => i % 5 === 0)]))
  // threshold: the strictest of the per-group 1% points, so no simulated group is worse off than 1% on development
  const threshold = Math.min(...HONEST.map((k, j) => {
    const s = Array.from({ length: n }, (_, i) => features('', session(k, SEEDS.dev + 500_000 + j * 10_000 + i))).filter(Boolean).map(f => score(f, { honest }).value).sort((a, b) => a - b)
    return s[Math.floor(s.length * 0.01)]
  }))
  return { note: 'fitted on SIMULATED honest development sessions only', sessions: rows.length, threshold, honest }
}

export function wilson(k, n, z = 1.96) {
  const p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
  return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)]
}

// Three signals, each counted on its own: the replay rules (which raise flags), the released detector and the
// process check (both shown to the reviewer as context).
export function evaluate(model, n = 1000, base = SEEDS.heldout, detector = true) {
  return Object.fromEntries([...HONEST, ...ATTACKS].map((kind, j) => {
    const runs = Array.from({ length: n }, (_, i) => { const events = session(kind, base + j * 10_000 + i); return { events, code: replay('', events).text } })
    const scored = detector ? execFileSync('python3', [fileURLToPath(new URL('./detector_batch.py', import.meta.url))],
      { input: runs.map(r => JSON.stringify(detectorEvents(r.events, r.code.length))).join('\n') + '\n', maxBuffer: 1 << 26 }).toString().trim().split('\n') : []
    return [kind, { n,
      flags: runs.filter(r => analyse('', r.events, r.code, { elapsedMs: 1e9, gap: false, process: false }).flags.length).length,
      detector: detector ? scored.filter(x => x === '1').length : null,
      process: runs.filter(r => check('', r.events, model)?.below).length }]
  }))
}

if (process.argv[1] === import.meta.filename) {
  if (process.argv.includes('--fit')) writeFileSync(MODEL, JSON.stringify(fit()))
  const pct = (k, n) => `${(100 * k / n).toFixed(1)}% [${wilson(k, n).map(x => (100 * x).toFixed(1)).join(', ')}]`
  console.log('SIMULATED held-out sessions. Honest rows are false-positive rates, attack rows are recall.')
  console.log(`${'kind'.padEnd(14)} ${'replay flags'.padEnd(20)} ${'detector (context)'.padEnd(20)} process check (context)`)
  for (const [kind, r] of Object.entries(evaluate(JSON.parse(readFileSync(MODEL))))) console.log(`${kind.padEnd(14)} ${pct(r.flags, r.n).padEnd(20)} ${pct(r.detector, r.n).padEnd(20)} ${pct(r.process, r.n)}`)
}
