import { Link } from 'react-router-dom'
import { PROBLEMS } from '../content/problems'
import { LANGUAGES } from '../content/projects'
import { load } from '../lib/progress'

type Kind = 'problem' | 'lesson' | 'repo' | 'interview'

/** Shown when something is finished: what to take up next, from what this browser says is not done yet. */
export default function NextStep({ after, current }: { after: Kind; current?: string }) {
  const solved = load<Record<string, boolean>>('solved', {})
  const unsolved = PROBLEMS.find(p => !solved[p.id] && p.id !== current)
  const project = LANGUAGES.flatMap(l => l.stacks.flatMap(s => s.projects.map(p => ({ p, path: `${l.id}/${s.id}/${p.id}` }))))
    .find(x => x.path !== current && load<number[]>('lesson:' + x.path, []).length < x.p.steps.length)

  const options = {
    problem: unsolved && { kind: 'problem' as const, to: '/technical/' + unsolved.id, text: `Solve “${unsolved.title}” (${unsolved.level})`, why: 'Another pattern while this one is fresh.' },
    lesson: project && { kind: 'lesson' as const, to: '/learn/' + project.path, text: `Build “${project.p.title}”`, why: 'Put the ideas into a working project.' },
    repo: { kind: 'repo' as const, to: '/projects', text: 'Get questioned on your own GitHub project', why: 'Interviewers ask about what you built.' },
    interview: { kind: 'interview' as const, to: '/interview', text: 'Do a spoken mock interview', why: 'Practise explaining it out loud.' },
  }
  // the order that teaches best after each kind of activity
  const order: Record<Kind, Kind[]> = { problem: ['problem', 'interview', 'lesson'], lesson: ['problem', 'lesson', 'repo'], repo: ['interview', 'problem', 'lesson'], interview: ['problem', 'repo', 'lesson'] }
  const [first, ...rest] = order[after].map(k => options[k]).filter(o => !!o)

  return (
    <section className="card" style={{ marginTop: 14 }} aria-label="What to do next">
      <b>Well done. What will you take up next?</b>
      <p className="small muted">{first.why}</p>
      <div className="row">
        <Link className="btn primary" to={first.to}>{first.text} →</Link>
        {rest.map(o => <Link key={o.to} className="btn" to={o.to}>{o.text}</Link>)}
        <Link className="btn" to="/">Done for now</Link>
      </div>
    </section>
  )
}
