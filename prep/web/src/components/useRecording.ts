import { useRef, useState } from 'react'
import { DeliveryRecorder, type DeliveryStats } from '../lib/delivery'
import { Transcriber } from '../lib/transcript'

/** Microphone delivery signals (on-device) plus the optional browser transcript. */
export function useRecording(withTranscript: boolean) {
  const rec = useRef<DeliveryRecorder | null>(null)
  const tr = useRef<Transcriber | null>(null)
  const trFailed = useRef(false)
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
    if (withTranscript) { tr.current = new Transcriber(); tr.current.start((f, i) => { setText(f); setInterim(i) }, code => {
      trFailed.current = true
      setError('Speech recognition is not available (' + code + '). Only delivery will be measured.')
    }) }
    setRecording(true)
  }

  async function stop() {
    const stats = rec.current ? await rec.current.stop() : null
    const finalText = tr.current ? tr.current.stop() : ''
    rec.current = null; tr.current = null
    setRecording(false); setLevel(0); setInterim('')
    if (finalText) setText(finalText)
    return { stats, text: finalText, transcriptFailed: trFailed.current }
  }

  return { recording, level, recent, text, interim, error, start, stop }
}
