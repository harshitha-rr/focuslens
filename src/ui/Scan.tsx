import { useEffect, useRef, useState } from 'react'
import { cameraMessage, startTracker, type Tracker } from '../camera/tracker'
import { STEPS, buildProfile, checkStep, type Samples } from '../core/scan'
import type { Face, Profile } from '../core/types'
import { putProfile } from '../store/db'

let audio: AudioContext | null = null
function beep() { try { audio ??= new AudioContext(); const o = audio.createOscillator(), g = audio.createGain(); g.gain.value = 0.08; o.frequency.value = 880; o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.18) } catch { /* sound is optional */ } }

export function Scan({ onDone, onCancel }: { onDone: (p: Profile) => void; onCancel: () => void }) {
  const [phase, setPhase] = useState<'intro' | 'loading' | 'ready' | 'count' | 'record' | 'done'>('intro')
  const [step, setStep] = useState(0), [count, setCount] = useState(3), [msg, setMsg] = useState(''), [faces, setFaces] = useState(0)
  const tracker = useRef<Tracker | null>(null), samples = useRef<Samples>({}), grab = useRef<Face[] | null>(null), video = useRef<HTMLVideoElement>(null)
  const alive = useRef(true), timers = useRef<number[]>([])
  useEffect(() => { alive.current = true; return () => { alive.current = false; timers.current.forEach(clearTimeout); tracker.current?.stop() } }, [])
  const wait = (f: () => void, ms: number) => timers.current.push(window.setTimeout(f, ms))

  async function begin() {
    setMsg(''); setPhase('loading')
    try {
      const t = await startTracker()
      if (!alive.current) { t.stop(); return }
      tracker.current = t
      t.onFrame = (f) => { setFaces(f.faces.length); if (grab.current && f.faces.length === 1) grab.current.push(f.faces[0]) }
      t.onProblem = (m) => { setMsg(m); setPhase('intro'); t.stop() }
      setPhase('ready')
    } catch (e) { if (alive.current) { setMsg(cameraMessage(e)); setPhase('intro') } }
  }
  useEffect(() => { if (video.current && tracker.current?.stream && video.current.srcObject !== tracker.current.stream) { video.current.srcObject = tracker.current.stream; video.current.play().catch(() => {}) } })

  function record() {
    setMsg(''); setPhase('count'); setCount(3)
    wait(() => setCount(2), 700); wait(() => setCount(1), 1400)
    wait(() => {
      grab.current = []; setPhase('record')
      wait(() => {
        const got = grab.current!; grab.current = null; beep()
        const id = STEPS[step].id, bad = checkStep(id, got, samples.current)
        if (bad) { setMsg(bad); setPhase('ready'); return }
        samples.current[id] = got; next()
      }, 2500)
    }, 2100)
  }
  function next() {
    if (step + 1 < STEPS.length) { setStep(step + 1); setPhase('ready'); return }
    try { const p = buildProfile(samples.current, Date.now()); putProfile(p).then(() => { tracker.current?.stop(); setPhase('done'); if (alive.current) onDone(p) }, () => setMsg('Your browser would not save the scan.')) } catch (e) { setMsg((e as Error).message); setPhase('ready') }
  }
  const s = STEPS[step]
  if (phase === 'intro') return <section className="card narrow"><h1>Scan your face</h1>
    <p>This takes about a minute. It learns what looking at your screen and notebook looks like for you.</p>
    <p className="muted">Video stays on this computer and is never saved. Only measurements are kept, such as head angle and face proportions.</p>
    {msg && <p className="alert" role="alert">{msg}</p>}
    <div className="row"><button className="primary" onClick={begin}>Turn on camera</button><button onClick={onCancel}>Cancel</button></div></section>
  if (phase === 'loading' || phase === 'done') return <section className="card narrow"><h1>{phase === 'done' ? 'Saving your scan' : 'Loading face tracking'}</h1><p className="muted">The first load can take a few seconds.</p></section>
  return <section className="card narrow scan">
    <progress max={STEPS.length} value={step} aria-label={`Step ${step + 1} of ${STEPS.length}`} /><span className="muted">Step {step + 1} of {STEPS.length}</span>
    <h1>{s.title}</h1><p>{s.help}</p>
    <div className={'cam ' + phase}><video ref={video} muted playsInline />{phase === 'count' && <b className="count">{count}</b>}{phase === 'record' && <b className="count">Hold</b>}</div>
    <p className="muted" aria-live="polite">{faces === 0 ? 'No face found yet' : faces === 1 ? 'Face found' : 'Two faces found. Only you should be in view.'}</p>
    {msg && <p className="alert" role="alert">{msg}</p>}
    {phase === 'ready' && <div className="row"><button className="primary" disabled={faces !== 1} onClick={record}>{msg ? 'Try again' : 'Ready'}</button>{s.optional && <button onClick={() => { setMsg(''); delete samples.current[s.id]; next() }}>Skip</button>}<button onClick={onCancel}>Cancel</button></div>}
  </section>
}
