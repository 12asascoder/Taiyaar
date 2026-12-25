import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import NextStep from '../components/NextStep'
import { useRecording, type TranscriptSource } from '../components/useRecording'
import CodePanel, { type CodingResult } from '../components/CodePanel'
import { describe, type DeliveryStats } from '../lib/delivery'
import { textSignals, transcriptSupported } from '../lib/transcript'
import { load, save } from '../lib/progress'
import { PROBLEMS } from '../content/problems'
import { speak, stopSpeaking, voiceSupported } from '../lib/voice'

type Q = { id: string; text: string; kind: string; tip: string }
type Track = { id: string; title: string; blurb: string; questions: Q[] }
type Score = { words: number; coverage: number | null; followup: string; notes: string[]; star: Record<string, boolean> | null
  points: { id: string; label: string; covered: boolean; score: number }[]; model: string }
type Turn = { q: Q; answer: string; followupAnswer?: string; score: Score; delivery: DeliveryStats | null; text: ReturnType<typeof textSignals> | null }
type Settings = { mic: boolean; camera: boolean; delivery: boolean; transcript: TranscriptSource; voice: boolean; handsFree: boolean }

// Technical tracks end with a coding exercise in the room's own editor.
const CODING: Record<string, string> = { frontend: 'palindrome', backend: 'two-sum' }

export default function Interview() {
  const [tracks, setTracks] = useState<Track[]>([])
  const [loadError, setLoadError] = useState('')
  const [track, setTrack] = useState<Track | null>(null)
  const [s, setS] = useState<Settings>({ mic: true, camera: true, delivery: true, transcript: 'off', voice: false, handsFree: true })
  useEffect(() => { fetch('/api/interview/tracks').then(r => r.json()).then(setTracks).catch(() => setLoadError('Could not reach the server.')) }, [])

  if (track) return <Room track={track} settings={s} setSettings={setS} onExit={() => setTrack(null)} />
  return (
    <>
      <div className="crumbs"><Link to="/">Home</Link> › Interview round</div>
      <h1>Mock interview</h1>
      <p className="muted">A live, spoken interview room. The Taiyaar Agent asks, you answer out loud, and it follows up on what your answer did not cover. Technical tracks end with a coding exercise in the room’s editor, which the Taiyaar Agent reviews.</p>
      {loadError && <p className="bad">{loadError}</p>}
      <div className="grid">{tracks.map(t => (
        <button key={t.id} className="card" onClick={() => setTrack(t)}><span className="eyebrow">{t.questions.length} questions{CODING[t.id] ? ' · coding' : ''}</span>
          <h3>{t.title}</h3><p className="small muted">{t.blurb}</p><span className="cta">Enter the room ›</span></button>
      ))}</div>
      <h2>Before you join</h2>
      <section className="card"><SettingsList s={s} set={setS} /></section>
    </>
  )
}

function useServerStt() {
  const [server, setServer] = useState(false)
  useEffect(() => { fetch('/api/config').then(r => r.json()).then(c => setServer(Boolean(c.speechToText))).catch(() => {}) }, [])
  return server
}

// Without speech-to-text the words cannot be scored, so say so up front and offer it in one press.
function SttChoice({ set }: { set: (source: TranscriptSource) => void }) {
  const server = useServerStt()
  if (!server && !transcriptSupported) return <p className="small bad">No speech-to-text is available here, so only your delivery can be scored.</p>
  return (
    <div className="notice small">
      <p>To get feedback on <b>what</b> you say, turn on speech-to-text. {server ? 'Taiyaar’s runs on this server and deletes the audio at once.' : 'Your browser’s may send audio to the browser’s provider.'}</p>
      <div className="row">
        {server && <button className="primary" onClick={() => set('server')}>Use Taiyaar’s speech-to-text</button>}
        {transcriptSupported && <button onClick={() => set('browser')}>Use my browser’s</button>}
      </div>
    </div>
  )
}

