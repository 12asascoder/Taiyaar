// Assessment capture: exact edits, signed in numbered batches. The server replays them against the submitted code.
import { api, ApiError } from './api'

export type Ev = { t: number; k: string; p?: number; d?: number; s?: string; v?: string }

export function diff(a: string, b: string) {
  let p = 0, end = 0
  while (p < a.length && p < b.length && a[p] === b[p]) p++
  while (end < a.length - p && end < b.length - p && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  return { p, d: a.length - p - end, s: b.slice(p, b.length - end) }
}

export const replayText = (starter: string, history: Ev[]) =>
  history.reduce((t, e) => e.k === 'edit' ? t.slice(0, e.p!) + e.s + t.slice(e.p! + e.d!) : t, starter)

export function sender(attempt: number, key: string, firstSeq: number, now: () => number) {
  let seq = firstSeq, queue: Ev[] = [], pending: Ev[] | null = null, chain: Promise<void> = Promise.resolve()
  const hmac = crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  async function send() {
    pending ??= queue.splice(0, 2000)
    if (!pending.length) pending = [{ t: now(), k: 'heartbeat' }]
    const body = JSON.stringify(pending)
    const mac = Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', await hmac, new TextEncoder().encode(`${attempt}.${seq}.${body}`))), x => x.toString(16).padStart(2, '0')).join('')
    try { seq = (await api(`/attempts/${attempt}/events`, { seq, body, mac })).next; pending = null } catch (e) {
      const expected = e instanceof ApiError && e.status === 409 ? Number(/expected batch (\d+)/.exec(e.message)?.[1]) : NaN
      if (expected === seq + 1) { seq = expected; pending = null } else throw e // the server already has it; otherwise retry later
    }
  }
  return {
    push: (k: string, extra: Partial<Ev> = {}) => queue.push({ t: now(), k, ...extra }),
    /** Sends everything queued, one batch at a time. */
    flush() {
      chain = chain.catch(() => {}).then(async () => { do await send(); while (queue.length) })
      return chain
    },
  }
}
