// A leaked question shows up as people suddenly solving it more often or much faster. This compares the last 20
// attempts with the ones before. It is a prompt to look, not proof; a stronger intake would look the same.

const share = a => a.filter(x => x.solved).length / a.length
const median = a => [...a].sort((x, y) => x - y)[a.length >> 1]

/** attempts: [{solved: boolean, seconds: number}] oldest first. Returns a reason, or null. */
export function leakSignal(attempts, window = 20) {
  if (attempts.length < 2 * window) return null
  const recent = attempts.slice(-window), before = attempts.slice(0, -window)
  const p = (share(recent) * window + share(before) * before.length) / attempts.length
  const se = Math.sqrt(p * (1 - p) * (1 / window + 1 / before.length))
  if (se && (share(recent) - share(before)) / se > 3) return `solved ${Math.round(100 * share(recent))}% of the time lately, ${Math.round(100 * share(before))}% before`
  const fast = recent.filter(x => x.solved), old = before.filter(x => x.solved)
  if (fast.length >= 10 && old.length >= 10 && median(fast.map(x => x.seconds)) < median(old.map(x => x.seconds)) / 2) return 'solved in less than half the usual time lately'
  return null
}
