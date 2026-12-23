// Downloads the pinned Google face model so the app can serve it itself.
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const URL_ = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'
const SHA = '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'
const out = new URL('../public/models/face_landmarker.task', import.meta.url)
const hash = (b) => createHash('sha256').update(b).digest('hex')
if (existsSync(out) && hash(readFileSync(out)) === SHA) { console.log('model already present'); process.exit(0) }
const res = await fetch(URL_)
if (!res.ok) throw new Error('model download failed: ' + res.status)
const data = Buffer.from(await res.arrayBuffer())
if (!SHA.startsWith('__') && hash(data) !== SHA) throw new Error('model checksum does not match')
mkdirSync(new URL('.', out), { recursive: true })
writeFileSync(out, data)
console.log('model saved', data.length, hash(data))
