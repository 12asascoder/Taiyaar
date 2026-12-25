// Practice mode only: runs the learner's own code in their own browser. Its CSP forbids all network access.
onmessage = e => {
  const { code, fn, tests } = e.data
  let f
  try { f = new Function(code + '\nreturn ' + fn)() } catch (err) { postMessage({ error: String(err) }); return }
  if (typeof f !== 'function') { postMessage({ error: 'Define a function named ' + fn }); return }
  postMessage({ results: tests.map(t => {
    try {
      const got = f(...structuredClone(t.args))
      return { ok: JSON.stringify(got) === JSON.stringify(t.expected), got: JSON.stringify(got) }
    } catch (err) { return { ok: false, error: String(err) } }
  }) })
}
