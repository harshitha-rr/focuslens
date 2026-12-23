// Builds a short fake-camera clip from Google's public test portrait: 15s face, 10s empty room.
import { mkdirSync, existsSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const dir = new URL('./.cache/', import.meta.url).pathname
mkdirSync(dir, { recursive: true })
if (!existsSync(dir + 'portrait.jpg')) {
  const r = await fetch('https://storage.googleapis.com/mediapipe-assets/portrait.jpg')
  if (!r.ok) throw new Error('portrait ' + r.status)
  writeFileSync(dir + 'portrait.jpg', Buffer.from(await r.arrayBuffer()))
}
execFileSync('python3', ['-c', `
import sys,io
from PIL import Image
d=sys.argv[1]
p=Image.open(d+'portrait.jpg').convert('RGB'); p.thumbnail((640,480))
def enc(img):
    b=io.BytesIO(); img.save(b,'JPEG',quality=85); return b.getvalue()
face=Image.new('RGB',(640,480),(128,128,128)); face.paste(p,((640-p.width)//2,(480-p.height)//2))
a=enc(face); e=enc(Image.new('RGB',(640,480),(128,128,128)))
open(d+'face.mjpeg','wb').write(a*30)
open(d+'mixed.mjpeg','wb').write(a*450+e*300)
`, dir])
console.log('fake camera clips ready')
