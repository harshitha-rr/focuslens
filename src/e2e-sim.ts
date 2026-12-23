// Test builds only: a pretend camera. Left out of the real app.
import type { Face } from './core/types'
const w = window as any
w.__pose = {}; w.__faces = 1; w.__off = 0
const realNow = Date.now.bind(Date)
Date.now = () => realNow() + w.__off
const { startTracker } = await import('./camera/tracker')
w.__real = () => { const s = w.__sim; w.__sim = null; const p = startTracker(); w.__sim = s; return p }
if (!new URLSearchParams(location.search).has('real')) w.__sim = () => {
  const t: any = { stream: null, onFrame() {}, onTick() {}, onProblem() {}, stop() { clearInterval(i); clearInterval(j) } }
  const f = (): Face => ({ yaw: 0, pitch: 0, eyeX: 0, eyeY: 0, blink: 0.1, jaw: 0.05, sig: [0.4, 0.6, 1.7, 0.4, 1], cx: 0.5, cy: 0.5, ...w.__pose })
  const frame = () => t.onFrame({ t: Date.now(), faces: w.__faces ? [f()] : [] })
  const i = setInterval(frame, 100), j = setInterval(() => t.onTick(Date.now()), 1000)
  // run minutes of study instantly by moving the clock forward
  w.__advance = (sec: number) => { for (let k = 0; k < sec * 10; k++) { w.__off += 100; frame(); if (k % 10 === 0) t.onTick(Date.now()) } }
  return t
}
