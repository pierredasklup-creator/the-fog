// Node-only: ed25519 signing of agent reports. Each agent has its own key.
// Keys are derived from a secret seed (FOG_AGENT_SEED) so the same agent always signs with the
// same public key. The public keys are printed on the site so anyone can verify.

import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { canonical, sha256 } from './util.js';
import { reportHash, memoFor } from './agents.js';

const PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

export function agentKey(agentId, seed = process.env.FOG_AGENT_SEED || 'the-fog-demo-seed-not-secret') {
  const raw = Buffer.from(sha256(`fog-agent-key:${seed}:${agentId}`), 'hex'); // 32 bytes
  const privateKey = createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, raw]), format: 'der', type: 'pkcs8' });
  const publicKey = createPublicKey(privateKey);
  const pubRaw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return { privateKey, publicKey, publicHex: pubRaw.toString('hex') };
}

/** Wrap a report in a signed envelope. */
export function signReport(report, key = agentKey(report.agent)) {
  const hash = reportHash(report);
  const sig = sign(null, Buffer.from(hash, 'hex'), key.privateKey).toString('hex');
  return { v: 1, report, hash, memo: memoFor(report, hash), signer: key.publicHex, sig, alg: 'ed25519(sha256(canonical(report)))' };
}

export function verifyEnvelope(env) {
  if (reportHash(env.report) !== env.hash) return false;
  const der = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(env.signer, 'hex')]);
  const pk = createPublicKey({ key: der, format: 'der', type: 'spki' });
  return verify(null, Buffer.from(env.hash, 'hex'), pk, Buffer.from(env.sig, 'hex'));
}

export { canonical };
