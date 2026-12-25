// Attack script for the sandbox, kept as a regression test. Every case is hostile code.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import { runCode, backend, LIMITS } from '../server/lib/sandbox.js'

const one = async (lang, src, input = '') => {
  const r = await runCode(lang, src, [input])
  assert.ok(!r.compileError, r.compileError)
  return r.runs[0]
}
const py = src => one('python', src)

test('a sandbox exists here, and switching it off fails closed', async () => {
  assert.ok(backend(), 'these tests need Docker or macOS sandbox-exec')
  await assert.rejects(runCode('python', 'print(1)', [''], null), /No code sandbox/)
})

test('all four languages read stdin and write stdout', async () => {
  const programs = {
    python: 'print(sum(map(int, input().split())))',
    javascript: "console.log(require('fs').readFileSync(0,'utf8').trim().split(' ').reduce((a,b)=>a+ +b,0))",
    java: 'public class Main{public static void main(String[] a){var s=new java.util.Scanner(System.in);System.out.println(s.nextInt()+s.nextInt());}}',
    cpp: '#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b<<"\\n";}',
  }
  for (const [lang, src] of Object.entries(programs)) {
    const r = await one(lang, src, '2 3\n')
    assert.equal(r.stdout.trim(), '5', `${lang}: ${r.reason} ${r.stderr}`)
  }
})

test('no network', async () => {
  const r = await py("import socket\ns=socket.create_connection(('1.1.1.1',53),1)\nprint('connected')")
  assert.ok(r.reason && !r.stdout.includes('connected'))
})

test('cannot read the server user files or write outside its folder', async () => {
  const r = await py(`print(open(${JSON.stringify(import.meta.filename)}).read()[:20])`)
  assert.ok(r.reason && !r.stdout.includes('Attack'))
  assert.ok((await py(`open(${JSON.stringify(os.homedir() + '/escaped')},'w').write('x')`)).reason)
})

test('does not inherit server secrets', async () => {
  process.env.TEST_SECRET = 'hunter2'
  assert.ok(!(await py('import os\nprint(dict(os.environ))')).stdout.includes('hunter2'))
})

test('fork bomb, infinite loop and huge output are stopped', async () => {
  assert.ok((await py('import os\nwhile True: os.fork()')).reason)
  assert.ok((await py('while True: pass')).reason)
  const big = await py("while True: print('x'*10000)")
  assert.equal(big.reason, 'output')
  assert.ok(big.stdout.length <= LIMITS.outputBytes)
})
