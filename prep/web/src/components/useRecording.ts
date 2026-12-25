import { useRef, useState } from 'react'
import { DeliveryRecorder, type DeliveryStats } from '../lib/delivery'
import { Transcriber } from '../lib/transcript'
import { recordAnswer } from '../lib/localAsr'

/** Where the words come from: nowhere, this server's speech-to-text (asr/), or the browser's recogniser. */
export type TranscriptSource = 'off' | 'server' | 'browser'

/** Microphone delivery signals (on-device) plus the optional transcript. */
export function useRecording(source: TranscriptSource) {
  const rec = useRef<DeliveryRecorder | null>(null)
  const tr = useRef<Transcriber | null>(null)
  const trFailed = useRef(false)
  const local = useRef<Awaited<ReturnType<typeof recordAnswer>> | null>(null)
  const stopping = useRef(false)
  const [recording, setRecording] = useState(false)
  const [level, setLevel] = useState(0)
  const [recent, setRecent] = useState<DeliveryStats | null>(null)
  const [text, setText] = useState('')
  const [interim, setInterim] = useState('')
  const [error, setError] = useState('')

  /** onEndOfTurn fires once after the speaker has talked and then been quiet for silenceMs. */
  async function start(onEndOfTurn?: () => void, silenceMs = 2500) {
    setError(''); setText(''); setInterim(''); setRecent(null)
    trFailed.current = false
    let spoke = false, lastVoice = performance.now(), fired = false
    try {
      rec.current = new DeliveryRecorder()
      await rec.current.start((r, s) => {
        setLevel(Math.min(1, r * 12)); setRecent(s)
        // ponytail: fixed loudness gate (rms 0.01); use the analyser's adaptive floor if noisy rooms cut answers short
        const t = performance.now()
        if (r > 0.01) { spoke = true; lastVoice = t }
        else if (spoke && !fired && onEndOfTurn && t - lastVoice > silenceMs) { fired = true; onEndOfTurn() }
      })
    } catch (e) {
      setError('The microphone is not available (' + (e as Error).name + '). Allow microphone access and try again, or skip this question.')
      return
    }
    if (source === 'server') local.current = await recordAnswer().catch(() => { trFailed.current = true; setError('Could not record for speech-to-text. Only delivery will be measured.'); return null })
    if (source === 'browser') { tr.current = new Transcriber(); tr.current.start((f, i) => { setText(f); setInterim(i) }, code => {
      trFailed.current = true
      setError('Speech recognition is not available (' + code + '). Only delivery will be measured.')
    }) }
    setRecording(true)
  }

  /** discard: throw the recording away without transcribing (leaving the room). */
  async function stop(discard = false) {
    if (stopping.current) return null // a second click while the first is still transcribing
    stopping.current = true
    const stats = rec.current ? await rec.current.stop() : null
    let finalText = tr.current ? tr.current.stop() : ''
    const mine = local.current
    rec.current = null; tr.current = null; local.current = null
    setRecording(false); setLevel(0); setInterim('')
    if (mine && (discard || !stats?.spoke)) mine.cancel()
    else if (mine) try { finalText = await mine.finish() } catch (e) {
      trFailed.current = true
      setError('Speech-to-text failed (' + (e as Error).message + '). Only delivery was measured.')
    }
    stopping.current = false
    if (finalText) setText(finalText)
    return { stats, text: finalText, transcriptFailed: trFailed.current }
  }

  return { recording, level, recent, text, interim, error, start, stop }
}
