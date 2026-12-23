// THE FOG — site runtime. Film scrubbing, live state, agents, ledger, charts, gallery.
import { createAdapter, simulateBlock, simulateSnapshot, heightAt, BASELINE } from './core/adapter.js';
import { shieldedTotal, shieldedShare, turnstile, dailyDigest, drainETA } from './core/metrics.js';
import { AGENTS, logLine } from './core/agents.js';
import { renderPortrait } from './core/portrait.js';
import { sha256, canonical, POOLS, BLOCK_SECONDS } from './core/util.js';
import { CONTENT } from './content.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n0 = x => Math.round(x).toLocaleString('en-US');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const cap = s => s[0].toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- film
const film = $('#film'), video = $('#filmv');
const CH = [[0, 'Glass'], [.22, 'The edge'], [.36, 'The dive'], [.47, 'The proof'], [.57, 'Emergence'], [.75, 'The map']];
const T0 = 0.7; // first frames fade up from black; start the scrub just after
let filmDur = 32, target = T0, shown = -1;
function pickSource() {
  const portrait = innerHeight > innerWidth;
  return portrait ? 'media/film-port.mp4' : 'media/film-land.mp4';
}
async function loadFilm() {
  if (reduced) return;
  const src = pickSource();
  video.poster = src.includes('port') ? 'media/poster-port.jpg' : 'media/poster-land.jpg';
  // Fetch the whole film into memory so every scroll position can be shown instantly.
  try {
    const res = await fetch(src);
    if (!res.ok) throw new Error(res.status);
    const total = +res.headers.get('content-length') || 0;
    const reader = res.body.getReader(); const parts = []; let got = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; if (total) $('#chap').textContent = `Loading film ${Math.round(got / total * 100)}%`; }
    video.src = URL.createObjectURL(new Blob(parts, { type: 'video/mp4' }));
  } catch { video.src = src; }
  video.addEventListener('loadedmetadata', () => { filmDur = video.duration || 32; seek(); }, { once: true });
  video.load();
}
function filmProgress() {
  const r = film.getBoundingClientRect();
  const span = film.offsetHeight - innerHeight;
  return Math.min(1, Math.max(0, -r.top / span));
}
function captions(p) {
  for (const c of document.querySelectorAll('.cap')) c.classList.toggle('on', p >= +c.dataset.in && p < +c.dataset.out);
  const ch = CH.filter(c => p >= c[0]).pop();
  if (video.readyState >= 1) $('#chap').textContent = ch[1];
  const t = p * 32; $('#tc').textContent = `00:${String(Math.floor(t)).padStart(2, '0')}`;
  $('#tcbar').style.width = (p * 100).toFixed(2) + '%';
  const light = p < 0.16;
  document.body.classList.toggle('pastfilm', film.getBoundingClientRect().bottom < 80);
  document.body.classList.toggle('onlight', light);
  $('.hud').classList.toggle('light', light);
}
function seek() { if (video.readyState >= 1) { const want = T0 + target * (filmDur - T0 - 0.05); if (Math.abs(video.currentTime - want) > 0.01) video.currentTime = want; } }
let lastP = -1;
function filmLoop() {
  const p = filmProgress();
  if (p !== lastP) { lastP = p; captions(p); }
  // ease toward the scroll position: the film glides rather than jumps
  target += (p - target) * 0.18;
  if (Math.abs(target - shown) > 0.0004) { shown = target; seek(); }
  requestAnimationFrame(filmLoop);
}
if (!reduced) { loadFilm(); captions(0); requestAnimationFrame(filmLoop); }

// header colours over the white opening shot
const style = document.createElement('style');
style.textContent = 'body.onlight .brand,body.onlight .nav a,body.onlight .iconbtn,body.onlight .srcbadge{color:#15191d;border-color:#b9bec4}body.onlight .mark{color:#15191d}body.onlight .top{background:none}body.onlight .trailerbtn{color:#15191d;background:rgba(236,238,240,.5);border-color:#b9bec4}';
document.head.appendChild(style);

// ---------------------------------------------------------------- trailer
const trailer = $('#trailer');
$('#trailerbtn').onclick = () => { trailer.showModal(); const v = $('#trailerv'); v.muted = false; v.play().catch(() => {}); };
const closeTrailer = () => { $('#trailerv').pause(); trailer.close(); };
$('#trclose').onclick = closeTrailer;
trailer.addEventListener('click', e => { if (e.target === trailer) closeTrailer(); });

