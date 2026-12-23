import type { Frame } from '../core/types'

export interface Tracker {
  stream: MediaStream | null
  onFrame: (f: Frame) => void
  onTick: (t: number) => void
  onProblem: (message: string) => void
  stop(): void
}

export function cameraMessage(e: unknown): string {
  const n = e instanceof DOMException ? e.name : ''
  if (n === 'NotAllowedError') return 'Camera access is blocked. Click the camera icon in the address bar, choose Allow, and try again.'
  if (n === 'NotFoundError') return 'No camera was found. Plug one in and try again.'
  if (n === 'NotReadableError') return 'Another app is using your camera. Close it and try again.'
  return e instanceof Error ? e.message : 'The camera could not start.'
}

export async function startTracker(): Promise<Tracker> {
  if (import.meta.env.MODE === 'e2e' && (window as any).__sim) return (window as any).__sim()
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use the camera here. Use Chrome over HTTPS or localhost.')
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, frameRate: { ideal: 15 }, facingMode: 'user' }, audio: false })
  const track = stream.getVideoTracks()[0]
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  let grab: (() => void) | null = null
  const tracker: Tracker = {
    stream, onFrame: () => {}, onTick: () => {}, onProblem: () => {},
    stop() {
      worker.postMessage({ type: 'stop' })
      setTimeout(() => worker.terminate(), 500)
      stream.getTracks().forEach((t) => t.stop())
      if (timer) clearInterval(timer)
    },
  }
  let timer: ReturnType<typeof setInterval> | undefined
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = setTimeout(() => reject(new Error('Face tracking took too long to load. Refresh and try again.')), 45000)
      worker.onerror = (e) => { clearTimeout(fail); reject(new Error(e.message || 'Face tracking could not load.')); tracker.onProblem('Face tracking crashed. End this session and start again.') }
      worker.onmessage = ({ data }) => {
        if (data.type === 'ready') {
          clearTimeout(fail)
          const MSTP = (window as any).MediaStreamTrackProcessor
          if (MSTP) {
            const readable = new MSTP({ track }).readable
            worker.postMessage({ type: 'stream', stream: readable }, [readable])
          } else if (data.inWorker) {
            const copy = track.clone()
            worker.postMessage({ type: 'track', track: copy }, [copy as any])
          } else grab = bitmapGrabber(stream, worker)
          if (grab) timer = setInterval(grab, 200)
          resolve()
        } else if (data.type === 'frame') tracker.onFrame(data.frame)
        else if (data.type === 'tick') { tracker.onTick(data.t); grab?.() }
        else if (data.type === 'ended') tracker.onProblem('The camera stopped. End this session and start again.')
        else if (data.type === 'error') { clearTimeout(fail); reject(new Error(data.message)); tracker.onProblem(data.message) }
        else if (data.type === 'warn') console.warn(data.message)
      }
      track.onended = () => tracker.onProblem('The camera was disconnected. End this session and start again.')
      const base = new URL(import.meta.env.BASE_URL, location.href)
      worker.postMessage({ type: 'init', wasm: new URL('wasm', base).href, model: new URL('models/face_landmarker.task', base).href })
    })
  } catch (e) { tracker.stop(); throw e }
  return tracker
}

// For browsers without MediaStreamTrackProcessor. May pause in hidden tabs, which is recorded as untracked time.
function bitmapGrabber(stream: MediaStream, worker: Worker) {
  const v = document.createElement('video')
  v.muted = true; v.playsInline = true; v.srcObject = stream
  v.play().catch(() => {})
  let busy = false
  return () => {
    if (busy || v.readyState < 2) return
    busy = true
    createImageBitmap(v).then((bitmap) => worker.postMessage({ type: 'bitmap', bitmap }, [bitmap])).catch(() => {}).finally(() => { busy = false })
  }
}
