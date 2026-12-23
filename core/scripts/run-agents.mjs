// Run the four agents once, sign their reports, render the last N days of fog portraits,
// and write everything the site needs into site/data and site/media/portraits.
//
//   node core/scripts/run-agents.mjs [--days 14] [--rpc https://your-zcash-node]
//
// Without a reachable source it uses the deterministic simulator and says so in the output.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { createAdapter, simulateBlock, simulateSnapshot, heightAt, BASELINE } from '../src/adapter.js';
import { dailyDigest, shieldedTotal } from '../src/metrics.js';
import { runAll, heraldReport, AGENTS } from '../src/agents.js';
import { signReport, agentKey } from '../src/sign.js';
import { renderPortrait } from '../src/portrait.js';
import { POOLS, dayKey } from '../src/util.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const DAYS = +arg('days', 14);
const NOW = +arg('now', Math.floor(Date.UTC(2026, 11, 23, 0, 0, 0) / 1000)); // fixed for reproducible demo builds

const adapter = createAdapter({ rpcUrl: arg('rpc', process.env.ZCASH_RPC_URL), now: () => NOW });
const snap = await adapter.snapshot();
const live = adapter.isLive(snap);
console.log(`source: ${snap.source}  height: ${snap.height}  shielded: ${Math.round(shieldedTotal(snap))} ZEC`);

// Day-by-day history (simulated unless live RPC; RPC history of 16k blocks is slow, so cap it).
const tip = live ? snap.height : heightAt(NOW);
const startH = Math.max(BASELINE.height - 1152 * 30, tip - DAYS * 1152);
const blocks = [];
for (let h = startH; h <= tip; h++) blocks.push(live ? await adapter.block(h) : simulateBlock(h));
const digests = dailyDigest(blocks).filter(d => d.blocks > 1000); // whole days only
{ // running pool totals, one pass
  const acc = { ...simulateSnapshot(startH - 1).pools };
  const endOf = new Map(digests.map(d => [d.to, d]));
  for (const b of blocks) { for (const k of POOLS) acc[k] = Math.max(0, acc[k] + b.deltas[k]); if (endOf.has(b.height)) endOf.get(b.height).pools = { ...acc }; }
}

// Reports for the last ~day of blocks (watch window) + one Herald briefing per day.
const window = blocks.slice(-1152);
const envelopes = runAll(snap, window, digests).map(r => signReport(r));
const history = digests.map((d, i) => signReport(heraldReport(d, digests[i - 1], { ...snap, pools: d.pools, height: d.to, time: blocks.find(b => b.height === d.to)?.time || snap.time })));

// Portraits.
const pdir = join(root, 'site/media/portraits');
mkdirSync(pdir, { recursive: true });
const portraits = digests.map((d, i) => {
  const p = renderPortrait(d, { number: i + 1 });
  writeFileSync(join(pdir, `${d.day}.svg`), p.svg);
  const png = new Resvg(p.svg, { fitTo: { mode: 'width', value: 720 }, font: { loadSystemFonts: true } }).render().asPng();
  writeFileSync(join(pdir, `${d.day}.png`), png);
  return { day: d.day, number: i + 1, hash: p.hash, traits: p.traits, net: d.netShielding, shielded: d.shielded, deshielded: d.deshielded, crossings: d.crossings };
});

// Series for the observatory charts (one point per day).
const series = digests.map(d => ({ day: d.day, ...Object.fromEntries(POOLS.map(k => [k, Math.round(d.pools[k])])), in: Math.round(d.shielded), out: Math.round(d.deshielded), migrated: Math.round(d.migrated) }));

const out = {
  generatedFor: dayKey(NOW),
  source: snap.source,
  live,
  baseline: BASELINE.label,
  snapshot: snap,
  agents: AGENTS.map(a => ({ ...a, publicKey: agentKey(a.id).publicHex })),
  reports: envelopes,
  history,
  portraits,
  series,
};
mkdirSync(join(root, 'site/data'), { recursive: true });
writeFileSync(join(root, 'site/data/fog.json'), JSON.stringify(out, null, 1));
console.log(`wrote site/data/fog.json: ${envelopes.length} reports, ${history.length} briefings, ${portraits.length} portraits`);
