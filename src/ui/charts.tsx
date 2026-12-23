import { useState, type ReactNode } from 'react'
import type { Session, State } from '../core/types'
import { BUCKET } from '../core/session'

export const pct = (x: number) => Math.round(x * 100) + '%'
export const mins = (ms: number) => { const m = Math.round(ms / 60000); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min' }
export const clock = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') }
export const LABEL: Record<State, string> = { screen: 'Screen', notes: 'Notes', away: 'Looking away', drowsy: 'Eyes closed', absent: 'Left desk' }
export const COLOR: Record<State, string> = { screen: 'var(--c1)', notes: 'var(--c3)', away: 'var(--c2)', drowsy: 'var(--c4)', absent: 'var(--off)' }

type Pt = { label: string; value: number; note?: string }
function Table({ rows, head }: { rows: Pt[]; head: string }) {
  return <details className="tbl"><summary>Show as table</summary><table><thead><tr><th>{head}</th><th>On task</th><th></th></tr></thead><tbody>{rows.map((r) => <tr key={r.label}><td>{r.label}</td><td>{pct(r.value)}</td><td>{r.note}</td></tr>)}</tbody></table></details>
}

export function Line({ pts, head, ticks }: { pts: Pt[]; head: string; ticks: number }) {
  const [i, setI] = useState<number | null>(null)
  const W = 640, H = 200, L = 44, R = 14, T = 14, B = 28
  const x = (k: number) => L + (pts.length < 2 ? 0 : (k * (W - L - R)) / (pts.length - 1)), y = (v: number) => T + (1 - v) * (H - T - B)
  const path = pts.map((p, k) => (k ? 'L' : 'M') + x(k).toFixed(1) + ' ' + y(p.value).toFixed(1)).join(' ')
  const every = Math.max(1, Math.ceil(pts.length / ticks))
  const at = (cx: number, box: DOMRect) => setI(Math.max(0, Math.min(pts.length - 1, Math.round((((cx - box.left) / box.width) * W - L) / ((W - L - R) / Math.max(1, pts.length - 1))))))
  return <>
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0} aria-label={head + ' chart. Use arrow keys to read values.'}
        onPointerMove={(e) => at(e.clientX, e.currentTarget.getBoundingClientRect())} onPointerLeave={() => setI(null)} onBlur={() => setI(null)}
        onKeyDown={(e) => { if (e.key === 'ArrowRight') setI(Math.min(pts.length - 1, (i ?? -1) + 1)); if (e.key === 'ArrowLeft') setI(Math.max(0, (i ?? 1) - 1)) }}>
        {[0, 0.5, 1].map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={v ? 'var(--grid)' : 'var(--axis)'} /><text x={L - 8} y={y(v) + 4} textAnchor="end">{pct(v)}</text></g>)}
        {pts.map((p, k) => k % every === 0 && <text key={k} x={x(k)} y={H - 8} textAnchor={k ? 'middle' : 'start'}>{p.label}</text>)}
        <path d={path + ` L${x(pts.length - 1)} ${y(0)} L${x(0)} ${y(0)}Z`} fill="var(--c1)" opacity=".1" />
        <path d={path} fill="none" stroke="var(--c1)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {i !== null && pts[i] && <><line x1={x(i)} x2={x(i)} y1={T} y2={H - B} stroke="var(--axis)" /><circle cx={x(i)} cy={y(pts[i].value)} r="5" fill="var(--c1)" stroke="var(--card)" strokeWidth="2" /></>}
      </svg>
      {i !== null && pts[i] && <div className="tip" style={{ left: Math.min(80, Math.max(8, (x(i) / W) * 100)) + '%' }}><b>{pct(pts[i].value)}</b> {pts[i].label} {pts[i].note}</div>}
    </div>
    <Table rows={pts} head={head} />
  </>
}

export function Bars({ pts }: { pts: (Pt & { pending?: string })[] }) {
  return <div className="bars">{pts.map((p) => <div key={p.label} className="barrow" tabIndex={0} title={p.pending ?? `${p.label}: ${pct(p.value)} ${p.note ?? ''}`}>
    <span className="barname">{p.label}<small>{p.note}</small></span>
    {p.pending ? <span className="muted">{p.pending}</span> : <><span className="track"><span className="bar" style={{ width: p.value * 100 + '%' }} /></span><b>{pct(p.value)}</b></>}
  </div>)}</div>
}

export function Split({ ms }: { ms: Record<State, number> }) {
  const total = Object.values(ms).reduce((a, b) => a + b, 0) || 1
  const keys = (Object.keys(ms) as State[]).filter((k) => ms[k] > 0)
  return <><div className="split" role="img" aria-label={keys.map((k) => LABEL[k] + ' ' + pct(ms[k] / total)).join(', ')}>{keys.map((k) => <span key={k} title={`${LABEL[k]}: ${pct(ms[k] / total)}`} style={{ flexGrow: ms[k], background: COLOR[k] }} />)}</div>
    <ul className="legend">{keys.map((k) => <li key={k}><i style={{ background: COLOR[k] }} />{LABEL[k]} <b>{pct(ms[k] / total)}</b> <span className="muted">{mins(ms[k])}</span></li>)}</ul></>
}

export function sessionPoints(s: Session): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i < s.buckets.length; i += 6) {
    const g = s.buckets.slice(i, i + 6), on = g.reduce((a, b) => a + b.ms.screen + b.ms.notes, 0), all = g.reduce((a, b) => a + Object.values(b.ms).reduce((p, q) => p + q, 0), 0)
    if (all >= BUCKET) out.push({ label: Math.floor((g[0].t - s.start) / 60000) + ' min', value: on / all })
  }
  return out
}
export const Stat = ({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) => <div className="stat"><span>{label}</span><b>{value}</b>{sub && <small>{sub}</small>}</div>
