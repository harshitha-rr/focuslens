import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cameraMessage, startTracker, type Tracker } from '../camera/tracker'
import { Recorder } from '../core/session'
import type { Difficulty, Profile, Session } from '../core/types'
import { putSession } from '../store/db'
import { LABEL, clock } from './charts'

export function Study({ profile, onDone, onScan, onBusy }: { profile: Profile; onDone: (s: Session | null) => void; onScan: () => void; onBusy: (b: boolean) => void }) {
  const [subject, setSubject] = useState(''), [diff, setDiff] = useState<Difficulty>('medium'), [phase, setPhase] = useState<'setup' | 'loading' | 'on'>('setup')
  const [msg, setMsg] = useState(''), [, redraw] = useState(0), [pip, setPip] = useState<Window | null>(null), [live, setLive] = useState(false)
  const rec = useRef<Recorder | null>(null), tracker = useRef<Tracker | null>(null), release = useRef<(() => void) | null>(null), note = useRef<Notification | null>(null), pipRef = useRef<Window | null>(null), saved = useRef(0), alive = useRef(true)
  const save = () => { if (rec.current) putSession(structuredClone(rec.current.s)).catch(() => setMsg('Your browser could not save this session. Free some space or leave private browsing.')) }
  const cleanup = () => { tracker.current?.stop(); tracker.current = null; release.current?.(); release.current = null; note.current?.close(); pipRef.current?.close(); pipRef.current = null; onBusy(false) }
  useEffect(() => {
    alive.current = true
    const bye = (e: BeforeUnloadEvent) => { if (rec.current && !rec.current.s.done) { save(); e.preventDefault() } }
    addEventListener('beforeunload', bye)
    return () => { alive.current = false; removeEventListener('beforeunload', bye); if (rec.current && !rec.current.s.done) { rec.current.finish(Date.now()); save() } cleanup() }
  }, [])

  async function begin() {
    setMsg(''); setPhase('loading')
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {})
    // only one tab may record at a time
    const got = await new Promise<boolean>((ok) => { navigator.locks ? navigator.locks.request('focuslens-session', { ifAvailable: true }, (l) => { if (!l) { ok(false); return } ok(true); return new Promise<void>((r) => { release.current = r }) }) : ok(true) })
    if (!got) { setMsg('A session is already running in another tab.'); setPhase('setup'); return }
    try {
      const t = await startTracker()
      if (!alive.current) { t.stop(); release.current?.(); return }
      tracker.current = t
      const r = (rec.current = new Recorder(profile, subject.trim() || 'Untitled', diff, Date.now()))
      t.onFrame = (f) => r.frame(f)
      t.onProblem = (m) => setMsg(m)
      t.onTick = (now) => {
        if (r.tick(now)) ask()
        if (!r.pending) note.current?.close()
        setLive(now - r.lastFrame < 3000)
        if (now - saved.current >= 10000) { saved.current = now; save() }
        redraw((n) => n + 1)
      }
      setPhase('on'); onBusy(true)
    } catch (e) { release.current?.(); release.current = null; if (alive.current) { setMsg(cameraMessage(e)); setPhase('setup') } }
  }
  function ask() {
    if (pipRef.current || !document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return
    note.current = new Notification('Quick check-in', { body: 'Just before this, were you focused on your work? Click to answer.', requireInteraction: true, tag: 'focuslens' })
    note.current.onclick = () => { window.focus(); note.current?.close() }
  }
  async function popOut() {
    const api = (window as any).documentPictureInPicture
    if (!api) return
    try {
      const w: Window = await api.requestWindow({ width: 300, height: 210 })
      for (const n of document.querySelectorAll('style,link[rel=stylesheet]')) w.document.head.append(n.cloneNode(true))
      w.document.title = 'FocusLens'; w.document.body.className = 'pip'
      w.addEventListener('pagehide', () => { pipRef.current = null; setPip(null) })
      pipRef.current = w; setPip(w)
    } catch { setMsg('The mini window could not open.') }
  }
  function end() { const s = rec.current!.finish(Date.now()); cleanup(); putSession(s).then(() => onDone(s), () => { setMsg('Your browser could not save this session.'); onDone(null) }) }

  if (phase !== 'on') return <section className="card narrow"><h1>Start studying</h1>
    <label>What are you studying?<input value={subject} maxLength={80} onChange={(e) => setSubject(e.target.value)} placeholder="Signals homework" /></label>
    <fieldset><legend>How hard is it?</legend><div className="seg">{(['easy', 'medium', 'hard'] as const).map((d) => <label key={d}><input type="radio" name="d" checked={diff === d} onChange={() => setDiff(d)} />{d[0].toUpperCase() + d.slice(1)}</label>)}</div></fieldset>
    {msg && <p className="alert" role="alert">{msg}</p>}
    <button className="primary" disabled={phase === 'loading'} onClick={begin}>{phase === 'loading' ? 'Starting camera' : 'Start session'}</button>
    <p className="muted">You can work in any tab or app. Every 6 to 12 minutes it asks if you were focused, which is how it learns.</p></section>

  const r = rec.current!, now = Date.now(), brk = r.s.breaks.reduce((a, b) => a + ((r.paused && b === r.s.breaks[r.s.breaks.length - 1] ? now : b.end) - b.start), 0)
  const low = r.recentFocus(now), st = r.state
  const answer = (a: boolean | null) => { r.answer(a, Date.now()); note.current?.close(); save(); redraw((n) => n + 1) }
  const toggle = () => { r.paused ? r.resume(Date.now()) : r.pause(Date.now()); redraw((n) => n + 1) }
  const panel = <>
    {/* Status is hidden during a check-in so it cannot sway the answer */}
    {r.pending ? <div className="ask" role="alertdialog" aria-label="Check-in"><h2>Just before this popped up, were you focused on your work?</h2><div className="row"><button className="primary" onClick={() => answer(true)}>Yes</button><button className="primary" onClick={() => answer(false)}>No</button><button onClick={() => answer(null)}>Skip</button></div></div>
      : <><div className="timer">{clock(now - r.s.start - brk)}</div><p className="status">{r.paused ? 'On a break. Nothing is being recorded.' : !live ? 'Camera paused. This time is not counted.' : st ? LABEL[st] : 'Finding your face'}</p>
        {!r.paused && low !== null && low < 0.5 && <p className="muted">The last few minutes look scattered. A break might help.</p>}</>}
    <div className="row"><button onClick={toggle}>{r.paused ? 'Resume' : 'Take a break'}</button><button className="end" onClick={end}>End session</button></div>
  </>
  return <><section className="card narrow live"><p className="muted">{r.s.subject}</p>{pip ? <p>Your session is in the mini window.</p> : panel}
    {msg && <p className="alert" role="alert">{msg}</p>}
    {r.unfamiliar && <p className="alert">This face does not match your scan well. If this is you, <button className="link" onClick={() => { end(); onScan() }}>end and scan again</button>.</p>}
    {!pip && 'documentPictureInPicture' in window && <button onClick={popOut}>Open mini window</button>}
    <p className="muted">{pip ? '' : 'The mini window stays on top while you work, so you do not miss check-ins.'}</p></section>
    {pip && createPortal(<div className="live">{panel}</div>, pip.document.body)}</>
}
