import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { features, check } from '../server/lib/process.js'
import { analyse, replay } from '../server/lib/replay.js'
import { session, HONEST } from '../study/editsim.js'
import { fit, evaluate } from '../study/process_eval.mjs'

const model = JSON.parse(readFileSync(new URL('../server/lib/process_model.json', import.meta.url)))

test('the shipped thresholds come from honest development sessions and can be rebuilt', () => {
  assert.deepEqual(fit(), model)
})

test('too little typing says nothing; hostile edits cannot break it', () => {
  assert.equal(features('', [{ k: 'edit', p: 0, d: 0, s: 'x', v: 'key', t: 1 }]), null)
  assert.equal(check('', [{ k: 'edit', p: 99, d: 99, s: 'x', t: 1 }, { k: 'run', t: 2 }], model), null)
})

test('simulated honest groups stay rarely marked (release check: under 2% each)', () => {
  const r = evaluate(model, 300, 5_000_000, false)
  for (const kind of HONEST) assert.ok(r[kind].process / r[kind].n < 0.02 && r[kind].flags / r[kind].n < 0.02, `${kind}: ${JSON.stringify(r[kind])}`)
  assert.equal(r.paste.flags, r.paste.n, 'a pasted solution is still flagged')
  assert.equal(r.inject.flags, r.inject.n, 'an injected block is still flagged')
})

test('the result is context for a person, never a flag', () => {
  for (let seed = 0; seed < 100; seed++) {
    const events = session('retype', seed)
    if (!check('', events, model)?.below) continue
    const out = analyse('', events, replay('', events).text, { elapsedMs: 1e9, gap: false })
    assert.deepEqual(out.flags, [])
    assert.ok(out.observations.some(o => o.includes('simulated sessions only')))
    return
  }
  assert.fail('no straight transcription was marked at all')
})
