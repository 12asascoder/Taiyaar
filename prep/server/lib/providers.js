// External services behind small interfaces. Only fakes exist: no vendor has been chosen or paid for.
// Real adapters replace these objects; secrets come from the environment.
import crypto from 'node:crypto'
import { sameSecret } from './security.js'

export const sign = (secret, body) => crypto.createHmac('sha256', secret).update(body).digest('hex')

export const identity = {
  name: 'fake', real: false,
  // a real vendor adapter returns its own verdict; the fake never claims anyone was verified
  async check(userId) { return { provider: 'fake', reference: `fake-${userId}`, status: 'not_verified' } },
}

export const payments = {
  name: 'fake-test-mode', real: false,
  secret: () => process.env.PAYMENT_WEBHOOK_SECRET ?? '',
  async checkout(userId) { return { url: `/account?test_checkout=${userId}`, testMode: true } },
  /** Signature covers "timestamp.body"; five-minute window against replays (plus the stored event id). */
  verify(raw, header) {
    const [ts, mac] = String(header ?? '').split('.')
    const secret = this.secret()
    return Boolean(secret && mac && Math.abs(Date.now() / 1000 - Number(ts)) < 300 && sameSecret(sign(secret, `${ts}.${raw}`), mac))
  },
}

export const ats = {
  // One generic signed webhook. The URL comes only from the environment, so users cannot aim it (no SSRF).
  get name() { return process.env.ATS_WEBHOOK_URL ? 'webhook' : 'fake' },
  async send(record) {
    const url = process.env.ATS_WEBHOOK_URL, body = JSON.stringify(record)
    if (!url) return { status: 'recorded_by_fake' }
    const ts = Math.floor(Date.now() / 1000)
    const res = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000), body,
      headers: { 'Content-Type': 'application/json', 'X-Signature': `${ts}.${sign(process.env.ATS_WEBHOOK_SECRET ?? '', `${ts}.${body}`)}` } })
    return { status: res.ok ? 'sent' : `failed_${res.status}` }
  },
}
