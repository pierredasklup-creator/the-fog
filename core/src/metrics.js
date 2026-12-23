// THE FOG — pool and turnstile metrics. Pure functions over normalized data.
// Everything here is aggregate. No function takes or returns anything about a person.

import { POOLS, BLOCK_SECONDS, round, dayKey } from './util.js';
import { SEALED } from './adapter.js';

export const shieldedTotal = snap => POOLS.reduce((s, k) => s + (snap.pools[k] || 0), 0);

export function shieldedShare(snap) {
  if (!snap.supply) return null;
  return shieldedTotal(snap) / snap.supply;
}

/** Share of shielded value held by each pool. Sums to 1 (or all zero). */
export function poolMix(snap) {
  const t = shieldedTotal(snap);
  const out = {};
  for (const k of POOLS) out[k] = t ? snap.pools[k] / t : 0;
  return out;
}

/**
 * Turnstile summary over blocks.
 * in[pool]  = value that entered the pool (shielding or migration in)
 * out[pool] = value that left it (deshielding or migration out)
 * net[pool] = in - out  (equals the sum of the block deltas)
 */
export function turnstile(blocks) {
  const z = () => ({ sprout: 0, sapling: 0, orchard: 0, ironwood: 0 });
  const r = { in: z(), out: z(), net: z(), shielded: 0, deshielded: 0, migrated: 0, transparentVolume: 0, transparentCount: 0, crossings: 0, largest: null, blocks: blocks.length };
  for (const b of blocks) {
    for (const f of b.flows || []) {
      if (f.kind === 'transparent') { r.transparentVolume += f.amount; r.transparentCount++; continue; }
      r.crossings++;
      if (f.to in r.in) r.in[f.to] += f.amount;
      if (f.from in r.out) r.out[f.from] += f.amount;
      if (f.kind === 'shield') r.shielded += f.amount;
      if (f.kind === 'deshield') r.deshielded += f.amount;
      if (f.kind === 'migrate') r.migrated += f.amount;
      if (!r.largest || f.amount > r.largest.amount) r.largest = { ...f, height: b.height };
    }
  }
  for (const k of POOLS) { r.in[k] = round(r.in[k], 4); r.out[k] = round(r.out[k], 4); r.net[k] = round(r.in[k] - r.out[k], 4); }
  r.shielded = round(r.shielded, 4); r.deshielded = round(r.deshielded, 4); r.migrated = round(r.migrated, 4);
  r.transparentVolume = round(r.transparentVolume, 4);
  r.netShielding = round(r.shielded - r.deshielded, 4);
  return r;
}

/**
 * Crowd size: a public, aggregate proxy for the anonymity set.
 * The true anonymity set is every note in a pool's commitment tree. Value alone can't
 * give it, so THE FOG reports (a) shielded crossings per pool over the window, and
 * (b) a value-weighted "crowd index" that rises with both activity and pool size.
 * It is labelled a proxy everywhere it appears.
 */
export function crowd(snap, blocks) {
  const t = turnstile(blocks);
  const counts = { sprout: 0, sapling: 0, orchard: 0, ironwood: 0 };
  for (const b of blocks) for (const f of b.flows || []) {
    if (f.kind === 'transparent') continue;
    if (f.to in counts) counts[f.to]++;
    if (f.from in counts) counts[f.from]++;
  }
  const out = {};
  for (const k of POOLS) {
    const v = snap.pools[k] || 0;
    out[k] = {
      value: v,
      crossings: counts[k],
      sealed: !!SEALED[k],
      index: round(Math.log10(1 + v) * Math.log2(2 + counts[k]), 2),
      net: t.net[k],
    };
  }
  return out;
}

/** How long, at this window's pace, until a sealed pool is empty. null if not draining. */
export function drainETA(snap, blocks, pool = 'orchard') {
  const t = turnstile(blocks);
  const perBlock = -t.net[pool] / Math.max(1, blocks.length);
  if (perBlock <= 0) return null;
  const blocksLeft = snap.pools[pool] / perBlock;
  return { blocks: Math.round(blocksLeft), days: round((blocksLeft * BLOCK_SECONDS) / 86400, 1), perDay: round(perBlock * 86400 / BLOCK_SECONDS, 1) };
}

/** Group blocks by UTC day and summarise each, for the Herald and the portraits. */
export function dailyDigest(blocks, snapAtEnd) {
  const byDay = new Map();
  for (const b of blocks) {
    const k = dayKey(b.time);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(b);
  }
  return [...byDay.entries()].map(([day, bs]) => {
    const t = turnstile(bs);
    return {
      day,
      from: bs[0].height,
      to: bs[bs.length - 1].height,
      blocks: bs.length,
      shielded: t.shielded,
      deshielded: t.deshielded,
      migrated: t.migrated,
      net: t.net,
      netShielding: t.netShielding,
      crossings: t.crossings,
      transparentCount: t.transparentCount,
      transparentVolume: t.transparentVolume,
      largest: t.largest ? { kind: t.largest.kind, amount: t.largest.amount, from: t.largest.from, to: t.largest.to } : null,
      pools: snapAtEnd ? { ...snapAtEnd.pools } : null,
    };
  });
}

/** Notable events an agent should speak up about. */
export function detectEvents(prevSnap, snap, blocks, { whale = 1000, history = [] } = {}) {
  const ev = [];
  const total = shieldedTotal(snap);
  const prevMax = Math.max(0, ...history);
  if (history.length && total > prevMax) ev.push({ type: 'new-high', value: round(total, 0) });
  for (const b of blocks) for (const f of b.flows || []) {
    if (f.kind !== 'transparent' && f.amount >= whale) ev.push({ type: 'turnstile-whale', height: b.height, kind: f.kind, from: f.from, to: f.to, amount: round(f.amount, 2) });
  }
  if (prevSnap) for (const k of POOLS) {
    const d = snap.pools[k] - prevSnap.pools[k];
    if (SEALED[k] && d > 1e-6) ev.push({ type: 'sealed-pool-grew', pool: k, delta: round(d, 4) }); // should never happen; a canary
  }
  return ev;
}
