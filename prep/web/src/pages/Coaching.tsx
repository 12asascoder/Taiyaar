import { useEffect, useState } from 'react'
import { api, useMe } from '../lib/api'
import { SignIn } from './Account'

type Slot = { id: number; starts: number; mine: number; teaching: number; booked: number }
type Q = { skill: string; text: string }

export default function Coaching() {
  const { me, reload } = useMe()
  const [slots, setSlots] = useState<Slot[]>([])
  const [when, setWhen] = useState('')
  const [text, setText] = useState('')
  const [qs, setQs] = useState<Q[] | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState('')
  const load = () => api<Slot[]>('/slots').then(setSlots, e => setMsg(e.message))
  useEffect(() => { if (me) load() }, [me])
  if (me === undefined) return <p>Loading…</p>
  if (!me) return <><h1>Coaching</h1><SignIn onDone={reload} /></>
  const act = (fn: () => Promise<unknown>) => async () => { setMsg(''); try { await fn() } catch (e) { setMsg((e as Error).message) } }
  return (
    <>
      <h1>Coaching</h1>
      <h2>Questions from your résumé or a job description</h2>
      <textarea rows={6} maxLength={20000} value={text} onChange={e => setText(e.target.value)} aria-label="Résumé or job description" placeholder="Paste the text here. It is not stored." />
      <div className="row"><button className="primary" onClick={act(async () => setQs((await api('/questions', { text })).questions))}>Make questions</button></div>
      {qs && !qs.length && <p>No skills from our list were found in that text.</p>}
      {qs?.map(q => (
        <div className="card" key={q.skill}>
          <b>{q.text}</b>
          <textarea rows={3} maxLength={8000} aria-label={'Your answer about ' + q.skill} value={answers[q.skill] ?? ''} onChange={e => setAnswers({ ...answers, [q.skill]: e.target.value })} />
          <button onClick={act(async () => { const r = await api('/questions/score', { answer: answers[q.skill] ?? '' }); setNotes(n => ({ ...n, [q.skill]: [...(r.tips ?? []), r.followup].filter(Boolean).join(' ') || 'Recorded.' })) })}>Get feedback</button>
          {notes[q.skill] && <p className="small">{notes[q.skill]} <span className="muted">(automatic and unvalidated)</span></p>}
        </div>
      ))}
      <h2>Book a human interviewer</h2>
      {me.role === 'interviewer' && <div className="row">
        <input type="datetime-local" aria-label="New time you can offer" value={when} onChange={e => setWhen(e.target.value)} />
        <button onClick={act(async () => { await api('/slots', { starts: new Date(when).getTime() }); await load() })} disabled={!when}>Offer this time</button>
      </div>}
      {!slots.length && <p className="muted">No times are offered yet.</p>}
      <ul>{slots.map(s => <li key={s.id}>{new Date(s.starts).toLocaleString()}{' '}
        {s.mine ? <span className="chip ok">booked by you</span> : s.teaching ? <span className="chip">{s.booked ? 'booked' : 'open'}</span>
          : <button onClick={act(async () => { await api(`/slots/${s.id}/book`, {}); await load() })}>Book</button>}</li>)}</ul>
      {msg && <p className="bad" role="alert">{msg}</p>}
    </>
  )
}
