// The eight practice problems in Python, Java and C++. JavaScript runs in the browser; these run in the server sandbox.
// The learner writes one function; a small harness calls it on every test and prints one "@@ <json>" line each.
import { PROBLEMS } from '../../web/src/content/problems.ts'
import { SIGNATURES } from '../../shared/signatures.js'
import { runCode } from './sandbox.js'
import { Refuse } from './security.js'

const str = s => JSON.stringify(s) // also a valid Python, Java and C++ literal for these ASCII tests

function literal(lang, type, v) {
  if (type === 'int' || type === 'boolean') return String(v)
  if (type === 'String') return lang === 'cpp' ? `std::string(${str(String(v))})` : str(String(v)) // lru ops mix words and numbers
  const inner = type.slice(0, -2), items = v.map(x => literal(lang, inner, x)).join(', ')
  if (lang === 'java') return `new ${type}{${items}}`
  return `${cppType(type)}{${items}}`
}
const cppType = t => t.endsWith('[]') ? `std::vector<${cppType(t.slice(0, -2))}>` : t === 'String' ? 'std::string' : t === 'boolean' ? 'bool' : t

const JAVA = (code, calls) => `import java.util.*;
${code}
class Main {
  static String j(Object o) {
    if (o instanceof String s) return "\\"" + s.replace("\\\\", "\\\\\\\\").replace("\\"", "\\\\\\"") + "\\"";
    if (o instanceof int[] a) return Arrays.toString(a);
    if (o instanceof Object[] a) return j(Arrays.asList(a));
    if (o instanceof Collection<?> c) return "[" + String.join(",", c.stream().map(Main::j).toList()) + "]";
    return String.valueOf(o);
  }
  public static void main(String[] args) {
${calls.map(c => `    try { System.out.println("@@ " + j(Solution.${c})); } catch (Throwable e) { System.out.println("@! " + e); }`).join('\n')}
  }
}
`
const CPP = (code, calls) => `#include <algorithm>
#include <climits>
#include <cctype>
#include <iostream>
#include <list>
#include <map>
#include <set>
#include <stack>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <vector>
using namespace std;
${code}
static string j(int v) { return to_string(v); }
static string j(bool v) { return v ? "true" : "false"; }
static string j(const string& s) { string o = "\\""; for (char c : s) { if (c == '"' || c == '\\\\') o += '\\\\'; o += c; } return o + "\\""; }
template <class T> static string j(const vector<T>& v) { string o = "["; for (size_t i = 0; i < v.size(); i++) o += (i ? "," : "") + j(v[i]); return o + "]"; }
int main() {
${calls.map(c => `  try { auto r = ${c}; cout << "@@ " << j(r) << endl; } catch (const exception& e) { cout << "@! " << e.what() << endl; }`).join('\n')}
}
`
const PYTHON = (code, fn, tests) => `${code}

import json as _json
for _args in _json.loads(${str(JSON.stringify(tests.map(t => t.args)))}):
    try:
        print("@@ " + _json.dumps(${fn}(*_args), separators=(",", ":")), flush=True)
    except Exception as e:
        print("@! " + type(e).__name__ + ": " + str(e)[:200], flush=True)
`

export function program(problem, lang, code) {
  const fn = problem.fn
  if (lang === 'python') return PYTHON(code, fn, problem.tests)
  const [args] = SIGNATURES[problem.id]
  const calls = problem.tests.map(t => `${fn}(${t.args.map((v, i) => literal(lang, args[i], v)).join(', ')})`)
  return (lang === 'java' ? JAVA : CPP)(code, calls)
}

/** Same result shape as the in-browser runner: {error} or {results: [{ok, got?, error?}]}. */
export async function runPractice({ id, lang, code }, run = runCode) {
  const p = PROBLEMS.find(x => x.id === id)
  if (!p || !['python', 'java', 'cpp'].includes(lang)) throw new Refuse(400, 'unknown problem or language')
  if (typeof code !== 'string' || !code.trim() || code.length > 20_000) throw new Refuse(400, 'code must be 1 to 20,000 characters')
  const out = await run(lang, program(p, lang, code), [''])
  if (out.compileError) return { error: out.compileError }
  const [r] = out.runs
  const lines = r.stdout.split('\n').filter(l => /^@[@!] /.test(l))
  if (!lines.length) return { error: r.reason === 'time' || r.reason === 'time or memory' ? 'Time or memory limit exceeded.' : r.stderr || 'The program produced no result.' }
  return { results: p.tests.map((t, i) => {
    const line = lines[i]
    if (!line) return { ok: false, error: r.reason ?? 'did not finish' }
    if (line[1] === '!') return { ok: false, error: line.slice(3) }
    let got = line.slice(3)
    try { got = JSON.stringify(JSON.parse(got)) } catch { /* shown as printed */ }
    return { ok: got === JSON.stringify(t.expected), got }
  }) }
}
