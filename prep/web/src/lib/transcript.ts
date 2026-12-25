// OPT-IN browser speech-to-text (D-056: an approved exception to "own models only"). The browser's recogniser
// is not ours, and Chrome may send audio to Google. Off by default; the learner is told before turning it on.

type Rec = { continuous: boolean; interimResults: boolean; lang: string; start(): void; stop(): void
  onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: ((e: any) => void) | null }

const Ctor = (globalThis as any).SpeechRecognition ?? (globalThis as any).webkitSpeechRecognition
export const transcriptSupported = Boolean(Ctor)

export class Transcriber {
  private rec?: Rec
  private finalText = ''
  private active = false

  start(onText: (finalText: string, interim: string) => void, onFail: (code: string) => void) {
    if (!Ctor) return
    this.finalText = ''
    this.active = true
    const rec: Rec = new Ctor()
    rec.continuous = true
    rec.interimResults = true
    rec.lang = 'en-US'
    rec.onresult = e => {
      let interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        if (r.isFinal) this.finalText += r[0].transcript.trim() + ' '
        else interim += r[0].transcript
      }
      onText(this.finalText, interim)
    }
    rec.onend = () => { if (this.active) try { rec.start() } catch { /* already restarting */ } }
    rec.onerror = e => {
      // These do not fix themselves: stop restarting and say so. Others (e.g. no-speech) restart in onend.
      if (!['not-allowed', 'service-not-allowed', 'language-not-supported', 'audio-capture', 'network'].includes(e.error)) return
      this.active = false
      onFail(e.error)
    }
    rec.start()
    this.rec = rec
  }

  stop(): string {
    this.active = false
    this.rec?.stop()
    return this.finalText.trim()
  }
}

// Only sounds that are never ordinary words, so the count stays a lower bound.
export const FILLERS = ['um', 'uh', 'erm', 'hmm']

export function textSignals(text: string) {
  const t = ' ' + text.toLowerCase().replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ') + ' '
  const fillers: Record<string, number> = {}
  for (const f of FILLERS) {
    const n = t.split(' ' + f + ' ').length - 1
    if (n) fillers[f] = n
  }
  const repeats = (t.match(/\b(\w+)( \1\b)+/g) ?? []).length
  const words = t.trim() ? t.trim().split(' ').length : 0
  return { words, fillers, fillerTotal: Object.values(fillers).reduce((a, b) => a + b, 0), repeats }
}
