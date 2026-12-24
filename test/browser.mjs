/* Drives the real page in Chromium on a laptop and a phone size. Needs Playwright: node test/browser.mjs */
import assert from 'node:assert';
import http from 'node:http';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.env.PLAYWRIGHT_DIR || import.meta.url)('playwright');
const root = new URL('../', import.meta.url).pathname, type = { html: 'text/html', js: 'text/javascript', css: 'text/css', wasm: 'application/wasm', json: 'application/json', svg: 'image/svg+xml', woff2: 'font/woff2', webp: 'image/webp' };
const server = http.createServer((q, s) => { const f = root + decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'); fs.readFile(f, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': type[f.split('.').pop()] || 'text/plain' }); s.end(e ? '' : d); }); }).listen(0);
const at = `http://localhost:${server.address().port}/`;
const champion = JSON.parse(fs.readFileSync(root + 'champions.json')).earth;

async function visit(name, size) {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), context = await browser.newContext(size), page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && !/ERR_/.test(m.text()) && errors.push(m.text()));
  const ok = (t) => console.log(`ok  ${name}: ${t}`), press = (q) => page.locator(q).dispatchEvent('click');
  const finish = () => page.evaluate(() => { const s = arena.stage; if (s.state === 'line') s.gun(); for (let i = 0; i < 1500 && s.state === 'race'; i++) s.tick(); return s.state; });
  const fits = async (what) => {
    const bad = await page.evaluate(() => [...document.querySelectorAll('#say,#sub,#go,#pause,#fast,#open,#hush,#tries button,#worlds button,#choices button,#knobs label,#builder .main')].filter((e) => { const b = e.getBoundingClientRect(), c = getComputedStyle(e); return e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && b.width && (b.left < -1 || b.right > innerWidth + 1 || b.top < -1 || b.bottom > innerHeight + 1 || (e.matches('button') && e.scrollWidth > e.clientWidth + 1)); }).map((e) => e.id || e.textContent));
    assert.deepEqual(bad, [], `${what}: off the screen`);
  };

  await page.goto(at + 'play.html?seed=5'); await page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 40000 });
  assert.equal(await page.textContent('#say'), 'Wake them up.'); await fits('asleep'); ok('eight strangers asleep on the line');
  await press('#go'); await page.waitForFunction(() => arena.evo?.gen >= 2, null, { timeout: 60000 }); await finish();
  await page.waitForFunction(() => /^Generation/.test(document.querySelector('#say').textContent), null, { timeout: 20000 }); await fits('arena'); ok('one tap, and generations follow');

  await page.evaluate(() => arena.stage.onpick(arena.stage.runners[0])); assert(await page.isVisible('#card')); await press('#card [data-close]'); assert(await page.isHidden('#card')); ok('an animal opens and closes');

  const answers = { line: /From .* to /, giant: /Giants are weak|Size changes/, planets: /built for|Farthest/, kids: /of \d+ beat/, copies: /Without choosing|Lucky/ };
  for (const [id, want] of Object.entries(answers)) {
    await press(`[data-try=${id}]`); await page.waitForTimeout(250); await fits(id);
    if (id === 'kids') await page.locator('#choices button').first().dispatchEvent('click');
    assert.equal(await finish(), 'done'); await page.waitForFunction((r) => new RegExp(r).test(document.querySelector('#say').textContent), want.source, { timeout: 5000 }); await fits(id + ' answered'); ok(`${id}: ${await page.textContent('#say')}`);
  }
  await press('#go'); assert(await page.isVisible('#know')); await press('[data-do=known]'); assert(await page.isHidden('#know')); ok('three things to take home');
  await press('[data-try=build]'); await page.waitForTimeout(400); await fits('builder');
  for (const v of ['1', '4']) await page.locator('#knobs input').first().fill(v);
  await press('[data-do=teach]'); await page.waitForFunction(() => arena.evo?.o.what === 'nerves' && arena.evo.gen >= 1, null, { timeout: 60000 }); ok('a built body goes to school');
  await press('#worlds button:first-child'); await page.waitForFunction(() => arena.stage.worldName === 'moon' && arena.evo?.gen >= 1, null, { timeout: 60000 }); ok('strangers land on the Moon');

  await page.goto('about:blank'); await page.goto(at + 'play.html#earth.' + champion.g); await page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 40000 });
  await finish(); await page.waitForTimeout(900); const got = parseFloat(await page.textContent('#say')); assert(Math.abs(got - champion.score) < 0.06, `${got} is not ${champion.score}`); ok(`a sent animal runs the same ${got} m here`);
  assert.deepEqual(errors, []); ok('no errors'); await browser.close();
}
const all = { laptop: { viewport: { width: 1280, height: 760 } }, phone: { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true }, small: { viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true } };
const pick = process.argv[2] ? [process.argv[2]] : Object.keys(all);
for (const n of pick) await visit(n, all[n]);
server.close(); console.log('all passed'); process.exit(0);
