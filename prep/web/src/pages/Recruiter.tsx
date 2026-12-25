import { useEffect, useState, type FormEvent } from 'react'
import { api, useMe } from '../lib/api'
import { replayText, type Ev } from '../lib/capture'
import { SignIn } from './Account'

type Asm = { id: number; title: string; code: string; count: number; minutes: number; proctored: number; region: string }
type Row = { id: number; email: string; problem_id: string; lang: string; submitted: number | null; passed: number | null; total: number | null; flags: number | null; decision: { decision: string } | null }

export default function Recruiter() {
  const { me, reload } = useMe()
  const [list, setList] = useState<Asm[]>([])
  const [rows, setRows] = useState<Row[] | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const [asm, setAsm] = useState<number | null>(null)
  const [form, setForm] = useState({ title: '', count: 2, minutes: 45, proctored: false, study: false, region: 'default' })
  const [msg, setMsg] = useState('')
  const staff = me?.role === 'recruiter' || me?.role === 'admin'
  const load = () => api<Asm[]>('/assessments').then(setList, e => setMsg(e.message))
  useEffect(() => { if (staff) load() }, [staff])
  if (me === undefined) return <p>Loading…</p>
  if (!me) return <><h1>Recruiter</h1><SignIn onDone={reload} /></>
  if (!staff) return <><h1>Recruiter</h1><p>This account is not a recruiter. The server’s owner grants that role.</p></>
  const create = async (e: FormEvent) => { e.preventDefault(); try { await api('/assessments', form); setForm({ ...form, title: '' }); load() } catch (err) { setMsg((err as Error).message) } }
  return (
    <>
      <h1>Recruiter dashboard</h1>
      <p className="notice">Not for real hiring. Flags are evidence, never a verdict. You make and record every decision.</p>
      <form className="card form" onSubmit={create}>
        <label>Title<input type="text" required maxLength={120} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></label>
        <label>Problems<input type="number" min={1} max={5} value={form.count} onChange={e => setForm({ ...form, count: Number(e.target.value) })} /></label>
        <label>Minutes each<input type="number" min={5} max={180} value={form.minutes} onChange={e => setForm({ ...form, minutes: Number(e.target.value) })} /></label>
        <label>Data region<select value={form.region} onChange={e => setForm({ ...form, region: e.target.value })}>{['default', 'eu', 'uk', 'in', 'us'].map(r => <option key={r}>{r}</option>)}</select></label>
        <label><input type="checkbox" checked={form.proctored} onChange={e => setForm({ ...form, proctored: e.target.checked })} />Proctored (candidate must consent)</label>
        <label><input type="checkbox" checked={form.study} onChange={e => setForm({ ...form, study: e.target.checked })} />Research study (volunteers only, never applicants)</label>
        <button className="primary" type="submit">Create assessment</button>
      </form>
      <table><thead><tr><th>Title</th><th>Code to send candidates</th><th>Setup</th><th /></tr></thead>
        <tbody>{list.map(a => <tr key={a.id}><td>{a.title}</td><td><code>{a.code}</code></td><td>{a.count} × {a.minutes} min{a.proctored ? ', proctored' : ''}</td>
          <td><button onClick={async () => { setOpen(null); setAsm(a.id); setRows(await api(`/assessments/${a.id}/attempts`)) }}>Answers</button></td></tr>)}</tbody></table>
      {asm && <Accommodation key={asm} id={asm} />}
      {rows && (rows.length ? <table><thead><tr><th>Candidate</th><th>Problem</th><th>Tests</th><th>Flags</th><th>Decision</th><th /></tr></thead>
        <tbody>{rows.map(r => <tr key={r.id}><td>{r.email}</td><td>{r.problem_id} ({r.lang})</td><td>{r.passed === null ? 'in progress' : `${r.passed}/${r.total}`}</td><td>{r.flags ?? ''}</td><td>{r.decision?.decision.replace('_', ' ') ?? ''}</td>
          <td><button onClick={() => setOpen(r.id)}>Review</button></td></tr>)}</tbody></table> : <p>No answers yet.</p>)}
      {open && <Attempt key={open} id={open} />}
      {me.role === 'admin' && <Problems />}
      {msg && <p className="bad" role="alert">{msg}</p>}
    </>
  )
}

type Problem = { id: string; exposures: number; retired: boolean; submitted: number; leak: string | null }
function Problems() {
  const [list, setList] = useState<Problem[]>([])
  const [msg, setMsg] = useState('')
  const load = () => api<Problem[]>('/problems').then(setList, e => setMsg(e.message))
  useEffect(() => { load() }, [])
  return (
    <>
      <h2>Question bank</h2>
      <p className="small muted">A leak warning compares the last 20 submissions with earlier ones, so it needs at least 40. You decide whether to retire a question.</p>
      <table><thead><tr><th>Question</th><th>Shown</th><th>Submitted</th><th>Leak warning</th><th /></tr></thead>
        <tbody>{[...list].sort((a, b) => Number(Boolean(b.leak)) - Number(Boolean(a.leak)) || b.exposures - a.exposures).map(p =>
          <tr key={p.id}><td>{p.id}{p.retired && <span className="chip no">retired</span>}</td><td>{p.exposures}</td><td>{p.submitted}</td><td>{p.leak ?? ''}</td>
            <td><button onClick={async () => { try { await api(`/problems/${p.id}/retire`, { retired: !p.retired }); load() } catch (e) { setMsg((e as Error).message) } }}>{p.retired ? 'Restore' : 'Retire'}</button></td></tr>)}</tbody></table>
      {msg && <p className="bad" role="alert">{msg}</p>}
    </>
  )
}

