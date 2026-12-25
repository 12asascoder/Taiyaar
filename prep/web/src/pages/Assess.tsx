import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError, useMe } from '../lib/api'
import { diff, replayText, sender, type Ev } from '../lib/capture'
import { SignIn } from './Account'

type View = { attempt: number; number: number; of: number; proctored: boolean; lang: string; key: string; nextSeq: number; deadline: number; serverNow: number; started: number
  starter: string; instruction: string | null; history: Ev[]; problem: { title: string; level: string; statement: string; input: string; output: string; examples: [string, string][] } }
type Run = { compileError?: string; runs?: { input: string; expected: string; got: string; error: string | null; ok: boolean }[] }
const LANGS = { python: 'Python', javascript: 'JavaScript', java: 'Java', cpp: 'C++' }
const PROMPTS = ['Look to your left, then back', 'Look to your right, then back', 'Raise one hand', 'Look up, then back']
const VIRTUAL = /obs|virtual|manycam|snap camera|droidcam|xsplit/i

export default function Assess() {
  const { me, reload } = useMe()
  const [code, setCode] = useState('')
  const [lang, setLang] = useState('python')
  const [view, setView] = useState<View | null>(null)
  const [needsConsent, setNeedsConsent] = useState(false)
  const [agree, setAgree] = useState(false)
  const [camera, setCamera] = useState(true)
  const [study, setStudy] = useState(false)
  const [research, setResearch] = useState(false)
  const [followups, setFollowups] = useState<{ attempt: number; questions: string[] } | null>(null)
  const [done, setDone] = useState(false)
  const [msg, setMsg] = useState('')
  if (me === undefined) return <p>Loading…</p>
  if (!me) return <><h1>Assessment</h1><SignIn onDone={reload} /></>

  async function join(e?: FormEvent) {
    e?.preventDefault(); setMsg('')
    try {
      const r = await api('/join', { code: code.trim(), lang, ...(needsConsent && { consent: agree, camera }), ...(study && { research }) })
      if (r.done) { setView(null); setDone(true) } else { setView(r); if (r.proctored) document.documentElement.requestFullscreen?.().catch(() => {}) }
    } catch (err) {
      if (err instanceof ApiError && err.status === 403 && /proctored/.test(err.message)) setNeedsConsent(true)
      if (err instanceof ApiError && err.status === 403 && /research study/.test(err.message)) setStudy(true)
      setMsg((err as Error).message)
    }
  }

  return (
    <>
      <h1>Assessment</h1>
      <p className="notice">Not for real hiring. This system has not passed its release gates or legal review.</p>
      {followups ? <Followups {...followups} onDone={() => { setFollowups(null); setView(null); join() }} />
        : view ? <Editor key={view.attempt} view={view} camera={camera} onSubmitted={questions => { setFollowups({ attempt: view.attempt, questions }); setView(null) }} />
          : done ? <p>You have finished. A person will review your answers. You can close this page.</p>
            : <form className="card form" onSubmit={join}>
              <label>Assessment code<input type="text" value={code} onChange={e => setCode(e.target.value)} required maxLength={40} /></label>
              <label>Language<select value={lang} onChange={e => setLang(e.target.value)}>{Object.entries(LANGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <p className="small">Recorded while you work: every edit to your code with its time, pastes, leaving the window, and the code you submit. No single signal decides anything; a person reviews it, and you can ask for your data from the Account page.</p>
              {needsConsent && <fieldset>
                <legend>This assessment is proctored</legend>
                <p className="small">It also asks for full screen and screen sharing (only whether sharing stops is recorded, not the screen), and takes camera snapshots, some after a short movement prompt. Snapshots are encrypted, seen only by the reviewer, logged on each view and deleted after the retention period.</p>
                <label><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} />I agree to this recording</label>
                <label><input type="checkbox" checked={!camera} onChange={e => setCamera(!e.target.checked)} />No camera (accommodation, or I have none). The reviewer is told, and it is not held against me.</label>
              </fieldset>}
              {study && <fieldset>
                <legend>Research study</legend>
                <p className="small">Your edit timing and code are used to measure how well the checks work, including how often they wrongly flag honest people. Evaluation only, never training. It has no effect on any job or grade. You must be 18 or over. You can stop at any time and delete your data from the Account page. Each problem comes with an instruction to follow.</p>
                <label><input type="checkbox" checked={research} onChange={e => setResearch(e.target.checked)} />I am 18 or over and agree to take part</label>
              </fieldset>}
              <button className="primary" type="submit" disabled={(needsConsent && !agree) || (study && !research)}>Start</button>
              <p className="small muted">Need more time or a different arrangement? Ask before you start: see Contact.</p>
            </form>}
      {msg && <p className="bad" role="alert">{msg}</p>}
    </>
  )
}

function Editor({ view, camera, onSubmitted }: { view: View; camera: boolean; onSubmitted: (q: string[]) => void }) {
  const [code, setCode] = useState(() => replayText(view.starter, view.history))
  const [run, setRun] = useState<Run | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [prompt, setPrompt] = useState('')
  const [left, setLeft] = useState(view.deadline - view.serverNow)
  const offset = useRef(view.serverNow - Date.now())
  const now = () => Math.max(0, Date.now() + offset.current - view.started)
  const out = useRef<ReturnType<typeof sender>>(null)
  out.current ??= sender(view.attempt, view.key, view.nextSeq, now)
  const prev = useRef(code)
  const lastKey = useRef(0)
  const video = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const s = out.current!
    const blur = () => s.push('blur'), focus = () => s.push('focus')
    const fs = () => { if (!document.fullscreenElement) s.push('fullscreen_exit') }
    addEventListener('blur', blur); addEventListener('focus', focus)
    if (view.proctored) document.addEventListener('fullscreenchange', fs)
    if ((screen as { isExtended?: boolean }).isExtended) s.push('multi_monitor')
    const tick = setInterval(() => setLeft(view.deadline - Date.now() - offset.current), 1000)
    const beat = setInterval(() => s.flush().catch(e => setMsg('Not saved yet: ' + e.message)), 5000)
    return () => { removeEventListener('blur', blur); removeEventListener('focus', focus); document.removeEventListener('fullscreenchange', fs); clearInterval(tick); clearInterval(beat) }
  }, [view])

  useEffect(() => {
    if (!view.proctored) return
    const s = out.current!, streams: MediaStream[] = []
    let stopped = false, timer: ReturnType<typeof setTimeout>
    const shot = async (text?: string) => {
      const v = video.current
      if (!v?.videoWidth) return
      const c = Object.assign(document.createElement('canvas'), { width: 320, height: Math.round(320 * v.videoHeight / v.videoWidth) })
      c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)
      await api(`/attempts/${view.attempt}/snapshot`, { jpeg: c.toDataURL('image/jpeg', .6).split(',')[1], ...(text && { prompt: text }) }).catch(e => setMsg(e.message))
    }
    const next = () => {
      timer = setTimeout(() => {
        if (Math.random() < .3) { const p = PROMPTS[Math.floor(Math.random() * PROMPTS.length)]; setPrompt(p); timer = setTimeout(() => { shot(p); setPrompt(''); next() }, 4000) } else { shot(); next() }
      }, 30_000 + Math.random() * 30_000)
    }
    navigator.mediaDevices.getDisplayMedia?.({ video: true }).then(m => { if (stopped) return m.getTracks().forEach(t => t.stop()); streams.push(m); m.getVideoTracks()[0].onended = () => s.push('screen_stop') }, () => s.push('screen_stop'))
    if (camera) navigator.mediaDevices.getUserMedia({ video: { width: 640 } }).then(m => {
      if (stopped) return m.getTracks().forEach(t => t.stop())
      streams.push(m)
      if (VIRTUAL.test(m.getVideoTracks()[0].label)) s.push('virtual_camera')
      video.current!.srcObject = m
      timer = setTimeout(() => { shot(); next() }, 3000)
    }, () => setMsg('The camera could not start. Tell the reviewer, or use the no-camera option.'))
    return () => { stopped = true; clearTimeout(timer); streams.forEach(m => m.getTracks().forEach(t => t.stop())) }
  }, [view, camera])

  function change(next: string, via: string) {
    out.current!.push('edit', { ...diff(prev.current, next), v: via })
    prev.current = next
    setCode(next)
  }
  async function send(kind: 'run' | 'submit') {
    setBusy(true); setMsg('')
    try {
      if (kind === 'run') out.current!.push('run')
      await out.current!.flush()
      const r = await api(`/attempts/${view.attempt}/${kind}`, { code: prev.current })
      if (kind === 'run') setRun(r); else onSubmitted(r.followups)
    } catch (e) { setMsg((e as Error).message) }
    setBusy(false)
  }
  const p = view.problem, secs = Math.max(0, Math.round(left / 1000))
  return (
    <>
      <p><b>{p.title}</b> · {p.level} · problem {view.number} of {view.of} · <span role="timer">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')} left</span></p>
      {view.instruction && <p className="notice"><b>Study instruction:</b> {view.instruction}</p>}
      <p>{p.statement} Read from standard input and print to standard output.</p>
      <p className="small"><b>Input:</b> {p.input} <b>Output:</b> {p.output}</p>
      {p.examples.map(([i, o], k) => <div className="example" key={k}><pre className="code">{i}</pre><pre className="code">{o}</pre></div>)}
      <textarea className="code" spellCheck={false} aria-label="Code editor" value={code}
        onKeyDown={e => {
          lastKey.current = performance.now()
          if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); const el = e.currentTarget; el.setRangeText('    ', el.selectionStart, el.selectionEnd, 'end'); change(el.value, 'key') }
        }}
        onChange={e => {
          const type = (e.nativeEvent as InputEvent).inputType ?? '', d = diff(prev.current, e.target.value)
          const via = type.startsWith('insertFromPaste') ? 'paste' : type === 'insertFromDrop' ? 'drop'
            : d.s.length > 1 && performance.now() - lastKey.current > 500 && !type.startsWith('history') ? 'other' : 'key'
          change(e.target.value, via)
        }} />
      <p className="small muted">Press Shift+Tab to move out of the editor.</p>
      <div className="row">
        <button onClick={() => send('run')} disabled={busy}>Run examples</button>
        <button className="primary" onClick={() => send('submit')} disabled={busy}>Submit (once)</button>
        {busy && <span className="muted">Working…</span>}
      </div>
      {run?.compileError && <pre className="code">{run.compileError}</pre>}
      {run?.runs && <ul className="tests">{run.runs.map((r, k) => <li key={k} className={r.ok ? 'ok' : 'bad'}>{r.ok ? '✓' : '✕'} example {k + 1}{!r.ok && <> — expected <code>{r.expected}</code>, got <code>{r.error ?? r.got}</code></>}</li>)}</ul>}
      {prompt && <p className="notice" role="alert">{prompt}</p>}
      {view.proctored && camera && <video ref={video} className="selfview" autoPlay muted playsInline />}
      {msg && <p className="bad" role="alert">{msg}</p>}
    </>
  )
}

function Followups({ attempt, questions, onDone }: { attempt: number; questions: string[]; onDone: () => void }) {
  const [answers, setAnswers] = useState<string[]>(questions.map(() => ''))
  const [msg, setMsg] = useState('')
  return (
    <>
      <h2>A few questions about your code</h2>
      <p className="small">Answer in your own words. You have 10 minutes.</p>
      {questions.map((q, i) => <label key={i} className="card">{q}<textarea rows={4} maxLength={2000} value={answers[i]} onChange={e => setAnswers(answers.map((a, j) => j === i ? e.target.value : a))} /></label>)}
      <button className="primary" onClick={async () => { try { await api(`/attempts/${attempt}/followups`, { answers }); onDone() } catch (e) { setMsg((e as Error).message) } }}>Send answers</button>
      {msg && <><p className="bad" role="alert">{msg}</p><button onClick={onDone}>Continue</button></>}
    </>
  )
}
