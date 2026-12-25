import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PROBLEMS, solve, hiddenTests, sameOutput } from '../server/problems.js'

test('at least 40 problems with unique ids and complete fields', () => {
  assert.ok(PROBLEMS.length >= 40, String(PROBLEMS.length))
  assert.equal(new Set(PROBLEMS.map(p => p.id)).size, PROBLEMS.length)
  for (const p of PROBLEMS) assert.ok(p.statement && p.input && p.output && p.twist && p.examples.length >= 2, p.id)
})

test('each reference solver reproduces its hand-written examples', () => {
  for (const p of PROBLEMS) for (const [input, out] of p.examples) assert.equal(solve(p, input), out, `${p.id}: ${input}`)
})

test('hidden tests are reproducible per seed, differ between seeds, and fit the stated format', () => {
  for (const p of PROBLEMS) {
    for (let seed = 1; seed <= 20; seed++) for (const t of hiddenTests(p, seed)) assert.ok(t.expected !== undefined && !/undefined|NaN|Infinity/.test(t.expected + t.input), `${p.id} ${seed}`)
    assert.deepEqual(hiddenTests(p, 7), hiddenTests(p, 7), p.id)
    assert.notDeepEqual(hiddenTests(p, 7), hiddenTests(p, 8), p.id)
  }
})

test('output comparison ignores trailing space and newlines only', () => {
  assert.ok(sameOutput('1 2 \r\n3\n\n', '1 2\n3'))
  assert.ok(!sameOutput(' 1', '1'))
})
