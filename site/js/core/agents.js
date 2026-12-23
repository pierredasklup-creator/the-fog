// THE FOG — the four agents. Pure: given public, aggregate data they write reports.
// Signing and anchoring live in sign.js / scripts (node only), so this file runs in the browser too.

import { POOLS, round, sha256, canonical } from './util.js';
import { shieldedTotal, shieldedShare, turnstile, crowd, drainETA, poolMix } from './metrics.js';

const n0 = x => Math.round(x).toLocaleString('en-US');
const pct = x => (x * 100).toFixed(2) + '%';
const cap = s => s[0].toUpperCase() + s.slice(1);

export const AGENTS = [
  { id: 'watchman', name: 'The Watchman', role: 'Stands at the turnstile. Counts what goes in and what comes out.', voice: 'terse, nocturnal', glyph: '◐' },
  { id: 'census', name: 'The Census', role: 'Weighs each pool. Measures how big the crowd is that you hide in.', voice: 'precise, patient', glyph: '◎' },
  { id: 'cartographer', name: 'The Cartographer', role: 'Maps the visible side: transparent paths and the big crossings.', voice: 'spatial, curious', glyph: '◇' },
  { id: 'herald', name: 'The Herald', role: 'Writes the day down in plain English, once a day, for everyone.', voice: 'warm, plain', glyph: '✦' },
];

/** Live log lines (short, for the stream UI). */
export function logLine(agentId, block, snap) {
  const t = turnstile([block]);
  switch (agentId) {
    case 'watchman': {
      const ins = block.flows.filter(f => f.kind === 'shield').length, outs = block.flows.filter(f => f.kind === 'deshield').length;
      if (!ins && !outs) return `#${block.height} quiet at the turnstile.`;
      return `#${block.height} ${ins} in (${n0(t.shielded)} ZEC), ${outs} out (${n0(t.deshielded)} ZEC). Inside: nothing to see.`;
    }
    case 'census': {
      const tot = shieldedTotal(snap);
      return `#${block.height} shielded ${n0(tot)} ZEC · ironwood ${n0(snap.pools.ironwood)} · orchard ${n0(snap.pools.orchard)} (sealed, draining)`;
    }
    case 'cartographer': {
      const big = t.largest;
      const vis = block.flows.filter(f => f.kind === 'transparent').length;
      return big && big.amount > 250
        ? `#${block.height} ${vis} visible paths. Large ${big.kind} crossing: ${n0(big.amount)} ZEC ${big.from} → ${big.to}.`
        : `#${block.height} ${vis} visible paths charted, ${n0(t.transparentVolume)} ZEC in the open.`;
    }
    case 'herald':
    default:
      return `#${block.height} noted. Writing it down.`;
  }
}

/** Full reports. Each returns { agent, kind, height, time, title, body, data } (unsigned). */
export function watchmanReport(snap, blocks) {
  const t = turnstile(blocks);
  const net = t.netShielding;
  return {
    agent: 'watchman', kind: 'turnstile', height: snap.height, time: snap.time,
    title: `${n0(t.shielded)} ZEC in, ${n0(t.deshielded)} ZEC out`,
    body: `Over ${blocks.length} blocks, ${n0(t.shielded)} ZEC walked into the fog and ${n0(t.deshielded)} ZEC walked out. Net ${net >= 0 ? 'into' : 'out of'} the fog: ${n0(Math.abs(net))} ZEC. Another ${n0(t.migrated)} ZEC moved from the sealed Orchard pool to Ironwood. What happened inside, I cannot say. No one can.`,
    data: { blocks: blocks.length, in: t.in, out: t.out, net: t.net, shielded: t.shielded, deshielded: t.deshielded, migrated: t.migrated },
  };
}

export function censusReport(snap, blocks) {
  const c = crowd(snap, blocks);
  const share = shieldedShare(snap);
  const mix = poolMix(snap);
  const eta = drainETA(snap, blocks, 'orchard');
  return {
    agent: 'census', kind: 'census', height: snap.height, time: snap.time,
    title: `${n0(shieldedTotal(snap))} ZEC in the fog${share ? ` · ${pct(share)} of supply` : ''}`,
    body: `Ironwood holds ${pct(mix.ironwood)} of all shielded ZEC. Sapling ${pct(mix.sapling)}. Orchard, sealed since July, still holds ${n0(snap.pools.orchard)} ZEC${eta ? ` and drains about ${n0(eta.perDay)} a day; at this pace it empties in roughly ${n0(eta.days)} days` : ''}. Sprout is a quiet ${n0(snap.pools.sprout)}. Crowd size is a proxy: we count crossings and weigh value, never notes or people.`,
    data: { pools: { ...snap.pools }, share: share && round(share, 6), mix, crowd: c, orchardDrain: eta },
  };
}

export function cartographerReport(snap, blocks) {
  const t = turnstile(blocks);
  return {
    agent: 'cartographer', kind: 'map', height: snap.height, time: snap.time,
    title: `${n0(t.transparentCount)} visible paths, ${t.crossings} crossings`,
    body: `The open side moved ${n0(t.transparentVolume)} ZEC along ${n0(t.transparentCount)} visible paths. The busiest door into the dark was ${cap(Object.entries(t.in).sort((a, b) => b[1] - a[1])[0][0])}.${t.largest ? ` The largest single crossing: ${n0(t.largest.amount)} ZEC, ${t.largest.from} → ${t.largest.to}, block ${t.largest.height}.` : ''}`,
    data: { transparentCount: t.transparentCount, transparentVolume: t.transparentVolume, crossings: t.crossings, largest: t.largest, in: t.in },
  };
}

export function heraldReport(digest, prevDigest, snap) {
  const tot = shieldedTotal(snap);
  const up = digest.netShielding >= 0;
  const lead = up ? `The fog grew today.` : `The fog thinned a little today.`;
  const cmp = prevDigest ? (Math.abs(digest.crossings - prevDigest.crossings) / Math.max(1, prevDigest.crossings) > 0.15 ? (digest.crossings > prevDigest.crossings ? ' Busier than yesterday.' : ' Quieter than yesterday.') : ' About as busy as yesterday.') : '';
  return {
    agent: 'herald', kind: 'briefing', height: snap.height, time: snap.time,
    title: `${digest.day}: ${lead.replace('.', '')}`,
    body: `${lead} ${n0(digest.shielded)} ZEC went in and ${n0(digest.deshielded)} came out, a net ${up ? 'gain' : 'loss'} of ${n0(Math.abs(digest.netShielding))} ZEC.${cmp} About ${n0(tot)} ZEC now rests where no one can watch it. ${n0(digest.migrated)} ZEC left the old Orchard pool for Ironwood. As always: we saw the doors, never the rooms.`,
    data: { day: digest.day, digest },
  };
}

/** Content hash of an unsigned report (what goes on Solana). */
export const reportHash = rep => sha256(canonical(rep));

/** The memo string anchored on Solana. Short and self-describing. */
export const memoFor = (rep, hash = reportHash(rep)) => `FOG1|${rep.agent}|${rep.kind}|${rep.height}|${hash}`;

export function runAll(snap, blocks, digests = []) {
  const reps = [watchmanReport(snap, blocks), censusReport(snap, blocks), cartographerReport(snap, blocks)];
  if (digests.length) reps.push(heraldReport(digests[digests.length - 1], digests[digests.length - 2], snap));
  return reps;
}

export { POOLS };
