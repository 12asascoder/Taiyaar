import { Link, useParams } from 'react-router-dom'
import { STANDARDS } from '../content/standards'
import { Code } from '../components/Code'

export default function Standards() {
  const s = STANDARDS.find(x => x.id === useParams().id)
  if (!s) return <p>Not found. <Link to="/projects">Back</Link></p>
  return (
    <>
      <div className="crumbs"><Link to="/projects">Projects</Link> › Standards</div>
      <h1>{s.title}</h1><p className="muted">{s.intro}</p>
      {s.rules.map((r, k) => (
        <section key={r.title} className="card" style={{ marginTop: 18 }}>
          <h3><span className="muted">{k + 1}</span> {r.title}</h3><p className="muted small">{r.why}</p>
          <div className="dodont">
            <div><div className="do">Do</div><Code code={r.doCode} lang={r.lang} /></div>
            <div><div className="dont">Don’t</div><Code code={r.dontCode} lang={r.lang} /></div>
          </div>
        </section>
      ))}
    </>
  )
}
