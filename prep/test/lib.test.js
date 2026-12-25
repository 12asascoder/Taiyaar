import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyse, replay, detectorEvents } from '../server/lib/replay.js'
import { similarity, SIMILAR } from '../server/lib/similarity.js'
import { check, limit, resetLimits, Refuse } from '../server/lib/security.js'

const ctx = { elapsedMs: 600_000, gap: false }
const type = (text, step, start = 0) => [...text].map((s, i) => ({ t: start + i * step(i), k: 'edit', p: i, d: 0, s, v: 'key' }))
const uneven = i => 180 + (i * 53) % 90
const code = 'def total(values):\n    result = 0\n    for item in values:\n        if item > 0:\n            result += item\n    return result\nprint(total([int(x) for x in input().split()]))\n'

test('honest typing, including slow typing, raises no flag', () => {
  for (const step of [uneven, i => 1500 + (i * 911) % 700]) {
    const events = type(code, step)
    assert.deepEqual(analyse('', events, code, { elapsedMs: 1e7, gap: false }).flags, [])
  }
})

test('paste, injection, robotic rhythm, gaps and mismatched code are flagged', () => {
  const has = (events, final, word, c = ctx) => assert.ok(analyse('', events, final, c).flags.some(f => f.includes(word)), word)
  has([{ t: 1, k: 'edit', p: 0, d: 0, s: code, v: 'paste' }], code, 'paste')
  has([{ t: 1, k: 'edit', p: 0, d: 0, s: code, v: 'other' }], code, 'no paste or key press')
  has(type(code, () => 120), code, 'even typing')
  has(type(code, () => 20), code, 'faster')
  has(type(code, uneven), code + '#', 'does not reproduce')
  has(type(code, uneven), code, 'heartbeat', { ...ctx, gap: true })
})

test('a bad edit cannot crash replay', () => {
  assert.equal(replay('ab', [{ k: 'edit', p: 5, d: 0, s: 'x' }]).text, null)
  assert.equal(replay('ab', [{ k: 'edit', p: 0, d: 99, s: '' }]).text, null)
  assert.equal(replay('ab', [{ k: 'edit', p: -1, d: 0, s: 'x' }]).text, null)
})

test('the detector sees the same event shape the practice page sends', () => {
  const d = detectorEvents(type(code, uneven), code.length)
  assert.equal(d[0].type, 'started')
  assert.equal(d.at(-1).type, 'submitted')
  assert.ok(d.some(e => e.payload.key_ms_mean > 0))
})

test('similarity ignores renames and comments, and separates different solutions', () => {
  const renamed = '# mine\n' + code.replaceAll('result', 'acc').replaceAll('item', 'n').replaceAll('total', 'f').replaceAll('values', 'xs')
  assert.ok(similarity(code, renamed) >= SIMILAR)
  assert.ok(similarity(code, 'import sys\nnums = list(map(int, sys.stdin.read().split()))\nprint(sum(n for n in nums if n > 0))\n') < SIMILAR)
  assert.equal(similarity('x = 1', 'y = 1'), 0, 'too short to judge')
})

test('schema refuses unknown, missing and wrongly typed fields; limits run out', () => {
  const shape = { n: { type: 'int', min: 1, max: 3 } }
  assert.deepEqual(check({ n: 2 }, shape), { n: 2 })
  for (const bad of [null, [], {}, { n: '2' }, { n: 4 }, { n: 2, x: 1 }, JSON.parse('{"n":2,"__proto__":1}')]) assert.throws(() => check(bad, shape), Refuse)
  resetLimits()
  limit('k', 2, 60); limit('k', 2, 60)
  assert.throws(() => limit('k', 2, 60), { status: 429 })
})
