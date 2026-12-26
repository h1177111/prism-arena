# Contributing to Prism Arena

Prism Arena is licensed under the **GNU General Public License v3.0** — everyone is welcome to fork, mod, break things, submit pull requests, or build their own spin-off.

## Local Setup

```bash
npm install
npm run dev
```

Open `http://localhost:3000` to play locally with the live Express + WebSocket multiplayer server.

To test the static offline build (the exact bundle deployed to GitHub Pages):

```bash
npm run build:pages
npm run preview
```

## Verification Before Opening a PR

Run the full suite locally:

```bash
npm run lint
npm test
npm run build
```

## Guidelines

- **100% Original IP:** Keep all operator codenames, gadgets, maps, and lore original — do not introduce copyrighted names or assets from commercial shooters.
- **Pure Shared Simulation:** Keep physics, line-of-sight, map geometry, and combat rules inside `src/shared/` so both the WebSocket server (`server.ts`) and offline browser engine (`LocalArenaSession`) stay in lockstep.
- **License Compatibility:** Contributions are accepted under **GPL-3.0** (`LICENSE`).
