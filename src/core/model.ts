// Personal focus model: a logistic regression that starts from published research
// and is pulled toward your own check-in answers as they come in.
import type { Features, Session } from './types'
import { clamp, mean } from './stats'

export const KEYS = ['off', 'perclos', 'blinks', 'gaze', 'head', 'yawns', 'minutes'] as const
type Row = { x: Features; y: number; session: string; guess: number }
type Term = { mean: number; sd: number }

// Zanesco et al. 2024: log-odds of mind-wandering = -1.225 + 0.060 per minute on task
// (meta-analysis, probes answered yes/no). Signs are flipped because we predict focus.
export const ZANESCO = { start: 1.225, perMinute: -0.06 }
const CENTER: Features = { off: 0.1, perclos: 0.08, blinks: 15, gaze: 4, head: 0.5, yawns: 0, minutes: 0 }
const SCALE: Features = { off: 0.2, perclos: 0.08, blinks: 8, gaze: 2, head: 0.4, yawns: 1, minutes: 1 }
// Research agrees on the direction of these signals but not their size, so these sizes
// are cautious guesses with wide uncertainty. Head movement has no assumed direction.
const PRIOR: Term[] = [
  { mean: ZANESCO.start, sd: 1 },
  { mean: -0.5, sd: 0.6 }, { mean: -0.3, sd: 0.5 }, { mean: -0.1, sd: 0.4 }, { mean: -0.1, sd: 0.4 },
  { mean: 0, sd: 0.4 }, { mean: -0.1, sd: 0.4 }, { mean: ZANESCO.perMinute, sd: 0.03 },
]
const vec = (x: Features) => [1, ...KEYS.map((k) => clamp((x[k] - CENTER[k]) / SCALE[k], -4, k === 'minutes' ? 30 : 4))]
const sig = (z: number) => 1 / (1 + Math.exp(-clamp(z, -30, 30)))
export const PRIOR_W = PRIOR.map((p) => p.mean)
export const predict = (w: number[], x: Features) => sig(vec(x).reduce((s, v, i) => s + v * w[i], 0))

// Finds the weights that best balance the prior and the data (Newton's method)
export function fit(rows: { x: Features; y: number }[]): number[] {
  const X = rows.map((r) => vec(r.x)), n = PRIOR.length
  const loss = (w: number[]) => X.reduce((s, x, i) => { const z = x.reduce((a, v, j) => a + v * w[j], 0); return s + Math.log1p(Math.exp(clamp(rows[i].y ? -z : z, -30, 30))) }, PRIOR.reduce((s, p, j) => s + (w[j] - p.mean) ** 2 / (2 * p.sd ** 2), 0))
  let w = [...PRIOR_W]
  for (let it = 0; it < 60; it++) {
    const g = PRIOR.map((p, j) => (w[j] - p.mean) / p.sd ** 2)
    const H = PRIOR.map((p, j) => PRIOR.map((_, k) => (j === k ? 1 / p.sd ** 2 : 0)))
    X.forEach((x, i) => {
      const q = sig(x.reduce((s, v, j) => s + v * w[j], 0)), d = q - rows[i].y
      for (let j = 0; j < n; j++) { g[j] += d * x[j]; for (let k = 0; k < n; k++) H[j][k] += q * (1 - q) * x[j] * x[k] }
    })
    const step = solve(H, g)
    let a = 1, next = w
    const now = loss(w)
    for (; a > 1e-4; a /= 2) { next = w.map((v, j) => v - a * step[j]); if (loss(next) <= now) break }
    const size = Math.max(...next.map((v, j) => Math.abs(v - w[j])))
    w = next
    if (size < 1e-7) break
  }
  return w
}
function solve(A: number[][], b: number[]) {
  const M = A.map((r, i) => [...r, b[i]]), n = b.length
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k] }
  }
  const x = Array(n).fill(0)
  for (let r = n - 1; r >= 0; r--) x[r] = (M[r][n] - M[r].slice(r + 1, n).reduce((s, v, k) => s + v * x[r + 1 + k], 0)) / M[r][r]
  return x
}

export const NEED = { answers: 30, each: 8, sessions: 4 }
export interface Evaluation {
  answers: number; yes: number; no: number; sessions: number; ready: boolean
  rule: number; personal: number          // balanced accuracy on sessions the model never saw
  brierBase: number; brierPersonal: number // probability error, lower is better
  active: boolean; weights: number[]
}
export function rowsFrom(ss: Session[]): Row[] {
  return ss.flatMap((s) => s.checkins.filter((c) => c.answer !== null && c.x && c.guess !== null).map((c) => ({ x: c.x!, y: c.answer ? 1 : 0, session: s.id, guess: c.guess! })))
}
export function balanced(pred: boolean[], y: number[]) {
  const rate = (v: number) => { const i = y.map((_, k) => k).filter((k) => y[k] === v); return i.length ? i.filter((k) => Number(pred[k]) === v).length / i.length : 0 }
  return (rate(1) + rate(0)) / 2
}
export function evaluate(ss: Session[]): Evaluation {
  const rows = rowsFrom(ss), y = rows.map((r) => r.y)
  const yes = y.filter(Boolean).length, no = y.length - yes
  const ids = [...new Set(rows.map((r) => r.session))]
  const ready = rows.length >= NEED.answers && yes >= NEED.each && no >= NEED.each && ids.length >= NEED.sessions
  const out: Evaluation = { answers: rows.length, yes, no, sessions: ids.length, ready, rule: 0, personal: 0, brierBase: 0, brierPersonal: 0, active: false, weights: PRIOR_W }
  if (!rows.length) return out
  const rule = rows.map((r) => r.guess >= 0.6)
  out.rule = balanced(rule, y)
  if (!ready) return out
  // Leave one whole session out each time, so neighbouring minutes never leak into training
  const p = Array(rows.length).fill(0), base = Array(rows.length).fill(0)
  for (const id of ids) {
    const train = rows.filter((r) => r.session !== id), w = fit(train), b = mean(train.map((r) => r.y))
    rows.forEach((r, i) => { if (r.session === id) { p[i] = predict(w, r.x); base[i] = b } })
  }
  // Cut at the base rate so a mostly-focused person still gets a useful split
  out.personal = balanced(p.map((v, i) => v >= base[i]), y)
  out.brierPersonal = mean(p.map((v, i) => (v - y[i]) ** 2))
  out.brierBase = mean(base.map((v, i) => (v - y[i]) ** 2))
  out.weights = fit(rows)
  out.active = out.brierPersonal < out.brierBase && out.personal > Math.max(0.55, out.rule)
  return out
}
