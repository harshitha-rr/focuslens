// Everything lives in this browser. There is no server.
import type { Profile, Session } from '../core/types'
let opened: Promise<IDBDatabase> | null = null
function open(): Promise<IDBDatabase> {
  return (opened ??= new Promise((ok, no) => {
    const r = indexedDB.open('focuslens', 1)
    r.onupgradeneeded = () => { r.result.createObjectStore('sessions', { keyPath: 'id' }); r.result.createObjectStore('kv') }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => { opened = null; no(r.error) }
  }))
}
async function run<T>(store: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = (await open()).transaction(store, mode), req = f(tx.objectStore(store))
  return new Promise((ok, no) => { tx.oncomplete = () => ok(req.result); tx.onerror = tx.onabort = () => no(tx.error ?? req.error) })
}
export const getSessions = async () => ((await run('sessions', 'readonly', (s) => s.getAll())) as Session[]).sort((a, b) => b.start - a.start)
export const putSession = (x: Session) => run('sessions', 'readwrite', (s) => s.put(x))
export const deleteSession = (id: string) => run('sessions', 'readwrite', (s) => s.delete(id))
export const getProfile = async () => ((await run('kv', 'readonly', (s) => s.get('profile'))) as Profile | undefined) ?? null
export const putProfile = (p: Profile) => run('kv', 'readwrite', (s) => s.put(p, 'profile'))
export async function wipe() { await run('sessions', 'readwrite', (s) => s.clear()); await run('kv', 'readwrite', (s) => s.clear()) }

const num = (x: unknown) => typeof x === 'number' && Number.isFinite(x)
export function validSession(x: any): x is Session {
  return !!x && x.version === 1 && typeof x.id === 'string' && x.id.length < 100 && typeof x.subject === 'string' && ['easy', 'medium', 'hard'].includes(x.difficulty)
    && num(x.start) && num(x.end) && x.end >= x.start && x.end - x.start < 48 * 3600000 && Number.isInteger(x.startHour) && x.startHour >= 0 && x.startHour < 24
    && ['buckets', 'events', 'checkins', 'feats', 'breaks'].every((k) => Array.isArray(x[k]))
    && x.buckets.every((b: any) => num(b?.t) && ['screen', 'notes', 'away', 'drowsy', 'absent'].every((k) => num(b.ms?.[k]) && b.ms[k] >= 0))
    && x.events.every((e: any) => num(e?.t) && num(e.ms) && typeof e.type === 'string')
    && x.breaks.every((b: any) => num(b?.start) && num(b.end))
    && x.checkins.every((c: any) => num(c?.t) && (c.guess === null || num(c.guess)) && [true, false, null].includes(c.answer) && (c.x === null || okX(c.x)))
    && x.feats.every((f: any) => num(f?.t) && okX(f.x))
}
const okX = (x: any) => !!x && ['off', 'perclos', 'blinks', 'gaze', 'head', 'yawns', 'minutes'].every((k) => num(x[k]))
