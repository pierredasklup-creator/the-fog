# THE FOG

**The only blockchain map with a blind spot.** Watch Zcash coins vanish into the shielded pool and come back out, but never see what happens inside.

Live site: https://the-fog-seven.vercel.app · Every push to `main` redeploys it on Vercel (root directory `site`, no build step).

This README is written for a founder, not an engineer. Technical notes are at the bottom.

---

## What it is, in one minute

Zcash has two kinds of money. **Transparent** coins work like Bitcoin: every payment is public forever. **Shielded** coins sit in a pool where payments are encrypted, and a zero-knowledge proof convinces the network the rules were kept without revealing who, to whom, or how much.

The only things anyone can see about the shielded side are:

1. **How much each pool holds** (Sprout, Sapling, Orchard, Ironwood), and
2. **How much crosses the "turnstile"** between the open chain and each pool, block by block.

THE FOG turns exactly that, and nothing more, into a living map, four AI agents who report on it, and a daily piece of generative art. It never tries to see inside, and says so proudly: **"We map the fog. We never look inside."**

### What's in the box

| Part | Where | What it does |
|---|---|---|
| The website | `site/` | Scroll-driven film → live 3D fog map → agents with live logs → Herald briefing + Solana ledger → observatory charts → fog portraits → $FOG tokenomics → privacy pledge → roadmap → FAQ |
| The film | `site/media/film-*.mp4/.webm` | 32 s cinematic, rendered by us in WebGL, scrubbed by scroll. Landscape and phone-portrait versions. |
| The trailer | `site/media/trailer.mp4` | ~45 s cut with title cards and a synthesized score. |
| Data adapter | `core/src/adapter.js` | Reads a Zcash node (zcashd/Zebra JSON-RPC) or Blockchair; falls back to a simulator seeded from real numbers. Every result is labelled `live` or `simulated`. |
| Metrics | `core/src/metrics.js` | Shielded total and share, pool mix, turnstile in/out/net, Orchard drain estimate, "crowd size" proxy, daily digests, event detection. |
| Agents | `core/src/agents.js`, `core/src/sign.js` | The Watchman, The Census, The Cartographer, The Herald. Each writes reports and signs them with its own ed25519 key. |
| Solana anchoring | `core/scripts/anchor-devnet.mjs` | Writes each report's SHA-256 fingerprint as a Memo transaction (devnet by default). |
| Fog portraits | `core/src/portrait.js` | Deterministic generative art: same day's data → same picture, byte for byte. SVG + PNG. |
| Tests | `core/test/` | 14 tests, all passing. |

---

## Demo vs real: be clear about this

| | In this build | To make it real |
|---|---|---|
| Pool sizes | **Real starting point**: AtlasZEC snapshot, 17 Dec 2026, block 3,686,831 (Ironwood ≈ 4.42M, Sapling 247,925, Orchard 235,649, Sprout 12,224 ZEC) | Point the adapter at a Zcash node (`ZCASH_RPC_URL`) |
| Block-by-block flows | **Simulated**, tuned to the real trend (Ironwood +~7.5k ZEC/day, Orchard −~4.9k/day, Orchard never receives) | Same: node RPC `getblock` gives the real per-pool `valueDelta` |
| Live map pace | Replays at 15× (a block every 5 s) and says so | At real pace, a block every ~75 s |
| Agent reports | Real code, real signatures, computed from simulated data | Unchanged code, real data |
| Solana anchoring | Script works; **not yet sent**: the devnet faucet no longer gives SOL to scripts | Fund the anchor wallet once at faucet.solana.com, run `npm run anchor:send` |
| $FOG token | **Design only.** Nothing is minted. | Legal review, then launch |
| Charts and portraits history | Simulated 14 days, labelled as such on the page | Fills with real days once the node is connected |

The site always shows a badge (top right) saying **Simulated** or **Live tip**. Inside the claude.ai preview the page is not allowed to call outside services, so it always shows Simulated there. When deployed (e.g. on Vercel) it tries Blockchair for the live chain tip automatically.

