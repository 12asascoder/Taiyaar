import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { findProject, stepLabel, type Step } from '../content/projects'
import { Code } from '../components/Code'
import { useStored } from '../lib/progress'
import NextStep from '../components/NextStep'

export default function Lesson() {
  const { lang, stack, project, step } = useParams()
  const { l, s, p } = findProject(lang, stack, project)
  const nav = useNavigate()
  const key = `lesson:${lang}/${stack}/${project}`
  const [done, setDone] = useStored<number[]>(key, [])
  const i = Math.min(Math.max(Number(step ?? 1) - 1, 0), (p?.steps.length ?? 1) - 1)
  useEffect(() => { if (p && !done.includes(i)) setDone([...done, i]) }, [i, p]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!l || !s || !p) return <p>Lesson not found. <Link to="/projects">Back to projects</Link></p>
  const cur = p.steps[i]
  const base = `/learn/${l.id}/${s.id}/${p.id}/`
  return (
    <>
      <div className="crumbs"><Link to="/projects">Languages</Link> › <Link to={`/projects/${l.id}/${s.id}`}>{s.title}</Link> › {p.title}</div>
      <nav className="stepper" aria-label="Lesson steps">
        {p.steps.map((x, k) => (
          <Link key={k} to={base + (k + 1)} className={(k === i ? 'on ' : '') + (done.includes(k) && k !== i ? 'done' : '')}>{stepLabel(x)}</Link>
        ))}
      </nav>
      <div className="progressbar"><div style={{ width: `${(100 * done.length) / p.steps.length}%` }} /></div>
      <section className="card">
        <span className="badge">Step {i + 1} of {p.steps.length}</span>
        <h1>{cur.title}</h1>
        <p className="muted small">{p.title} in {s.title}: {p.blurb}</p>
        <StepBody step={cur} storeKey={key} />
      </section>
      <div className="row" style={{ justifyContent: 'space-between', marginTop: 16 }}>
        <button disabled={i === 0} onClick={() => nav(base + i)}>← Previous</button>
        {i < p.steps.length - 1
          ? <button className="primary" onClick={() => nav(base + (i + 2))}>Next: {stepLabel(p.steps[i + 1])} →</button>
          : <span className="ok">✓ Lesson complete</span>}
      </div>
      {i === p.steps.length - 1 && <NextStep after="lesson" current={`${lang}/${stack}/${project}`} />}
    </>
  )
}

function StepBody({ step, storeKey }: { step: Step; storeKey: string }) {
  switch (step.kind) {
    case 'text': return <>
      {step.body.map((t, k) => <p key={k}>{t}</p>)}
      {step.build && <><h2>What you will build</h2><ul>{step.build.map(b => <li key={b}>{b}</li>)}</ul></>}
    </>
    case 'checklist': return <Checklist intro={step.intro} items={step.items} storeKey={storeKey + ':pre'} />
    case 'flow': return <FlowPlayer step={step} />
    case 'hld': return <>
      <p>{step.intro}</p><div className="tree">{step.tree}</div>
      <table style={{ marginTop: 16 }}><thead><tr><th>Part</th><th>Responsibility</th></tr></thead>
        <tbody>{step.parts.map(x => <tr key={x.name}><td><b>{x.name}</b></td><td>{x.does}</td></tr>)}</tbody></table>
    </>
    case 'lld': case 'walkthrough': return <>
      <p>{step.intro}</p>
      {step.files.map((f, k) => <div key={f.file}>
        <div className="filehead">{step.kind === 'walkthrough' ? `${k + 1}. ` : ''}{f.file}</div><p className="filenote">{f.note}</p>
        <Code code={f.code} lang={f.lang} />
      </div>)}
    </>
    case 'setup': return <>
      <p>{step.intro}</p>
      {step.commands.map(c => <div key={c.cmd} style={{ marginBottom: 12 }}><p className="filenote">{c.why}</p><Code code={c.cmd} lang="sh" /></div>)}
    </>
    case 'live': return <><p>{step.intro}</p>{step.demo === 'tasks-local' ? <LocalTasks /> : <ApiTasks />}</>
  }
}

function Checklist({ intro, items, storeKey }: { intro: string; items: string[]; storeKey: string }) {
  const [ticked, setTicked] = useStored<string[]>(storeKey, [])
  return <>
    <p>{intro}</p>
    {items.map(it => (
      <label key={it} style={{ display: 'flex', gap: 10, padding: '6px 0' }}>
        <input type="checkbox" checked={ticked.includes(it)} onChange={e => setTicked(e.target.checked ? [...ticked, it] : ticked.filter(x => x !== it))} />{it}
      </label>
    ))}
    <p className="small muted">{ticked.length} of {items.length} ready.</p>
  </>
}

