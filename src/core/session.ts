import type { CheckIn, Difficulty, Features, Profile, Segment, Session, State } from './types'
import { Engine } from './engine'
import { FeatureWindow } from './features'
import type { Frame } from './types'

export const BUCKET = 10000
export const emptyMs = (): Record<State, number> => ({ screen: 0, notes: 0, away: 0, drowsy: 0, absent: 0 })
export const CHECK = { min: 6 * 60000, max: 12 * 60000, expire: 90000 }

// Owns one study session. Driven only by frames and worker ticks, so hidden tabs are fine.
export class Recorder {
  readonly s: Session
  paused = false
  pending: CheckIn | null = null
  private engine: Engine
  private win = new FeatureWindow()
  private stretchStart: number
  private nextCheck: number
  private lastFeat = 0
  private recent: Segment[] = []
  lastFrame = 0
  constructor(profile: Profile, subject: string, difficulty: Difficulty, now: number, private rand: () => number = Math.random) {
    this.s = { id: crypto.randomUUID(), version: 1, subject, difficulty, start: now, end: now, startHour: new Date(now).getHours(), done: false, buckets: [], events: [], checkins: [], feats: [], breaks: [] }
    this.engine = new Engine(profile, (g) => this.segment(g), (e) => { this.s.events.push(e); if (e.type === 'yawn') this.win.yawn(e.t) })
    this.stretchStart = now
    this.nextCheck = this.later(now)
  }
  private later(t: number) { return t + CHECK.min + this.rand() * (CHECK.max - CHECK.min) }
  get state() { return this.paused ? null : this.engine.state }
  get unfamiliar() { return this.engine.odd }

  frame(f: Frame) {
    if (this.paused || this.s.done) return
    this.lastFrame = f.t
    const sample = this.engine.push(f)
    if (sample) this.win.add(sample)
  }
  // returns true when a new check-in should be shown
  tick(t: number): boolean {
    if (this.s.done) return false
    this.s.end = Math.max(this.s.end, t)
    if (this.pending && t - this.pending.t > CHECK.expire) this.answer(null, t)
    if (this.paused) return false
    if (t - this.lastFeat >= 30000) { const x = this.features(t); if (x) this.s.feats.push({ t, x }); this.lastFeat = t }
    if (!this.pending && t >= this.nextCheck) {
      const x = this.features(t)
      if (!x) { this.nextCheck = t + 30000; return false }
      // Freeze the guess before asking, so answering cannot change it
      this.pending = { t, guess: 1 - x.off, answer: null, x }
      return true
    }
    return false
  }
  private features(t: number): Features | null { return this.win.get(t, (t - this.stretchStart) / 60000) }
  answer(a: boolean | null, t: number) {
    if (!this.pending) return
    this.s.checkins.push({ ...this.pending, answer: a })
    this.pending = null
    this.nextCheck = this.later(t)
  }
  private segment(g: Segment) {
    this.recent.push(g)
    for (let a = g.start; a < g.end;) {
      const k = Math.floor((a - this.s.start) / BUCKET), b = Math.min(g.end, this.s.start + (k + 1) * BUCKET), t = this.s.start + k * BUCKET
      if (k >= 0) {
        let bk = this.s.buckets[this.s.buckets.length - 1]
        if (!bk || bk.t !== t) { bk = this.s.buckets.find((x) => x.t === t) ?? { t, ms: emptyMs() }; if (!this.s.buckets.includes(bk)) this.s.buckets.push(bk) }
        bk.ms[g.state] += b - a
      }
      a = b
    }
  }
  // On-task share of the last five minutes, for gentle break suggestions
  recentFocus(t: number): number | null {
    this.recent = this.recent.filter((g) => t - g.end < 300000)
    const total = this.recent.reduce((s, g) => s + g.end - g.start, 0)
    if (total < 240000) return null
    return this.recent.filter((g) => g.state === 'screen' || g.state === 'notes').reduce((s, g) => s + g.end - g.start, 0) / total
  }
  pause(t: number) {
    if (this.paused) return
    this.answer(null, t)
    this.engine.reset(); this.win.clear(); this.recent = []
    this.paused = true
    this.s.breaks.push({ start: t, end: t })
  }
  resume(t: number) {
    if (!this.paused) return
    this.s.breaks[this.s.breaks.length - 1].end = t
    this.paused = false; this.stretchStart = t; this.lastFeat = t; this.nextCheck = this.later(t)
  }
  finish(t: number): Session {
    if (this.paused) this.resume(t); else this.engine.reset()
    this.pending = null
    this.s.end = t; this.s.done = true
    return this.s
  }
}
