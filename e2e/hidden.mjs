// Real Chrome with normal throttling over raw CDP (Playwright forces tabs to look visible).
// Opens a Chrome window with a fake camera for a few minutes. Needs: npx vite build --mode e2e --outDir dist-e2e
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
const secs = +(process.argv[2] ?? 420), base = 'http://localhost:5297', port = 9300 + Math.floor(Math.random() * 500)
const srv = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--outDir', 'dist-e2e', '--port', '5297', '--strictPort'], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); await sleep(2500)
const ch = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--remote-debugging-port=' + port, '--user-data-dir=' + mkdtempSync('/tmp/fl-'), '--no-first-run', '--no-default-browser-check', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + new URL('.cache/mixed.mjpeg', import.meta.url).pathname, base + '/?real'], { stdio: 'ignore' })
const quit = (n) => { ch.kill(); srv.kill(); process.exit(n) }
setTimeout(() => { console.log('timed out (was the window closed?)'); quit(1) }, (secs + 60) * 1000)
let tab; for (let i = 0; i < 40 && !tab; i++) { try { tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.url.startsWith(base)) } catch {} await sleep(500) }
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r)); ws.onclose = () => { console.log('window was closed'); quit(1) }
let id = 0; const ev = (expression) => new Promise((r) => { const n = ++id, h = (m) => { const d = JSON.parse(m.data); if (d.id === n) { ws.removeEventListener('message', h); r(d.result?.result?.value ?? d) } }; ws.addEventListener('message', h); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })) })
await sleep(2000)
await ev(`window.L=[];window.K=0;window.T=0;window.__real().then(t=>{t.onFrame=f=>L.push({t:f.t,n:f.faces.length,h:document.hidden});t.onTick=()=>K++;return 1})`)
await ev(`setInterval(()=>T++,200);1`); await sleep(3000)
await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })
await sleep(secs * 1000)
console.log(await ev(`(()=>{const h=L.filter(x=>x.h);let g=0;for(let i=1;i<L.length;i++)g=Math.max(g,L[i].t-L[i-1].t);const end=L.at(-1).t;return JSON.stringify({hiddenSeconds:Math.round((h.at(-1).t-h[0].t)/1000),hiddenFps:+(h.length/((h.at(-1).t-h[0].t)/1000)).toFixed(1),lastMinuteFps:+(h.filter(x=>x.t>end-60000).length/60).toFixed(1),worstGapMs:g,hiddenWithFace:+(h.filter(x=>x.n).length/h.length).toFixed(2),workerTicks:K,pageTimerTicks:T})})()`))
quit(0)
