import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom'
import { useEffect, useState } from 'react'
import './styles.css'
import { useStored } from './lib/progress'
import Home from './pages/Home'
import Projects from './pages/Projects'
import Lesson from './pages/Lesson'
import Standards from './pages/Standards'
import Systems from './pages/Systems'
import Technical, { ProblemPage } from './pages/Technical'
import Interview from './pages/Interview'
import { Contact, Privacy } from './pages/Legal'
import Account, { SignIn } from './pages/Account'
import Assess from './pages/Assess'
import Recruiter from './pages/Recruiter'
import Coaching from './pages/Coaching'
import { claim, syncProgress, useMe } from './lib/api'

function Shell() {
  const [dark, setDark] = useStored('dark', false)
  const { pathname } = useLocation()
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light' }, [dark])
  useEffect(() => { window.scrollTo(0, 0) }, [pathname]) // braces: scrollTo may return a Promise
  const { me, reload } = useMe()
  const [ready, setReady] = useState(false) // pages read saved progress when they open, so merge it first
  useEffect(() => { if (me) claim(me.email).then(() => setReady(true)) }, [me])
  useEffect(() => { if (me) syncProgress().catch(() => {}) }, [pathname]) // eslint-disable-line react-hooks/exhaustive-deps
  const open = pathname === '/privacy' || pathname === '/contact' // readable before signing in
  return (
    <>
      <header className="top">
        <Link to="/" className="brand">Taiyaar</Link>
        {me && <nav className="topnav">
          <Link to="/projects">Projects</Link><Link to="/systems">System design</Link>
          <Link to="/technical">Technical</Link><Link to="/interview">Interview</Link>
          <Link to="/account">Profile</Link>
        </nav>}
        <button className="icon" onClick={() => setDark(!dark)} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}>◐</button>
      </header>
      <main className="page">
        {!open && me === null ? <><h1>Sign in to Taiyaar</h1><SignIn onDone={reload} /></>
          : !open && !ready ? <p>Loading…</p> : <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/projects/:lang" element={<Projects />} />
          <Route path="/projects/:lang/:stack" element={<Projects />} />
          <Route path="/learn/:lang/:stack/:project/:step?" element={<Lesson />} />
          <Route path="/standards/:id" element={<Standards />} />
          <Route path="/systems" element={<Systems />} />
          <Route path="/technical" element={<Technical />} />
          <Route path="/technical/:id" element={<ProblemPage />} />
          <Route path="/interview" element={<Interview />} />
          <Route path="/account" element={<Account />} />
          <Route path="/assess" element={<Assess />} />
          <Route path="/recruiter" element={<Recruiter />} />
          <Route path="/coaching" element={<Coaching />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="*" element={<p>Page not found. <Link to="/">Go home</Link></p>} />
        </Routes>}
      </main>
      <footer className="foot"><Link to="/privacy">Privacy</Link> · <Link to="/contact">Contact</Link></footer>
      <button className="totop" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="Back to top">↑</button>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><Shell /></BrowserRouter></StrictMode>)