function SettingsList({ s, set }: { s: Settings; set: (s: Settings) => void }) {
  const server = useServerStt()
  return (
    <div className="settings">
      <label><input type="checkbox" checked={s.camera} onChange={e => set({ ...s, camera: e.target.checked })} /> Show my camera. It is a self-view only, so the interview feels real: nothing is recorded, sent or analysed.</label>
      <label><input type="checkbox" checked={s.mic} onChange={e => set({ ...s, mic: e.target.checked })} /> Use my microphone. You answer out loud; pace and pauses are measured on this device. No audio leaves it unless you choose a speech-to-text option below.</label>
      <label><input type="checkbox" checked={s.handsFree} disabled={!s.mic} onChange={e => set({ ...s, handsFree: e.target.checked })} /> Hands-free: start listening when the Taiyaar Agent finishes speaking, and end my turn after about 2.5 s of silence</label>
      {voiceSupported && <label><input type="checkbox" checked={s.voice} onChange={e => set({ ...s, voice: e.target.checked })} /> Let the Taiyaar Agent speak with this device’s built-in voice (optional)</label>}
      {s.voice && <p className="notice small">The voice is your operating system’s speech voice, not a Taiyaar model. Only a voice that runs on this device is used; if there is none, questions are shown as text.</p>}
      <label><input type="checkbox" checked={s.delivery} onChange={e => set({ ...s, delivery: e.target.checked })} /> Show delivery measurements (turn off to focus on content only)</label>
      {server || transcriptSupported
        ? <label>Speech to text, needed for feedback on <i>what</i> you said{' '}
          <select value={s.transcript} disabled={!s.mic} onChange={e => set({ ...s, transcript: e.target.value as TranscriptSource })}>
            <option value="off">Off (delivery feedback only)</option>
            {server && <option value="server">Taiyaar’s speech-to-text</option>}
            {transcriptSupported && <option value="browser">My browser’s speech recognition</option>}
          </select></label>
        : <p className="small muted">No speech-to-text is available here, so the Taiyaar Agent can give delivery feedback (pace, pauses) but cannot score what you said.</p>}
      {s.transcript === 'server' && <p className="notice small">Your recorded answer is sent to this Taiyaar server, turned into text there with the distil-whisper model (not built by us), and the audio is deleted at once. English only. The words appear after you finish.</p>}
      {s.transcript === 'browser' && <p className="notice small">The browser’s speech recognition is not part of this platform. Chrome and Edge may send your audio to Google or Microsoft to transcribe it.</p>}
    </div>
  )
}

type Phase = 'intro' | 'ask' | 'feedback' | 'code' | 'code-done' | 'done'
type Line = { who: 'agent' | 'you'; text: string }

