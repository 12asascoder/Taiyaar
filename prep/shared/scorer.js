// Answer coverage model (our own, deterministic, no learned weights).
// For each rubric point: best character 3-5-gram cosine between any answer sentence and any of the point's
// phrases, or an exact phrase match. Picks the follow-up for the first missing point. Feedback describes the
// answer, never the person.

export const COVER_THRESHOLD = 0.32

function grams(text) {
  const s = ' ' + text.toLowerCase().replace(/[^a-z0-9%+#. ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' '
  const m = new Map()
  for (let n = 3; n <= 5; n++) for (let i = 0; i + n <= s.length; i++) {
    const g = s.slice(i, i + n)
    m.set(g, (m.get(g) ?? 0) + 1)
  }
  return m
}

function cosine(a, b) {
  let dot = 0, na = 0, nb = 0
  for (const [g, v] of a) { na += v * v; const w = b.get(g); if (w) dot += v * w }
  for (const v of b.values()) nb += v * v
  return na && nb ? dot / Math.sqrt(na * nb) : 0
}

export function sentences(text) {
  return text.split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(s => s.split(/\s+/).length >= 2)
}

const STAR = {
  situation: /\b(when i was|at my (last|previous|current)|in my (last|previous|current)|during|we were|the situation|our team (was|had)|there was a)\b/i,
  task: /\b(my (role|task|job|responsibility|goal)|i was (asked|responsible|tasked)|the goal was|i needed to|we needed to|i had to)\b/i,
  action: /\bi (built|wrote|decided|led|talked|spoke|created|set up|changed|fixed|proposed|organi[sz]ed|asked|added|refactored|designed|measured|split|reviewed|introduced|scheduled|documented|tested|debugged|reached out)\b/i,
  result: /\b(as a result|the result|resulted in|reduced|increased|improved|saved|shipped|launched|cut|went from|learned|outcome|\d+ ?(%|percent))\b/i,
}

export function score(question, answer) {
  const text = answer.trim()
  const words = text ? text.split(/\s+/).length : 0
  const sents = sentences(text)
  const sg = sents.map(grams)
  const lower = text.toLowerCase()
  const points = question.points.map(p => {
    let best = 0
    for (const ph of p.phrases) {
      if (lower.includes(ph.toLowerCase())) { best = 1; break }
      const pg = grams(ph)
      for (const g of sg) best = Math.max(best, cosine(g, pg))
    }
    return { id: p.id, label: p.label, score: Math.round(best * 100) / 100, covered: best >= COVER_THRESHOLD }
  })
  const missing = points.filter(p => !p.covered)
  const notes = []
  if (words < 40) notes.push(`The answer is short (${words} words). Interviewers usually expect 1–2 minutes, roughly 120–250 words.`)
  if (words > 350) notes.push(`The answer is long (${words} words). Try leading with the main point, then 2–3 supporting details.`)
  let star = null
  if (question.kind === 'behavioural') {
    star = Object.fromEntries(Object.entries(STAR).map(([k, re]) => [k, re.test(text)]))
    const gaps = Object.entries(star).filter(([, v]) => !v).map(([k]) => k)
    if (gaps.length) notes.push(`No clear ${gaps.join(', ')} found. A STAR answer covers situation, task, action and result.`)
    const we = (lower.match(/\bwe\b/g) ?? []).length, i = (lower.match(/\bi\b/g) ?? []).length
    if (we > 2 * Math.max(1, i)) notes.push(`"We" appears ${we} times and "I" ${i} times. Say what you did yourself.`)
    if (!/\d/.test(text)) notes.push('No numbers. A measurable result (time saved, errors cut, users reached) makes the story concrete.')
  }
  const first = question.points.find(p => missing.some(m => m.id === p.id))
  return {
    words, points, star, notes,
    coverage: points.length ? points.filter(p => p.covered).length / points.length : null,
    followup: first ? first.followup : question.followup,
    model: 'coverage-ngram-v1 (deterministic; no learned weights)',
  }
}
