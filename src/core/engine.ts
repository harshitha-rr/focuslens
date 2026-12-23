// Turns frames into attention states. Short glances and blinks are forgiven after the fact.
import type { Face, FocusEvent, Frame, Profile, Segment, State } from './types'
import { gazeX, gazeY, pickFace, sigDistance } from './scan'

export const HOLD: Record<State, number> = { screen: 0, notes: 0, away: 10000, drowsy: 1500, absent: 4000 }
export const GAP_MS = 3000      // longer silence than this is untracked time
const DEBOUNCE = 400
const YAWN_MS = 1500
const inside = (b: { x0: number; x1: number; y0: number; y1: number }, x: number, y: number, m = 0) => x >= b.x0 - m && x <= b.x1 + m && y >= b.y0 - m && y <= b.y1 + m

export interface Sample { t: number; face: Face | null; state: State; shut: boolean; x: number; y: number }

export function classify(f: Face | null, p: Profile): { state: State; shut: boolean; x: number; y: number } {
  if (!f) return { state: 'absent', shut: false, x: 0, y: 0 }
  const x = gazeX(f), y = gazeY(f)
  // Notes first when it is clearly the better match, since looking down changes how the eyes look
  const inNotes = !!p.notes && inside(p.notes, x, y) && !(y >= p.screen.y0 + 7)
  const limit = inNotes ? p.notes!.blinkAt : p.blinkAt
  const shut = limit !== null && f.blink >= limit
  if (shut) return { state: 'drowsy', shut, x, y }
  if (inside(p.screen, x, y)) return { state: inNotes && y < p.screen.y0 + 7 ? 'notes' : 'screen', shut, x, y }
  return { state: inNotes ? 'notes' : 'away', shut, x, y }
}

export class Engine {
  private cur: { state: State; start: number } | null = null
  private cand: { state: State; start: number } | null = null
  private base: State = 'screen'          // state a forgiven glance falls back to
  private lastT = 0
  private flushed = 0
  private last: Face | null = null
  private jawSince = 0
  private jawDone = false
  private lastYawn = 0
  private sx = 0; private sy = 0; private sT = 0
  private oddSince = 0
  odd = false                             // the face has not matched the scan for a while
  constructor(private p: Profile, private onSegment: (s: Segment) => void, private onEvent: (e: FocusEvent) => void) {}

  get state(): State | null { return this.cur ? (this.lastT - this.cur.start >= HOLD[this.cur.state] ? this.cur.state : this.base) : null }

  push(fr: Frame): Sample | null {
    if (fr.t <= this.lastT) { if (this.lastT - fr.t > 5000) this.reset(); else return null }
    if (this.lastT && fr.t - this.lastT > GAP_MS) this.reset()
    const raw = pickFace(fr.faces, this.p, this.last)
    this.last = raw ?? this.last
    let f = raw
    if (f) {
      // smooth gaze only; blinks and yawns need the raw values
      const x = gazeX(f), y = gazeY(f), k = this.sT && fr.t - this.sT < 1000 ? 1 - Math.exp(-(fr.t - this.sT) / 250) : 1
      this.sx += (x - this.sx) * k; this.sy += (y - this.sy) * k; this.sT = fr.t
      f = { ...f, yaw: this.sx - 20 * f.eyeX, pitch: this.sy - 15 * f.eyeY }
      this.yawn(f, fr.t)
      if (sigDistance(f.sig, this.p.sig) > this.p.sigTol * 2) { this.oddSince ||= fr.t; this.odd = fr.t - this.oddSince > 15000 } else { this.oddSince = 0; this.odd = false }
    } else this.jawSince = 0
    const c = classify(f, this.p)
    this.step(c.state, fr.t)
    this.lastT = fr.t
    return { t: fr.t, face: f, ...c }
  }

  private step(s: State, t: number) {
    if (!this.cur) { this.cur = { state: s, start: t }; this.flushed = t; if (s === 'screen' || s === 'notes') this.base = s; return }
    if (s === this.cur.state) this.cand = null
    else if (this.cand?.state !== s) this.cand = { state: s, start: t }
    if (this.cand && t - this.cand.start >= DEBOUNCE) {
      this.close(this.cand.start)
      this.cur = this.cand; this.cand = null
      if (this.cur.state === 'screen' || this.cur.state === 'notes') this.base = this.cur.state
    }
    // Once the current run is long enough to be certain, hand it out steadily
    const safe = this.cand ? this.cand.start : t
    if (safe - this.cur.start >= HOLD[this.cur.state]) this.emit(this.cur.state, safe)
  }

  private close(t: number) {
    if (!this.cur) return
    const ms = t - this.cur.start, s = this.cur.state, real = ms >= HOLD[s]
    this.emit(real ? s : this.base, t)
    if (real && (s === 'away' || s === 'drowsy' || s === 'absent')) this.onEvent({ t: this.cur.start, type: s, ms })
  }
  private emit(state: State, end: number) {
    if (end > this.flushed) { this.onSegment({ start: this.flushed, end, state }); this.flushed = end }
  }
  private yawn(f: Face, t: number) {
    if (this.p.jawAt === null || f.jaw < this.p.jawAt) { this.jawSince = 0; this.jawDone = false; return }
    this.jawSince ||= t
    if (!this.jawDone && t - this.jawSince >= YAWN_MS && t - this.lastYawn > 8000) { this.jawDone = true; this.lastYawn = t; this.onEvent({ t: this.jawSince, type: 'yawn', ms: t - this.jawSince }) }
  }
  // Ends the current run, for breaks, gaps, and the end of a session
  reset() {
    if (this.cur) this.close(this.lastT)
    this.cur = this.cand = null; this.lastT = 0; this.flushed = 0; this.jawSince = 0; this.sT = 0; this.oddSince = 0; this.odd = false
  }
}
