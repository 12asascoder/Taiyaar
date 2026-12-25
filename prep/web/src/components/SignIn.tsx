import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError } from '../lib/api'

/** The sign-up box. A dialog over the page when `onClose` is given, otherwise a card in the page. */
export default function SignIn({ onClose }: { onClose?: () => void }) {
  const [demo, setDemo] = useState<boolean>() // unknown until the server says; no flash of the wrong form
  const [staff, setStaff] = useState(false) // a staff account still asks for its password in demo mode
  const [create, setCreate] = useState(true)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => { fetch('/api/auth/mode').then(r => r.json()).then(c => setDemo(Boolean(c.demo)), () => setDemo(false)) }, [])
  useEffect(() => { if (box.current && !box.current.open) box.current.showModal() }, [])

  const emailOnly = demo === true && !staff
  async function submit(e: FormEvent) {
    e.preventDefault(); setMsg(''); setBusy(true)
    try {
      await api(emailOnly ? '/auth/demo' : create && !staff ? '/auth/register' : '/auth/login', emailOnly ? { email } : { email, password })
      location.reload() // every part of the page reads who is signed in, and their progress, afresh
    } catch (err) {
      setMsg((err as Error).message); setBusy(false)
      if (emailOnly && (err as ApiError).status === 403) setStaff(true)
    }
  }

  const signingUp = create && !staff && !emailOnly
  const form = (
    <form className="auth" data-auth onSubmit={submit}>
      {onClose && <button type="button" className="auth-close" onClick={onClose} aria-label="Close">✕</button>}
      <div className="auth-mark" aria-hidden>T</div>
      <h2>{emailOnly || demo === undefined ? 'Sign in to Taiyaar' : signingUp ? 'Create your account' : 'Welcome back'}</h2>
      <p className="auth-sub">{emailOnly || demo === undefined ? 'Enter your email to continue.' : 'Save your progress and pick up where you left off.'}</p>
      {demo !== undefined && <>
        <input type="email" autoComplete="email" placeholder="Email" aria-label="Email" value={email} onChange={e => setEmail(e.target.value)} required autoFocus />
        {!emailOnly && <input type="password" autoComplete={signingUp ? 'new-password' : 'current-password'} placeholder={signingUp ? 'Password (10 characters or more)' : 'Password'}
          aria-label="Password" minLength={10} value={password} onChange={e => setPassword(e.target.value)} required />}
        {msg && <p className="auth-error" role="alert">{msg}</p>}
        <button className="primary auth-go" disabled={busy}>{busy ? 'Please wait…' : signingUp ? 'Create account' : 'Continue'}</button>
        {!emailOnly && !staff && <p className="auth-switch">{create ? 'Already have an account?' : 'New to Taiyaar?'}{' '}
          <button type="button" onClick={() => { setCreate(!create); setMsg('') }}>{create ? 'Sign in' : 'Create account'}</button></p>}
      </>}
      <p className="auth-fine">{emailOnly ? 'Demo mode: no password is checked. ' : ''}<a href="/privacy">Privacy</a></p>
    </form>
  )
  return onClose ? <dialog ref={box} className="authbox" onClose={onClose} aria-label="Sign in">{form}</dialog>
    : <div className="authbox inline">{form}</div>
}
