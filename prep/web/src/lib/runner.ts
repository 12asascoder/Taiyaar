// Runs the learner's code against tests in a Web Worker (public/runner-worker.js, no network), killed after 2 s.
export type RunResult = { error?: string; results?: { ok: boolean; got?: string; error?: string }[] }

export function run(code: string, fn: string, tests: { args: unknown[]; expected: unknown }[], ms = 2000): Promise<RunResult> {
  return new Promise(resolve => {
    const w = new Worker('/runner-worker.js')
    const done = (r: RunResult) => { clearTimeout(t); w.terminate(); resolve(r) }
    const t = setTimeout(() => done({ error: 'Time limit exceeded (2 s). Is there an infinite loop?' }), ms)
    w.onmessage = e => done(e.data)
    w.onerror = e => done({ error: e.message })
    w.postMessage({ code, fn, tests })
  })
}
