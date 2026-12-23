// Runs face tracking off the main thread so the page stays smooth and keeps working in a hidden tab.
import './guard'
import { FaceLandmarker, FilesetResolver, type FaceLandmarkerResult } from '@mediapipe/tasks-vision'
import type { Face } from '../core/types'

const FRAME_GAP = 90 // about 10 frames a second, enough to notice most blinks
let marker: FaceLandmarker | null = null
let stopped = false
let lastTs = 0

const dist = (a: any, b: any, ar: number) => Math.hypot((a.x - b.x) * ar, a.y - b.y, (a.z - b.z) * ar)
const DEG = 180 / Math.PI

function toFaces(r: FaceLandmarkerResult, ar: number): Face[] {
  return r.faceLandmarks.map((p, i) => {
    const b: Record<string, number> = {}
    for (const c of r.faceBlendshapes[i]?.categories ?? []) b[c.categoryName] = c.score
    const m = r.facialTransformationMatrixes[i].data // column-major 4x4
    const eye = dist(p[33], p[263], ar)
    const pairs = [[133, 362], [168, 1], [234, 454], [129, 358], [10, 168]]
    return {
      yaw: Math.atan2(m[8], m[10]) * DEG,
      pitch: Math.asin(Math.max(-1, Math.min(1, m[9]))) * -DEG,
      eyeX: ((b.eyeLookOutLeft ?? 0) + (b.eyeLookInRight ?? 0) - (b.eyeLookInLeft ?? 0) - (b.eyeLookOutRight ?? 0)) / 2,
      eyeY: ((b.eyeLookUpLeft ?? 0) + (b.eyeLookUpRight ?? 0) - (b.eyeLookDownLeft ?? 0) - (b.eyeLookDownRight ?? 0)) / 2,
      blink: ((b.eyeBlinkLeft ?? 0) + (b.eyeBlinkRight ?? 0)) / 2,
      jaw: b.jawOpen ?? 0,
      sig: pairs.map(([x, y]) => dist(p[x], p[y], ar) / eye),
      cx: p[1].x, cy: p[1].y,
    }
  })
}

function detect(img: VideoFrame | ImageBitmap, w: number, h: number) {
  if (!marker) return
  // MediaPipe needs timestamps that always go up
  lastTs = Math.max(lastTs + 1, Math.round(performance.now()))
  try {
    const r = marker.detectForVideo(img as any, lastTs)
    postMessage({ type: 'frame', frame: { t: Date.now(), faces: toFaces(r, w / h) } })
  } catch (e) { postMessage({ type: 'warn', message: String(e) }) }
}

async function readStream(stream: ReadableStream<VideoFrame>) {
  const reader = stream.getReader()
  let last = 0
  while (!stopped) {
    const { value, done } = await reader.read()
    if (done) break
    const now = performance.now()
    if (now - last >= FRAME_GAP) {
      last = now
      try { detect(value, value.displayWidth, value.displayHeight) } finally { value.close() }
    } else value.close()
  }
  reader.cancel().catch(() => {})
  if (!stopped) postMessage({ type: 'ended' })
}

// Worker timers are not slowed down in hidden tabs, so this is the app's clock.
setInterval(() => postMessage({ type: 'tick', t: Date.now() }), 1000)

onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      const files = await FilesetResolver.forVisionTasks(data.wasm, true)
      marker = await FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: data.model, delegate: 'CPU' },
        runningMode: 'VIDEO', numFaces: 2,
        outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
      })
      const inWorker = typeof (self as any).MediaStreamTrackProcessor === 'function'
      postMessage({ type: 'ready', inWorker })
    } else if (data.type === 'stream') await readStream(data.stream)
    else if (data.type === 'track') await readStream(new (self as any).MediaStreamTrackProcessor({ track: data.track }).readable)
    else if (data.type === 'bitmap') { try { detect(data.bitmap, data.bitmap.width, data.bitmap.height) } finally { data.bitmap.close() } }
    else if (data.type === 'stop') { stopped = true; marker?.close(); close() }
  } catch (e) { postMessage({ type: 'error', message: e instanceof Error ? e.message : String(e) }) }
}
