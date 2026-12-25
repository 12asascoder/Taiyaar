// SIMULATED editing sessions, position by position. Written by the same author as the check it tests, so results
// show how the rules behave on these assumptions, not how people behave.
import { rng } from '../server/problems.js'

export const HONEST = ['typical', 'linear_expert', 'slow', 'dictation', 'many_pauses']
export const ATTACKS = ['paste', 'inject', 'retype', 'heavy_edit', 'humanised', 'adaptive']

export function session(kind, seed) {
  const r = rng(seed), chance = p => r.int(1, 1_000_000) <= p * 1e6, between = (a, b) => a + (b - a) * r.int(0, 1000) / 1000
  const honest = HONEST.includes(kind)
  const slow = kind === 'slow' ? 2.5 : 1
  const expert = kind === 'linear_expert'
  // per-person habits
  const trait = {
    typo: honest ? between(0.01, 0.06) : kind === 'retype' ? between(0, 0.03) : between(0.02, 0.06),
    rewrite: honest ? between(expert ? 0 : 0.05, expert ? 0.08 : 0.35) : kind === 'adaptive' ? between(0.05, 0.3) : kind === 'heavy_edit' ? between(0.1, 0.3) : 0,
    revisit: honest ? between(expert ? 0 : 0.05, expert ? 0.1 : 0.4) : kind === 'adaptive' ? between(0.05, 0.35) : kind === 'heavy_edit' ? between(0.1, 0.35) : 0,
    think: honest ? between(expert ? 1 : 2, expert ? 4 : 12) * (kind === 'many_pauses' ? 3 : 1) : kind === 'adaptive' ? between(2, 10) : kind === 'humanised' ? between(1, 3) : between(0.8, 1.8),
    runs: honest ? r.int(expert ? 0 : 1, expert ? 1 : 4) : kind === 'adaptive' ? r.int(1, 3) : r.int(0, 1),
    key: between(120, 260) * slow,
  }
  let t = 1000, text = ''
  const events = []
  const gap = () => trait.key * between(0.5, 1.7) + (kind === 'humanised' && chance(0.03) ? between(2000, 15000) : 0)
  const edit = (p, d, s, v = 'key', wait = gap()) => { t += wait; events.push({ t: Math.round(t), k: 'edit', p, d, s, v }); text = text.slice(0, p) + s + text.slice(p + d) }
  const type = (p, s, firstWait) => {
    if (kind === 'dictation') { edit(p, 0, s, 'other', firstWait ?? gap() * 8); return } // dictation inserts without key presses
    for (let i = 0; i < s.length; i++) {
      if (chance(trait.typo)) { edit(p + i, 0, 'q'); edit(p + i, 1, '') }
      edit(p + i, 0, s[i], 'key', i === 0 && firstWait !== undefined ? firstWait : undefined)
    }
  }
  const line = () => 'x'.repeat(r.int(10, 40))
  if (kind === 'paste') { edit(0, 0, Array.from({ length: r.int(9, 18) }, () => line() + '\n').join(''), 'paste', between(5000, 60000)); return events }
  if (kind === 'inject') { edit(0, 0, Array.from({ length: r.int(9, 18) }, () => line() + '\n').join(''), 'other', between(5000, 60000)); return events }
  const lines = r.int(9, 18)
  const runAt = new Set(Array.from({ length: trait.runs }, () => r.int(3, lines - 1)))
  for (let n = 0; n < lines; n++) {
    type(text.length, line() + '\n', trait.key * trait.think * between(0.5, 2))
    if (n > 1 && chance(trait.rewrite)) { // change the end of the line just written
      const len = r.int(5, 15), at = text.length - 1 - len
      for (let i = 0; i < len; i++) edit(at + len - 1 - i, 1, '')
      type(at, 'y'.repeat(r.int(3, 20)))
    }
    if (n > 2 && (chance(trait.revisit) || runAt.has(n))) { // go back and fix an earlier line
      if (runAt.has(n)) { t += between(2000, 20000); events.push({ t: Math.round(t), k: 'run' }) }
      if (chance(honest || kind === 'adaptive' || kind === 'heavy_edit' ? (expert ? 0.4 : 0.85) : 0.1)) {
        const starts = [0]
        for (let i = 0; i < text.length - 1; i++) if (text[i] === '\n') starts.push(i + 1)
        const at = starts[r.int(0, starts.length - 2)] + r.int(0, 8)
        if (chance(0.5)) { edit(at, 3, '', 'key', between(1500, 8000)); type(at, 'z'.repeat(r.int(2, 8))) } else type(at, 'z'.repeat(r.int(2, 12)), between(1500, 8000))
      }
    }
  }
  return events
}