// ---------------------------------------------------------------- cursor
{
  const c = $('.cursor'); let x = -99, y = -99, cx = -99, cy = -99;
  addEventListener('pointermove', e => { x = e.clientX; y = e.clientY; c.classList.toggle('big', !!e.target.closest('a,button,summary,.gallery figure,canvas')); }, { passive: true });
  const ring = c.querySelector('b'), dot = c.querySelector('i');
  (function tick() { cx += (x - cx) * 0.2; cy += (y - cy) * 0.2; dot.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`; ring.style.transform = `translate(${cx}px,${cy}px) translate(-50%,-50%)`; requestAnimationFrame(tick); })();
}

// ---------------------------------------------------------------- reveals + nav
{
  const els = document.querySelectorAll('.sec,.intro,.agent,.chart,.tier,.never li,.road li,.figs div,.herald,.ledger');
  if ('IntersectionObserver' in window && !reduced) {
    const revealObs = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); revealObs.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    const later = () => document.querySelectorAll('.sec,.intro,.agent,.chart,.tier,.never li,.road li,.figs div,.herald,.ledger').forEach(el => { if (!el.classList.contains('reveal')) { el.classList.add('reveal'); revealObs.observe(el); } });
    window.__reveal = later;
    els.forEach(el => { el.classList.add('reveal'); revealObs.observe(el); });
    const navObs = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + e.target.id)); }), { rootMargin: '-45% 0px -50% 0px' });
    document.querySelectorAll('main > section[id]').forEach(s => navObs.observe(s));
  }
}

// ---------------------------------------------------------------- sound (off by default)
const sound = (() => {
  let ctx = null, master = null, on = false;
  function start() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
    // brown-noise wind through a breathing low-pass
    const len = ctx.sampleRate * 4, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
    const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 0.6;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07; const lfoG = ctx.createGain(); lfoG.gain.value = 260; lfo.connect(lfoG); lfoG.connect(lp.frequency); lfo.start();
    const ng = ctx.createGain(); ng.gain.value = 0.55; noise.connect(lp); lp.connect(ng); ng.connect(master); noise.start();
    // a low pad, two detuned fifths
    [55, 82.41, 110.3].forEach((f, i) => { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; const g = ctx.createGain(); g.gain.value = [0.06, 0.035, 0.02][i]; o.connect(g); g.connect(master); o.start(); });
  }
  return {
    toggle() { if (!ctx) start(); on = !on; if (ctx.state === 'suspended') ctx.resume(); master.gain.setTargetAtTime(on ? 0.5 : 0, ctx.currentTime, 0.6); return on; },
    ping(kind) { if (!on || !ctx) return; const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = kind === 'shield' ? 660 : kind === 'deshield' ? 880 : 520; g.gain.setValueAtTime(0, ctx.currentTime); g.gain.linearRampToValueAtTime(0.04, ctx.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.6); o.connect(g); g.connect(master); o.start(); o.stop(ctx.currentTime + 1.7); },
  };
})();
$('#sound').onclick = e => { try { const on = sound.toggle(); e.currentTarget.setAttribute('aria-pressed', on); e.currentTarget.setAttribute('aria-label', on ? 'Ambient sound on' : 'Ambient sound off'); } catch { /* audio refused */ } };

// ---------------------------------------------------------------- content sections (static)
function renderStatic() {
  const C = CONTENT;
  $('#tiers').innerHTML = C.tiers.map(t => `<div class="tier${t.hi ? ' hi' : ''}"><h3>${t.name}</h3><p class="req">${t.req}</p><ul>${t.items.map(i => `<li>${i}</li>`).join('')}</ul></div>`).join('');
  $('#alloc').innerHTML = C.alloc.map(a => `<div class="row${a.acc ? ' acc' : ''}"><span>${a.label}<small>${a.note}</small></span><span class="trk"><i style="transform:scaleX(${a.pct / 45})"></i></span><b>${a.pct}%</b></div>`).join('');
  $('#feeflow').innerHTML = C.fees.map(a => `<div class="row${a.acc ? ' acc' : ''}"><span>${a.label}<small>${a.note}</small></span><span class="trk"><i style="transform:scaleX(${a.pct / 100})"></i></span><b>${a.pct}%</b></div>`).join('');
  $('#never').innerHTML = C.never.map(n => `<li><b>${n[0]}</b><span>${n[1]}</span></li>`).join('');
  $('#road').innerHTML = C.road.map(r => `<li class="${r.now ? 'now' : ''}"><small>${r.when}</small><h3>${r.title}</h3><p>${r.text}</p></li>`).join('');
  $('#faqlist').innerHTML = C.faq.map(q => `<details class="qa"><summary>${q[0]}</summary><p>${q[1]}</p></details>`).join('');
  $('#sources').innerHTML = C.sources.map(s => `<li><a href="${s[1]}" rel="noopener" target="_blank">${s[0]}</a></li>`).join('');
}
renderStatic();

// ---------------------------------------------------------------- data
const live = { snap: null, blocks: [], isLive: false, label: 'Simulated' };
const allowLive = !/claude|anthropic|usercontent|localhost|127\.0\.0\.1/.test(location.hostname) && !new URLSearchParams(location.search).has('sim');
const adapter = createAdapter({ blockchairUrl: allowLive ? 'https://api.blockchair.com/zcash/stats' : null, rpcUrl: window.FOG_RPC || null });
const listeners = [];
let map = null;
const onBlock = fn => listeners.push(fn);

async function boot() {
  let data = null;
  try { data = await (await fetch('data/fog.json')).json(); } catch { /* the page still works on simulation alone */ }
  let anchors = [];
  try { const r = await fetch('data/anchors.json'); if (r.ok) anchors = await r.json(); } catch { /* not anchored yet */ }

  // starting point: real tip if reachable, else the simulated tip for "now"
  const snap0 = await adapter.snapshot();
  live.isLive = adapter.isLive(snap0);
  const tip = live.isLive ? snap0.height : heightAt(Date.now() / 1000);
  live.snap = live.isLive ? snap0 : simulateSnapshot(tip);
  for (let h = tip - 99; h <= tip; h++) live.blocks.push(simulateBlock(h));
  const badge = $('#srcbadge');
  badge.textContent = live.isLive ? 'Live tip' : 'Simulated';
  badge.classList.toggle('live', live.isLive);
  badge.title = live.isLive ? 'Chain tip from a public Zcash API. Pool flows are simulated until a full node feed is connected.' : 'Simulated from the real 17 Dec 2026 pool snapshot (AtlasZEC). Connects to live data when deployed.';
  $('#mapsrc').textContent = live.isLive ? 'Live chain tip from Blockchair. Turnstile flows simulated until a Zcash node feed is connected.' : 'Simulated replay at 15× speed, seeded from the real 17 Dec 2026 pool sizes';

  map = await import('./map.js').then(m => m.initMap($('#mapc'), live, { onPool: showPool, onHover: hover })).catch(() => { document.documentElement.classList.add('nogl'); return null; });
  renderPools();
  updateTicker();
  agentsInit(data);
  ledgerInit(data, anchors);
  observatory(data);
  gallery(data);
  window.__reveal && window.__reveal();
  $('#buildinfo').textContent = data ? `Data built ${data.generatedFor} from ${data.baseline}. Source: ${data.source}.` : '';

  // the replay: a new block every 5 s (15× real time). Live mode keeps the same pace for flows.
  let h = tip;
  const step = () => {
    h++;
    const b = simulateBlock(h);
    for (const k of POOLS) live.snap.pools[k] = Math.max(0, live.snap.pools[k] + b.deltas[k]);
    live.snap.height = h; live.snap.supply += 1.5625; live.snap.time = b.time;
    live.blocks.push(b); if (live.blocks.length > 100) live.blocks.shift();
    map && map.addBlock(b);
    listeners.forEach(fn => fn(b));
    renderPools(); updateTicker(); feed(b);
  };
  setInterval(step, BLOCK_SECONDS / 15 * 1000);
  if (live.isLive) setInterval(async () => { try { const s = await adapter.snapshot(); if (adapter.isLive(s)) $('#tHeight').textContent = n0(s.height); } catch { /* keep going */ } }, 60000);
}

function renderPools() {
  const el = $('#pools'); const s = live.snap; const tot = shieldedTotal(s);
  const names = { ironwood: 'Ironwood', sapling: 'Sapling', orchard: 'Orchard', sprout: 'Sprout' };
  const notes = { ironwood: 'Open · formally verified · since Jul 2026', sapling: 'Open · since 2018', orchard: 'Sealed · exit only, draining', sprout: 'Closed to deposits · legacy' };
  const pressed = el.dataset.sel;
  el.innerHTML = ['ironwood', 'sapling', 'orchard', 'sprout'].map(k => `<button class="pool" data-pool="${k}" aria-pressed="${pressed === k}"><b>${names[k]}</b><span>${n0(s.pools[k])}</span><small class="${k === 'orchard' ? 'seal' : ''}">${notes[k]} · ${(s.pools[k] / tot * 100).toFixed(1)}%</small></button>`).join('');
}
$('#pools').addEventListener('click', e => { const b = e.target.closest('.pool'); if (b) showPool(b.dataset.pool); });

function showPool(k) {
  const s = live.snap, card = $('#poolcard');
  map && map.select(k);
  if (!k) { card.hidden = true; $('#pools').dataset.sel = ''; renderPools(); return; }
  $('#pools').dataset.sel = k; renderPools();
  const t = turnstile(live.blocks), eta = k === 'orchard' ? drainETA(s, live.blocks, 'orchard') : null;
  const crossings = live.blocks.reduce((a, b) => a + b.flows.filter(f => f.kind !== 'transparent' && (f.to === k || f.from === k)).length, 0);
  const rows = [
    ['Held', n0(s.pools[k]) + ' ZEC'], ['Share of shielded', (s.pools[k] / shieldedTotal(s) * 100).toFixed(2) + '%'],
    ['In, last 100 blocks', n0(t.in[k]) + ' ZEC'], ['Out, last 100 blocks', n0(t.out[k]) + ' ZEC'], ['Crossings (crowd proxy)', n0(crossings)],
  ];
  if (eta) rows.push(['Empty at this pace', `~${n0(eta.days)} days`]);
  card.innerHTML = `<button class="btn ghost x" aria-label="Close">×</button><h3>${cap(k)}</h3><p class="small">${esc(CONTENT.pools[k])}</p><dl>${rows.map(r => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('')}</dl>`;
  card.hidden = false;
  card.querySelector('.x').onclick = () => showPool(null);
}
addEventListener('keydown', e => { if (e.key === 'Escape') showPool(null); });

function hover(info, x, y) {
  const tip = $('#hovertip');
  if (!info) { tip.classList.remove('on'); return; }
  tip.innerHTML = info; tip.style.left = Math.min(x + 16, tip.parentElement.clientWidth - 270) + 'px'; tip.style.top = (y + 16) + 'px'; tip.classList.add('on');
}

function updateTicker() {
  const s = live.snap, t = turnstile(live.blocks);
  $('#tShield').textContent = n0(shieldedTotal(s)) + ' ZEC';
  $('#tShare').textContent = (shieldedShare(s) * 100).toFixed(2) + '%';
  $('#tHeight').textContent = n0(s.height);
  $('#tFlow').textContent = `${n0(t.shielded)} / ${n0(t.deshielded)}`;
  $('#capShielded').textContent = (shieldedTotal(s) / 1e6).toFixed(2) + ' million';
}

function feed(b) {
  const ol = $('#feed');
  const items = b.flows.filter(f => f.kind !== 'transparent').slice(0, 3);
  for (const f of items) {
    const li = document.createElement('li');
    li.className = f.kind === 'deshield' ? 'out' : f.kind === 'migrate' ? 'mig' : 'in';
    const what = f.kind === 'shield' ? `${n0(f.amount)} ZEC into ${cap(f.to)}` : f.kind === 'deshield' ? `${n0(f.amount)} ZEC out of ${cap(f.from)}` : `${n0(f.amount)} ZEC Orchard → Ironwood`;
    li.innerHTML = `<i></i><span>${esc(what)}</span><small>block ${n0(b.height)} · ${f.kind === 'migrate' ? 'migration' : f.kind === 'shield' ? 'shielding' : 'deshielding'}</small>`;
    ol.prepend(li); sound.ping(f.kind);
  }
  while (ol.children.length > 14) ol.lastChild.remove();
}

// ---------------------------------------------------------------- agents
const SIGILS = {
  watchman: '<circle cx="38" cy="38" r="30" fill="none" stroke="#c9cdd2" stroke-width="1.5"/><path d="M38 8a30 30 0 0 1 0 60z" fill="#c9cdd2" opacity=".85"/><path d="M8 38h60" stroke="#ff5b36" stroke-width="2"/><circle cx="38" cy="38" r="4" fill="#ff5b36"/>',
  census: '<g fill="none" stroke="#c9cdd2"><circle cx="38" cy="38" r="30" stroke-width="1.5"/><circle cx="38" cy="38" r="21" stroke-width="1.2" opacity=".7"/><circle cx="38" cy="38" r="12" stroke-width="1" opacity=".5" stroke-dasharray="2 4"/></g><circle cx="38" cy="38" r="3.5" fill="#ff5b36"/>',
  cartographer: '<g fill="none" stroke="#c9cdd2" stroke-width="1.3"><path d="M38 6l32 32-32 32L6 38z"/><path d="M6 38h64M38 6v64" opacity=".4"/></g><g fill="#c9cdd2"><circle cx="20" cy="30" r="2.4"/><circle cx="52" cy="46" r="2.4"/><circle cx="46" cy="22" r="2.4"/></g><path d="M20 30L46 22 52 46" stroke="#ff5b36" stroke-width="1.6" fill="none"/>',
  herald: '<g stroke="#c9cdd2" stroke-width="1.4" fill="none"><path d="M14 18h48M14 30h40M14 42h48M14 54h28"/></g><path d="M50 50l12 12M62 50L50 62" stroke="#ff5b36" stroke-width="1.8"/>',
};
function agentsInit(data) {
  const keys = Object.fromEntries((data?.agents || []).map(a => [a.id, a.publicKey]));
  $('#agentgrid').innerHTML = AGENTS.map(a => `<article class="agent" id="ag-${a.id}"><svg class="sigil" viewBox="0 0 76 76" aria-hidden="true">${SIGILS[a.id]}</svg><h3>${a.name}</h3><p class="role">${a.role}</p><p class="voice">“${esc(CONTENT.voices[a.id])}”</p><div class="log" aria-label="${a.name} live log"></div><p class="key">signing key <code>${keys[a.id] ? keys[a.id].slice(0, 20) + '…' : 'pending'}</code></p></article>`).join('');
  const logs = Object.fromEntries(AGENTS.map(a => [a.id, $(`#ag-${a.id} .log`)]));
  const write = (id, text) => { const p = document.createElement('p'); const m = text.match(/^(#\d+)(.*)$/); p.innerHTML = m ? `<b>${esc(m[1])}</b>${esc(m[2])}` : esc(text); logs[id].appendChild(p); while (logs[id].children.length > 9) logs[id].firstChild.remove(); };
  // seed each log with the last few blocks so it opens mid-watch
  for (const b of live.blocks.slice(-6)) for (const a of AGENTS) if (a.id !== 'herald') write(a.id, logLine(a.id, b, live.snap));
  const h = data?.history?.slice(-3) || [];
  h.forEach(e => write('herald', `#${e.report.height} filed: “${e.report.title}”`));
  let n = 0;
  onBlock(b => {
    n++;
    write('watchman', logLine('watchman', b, live.snap));
    if (n % 2 === 0) write('census', logLine('census', b, live.snap));
    write('cartographer', logLine('cartographer', b, live.snap));
    if (n % 6 === 0) { const t = turnstile(live.blocks); write('herald', `#${b.height} drafting: net ${t.netShielding >= 0 ? '+' : '−'}${n0(Math.abs(t.netShielding))} ZEC into the fog over the last ${live.blocks.length} blocks.`); }
  });
}

// ---------------------------------------------------------------- briefing + ledger
async function verifyEnv(env) {
  const hashOk = sha256(canonical(env.report)) === env.hash;
  let sigOk = null;
  try {
    const hex = h => Uint8Array.from(h.match(/../g).map(x => parseInt(x, 16)));
    const key = await crypto.subtle.importKey('raw', hex(env.signer), { name: 'Ed25519' }, false, ['verify']);
    sigOk = await crypto.subtle.verify({ name: 'Ed25519' }, key, hex(env.sig), hex(env.hash));
  } catch { sigOk = null; /* browser without Ed25519 in WebCrypto */ }
  return { hashOk, sigOk };
}
function ledgerInit(data, anchors) {
  if (!data) return;
  const h = data.history[data.history.length - 1];
  $('#brDay').textContent = h.report.data.day;
  { const d = h.report.data.digest; $('#br-h').textContent = d.netShielding >= 0 ? `The fog grew by ${n0(d.netShielding)} ZEC.` : `The fog gave back ${n0(-d.netShielding)} ZEC.`; }
  $('#brBody').textContent = h.report.body;
  $('#brSig').textContent = `Signed by the Herald · ${h.signer.slice(0, 16)}… · fingerprint ${h.hash.slice(0, 24)}…`;
  const byHash = Object.fromEntries(anchors.map(a => [a.hash, a]));
  const envs = [...data.reports, ...data.history.slice(-6, -1).reverse()];
  $('#ledgerlist').innerHTML = envs.map((e, i) => {
    const a = byHash[e.hash];
    const name = AGENTS.find(x => x.id === e.report.agent)?.name || e.report.agent;
    return `<li><span class="who">${esc(name)} · block ${n0(e.report.height)}</span><code>${esc(e.hash.slice(0, 32))}…</code><button data-i="${i}">Verify</button><span class="st" id="st${i}">${a ? `<a href="${esc(a.explorer)}" target="_blank" rel="noopener">Anchored on Solana devnet ↗</a>` : 'Queued for anchoring'}</span></li>`;
  }).join('');
  $('#ledgerlist').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    const env = envs[+b.dataset.i]; const st = $('#st' + b.dataset.i);
    const r = await verifyEnv(env);
    const anchorTxt = byHash[env.hash] ? ` · <a href="${esc(byHash[env.hash].explorer)}" target="_blank" rel="noopener">view memo ↗</a>` : '';
    st.innerHTML = `<span class="${r.hashOk ? 'ok' : 'bad'}">${r.hashOk ? '✓ fingerprint matches the report' : '✗ fingerprint mismatch'}</span>${r.sigOk === null ? ' · signature check needs a newer browser' : r.sigOk ? ' · <span class="ok">✓ signature valid</span>' : ' · <span class="bad">✗ bad signature</span>'}${anchorTxt}`;
  });
}

// ---------------------------------------------------------------- observatory
function observatory(data) {
  if (!data) return;
  const S = data.series, last = S[S.length - 1], first = S[0];
  const tot = POOLS.reduce((a, k) => a + last[k], 0);
  const eta = drainETA({ pools: last }, live.blocks, 'orchard');
  const orchardPerDay = (first.orchard - last.orchard) / (S.length - 1);
  $('#figs').innerHTML = [
    ['In the fog', n0(tot), 'ZEC across all shielded pools'],
    ['Held by Ironwood', (last.ironwood / tot * 100).toFixed(1) + '%', `${n0(last.ironwood)} ZEC`, true],
    ['Left in Orchard', n0(last.orchard), `draining ~${n0(orchardPerDay)} ZEC a day`],
    ['Orchard empty in', `~${n0(last.orchard / orchardPerDay)} days`, 'at the last two weeks’ pace'],
  ].map(f => `<div><span>${f[0]}</span><strong class="${f[3] ? 'acc' : ''}">${f[1]}</strong><small>${f[2]}</small></div>`).join('');
  void eta;
  $('#obsTable').innerHTML = `<thead><tr><th>Day</th><th>Ironwood</th><th>Sapling</th><th>Orchard</th><th>Sprout</th><th>In</th><th>Out</th></tr></thead><tbody>${S.map(r => `<tr><td>${r.day}</td><td>${n0(r.ironwood)}</td><td>${n0(r.sapling)}</td><td>${n0(r.orchard)}</td><td>${n0(r.sprout)}</td><td>${n0(r.in)}</td><td>${n0(r.out)}</td></tr>`).join('')}</tbody>`;
  $('#obsNote').textContent = data.live ? 'Live data.' : `Simulated history for this demo, seeded from the ${data.baseline}. Shapes follow the real trend (Ironwood growing, Orchard draining); daily values are not real.`;
  const draw = () => { flowChart(S); lineChart('#chOrchard', '#ctOrchard', S, 'orchard', true); lineChart('#chIron', '#ctIron', S, 'ironwood', false); };
  const ro = new ResizeObserver(draw); ro.observe($('#chFlow')); ro.observe($('#chOrchard'));
}
const md = d => { const [, m, dd] = d.split('-'); return `${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+m - 1]} ${+dd}`; };
const kfmt = v => Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : Math.abs(v) >= 1e3 ? Math.round(v / 1e3) + 'k' : String(Math.round(v));
function tipAt(tipSel, svg, x, y, html) { const t = $(tipSel); t.innerHTML = html; const w = svg.clientWidth; t.style.left = Math.min(Math.max(0, x - 60), w - 150) + 20 + 'px'; t.style.top = Math.max(0, y - 10) + 40 + 'px'; t.classList.add('on'); }
function flowChart(S) {
  const svg = $('#chFlow'), W = svg.clientWidth, H = svg.clientHeight, L = 46, Rr = 8, T = 14, B = 26;
  const max = Math.max(...S.map(r => Math.max(r.in, r.out))) * 1.1;
  const y0 = T + (H - T - B) / 2, sc = (H - T - B) / 2 / max;
  const bw = (W - L - Rr) / S.length, w = Math.max(4, Math.min(28, bw - 6));
  let g = `<line x1="${L}" x2="${W - Rr}" y1="${y0}" y2="${y0}" stroke="#3a4148"/>`;
  [max / 2, -max / 2].forEach(v => { const yy = y0 - v * sc; g += `<line x1="${L}" x2="${W - Rr}" y1="${yy}" y2="${yy}" stroke="#1c2227"/><text x="${L - 8}" y="${yy + 4}" text-anchor="end">${kfmt(Math.abs(v))}</text>`; });
  S.forEach((r, i) => {
    const x = L + i * bw + (bw - w) / 2;
    const hi = r.in * sc, ho = r.out * sc;
    g += `<path d="M${x} ${y0 - 1}v${-(hi - 4)}a4 4 0 0 1 4 -4h${w - 8}a4 4 0 0 1 4 4v${hi - 4}z" fill="#c9cdd2"/>`;
    g += `<path d="M${x} ${y0 + 1}v${ho - 4}a4 4 0 0 0 4 4h${w - 8}a4 4 0 0 0 4 -4v${-(ho - 4)}z" fill="#ff5b36"/>`;
    if (i % Math.ceil(S.length / (W < 500 ? 4 : 7)) === 0) g += `<text x="${x + w / 2}" y="${H - 6}" text-anchor="middle">${md(r.day)}</text>`;
    g += `<rect x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent" data-i="${i}"/>`;
  });
  g += `<text class="lbl" x="${L + 6}" y="${T + 10}">into the fog</text><text class="lbl" x="${L + 6}" y="${H - B - 6}">back out</text>`;
  svg.innerHTML = g;
  svg.onmousemove = e => { const i = e.target.dataset?.i; if (i == null) return $('#ctFlow').classList.remove('on'); const r = S[i]; tipAt('#ctFlow', svg, e.offsetX, e.offsetY, `${md(r.day)}<br>in ${n0(r.in)} ZEC<br>out ${n0(r.out)} ZEC<br>net ${r.in - r.out >= 0 ? '+' : '−'}${n0(Math.abs(r.in - r.out))}`); };
  svg.onmouseleave = () => $('#ctFlow').classList.remove('on');
}
function lineChart(sel, tipSel, S, key, project) {
  const svg = $(sel), W = svg.clientWidth, H = svg.clientHeight, L = 50, Rr = 14, T = 16, B = 26;
  const vals = S.map(r => r[key]);
  let pts = vals.map((v, i) => [i, v]);
  let proj = [];
  if (project) { const per = (vals[0] - vals[vals.length - 1]) / (vals.length - 1); const n = Math.min(Math.ceil(vals[vals.length - 1] / per), 120); proj = [[vals.length - 1, vals[vals.length - 1]], [vals.length - 1 + n, Math.max(0, vals[vals.length - 1] - per * n)]]; }
  const xmax = project ? proj[1][0] : vals.length - 1;
  const lo = project ? 0 : Math.min(...vals) * 0.985, hi = Math.max(...vals) * (project ? 1.08 : 1.01);
  const X = i => L + (i / xmax) * (W - L - Rr), Y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  let g = '';
  for (let k = 0; k <= 3; k++) { const v = lo + (hi - lo) * k / 3; g += `<line x1="${L}" x2="${W - Rr}" y1="${Y(v)}" y2="${Y(v)}" stroke="#1c2227"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${kfmt(v)}</text>`; }
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join('');
  g += `<path d="${d}L${X(pts.length - 1)} ${Y(lo)}L${X(0)} ${Y(lo)}Z" fill="${project ? '#ff5b36' : '#c9cdd2'}" opacity=".08"/>`;
  g += `<path d="${d}" fill="none" stroke="${project ? '#ff5b36' : '#c9cdd2'}" stroke-width="2"/>`;
  if (project) {
    g += `<path d="M${X(proj[0][0])} ${Y(proj[0][1])}L${X(proj[1][0])} ${Y(proj[1][1])}" stroke="#ff5b36" stroke-width="2" stroke-dasharray="3 5" fill="none"/>`;
    g += `<circle cx="${X(proj[1][0])}" cy="${Y(proj[1][1])}" r="5" fill="#0d1013" stroke="#ff5b36" stroke-width="2"/><text class="lbl" x="${X(proj[1][0]) - 8}" y="${Y(proj[1][1]) - 12}" text-anchor="end">empty, ~${proj[1][0] - (vals.length - 1)} days on</text>`;
  }
  const lx = X(vals.length - 1), ly = Y(vals[vals.length - 1]);
  g += `<circle cx="${lx}" cy="${ly}" r="5" fill="#0d1013" stroke="${project ? '#ff5b36' : '#c9cdd2'}" stroke-width="2"/><text class="lbl" x="${Math.min(lx, W - 60) - (project ? -10 : 8)}" y="${ly - 12}" text-anchor="${project ? 'start' : 'end'}">${n0(vals[vals.length - 1])}</text>`;
  g += `<text x="${X(0)}" y="${H - 6}">${md(S[0].day)}</text><text x="${X(vals.length - 1)}" y="${H - 6}" text-anchor="${project ? 'middle' : 'end'}">${md(S[S.length - 1].day)}</text>`;
  g += `<line class="xh" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="#8b9097" stroke-dasharray="2 3" opacity="0"/>`;
  svg.innerHTML = g;
  const xh = svg.querySelector('.xh');
  svg.onmousemove = e => { const i = Math.round((e.offsetX - L) / (W - L - Rr) * xmax); if (i < 0 || i >= vals.length) { xh.setAttribute('opacity', 0); return $(tipSel).classList.remove('on'); } xh.setAttribute('x1', X(i)); xh.setAttribute('x2', X(i)); xh.setAttribute('opacity', 1); tipAt(tipSel, svg, X(i), Y(vals[i]), `${md(S[i].day)}<br>${n0(vals[i])} ZEC`); };
  svg.onmouseleave = () => { xh.setAttribute('opacity', 0); $(tipSel).classList.remove('on'); };
}

// ---------------------------------------------------------------- gallery
function gallery(data) {
  const gal = $('#gallery');
  const items = (data?.portraits || []).slice().reverse().map(p => ({ ...p, src: `media/portraits/${p.day}.png`, full: `media/portraits/${p.day}.svg` }));
  // today's portrait, still forming: drawn in the browser from today's blocks so far
  try {
    const now = live.snap.time, dayStart = Math.floor(now / 86400) * 86400;
    const h0 = live.snap.height - Math.floor((now - dayStart) / BLOCK_SECONDS);
    const bs = []; for (let h = Math.max(h0, live.snap.height - 1151); h <= live.snap.height; h++) bs.push(simulateBlock(h));
    const [d] = dailyDigest(bs); d.pools = { ...live.snap.pools };
    const p = renderPortrait(d, { number: (data?.portraits?.length || 0) + 1 });
    const url = URL.createObjectURL(new Blob([p.svg], { type: 'image/svg+xml' }));
    items.unshift({ day: d.day, number: (data?.portraits?.length || 0) + 1, hash: p.hash, traits: p.traits, net: d.netShielding, shielded: d.shielded, deshielded: d.deshielded, crossings: d.crossings, src: url, full: url, today: true });
  } catch { /* fine without it */ }
  gal.innerHTML = items.map((p, i) => `<figure${p.today ? ' class="todayf"' : ''}><button data-i="${i}" class="${p.today ? 'today' : ''}" aria-label="Fog portrait for ${p.day}"><img src="${p.src}" alt="Fog portrait No. ${p.number}, ${p.day}: ${p.traits.tide} fog, ${p.traits.trails} trails" loading="lazy" width="720" height="900"></button><figcaption><b>${p.today ? 'Today, still forming' : 'No. ' + p.number}</b><span>${p.day}<br>${p.traits.tide}${p.traits.whale ? ' · whale' : ''}</span></figcaption></figure>`).join('');
  $('#gcount').textContent = `${items.length} portraits`;
  const lb = $('#lightbox');
  gal.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const p = items[+b.dataset.i];
    $('#lbimg').src = p.src; $('#lbimg').alt = `Fog portrait for ${p.day}`;
    $('#lbtitle').textContent = p.today ? `Today, still forming` : `Fog portrait No. ${p.number}`;
    $('#lbdl').innerHTML = [['Day', p.day], ['Into the fog', n0(p.shielded) + ' ZEC'], ['Back out', n0(p.deshielded) + ' ZEC'], ['Crossings', n0(p.crossings)], ['Mood', p.traits.tide], ['Fingerprint', p.hash.slice(0, 32) + '…']].map(r => `<dt>${r[0]}</dt><dd>${esc(r[1])}</dd>`).join('');
    $('#lbopen').href = p.full; $('#lbcopy').onclick = async () => { try { await navigator.clipboard.writeText(p.hash); $('#lbcopy').textContent = 'Copied'; } catch { $('#lbcopy').textContent = p.hash.slice(0, 16) + '…'; } };
    lb.showModal();
  });
  $('#lbclose').onclick = () => lb.close();
  lb.addEventListener('click', e => { if (e.target === lb) lb.close(); });
  const go = d => { const f = gal.querySelector('figure'); gal.scrollBy({ left: d * ((f?.offsetWidth || 300) + 22), behavior: reduced ? 'auto' : 'smooth' }); };
  $('#gprev').onclick = () => go(-1); $('#gnext').onclick = () => go(1);
  gal.addEventListener('keydown', e => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); });
}

boot();
