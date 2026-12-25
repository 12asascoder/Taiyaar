// Request security: headers, schema validation, rate limits, sessions, CSRF, roles. Deny by default.
import crypto from 'node:crypto'

export const sha = s => crypto.createHash('sha256').update(s).digest('hex')
export const token = (n = 32) => crypto.randomBytes(n).toString('base64url')
export const sameSecret = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b))
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}

export class Refuse extends Error {
  constructor(status, message) { super(message); this.status = status }
}

export function headers(_req, res, next) {
  res.set({
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
      "media-src 'self' blob:; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(self), microphone=(self), display-capture=(self), geolocation=()',
    ...(process.env.NODE_ENV === 'production' && { 'Strict-Transport-Security': 'max-age=31536000' }),
  })
  next()
}

/** check(body, {name: rule}) returns a clean copy or throws 400. Unknown keys are refused.
 *  Rules: {type:'string', max, min, match} | {type:'int', min, max} | {type:'bool'} | {type:'enum', of} ; optional: true */
export function check(body, shape) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Refuse(400, 'expected a JSON object')
  for (const k of Object.keys(body)) if (!Object.hasOwn(shape, k)) throw new Refuse(400, `unknown field ${k.slice(0, 40)}`)
  const out = {}
  for (const [k, r] of Object.entries(shape)) {
    const v = body[k]
    if (v === undefined) { if (r.optional) continue; throw new Refuse(400, `${k} is required`) }
    const ok = r.type === 'string' ? typeof v === 'string' && v.length >= (r.min ?? 0) && v.length <= r.max && (!r.match || r.match.test(v))
      : r.type === 'int' ? Number.isInteger(v) && v >= r.min && v <= r.max
        : r.type === 'bool' ? typeof v === 'boolean'
          : r.of.includes(v)
    if (!ok) throw new Refuse(400, `${k} is not valid`)
    out[k] = v
  }
  return out
}

// ponytail: per-process memory; move to a shared store if the app runs on more than one instance
const hits = new Map()
export function limit(key, max, seconds) {
  const now = Date.now()
  if (hits.size > 50_000) for (const [k, v] of hits) if (v.until < now) hits.delete(k)
  let h = hits.get(key)
  if (!h || h.until < now) hits.set(key, h = { n: 0, until: now + seconds * 1000 })
  if (++h.n > max) throw new Refuse(429, 'Too many requests. Try again later.')
}
export const resetLimits = () => hits.clear()

const COOKIE = 'taiyaar_sid'
const cookieValue = req => (req.headers.cookie ?? '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1)
const setCookie = (res, value, maxAge) => res.append('Set-Cookie',
  `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`)

export function sameOrigin(req) {
  const origin = req.get('origin')
  if (origin && new URL(origin).host !== req.get('host')) throw new Refuse(403, 'cross-site request refused')
}

export function startSession(db, res, userId) {
  const t = token(), csrf = token(), age = 12 * 3600
  db.run('DELETE FROM sessions WHERE expires < ?', Date.now())
  db.run('INSERT INTO sessions VALUES(?,?,?,?)', sha(t), userId, csrf, Date.now() + age * 1000)
  setCookie(res, t, age)
  return csrf
}
export function endSession(db, req, res) {
  db.run('DELETE FROM sessions WHERE token_hash = ?', sha(cookieValue(req) ?? ''))
  setCookie(res, '', 0)
}

/** Middleware: a signed-in user with one of the roles (any signed-in user if none given); CSRF token on writes. */
export const requireUser = (db, ...roles) => (req, _res, next) => {
  const s = db.one(`SELECT u.id, u.email, u.role, u.plan, s.csrf FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires > ?`, sha(cookieValue(req) ?? ''), Date.now())
  if (!s) throw new Refuse(401, 'sign in first')
  if (req.method !== 'GET') {
    sameOrigin(req)
    if (!sameSecret(req.get('x-csrf-token') ?? '', s.csrf)) throw new Refuse(403, 'missing or wrong CSRF token')
  }
  if (roles.length && !roles.includes(s.role)) throw new Refuse(403, 'not allowed for your role')
  req.user = s
  next()
}

/** Gate for the whole API: a session, and writes only from our own pages (the cookie is SameSite=Strict too). */
export const signedIn = db => {
  const session = requireUser(db)
  return (req, res, next) => {
    sameOrigin(req)
    session({ __proto__: req, method: 'GET' }, res, () => next())
  }
}

export const audit = (db, userId, action, target = null) =>
  db.run('INSERT INTO audit(ts, user_id, action, target) VALUES(?,?,?,?)', Date.now(), userId, action, target === null ? null : String(target))
