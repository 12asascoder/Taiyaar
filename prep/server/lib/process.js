// How the code developed: order of edits, rewrites, pauses, running and fixing. Someone copying an answer tends to
// write front to back without returning. An anomaly score against HONEST writing only: nothing here is fitted to
// cheating examples (decision D-032). Thresholds come from simulated honest sessions, so this is context for a
// person, never a flag.
import { readFileSync } from 'node:fs'

const median = a => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0

export const NAMES = {
  returns: 'seldom went back to earlier lines',
  rewrites: 'rarely rewrote anything',
  linePause: 'did not pause before starting new lines',
  runFix: 'did not run and then change the code',
}

/** null when there is too little typing to say anything. Higher means more like working it out. */
export function features(initial, events) {
  let text = initial, lastRun = false, fixes = 0, returned = 0, rewritten = 0, typed = 0, edits = 0, prev = null
  const lineStart = [], inside = []
  for (const e of events) {
    if (e.k === 'run') { lastRun = true; continue }
    if (e.k !== 'edit' || e.p + e.d > text.length) continue
    edits++
    if (lastRun) { fixes++; lastRun = false }
    // a return: the edit is on a line with at least one later line that already has code
    const after = text.slice(e.p + e.d), nl = after.indexOf('\n')
    if (nl >= 0 && after.slice(nl).trim() && prev && e.p < prev.p) returned++
    else if (prev?.returning && e.p >= prev.p - 2 && e.p <= prev.p + prev.s.length + 1) returned++
    const returning = nl >= 0 && Boolean(after.slice(nl).trim())
    if (e.d >= 4) rewritten += e.d
    if (prev && e.v !== 'paste' && e.v !== 'drop') (text[e.p - 1] === '\n' ? lineStart : inside).push(e.t - prev.t)
    typed += e.s.length
    text = text.slice(0, e.p) + e.s + text.slice(e.p + e.d)
    prev = { p: e.p, s: e.s, t: e.t, returning }
  }
  if (typed < 200 || lineStart.length < 4) return null
  return {
    returns: returned / edits,
    rewrites: rewritten / typed,
    linePause: median(lineStart) / Math.max(1, median(inside)),
    runFix: fixes,
  }
}

/** Average position of each feature within honest sessions (0 = lower than all of them). */
export function score(f, model) {
  const rank = k => { const a = model.honest[k]; let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < f[k]) lo = m + 1; else hi = m } let top = lo; while (top < a.length && a[top] <= f[k]) top++; return (lo + top) / 2 / a.length }
  const ranks = Object.fromEntries(Object.keys(NAMES).map(k => [k, rank(k)]))
  return { value: Object.values(ranks).reduce((x, y) => x + y, 0) / 4, ranks }
}

let cached
const released = () => cached ??= JSON.parse(readFileSync(new URL('./process_model.json', import.meta.url)))

export function check(initial, events, model = released()) {
  const f = features(initial, events)
  if (!f) return null
  const s = score(f, model)
  return { below: s.value < model.threshold, score: s.value, reasons: Object.keys(NAMES).filter(k => s.ranks[k] < 0.2).map(k => NAMES[k]) }
}
