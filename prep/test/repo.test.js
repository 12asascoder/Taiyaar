import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parse, questionsFor } from '../server/lib/repo.js'
import { score } from '../shared/scorer.js'

const files = {
  'README.md': '# shop\nShop lets small sellers list products and take orders from buyers online.\n',
  'package.json': '{"dependencies":{"express":"^5"}}',
  'server/orders.js': 'export function placeOrder(cart) { return cart }\n',
}
const fake = async url => url.includes('api.github.com')
  ? Response.json({ tree: Object.entries(files).map(([path, t]) => ({ path, type: 'blob', size: t.length })) })
  : new Response(files[decodeURIComponent(url.split('/HEAD/')[1])])

test('asks about what is in the repository and scores answers', async () => {
  const { questions } = await questionsFor('https://github.com/someone/shop.git', fake)
  const text = questions.map(q => q.text).join(' ')
  assert.match(text, /express/)
  assert.match(text, /server\/orders\.js/)
  assert.match(text, /placeOrder/)
  const q = questions.find(q => q.id === 'fn')
  assert.equal(score(q, 'It takes a cart and returns it. I would test an empty cart edge case.').coverage, 1)
})

test('only GitHub repositories are accepted', async () => {
  for (const bad of ['http://169.254.169.254/a/b', 'https://github.com.evil.com/a/b', 'github.com/a/..', 'a/b/c', 42, ''])
    assert.throws(() => parse(bad), /GitHub repository link/, String(bad))
  await assert.rejects(questionsFor('a/b', async () => new Response('', { status: 404 })), /public repositories/)
})
