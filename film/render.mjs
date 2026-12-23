// Render the film frame by frame in headless Chromium, in parallel workers.
//   node film/render.mjs --w 1280 --h 720 --fps 24 --out film/frames/land [--from 0 --to 32] [--workers 4] [--times 1,5,9]
import { chromium } from 'playwright';
import http from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const w = +arg('w', 1280), h = +arg('h', 720), fps = +arg('fps', 24), out = arg('out', 'film/frames/land');
const from = +arg('from', 0), to = +arg('to', 32), workers = +arg('workers', 4), q = +arg('q', 0.93);
const times = arg('times') ? arg('times').split(',').map(Number) : null;

const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.css': 'text/css', '.mp4': 'video/mp4', '.jpg': 'image/jpeg' };
const server = http.createServer(async (req, res) => {
  try { const p = join(root, decodeURIComponent(req.url.split('?')[0])); const b = await readFile(p); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(b); }
  catch { res.writeHead(404); res.end(); }
}).listen(0);
const port = server.address().port;

await mkdir(join(root, out), { recursive: true });
const frames = times ? times.map((t, i) => ({ i, t })) : Array.from({ length: Math.round((to - from) * fps) }, (_, k) => ({ i: Math.round(from * fps) + k, t: from + k / fps }));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let next = 0, done = 0; const t0 = Date.now();
async function worker() {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('pageerror', e => console.error('pageerror', e.message));
  page.on('console', m => { if (m.type() === 'error') console.error('console', m.text()); });
  await page.goto(`http://localhost:${port}/film/film.html?render&w=${w}&h=${h}&fog=${arg("fog", 0.5)}`);
  await page.waitForFunction(() => window.FILM && window.FILM.ready, null, { timeout: 60000 });
  while (next < frames.length) {
    const f = frames[next++];
    const data = await page.evaluate(([t, q]) => { window.FILM.renderAt(t); window.FILM.gl.finish(); return document.querySelector('canvas').toDataURL('image/jpeg', q); }, [f.t, q]);
    await writeFile(join(root, out, `f${String(f.i).padStart(5, '0')}.jpg`), Buffer.from(data.split(',')[1], 'base64'));
    if (++done % 24 === 0 || done === frames.length) process.stdout.write(`\r${done}/${frames.length}  ${((Date.now() - t0) / done / 1000).toFixed(2)}s/frame avg `);
  }
  await page.close();
}
await Promise.all(Array.from({ length: Math.min(workers, frames.length) }, worker));
console.log(`\ndone in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
await browser.close(); server.close();
