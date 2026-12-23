export const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0)
export const median = (a: number[]) => quantile(a, 0.5)
export function quantile(a: number[], q: number) {
  if (!a.length) return 0
  const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * q, lo = Math.floor(i)
  return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo)
}
export const sd = (a: number[]) => { const m = mean(a); return a.length > 1 ? Math.sqrt(mean(a.map((x) => (x - m) ** 2))) : 0 }
export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
// Small seeded random generator so results are repeatable in tests
export function rng(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
// 95% bootstrap interval for mean(a) - mean(b)
export function diffInterval(a: number[], b: number[], seed = 1, n = 2000): [number, number] {
  const r = rng(seed), pick = (x: number[]) => mean(x.map(() => x[Math.floor(r() * x.length)]))
  const d = Array.from({ length: n }, () => pick(a) - pick(b))
  return [quantile(d, 0.025), quantile(d, 0.975)]
}
// Kaplan-Meier median. Stretches you ended yourself count as "at least this long".
export function kmMedian(xs: { ms: number; dropped: boolean }[]): number | null {
  const s = [...xs].sort((a, b) => a.ms - b.ms || Number(b.dropped) - Number(a.dropped))
  let alive = 1
  for (let i = 0; i < s.length; i++) if (s[i].dropped) { alive *= 1 - 1 / (s.length - i); if (alive <= 0.5 + 1e-9) return s[i].ms }
  return null
}
