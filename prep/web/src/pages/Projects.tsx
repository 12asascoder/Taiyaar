import { Link, useParams } from 'react-router-dom'
import { LANGUAGES } from '../content/projects'
import { load } from '../lib/progress'
import RepoInterview from '../components/RepoInterview'

export default function Projects() {
  const { lang, stack } = useParams()
  const l = LANGUAGES.find(x => x.id === lang)
  const s = l?.stacks.find(x => x.id === stack)
  return (
    <>
      <div className="crumbs"><Link to="/">Home</Link> › Learn by project</div>
      <RepoInterview />
      <p className="muted">Or build a sample project step by step:</p>
      <h2>1. Choose a language</h2>
      <div className="grid">
        {LANGUAGES.map(x => (
          <Link key={x.id} to={'/projects/' + x.id} className={'card' + (x.id === lang ? ' sel' : '')}>
            <h3>{x.title}</h3><p className="muted small">{x.blurb}</p>
            <span className="badge">{x.stacks.length} stack{x.stacks.length > 1 ? 's' : ''}</span>
          </Link>
        ))}
      </div>
      {l && <>
        <h2>2. Choose a stack</h2>
        <div className="grid">
          {l.stacks.map(x => (
            <Link key={x.id} to={`/projects/${l.id}/${x.id}`} className={'card' + (x.id === stack ? ' sel' : '')}>
              <h3>{x.title}</h3><p className="muted small">{x.blurb}</p>
              <div><span className="chip">Frontend: {x.frontend}</span><span className="chip">Backend: {x.backend}</span></div>
              <span className="badge">{x.projects.length} project{x.projects.length > 1 ? 's' : ''} · {x.projects.length} ready</span>
            </Link>
          ))}
        </div>
      </>}
      {l && s && <>
        <h2>3. Choose a project</h2>
        <p className="muted small">Projects built with {s.title}. {s.standards && <Link to={'/standards/' + s.standards}>See the coding standards for this stack →</Link>}</p>
        <div className="grid">
          {s.projects.map(p => {
            const done = load<number[]>(`lesson:${l.id}/${s.id}/${p.id}`, []).length
            return (
              <Link key={p.id} to={`/learn/${l.id}/${s.id}/${p.id}`} className="card top-blue">
                <span className="badge">{p.level}</span><h3>{p.title}</h3><p className="muted small">{p.blurb}</p>
                <span className="badge">{done}/{p.steps.length} steps done</span><span className="cta">{done ? 'Continue' : 'Start lesson'} →</span>
              </Link>
            )
          })}
        </div>
      </>}
    </>
  )
}
