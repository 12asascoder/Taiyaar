// Token fingerprints (winnowing, Schleimer et al. 2003) that ignore names, comments, layout and starter code.
// The threshold is unvalidated: short problems make honest solutions converge, so this only prompts a person.
import crypto from 'node:crypto'

export const SIMILAR = 0.8
const KEYWORDS = new Set(('and as assert auto bool boolean break case catch char class const continue def del do double elif else except ' +
  'export false final finally float for from function global if import in include int is lambda let long new None not null or ' +
  'pass private public raise return static std string struct switch this throw True False true try using var void while with yield').split(' '))

export function tokens(code) {
  return (code.replace(/\/\*[\s\S]*?\*\/|"""[\s\S]*?"""|'''[\s\S]*?'''/g, ' ')
    .replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, ' STR ')
    .replace(/\/\/.*$|#(?!include).*$/gm, ' ')
    .match(/[A-Za-z_]\w*|\d+|==|!=|<=|>=|&&|\|\||\+\+|--|[^\s\w]/g) ?? [])
    .map(t => /^[A-Za-z_]/.test(t) ? (KEYWORDS.has(t) || t === 'STR' ? t : 'ID') : /^\d/.test(t) ? 'NUM' : t)
}

export function fingerprints(code, starter = '', k = 5, w = 4) {
  const grams = src => { const t = tokens(src); return Array.from({ length: Math.max(0, t.length - k + 1) }, (_, i) => crypto.createHash('sha1').update(t.slice(i, i + k).join(' ')).digest('hex').slice(0, 12)) }
  const skip = new Set(grams(starter)), g = grams(code), out = new Set()
  for (let i = 0; i < Math.max(1, g.length - w + 1); i++) { const m = g.slice(i, i + w).sort()[0]; if (m && !skip.has(m)) out.add(m) }
  return out
}

export function similarity(a, b, starter = '') {
  const x = fingerprints(a, starter), y = fingerprints(b, starter)
  if (x.size < 8 || y.size < 8) return 0 // too little code to say anything
  let both = 0
  for (const h of x) if (y.has(h)) both++
  return both / (x.size + y.size - both)
}