function FlowPlayer({ step }: { step: Extract<Step, { kind: 'flow' }> }) {
  const [op, setOp] = useState(0)
  const [pos, setPos] = useState(-1)
  const timer = useRef<number>(0)
  const o = step.ops[op]
  useEffect(() => () => clearInterval(timer.current), [])
  function play(k: number) {
    clearInterval(timer.current)
    setOp(k); setPos(0)
    let n = 0
    timer.current = window.setInterval(() => {
      n++
      if (n >= step.ops[k].path.length) { clearInterval(timer.current); return }
      setPos(n)
    }, 1400)
  }
  const seen = new Set(o.path.slice(0, Math.max(pos, 0)))
  return <>
    <p>{step.intro}</p>
    <div className="row">
      {step.ops.map((x, k) => <button key={x.name} className={k === op ? 'primary' : ''} onClick={() => play(k)}>▶ {x.name}</button>)}
    </div>
    <div className="flow" aria-live="polite">
      {step.nodes.map((n, k) => <span key={n.id} style={{ display: 'contents' }}>
        {k > 0 && <span className="arrow">→</span>}
        <div className={'node' + (pos >= 0 && o.path[pos] === n.id ? ' on' : seen.has(n.id) ? ' seen' : '')}>{n.label}</div>
      </span>)}
    </div>
    <div className="caption">
      {pos < 0 ? 'Choose an operation to play it.' : <><b>{o.name}, step {pos + 1} of {o.path.length}:</b> {o.captions[pos]}</>}
    </div>
    {pos >= 0 && <div className="row" style={{ marginTop: 8 }}>
      <button disabled={pos <= 0} onClick={() => { clearInterval(timer.current); setPos(pos - 1) }}>‹ Back</button>
      <button disabled={pos >= o.path.length - 1} onClick={() => { clearInterval(timer.current); setPos(pos + 1) }}>Step ›</button>
    </div>}
  </>
}

type Task = { id: string; title: string; done: boolean }

function LocalTasks() {
  const [tasks, setTasks] = useStored<Task[]>('demo:tasks', [])
  const [title, setTitle] = useState('')
  function add(e: FormEvent) {
    e.preventDefault()
    const t = title.trim()
    if (!t) return
    setTasks([...tasks, { id: crypto.randomUUID(), title: t, done: false }]); setTitle('')
  }
  return <div className="live card" style={{ maxWidth: 520 }}>
    <h3>Tasks</h3>
    <form onSubmit={add} className="row"><label htmlFor="nt" className="small">New task</label>
      <input id="nt" type="text" value={title} onChange={e => setTitle(e.target.value)} style={{ flex: 1 }} /><button className="primary">Add</button></form>
    {tasks.length === 0 ? <p className="muted">No tasks yet.</p> : <ul>{tasks.map(t => (
      <li key={t.id}><label><input type="checkbox" checked={t.done} onChange={e => setTasks(tasks.map(x => x.id === t.id ? { ...x, done: e.target.checked } : x))} />{' '}
        <span style={{ textDecoration: t.done ? 'line-through' : 'none' }}>{t.title}</span></label>
        <button className="danger small" onClick={() => setTasks(tasks.filter(x => x.id !== t.id))} aria-label={'Delete ' + t.title}>Delete</button></li>))}</ul>}
  </div>
}

function ApiTasks() {
  const [demoId] = useStored('demo:id', crypto.randomUUID())
  const [tasks, setTasks] = useState<Task[]>([])
  const [title, setTitle] = useState('')
  const [log, setLog] = useState<string[]>([])
  async function call(method: string, path: string, body?: unknown) {
    const res = await fetch('/api/demo/tasks' + path, { method, headers: { 'Content-Type': 'application/json', 'X-Demo-Id': demoId }, body: body ? JSON.stringify(body) : undefined })
    const text = res.status === 204 ? '' : await res.text()
    setLog(l => [`${method} /api/demo/tasks${path}${body ? ' ' + JSON.stringify(body) : ''}\n← ${res.status} ${res.statusText} ${text}`, ...l].slice(0, 20))
    return { status: res.status, data: text ? JSON.parse(text) : null }
  }
  const refresh = async () => { const { data } = await call('GET', ''); setTasks(Array.isArray(data) ? data : []) } // visitors get an error object
  useEffect(() => { refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="grid two">
    <div className="live card">
      <h3>Tasks (from the API)</h3>
      <form className="row" onSubmit={async e => { e.preventDefault(); await call('POST', '', { title }); setTitle(''); refresh() }}>
        <input type="text" aria-label="New task" value={title} onChange={e => setTitle(e.target.value)} style={{ flex: 1 }} />
        <button className="primary">POST</button></form>
      <p className="small muted">Try POST with an empty title to see a 400.</p>
      <ul>{tasks.map(t => <li key={t.id}><label><input type="checkbox" checked={t.done} onChange={async e => { await call('PATCH', '/' + t.id, { done: e.target.checked }); refresh() }} /> {t.title}</label>
        <button className="danger small" onClick={async () => { await call('DELETE', '/' + t.id); refresh() }}>DELETE</button></li>)}</ul>
      <button className="small" onClick={() => call('GET', '/does-not-exist').then(() => {})}>GET a missing task (404)</button>
    </div>
    <div><h3>Requests and responses</h3><div className="reqlog">{log.join('\n\n') || 'Nothing yet.'}</div></div>
  </div>
}
