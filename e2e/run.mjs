import { chromium } from 'playwright-core'
import { spawn, execSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
execSync('npx vite build --mode e2e --outDir dist-e2e', { stdio: 'ignore' })
const srv = [spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--outDir', 'dist-e2e', '--port', '5297', '--strictPort'], { stdio: 'inherit' }), spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '5298', '--strictPort'], { stdio: 'inherit' })]
await new Promise((r) => setTimeout(r, 3000))
mkdirSync('e2e/shots', { recursive: true })
let bad = 0
const ok = (n, v, extra = '') => { console.log(v ? 'PASS' : 'FAIL', n, v ? '' : extra); if (!v) bad++ }
const clip = new URL('.cache/face.mjpeg', import.meta.url).pathname
const b = await chromium.launch({ channel: 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + clip] })
const errs = [], outside = []
const watch = (p, base) => { p.on('pageerror', (e) => errs.push(e.message)); p.on('response', (r) => { if (!r.url().startsWith(base) && !/^(blob|data):/.test(r.url())) outside.push(r.url()) }) }
const btn = (p, name) => p.getByRole('button', { name, exact: true })
try {
  const A = 'http://localhost:5297', c = await b.newContext({ viewport: { width: 1000, height: 900 } }), p = await c.newPage(); watch(p, A)
  p.on('dialog', (d) => d.accept())
  await p.goto(A); await p.getByText('Find out when you focus best').waitFor(); await p.screenshot({ path: 'e2e/shots/1-home.png' })
  await btn(p, 'Scan my face').click(); await btn(p, 'Turn on camera').click()
  const pose = { middle: {}, left: { yaw: -15 }, right: { yaw: 15 }, top: { pitch: 8 }, bottom: { pitch: -8, blink: 0.2 }, Close: { blink: 0.8 }, notebook: { pitch: -30, blink: 0.45 }, yawn: { jaw: 0.8 } }
  for (const [k, v] of Object.entries(pose)) {
    await p.locator('h1', { hasText: k }).waitFor()
    if (k === 'Close') { await btn(p, 'Ready').click(); await p.locator('.alert').waitFor({ timeout: 9000 }); ok('scan rejects eyes that stayed open', /eyes were closed/.test(await p.locator('.alert').innerText())) }
    await p.evaluate((v) => { window.__pose = v }, v)
    await p.getByRole('button', { name: /Ready|Try again/ }).click()
    if (k === 'left') { await p.waitForTimeout(2500); await p.screenshot({ path: 'e2e/shots/2-scan.png' }) }
  }
  await p.getByRole('heading', { name: 'Start studying' }).waitFor({ timeout: 9000 }); ok('scan completes', true)
  await p.evaluate(() => { window.__pose = {} })
  await p.getByLabel('What are you studying?').fill('Signals <b>HW</b>'); await btn(p, 'Start session').click()
  await p.getByText('Screen', { exact: true }).waitFor({ timeout: 5000 }); ok('session starts and sees screen', true)
  await p.screenshot({ path: 'e2e/shots/3-session.png' })
  const two = await c.newPage(); await two.goto(A); await btn(two, 'Start session').click(); ok('second tab is refused', await two.getByText('already running').waitFor({ timeout: 4000 }).then(() => true, () => false)); await two.close()
  await p.evaluate(() => window.__advance(300)); await p.evaluate(() => { window.__pose = { yaw: 60 }; window.__advance(40); window.__pose = {}; window.__advance(20); window.__pose = { jaw: 0.8 }; window.__advance(3); window.__pose = {}; })
  for (let i = 0; i < 500 && !(await p.locator('.ask').count()); i++) { await p.evaluate(() => window.__advance(5)); await p.waitForTimeout(20) }
  ok('check-in appears', (await p.locator('.ask').count()) === 1); ok('status hidden during check-in', (await p.locator('.status').count()) === 0)
  await p.screenshot({ path: 'e2e/shots/4-checkin.png' })
  await btn(p, 'No').click(); ok('check-in closes', (await p.locator('.ask').count()) === 0)
  await btn(p, 'Take a break').click(); await p.evaluate(() => { window.__faces = 0; window.__advance(120); window.__faces = 1 }); await btn(p, 'Resume').click()
  await p.evaluate(() => window.__advance(600)); await btn(p, 'End session').click()
  await p.getByText('Minute by minute').waitFor(); await p.screenshot({ path: 'e2e/shots/5-report.png', fullPage: true })
  const t = await p.locator('main').innerText()
  ok('subject shown as text', t.includes('Signals <b>HW</b>')); ok('yawn counted once', /Yawns\s*1/.test(t), t); ok('check-in in report', /answered 1 and said you were focused 0/.test(t), t); ok('break left out of study time', !/Left desk/.test(t)); ok('away time shown', /Looking away/.test(t))
  // crash in the middle of a session
  await p.getByRole('button', { name: 'Study', exact: true }).click(); await p.getByLabel('What are you studying?').fill('Crash'); await btn(p, 'Start session').click(); await p.locator('.timer').waitFor()
  await p.evaluate(() => window.__advance(60)); await p.waitForTimeout(1500); await p.close({ runBeforeUnload: false })
  const q = await c.newPage(); watch(q, A); q.on('dialog', (d) => d.accept()); await q.goto(A); await btn(q, 'Sessions').click()
  ok('crashed session is recovered', await q.getByText('Crash').waitFor({ timeout: 4000 }).then(() => true, () => false))
  await btn(q, 'Privacy').click(); const [dl] = await Promise.all([q.waitForEvent('download'), btn(q, 'Export').click()]); const file = 'e2e/.cache/export.json'; await dl.saveAs(file)
  const data = JSON.parse(readFileSync(file)); ok('export has both sessions', data.sessions.length === 2); ok('export contains no images', !/data:image|base64/.test(JSON.stringify(data)))
  await btn(q, 'Delete everything').click(); await q.getByText('Everything was deleted').waitFor(); ok('wipe removes face scan', await q.getByText('Not scanned yet').isVisible())
  await q.locator('input[type=file]').setInputFiles(file); ok('import restores', await q.getByText('Added 2 sessions').waitFor({ timeout: 4000 }).then(() => true, () => false))
  await q.locator('input[type=file]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"focuslens","sessions":[{"id":1}]}') }); ok('bad import refused', await q.getByText('not a FocusLens data file').waitFor({ timeout: 4000 }).then(() => true, () => false))
  await btn(q, 'Study').click(); await btn(q, 'View sample data').click(); await q.getByText('made-up sample data').waitFor(); await q.screenshot({ path: 'e2e/shots/6-insights.png', fullPage: true })
  ok('demo model is evaluated', await q.getByText('Simple camera rule').isVisible())
  await btn(q, 'Research').click(); await q.screenshot({ path: 'e2e/shots/7-research.png' })
  await btn(q, 'Insights').click(); await q.emulateMedia({ colorScheme: 'dark' }); await q.setViewportSize({ width: 375, height: 800 }); await q.screenshot({ path: 'e2e/shots/8-phone-dark.png', fullPage: true })
  ok('no sideways scroll on phone', await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await btn(q, 'Leave sample data').click(); await btn(q, 'Sessions').click(); ok('demo not saved', (await q.locator('.list li').count()) === 2)
  await c.close()
  // the production build with the real face tracker
  const P = 'http://localhost:5298', c2 = await b.newContext(), r = await c2.newPage(); watch(r, P); c2.on('request', (x) => { if (!x.url().startsWith(P) && !/^(blob|data):/.test(x.url()) && !x.url().includes('example.com')) outside.push(x.url()) })
  await r.addInitScript(() => { window.__v = []; addEventListener('securitypolicyviolation', (e) => window.__v.push(e.blockedURI)) })
  await r.goto(P); ok('production has no test camera', await r.evaluate(() => !('__sim' in window)))
  await btn(r, 'Scan my face').click(); await btn(r, 'Turn on camera').click(); await r.getByText('Face found').waitFor({ timeout: 30000 }); ok('real tracker finds a real face', true)
  await btn(r, 'Ready').click(); await r.locator('h1', { hasText: 'left' }).waitFor({ timeout: 9000 }); ok('real face sample accepted', true)
  for (const k of ['right', 'top', 'bottom', 'Close']) { await btn(r, 'Ready').click(); await r.locator('h1', { hasText: k }).waitFor({ timeout: 9000 }) }
  await btn(r, 'Ready').click(); ok('real open eyes are not accepted as closed', await r.getByText('eyes were closed').waitFor({ timeout: 9000 }).then(() => true, () => false))
  ok('browser refuses outside connections', await r.evaluate(() => fetch('https://example.com').then(() => false, () => true)))
  ok('worker cannot connect outside', await r.workers()[0].evaluate(() => fetch('https://example.com', { mode: 'no-cors' }).then(() => false, () => true)))
  console.log('waiting 75s to see if the face library phones home'); await r.waitForTimeout(75000); await c2.close()
  const d = await chromium.launch({ channel: 'chrome', args: ['--deny-permission-prompts'] }), dp = await d.newPage(); await dp.goto(P); await btn(dp, 'Scan my face').click(); await btn(dp, 'Turn on camera').click()
  ok('denied camera explains what to do', await dp.getByRole('alert').waitFor({ timeout: 8000 }).then(async () => /camera/i.test(await dp.getByRole('alert').innerText()), () => false)); await d.close()
  ok('no page errors', !errs.length, errs.join('; ')); ok('nothing was loaded from other sites', !outside.length, outside.join(' '))
} catch (e) { bad++; console.log('FAIL', e.message.slice(0, 400)); for (const pg of b.contexts().flatMap((x) => x.pages())) console.log('SCREEN', (await pg.locator('body').innerText().catch(() => '')).slice(0, 500)); console.log(errs, outside) } finally { await b.close(); srv.forEach((s) => s.kill()) }
console.log(bad ? bad + ' FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0)
