// Delivery signals from the microphone, computed on this device only (our own signal processing; no model,
// no recording kept). They describe measurements, never the person.

export const FRAME_S = 0.02

export type DeliveryStats = {
  spoke: boolean
  durationS: number
  timeToFirstWordS: number | null
  speakingShare: number
  pauses: number
  longPauses: number
  longestPauseS: number
  meanPauseS: number
  peaksPerSec: number | null
}

const PAUSE_S = 0.25
const LONG_PAUSE_S = 2.0

/** rms: one value per 20 ms frame. Pure function, so it is tested in Node. */
export function analyse(rms: number[], dt = FRAME_S): DeliveryStats {
  const durationS = rms.length * dt
  const empty: DeliveryStats = { spoke: false, durationS, timeToFirstWordS: null, speakingShare: 0, pauses: 0, longPauses: 0, longestPauseS: 0, meanPauseS: 0, peaksPerSec: null }
  if (rms.length < 25) return empty
  const sorted = [...rms].sort((a, b) => a - b)
  const floor = sorted[Math.floor(0.1 * sorted.length)]
  const thr = Math.max(floor * 3, 0.006)
  const voiced = rms.map(r => r > thr)
  const first = voiced.indexOf(true), last = voiced.lastIndexOf(true)
  if (first < 0) return empty
  const pauses: number[] = []
  let run = 0
  for (let i = first; i <= last; i++) {
    if (!voiced[i]) run++
    else { if (run * dt >= PAUSE_S) pauses.push(run * dt); run = 0 }
  }
  const speaking = voiced.filter(Boolean).length * dt
  const env = rms.map((_, i) => (rms[Math.max(0, i - 1)] + rms[i] + rms[Math.min(rms.length - 1, i + 1)]) / 3)
  let peaks = 0, lastPeak = -100
  for (let i = 1; i < env.length - 1; i++) {
    if (env[i] <= thr || env[i] < env[i - 1] || env[i] < env[i + 1] || i - lastPeak < 6) continue
    let lo = env[i]
    for (let j = Math.max(0, i - 5); j <= Math.min(env.length - 1, i + 5); j++) lo = Math.min(lo, env[j])
    if (env[i] - lo > 0.25 * env[i]) { peaks++; lastPeak = i }
  }
  return {
    spoke: true, durationS,
    timeToFirstWordS: first * dt,
    speakingShare: speaking / ((last - first + 1) * dt),
    pauses: pauses.length,
    longPauses: pauses.filter(p => p >= LONG_PAUSE_S).length,
    longestPauseS: pauses.length ? Math.max(...pauses) : 0,
    meanPauseS: pauses.length ? pauses.reduce((a, b) => a + b, 0) / pauses.length : 0,
    peaksPerSec: speaking > 1 ? peaks / speaking : null,
  }
}

export function describe(s: DeliveryStats): string[] {
  if (!s.spoke) return ['No speech was picked up. Check the microphone level.']
  const out = [`Spoke for ${Math.round(s.durationS)} s; first words after ${s.timeToFirstWordS!.toFixed(1)} s.`]
  out.push(`${s.pauses} pause${s.pauses === 1 ? '' : 's'} of a quarter-second or more` + (s.longPauses ? `, ${s.longPauses} of them over 2 s (longest ${s.longestPauseS.toFixed(1)} s).` : '.'))
  if (s.peaksPerSec !== null) out.push(`Pace estimate: ${s.peaksPerSec.toFixed(1)} syllables per second of speech (estimated from loudness peaks; typical speech is about 3.5–5.5).`)
  return out
}

export class DeliveryRecorder {
  private ctx?: AudioContext
  private stream?: MediaStream
  private timer?: number
  rms: number[] = []

  async start(onLevel?: (rms: number, recent: DeliveryStats) => void) {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    this.ctx = new AudioContext()
    const an = this.ctx.createAnalyser()
    an.fftSize = 1024
    this.ctx.createMediaStreamSource(this.stream).connect(an)
    const buf = new Float32Array(an.fftSize)
    this.rms = []
    this.timer = window.setInterval(() => {
      an.getFloatTimeDomainData(buf)
      let s = 0
      for (const x of buf) s += x * x
      const r = Math.sqrt(s / buf.length)
      this.rms.push(r)
      if (onLevel && this.rms.length % 10 === 0) onLevel(r, analyse(this.rms.slice(-250)))
    }, FRAME_S * 1000)
  }

  async stop(): Promise<DeliveryStats> {
    window.clearInterval(this.timer)
    this.stream?.getTracks().forEach(t => t.stop())
    await this.ctx?.close()
    return analyse(this.rms)
  }
}
