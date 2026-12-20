import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { score, COVER_THRESHOLD } from '../shared/scorer.js'

const bank = JSON.parse(readFileSync(new URL('../shared/interview.json', import.meta.url)))
const q = id => bank.tracks.flatMap(t => t.questions).find(x => x.id === id)

test('good answer covers more points than a vague or off-topic one', () => {
  const good = score(q('fe-state'), `State is data that a component owns and that changes over time, created with useState.
    When you call the setter React will re-render the component with the new value.
    You should update it immutably, for example by making a new array with the spread operator instead of pushing.
    If two sibling components need the same data I lift state up to their closest common parent and pass it down as props.`)
  const vague = score(q('fe-state'), 'React is a library by Meta. I have used it in a few projects and I like it a lot.')
  const off = score(q('fe-state'), 'I enjoy cooking pasta on weekends and going for long walks with my dog in the park.')
  assert.equal(good.coverage, 1)
  assert.ok(vague.coverage <= 0.25, JSON.stringify(vague.points))
  assert.equal(off.coverage, 0, JSON.stringify(off.points))
  assert.equal(good.followup, q('fe-state').followup)
  assert.equal(off.followup, q('fe-state').points[0].followup)
})

test('STAR and wording notes for behavioural answers', () => {
  const r = score(q('hr-failure'), 'We had a bug. We fixed it. We were fine.')
  assert.ok(r.notes.some(n => n.includes('STAR')))
  assert.ok(r.notes.some(n => n.includes('short')))
  const full = score(q('hr-failure'), `At my last job I was responsible for the weekly release. I made a mistake: I missed a migration
    step and the app was down for 20 minutes. I rolled back, told my lead, and I wrote a checklist and added a test.
    As a result we have had no failed releases since then, and I learned to automate checks rather than rely on memory.`)
  assert.deepEqual(full.star, { situation: true, task: true, action: true, result: true })
  for (const n of [...r.notes, ...full.notes]) assert.doesNotMatch(n, /nervous|confiden|personality|emotion|stammer/i)
})

test('every question is well formed', () => {
  for (const t of bank.tracks) for (const x of t.questions) {
    assert.ok(x.points.length >= 3 && x.followup && x.tip, x.id)
    for (const p of x.points) assert.ok(p.phrases.length && p.followup, `${x.id}/${p.id}`)
  }
  assert.ok(COVER_THRESHOLD > 0 && COVER_THRESHOLD < 1)
})
