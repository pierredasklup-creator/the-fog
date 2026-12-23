// Render the trailer's title cards (and the site thumbnail) as PNGs with the real typefaces.
import { chromium } from 'playwright';
import { readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const f = n => 'data:font/woff2;base64,' + readFileSync(join(root, 'node_modules/@fontsource', n)).toString('base64');
const css = `@font-face{font-family:C;font-weight:300;src:url(${f('cormorant/files/cormorant-latin-300-normal.woff2')})}
@font-face{font-family:C;font-weight:300;font-style:italic;src:url(${f('cormorant/files/cormorant-latin-300-italic.woff2')})}
@font-face{font-family:M;font-weight:500;src:url(${f('manrope/files/manrope-latin-500-normal.woff2')})}
html,body{margin:0;width:100%;height:100%;background:#07080a;color:#eceef0;overflow:hidden}
body{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;background:radial-gradient(ellipse at 50% 55%,#11151a,#07080a 65%)}
h1{font:300 92px/1.02 C;margin:0;letter-spacing:-.01em;max-width:80%}
h1 em{color:#ff5b36}
p{font:500 20px M;color:#8b9097;margin:28px 0 0;letter-spacing:.02em}
.mark{width:120px;height:120px;margin-bottom:40px}
.big{font-size:150px;letter-spacing:.06em}`;
const mark = `<svg class="mark" viewBox="0 0 64 64"><circle cx="32" cy="32" r="29" fill="none" stroke="#eceef0" stroke-width="1.6"/><clipPath id="k"><circle cx="32" cy="32" r="26"/></clipPath><g clip-path="url(#k)" stroke="#eceef0" stroke-linecap="round" stroke-width="3"><path d="M2 27h60" opacity=".9"/><path d="M8 33h50" opacity=".7"/><path d="M2 39h56" opacity=".5"/><path d="M12 45h44" opacity=".32"/><path d="M4 51h56" opacity=".18"/></g><circle cx="32" cy="18" r="3.4" fill="#ff5b36"/></svg>`;
const cards = {
  'card-1': `<h1>Some money is made of glass.</h1>`,
  'card-2': `<h1>Zcash has a fog.</h1>`,
  'card-3': `<h1>Inside, a proof says one word: <em>valid.</em></h1>`,
  'card-4': `<h1>Which one was yours?</h1><p>No one can tell. That is the point.</p>`,
  'card-end': `${mark}<h1 class="big">THE FOG</h1><p>Map the fog. Never look inside.</p>`,
};
const out = join(root, 'film/cards'); mkdirSync(out, { recursive: true });
const b = await chromium.launch();
for (const [w, h, sfx] of [[1280, 720, ''], [720, 1280, '-port']]) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  for (const [k, html] of Object.entries(cards)) {
    await p.setContent(`<style>${css}${h > w ? 'h1{font-size:68px}.big{font-size:104px}' : ''}</style>${html}`);
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: join(out, k + sfx + '.png') });
  }
  await p.close();
}
await b.close(); console.log('cards rendered');
