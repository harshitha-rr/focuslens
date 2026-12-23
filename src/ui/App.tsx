import { useEffect, useMemo, useState } from 'react'
import type { Profile, Session } from '../core/types'
import { summary } from '../core/insights'
import { evaluate } from '../core/model'
import { demoSessions } from '../core/demo'
import * as db from '../store/db'
import { Scan } from './Scan'
import { Study } from './Study'
import { Insights, Report, Research } from './Reports'
import { mins, pct } from './charts'

type View = 'study' | 'scan' | 'sessions' | 'insights' | 'research' | 'privacy'
export function App() {
  const [view, setView] = useState<View>('study'), [profile, setProfile] = useState<Profile | null>(null), [ss, setSs] = useState<Session[]>([]), [ready, setReady] = useState(false)
  const [open, setOpen] = useState<string | null>(null), [busy, setBusy] = useState(false), [demo, setDemo] = useState(false), [err, setErr] = useState('')
  const reload = async () => setSs(await db.getSessions())
  useEffect(() => { (async () => {
    try {
      const all = await db.getSessions()
      // Close sessions cut off by a crash, unless another tab is still recording
      const recover = async () => { for (const s of all) if (!s.done) { const x = { ...s, done: true, end: Math.max(s.start, s.end) }; await db.putSession(x) } }
      if (navigator.locks) await navigator.locks.request('focuslens-session', { ifAvailable: true }, async (l) => { if (l) await recover() }); else await recover()
      setProfile(await db.getProfile()); await reload()
    } catch { setErr('This browser is blocking storage. Leave private browsing and reload.') }
    setReady(true)
  })() }, [])
  const shown = useMemo(() => (demo ? demoSessions(Date.now()).reverse() : ss), [demo, ss])
  const model = useMemo(() => evaluate(shown.filter((s) => s.done)), [shown])
  const go = (v: View) => { if (busy && v !== 'study') { if (!confirm('End your session and leave this page?')) return; setTimeout(reload, 300) } setOpen(null); if (v === 'study' || v === 'scan' || v === 'privacy') setDemo(false); setView(v) }
  const one = shown.find((s) => s.id === open)
  if (!ready) return null
  return <><header><b className="logo"><img src="/icon.svg" alt="" width="24" height="24" />FocusLens</b><nav>{([['study', 'Study'], ['sessions', 'Sessions'], ['insights', 'Insights'], ['research', 'Research'], ['privacy', 'Privacy']] as const).map(([v, l]) => <button key={v} aria-current={view === v ? 'page' : undefined} onClick={() => go(v)}>{l}</button>)}</nav></header>
    <main>{err && <p className="alert" role="alert">{err}</p>}
      {view === 'study' && (profile ? <Study key="study" profile={profile} onBusy={setBusy} onScan={() => { setBusy(false); setView('scan') }} onDone={async (s) => { await reload(); if (s) { setOpen(s.id); setView((v) => (v === 'scan' ? v : 'sessions')) } }} />
        : <section className="card narrow"><h1>Find out when you focus best</h1><p>FocusLens watches for looking away, closed eyes, and yawning while you study, then shows when and how long you focus best.</p><p>It starts with a one-minute face scan.</p><div className="row"><button className="primary" onClick={() => go('scan')}>Scan my face</button><button onClick={() => { setDemo(true); setView('insights') }}>View sample data</button></div><p className="muted">No account. Video never leaves your computer.</p></section>)}
      {view === 'scan' && <Scan onDone={(p) => { setProfile(p); setView('study') }} onCancel={() => setView('study')} />}
      {view === 'sessions' && (one ? <Report s={one} model={model} onBack={() => setOpen(null)} onDelete={demo ? undefined : async () => { await db.deleteSession(one.id); setOpen(null); await reload() }} />
        : <><h1>Sessions</h1>{demo && <p className="alert">This is made-up sample data.</p>}{!shown.length && <p>Your finished sessions will show up here.</p>}<ul className="list">{shown.filter((s) => s.done).map((s) => { const m = summary(s, model); return <li key={s.id}><button onClick={() => setOpen(s.id)}><span><b>{s.subject}</b><small>{new Date(s.start).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, {s.difficulty}</small></span><span>{mins(m.study)}</span><b>{m.tracked ? pct(m.score) : 'None'}</b></button></li> })}</ul></>)}
      {view === 'insights' && <Insights ss={shown} model={model} demo={demo} onDemo={() => setDemo(true)} />}
      {view === 'research' && <Research />}
      {view === 'privacy' && <Privacy ss={ss} profile={profile} rescan={() => go('scan')} changed={async () => { setProfile(await db.getProfile()); await reload() }} />}
      {demo && <button onClick={() => { setDemo(false); setOpen(null) }}>Leave sample data</button>}
    </main></>
}
function Privacy({ ss, profile, rescan, changed }: { ss: Session[]; profile: Profile | null; rescan: () => void; changed: () => Promise<void> }) {
  const [msg, setMsg] = useState('')
  function save() { const u = URL.createObjectURL(new Blob([JSON.stringify({ app: 'focuslens', sessions: ss })], { type: 'application/json' })), a = document.createElement('a'); a.href = u; a.download = 'focuslens-data.json'; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000) }
  async function load(f?: File) {
    if (!f) return
    try {
      if (f.size > 50e6) throw 0
      const d = JSON.parse(await f.text())
      if (d.app !== 'focuslens' || !Array.isArray(d.sessions) || !d.sessions.every(db.validSession)) throw 0
      const have = new Set(ss.map((s) => s.id)); let n = 0
      for (const s of d.sessions) if (!have.has(s.id)) { await db.putSession({ ...s, done: true }); n++ }
      await changed(); setMsg(`Added ${n} sessions.`)
    } catch { setMsg('That is not a FocusLens data file. Nothing was changed.') }
  }
  return <><h1>Privacy</h1><section className="card"><ul><li>Video is analyzed on this computer and thrown away right after each frame. It is never saved or uploaded.</li><li>The app tells your browser to block connections to other sites.</li><li>Saved here only: face measurements from your scan, your session numbers, and your check-in answers.</li><li>There is no account, server, or analytics.</li></ul></section>
    <section className="card"><h2>Face scan</h2><p>{profile ? 'Scanned ' + new Date(profile.createdAt).toLocaleDateString() + '. Scan again if you move your camera or desk.' : 'Not scanned yet.'}</p><button onClick={rescan}>{profile ? 'Scan again' : 'Scan my face'}</button></section>
    <section className="card"><h2>Your data</h2><div className="row"><button onClick={save} disabled={!ss.length}>Export</button><label className="filebtn">Import<input type="file" accept="application/json" onChange={(e) => { load(e.target.files?.[0]); e.target.value = '' }} /></label><button className="end" onClick={async () => { if (confirm('Delete your face scan and every session? This cannot be undone.')) { await db.wipe(); await changed(); setMsg('Everything was deleted.') } }}>Delete everything</button></div><p aria-live="polite">{msg}</p></section></>
}
