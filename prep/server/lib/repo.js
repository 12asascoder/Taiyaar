// Interview questions about a public GitHub repository, built by fixed rules (no model, no external AI).
// The repository's files are read as text and never run. Only api.github.com and raw.githubusercontent.com are contacted.
import { Refuse } from './security.js'

const LINK = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/
const SOURCE = /\.(jsx?|tsx?|mjs|py|java|go|rs|rb|php|cs|cpp|c|kt|swift)$/i
const SKIP = /(^|\/)(node_modules|vendor|dist|build|target|\.next|migrations|__pycache__)\/|\.min\.|\.d\.ts$/
const TEST = /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.|(^|\/)test_/i
const MAX = 100_000

export function parse(link) {
  const m = typeof link === 'string' && link.trim().match(LINK)
  if (!m || /^\.+$/.test(m[2])) throw new Refuse(400, 'Paste a GitHub repository link, like https://github.com/owner/name')
  return { owner: m[1], repo: m[2] }
}

async function get(fetcher, url) {
  let res
  try { res = await fetcher(url, { headers: { 'User-Agent': 'taiyaar' }, signal: AbortSignal.timeout(10_000) }) }
  catch { throw new Refuse(502, 'GitHub could not be reached. Try again.') }
  if (res.status === 404 || res.status === 409) throw new Refuse(404, 'Repository not found or empty. Only public repositories work.')
  if (res.status === 403 || res.status === 429) throw new Refuse(503, 'GitHub’s request limit was reached. Try again later.')
  if (!res.ok) throw new Refuse(502, 'GitHub returned an error. Try again.')
  return res
}

function dependencies(files) {
  const names = []
  for (const [path, text] of files) {
    if (path.endsWith('package.json')) {
      try { names.push(...Object.keys(JSON.parse(text).dependencies ?? {})) } catch { /* not valid JSON */ }
    } else if (path.endsWith('requirements.txt')) {
      for (const line of text.split('\n')) { const m = line.match(/^\s*([A-Za-z][A-Za-z0-9._-]+)/); if (m) names.push(m[1]) }
    }
  }
  return [...new Set(names)].filter(n => !n.startsWith('@types/'))
}

