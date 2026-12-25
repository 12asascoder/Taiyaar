import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, clearLocal, signOut, syncProgress, useMe } from '../lib/api'
import Progress from '../components/Progress'
import SignIn from '../components/SignIn'

export default function Account() {
  const { me } = useMe()
  const [msg, setMsg] = useState('')
  const [password, setPassword] = useState('')
  if (me === undefined) return <p>Loading…</p>
  if (!me) return <SignIn />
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
