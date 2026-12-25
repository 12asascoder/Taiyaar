// Run on the server: node server/admin.js role someone@example.com recruiter|interviewer|admin|candidate
import { openDb } from './lib/db.js'
import { audit } from './lib/security.js'

const [cmd, email, role] = process.argv.slice(2)
if (cmd !== 'role' || !email || !['candidate', 'recruiter', 'interviewer', 'admin'].includes(role)) {
  console.error('usage: node server/admin.js role <email> candidate|recruiter|interviewer|admin')
  process.exit(2)
}
const db = openDb()
const done = db.run('UPDATE users SET role = ? WHERE email = ?', role, email.toLowerCase())
if (done.changes) { db.run('DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = ?)', email.toLowerCase()); audit(db, null, 'admin.role', `${email}:${role}`) }
console.log(done.changes ? 'done' : 'no such account')
