// Screenshot the site at desktop and phone sizes; report console errors and sideways overflow.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '../site');
const outDir = process.argv[2] || '/tmp/shots';
const only = process.argv[3];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm' };
const server = http.createServer(async (req, res) => { try { const p = join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html')); const b = await readFile(p); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream', 'content-length': b.length }); res.end(b); } catch { res.writeHead(404); res.end(); } }).listen(0);
const url = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const { mkdirSync } = await import('node:fs'); mkdirSync(outDir, { recursive: true });
for (const [name, vp] of [['desk', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }]]) {
  if (only && only !== name) continue;
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.isMobile, hasTouch: vp.hasTouch, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', e => errs.push('pageerror: ' + e.message)); page.on('response', r => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(5000);
  const H = await page.evaluate(() => document.querySelector('.film').offsetHeight);
  for (const p of [0, 0.15, 0.3, 0.5, 0.65, 0.82, 0.95]) {
    await page.evaluate(y => scrollTo(0, y), Math.round(p * (H - vp.height)));
    await page.waitForTimeout(1300);
    await page.screenshot({ path: `${outDir}/${name}-film-${String(p).replace('.', '')}.jpg`, quality: 70 });
  }
  for (const id of ['map', 'agents', 'ledger', 'observatory', 'portraits', 'token', 'pledge', 'roadmap', 'faq']) {
    await page.evaluate(i => document.getElementById(i).scrollIntoView(), id);
    await page.waitForTimeout(id === 'map' ? 4000 : 1400);
    await page.screenshot({ path: `${outDir}/${name}-${id}.jpg`, quality: 70, fullPage: false });
  }
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(800);
  await page.screenshot({ path: `${outDir}/${name}-foot.jpg`, quality: 70 });
  const ov = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, wide: [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && getComputedStyle(e).position !== 'fixed' && !e.closest('.gallery,.scroll,.stage,.mapwrap,.grain')).slice(0, 6).map(e => e.tagName + '.' + e.className) }));
  console.log(name, 'overflow', JSON.stringify(ov));
  console.log(name, 'console', errs.length ? errs.join('\n  ') : 'clean');
  await ctx.close();
}
await browser.close(); server.close();
