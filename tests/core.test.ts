import { describe, expect, it } from 'vitest'
import type { Face, FocusEvent, Profile, Segment, Session } from '../src/core/types'
import { Engine, classify } from '../src/core/engine'
import { buildProfile, checkStep, pickFace, type Samples } from '../src/core/scan'
import { FeatureWindow } from '../src/core/features'
import { PRIOR_W, ZANESCO, evaluate, fit, predict, rowsFrom } from '../src/core/model'
import { BUCKET, CHECK, Recorder, emptyMs } from '../src/core/session'
import { attentionSpan, slotOf, stretches, summary, verdict } from '../src/core/insights'
import { diffInterval, kmMedian, quantile, rng } from '../src/core/stats'
import { demoSessions } from '../src/core/demo'

const face = (o: Partial<Face> = {}): Face => ({ yaw: 0, pitch: 0, eyeX: 0, eyeY: 0, blink: 0.1, jaw: 0.05, sig: [0.4, 0.6, 1.7, 0.4, 1], cx: 0.5, cy: 0.5, ...o })
const many = (o: Partial<Face> = {}) => Array.from({ length: 20 }, () => face(o))
const samples = (): Samples => ({ center: many(), left: many({ yaw: -15 }), right: many({ yaw: 15 }), up: many({ pitch: 8 }), down: many({ pitch: -8, blink: 0.2 }), closed: many({ blink: 0.8 }), notes: many({ pitch: -30, blink: 0.45 }), yawn: many({ jaw: 0.8 }) })
const profile = (): Profile => buildProfile(samples(), 1)
function run(parts: [number, Partial<Face> | null][], fps = 10) {
  const segs: Segment[] = [], ev: FocusEvent[] = [], e = new Engine(profile(), (s) => segs.push(s), (x) => ev.push(x))
  let t = 1_000_000
  for (const [sec, o] of parts) for (let i = 0; i < sec * fps; i++) { e.push({ t, faces: o ? [face(o)] : [] }); t += 1000 / fps }
  e.reset()
  const ms = emptyMs(); for (const s of segs) ms[s.state] += s.end - s.start
  return { segs, ev, ms, e }
}

describe('face scan', () => {
  it('maps screen, notes, away, closed', () => {
    const p = profile()
    expect(classify(face(), p).state).toBe('screen')
    expect(classify(face({ yaw: 18 }), p).state).toBe('screen')
    expect(classify(face({ yaw: 45 }), p).state).toBe('away')
    expect(classify(face({ pitch: -30, blink: 0.45 }), p).state).toBe('notes')
    expect(classify(face({ blink: 0.8 }), p).state).toBe('drowsy')
    expect(classify(null, p).state).toBe('absent')
  })
  it('does not guess drowsiness at notes when eyes look closed there', () => {
    const p = buildProfile({ ...samples(), notes: many({ pitch: -30, blink: 0.75 }) }, 1)
    expect(p.notes!.blinkAt).toBeNull()
    expect(classify(face({ pitch: -30, blink: 0.8 }), p).state).toBe('notes')
  })
  it('works without optional steps', () => { const s = samples(); delete s.notes; delete s.yawn; const p = buildProfile(s, 1); expect(p.notes).toBeNull(); expect(p.jawAt).toBeNull() })
  it('rejects bad scans', () => {
    expect(checkStep('center', [], {})).toMatch(/could not see/)
    expect(checkStep('closed', many(), samples())).toMatch(/eyes were closed/)
    expect(checkStep('yawn', many(), samples())).toMatch(/mouth/)
    expect(checkStep('right', many({ yaw: -15 }), samples())).toMatch(/same side/)
    expect(() => buildProfile({}, 1)).toThrow()
  })
  it('follows the scanned person when two faces are visible', () => {
    const other = face({ sig: [0.6, 0.9, 2.3, 0.6, 1.5], cx: 0.5 }), me = face({ cx: 0.8 })
    expect(pickFace([other, me], profile(), null)).toBe(me)
  })
})

