import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyse, describe } from '../web/src/lib/delivery.ts'
import { textSignals } from '../web/src/lib/transcript.ts'

test('ordinary words are not counted as fillers', () => {
  assert.equal(textSignals('Um, I basically like React, you know').fillerTotal, 1)
})

// 20 ms frames: syllable-like bumps at a given rate, silences in between
function speech(seconds: number, perSec: number) {
  const out: number[] = []
  const n = Math.round(seconds / 0.02), period = 50 / perSec
  for (let i = 0; i < n; i++) out.push(0.02 + 0.08 * Math.max(0, Math.sin((Math.PI * (i % period)) / period)))
  return out
}
const silence = (s: number) => Array(Math.round(s / 0.02)).fill(0.001)

test('pauses, long pauses, start delay and pace', () => {
  const s = analyse([...silence(1), ...speech(3, 4), ...silence(2.5), ...speech(2, 4), ...silence(0.5)])
  assert.equal(s.spoke, true)
  assert.ok(Math.abs(s.timeToFirstWordS! - 1) < 0.05)
  assert.equal(s.longPauses, 1)
  assert.ok(Math.abs(s.longestPauseS - 2.5) < 0.1)
  assert.ok(s.peaksPerSec! > 3.3 && s.peaksPerSec! < 4.7, String(s.peaksPerSec))
})

test('faster speech gives a higher pace estimate', () => {
  const slow = analyse([...silence(0.5), ...speech(5, 3)]).peaksPerSec!
  const fast = analyse([...silence(0.5), ...speech(5, 6)]).peaksPerSec!
  assert.ok(fast > slow * 1.5, `${slow} ${fast}`)
})

test('silence only means no speech, and wording never labels the person', () => {
  assert.equal(analyse(silence(5)).spoke, false)
  for (const line of [...describe(analyse(silence(5))), ...describe(analyse([...silence(1), ...speech(3, 4), ...silence(3), ...speech(1, 4)]))])
    assert.doesNotMatch(line, /nervous|confiden|anxious|stammer|stutter|personality|emotion/i)
})
