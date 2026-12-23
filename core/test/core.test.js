import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sha256, canonical, rng, POOLS } from '../src/util.js';
import { BASELINE, normalizeChainInfo, normalizeBlock, normalizeBlockchair, simulateBlock, simulateSnapshot, createAdapter, heightAt } from '../src/adapter.js';
import { turnstile, shieldedTotal, shieldedShare, poolMix, crowd, drainETA, dailyDigest, detectEvents } from '../src/metrics.js';
import { renderPortrait } from '../src/portrait.js';
import { runAll, reportHash, memoFor, logLine, AGENTS } from '../src/agents.js';
import { signReport, verifyEnvelope, agentKey } from '../src/sign.js';

test('sha256 matches known vectors', () => {
  assert.equal(sha256(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(sha256('a'.repeat(1000)), '41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3');
});

test('canonical JSON is key-order independent', () => {
  assert.equal(canonical({ b: 1, a: [2, { d: 1, c: 0 }] }), canonical({ a: [2, { c: 0, d: 1 }], b: 1 }));
});

test('rng is deterministic', () => {
  const a = rng(42), b = rng(42);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
});

test('normalizeChainInfo reads zcashd/Zebra valuePools (incl. ironwood)', () => {
  const s = normalizeChainInfo({
    blocks: 3690000, mediantime: 1797000000,
    chainSupply: { chainValueZat: 17100000 * 1e8 },
    valuePools: [
      { id: 'transparent', chainValue: 12000000 },
      { id: 'sprout', chainValue: 12224.21 },
      { id: 'sapling', chainValueZat: 247925 * 1e8 },
      { id: 'orchard', chainValue: 235649 },
      { id: 'ironwood', chainValue: 4420000 },
    ],
  });
  assert.equal(s.height, 3690000);
  assert.equal(s.pools.sapling, 247925);
  assert.equal(s.pools.ironwood, 4420000);
  assert.ok(Math.abs(shieldedTotal(s) - 4915798.21) < 1e-6);
  assert.ok(s.source.startsWith('live'));
  assert.ok(Math.abs(s.transparent - (17100000 - 4915798.21)) < 1e-4);
});

test('normalizeBlock turns valueDelta into turnstile flows', () => {
  const b = normalizeBlock({ height: 10, time: 1, hash: 'ab', tx: [1, 2, 3], valuePools: [{ id: 'sapling', valueDelta: -2.5 }, { id: 'ironwood', valueDeltaZat: 7e8 }, { id: 'orchard', valueDelta: 0 }] });
  assert.equal(b.txCount, 3);
  assert.deepEqual(b.deltas, { sprout: 0, sapling: -2.5, orchard: 0, ironwood: 7 });
  assert.equal(b.flows.length, 2);
  const t = turnstile([b]);
  assert.equal(t.shielded, 7); assert.equal(t.deshielded, 2.5); assert.equal(t.netShielding, 4.5);
});

test('normalizeBlockchair keeps pools from prior and marks them estimated', () => {
  const s = normalizeBlockchair({ data: { best_block_height: 3700000, circulation: 17.2e6 * 1e8, best_block_time: '2026-12-23 10:00:00' } });
  assert.equal(s.height, 3700000);
  assert.deepEqual(s.pools, BASELINE.pools);
  assert.match(s.source, /estimated/);
});

test('simulated blocks are deterministic and internally consistent', () => {
  for (let h = BASELINE.height; h < BASELINE.height + 300; h++) {
    const b = simulateBlock(h);
    assert.deepEqual(b, simulateBlock(h));
    const sum = { sprout: 0, sapling: 0, orchard: 0, ironwood: 0 };
    for (const f of b.flows) { if (f.to in sum) sum[f.to] += f.amount; if (f.from in sum) sum[f.from] -= f.amount; }
    for (const k of POOLS) assert.ok(Math.abs(sum[k] - b.deltas[k]) < 1e-3, `delta mismatch ${k} @${h}`);
    // sealed pools never receive
    assert.ok(b.deltas.orchard <= 0); assert.equal(b.deltas.sprout, 0);
    assert.ok(!b.flows.some(f => f.to === 'orchard' || f.to === 'sprout'));
    assert.equal(b.source, 'simulated');
  }
});

test('simulated trend matches the real direction: ironwood grows, orchard drains', () => {
  const day = 1152; // 86400 / 75
  const blocks = Array.from({ length: day * 3 }, (_, i) => simulateBlock(BASELINE.height + 1 + i));
  const t = turnstile(blocks);
  assert.ok(t.net.ironwood > 0, 'ironwood should grow');
  assert.ok(t.net.orchard < 0, 'orchard should drain');
  const perDay = -t.net.orchard / 3;
  assert.ok(perDay > 1500 && perDay < 9000, `orchard drain/day plausible (~4.9k real): ${perDay}`);
});

test('simulateSnapshot walks forward from the baseline', () => {
  const s0 = simulateSnapshot(BASELINE.height);
  assert.deepEqual(s0.pools, { ...BASELINE.pools });
  const s1 = simulateSnapshot(BASELINE.height + 50);
  const t = turnstile(Array.from({ length: 50 }, (_, i) => simulateBlock(BASELINE.height + 1 + i)));
  for (const k of POOLS) assert.ok(Math.abs(s1.pools[k] - (BASELINE.pools[k] + t.net[k])) < 0.01);
  const share = shieldedShare(s1);
  assert.ok(share > 0.27 && share < 0.3);
  assert.equal(heightAt(BASELINE.time + 750), BASELINE.height + 10);
});

test('adapter falls back to simulated when sources fail, and uses rpc when it works', async () => {
  const dead = createAdapter({ rpcUrl: 'http://x', fetch: async () => { throw new Error('offline'); }, now: () => BASELINE.time + 7500 });
  const s = await dead.snapshot();
  assert.equal(s.source, 'simulated'); assert.equal(s.height, BASELINE.height + 100);
  assert.equal(dead.isLive(s), false);
  const blocks = await dead.recentBlocks(5, s.height);
  assert.equal(blocks.length, 5); assert.equal(blocks[4].height, s.height);

  const live = createAdapter({
    rpcUrl: 'http://node', blockchairUrl: null,
    fetch: async (_u, init) => {
      const { method } = JSON.parse(init.body);
      const result = method === 'getblockchaininfo'
        ? { blocks: 5, valuePools: [{ id: 'ironwood', chainValue: 9 }] }
        : { height: 5, time: 1, tx: [], valuePools: [{ id: 'ironwood', valueDelta: 1 }] };
      return { ok: true, json: async () => ({ result }) };
    },
  });
  const ls = await live.snapshot();
  assert.ok(live.isLive(ls)); assert.equal(ls.pools.ironwood, 9);
  const lb = await live.block(5);
  assert.equal(lb.deltas.ironwood, 1);
});

test('metrics: mix, crowd proxy, drain ETA, digest, events', () => {
  const snap = simulateSnapshot(BASELINE.height);
  const mix = poolMix(snap);
  assert.ok(Math.abs(POOLS.reduce((s, k) => s + mix[k], 0) - 1) < 1e-9);
  assert.ok(mix.ironwood > 0.85);
  const blocks = Array.from({ length: 1152 }, (_, i) => simulateBlock(BASELINE.height + 1 + i));
  const c = crowd(snap, blocks);
  assert.ok(c.ironwood.crossings > c.sprout.crossings);
  assert.equal(c.orchard.sealed, true);
  const eta = drainETA(snap, blocks);
  assert.ok(eta && eta.days > 10 && eta.days < 400);
  const dig = dailyDigest(blocks, snap);
  assert.ok(dig.length >= 1 && dig.length <= 2);
  assert.equal(dig.reduce((s, d) => s + d.blocks, 0), 1152);
  const ev = detectEvents(snap, snap, [{ height: 1, flows: [{ kind: 'shield', from: 'transparent', to: 'ironwood', amount: 5000 }] }], { history: [1] });
  assert.ok(ev.some(e => e.type === 'turnstile-whale'));
  assert.ok(ev.some(e => e.type === 'new-high'));
  const grew = { ...snap, pools: { ...snap.pools, orchard: snap.pools.orchard + 1 } };
  assert.ok(detectEvents(snap, grew, []).some(e => e.type === 'sealed-pool-grew'));
});

test('portrait is deterministic, valid-looking SVG, and changes with data', () => {
  const blocks = Array.from({ length: 1152 }, (_, i) => simulateBlock(BASELINE.height + 1 + i));
  const [d] = dailyDigest(blocks, simulateSnapshot(BASELINE.height));
  const a = renderPortrait(d), b = renderPortrait(d);
  assert.equal(a.svg, b.svg); assert.equal(a.hash, b.hash);
  assert.match(a.svg, /^<svg[\s\S]*<\/svg>$/);
  assert.ok(!/NaN|undefined/.test(a.svg));
  const c = renderPortrait({ ...d, shielded: d.shielded + 1 });
  assert.notEqual(a.hash, c.hash);
});

test('agents write reports; envelopes are signed, verifiable, tamper-evident', () => {
  const snap = simulateSnapshot(BASELINE.height + 20);
  const blocks = Array.from({ length: 20 }, (_, i) => simulateBlock(BASELINE.height + 1 + i));
  const reps = runAll(snap, blocks, dailyDigest(blocks, snap));
  assert.equal(reps.length, 4);
  for (const r of reps) {
    assert.ok(AGENTS.some(a => a.id === r.agent));
    assert.ok(r.body.length > 40 && !/NaN|undefined/.test(r.body + r.title));
    const env = signReport(r);
    assert.ok(verifyEnvelope(env));
    assert.equal(env.memo, memoFor(r));
    assert.ok(Buffer.byteLength(env.memo) < 566, 'memo fits a Solana memo comfortably');
    const forged = { ...env, report: { ...env.report, body: env.report.body + '!' } };
    assert.equal(verifyEnvelope(forged), false);
  }
  assert.equal(agentKey('herald').publicHex, agentKey('herald').publicHex);
  assert.notEqual(agentKey('herald').publicHex, agentKey('census').publicHex);
  assert.equal(reportHash(reps[0]), reportHash(JSON.parse(JSON.stringify(reps[0]))));
  for (const a of AGENTS) assert.ok(logLine(a.id, blocks[0], snap).startsWith('#'));
});

test('privacy: no report contains an address-like or txid-like string', () => {
  const snap = simulateSnapshot(BASELINE.height + 40);
  const blocks = Array.from({ length: 40 }, (_, i) => simulateBlock(BASELINE.height + 1 + i));
  const text = JSON.stringify(runAll(snap, blocks, dailyDigest(blocks, snap)).map(r => [r.title, r.body]));
  assert.ok(!/\b(t1|t3|zs1|u1)[a-z0-9]{20,}/i.test(text));
  assert.ok(!/[0-9a-f]{32,}/.test(text));
});