function Room({ track, settings: s, setSettings, onExit }: { track: Track; settings: Settings; setSettings: (s: Settings) => void; onExit: () => void }) {
  const coding = CODING[track.id]
  const [phase, setPhase] = useState<Phase>('intro')
  const [k, setK] = useState(0)
  const [followMode, setFollowMode] = useState(false)
  const [current, setCurrent] = useState<Turn | null>(null)
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [chat, setChat] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [codeOpen, setCodeOpen] = useState(false)
  const [editorUsed, setEditorUsed] = useState(false) // once opened, the editor stays mounted so hiding it keeps the code
  if (codeOpen && !editorUsed) setEditorUsed(true)
  const [problem, setProblem] = useState(coding ?? 'two-sum')
  const [codeResult, setCodeResult] = useState<CodingResult | null>(null)
  const [showCode, setShowCode] = useState(false)
  const [log, setLog] = useState<Line[]>([])
  const r = useRecording(s.transcript)
  const q = track.questions[k]

  const intro = `Hi! I’m the Taiyaar Agent, and I’ll be your interviewer today for the ${track.title}${/round$/i.test(track.title) ? '' : ' round'}. I’ll ask ${track.questions.length} questions${coding ? ', then we’ll do a short coding exercise together' : ''}. You’ll answer out loud: when I finish speaking, it’s your turn. Ready when you are.`
  const said = (() => {
    if (phase === 'intro') return intro
    if (phase === 'ask') return followMode && current ? current.score.followup : q.text
    if (phase === 'feedback' && !current!.score.points.length) return 'Thanks. I couldn’t score the content without speech-to-text, but here is how you delivered it.'
    if (phase === 'feedback') return current!.followupAnswer ? 'Thanks, that’s clearer. Here is what your answer covered.' : 'Thanks. Here is what your answer covered.'
    if (phase === 'code') return `Let’s do a short coding exercise. I’ve opened an editor: ${PROBLEMS.find(p => p.id === problem)?.title}. Think out loud as you go, and press Submit code when you’re done.`
    if (phase === 'code-done') return 'Thanks. Now walk me through your approach, and its time and space complexity, as you would to an interviewer.'
    return 'That’s the end of the interview. Thank you for your time. Here is your summary.'
  })()
  useEffect(() => { setLog(l => l.length && l[l.length - 1].text === said ? l : [...l, { who: 'agent', text: said }]) }, [said])

  // Spoken answers only. The words come from the opt-in browser transcript; without it only delivery is measured.
  async function endTurn() {
    if (!r.recording) return
    setBusy(true)
    const out = await r.stop()
    setBusy(false)
    if (!out || phase !== 'ask') return
    const words = out.text.trim()
    if (words) return submit(words, out.stats)
    if (!out.stats?.spoke) { setErr('I didn’t hear anything. Press the microphone and answer out loud.'); return }
    if (s.transcript !== 'off' && !out.transcriptFailed) { setErr('I heard you but couldn’t make out the words. Please answer again.'); if (s.handsFree) listen(); return }
    setCurrent({ q, answer: '', delivery: out.stats, text: null, score: { words: 0, coverage: null, followup: '', star: null, points: [], model: 'content not scored',
      notes: ['What you said was not scored: speech-to-text was off or unavailable, so there is insufficient evidence about the content. Delivery is measured below.'] } })
    setPhase('feedback')
  }
  const endRef = useRef(endTurn); endRef.current = endTurn
  const listen = () => { setErr(''); r.start(() => endRef.current()) }
  async function toggleMic() { if (r.recording) await endTurn(); else listen() }

  async function submit(words: string, delivery: DeliveryStats | null) {
    const full = followMode && current ? current.answer + '\n' + words : words
    setBusy(true); setLog(l => [...l, { who: 'you', text: words }])
    try {
      const res = await fetch('/api/interview/score', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ track: track.id, question: q.id, answer: full }) })
      if (!res.ok) throw new Error(String(res.status))
      const score: Score = await res.json()
      setCurrent(followMode && current ? { ...current, followupAnswer: words, score, delivery: delivery ?? current.delivery, text: textSignals(full) }
        : { q, answer: words, score, delivery, text: textSignals(words) })
      setPhase('feedback')
    } catch { setErr('The interviewer could not be reached. Check that the server is running.') }
    setBusy(false)
  }

  // The Taiyaar Agent speaks its line (if the voice is on), then hands the turn to you and listens.
  useEffect(() => {
    let gone = false
    const after = () => { if (!gone && phase === 'ask' && s.mic && s.handsFree && !r.recording) listen() }
    if (s.voice) speak(said, after); else after()
    return () => { gone = true; stopSpeaking() }
  }, [said, phase]) // eslint-disable-line react-hooks/exhaustive-deps

  function next() {
    if (current) setTurns(t => [...t, current])
    setCurrent(null); setFollowMode(false); setShowCode(false)
    if (k + 1 < track.questions.length) { setK(k + 1); setPhase('ask') }
    else if (coding && !codeResult) { setPhase('code'); setCodeOpen(true) }
    else setPhase('done')
  }

  function coded(res: CodingResult) {
    setCodeResult(res); setCodeOpen(false); setEditorUsed(false); setShowCode(true); setLog(l => [...l, { who: 'you', text: `Submitted code for ${res.problem}: ${res.passed} of ${res.total} tests passed.` }])
    if (phase === 'code') setPhase('code-done')
  }

  useEffect(() => {
    if (phase !== 'done') return
    save('interviews', [...load<unknown[]>('interviews', []), { at: new Date().toISOString(), track: track.id,
      turns: turns.map(t => ({ q: t.q.id, coverage: t.score.coverage, words: t.score.words, delivery: t.delivery })),
      coding: codeResult && { problem: codeResult.problem, passed: codeResult.passed, total: codeResult.total, engine_score: codeResult.review?.score ?? null } }].slice(-50))
  }, [phase]) // eslint-disable-line react-hooks/exhaustive-deps

  const status = r.recording ? 'Listening' : busy ? 'Thinking' : phase === 'ask' || phase === 'code-done' ? 'Your turn' : phase === 'code' ? 'Coding' : phase === 'intro' ? 'Waiting' : phase === 'feedback' ? 'Feedback' : 'Done'
  const progress = phase === 'done' ? '' : phase === 'code' || phase === 'code-done' ? 'Coding exercise' : `Question ${Math.min(k + 1, track.questions.length)} of ${track.questions.length}`

  return (
    <div className={'room' + (codeOpen ? ' coding' : '')} role="dialog" aria-label="Interview room">
      <div className="room-top"><span className="dots" aria-hidden /> <b>Taiyaar Agent</b><span className="muted"> · {track.title}{progress && ' · ' + progress}</span></div>
      <div className="stage">
        <div className="agent">
          <span className="dots big" aria-hidden />
          <p className="said" aria-live="polite">{said}</p>
          {phase === 'ask' && !followMode && <details className="tip"><summary>Tip</summary>{q.tip}</details>}
          {err && <p className="bad small">{err}</p>}
          <div className="row actions">
            {phase === 'intro' && <button className="primary" onClick={() => setPhase('ask')}>I’m ready</button>}
            {phase === 'ask' && <><button className={r.recording ? 'primary' : 'pill'} onClick={toggleMic} disabled={!s.mic || busy}>{r.recording ? 'I’m done' : 'Answer out loud'}</button>{(followMode || ((!s.mic || r.error) && !r.recording)) && <button className="ghost" onClick={next}>{followMode ? 'Skip the follow-up' : 'Skip this question'}</button>}</>}
            {phase === 'feedback' && <>{!current?.followupAnswer && current?.score.followup && <button className="primary" onClick={() => { setFollowMode(true); setPhase('ask') }}>Answer the follow-up</button>}
              <button className="pill" onClick={next}>{k + 1 < track.questions.length ? 'Next question' : coding && !codeResult ? 'Go to the coding exercise' : 'Finish interview'}</button></>}
            {phase === 'code' && !codeOpen && <button className="primary" onClick={() => setCodeOpen(true)}>Open the editor</button>}
            {phase === 'code-done' && <button className="pill" onClick={() => setPhase('done')}>Finish interview</button>}
          </div>
          {s.mic && s.transcript === 'off' && (phase === 'intro' || (phase === 'feedback' && !current?.score.points.length)) &&
            <SttChoice set={source => { setSettings({ ...s, transcript: source }); if (phase === 'feedback') { setCurrent(null); setPhase('ask') } }} />}
          <span className={'status' + (r.recording ? ' live' : '')}><span className="dots" aria-hidden />{status}</span>
          {r.recording && (r.text || r.interim) && <p className="heard">{r.text} <span className="muted">{r.interim}</span></p>}
          {!s.mic && phase === 'ask' && <p className="small bad">The microphone is off in settings. This interview is answered out loud.</p>}
          {r.error && <p className="small bad">{r.error}</p>}
          {phase === 'feedback' && current && <Feedback turn={current} showDelivery={s.delivery} />}
          {showCode && codeResult && phase !== 'done' && <CodeFeedback res={codeResult} />}
          {phase === 'done' && <><Summary turns={turns} code={codeResult} showDelivery={s.delivery} /><NextStep after="interview" /></>}
        </div>
        {(codeOpen || editorUsed) && <CodePanel hidden={!codeOpen} problemId={problem} onSubmitted={coded} onClose={() => setCodeOpen(false)} />}
        {!codeOpen && <SelfView on={s.camera} level={r.level} />}
        {codeOpen && <div className="pip"><SelfView on={s.camera} level={r.level} /></div>}
      </div>

      {chat && <aside className="drawer" aria-label="Transcript">
        <header><b>Transcript</b><button className="ghost" onClick={() => setChat(false)}>Close</button></header>
        <div className="log">{log.map((l, i) => <p key={i} className={l.who}><span>{l.who === 'agent' ? 'Taiyaar Agent' : 'You'}</span>{l.text}</p>)}</div>
      </aside>}

      {settingsOpen && <div className="popover" role="dialog" aria-label="Settings"><SettingsList s={s} set={setSettings} />
        <button className="ghost" onClick={() => setSettingsOpen(false)}>Done</button></div>}

      <div className="horizon" aria-hidden />
      <nav className="dock" aria-label="Interview controls">
        <button className={r.recording ? 'on' : ''} onClick={toggleMic} disabled={!s.mic || busy} aria-label={r.recording ? 'Stop answering' : 'Answer out loud'} title={s.mic ? 'Microphone' : 'Microphone is off in settings'}>
          <svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg></button>
        <button className={settingsOpen ? 'on' : ''} onClick={() => setSettingsOpen(!settingsOpen)} aria-label="Settings">
          <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></svg></button>
        <button className={chat ? 'on' : ''} onClick={() => setChat(!chat)} aria-label="Transcript">
          <svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z" /></svg></button>
        <button className={codeOpen ? 'on' : ''} onClick={() => setCodeOpen(!codeOpen)} aria-label={codeOpen ? 'Hide the coding environment' : 'Open the coding environment'}>
          <svg viewBox="0 0 24 24"><path d="m8 7-5 5 5 5M16 7l5 5-5 5" /></svg></button>
        {codeOpen && phase !== 'code' && <select value={problem} onChange={e => setProblem(e.target.value)} aria-label="Coding problem">
          {PROBLEMS.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}</select>}
        <button className="end" onClick={() => { if (r.recording) r.stop(true); onExit() }} aria-label="Leave the interview">
          <svg viewBox="0 0 24 24"><path d="M3 15c5-5 13-5 18 0l-3 3-3-2v-2a9 9 0 0 0-6 0v2l-3 2z" /></svg></button>
      </nav>
    </div>
  )
}

