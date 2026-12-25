import { useEffect, useState } from 'react'

export function Privacy() {
  return (
    <>
      <h1>Privacy</h1>
      <p className="notice">Draft for legal review. Not approved by a lawyer.</p>
      <h2>Practice mode (default)</h2>
      <ul>
        <li>You can browse without an account; to use anything you sign in. We store your email, a password hash and your progress (what you solved and finished, and your practice code). It is removed from this browser when you sign out.</li>
        <li>Answer text is sent to be scored and is not kept. Coding reviews send typing timing and sizes, not code.</li>
        <li>The camera is a self-view. Audio is measured on your device. Speech-to-text is off unless you choose it. Taiyaar’s option sends the recorded answer to this server, which turns it into text and deletes the audio at once. The browser’s option may send audio to the browser’s own provider.</li>
        <li>If you paste a GitHub link, this server reads that public repository from GitHub to write questions. It is not stored, and your typed answers are checked in your browser.</li>
      </ul>
      <h2>Assessment mode (account)</h2>
      <ul>
        <li>Stored: your email, a password hash, your code, the edit history of each answer, focus and screen signals, and the reviewer’s decision.</li>
        <li>Proctored assessments only, after you agree: camera snapshots, encrypted. Every view by a reviewer is logged.</li>
        <li>No emotion or personality is inferred. Nothing is rejected automatically.</li>
        <li>Data is deleted after the retention period (30 days unless your region requires otherwise). You can export or delete your account at any time from the Account page.</li>
      </ul>
    </>
  )
}

export function Contact() {
  const [email, setEmail] = useState('')
  useEffect(() => { fetch('/api/config').then(r => r.json()).then(c => setEmail(c.contact ?? '')).catch(() => {}) }, [])
  return (
    <>
      <h1>Contact</h1>
      {email ? <p>Write to <a href={'mailto:' + email}>{email}</a> about privacy requests, appeals or accommodations.</p>
        : <p>No contact address has been set for this server.</p>}
    </>
  )
}
