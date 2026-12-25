import { useEffect, useRef, useState } from 'react'
import { PROBLEMS } from '../content/problems'
import { run, type RunResult } from '../lib/runner'
import { recordEditor } from '../lib/editorEvents'

export type EngineReview = {
  model: string; score: number; threshold: number; above_threshold: boolean; shadow: boolean; gate_reasons: string[]
  evidence: string[]; signals: { paste_share: number; pastes: number; left_editor: number; away_share: number; keystroke_variation: number | null }
  limitation: string; evidence_kind: string
}
export type CodingResult = { problem: string; passed: number; total: number; seconds: number; review: EngineReview | null; reviewError?: string }

/** The coding environment inside the interview room. The Taiyaar Agent engine reviews the session when it is submitted. */
export default function CodePanel({ problemId, onSubmitted, onClose, hidden }: { hidden: boolean; problemId: string; onSubmitted: (r: CodingResult) => void; onClose: () => void }) {
  const p = PROBLEMS.find(x => x.id === problemId) ?? PROBLEMS[0]
  const [code, setCode] = useState(p.starter)
  const [res, setRes] = useState<RunResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [secs, setSecs] = useState(0)
  const box = useRef<HTMLTextAreaElement>(null)
  const rec = useRef<ReturnType<typeof recordEditor> | null>(null)
  const start = useRef(Date.now())

  useEffect(() => {
    setCode(p.starter); setRes(null); start.current = Date.now()
    rec.current = recordEditor(box.current!)
    const t = setInterval(() => setSecs(Math.round((Date.now() - start.current) / 1000)), 1000)
    return () => { clearInterval(t); rec.current?.stop() }
  }, [p])

  const passed = res?.results?.filter(x => x.ok).length ?? 0
  async function test() { setBusy(true); setRes(await run(code, p.fn, p.tests)); setBusy(false) }
  async function submit() {
    setBusy(true)
    const r = await run(code, p.fn, p.tests)
    setRes(r)
    const ok = r.results?.filter(x => x.ok).length ?? 0
    const events = rec.current!.finish(code.length)
    let review: EngineReview | null = null, reviewError: string | undefined
    try {
      const resp = await fetch('/api/engine/coding-review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ events }) })
      const body = await resp.json()
      if (resp.ok) review = body; else reviewError = body.error
    } catch { reviewError = 'The Taiyaar Agent engine could not be reached.' }
    setBusy(false)
    onSubmitted({ problem: p.title, passed: ok, total: p.tests.length, seconds: secs, review, reviewError })
  }

  return (
    <section className="codepanel" hidden={hidden} aria-label="Coding environment">
      <header><b>{p.title}</b> <span className="muted small">{p.level} · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>
        <button className="ghost" onClick={onClose} aria-label="Hide the editor">Hide</button></header>
      <p className="small">{p.prompt} <span className="muted">Write <code>{p.fn}</code> in JavaScript.</span></p>
      <textarea ref={box} className="code" spellCheck={false} value={code} aria-label="Code editor" onChange={e => setCode(e.target.value)}
        onKeyDown={e => { if (e.key === 'Tab') { e.preventDefault(); const el = e.currentTarget, s = el.selectionStart; setCode(code.slice(0, s) + '  ' + code.slice(el.selectionEnd)); requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2)) } }} />
      <div className="row">
        <button onClick={test} disabled={busy}>{busy ? 'Running…' : 'Run tests'}</button>
        <button className="primary" onClick={submit} disabled={busy}>Submit code</button>
        {res && (res.error ? <span className="bad small">{res.error}</span>
          : <span className={'small ' + (passed === p.tests.length ? 'ok' : 'bad')}>{passed} of {p.tests.length} tests passed</span>)}
      </div>
      {res?.results && <ul className="tests">{res.results.map((r, k) => <li key={k} className={r.ok ? 'ok' : 'bad'}>{r.ok ? '✓' : '✕'} <code>{p.fn}({p.tests[k].args.map(a => JSON.stringify(a)).join(', ')})</code>
        {!r.ok && <span className="muted"> expected {JSON.stringify(p.tests[k].expected)}, got {r.error ?? r.got}</span>}</li>)}</ul>}
    </section>
  )
}