function SelfView({ on, level }: { on: boolean; level: number }) {
  const v = useRef<HTMLVideoElement>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!on) return
    let stream: MediaStream | null = null, live = true
    navigator.mediaDevices?.getUserMedia({ video: true, audio: false })
      .then(st => { if (!live) { st.getTracks().forEach(t => t.stop()); return } stream = st; if (v.current) v.current.srcObject = st; setErr('') })
      .catch(e => setErr('Camera not available (' + (e as Error).name + ')'))
    return () => { live = false; stream?.getTracks().forEach(t => t.stop()) }
  }, [on])
  return (
    <div className="selfview" style={{ boxShadow: level > 0.05 ? `0 0 0 ${2 + level * 4}px rgba(48,209,88,.6)` : undefined }}>
      {on && !err ? <video ref={v} autoPlay playsInline muted aria-label="Your camera (self-view only)" /> : <div className="nocam"><span>You</span><small>{err || 'Camera off'}</small></div>}
    </div>
  )
}

function Feedback({ turn, showDelivery }: { turn: Turn; showDelivery: boolean }) {
  const s = turn.score
  return (
    <div className="fb">
      {s.points.length > 0 && <p className="small"><b>Covered</b> {s.coverage !== null && <span className="muted">{Math.round(s.coverage * 100)}% of the key points</span>}</p>}
      <div>{s.points.map(p => <span key={p.id} className={'chip ' + (p.covered ? 'ok' : 'no')}>{p.label}</span>)}</div>
      {s.star && <p className="small">STAR {Object.entries(s.star).map(([k, v]) => <span key={k} className={'chip ' + (v ? 'ok' : 'no')}>{k}</span>)}</p>}
      {s.notes.length > 0 && <ul>{s.notes.map(n => <li key={n} className="small">{n}</li>)}</ul>}
      {showDelivery && turn.delivery && <ul>{describe(turn.delivery).map(d => <li key={d} className="small">{d}</li>)}</ul>}
      {showDelivery && turn.text && <p className="small">From the transcript: {turn.text.words} words, {turn.text.fillerTotal} filler words, {turn.text.repeats} repeated words (lower bounds: recognisers often drop them).</p>}
      {!turn.followupAnswer && s.followup && <p className="small"><b>Follow-up:</b> “{s.followup}”</p>}
      {s.points.length > 0 && <p className="tiny muted">{s.model}. It checks for key points, not whether every sentence is correct.</p>}
    </div>
  )
}

