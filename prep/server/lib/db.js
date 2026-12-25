// SQLite with numbered migrations. Never edit a released migration; append a new one.
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

const MIGRATIONS = [
  `CREATE TABLE users(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, pass BLOB NOT NULL, salt BLOB NOT NULL,
     role TEXT NOT NULL DEFAULT 'candidate', plan TEXT NOT NULL DEFAULT 'free', created INTEGER NOT NULL);
   CREATE TABLE sessions(token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
     csrf TEXT NOT NULL, expires INTEGER NOT NULL);
   CREATE TABLE audit(id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, user_id INTEGER, action TEXT NOT NULL, target TEXT);
   CREATE TABLE assessments(id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
     title TEXT NOT NULL, code TEXT UNIQUE NOT NULL, count INTEGER NOT NULL, minutes INTEGER NOT NULL,
     proctored INTEGER NOT NULL, region TEXT NOT NULL, created INTEGER NOT NULL);
   CREATE TABLE attempts(id INTEGER PRIMARY KEY, assessment_id INTEGER NOT NULL REFERENCES assessments ON DELETE CASCADE,
     user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, idx INTEGER NOT NULL, lang TEXT NOT NULL,
     problem_id TEXT NOT NULL, seed INTEGER NOT NULL, key TEXT NOT NULL, started INTEGER NOT NULL,
     deadline INTEGER NOT NULL, submitted INTEGER, code TEXT, next_seq INTEGER NOT NULL DEFAULT 1,
     chain TEXT NOT NULL DEFAULT '', last_seen INTEGER NOT NULL, gap INTEGER NOT NULL DEFAULT 0,
     runs INTEGER NOT NULL DEFAULT 0, consent TEXT, result TEXT, followups TEXT, answers TEXT, decision TEXT,
     UNIQUE(assessment_id, user_id, idx));
   CREATE TABLE events(attempt_id INTEGER NOT NULL REFERENCES attempts ON DELETE CASCADE, seq INTEGER NOT NULL,
     server_ts INTEGER NOT NULL, body TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY(attempt_id, seq));
   CREATE TABLE snapshots(id INTEGER PRIMARY KEY, attempt_id INTEGER NOT NULL REFERENCES attempts ON DELETE CASCADE,
     ts INTEGER NOT NULL, prompt TEXT, iv BLOB NOT NULL, tag BLOB NOT NULL, data BLOB NOT NULL);
   CREATE TABLE problem_state(id TEXT PRIMARY KEY, exposures INTEGER NOT NULL DEFAULT 0, retired INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE progress(user_id INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE, data TEXT NOT NULL);
   CREATE TABLE slots(id INTEGER PRIMARY KEY, interviewer_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
     starts INTEGER NOT NULL, booked_by INTEGER REFERENCES users ON DELETE SET NULL);
   CREATE TABLE webhooks(id TEXT PRIMARY KEY, ts INTEGER NOT NULL);`,
  `ALTER TABLE assessments ADD COLUMN study INTEGER NOT NULL DEFAULT 0`,
  `CREATE TABLE accommodations(assessment_id INTEGER NOT NULL REFERENCES assessments ON DELETE CASCADE, email TEXT NOT NULL,
     extra_percent INTEGER NOT NULL, note TEXT NOT NULL, PRIMARY KEY(assessment_id, email))`,
]

export function openDb(file = process.env.DB_PATH ?? path.resolve(import.meta.dirname, '../../../var/taiyaar.db')) {
  if (file !== ':memory:') mkdirSync(path.dirname(path.resolve(file)), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL')
  const at = db.prepare('PRAGMA user_version').get().user_version
  for (let i = at; i < MIGRATIONS.length; i++) db.exec(`BEGIN; ${MIGRATIONS[i]}; PRAGMA user_version = ${i + 1}; COMMIT`)
  return {
    one: (sql, ...a) => db.prepare(sql).get(...a),
    all: (sql, ...a) => db.prepare(sql).all(...a),
    run: (sql, ...a) => db.prepare(sql).run(...a),
    close: () => db.close(),
  }
}
