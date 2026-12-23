import type { Difficulty, Session, Slot } from './types'
import { diffInterval, kmMedian, mean } from './stats'
import { BUCKET, emptyMs } from './session'
import { predict, type Evaluation } from './model'

export const SLOTS: Slot[] = ['morning', 'afternoon', 'night']
export const SLOT_HOURS: Record<Slot, string> = { morning: '5am to noon', afternoon: 'noon to 6pm', night: '6pm to 5am' }
export const slotOf = (h: number): Slot => (h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 18 ? 'afternoon' : 'night')
export const MIN_SESSIONS = 5
const ROLL = 18        // three minutes of buckets
const DROP = 0.6

export function summary(s: Session, model?: Evaluation) {
  const ms = emptyMs()
  for (const b of s.buckets) for (const k in ms) ms[k as keyof typeof ms] += b.ms[k as keyof typeof ms]
  const tracked = Object.values(ms).reduce((a, b) => a + b, 0)
  const onBreak = s.breaks.reduce((a, b) => a + b.end - b.start, 0)
  const study = Math.max(1, s.end - s.start - onBreak)
  const camera = tracked ? (ms.screen + ms.notes) / tracked : 0
  const score = model?.active && s.feats.length ? mean(s.feats.map((f) => predict(model.weights, f.x))) : camera
  return { ms, tracked, study, coverage: Math.min(1, tracked / study), camera, score, yawns: s.events.filter((e) => e.type === 'yawn').length, usable: tracked >= 10 * 60000 && tracked / study >= 0.7 }
}

// How long focus lasts before a sustained drop (three minutes under 60% on task)
export function stretches(s: Session): { ms: number; dropped: boolean; start: number }[] {
  const out: { ms: number; dropped: boolean; start: number }[] = []
  const map = new Map(s.buckets.map((b) => [b.t, b]))
  let run: { t: number; on: number }[] = [], waiting = false
  const total = (b: { ms: Record<string, number> }) => Object.values(b.ms).reduce((a, x) => a + x, 0)
  const close = (dropped: boolean, end: number) => { if (run.length && !waiting && end - run[0].t >= 60000) out.push({ ms: end - run[0].t, dropped, start: run[0].t }) ; run = [] }
  for (let t = s.start; t < s.end; t += BUCKET) {
    const b = map.get(t), onBreak = s.breaks.some((k) => t < k.end && t + BUCKET > k.start)
    if (onBreak || !b || total(b) < BUCKET * 0.4) {
      if (run.length) close(false, run[run.length - 1].t + BUCKET)
      waiting = false; continue
    }
    run.push({ t, on: (b.ms.screen + b.ms.notes) / total(b) })
    if (run.length < ROLL) continue
    const avg = mean(run.slice(-ROLL).map((r) => r.on))
    if (!waiting && avg < DROP) {
      // The drop began at the first mostly off-task bucket in this window
      const w = run.slice(-ROLL), first = w.findIndex((r) => r.on < 0.5)
      close(true, w[Math.max(0, first)].t); waiting = true
    } else if (waiting && avg >= 0.75) { run = run.slice(-ROLL); waiting = false }
  }
  if (run.length) close(false, run[run.length - 1].t + BUCKET)
  return out
}

export function attentionSpan(ss: Session[]) {
  const all = ss.flatMap(stretches), drops = all.filter((x) => x.dropped).length
  return { n: all.length, drops, median: all.length >= 5 && drops >= 3 ? kmMedian(all) : null, longest: Math.max(0, ...all.map((x) => x.ms)) }
}

export interface SlotStat { slot: Slot; n: number; score: number; scores: number[]; minutes: number; span: ReturnType<typeof attentionSpan>; selfFocus: number | null; answers: number }
export type Verdict =
  | { kind: 'wait'; needed: { slot: Slot; more: number }[] }
  | { kind: 'close'; best: Slot; next: Slot; diff: number; lo: number; hi: number }
  | { kind: 'best'; best: Slot; next: Slot; diff: number; lo: number; hi: number; warn: string | null }

export function bySlot(ss: Session[], model?: Evaluation): SlotStat[] {
  return SLOTS.map((slot) => {
    const mine = ss.filter((s) => slotOf(s.startHour) === slot && summary(s).usable)
    const scores = mine.map((s) => summary(s, model).score)
    const ans = mine.flatMap((s) => s.checkins).filter((c) => c.answer !== null)
    return { slot, n: mine.length, score: mean(scores), scores, minutes: mine.reduce((a, s) => a + summary(s).tracked, 0) / 60000, span: attentionSpan(mine), selfFocus: ans.length ? ans.filter((c) => c.answer).length / ans.length : null, answers: ans.length }
  })
}

export function verdict(ss: Session[], model?: Evaluation): Verdict {
  const st = bySlot(ss, model), ok = st.filter((x) => x.n >= MIN_SESSIONS).sort((a, b) => b.score - a.score)
  if (ok.length < 2) return { kind: 'wait', needed: st.filter((x) => x.n < MIN_SESSIONS).map((x) => ({ slot: x.slot, more: MIN_SESSIONS - x.n })) }
  const [a, b] = ok, [lo, hi] = diffInterval(a.scores, b.scores), diff = a.score - b.score
  const base = { best: a.slot, next: b.slot, diff, lo, hi }
  if (lo <= 0) return { kind: 'close', ...base }
  return { kind: 'best', ...base, warn: difficultyWarning(ss, a.slot, b.slot, model) }
}

// Is the gap still there when comparing only sessions of equal difficulty?
function difficultyWarning(ss: Session[], a: Slot, b: Slot, model?: Evaluation): string | null {
  const get = (slot: Slot, d: Difficulty) => ss.filter((s) => slotOf(s.startHour) === slot && s.difficulty === d && summary(s).usable).map((s) => summary(s, model).score)
  const shared = (['easy', 'medium', 'hard'] as Difficulty[]).filter((d) => get(a, d).length >= 2 && get(b, d).length >= 2)
  if (!shared.length) return 'You studied different difficulty levels at these times, so the work itself may explain the gap.'
  const adj = mean(shared.map((d) => mean(get(a, d)) - mean(get(b, d))))
  return adj <= 0 ? 'The gap disappears when comparing work of the same difficulty, so time of day may not be the reason.' : null
}

// On-task share for each 5-minute block since the start of a stretch of study
export function decay(ss: Session[]) {
  const blocks: { on: number; total: number; n: Set<string> }[] = []
  for (const s of ss) for (const b of s.buckets) {
    const brk = [...s.breaks].reverse().find((k) => k.end <= b.t), t0 = brk ? brk.end : s.start
    const i = Math.floor((b.t - t0) / 300000)
    if (i < 0 || i >= 18) continue
    const x = (blocks[i] ??= { on: 0, total: 0, n: new Set() })
    x.on += b.ms.screen + b.ms.notes; x.total += Object.values(b.ms).reduce((p, q) => p + q, 0); x.n.add(s.id)
  }
  return Array.from(blocks, (b, i) => ({ minute: i * 5, n: b?.n.size ?? 0, value: b?.total ? b.on / b.total : 0 })).filter((b) => b.n >= 3)
}