describe('engine', () => {
  it('forgives a short glance', () => { const r = run([[20, {}], [6, { yaw: 60 }], [20, {}]]); expect(r.ms.away).toBe(0); expect(r.ev).toHaveLength(0) })
  it('counts a long look away from its beginning', () => { const r = run([[20, {}], [15, { yaw: 60 }], [20, {}]]); expect(r.ms.away).toBeGreaterThan(14000); expect(r.ev[0].type).toBe('away') })
  it('ignores blinks but not long closure', () => { expect(run([[10, {}], [0.3, { blink: 0.9 }], [10, {}]]).ms.drowsy).toBe(0); expect(run([[10, {}], [4, { blink: 0.9 }], [10, {}]]).ms.drowsy).toBeGreaterThan(3500) })
  it('counts an empty chair', () => expect(run([[10, {}], [8, null], [10, {}]]).ms.absent).toBeGreaterThan(7500))
  it('detects one yawn per yawn, not talking', () => {
    expect(run([[5, {}], [3, { jaw: 0.8 }], [5, {}]]).ev.filter((e) => e.type === 'yawn')).toHaveLength(1)
    expect(run([[5, {}], [0.4, { jaw: 0.8 }], [0.4, {}], [0.4, { jaw: 0.8 }], [5, {}]]).ev).toHaveLength(0)
  })
  it('never overlaps segments or loses time', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const r = rng(seed), kinds = [{}, { yaw: 60 }, { blink: 0.9 }, null, { pitch: -30, blink: 0.45 }]
      const parts = Array.from({ length: 25 }, () => [0.1 + Math.floor(r() * 150) / 10, kinds[Math.floor(r() * 5)]] as [number, any])
      const { segs } = run(parts)
      for (let i = 1; i < segs.length; i++) expect(segs[i].start).toBe(segs[i - 1].end)
      const n = parts.reduce((s, [sec]) => s + Math.ceil(sec * 10 - 1e-9), 0)
      expect(segs.reduce((s, x) => s + x.end - x.start, 0)).toBeGreaterThan((n - 3) * 100)
    }
  })
  it('treats a frozen camera as untracked, not focused', () => {
    const segs: Segment[] = [], e = new Engine(profile(), (s) => segs.push(s), () => {})
    for (let i = 0; i < 100; i++) e.push({ t: 1e6 + i * 100, faces: [face()] })
    for (let i = 0; i < 100; i++) e.push({ t: 1e6 + 600000 + i * 100, faces: [face()] })
    e.reset()
    expect(segs.reduce((s, x) => s + x.end - x.start, 0)).toBeLessThan(20001)
  })
})

describe('features', () => {
  it('needs enough data, then measures closure, blinks and gaze', () => {
    const w = new FeatureWindow()
    expect(w.get(0, 0)).toBeNull()
    for (let i = 0; i < 600; i++) { const shut = i % 50 < 2; w.add({ t: i * 100, face: face(), state: shut ? 'drowsy' : 'screen', shut, x: i % 2 ? 3 : -3, y: 0 }) }
    const x = w.get(59900, 45)!
    expect(x.perclos).toBeCloseTo(0.04, 2); expect(x.blinks).toBeGreaterThan(10); expect(x.blinks).toBeLessThan(14)
    expect(x.off).toBe(0); expect(x.gaze).toBeGreaterThan(1); expect(x.minutes).toBe(30)
  })
})

