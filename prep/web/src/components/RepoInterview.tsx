import { useState } from 'react'
import { score } from '../../../shared/scorer.js'
import NextStep from './NextStep'
import { finishedRepo } from '../lib/profile'

type Q = { id: string; text: string; tip: string; followup: string; kind: string; points: { id: string; label: string; followup: string; phrases: string[] }[] }

export default function RepoInterview() {
  const [url, setUrl] = useState('')
  const [repo, setRepo] = useState<{ name: string; questions: Q[] } | null>(null)
  const [k, setK] = useState(0)
  const [answer, setAnswer] = useState('')
  const [result, setResult] = useState<ReturnType<typeof score> | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function load(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(''); setRepo(null)
    try {
      const res = await fetch('/api/repo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setRepo(data); setK(0); setAnswer(''); setResult(null)
    } catch (e) { setErr((e as Error).message || 'Could not reach the server.') }
    setBusy(false)
  }

  const q = repo?.questions[k]
  return (
    <section className="card">
      <h2>Get questioned on your own project</h2>
      <p className="muted small">Paste a public GitHub repository. You get interview questions about its parts, dependencies and files. Questions come from fixed rules, not an AI model.</p>
      <form className="row" onSubmit={load}>
        <input type="text" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://github.com/owner/name" aria-label="GitHub repository link" required />
        <button className="primary" disabled={busy}>{busy ? 'Reading…' : 'Ask me'}</button>
      </form>
      {err && <p className="bad small">{err}</p>}
      {repo && q && <>
        <p className="small muted">{repo.name} · question {k + 1} of {repo.questions.length}</p>
        <h3>{q.text}</h3>
        <details className="tip"><summary>Tip</summary>{q.tip}</details>
        <textarea rows={6} value={answer} onChange={e => setAnswer(e.target.value)} aria-label="Your answer" style={{ width: '100%' }} />
        <div className="row">
          <button className="primary" disabled={!answer.trim()} onClick={() => { setResult(score(q, answer)); if (k + 1 === repo.questions.length) finishedRepo(repo.name) }}>Check my answer</button>
          {k + 1 < repo.questions.length && <button className="ghost" onClick={() => { setK(k + 1); setAnswer(''); setResult(null) }}>Next question</button>}
        </div>
        {result && <div>
          <div>{result.points.map((p: { id: string; label: string; covered: boolean }) => <span key={p.id} className={'chip ' + (p.covered ? 'ok' : 'no')}>{p.label}</span>)}</div>
          <p className="small"><b>Follow-up:</b> {result.followup}</p>
          <p className="tiny muted">This checks that you mentioned each point, not that what you said is correct.</p>
        </div>}
        {result && k + 1 === repo.questions.length && <NextStep after="repo" />}
      </>}
    </section>
  )
}