function CodeFeedback({ res }: { res: CodingResult }) {
  const v = res.review
  return (
    <div className="fb">
      <p className="small"><b>{res.problem}</b>: <span className={res.passed === res.total ? 'ok' : 'bad'}>{res.passed} of {res.total} tests passed</span> in {Math.floor(res.seconds / 60)} min {res.seconds % 60} s.</p>
      <p className="small"><b>Taiyaar Agent integrity review</b></p>
      {v ? <>
        <p className="small">Score {v.score.toFixed(2)} (review threshold {v.threshold.toFixed(2)}). {v.above_threshold
          ? 'In a real assessment this would ask a person to review the session. It never rejects anyone.'
          : 'Below the threshold: no review would be requested.'}{v.shadow ? ' The detector is in shadow mode, so no reviewer would see it.' : ''}</p>
        {v.evidence.length > 0 && <ul>{v.evidence.map(e => <li key={e} className="small">{e}</li>)}</ul>}
        <p className="small muted">What it measured: {Math.round(v.signals.paste_share * 100)}% of text pasted ({v.signals.pastes} pastes), left the window {v.signals.left_editor} times
          {v.signals.keystroke_variation != null ? `, keystroke timing variation ${v.signals.keystroke_variation}` : ''}. Timing and sizes only; your code was not sent.</p>
        <p className="tiny muted">{v.model}. Tested on {v.evidence_kind}. {v.limitation}</p>
      </> : <p className="small bad">{res.reviewError}</p>}
    </div>
  )
}

function Summary({ turns, code, showDelivery }: { turns: Turn[]; code: CodingResult | null; showDelivery: boolean }) {
  const cov = turns.filter(t => t.score.coverage !== null)
  const avg = cov.length ? cov.reduce((a, t) => a + (t.score.coverage ?? 0), 0) / cov.length : 0
  return (
    <div className="fb">
      <p className="small"><b>Key points covered, average:</b> {cov.length ? Math.round(avg * 100) + '%' : 'no answers'}{showDelivery ? ` · pauses over 2 s: ${turns.reduce((a, t) => a + (t.delivery?.longPauses ?? 0), 0)}` : ''}</p>
      <table><tbody>{turns.map(t => <tr key={t.q.id}><td className="small">{t.q.text}</td><td className="small">{t.score.coverage !== null ? Math.round(t.score.coverage * 100) + '%' : '—'}</td></tr>)}</tbody></table>
      {code && <p className="small"><b>Coding:</b> {code.problem}, {code.passed} of {code.total} tests passed{code.review ? `; Taiyaar Agent review score ${code.review.score.toFixed(2)} (threshold ${code.review.threshold.toFixed(2)})` : ''}.</p>}
      <p className="tiny muted">Saved in this browser so you can compare next time.</p>
    </div>
  )
}
