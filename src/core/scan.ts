// The guided face scan: turns a few seconds of samples per pose into your personal profile.
import type { Face, Profile } from './types'
import { mean, median, quantile } from './stats'

export type StepId = 'center' | 'left' | 'right' | 'up' | 'down' | 'notes' | 'closed' | 'yawn'
export const STEPS: { id: StepId; title: string; help: string; optional?: boolean }[] = [
  { id: 'center', title: 'Look at the middle of your screen', help: 'Sit how you normally study.' },
  { id: 'left', title: 'Look at the left edge of your screen', help: 'Turn your head as much as you naturally would.' },
  { id: 'right', title: 'Look at the right edge of your screen', help: 'Turn your head as much as you naturally would.' },
  { id: 'up', title: 'Look at the top of your screen', help: 'Keep your eyes open and relaxed.' },
  { id: 'down', title: 'Look at the bottom of your screen', help: 'Keep your eyes open and relaxed.' },
  { id: 'closed', title: 'Close your eyes', help: 'Keep them closed until you hear the beep.' },
  { id: 'notes', title: 'Look at your notebook', help: 'Look where you normally write. Skip this if you do not take notes by hand.', optional: true },
  { id: 'yawn', title: 'Open your mouth wide, like a yawn', help: 'Hold it open. Skip if you would rather not track yawns.', optional: true },
]
export const MIN_SAMPLES = 12
export type Samples = Partial<Record<StepId, Face[]>>

// Head and eye direction combined, in rough degrees. Positive pitch or eyeY means up.
export const gazeX = (f: Face) => f.yaw + 20 * f.eyeX
export const gazeY = (f: Face) => f.pitch + 15 * f.eyeY
const med = (fs: Face[], g: (f: Face) => number) => median(fs.map(g))
const PAD = 7

export function checkStep(id: StepId, got: Face[], all: Samples): string | null {
  if (got.length < MIN_SAMPLES) return 'I could not see your face clearly. Check the lighting and face the camera.'
  const c = all.center
  if (id === 'center' && med(got, (f) => f.blink) > 0.6) return 'Your eyes look closed. Try raising the camera or adding light.'
  if (id === 'closed' && c && med(got, (f) => f.blink) - med(c, (f) => f.blink) < 0.15) return 'I could not tell your eyes were closed. Try again with more light on your face.'
  if (id === 'yawn' && c && med(got, (f) => f.jaw) - med(c, (f) => f.jaw) < 0.25) return 'Your mouth did not look open. Try opening it wider.'
  if (id === 'left' || id === 'right') {
    const other = all[id === 'left' ? 'right' : 'left']
    if (other && c) {
      const a = med(got, gazeX) - med(c, gazeX), b = med(other, gazeX) - med(c, gazeX)
      if (Math.abs(a) > 4 && Math.abs(b) > 4 && Math.sign(a) === Math.sign(b)) return 'That looked like the same side as before. Try the other edge.'
    }
  }
  return null
}

export function buildProfile(s: Samples, now: number): Profile {
  for (const id of ['center', 'left', 'right', 'up', 'down', 'closed'] as const) if ((s[id]?.length ?? 0) < MIN_SAMPLES) throw new Error('The face scan is incomplete.')
  const looks = [s.center!, s.left!, s.right!, s.up!, s.down!]
  const xs = looks.map((l) => med(l, gazeX)), ys = looks.map((l) => med(l, gazeY))
  const screen = { x0: Math.min(...xs) - PAD, x1: Math.max(...xs) + PAD, y0: Math.min(...ys) - PAD, y1: Math.max(...ys) + PAD }
  const open = med(looks.flat(), (f) => f.blink), shut = med(s.closed!, (f) => f.blink)
  let notes: Profile['notes'] = null
  if (s.notes && s.notes.length >= MIN_SAMPLES) {
    const x = med(s.notes, gazeX), y = med(s.notes, gazeY), b = med(s.notes, (f) => f.blink)
    // Looking down can look like closed eyes. If the two are too close, do not guess drowsiness there.
    notes = { x0: x - 13, x1: x + 13, y0: y - 10, y1: y + 10, blinkAt: shut - b >= 0.15 ? b + (shut - b) * 0.6 : null }
  }
  const jaw0 = med(s.center!, (f) => f.jaw)
  const jawAt = s.yawn && s.yawn.length >= MIN_SAMPLES ? jaw0 + (med(s.yawn, (f) => f.jaw) - jaw0) * 0.65 : null
  const all = looks.flat(), n = all[0].sig.length
  const sig = Array.from({ length: n }, (_, i) => median(all.map((f) => f.sig[i])))
  const spread = all.map((f) => sigDistance(f.sig, sig))
  return { version: 1, createdAt: now, screen, notes, blinkAt: open + (shut - open) * 0.6, jawAt, sig, sigTol: Math.max(0.12, quantile(spread, 0.95) * 1.8) }
}

// Face proportions only choose between two visible faces. This is not identity verification.
export const sigDistance = (a: number[], b: number[]) => mean(a.map((x, i) => Math.abs(x - b[i]) / Math.max(0.1, b[i])))

export function pickFace(faces: Face[], p: Profile, last: { cx: number; cy: number } | null): Face | null {
  if (faces.length < 2) return faces[0] ?? null
  const cost = (f: Face) => sigDistance(f.sig, p.sig) + (last ? Math.hypot(f.cx - last.cx, f.cy - last.cy) * 0.5 : 0)
  return [...faces].sort((a, b) => cost(a) - cost(b))[0]
}
