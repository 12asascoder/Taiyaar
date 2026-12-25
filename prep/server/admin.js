// Run on the server:
//   node server/admin.js role someone@example.com recruiter|interviewer|admin|candidate
//   node server/admin.js export-study <new-folder>     consented research sessions for studies/redteam_eval.py
import { mkdirSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import { openDb } from './lib/db.js'
import { audit } from './lib/security.js'
import { detectorEvents } from './lib/replay.js'
import { STARTERS } from './routes/assess.js'

const [cmd, a, b] = process.argv.slice(2)
const ROLES = ['candidate', 'recruiter', 'interviewer', 'admin']
if (cmd === 'role' && a && ROLES.includes(b)) {
  const db = openDb(), email = a.toLowerCase()
  const done = db.run('UPDATE users SET role = ? WHERE email = ?', b, email)
  if (done.changes) { db.run('DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = ?)', email); audit(db, db.one('SELECT id FROM users WHERE email = ?', email).id, 'admin.role', b) }
  console.log(done.changes ? 'done' : 'no such account')
} else if (cmd === 'export-study' && a) {
  const db = openDb()
  mkdirSync(a) // refuses an existing folder, so an earlier export is never overwritten
  const out = new DatabaseSync(path.join(a, 'study.db'))
  out.exec('CREATE TABLE events(event_id TEXT PRIMARY KEY, family TEXT, type TEXT, ts REAL, payload TEXT, synthetic INTEGER)')
  const insert = out.prepare('INSERT INTO events VALUES(?,?,?,?,?,0)')
  const labels = ['participant,session_id,condition']
  for (const t of db.all('SELECT * FROM attempts WHERE submitted IS NOT NULL')) {
    const consent = JSON.parse(t.consent ?? '{}')
    if (!consent.research?.evaluation) continue
    const events = db.all('SELECT body FROM events WHERE attempt_id = ? ORDER BY seq', t.id).flatMap(r => JSON.parse(r.body))
    const session = `att-${t.id}`
    detectorEvents(events, Math.max(0, t.code.length - STARTERS[t.lang].length)).forEach((e, i) =>
      insert.run(`${session}-${i}`, e.family, e.type, t.started / 1000 + e.ts, JSON.stringify({ ...e.payload, session_id: session })))
    labels.push(`P${t.user_id},${session},${consent.condition}`)
  }
  writeFileSync(path.join(a, 'labels.csv'), labels.join('\n') + '\n')
  out.close()
  audit(db, null, 'study.exported', `${labels.length - 1} sessions`)
  console.log(`${labels.length - 1} sessions. Next: python3 studies/redteam_eval.py ${path.join(a, 'labels.csv')} ${path.join(a, 'study.db')}`)
} else {
  console.error('usage: node server/admin.js role <email> candidate|recruiter|interviewer|admin\n       node server/admin.js export-study <new-folder>')
  process.exit(2)
}
