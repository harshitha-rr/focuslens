// What one camera frame boils down to. No pixels ever leave the worker.
export interface Face {
  yaw: number; pitch: number   // head angle in degrees
  eyeX: number; eyeY: number   // eye direction, roughly -1 to 1
  blink: number; jaw: number   // 0 = open eyes / closed mouth, 1 = closed eyes / open mouth
  sig: number[]                // face proportions used to follow the right person
  cx: number; cy: number       // where the face is in frame, 0 to 1
}
export interface Frame { t: number; faces: Face[] }

export type State = 'screen' | 'notes' | 'away' | 'drowsy' | 'absent'
export const STATES: State[] = ['screen', 'notes', 'away', 'drowsy', 'absent']
export interface Segment { start: number; end: number; state: State }

export interface Box { x0: number; x1: number; y0: number; y1: number }
export interface Profile {
  version: 1; createdAt: number
  screen: Box
  notes: (Box & { blinkAt: number | null }) | null // blinkAt null = eyes look closed when reading notes
  blinkAt: number; jawAt: number | null
  sig: number[]; sigTol: number
}

export type Difficulty = 'easy' | 'medium' | 'hard'
export type Slot = 'morning' | 'afternoon' | 'night'
export interface Bucket { t: number; ms: Record<State, number> }
export interface FocusEvent { t: number; type: 'yawn' | 'drowsy' | 'away' | 'absent'; ms: number }
// Signals summarised over the last minute. See features.ts.
export interface Features { off: number; perclos: number; blinks: number; gaze: number; head: number; yawns: number; minutes: number }
export interface CheckIn { t: number; guess: number | null; answer: boolean | null; x: Features | null }
export interface Session {
  id: string; version: 1; subject: string; difficulty: Difficulty
  start: number; end: number; startHour: number; done: boolean
  buckets: Bucket[]; events: FocusEvent[]; checkins: CheckIn[]
  feats: { t: number; x: Features }[]
  breaks: { start: number; end: number }[]
}
