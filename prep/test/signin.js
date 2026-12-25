// Registers a throwaway account on a test server and sends its cookie with every later fetch in this test file.
export const anonymous = fetch
export async function signIn(base) {
  const res = await anonymous(base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `t${Date.now()}@example.test`, password: crypto.randomUUID() }) })
  const cookie = res.headers.get('set-cookie').split(';')[0]
  globalThis.fetch = (url, init = {}) => anonymous(url, { ...init, headers: { ...init.headers, Cookie: cookie } })
}
