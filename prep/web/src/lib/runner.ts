// Runs the learner's code against tests in a Web Worker (off the page, killed after 2 s).
const WORKER = `onmessage = (e) => {
  const { code, fn, tests } = e.data
  let f
  try { f = new Function(code + '\\nreturn ' + fn)() } catch (err) { postMessage({ error: String(err) }); return }
  if (typeof f !== 'function') { postMessage({ error: 'Define a function named ' + fn }); return }
  postMessage({ results: tests.map(t => {
    try {
      const got = f(...structuredClone(t.args))
      return { ok: JSON.stringify(got) === JSON.stringify(t.expected), got: JSON.stringify(got) }
    } catch (err) { return { ok: false, error: String(err) } }
  }) })
}`

export type RunResult = { error?: string; results?: { ok: boolean; got?: string; error?: string }[] }

export function run(code: string, fn: string, tests: { args: unknown[]; expected: unknown }[], ms = 2000): Promise<RunResult> {
  return new Promise(resolve => {
    const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }))
    const w = new Worker(url)
    const done = (r: RunResult) => { clearTimeout(t); w.terminate(); URL.revokeObjectURL(url); resolve(r) }
    const t = setTimeout(() => done({ error: 'Time limit exceeded (2 s). Is there an infinite loop?' }), ms)
    w.onmessage = e => done(e.data)
    w.onerror = e => done({ error: e.message })
    w.postMessage({ code, fn, tests })
  })
}
