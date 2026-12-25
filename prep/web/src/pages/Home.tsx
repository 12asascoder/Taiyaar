import { Link } from 'react-router-dom'
import { LANGUAGES } from '../content/projects'
import { PROBLEMS } from '../content/problems'
import { load } from '../lib/progress'

export default function Home() {
  const solved = Object.keys(load<Record<string, boolean>>('solved', {})).length
  const sessions = load<unknown[]>('interviews', []).length
  const projects = LANGUAGES.flatMap(l => l.stacks.flatMap(s => s.projects)).length
  const cards = [
    { to: '/projects', title: 'Learn by project', text: 'Paste your GitHub repository and answer interview questions about it, or build a sample project step by step.', meta: `Your repo · ${projects} sample projects`, cta: 'Start' },
    { to: '/systems', title: 'System design', text: 'Learn the building blocks, then watch TinyURL grow from 100 to 50 million users.', meta: '1 system · fundamentals', cta: 'Explore systems' },
    { to: '/technical', title: 'Technical round', text: 'Timed coding problems with real tests, hints and explained solutions.', meta: `${PROBLEMS.length} problems · ${solved} solved`, cta: 'Start practising' },
    { to: '/interview', title: 'Interview round', text: 'Answer out loud. Get feedback on what you covered and how you delivered it.', meta: `3 tracks · ${sessions} sessions`, cta: 'Start a mock interview' },
  ]
  return (
    <>
      <section className="hero">
        <h1>Get interview ready.</h1>
        <p>Build real projects. Practise the technical round. Rehearse the interview out loud.</p>
      </section>
      <div className="grid two">
        {cards.map(c => (
          <Link key={c.to} to={c.to} className="card tile">
            <span className="eyebrow">{c.meta}</span>
            <h3>{c.title}</h3>
            <p className="muted">{c.text}</p>
            <span className="cta">{c.cta} ›</span>
          </Link>
        ))}
      </div>
    </>
  )
}
