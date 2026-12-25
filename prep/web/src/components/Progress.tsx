import { Link } from 'react-router-dom'
import { completion } from '../lib/profile'

export default function Progress() {
  const groups = completion()
  const all = groups.flatMap(g => g.items), done = all.filter(i => i.done).length
  return (
    <>
      <h2>Your progress <span className="small muted">{done} of {all.length} completed</span></h2>
      <div className="progressbar" role="progressbar" aria-valuenow={done} aria-valuemax={all.length} aria-label="Overall completion"><div style={{ width: `${(100 * done) / all.length}%` }} /></div>
      <div className="grid">{groups.map(g => (
        <section key={g.title} className="card">
          <h3>{g.title}</h3>
          <p className="small muted">{g.items.filter(i => i.done).length} of {g.items.length}</p>
          {g.items.map(i => (
            <p key={i.label} className="small"><span className={i.done ? 'ok' : 'muted'} aria-label={i.done ? 'completed' : 'not completed'}>{i.done ? '✓' : '○'}</span>{' '}
              <Link to={i.to}>{i.label}</Link>{i.note && <span className="muted"> · {i.note}</span>}</p>
          ))}
        </section>
      ))}</div>
    </>
  )
}
