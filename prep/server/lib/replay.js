import { check as processCheck } from './process.js'

// Replays the signed edit log. The replayed text must equal the submitted code, so a client cannot submit code
// whose history it did not report. Signals are evidence for a person; none of them proves anything.

/** event: {t: ms since start, k: 'edit'|'blur'|'focus'|..., p, d, s, v: 'key'|'paste'|'drop'|'other'} */
export function replay(initial, events) {
  let text = initial
  const edits = []
  for (const e of events) {
    if (e.k !== 'edit') continue
    if (!Number.isInteger(e.p) || !Number.isInteger(e.d) || typeof e.s !== 'string' || e.p < 0 || e.d < 0 || e.p + e.d > text.length || e.s.length > 20000) return { text: null, edits }
    text = text.slice(0, e.p) + e.s + text.slice(e.p + e.d)
    if (text.length > 100_000) return { text: null, edits }
    edits.push(e)
  }
  return { text, edits }
}

const mean = a => a.reduce((x, y) => x + y, 0) / a.length

/** flags: reasons to look. observations: unvalidated context, never a reason by themselves. */
export function analyse(initial, events, finalCode, { elapsedMs, gap, process = true }) {
  const { text, edits } = replay(initial, events)
  const flags = [], observations = []
  if (text !== finalCode) flags.push('The edit history does not reproduce the submitted code')
  if (gap) flags.push('Part of the session sent no signal (heartbeat missing for over 30 s)')
  if (events.some(e => !(e.t >= 0 && e.t <= elapsedMs + 5000))) flags.push('Event times do not fit the server clock')

  const big = edits.filter(e => (e.v === 'paste' || e.v === 'drop') && e.s.length >= 40)
  if (big.length) flags.push(`${big.length} large paste or drop (largest ${Math.max(...big.map(e => e.s.length))} characters)`)
  // editors insert indentation on their own; only count visible characters for unexplained inserts
  // Dictation and assistive technology also insert without key presses, a line at a time, so only a block of
  // several lines arriving at once is a flag.
  const unkeyed = edits.filter(e => e.v === 'other' && e.s.replace(/\s/g, '').length >= 40)
  const block = e => e.s.trim().split('\n').length >= 3
  if (unkeyed.some(block)) flags.push(`${unkeyed.filter(block).length} block of code inserted with no paste or key press`)
  const single = unkeyed.filter(e => !block(e)).length
  if (single) observations.push(`${single} long insert(s) with no key press (dictation and assistive technology do this)`)

  const keys = edits.filter(e => e.v === 'key' && e.s.length === 1)
  for (let i = 0, j = 0; i < keys.length; i++) {
    while (keys[i].t - keys[j].t > 5000) j++
    if (i - j + 1 > 90) { flags.push('Typing faster than 18 characters a second for 5 s'); break }
  }
  const gaps = keys.slice(1).map((e, i) => e.t - keys[i].t).filter(g => g > 0 && g < 2000)
  if (gaps.length >= 60) {
    const m = mean(gaps), cv = Math.sqrt(mean(gaps.map(g => (g - m) ** 2))) / m
    if (cv < 0.15) flags.push(`Unnaturally even typing rhythm (variation ${cv.toFixed(2)})`)
  }
  const inserted = edits.reduce((a, e) => a + e.s.length, 0), deleted = edits.reduce((a, e) => a + e.d, 0)
  if (inserted >= 200 && deleted / inserted < 0.02) observations.push('Almost no revision while writing')
  if (edits.length >= 60) {
    let end = 0, forward = 0
    for (const e of edits) { if (e.p >= end - 2) forward++; end = e.p + e.s.length }
    if (forward / edits.length > 0.97) observations.push('Written almost strictly front to back')
  }
  const count = k => events.filter(e => e.k === k).length
  if (count('blur')) observations.push(`Left the window ${count('blur')} time(s)`)
  if (count('fullscreen_exit')) observations.push(`Left full screen ${count('fullscreen_exit')} time(s)`)
  if (count('screen_stop')) observations.push('Screen sharing was stopped')
  if (count('multi_monitor')) observations.push('A second monitor was reported')
  if (count('virtual_camera')) observations.push('The camera name suggests a virtual camera')
  if (!count('run') && edits.length) observations.push('The code was never run before submitting')
  const how = process && text !== null ? processCheck(initial, events) : null
  if (how?.below) observations.push(`How the code developed looks more like copying than working it out (${how.reasons.join(', ') || 'several weak signs'}). Tested on simulated sessions only`)
  return { flags, observations }
}

/** The same history in the released detector's event shape (timing and sizes only). */
export function detectorEvents(events, answerLength) {
  const out = [{ family: 'session', type: 'started', ts: 0, payload: {} }]
  // Same grouping as the practice recorder (web/src/lib/editorEvents.ts), which the detector expects:
  // keys within 1 s form one burst, and a run of deletions is one event.
  let burst = [], dels = null
  const flushBurst = () => {
    if (!burst.length) return
    const iv = burst.slice(1).map((e, i) => e.t - burst[i].t)
    const m = iv.length ? mean(iv) : 150, sd = iv.length ? Math.sqrt(mean(iv.map(x => (x - m) ** 2))) : 0
    out.push({ family: 'editor', type: 'insert', ts: burst.at(-1).t / 1000, payload: { n: burst.reduce((a, e) => a + e.s.length, 0), via: 'key', key_ms_mean: m, key_ms_sd: sd } })
    burst = []
  }
  const flushDels = () => { if (dels) out.push({ family: 'editor', type: 'delete', ts: dels.t / 1000, payload: { n: dels.n } }); dels = null }
  const flush = () => { flushBurst(); flushDels() }
  for (const e of events) {
    const ts = e.t / 1000
    if (e.k === 'edit' && e.v === 'key') {
      if (e.d) { flushBurst(); dels = { n: (dels?.n ?? 0) + e.d, t: e.t } }
      if (e.s) { flushDels(); if (burst.length && e.t - burst.at(-1).t > 1000) flushBurst(); burst.push(e) }
    } else if (e.k === 'edit') {
      flush()
      if (e.d) out.push({ family: 'editor', type: 'delete', ts, payload: { n: e.d } })
      if (e.s) out.push({ family: 'editor', type: 'insert', ts, payload: { n: e.s.length, via: e.v === 'paste' || e.v === 'drop' ? 'paste' : 'composition' } })
    } else if (e.k === 'blur' || e.k === 'focus') { flush(); out.push({ family: 'focus', type: e.k, ts, payload: {} }) }
  }
  flush()
  out.push({ family: 'editor', type: 'submitted', ts: (events.at(-1)?.t ?? 0) / 1000 + 0.001, payload: { answer: 'x'.repeat(Math.min(20000, answerLength)) } }) // length only, never the code
  return out
}