### Facts we checked (Dec 2026)
- Block time is 75 seconds (ZIP 208, Blossom).
- Sprout has been closed to deposits since Canopy (ZIP 211).
- A soundness flaw in Orchard's proof circuit was found in May 2026; **Ironwood** activated on 28 July 2026 at block 3,428,143 with a formally verified circuit, and Orchard was sealed so funds can only leave through the turnstile.
- Shielded supply was ~4.88M ZEC (28.55% of supply) at the end of November 2026 (ZecZcash), and ~4.91M on 17 Dec 2026 (AtlasZEC snapshot). The March 2026 high of ~5.15M was before the Orchard sealing.
- Sources are listed in the site footer. Re-check the figures before launch; the 17 Dec snapshot comes from a single tracker.

---

## How to launch (the checklist)

**Before anyone sees it**
- [ ] Read every line of copy in `site/js/content.js` and `site/index.html` (words live there, not in code).
- [ ] Decide whether the 15× replay should stay in the public version or switch to real pace.
- [ ] Get a lawyer to review the $FOG section and the FAQ answer on investment.
- [ ] Re-verify the pool numbers and dates against a live explorer.

**Make the data real**
- [ ] Run a Zebra (or zcashd) node, or rent RPC access to one. Put the URL in `ZCASH_RPC_URL`.
- [ ] Put a small proxy in front of it for the browser (a Vercel function is fine) and set `window.FOG_RPC` to it.
- [ ] Run `npm run agents -- --rpc $ZCASH_RPC_URL` on a schedule (e.g. every hour) to refresh reports, briefings, charts and portraits.

**Make the record permanent**
- [ ] Set a private `FOG_AGENT_SEED` (the agents' signing keys come from it). Never commit it.
- [ ] Fund the anchor wallet (`npm run anchor` prints its address) and run `npm run anchor:send`. The site will link each report to its Solana transaction automatically.
- [ ] Move from devnet to mainnet by setting `SOLANA_RPC` once you are happy.

**Ship**
- [ ] Deploy the `site/` folder to any static host (Vercel, Netlify, Cloudflare Pages). No build step.
- [ ] Share the trailer: `site/media/trailer.mp4`.

---

## Running it yourself

```bash
npm install                 # once
npm test                    # 14 tests
npm run agents              # recompute data, reports, signatures, portraits → site/data, site/media/portraits
npm run build               # copy core + three.js into site/
npx serve site              # open http://localhost:3000
npm run anchor              # dry run: shows the memos that would go to Solana
npm run anchor:send         # sends them (needs a funded devnet wallet)
npm run film                # re-render the whole film + trailer (≈30 min on 4 CPUs, needs ffmpeg)
npm run check -- /tmp/shots # screenshots at desktop + phone, console and overflow check
```

---

## $FOG in short (draft)

- Fixed supply of 1,000,000,000; mint authority revoked at launch.
- 45% fair launch + liquidity (locked 24 months), 20% community and rewards, 15% treasury, 15% team (12-month cliff, 36-month vest), 5% advisors and grants.
- Free users see everything 15 minutes late. Holders (10k) get real time and alerts. Watchers (100k, or 25k staked) get custom aggregate watches and API.
- Fees: 40% bought back and burned weekly, 40% runs the infrastructure, 20% to watcher stakers.
- It is a utility token. No claim on revenue. Not financial advice.

## The pledge

THE FOG never tries to identify anyone, never links coins across the pool by amount or timing, never publishes address watchlists, never sells data, never edits its agents' history, and never passes a simulation off as live.

---

## Technical notes

- **Site:** plain HTML/CSS/ES modules, no bundler. three.js r170 is vendored in `site/vendor/`. The film is fetched whole into memory then scrubbed (`currentTime`) by scroll, with a keyframe every 6 frames so seeking is smooth. Reduced motion → stills with captions. No WebGL → still image for the map.
- **Film:** `film/scene.js` is one deterministic three.js scene: depth-aware raymarched volumetric fog (fBm with domain warp, one-tap self-shadowing, point lights from the coins), a glass chain, a proof "seal", Unreal bloom, grain and chromatic aberration. `film/render.mjs` renders frames in headless Chromium in parallel; `film/encode.sh` encodes H.264 + VP9, posters, stills and the trailer.
- **Reports:** `sha256(canonical JSON)` is the fingerprint; ed25519 signs the fingerprint; the memo is `FOG1|agent|kind|height|sha256`. The page verifies the fingerprint in the browser, and the signature too where the browser supports Ed25519.
- **Privacy guardrail in tests:** a test fails if any report contains an address-like or txid-like string.
