import { Link } from 'react-router-dom'
import { completion } from '../lib/profile'

export default function Progress() {
  const groups = completion()
  const all = groups.flatMap(g => g.items), done = all.filter(i => i.done).length
  return (
    <>
      <h2>Your progress <span className="small muted">{done} of {all.length} completed</span></h2>
      <div className="progressbar" role="progressbar" aria-valuenow={done} aria-valuemax={all.length} aria-label="Overall completion"><div style={{ width: `${(100 * done) / all.length}%` }} /></div>
      <div className="grid two cards-top" style={{ marginTop: 20 }}>{groups.map(g => (
        <section key={g.title} className="card">
          <div className="cardhead"><h3>{g.title}</h3><span className="small muted">{g.items.filter(i => i.done).length} of {g.items.length}</span></div>
          <ul className="list">{g.items.map(i => (
            <li key={i.label}><Link to={i.to}>
              <span className={'check' + (i.done ? ' on' : '')} role="img" aria-label={i.done ? 'completed' : 'not completed'}>{i.done ? '✓' : ''}</span>
              <span>{i.label}{i.note && <small>{i.note}</small>}</span>
            </Link></li>
          ))}</ul>
        </section>
      ))}</div>
    </>
  )
}
