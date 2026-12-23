// THE FOG — daily "fog portrait". Deterministic: the same day's digest always draws the
// same picture, byte for byte. Output is an SVG string; scripts/portrait.mjs turns it into PNG.

import { rng, hash32, sha256, canonical, round } from './util.js';

export const PALETTE = { ink: '#07080a', deep: '#0e1114', mist: '#c9cdd2', silver: '#8b9097', paper: '#eceef0', signal: '#ff5b36' };

const f = n => (Math.round(n * 10) / 10).toString();

/** Closed, smooth noisy loop around (cx,cy). */
let sq = 0.86;
function blob(r, cx, cy, radius, wobble, pts = 64) {
  const ph = [r() * 6.28, r() * 6.28, r() * 6.28, r() * 6.28];
  const fr = [2 + Math.floor(r() * 2), 3 + Math.floor(r() * 3), 5 + Math.floor(r() * 4), 9 + Math.floor(r() * 5)];
  const P = [];
  for (let i = 0; i < pts; i++) {
    const a = (i / pts) * Math.PI * 2;
    const k = 1 + wobble * (0.5 * Math.sin(fr[0] * a + ph[0]) + 0.28 * Math.sin(fr[1] * a + ph[1]) + 0.14 * Math.sin(fr[2] * a + ph[2]) + 0.07 * Math.sin(fr[3] * a + ph[3]));
    P.push([cx + Math.cos(a) * radius * k, cy + Math.sin(a) * radius * k * sq]);
  }
  // Catmull-Rom → cubic Bézier
  let d = `M${f(P[0][0])} ${f(P[0][1])}`;
  for (let i = 0; i < pts; i++) {
    const p0 = P[(i - 1 + pts) % pts], p1 = P[i], p2 = P[(i + 1) % pts], p3 = P[(i + 2) % pts];
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d + 'Z';
}

/**
 * renderPortrait(digest, { width, height, number }) → { svg, seed, hash, traits }
 * digest: one entry of metrics.dailyDigest().
 */
export function renderPortrait(digest, opts = {}) {
  const W = opts.width || 1200, H = opts.height || 1500;
  const hash = sha256('fog-portrait:v1:' + canonical(digest));
  const seed = hash32(hash);
  const r = rng(seed);
  const C = PALETTE;
  const cx = W / 2 + (r() - 0.5) * W * 0.26, cy = H * 0.44 + (r() - 0.5) * H * 0.14;
  const squash = 0.62 + r() * 0.4; // each day's fog has its own silhouette
  const bearIn = r() * Math.PI * 2, bearOut = bearIn + Math.PI * (0.6 + r() * 0.8), spread = 0.7 + r() * 1.6;
  const pools = digest.pools || { sprout: 1, sapling: 1, orchard: 1, ironwood: 1 };
  const total = Object.values(pools).reduce((a, b) => a + b, 0) || 1;
  const fogR = W * 0.2 + W * 0.13 * Math.min(1, Math.sqrt(total / 6e6));
  const net = digest.netShielding || 0;
  const tide = Math.max(-1, Math.min(1, net / 4000)); // breathing: positive = fog swelling
  const wob = 0.22 + 0.16 * Math.abs(tide) + r() * 0.14;

  const shieldN = Math.min(64, Math.round(Math.sqrt(digest.shielded || 0) * 0.28) + 8);
  const deshN = Math.min(64, Math.round(Math.sqrt(digest.deshielded || 0) * 0.28) + 8);
  const migrN = Math.min(40, Math.round(Math.sqrt(digest.migrated || 0) * 0.5));
  const dotN = Math.min(900, 120 + Math.round((digest.transparentCount || 0) / 40));

  sq = squash;
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  out.push(`<defs>
<radialGradient id="g" cx="50%" cy="46%" r="70%"><stop offset="0" stop-color="${C.deep}"/><stop offset="1" stop-color="${C.ink}"/></radialGradient>
<radialGradient id="core" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="${C.ink}" stop-opacity="1"/><stop offset=".35" stop-color="${C.ink}" stop-opacity=".9"/><stop offset=".7" stop-color="${C.ink}" stop-opacity=".45"/><stop offset="1" stop-color="${C.ink}" stop-opacity="0"/></radialGradient>
<filter id="b1" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${f(W * 0.018)}"/></filter>
<filter id="b2" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${f(W * 0.006)}"/></filter>
</defs>`);
  out.push(`<rect width="${W}" height="${H}" fill="url(#g)"/>`);

  // The transparent side: a field of visible points — every payment, exposed.
  const dots = [];
  for (let i = 0; i < dotN; i++) {
    const a = r() * Math.PI * 2, d = fogR * (1.25 + Math.pow(r(), 0.7) * 1.9);
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * sq;
    if (x < 30 || x > W - 30 || y < 30 || y > H - 210) continue;
    dots.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(0.8 + r() * 1.6)}"/>`);
  }
  out.push(`<g fill="${C.silver}" opacity=".55">${dots.join('')}</g>`);

  // Trails: shielding dives in from the edges and goes dark at the fog line.
  const trail = (into, i, n, color, width, op) => {
    const g = (r() + r() + r() - 1.5) * spread; // bunched around the day's bearing
    const a = (into ? bearIn : bearOut) + g + (r() < 0.25 ? (r() - 0.5) * 6.28 : 0);
    const far = fogR * (1.9 + r() * 1.6);
    const ex = cx + Math.cos(a) * far, ey = cy + Math.sin(a) * far * sq;
    const nx = cx + Math.cos(a + (r() - 0.5) * 0.6) * fogR * 0.55, ny = cy + Math.sin(a + (r() - 0.5) * 0.6) * fogR * 0.5;
    const bend = (r() - 0.5) * fogR * 1.4;
    const mx = (ex + nx) / 2 - Math.sin(a) * bend, my = (ey + ny) / 2 + Math.cos(a) * bend;
    return `<path d="M${f(ex)} ${f(ey)}Q${f(mx)} ${f(my)} ${f(nx)} ${f(ny)}" stroke="${color}" stroke-width="${f(width)}" stroke-opacity="${op}" fill="none" stroke-linecap="round"/>`;
  };
  const trails = [];
  for (let i = 0; i < shieldN; i++) trails.push(trail(true, i, shieldN, C.paper, 0.6 + r() * 1.2, round(0.25 + r() * 0.5, 2)));
  for (let i = 0; i < deshN; i++) trails.push(trail(false, i, deshN, C.mist, 0.5 + r() * 0.9, round(0.12 + r() * 0.3, 2)));
  if (digest.largest && digest.largest.amount >= 500) trails.push(trail(digest.largest.kind !== 'deshield', 0, 1, C.signal, 2.4 + Math.min(4, digest.largest.amount / 4000), 0.95));
  out.push(`<g>${trails.join('')}</g>`);

  // The fog: layered, blurred, it swallows every trail. We never draw what's inside.
  const layers = [];
  for (let i = 0; i < 9; i++) {
    const k = 1.7 - i * 0.13;
    layers.push(`<path d="${blob(r, cx + (r() - 0.5) * 30, cy + (r() - 0.5) * 30, fogR * k, wob * (1 - i * 0.05))}" fill="${C.mist}" fill-opacity="${round(0.05 + i * 0.018, 3)}" filter="url(#b1)"/>`);
  }
  out.push(layers.join(''));
  out.push(`<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(fogR * 0.95)}" ry="${f(fogR * 0.95 * squash)}" fill="url(#core)"/>`);

  // Pool contours: one ring per pool, radius by value. Sealed pools drawn dashed.
  const order = ['ironwood', 'sapling', 'orchard', 'sprout'];
  const rings = order.map((k, i) => {
    const share = (pools[k] || 0) / total;
    const rr = fogR * (0.18 + 0.62 * Math.sqrt(share)) + i * 4;
    const dash = k === 'orchard' || k === 'sprout' ? ' stroke-dasharray="2 7"' : '';
    return `<path d="${blob(r, cx, cy, rr, 0.06 + r() * 0.05, 48)}" fill="none" stroke="${C.paper}" stroke-opacity="${k === 'ironwood' ? 0.5 : 0.28}" stroke-width="${k === 'ironwood' ? 1.4 : 1}"${dash}/>`;
  });
  out.push(`<g filter="url(#b2)">${rings.join('')}</g><g>${rings.join('')}</g>`);

  // Migration: faint arcs from the sealed Orchard ring into Ironwood, inside the dark.
  const mig = [];
  for (let i = 0; i < migrN; i++) {
    const a = r() * Math.PI * 2, r1 = fogR * 0.62, r2 = fogR * 0.34;
    mig.push(`<path d="M${f(cx + Math.cos(a) * r1)} ${f(cy + Math.sin(a) * r1 * sq)}Q${f(cx + Math.cos(a + 0.5) * fogR * 0.5)} ${f(cy + Math.sin(a + 0.5) * fogR * 0.43)} ${f(cx + Math.cos(a + 0.9) * r2)} ${f(cy + Math.sin(a + 0.9) * r2 * sq)}"/>`);
  }
  out.push(`<g stroke="${C.signal}" stroke-opacity=".18" stroke-width=".8" fill="none">${mig.join('')}</g>`);

  // The seal at the heart: valid, and nothing else.
  out.push(`<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(fogR * 0.07)}" fill="none" stroke="${C.signal}" stroke-width="1.6"/><circle cx="${f(cx)}" cy="${f(cy)}" r="${f(fogR * 0.018)}" fill="${C.signal}"/>`);

  // Caption band.
  const fmt = n => Math.round(n).toLocaleString('en-US');
  const sign = net >= 0 ? '+' : '−';
  const by = H - 150;
  out.push(`<line x1="70" x2="${W - 70}" y1="${by}" y2="${by}" stroke="${C.silver}" stroke-opacity=".35"/>`);
  out.push(`<g font-family="Cormorant, Georgia, serif" fill="${C.paper}"><text x="70" y="${by + 62}" font-size="46" font-style="italic">The fog, ${digest.day}</text></g>`);
  out.push(`<g font-family="JetBrains Mono, Menlo, monospace" fill="${C.silver}" font-size="17">
<text x="70" y="${by + 104}">in ${fmt(digest.shielded)} · out ${fmt(digest.deshielded)} · net ${sign}${fmt(Math.abs(net))} ZEC · ${fmt(digest.crossings)} crossings</text>
<text x="${W - 70}" y="${by + 62}" text-anchor="end" font-size="15">${opts.number ? 'No. ' + opts.number + ' · ' : ''}blocks ${digest.from}–${digest.to}</text>
<text x="${W - 70}" y="${by + 104}" text-anchor="end" font-size="15" fill="${C.signal}">${hash.slice(0, 16)}</text>
</g>`);
  out.push('</svg>');

  const traits = {
    tide: tide > 0.15 ? 'swelling' : tide < -0.15 ? 'thinning' : 'still',
    trails: shieldN + deshN,
    whale: !!(digest.largest && digest.largest.amount >= 500),
    fogRadius: round(fogR, 1),
  };
  return { svg: out.join('\n'), seed, hash, traits };
}
