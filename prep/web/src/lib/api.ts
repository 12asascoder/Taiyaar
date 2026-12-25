// Same-origin API client. The session lives in an HttpOnly cookie; only the CSRF token is held here, in memory.
import { useEffect, useState } from 'react'

export type Me = { email: string; role: 'candidate' | 'recruiter' | 'interviewer' | 'admin'; plan: string; csrf: string }
export class ApiError extends Error { constructor(public status: number, message: string) { super(message) } }

let csrf = ''
export async function api<T = any>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const res = await fetch('/api' + path, { method, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
    body: body === undefined ? undefined : JSON.stringify(body) })
  const data = res.status === 204 ? null : await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `request failed (${res.status})`)
  if (data?.csrf) csrf = data.csrf
  return data as T
}

/** undefined while loading, null when signed out. */
export function useMe() {
  const [me, setMe] = useState<Me | null | undefined>(undefined)
  const reload = () => api<Me>('/auth/me').then(setMe, () => setMe(null))
  useEffect(() => { reload() }, [])
  return { me, reload }
}

const SYNCED = /^(solved|quiz|interviews|dark|lesson:[\w/.-]{1,120}(:pre)?|code:[\w-]{1,60}|lang|repos|systems|demo:tasks)$/
const merge = (server: any, local: any) => Array.isArray(local) && Array.isArray(server)
  ? [...new Map([...server, ...local].map(x => [JSON.stringify(x), x])).values()]
  : local && server && typeof local === 'object' && typeof server === 'object' ? { ...server, ...local } : local ?? server

/** Removes saved progress from this browser, so the next person to sign in here does not inherit it. */
export function clearLocal() {
  for (const k of Object.keys(localStorage)) if (k.startsWith('taiyaar:') && k !== 'taiyaar:dark') localStorage.removeItem(k)
}
/** Progress saved by someone else is dropped; progress from before sign-in was required goes to the first account. */
export async function claim(email: string) {
  const owner = localStorage.getItem('taiyaar:owner')
  if (owner && owner !== email) clearLocal()
  localStorage.setItem('taiyaar:owner', email)
  await syncProgress().catch(() => {})
}
export async function signOut() {
  await syncProgress().catch(() => {})
  await api('/auth/logout', {})
  clearLocal()
  location.assign('/')
}

/** Two-way merge of practice history with the account. This browser wins a conflict. */
export async function syncProgress() {
  const server = await api<Record<string, unknown>>('/progress')
  const local: Record<string, unknown> = {}
  for (const k of Object.keys(localStorage)) if (k.startsWith('taiyaar:') && SYNCED.test(k.slice(8))) {
    try { local[k.slice(8)] = JSON.parse(localStorage.getItem(k)!) } catch { /* ignore a damaged entry */ }
  }
  const all: Record<string, unknown> = {}
  for (const k of new Set([...Object.keys(server), ...Object.keys(local)])) if (SYNCED.test(k)) all[k] = merge(server[k], local[k])
  for (const [k, v] of Object.entries(all)) localStorage.setItem('taiyaar:' + k, JSON.stringify(v))
  await api('/progress', all, 'PUT')
  return Object.keys(all).length
}