function Accommodation({ id }: { id: number }) {
  const [f, setF] = useState({ email: '', extraPercent: 50, note: '' })
  const [msg, setMsg] = useState('')
  return (
    <form className="card form" onSubmit={async e => { e.preventDefault(); try { await api(`/assessments/${id}/accommodations`, f); setMsg('Saved. It applies to problems started from now.') } catch (err) { setMsg((err as Error).message) } }}>
      <b>Accommodation for one candidate</b>
      <label>Candidate’s email<input type="email" required value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></label>
      <label>Extra time (%)<input type="number" min={0} max={200} value={f.extraPercent} onChange={e => setF({ ...f, extraPercent: Number(e.target.value) })} /></label>
      <label>Note for the reviewer (for example dictation or screen reader)<input type="text" maxLength={500} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} /></label>
      <button type="submit">Save</button>
      {msg && <p role="status">{msg}</p>}
    </form>
  )
}

function Attempt({ id }: { id: number }) {
  const [a, setA] = useState<any>(null)
  const [step, setStep] = useState(Infinity)
  const [note, setNote] = useState('')
  const [shot, setShot] = useState<number | null>(null)
  const [msg, setMsg] = useState('')
  useEffect(() => { api('/attempts/' + id).then(setA, e => setMsg(e.message)) }, [id])
  if (!a) return <p>{msg || 'Loading…'}</p>
  const edits: Ev[] = a.history.filter((e: Ev) => e.k === 'edit'), at = Math.min(step, edits.length), r = a.result
  const decide = (decision: string) => async () => { try { await api(`/attempts/${id}/decision`, { decision, note }); setA(await api('/attempts/' + id)); setMsg('Decision recorded.') } catch (e) { setMsg((e as Error).message) } }
  return (
    <section className="card">
      <h2>{a.email}: {a.problem}</h2>
      <p className="small muted">{a.notice}</p>
      {a.accommodation && <p className="notice">Accommodation: {a.accommodation.extra_percent}% extra time. {a.accommodation.note} Dictation and assistive technology can insert text without key presses.</p>}
      {!r ? <p>Not submitted yet.</p> : <>
        <p>Hidden tests passed: {r.passed} of {r.total}{r.compileError && ' (did not compile)'}</p>
        <h3>Flags to look into</h3>
        {r.flags.length ? <ul>{r.flags.map((f: string) => <li key={f}>{f}</li>)}</ul> : <p>None. That does not show the work was unaided.</p>}
        <h3>Context (unvalidated, not reasons on their own)</h3>
        <ul>{r.observations.map((f: string) => <li key={f}>{f}</li>)}{r.similar.map((s: any) => <li key={s.attempt}>Similar to attempt {s.attempt}: {Math.round(s.similarity * 100)}%</li>)}</ul>
        {r.detector && <p className="small">Released detector: score {r.detector.score.toFixed(3)}, review threshold {r.detector.threshold.toFixed(3)} (tested on {r.detector.tested_on} data only). Not used for flags: it marked 15–40% of simulated honest editing sessions.</p>}
      </>}
      <h3>How the code developed</h3>
      <input type="range" min={0} max={edits.length} value={at} aria-label="Replay position" onChange={e => setStep(Number(e.target.value))} />
      <p className="small muted">Edit {at} of {edits.length}{at > 0 && ` · ${Math.round(edits[at - 1].t / 1000)} s · ${edits[at - 1].v}`}</p>
      <pre className="code">{replayText(a.starter, edits.slice(0, at))}</pre>
      {a.code !== null && <><h3>Submitted code</h3><pre className="code">{a.code}</pre></>}
      {a.followups && <><h3>Follow-up questions</h3>{a.followups.map((q: string, i: number) => <p key={i}><b>{q}</b><br />{a.answers?.[i] || <span className="muted">no answer</span>}</p>)}</>}
      {a.consent && <p className="small">Proctoring consent {new Date(a.consent.at).toLocaleString()}{a.consent.waivedCamera && ' · no camera (accommodation)'}</p>}
      {a.snapshots.length > 0 && <><h3>Snapshots (each view is logged)</h3>
        <div className="row">{a.snapshots.map((s: any) => <button key={s.id} onClick={() => setShot(s.id)}>{new Date(s.ts).toLocaleTimeString()}{s.prompt && ' · ' + s.prompt}</button>)}</div>
        {shot && <img src={`/api/snapshots/${shot}`} alt="Camera snapshot" />}</>}
      <h3>Your decision</h3>
      {a.decision && <p>{a.decision.decision.replace('_', ' ')} by {a.decision.by}: {a.decision.note}</p>}
      <textarea rows={3} maxLength={2000} aria-label="Reason for your decision" placeholder="Reason (required)" value={note} onChange={e => setNote(e.target.value)} />
      <div className="row">
        <button onClick={decide('no_concern')} disabled={note.length < 3}>No concern</button>
        <button onClick={decide('follow_up')} disabled={note.length < 3}>Talk to the candidate</button>
        <button onClick={decide('concern')} disabled={note.length < 3}>Concern</button>
        <button disabled={!a.decision} onClick={async () => { try { setMsg('Export: ' + (await api(`/attempts/${id}/export`, {})).status) } catch (e) { setMsg((e as Error).message) } }}>Send to applicant tracking</button>
      </div>
      {msg && <p role="status">{msg}</p>}
    </section>
  )
}