describe('personal model', () => {
  const neutral = { off: 0.1, perclos: 0.08, blinks: 15, gaze: 4, head: 0.5, yawns: 0, minutes: 0 }
  it('starts at the published curve', () => {
    expect(predict(PRIOR_W, neutral)).toBeCloseTo(1 / (1 + Math.exp(-ZANESCO.start)), 6)
    const p20 = predict(PRIOR_W, { ...neutral, minutes: 20 }); expect(Math.log(p20 / (1 - p20))).toBeCloseTo(1.225 - 1.2, 6)
  })
  it('returns the prior with no data', () => fit([]).forEach((w, i) => expect(w).toBeCloseTo(PRIOR_W[i], 6)))
  it('learns a signal that matters for this person', () => {
    const r = rng(3), rows = Array.from({ length: 300 }, () => { const gaze = 2 + r() * 8; return { x: { ...neutral, gaze }, y: r() < (gaze < 5 ? 0.95 : 0.1) ? 1 : 0 } })
    const w = fit(rows); expect(w[4]).toBeLessThan(-1); expect(predict(w, { ...neutral, gaze: 2 })).toBeGreaterThan(predict(w, { ...neutral, gaze: 9 }) + 0.4)
  })
  const ses = (signal: boolean, seed: number): Session[] => { const r = rng(seed); return Array.from({ length: 12 }, (_, k) => ({ ...demoSessions(1e12)[0], id: 's' + k, checkins: Array.from({ length: 8 }, () => { const y = r() < 0.6, perclos = signal ? (y ? 0.04 : 0.22) + r() * 0.06 : r() * 0.3; return { t: 0, guess: 0.95, answer: y, x: { ...neutral, perclos, gaze: 2 + r() * 5, off: r() * 0.2 } } }) })) }
  it('switches on only when it beats the simple rule on unseen sessions', () => { const e = evaluate(ses(true, 1)); expect(e.active).toBe(true); expect(e.personal).toBeGreaterThan(0.85) })
  it('rarely switches on for pure noise', () => { let on = 0; for (let s = 1; s <= 40; s++) if (evaluate(ses(false, s)).active) on++; expect(on).toBeLessThanOrEqual(8) })
  it('stays off with too few answers', () => expect(evaluate(ses(true, 1).slice(0, 2)).active).toBe(false))
  it('ignores skipped check-ins', () => { const s = ses(true, 1)[0]; s.checkins.push({ t: 0, guess: 1, answer: null, x: neutral }); expect(rowsFrom([s])).toHaveLength(8) })
})

describe('session recorder', () => {
  const start = 1_700_000_000_000
  const drive = (r: Recorder, from: number, sec: number, o: Partial<Face> | null = {}) => { let asked = 0; for (let i = 0; i < sec * 10; i++) { const t = from + i * 100; r.frame({ t, faces: o ? [face(o)] : [] }); if (i % 10 === 0 && r.tick(t)) asked++ } return asked }
  it('asks, freezes its guess, and records the answer', () => {
    const r = new Recorder(profile(), 'x', 'easy', start, () => 0)
    expect(drive(r, start, 362)).toBe(1)
    const g = r.pending!.guess; drive(r, start + 362000, 20, { yaw: 60 }); r.answer(true, start + 382000)
    expect(r.s.checkins[0]).toMatchObject({ answer: true, guess: g })
  })
  it('expires an ignored check-in without guessing the answer', () => { const r = new Recorder(profile(), 'x', 'easy', start, () => 0); drive(r, start, 362 + CHECK.expire / 1000); expect(r.pending).toBeNull(); expect(r.s.checkins[0].answer).toBeNull() })
  it('does not count breaks', () => {
    const r = new Recorder(profile(), 'x', 'easy', start); drive(r, start, 60); r.pause(start + 60000); drive(r, start + 60000, 60, null); r.resume(start + 120000); drive(r, start + 120000, 60)
    const s = r.finish(start + 180000), m = summary(s)
    expect(m.ms.absent).toBe(0); expect(m.study).toBe(120000); expect(m.tracked).toBeGreaterThan(118000); expect(m.tracked).toBeLessThanOrEqual(120000)
  })
  it('bucket totals never exceed the bucket', () => { const r = new Recorder(profile(), 'x', 'easy', start); drive(r, start, 45); drive(r, start + 45000, 14, { yaw: 60 }); drive(r, start + 59000, 45); for (const b of r.finish(start + 104000).buckets) expect(Object.values(b.ms).reduce((a, x) => a + x, 0)).toBeLessThanOrEqual(BUCKET + 1) })
  it('keeps the start time slot when finishing on a break', () => { const r = new Recorder(profile(), 'x', 'easy', start); drive(r, start, 30); r.pause(start + 30000); const s = r.finish(start + 40000); expect(s.breaks[0].end).toBe(start + 40000) })
})

