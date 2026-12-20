// Practice history lives only in this browser (localStorage). Nothing is sent to the server.
import { useEffect, useState } from 'react'

const P = 'taiyaar:'

export function load<T>(key: string, init: T): T {
  try { const v = localStorage.getItem(P + key); return v === null ? init : JSON.parse(v) } catch { return init }
}

export function save<T>(key: string, value: T) {
  localStorage.setItem(P + key, JSON.stringify(value))
}

export function useStored<T>(key: string, init: T) {
  const [v, setV] = useState<T>(() => load(key, init))
  useEffect(() => save(key, v), [key, v])
  return [v, setV] as const
}
