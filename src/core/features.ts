// The signals attention research points to, measured over the last 60 seconds.
import type { Features } from './types'
import type { Sample } from './engine'
import { clamp, sd } from './stats'

export const WINDOW = 60000
export class FeatureWindow {
  private q: Sample[] = []
  private yawns: number[] = []
  add(s: Sample) { this.q.push(s); while (this.q.length && s.t - this.q[0].t > WINDOW) this.q.shift() }
  yawn(t: number) { this.yawns.push(t) }
  clear() { this.q = [] }
  get(now: number, minutes: number): Features | null {
    const q = this.q.filter((s) => now - s.t <= WINDOW)
    if (q.length < 60 || q[q.length - 1].t - q[0].t < 30000) return null
    const span = (q[q.length - 1].t - q[0].t) / 60000
    const seen = q.filter((s) => s.face)
    let blinks = 0, runStart = 0, moved = 0
    for (let i = 0; i < q.length; i++) {
      if (q[i].shut) runStart ||= q[i].t
      else if (runStart) { if (q[i].t - runStart < 800) blinks++; runStart = 0 }
      const a = q[i].face, b = q[i - 1]?.face
      if (a && b) moved += Math.hypot(a.cx - b.cx, a.cy - b.cy)
    }
    const open = seen.filter((s) => !s.shut)
    return {
      off: 1 - q.filter((s) => s.state === 'screen' || s.state === 'notes' || (s.shut && s.state !== 'absent')).length / q.length,
      perclos: seen.length ? seen.filter((s) => s.shut).length / seen.length : 0,
      blinks: blinks / span,
      gaze: (sd(open.map((s) => s.x)) + sd(open.map((s) => s.y))) / 2,
      head: moved / span,
      yawns: this.yawns.filter((t) => now - t <= 300000).length,
      minutes: clamp(minutes, 0, 30),
    }
  }
}
