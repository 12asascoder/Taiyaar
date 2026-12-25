import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BLOCKS, TINYURL, estimate } from '../content/systems'
import { useStored } from '../lib/progress'
import NextStep from '../components/NextStep'

const fmt = (n: number) => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + ' million' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'k' : Math.round(n).toString()
const rate = (n: number) => n < 1 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : fmt(n)

export default function Systems() {
  const [done, setDone] = useStored('systems', false)
  const [exp, setExp] = useState(2)            // users = 10^exp, 100 .. 50 million
  const users = Math.min(5e7, Math.round(10 ** exp))
  const stage = TINYURL.stages.find(s => users <= s.upTo) ?? TINYURL.stages[TINYURL.stages.length - 1]
  const e = estimate(users)
  return (
    <>
      <div className="crumbs"><Link to="/">Home</Link> › System design</div>
      <h1>System design</h1>
      <p className="muted">First the building blocks, then a full design that grows with its users.</p>
      <h2>Building blocks</h2>
      <div className="grid">
        {BLOCKS.map(b => <div key={b.name} className="card"><h3>{b.name}</h3>
          <p className="small">{b.what}</p><p className="small muted"><b>Use when:</b> {b.when}</p></div>)}
      </div>
      <h2>{TINYURL.title}</h2>
      <p>{TINYURL.intro}</p>
      <section className="card">
        <label htmlFor="users"><b>Monthly active users: {fmt(users)}</b></label>
        <input id="users" type="range" min={2} max={7.7} step={0.05} value={exp} onChange={ev => setExp(Number(ev.target.value))} />
        <div className="row small muted" style={{ justifyContent: 'space-between' }}><span>100</span><span>10k</span><span>1 million</span><span>50 million</span></div>
        <div className="grid" style={{ marginTop: 12 }}>
          <div className="stat"><span className="small muted">New links / second</span><b>{rate(e.writesPerSec)}</b></div>
          <div className="stat"><span className="small muted">Redirects / second</span><b>{rate(e.readsPerSec)}</b></div>
          <div className="stat"><span className="small muted">New storage / year</span><b>{e.storagePerYearGB < 1 ? (e.storagePerYearGB * 1000).toFixed(1) + ' MB' : e.storagePerYearGB.toFixed(1) + ' GB'}</b></div>
        </div>
        <p className="small muted">Assumes {TINYURL.assumptions.urlsPerUserPerMonth} new links per user per month, {TINYURL.assumptions.readsPerWrite} redirects per link and {TINYURL.assumptions.bytesPerUrl} bytes per link. Averages; peaks are often 5–10× higher.</p>
        <h3 style={{ marginTop: 12 }}>Stage: {stage.title}</h3>
        <div className="archi" key={stage.title}>{stage.boxes.map((b, k) => <span key={b} style={{ display: 'contents' }}>{k > 0 && <span className="arrow">→</span>}<span className="box">{b}</span></span>)}</div>
        <ul>{stage.changes.map(c => <li key={c}>{c}</li>)}</ul>
      </section>
      <h2>Say it in the interview</h2>
      <ol><li>Clarify requirements and scale (users, reads vs writes, latency).</li><li>Estimate traffic and storage (the numbers above).</li>
        <li>Draw the simplest design that works.</li><li>Find the bottleneck at the next 10× and fix only that.</li><li>Discuss trade-offs: consistency, cost, failure.</li></ol>
      {done ? <NextStep after="lesson" /> : <button className="primary" onClick={() => setDone(true)}>Mark system design complete</button>}
    </>
  )
}
