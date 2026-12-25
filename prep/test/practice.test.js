import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runPractice } from '../server/lib/practice.js'
import { backend } from '../server/lib/sandbox.js'
import { starter } from '../shared/signatures.js'
import { PROBLEMS } from '../web/src/content/problems.ts'

const solutions = {
  python: 'def twoSum(nums, target):\n    seen = {}\n    for i, n in enumerate(nums):\n        if target - n in seen: return [seen[target - n], i]\n        seen[n] = i',
  java: 'class Solution { static int[] twoSum(int[] a, int t) { for (int j = 1; j < a.length; j++) for (int i = 0; i < j; i++) if (a[i] + a[j] == t) return new int[]{i, j}; return new int[0]; } }',
  cpp: 'vector<int> twoSum(vector<int> a, int t) { for (int j = 1; j < (int)a.size(); j++) for (int i = 0; i < j; i++) if (a[i] + a[j] == t) return {i, j}; return {}; }',
}

test('a correct solution passes in each language', { skip: !backend() && 'no sandbox here' }, async () => {
  for (const [lang, code] of Object.entries(solutions)) {
    const out = await runPractice({ id: 'two-sum', lang, code })
    assert.equal(out.results?.filter(r => r.ok).length, 4, `${lang}: ${JSON.stringify(out)}`)
  }
})

// every starter must at least compile and run, which checks the argument types of all eight problems
test('every starter compiles in each language', { skip: !backend() && 'no sandbox here', timeout: 600_000 }, async () => {
  for (const p of PROBLEMS) for (const lang of ['python', 'java', 'cpp']) {
    let code = starter(p, lang)
    if (lang === 'java') code = code.replace('        \n', `        ${{ int: 'return 0;', boolean: 'return false;' }[code.match(/static (\S+)/)[1]] ?? 'return null;'}\n`)
    if (lang === 'cpp') code = code.replace('    \n', '    return {};\n')
    const out = await runPractice({ id: p.id, lang, code })
    assert.ok(out.results, `${p.id} ${lang}: ${out.error}`)
  }
})

test('rejects unknown languages and oversized code', async () => {
  await assert.rejects(runPractice({ id: 'two-sum', lang: 'bash', code: 'ls' }), /unknown/)
  await assert.rejects(runPractice({ id: 'two-sum', lang: 'python', code: 'x'.repeat(20_001) }), /20,000/)
})
