// Checks the pace estimate against syllables counted from LibriSpeech transcripts (read speech, 40 speakers).
import { readFileSync, writeFileSync } from 'node:fs'
import { analyse } from '../web/src/lib/delivery.ts'

const rows = JSON.parse(readFileSync(new URL('../../results/prep/pace_frames.json', import.meta.url), 'utf8'))
const pts = rows.map((r: any) => {
  const s = analyse(r.rms)
  const voiced = s.speakingShare * (s.durationS - (s.timeToFirstWordS ?? 0))   // approx speaking seconds
  return { est: s.peaksPerSec, ref: r.syllables / Math.max(voiced, 1), sex: r.sex, speaker: r.speaker }
}).filter((p: any) => p.est !== null)
const corr = (a: number[], b: number[]) => {
  const ma = a.reduce((x, y) => x + y) / a.length, mb = b.reduce((x, y) => x + y) / b.length
  let sab = 0, sa = 0, sb = 0
  for (let i = 0; i < a.length; i++) { sab += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2 }
  return sab / Math.sqrt(sa * sb)
}
// speaker-level bootstrap for the correlation
const speakers = [...new Set(pts.map((p: any) => p.speaker))]
let seed = 7
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
const boots: number[] = []
for (let b = 0; b < 1000; b++) {
  const s = speakers.map(() => speakers[Math.floor(rnd() * speakers.length)])
  const sel = s.flatMap(x => pts.filter((p: any) => p.speaker === x))
  boots.push(corr(sel.map((p: any) => p.est), sel.map((p: any) => p.ref)))
}
boots.sort((a, b) => a - b)
const ratio = pts.map((p: any) => p.est / p.ref)
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
const res = {
  n: pts.length, speakers: speakers.length, data: 'LibriSpeech dev-clean, read speech, studio audio',
  correlation: corr(pts.map((p: any) => p.est), pts.map((p: any) => p.ref)),
  correlation_ci95: [boots[25], boots[974]],
  mean_estimate_per_counted_syllable: mean(ratio),
  by_sex: Object.fromEntries(['F', 'M'].map(s => [s, mean(ratio.filter((_, i) => pts[i].sex === s))])),
  counted_syllables_per_speaking_second: { mean: mean(pts.map((p: any) => p.ref)) },
  estimate: { mean: mean(pts.map((p: any) => p.est)) },
}
writeFileSync(new URL('../../results/prep/pace_validation.json', import.meta.url), JSON.stringify(res, null, 1))
console.log(JSON.stringify(res, null, 1))
