// THE FOG — Zcash data adapter.
//
// Produces one normalized shape whatever the source:
//   Snapshot { height, time, source, pools:{sprout,sapling,orchard,ironwood}, transparent, supply }
//   Block    { height, time, source, txCount, deltas:{pool:ZEC}, flows:[Flow] }
//   Flow     { id, kind:'shield'|'deshield'|'migrate'|'transparent', from, to, amount }
//
// Sources, tried in order:
//   1. A Zcash JSON-RPC endpoint (zcashd / Zebra `getblockchaininfo`, `getblock` verbosity 1).
//      These expose `valuePools` with chainValue and per-block valueDelta: the public
//      "turnstile" accounting. This is the only data THE FOG uses. Nothing per-person.
//   2. Blockchair's Zcash stats endpoint (chain tip, supply). Pool split is then estimated
//      from the last known snapshot and marked as such.
//   3. A deterministic simulator seeded from a real snapshot. Always marked "simulated".

import { POOLS, BLOCK_SECONDS, ZAT, rng, hash32, sha256, round } from './util.js';

// Real anchor: AtlasZEC snapshot, 17 Dec 2026, block 3,686,831 (see README sources).
export const BASELINE = Object.freeze({
  height: 3686831,
  time: Date.UTC(2026, 11, 17, 12, 0, 0) / 1000,
  pools: Object.freeze({ sprout: 12224, sapling: 247925, orchard: 235649, ironwood: 4420000 }),
  supply: 17100000, // approx. mined supply (4.88M shielded = 28.55% per ZecZcash, 30 Nov 2026)
  label: 'AtlasZEC snapshot · 17 Dec 2026 · block 3,686,831',
});

// Pools that can no longer receive value. Sprout: closed to inflows since Canopy (ZIP 211).
// Orchard: sealed at Ironwood activation (block 3,428,143, 28 Jul 2026); exit-only via turnstile.
export const SEALED = Object.freeze({ sprout: true, orchard: true, sapling: false, ironwood: false });

// ---------- normalizers (pure, tested) ----------

const poolsFrom = valuePools => {
  const out = { sprout: 0, sapling: 0, orchard: 0, ironwood: 0 };
  for (const p of valuePools || []) {
    const id = String(p.id || '').toLowerCase();
    if (!(id in out)) continue;
    const v = p.chainValueZat != null ? p.chainValueZat / ZAT : p.chainValue;
    if (Number.isFinite(v)) out[id] = v;
  }
  return out;
};

/** zcashd/Zebra getblockchaininfo result → Snapshot */
export function normalizeChainInfo(info, source = 'live:rpc') {
  if (!info || !Number.isFinite(info.blocks)) throw new Error('bad chain info');
  const pools = poolsFrom(info.valuePools);
  const supply = info.chainSupply
    ? (info.chainSupply.chainValueZat != null ? info.chainSupply.chainValueZat / ZAT : info.chainSupply.chainValue)
    : null;
  const shielded = POOLS.reduce((s, k) => s + pools[k], 0);
  return {
    height: info.blocks,
    time: info.mediantime || Math.floor(Date.now() / 1000),
    source,
    pools,
    supply,
    transparent: supply != null ? round(supply - shielded, 8) : null,
  };
}

/** zcashd/Zebra getblock (verbosity 1) result → Block. Flows are aggregate per pool only. */
export function normalizeBlock(b, source = 'live:rpc') {
  if (!b || !Number.isFinite(b.height)) throw new Error('bad block');
  const deltas = { sprout: 0, sapling: 0, orchard: 0, ironwood: 0 };
  for (const p of b.valuePools || []) {
    const id = String(p.id || '').toLowerCase();
    if (!(id in deltas)) continue;
    const v = p.valueDeltaZat != null ? p.valueDeltaZat / ZAT : p.valueDelta;
    if (Number.isFinite(v)) deltas[id] = v;
  }
  const flows = [];
  for (const k of POOLS) {
    const d = deltas[k];
    if (!d) continue;
    flows.push({
      id: sha256(`${b.hash || b.height}:${k}`).slice(0, 16),
      kind: d > 0 ? 'shield' : 'deshield',
      from: d > 0 ? 'transparent' : k,
      to: d > 0 ? k : 'transparent',
      amount: Math.abs(d),
    });
  }
  return { height: b.height, time: b.time, source, txCount: (b.tx || []).length, deltas, flows };
}

/** Blockchair /zcash/stats → partial Snapshot (tip + supply). Pool split carried from `prior`. */
export function normalizeBlockchair(json, prior = BASELINE) {
  const d = json && json.data;
  if (!d || !Number.isFinite(d.best_block_height)) throw new Error('bad blockchair stats');
  const supply = Number.isFinite(d.circulation) ? d.circulation / ZAT : prior.supply;
  const pools = { ...prior.pools };
  const shielded = POOLS.reduce((s, k) => s + pools[k], 0);
  return {
    height: d.best_block_height,
    time: d.best_block_time ? Math.floor(Date.parse(d.best_block_time + 'Z') / 1000) : Math.floor(Date.now() / 1000),
    source: 'live:blockchair+estimated-pools',
    pools,
    supply,
    transparent: round(supply - shielded, 8),
  };
}

// ---------- simulator (deterministic per height) ----------

// Lognormal-ish amount with a median `m`.
const amt = (r, m, spread = 1.1) => m * Math.exp(spread * (r() + r() + r() - 1.5) * 1.6);
const poisson = (r, lambda) => { let k = 0, p = Math.exp(-lambda), s = p; const u = r(); while (u > s && k < 40) { k++; p *= lambda / k; s += p; } return k; };

