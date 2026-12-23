// Anchor signed agent reports on Solana (devnet by default) using the Memo program.
// Each report becomes one memo: FOG1|agent|kind|height|sha256(report)
//
//   node core/scripts/anchor-devnet.mjs            # dry run: prints the memos, sends nothing
//   node core/scripts/anchor-devnet.mjs --send     # sends to devnet (airdrops if needed)
//
// Env: SOLANA_RPC (default devnet), FOG_KEYPAIR (path to a JSON secret key; created if missing)

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, LAMPORTS_PER_SOL, sendAndConfirmTransaction, clusterApiUrl } from '@solana/web3.js';

export const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
export const memoIx = (text, signer) => new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [{ pubkey: signer, isSigner: true, isWritable: false }], data: Buffer.from(text, 'utf8') });

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const send = process.argv.includes('--send');
const data = JSON.parse(readFileSync(join(root, 'site/data/fog.json'), 'utf8'));
const envs = [...data.reports, ...data.history.slice(-1)];

const kpPath = process.env.FOG_KEYPAIR || join(root, '.keys/devnet-anchor.json');
let kp;
if (existsSync(kpPath)) kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(kpPath, 'utf8'))));
else { kp = Keypair.generate(); mkdirSync(dirname(kpPath), { recursive: true }); writeFileSync(kpPath, JSON.stringify(Array.from(kp.secretKey))); }
console.log('anchor wallet:', kp.publicKey.toBase58());

if (!send) {
  for (const e of envs) console.log('[dry-run]', e.memo);
  console.log('Dry run only. Add --send to write these memos to devnet.');
  process.exit(0);
}

const conn = new Connection(process.env.SOLANA_RPC || clusterApiUrl('devnet'), 'confirmed');
let bal = await conn.getBalance(kp.publicKey);
if (bal < 0.01 * LAMPORTS_PER_SOL) {
  console.log('requesting devnet airdrop…');
  try {
    const sig = await conn.requestAirdrop(kp.publicKey, LAMPORTS_PER_SOL);
    const bh = await conn.getLatestBlockhash();
    await conn.confirmTransaction({ signature: sig, ...bh }, 'confirmed');
    bal = await conn.getBalance(kp.publicKey);
  } catch (err) {
    console.error('Airdrop failed (devnet faucet is often rate-limited):', err.message);
    console.error(`Fund ${kp.publicKey.toBase58()} at https://faucet.solana.com and run again.`);
    process.exit(2);
  }
}
console.log('balance:', bal / LAMPORTS_PER_SOL, 'SOL');

const anchored = [];
for (const e of envs) {
  const tx = new Transaction().add(memoIx(e.memo, kp.publicKey));
  const sig = await sendAndConfirmTransaction(conn, tx, [kp], { commitment: 'confirmed' });
  console.log('anchored', e.report.agent, sig);
  anchored.push({ hash: e.hash, memo: e.memo, signature: sig, cluster: 'devnet', explorer: `https://explorer.solana.com/tx/${sig}?cluster=devnet` });
}
writeFileSync(join(root, 'site/data/anchors.json'), JSON.stringify(anchored, null, 1));
console.log('wrote site/data/anchors.json');
