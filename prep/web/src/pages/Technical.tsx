import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PROBLEMS, QUIZ } from '../content/problems'
import { run, type RunResult } from '../lib/runner'
import { load, save, useStored } from '../lib/progress'
import { api, useMe } from '../lib/api'
import { starter } from '../../../shared/signatures.js'

import NextStep from '../components/NextStep'

const NAMES = { javascript: 'JavaScript', python: 'Python', java: 'Java', cpp: 'C++' } as const
type Lang = keyof typeof NAMES

export default function Technical() {
  const [solved] = useStored<Record<string, boolean>>('solved', {})
  const [answers, setAnswers] = useStored<Record<number, number>>('quiz', {})
  const right = QUIZ.filter((q, k) => answers[k] === q.answer).length
  return (
    <>
      <div className="crumbs"><Link to="/">Home</Link> › Technical round</div>
      <h1>Technical round</h1>
      <p className="muted">Solve problems against real tests with a timer running, as in an online assessment. Say your approach out loud as you go: interviewers grade the reasoning too.</p>
      <h2>Coding problems</h2>
      <div className="grid">
        {PROBLEMS.map(p => (
          <Link key={p.id} to={'/technical/' + p.id} className="card top-green">
            <span className="badge">{p.level}</span><h3>{p.title}</h3>
            <p className="small muted">{p.prompt.slice(0, 90)}…</p>
            <span className={solved[p.id] ? 'ok small' : 'muted small'}>{solved[p.id] ? '✓ Solved' : 'Not solved yet'}</span>
          </Link>
        ))}
      </div>
      <h2>Concepts quiz <span className="small muted">({right} of {QUIZ.length} right)</span></h2>
      {QUIZ.map((q, k) => {
        const a = answers[k]
        return (
          <section key={k} className="card" style={{ marginBottom: 12 }}>
            <span className="badge">{q.topic}</span><b>{q.q}</b>
            <div className="row">{q.options.map((o, j) => (
              <button key={o} disabled={a !== undefined} onClick={() => setAnswers({ ...answers, [k]: j })}
                className={a === undefined ? '' : j === q.answer ? 'primary' : j === a ? 'danger' : ''}>{o}</button>
            ))}</div>
            {a !== undefined && <p className="small"><b className={a === q.answer ? 'ok' : 'bad'}>{a === q.answer ? 'Correct.' : 'Not quite.'}</b> {q.why}</p>}
          </section>
        )
      })}
      {Object.keys(answers).length > 0 && <button onClick={() => setAnswers({})}>Reset quiz</button>}
    </>
  )
}

// keyed by id so moving to the next problem starts with a fresh timer and results
export function ProblemPage() {
  const { id } = useParams()
  return <OneProblem key={id} id={id} />
}

function OneProblem({ id }: { id?: string }) {
  const p = PROBLEMS.find(x => x.id === id)
  const [lang, setLang] = useStored<Lang>('lang', 'javascript')
  const { me } = useMe()
  // each language keeps its own code; JavaScript keeps the old key so saved work is not lost
  const key = `code:${p?.id}${lang === 'javascript' ? '' : '-' + lang}`
  const first: string = p ? starter(p, lang) : ''
  const [saved, setSaved] = useState<{ key: string; code: string }>({ key: '', code: '' })
  const code = saved.key === key ? saved.code : load<string>(key, first)
  const setCode = (c: string) => { setSaved({ key, code: c }); save(key, c) }
  const [solved, setSolved] = useStored<Record<string, boolean>>('solved', {})
  const [res, setRes] = useState<RunResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [show, setShow] = useState<'none' | 'hint' | 'solution'>('none')
  const [secs, setSecs] = useState(0)
  const t = useRef(0)
  useEffect(() => { t.current = window.setInterval(() => setSecs(s => s + 1), 1000); return () => clearInterval(t.current) }, [])
  if (!p) return <p>Not found. <Link to="/technical">Back</Link></p>
  async function go() {
    setBusy(true)
    const r: RunResult = lang === 'javascript' ? await run(code, p!.fn, p!.tests)
      : await api<RunResult>('/practice/run', { id: p!.id, lang, code }).catch((e: Error) => ({ error: e.message }))
    setRes(r); setBusy(false)
    if (r.results?.every(x => x.ok)) { setSolved({ ...solved, [p!.id]: true }); clearInterval(t.current) }
  }
  const passed = res?.results?.filter(x => x.ok).length ?? 0
  return (
    <>
      <div className="crumbs"><Link to="/technical">Technical round</Link> › {p.title}</div>
      <div className="row" style={{ justifyContent: 'space-between' }}><h1>{p.title} <span className="badge">{p.level}</span></h1>
        <span className="chip" aria-label="Time spent">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span></div>
      <p>{p.prompt}</p>
      <p><label className="small">Language{' '}
        <select value={lang} onChange={e => { setLang(e.target.value as Lang); setRes(null) }}>
          {Object.entries(NAMES).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label></p>
      <p className="small muted">Write a function named <code>{p.fn}</code> in {NAMES[lang]}. It runs {lang === 'javascript' ? 'in your browser' : 'in a sandbox on the server'} against {p.tests.length} tests.</p>
      {lang !== 'javascript' && me === null && <p className="notice small">Running {NAMES[lang]} needs an account, because the code runs on the server. <Link to="/account">Sign in or sign up</Link>.</p>}
      <textarea className="code" spellCheck={false} value={code} aria-label="Your code"
        onChange={e => setCode(e.target.value)}
        onKeyDown={e => { if (e.key === 'Tab') { e.preventDefault(); const el = e.currentTarget, s = el.selectionStart; setCode(code.slice(0, s) + '  ' + code.slice(el.selectionEnd)); requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2)) } }} />
      <div className="row" style={{ marginTop: 10 }}>
        <button className="primary" onClick={go} disabled={busy}>{busy ? 'Running…' : 'Run tests'}</button>
        <button onClick={() => setShow(show === 'hint' ? 'none' : 'hint')}>Hint</button>
        <button onClick={() => setShow('solution')}>Show approach</button>
        <button onClick={() => { setCode(first); setRes(null) }}>Reset code</button>
      </div>
      {show !== 'none' && <div className="notice" style={{ marginTop: 12 }}>{show === 'hint' ? p.hint : <><b>Approach:</b> {p.approach} <b>Complexity:</b> {p.complexity}</>}</div>}
      {res && <section className="card" style={{ marginTop: 14 }}>
        {res.error ? <p className="bad"><b>Error:</b> {res.error}</p> : <>
          <b className={passed === p.tests.length ? 'ok' : 'bad'}>{passed} of {p.tests.length} tests passed{passed === p.tests.length ? '. Solved!' : '.'}</b>
          <table><tbody>{res.results!.map((r, k) => (
            <tr key={k}><td className={r.ok ? 'ok' : 'bad'}>{r.ok ? '✓' : '✕'}</td><td><code>{p.fn}({p.tests[k].args.map(a => JSON.stringify(a)).join(', ')})</code></td>
              <td className="small">expected <code>{JSON.stringify(p.tests[k].expected)}</code>{!r.ok && <>, got <code>{r.error ?? r.got}</code></>}</td></tr>
          ))}</tbody></table>
          {passed === p.tests.length && <p className="small muted">Now explain the time and space complexity out loud, as you would to an interviewer.</p>}
        </>}
      </section>}
      {passed === p.tests.length && <NextStep after="problem" current={p.id} />}
    </>
  )
}
