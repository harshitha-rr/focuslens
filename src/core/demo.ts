// Made-up data so people can see the reports. Never saved and never mixed with real sessions.
import type { Features, Session } from './types'
import { rng } from './stats'
import { BUCKET, emptyMs } from './session'

export function demoSessions(now: number): Session[] {
  const r = rng(7), out: Session[] = []
  const plan = [[9, 0.9], [14, 0.8], [21, 0.68]] as const
  for (let d = 0; d < 7; d++) for (const [hour, q] of plan) {
    const day = new Date(now - (7 - d) * 86400000); day.setHours(hour, Math.floor(r() * 40), 0, 0)
    const start = day.getTime(), mins = 35 + Math.floor(r() * 25), tired = 18 + r() * 25 * q
    const s: Session = { id: 'demo-' + d + '-' + hour, version: 1, subject: ['Signals', 'Circuits', 'Algorithms'][Math.floor(r() * 3)], difficulty: (['easy', 'medium', 'hard'] as const)[Math.floor(r() * 3)], start, end: start + mins * 60000, startHour: hour, done: true, buckets: [], events: [], checkins: [], feats: [], breaks: [] }
    let slump = 0, next = 7
    for (let t = 0; t < mins * 60000; t += BUCKET) {
      const m = t / 60000, level = Math.max(0.15, q - (m > tired ? 0.4 : 0) - 0.002 * m)
      if (slump > 0) slump--; else if (r() > 0.93 + level * 0.06) slump = 4
      const on = slump ? 0.1 : Math.min(1, level + r() * 0.15), ms = emptyMs()
      const notes = r() < 0.25 ? on : 0
      ms.screen = (on - notes) * BUCKET; ms.notes = notes * BUCKET; ms.away = (1 - on) * 0.75 * BUCKET; ms.drowsy = (1 - on) * 0.25 * BUCKET
      s.buckets.push({ t: start + t, ms })
      const x: Features = { off: 1 - on, perclos: 0.05 + (1 - level) * 0.15 + r() * 0.03, blinks: 12 + (1 - level) * 14 + r() * 4, gaze: 3 + (1 - level) * 4 + r(), head: 0.4 + r() * 0.3, yawns: level < 0.5 && r() < 0.4 ? 1 : 0, minutes: Math.min(30, m) }
      if (t % 30000 === 0) s.feats.push({ t: start + t, x })
      if (m >= next) { next += 6 + r() * 6; s.checkins.push({ t: start + t, guess: on, answer: r() < level, x }) }
      if (level < 0.5 && r() < 0.015) s.events.push({ t: start + t, type: 'yawn', ms: 2500 })
    }
    out.push(s)
  }
  return out
}