/** One simulated block. Same height → same block, forever. */
export function simulateBlock(height, base = BASELINE) {
  const r = rng(hash32('the-fog:' + height));
  const time = base.time + (height - base.height) * BLOCK_SECONDS;
  const flows = [];
  const id = n => sha256(`sim:${height}:${n}`).slice(0, 16);
  let n = 0;
  // Transparent payments: visible, many, small.
  const nt = 6 + poisson(r, 14);
  for (let i = 0; i < nt; i++) flows.push({ id: id(n++), kind: 'transparent', from: 'transparent', to: 'transparent', amount: round(amt(r, 2.2), 4) });
  // Shielding into the open pools.
  for (let i = poisson(r, 2.05); i > 0; i--) {
    const to = r() < 0.9 ? 'ironwood' : 'sapling';
    flows.push({ id: id(n++), kind: 'shield', from: 'transparent', to, amount: round(amt(r, 6), 4) });
  }
  // Deshielding out of the pools.
  for (let i = poisson(r, 1.9); i > 0; i--) {
    const x = r();
    const from = x < 0.78 ? 'ironwood' : x < 0.95 ? 'sapling' : 'orchard';
    flows.push({ id: id(n++), kind: 'deshield', from, to: 'transparent', amount: round(amt(r, 6), 4) });
  }
  // Orchard → Ironwood migration (Orchard is sealed: it only drains).
  if (r() < 0.5) flows.push({ id: id(n++), kind: 'migrate', from: 'orchard', to: 'ironwood', amount: round(amt(r, 5.5, 0.9), 4) });
  // Rare whale at the turnstile.
  if (r() < 0.0025) {
    const into = r() < 0.6;
    flows.push({ id: id(n++), kind: into ? 'shield' : 'deshield', from: into ? 'transparent' : 'ironwood', to: into ? 'ironwood' : 'transparent', amount: round(1200 + r() * 7000, 4) });
  }
  const deltas = { sprout: 0, sapling: 0, orchard: 0, ironwood: 0 };
  for (const f of flows) {
    if (f.to in deltas) deltas[f.to] += f.amount;
    if (f.from in deltas) deltas[f.from] -= f.amount;
  }
  for (const k of POOLS) deltas[k] = round(deltas[k], 4);
  return { height, time, source: 'simulated', txCount: flows.length + 1, deltas, flows };
}

/** Simulated snapshot at `height` = baseline + every simulated delta since. */
export function simulateSnapshot(height, base = BASELINE) {
  const pools = { ...base.pools };
  const step = height >= base.height ? 1 : -1;
  for (let h = base.height + (step > 0 ? 1 : 0); step > 0 ? h <= height : h > height; h += step) {
    const b = simulateBlock(h, base);
    for (const k of POOLS) pools[k] = Math.max(0, pools[k] + step * b.deltas[k]);
  }
  for (const k of POOLS) pools[k] = round(pools[k], 4);
  const supply = base.supply + (height - base.height) * 1.5625; // block subsidy since the Nov 2024 halving
  const shielded = POOLS.reduce((s, k) => s + pools[k], 0);
  return { height, time: base.time + (height - base.height) * BLOCK_SECONDS, source: 'simulated', pools, supply: round(supply, 4), transparent: round(supply - shielded, 4) };
}

export const heightAt = (unix, base = BASELINE) => base.height + Math.floor((unix - base.time) / BLOCK_SECONDS);

// ---------- the adapter ----------

/**
 * createAdapter({ rpcUrl, blockchairUrl, fetch, now, timeoutMs })
 * Every result carries `source`: 'live:*' or 'simulated'. The UI must show it.
 */
export function createAdapter(opts = {}) {
  const f = opts.fetch || (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null);
  const now = opts.now || (() => Date.now() / 1000);
  const timeoutMs = opts.timeoutMs || 6000;
  const blockchairUrl = opts.blockchairUrl === undefined ? 'https://api.blockchair.com/zcash/stats' : opts.blockchairUrl;
  let lastLive = null;

  const getJSON = async (url, body) => {
    if (!f) throw new Error('no fetch');
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = ctl && setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await f(url, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl?.signal } : { signal: ctl?.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally { t && clearTimeout(t); }
  };
  const rpc = async (method, params = []) => {
    const j = await getJSON(opts.rpcUrl, { jsonrpc: '2.0', id: 'fog', method, params });
    if (j.error) throw new Error(j.error.message || 'rpc error');
    return j.result;
  };

  async function snapshot() {
    if (opts.rpcUrl) {
      try { return (lastLive = normalizeChainInfo(await rpc('getblockchaininfo'))); } catch { /* fall through */ }
    }
    if (blockchairUrl) {
      try { return (lastLive = normalizeBlockchair(await getJSON(blockchairUrl), lastLive || BASELINE)); } catch { /* fall through */ }
    }
    return simulateSnapshot(heightAt(now()));
  }

  async function block(height) {
    if (opts.rpcUrl) {
      try { return normalizeBlock(await rpc('getblock', [String(height), 1])); } catch { /* fall through */ }
    }
    return simulateBlock(height);
  }

  async function recentBlocks(count = 12, tip) {
    const h = tip ?? (await snapshot()).height;
    const out = [];
    for (let i = count - 1; i >= 0; i--) out.push(await block(h - i));
    return out;
  }

  return { snapshot, block, recentBlocks, isLive: s => String(s?.source || '').startsWith('live') };
}
