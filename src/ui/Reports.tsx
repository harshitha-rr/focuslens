import type { Session } from '../core/types'
import { MIN_SESSIONS, SLOT_HOURS, attentionSpan, bySlot, decay, stretches, summary, verdict } from '../core/insights'
import { NEED, type Evaluation } from '../core/model'
import { RESEARCH } from '../core/research'
import { Bars, Line, Split, Stat, mins, pct, sessionPoints } from './charts'

export function Report({ s, model, onBack, onDelete }: { s: Session; model: Evaluation; onBack: () => void; onDelete?: () => void }) {
  const m = summary(s, model), st = stretches(s), ans = s.checkins.filter((c) => c.answer !== null), pts = sessionPoints(s)
  const agree = ans.filter((c) => c.guess !== null && c.guess >= 0.6 === c.answer).length
  return <><button className="link" onClick={onBack}>Back</button><h1>{s.subject}</h1>
    <p className="muted">{new Date(s.start).toLocaleString([], { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, {s.difficulty}</p>
    {!m.usable && <p className="alert">{m.tracked < 600000 ? 'This session has under 10 tracked minutes, so it is left out of your insights.' : 'The camera missed too much of this session, so it is left out of your insights.'}</p>}
    <div className="stats"><Stat label={model.active ? 'Estimated focus' : 'On task (camera)'} value={m.tracked ? pct(m.score) : 'None'} /><Stat label="Studied" value={mins(m.study)} sub={pct(m.coverage) + ' tracked'} /><Stat label="Longest focused stretch" value={st.length ? mins(Math.max(...st.map((x) => x.ms))) : 'None'} /><Stat label="Yawns" value={m.yawns} /></div>
    {pts.length > 1 && <section className="card"><h2>Minute by minute</h2><Line pts={pts} head="Time" ticks={8} /></section>}
    {m.tracked > 0 && <section className="card"><h2>Where your time went</h2><Split ms={m.ms} /></section>}
    <section className="card"><h2>Check-ins</h2><p>{ans.length ? `You answered ${ans.length} and said you were focused ${ans.filter((c) => c.answer).length} times. The camera agreed with you ${agree} times.` : 'No check-ins were answered.'}</p></section>
    {onDelete && <button className="end" onClick={() => { if (confirm('Delete this session? This cannot be undone.')) onDelete() }}>Delete session</button>}</>
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
export function Insights({ ss, model, demo, onDemo }: { ss: Session[]; model: Evaluation; demo: boolean; onDemo: () => void }) {
  const done = ss.filter((s) => s.done), use = done.filter((s) => summary(s).usable), slots = bySlot(use, model), v = verdict(use, model), span = attentionSpan(use), dec = decay(use)
  if (!use.length) return <section className="card narrow"><h1>No insights yet</h1><p>Finish a session of at least 10 minutes to see your first report. Comparing times of day needs {MIN_SESSIONS} sessions in at least two of them.</p><button onClick={onDemo}>View sample data</button></section>
  const head = v.kind === 'wait' ? 'Still learning your best time' : v.kind === 'close' ? `${cap(v.best)} and ${v.next} are too close to call` : `You focus best in the ${v.best === 'night' ? 'evening and night' : v.best}`
  return <>{demo && <p className="alert">This is made-up sample data. It is not saved and never mixes with yours.</p>}
    <section className="hero"><h1>{head}</h1>
      <p>{v.kind === 'wait' ? `Comparing needs ${MIN_SESSIONS} sessions in at least two times of day. ` + v.needed.map((n) => `${cap(n.slot)} needs ${n.more} more`).join(', ') + '.'
        : v.kind === 'close' ? `The gap is ${Math.round(v.diff * 100)} points, but it could plausibly be anywhere from ${Math.round(v.lo * 100)} to ${Math.round(v.hi * 100)}.`
        : `About ${Math.round(v.diff * 100)} points higher than ${v.next}, plausibly ${Math.round(v.lo * 100)} to ${Math.round(v.hi * 100)}. This is a pattern in your sessions, not proof of a cause.`}</p>
      {v.kind === 'best' && v.warn && <p className="alert">{v.warn}</p>}</section>
    <div className="stats"><Stat label="Attention span" value={span.median ? mins(span.median) : 'Not yet'} sub={span.median ? 'typical time before focus drops' : `${span.n} stretches, ${span.drops} drops so far`} /><Stat label="Longest stretch" value={mins(span.longest)} /><Stat label="Sessions used" value={use.length} sub={done.length - use.length ? `${done.length - use.length} too short or patchy` : undefined} /></div>
    <section className="card"><h2>{model.active ? 'Estimated focus' : 'On task'} by time of day</h2><Bars pts={slots.map((x) => ({ label: cap(x.slot), note: `${SLOT_HOURS[x.slot]}, ${x.n} sessions`, value: x.score, pending: x.n < MIN_SESSIONS ? `${MIN_SESSIONS - x.n} more sessions needed` : undefined }))} />
      <div className="scroll"><table><thead><tr><th>Time</th><th>Attention span</th><th>You said focused</th><th>Tracked</th></tr></thead><tbody>{slots.map((x) => <tr key={x.slot}><td>{cap(x.slot)}</td><td>{x.n >= MIN_SESSIONS && x.span.median ? mins(x.span.median) : 'Not enough data'}</td><td>{x.answers >= 5 ? `${pct(x.selfFocus!)} of ${x.answers}` : 'Not enough data'}</td><td>{mins(x.minutes * 60000)}</td></tr>)}</tbody></table></div></section>
    {dec.length > 1 && <section className="card"><h2>How your focus changes as you study</h2><Line head="Minutes since start or break" ticks={9} pts={dec.map((d) => ({ label: d.minute + ' min', value: d.value, note: `${d.n} sessions` }))} /><p className="muted">Later points only include your longer sessions.</p></section>}
    <ModelCard m={model} /></>
}
function ModelCard({ m }: { m: Evaluation }) {
  return <section className="card"><h2>How accurate is this?</h2>
    {!m.ready ? <><p>The camera sees your face, not your thoughts. Your check-in answers are used to test it.</p><p>It needs {NEED.answers} answers with at least {NEED.each} of each kind, across {NEED.sessions} sessions. You have {m.answers}: {m.yes} focused and {m.no} not, across {m.sessions}.</p></>
      : <><div className="stats"><Stat label="Simple camera rule" value={pct(m.rule)} /><Stat label="Personal model" value={pct(m.personal)} sub="on sessions it had not seen" /><Stat label="Coin flip" value="50%" /></div>
        <p>{m.active ? 'The personal model beat the simple rule, so it is used for your scores.' : 'The personal model did not beat the simple rule, so it stays off and your scores use the camera rule.'}</p><p className="muted">Tested against {m.answers} of your answers. Accuracy counts focused and unfocused answers equally.</p></>}</section>
}
export function Research() {
  return <><h1>The research behind it</h1><p>These studies shaped the design. Each one says how much of it was actually read. None of them tested this app.</p>
    {RESEARCH.map((r) => <section className="card" key={r.url}><h2><a href={r.url} target="_blank" rel="noreferrer">{r.title}</a></h2><p className="muted">{r.by}. {r.access}.</p><p>{r.found}</p><p><b>How it is used:</b> {r.used}</p></section>)}
    <section className="card"><h2>What it cannot do</h2><ul><li>It cannot read your mind. You can look at the screen and daydream.</li><li>Most starting weights are cautious guesses. Only the time-on-task slope and starting point come directly from published numbers.</li><li>The published slope mostly comes from lab tasks under an hour, so the app stops applying it after 30 minutes.</li><li>Glasses, dim light, camera angle, and skin tone can affect face tracking. It has not been tested across a range of people.</li><li>It is not a medical tool and should not be used to grade or monitor anyone else.</li></ul></section></>
}