const functions = text => [...new Set([...text.matchAll(/\b(?:function|def|func|fn|class)\s+([A-Za-z_]\w{3,})|\bconst\s+([A-Za-z_]\w{3,})\s*=\s*(?:async\s*)?\(/g)]
  .map(m => m[1] ?? m[2]).filter(n => !/^_|^(main|test)/i.test(n)))]

const point = (id, label, followup, phrases) => ({ id, label, followup, phrases })
const question = (id, text, tip, points) => ({ id, kind: 'technical', text, tip, followup: 'What would you change if you built it again?', points })

export function build(name, paths, files) {
  const readme = [...files].find(([p]) => /^readme/i.test(p))?.[1] ?? ''
  const about = readme.split('\n').map(l => l.trim()).filter(l => /^[A-Za-z].{40,}/.test(l)).slice(0, 3)
  const folders = [...new Set(paths.filter(p => p.includes('/') && !p.startsWith('.')).map(p => p.split('/')[0]))].slice(0, 8)
  const out = [question('overview', `In two minutes: what does ${name} do, who is it for, and how are its parts laid out?`, 'Purpose first, then the user, then the parts.', [
    point('purpose', 'What it does', 'What problem does it solve?', [...about, 'it lets users', 'the goal is', 'it solves']),
    point('users', 'Who it is for', 'Who would use it?', ['users', 'people who', 'built for', 'customers']),
    point('parts', folders.length ? `How it is split (${folders.slice(0, 4).join(', ')})` : 'How it is split', 'What are the main parts and how do they talk?', [...folders.map(f => `the ${f}`), 'frontend', 'backend', 'database', 'module']),
  ])]
  for (const dep of dependencies(files).slice(0, 2)) out.push(question('dep-' + dep, `Your project depends on ${dep}. What does it do for you, and what would you do without it?`, 'Name the job, an alternative and the cost.', [
    point('job', `What ${dep} does here`, `Where exactly do you use ${dep}?`, ['we use it', 'i use it', 'it handles', 'used to', 'used for']),
    point('other', 'An alternative', 'What else could you have used?', ['instead', 'alternative', 'could have used', 'without it', 'by hand']),
    point('cost', 'A trade-off', 'What does it cost you?', ['trade-off', 'tradeoff', 'downside', 'slower', 'size', 'maintain', 'security']),
  ]))
  const sources = [...files].filter(([p]) => SOURCE.test(p))
  for (const [path, text] of sources.slice(0, 3)) {
    const fns = functions(text).slice(0, 6)
    out.push(question('file-' + path, `Walk me through ${path}. What is its job, and what happens when something goes wrong in it?`, 'Job, inputs and outputs, then failures.', [
      point('job', 'Its job', 'What calls this file, and what does it return?', ['this file', 'it is responsible', 'it handles', 'its job', 'called by']),
      point('inside', fns.length ? `The main pieces (${fns.slice(0, 3).join(', ')})` : 'The main pieces', 'Which functions matter most here?', fns.length ? fns : ['function', 'class', 'component']),
      point('fail', 'Failure handling', 'What happens on bad input?', ['error', 'invalid', 'exception', 'fails', 'retry', 'validate', 'timeout']),
    ]))
  }
  const [file, fn] = sources.slice(0, 3).map(([p, t]) => [p, functions(t)[0]]).find(([, f]) => f) ?? []
  if (fn) out.push(question('fn', `In ${file}, what does ${fn} take and return, and how would you test it?`, 'Inputs, output, one normal and one edge case.', [
    point('io', 'Inputs and output', 'What exactly goes in and comes out?', ['takes', 'returns', 'input', 'output', 'argument', 'parameter']),
    point('test', 'Test cases', 'Which edge case would you test?', ['edge case', 'empty', 'invalid', 'assert', 'unit test', 'expect']),
  ]))
  out.push(question('tests', paths.some(p => TEST.test(p)) ? `How do you know ${name} works? What do your tests cover, and what do they miss?` : `I don’t see tests in ${name}. How do you know it works, and what would you test first?`, 'Be honest about gaps.', [
    point('covered', 'What is checked', 'What is checked automatically?', ['test', 'ci', 'manually', 'checked', 'verify']),
    point('gap', 'What is missed', 'What could still break unnoticed?', ['not covered', 'missing', 'gap', 'don\'t test', 'do not test', 'would add']),
  ]))
  out.push(question('scale', `Suppose 1,000 people use ${name} at once. What breaks first, and how would you fix it?`, 'Name the bottleneck, then the fix.', [
    point('limit', 'The bottleneck', 'Which part is the limit, and why?', ['bottleneck', 'database', 'memory', 'cpu', 'rate limit', 'single server', 'slow']),
    point('fix', 'A fix', 'What would you do about it?', ['cache', 'queue', 'index', 'scale', 'replica', 'load balancer', 'paginate']),
  ]))
  return out
}

export async function questionsFor(link, fetcher = fetch) {
  const { owner, repo } = parse(link)
  const tree = await (await get(fetcher, `https://api.github.com/repos/${owner}/${repo}/git/trees/HEAD?recursive=1`)).json()
  const blobs = (tree.tree ?? []).filter(e => e.type === 'blob' && !SKIP.test(e.path))
  const docs = blobs.filter(e => /^readme(\.\w+)?$/i.test(e.path) || /(^|\/)(package\.json|requirements\.txt)$/.test(e.path)).slice(0, 4)
  // the largest source files stand in for the important ones
  const code = blobs.filter(e => SOURCE.test(e.path) && !TEST.test(e.path) && e.size <= MAX).sort((a, b) => b.size - a.size).slice(0, 3)
  if (!code.length) throw new Refuse(400, 'No source code found to ask about.')
  const files = new Map(await Promise.all([...docs.filter(e => e.size <= MAX), ...code].map(async e =>
    [e.path, await (await get(fetcher, `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/${e.path.split('/').map(encodeURIComponent).join('/')}`)).text()])))
  return { name: repo, questions: build(repo, blobs.map(e => e.path), files) }
}
