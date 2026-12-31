# Contributing to Prism Arena

Prism Arena is licensed under the **GNU General Public License v3.0** — everyone is welcome to fork, mod, break things, submit pull requests, or build their own spin-off.

## Local Setup

Requires **Node.js 22+** (uses built-in `node:sqlite`).

```bash
npm install
npm run dev
```

Open `http://localhost:3000` to play locally with the live Express + WebSocket + SQLite multiplayer server.

To test the static offline build (the exact bundle deployed to GitHub Pages):

```bash
npm run build:pages
npm run preview
```

## Verification Before Opening a PR

Run the full verification suite locally:

```bash
npm run lint
npm test
npm run build
```

When touching maps, movement, rappelling, vaulting, bots, or hot-path rendering/simulation, also run:

```bash
npm run gauntlet:tactical -- --rounds=8
npm run perf:benchmark
```

## Seasonal & Yearly Release Cadence

All releases after **Year 1 · Season 1 (`Y1S1` — *Prism Breach*, `v1.2.0`)** follow a structured **Year & Season** cadence:

- **New Year (`Y2S1`, `Y3S1`, … / Major `vX.0.0`):** Massive foundational updates (major engine/destruction/mode overhauls, UI redesigns, ranked year resets).
- **New Season (`Y1S2`, `Y1S3`, `Y1S4`, … / Minor `vX.Y.0`):** Seasonal updates adding new original operators, maps or map reworks, progression tracks/cosmetics, and balance passes.
- **Mid-Season / Hotfix (`Y1S1.x` / Patch `vX.Y.Z`):** Targeted bug fixes, balance tweaks, and performance patches.

## Guidelines

- **100% Original IP:** Keep all operator codenames, emblems, gadgets, maps, and lore original — do not introduce copyrighted names or assets from commercial shooters.
- **Keep Classic Skirmish Intact:** Changes to 5v5 Tactical Breach must never regress 8v8 Classic Skirmish gameplay or tests.
- **Pure Shared Simulation:** Keep physics, line-of-sight, map geometry, and combat rules inside `src/shared/` so both the WebSocket server (`server.ts`) and offline browser engine (`LocalArenaSession`) stay in lockstep.
- **License Compatibility:** Contributions are accepted under **GPL-3.0** (`LICENSE`).
