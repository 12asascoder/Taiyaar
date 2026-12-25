import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, clearLocal, signOut, syncProgress, useMe } from '../lib/api'
import Progress from '../components/Progress'

export function SignIn({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState('')
  const [demo, setDemo] = useState(false)
  const [staff, setStaff] = useState(false) // a staff account still asks for its password in demo mode
  useEffect(() => { fetch('/api/config').then(r => r.json()).then(c => setDemo(Boolean(c.demoLogin))).catch(() => {}) }, [])
  async function enter(e: FormEvent) {
    e.preventDefault(); setMsg('')
    try { await api('/auth/demo', { email }); onDone() } catch (err) { setMsg((err as Error).message); if ((err as { status?: number }).status === 403) setStaff(true) }
  }
  const go = (kind: 'login' | 'register') => async (e?: FormEvent) => {
    e?.preventDefault(); setMsg('')
    try { await api('/auth/' + kind, { email, password }); onDone() } catch (err) { setMsg((err as Error).message) }
  }
  if (demo && !staff) return (
    <form className="card form" onSubmit={enter}>
      <label>Email<input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required /></label>
      <div className="row"><button className="primary" type="submit">Continue</button></div>
      {msg && <p className="bad" role="alert">{msg}</p>}
      <p className="small muted">Demo mode: no password is checked, so do not put private information here.</p>
    </form>
  )
  return (
    <form className="card form" onSubmit={go('login')}>
      <label>Email<input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required /></label>
      <label>Password (10 characters or more)<input type="password" autoComplete="current-password" minLength={10} value={password} onChange={e => setPassword(e.target.value)} required /></label>
      <div className="row"><button className="primary" type="submit">Sign in</button><button type="button" onClick={() => go('register')()}>Create account</button></div>
      {msg && <p className="bad" role="alert">{msg}</p>}
      <p className="small muted">Your account keeps your progress across devices.</p>
    </form>
  )
}

export default function Account() {
  const { me, reload } = useMe()
  const [msg, setMsg] = useState('')
  const [password, setPassword] = useState('')
  if (me === undefined) return <p>Loading…</p>
  if (!me) return <><h1>Sign in</h1><SignIn onDone={reload} /></>
  const act = (fn: () => Promise<string>) => async () => { try { setMsg(await fn()) } catch (e) { setMsg((e as Error).message) } }
  return (
    <>
      <h1>Profile</h1>
      <p>{me.email} · {me.role} · plan: {me.plan}</p>
      <div className="row">
        <Link to="/assess">Take an assessment</Link>
        <Link to="/coaching">Coaching</Link>
        {(me.role === 'recruiter' || me.role === 'admin') && <Link to="/recruiter">Recruiter dashboard</Link>}
      </div>
      <Progress />
      <section className="card">
      <h2>Your data</h2>
      <div className="row">
        <button onClick={act(async () => `Synced ${await syncProgress()} items of progress.`)}>Sync progress</button>
        <a className="btn" href="/api/account/export" download>Download my data</a>
        <button onClick={act(async () => (await api('/pay/checkout', {}), 'Payments are in test mode. No money can be taken.'))}>Upgrade (test mode)</button>
        <button onClick={act(async () => (await api('/identity/check', {}), 'No identity provider is connected, so you were not verified.'))}>Check identity</button>
        <button onClick={act(async () => { await signOut(); return '' })}>Sign out</button>
      </div>
      </section>
      <section className="card">
      <h2>Delete account</h2>
      <p className="small">Removes your account, answers, recordings of edits and snapshots. This cannot be undone.</p>
      <div className="row">
        <input type="password" aria-label="Password to confirm deletion" placeholder="Password" value={password} onChange={e => setPassword(e.target.value)} />
        <button className="danger" disabled={password.length < 10} onClick={act(async () => { await api('/account/delete', { password }); clearLocal(); location.assign('/'); return '' })}>Delete my account</button>
      </div>
      </section>
      {msg && <p role="status">{msg}</p>}
    </>
  )
}