describe('insights', () => {
  const mk = (id: string, hour: number, on: number, difficulty: any = 'medium', mins = 20, wob = 0): Session => ({ id, version: 1, subject: '', difficulty, start: 0, end: mins * 60000, startHour: hour, done: true, events: [], checkins: [], feats: [], breaks: [], buckets: Array.from({ length: mins * 6 }, (_, i) => ({ t: i * BUCKET, ms: { ...emptyMs(), screen: (on + wob) * BUCKET, away: (1 - on - wob) * BUCKET } })) })
  const set = (h: number, on: number, d: any = 'medium', n = 6) => Array.from({ length: n }, (_, i) => mk(h + '-' + d + i, h, on, d, 20, (i - 2.5) * 0.01))
  it('splits the day', () => { expect([5, 11, 12, 17, 18, 23, 0, 4].map(slotOf)).toEqual(['morning', 'morning', 'afternoon', 'afternoon', 'night', 'night', 'night', 'night']) })
  it('refuses to conclude too early', () => expect(verdict([...set(9, 0.9, 'medium', 4), ...set(21, 0.4, 'medium', 6)]).kind).toBe('wait'))
  it('finds a clear best time', () => expect(verdict([...set(9, 0.9), ...set(21, 0.6)])).toMatchObject({ kind: 'best', best: 'morning', warn: null }))
  it('says too close to call', () => expect(verdict([...set(9, 0.8), ...set(21, 0.799)]).kind).toBe('close'))
  it('warns when difficulty could explain it', () => { const v = verdict([...set(9, 0.9, 'easy'), ...set(21, 0.6, 'hard')]); expect(v.kind === 'best' && v.warn).toMatch(/different difficulty/) })
  it('ignores short sessions', () => expect(verdict([...set(9, 0.9), ...set(21, 0.4).map((s) => ({ ...s, buckets: s.buckets.slice(0, 10), end: 100000 }))]).kind).toBe('wait'))
  it('measures a stretch until the drop', () => {
    const s = mk('a', 9, 1, 'medium', 40); s.buckets.forEach((b, i) => { if (i >= 120) b.ms = { ...emptyMs(), away: BUCKET } })
    const r = stretches(s); expect(r).toHaveLength(1); expect(r[0].dropped).toBe(true); expect(r[0].ms).toBe(120 * BUCKET)
  })
  it('treats your own stop as "at least this long"', () => expect(stretches(mk('a', 9, 1))[0].dropped).toBe(false))
  it('a break splits stretches without counting as a drop', () => { const s = mk('a', 9, 1, 'medium', 30); s.breaks = [{ start: 600000, end: 900000 }]; s.buckets = s.buckets.filter((b) => b.t < 600000 || b.t >= 900000); expect(stretches(s).map((x) => x.dropped)).toEqual([false, false]) })
  it('does not name a span without enough drops', () => expect(attentionSpan(set(9, 1)).median).toBeNull())
  it('keeps demo data valid', () => { const d = demoSessions(1.8e12); expect(d).toHaveLength(21); expect(d.every((s) => summary(s).usable)).toBe(true); expect(attentionSpan(d).n).toBeGreaterThan(20) })
})

describe('stats', () => {
  it('Kaplan-Meier matches a hand example', () => { expect(kmMedian([1, 2, 3, 4].map((ms) => ({ ms, dropped: true })))).toBe(2); expect(kmMedian([{ ms: 5, dropped: false }, { ms: 6, dropped: false }])).toBeNull(); expect(kmMedian([{ ms: 1, dropped: false }, { ms: 2, dropped: true }, { ms: 3, dropped: true }])).toBe(2) })
  it('quantiles and intervals', () => { expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5); const [lo, hi] = diffInterval([5, 6, 7], [1, 2, 3]); expect(lo).toBeGreaterThan(0); expect(hi).toBeLessThan(7) })
})
