<div align="center">

![Prism Arena Banner](docs/banner.svg)

# PRISM ARENA

**A browser-native 3D Tactical Breach & Laser Skirmish FPS built with Three.js, React 19, TypeScript, and WebSockets.**
Breach multi-story compounds, shatter glass, rappel exteriors, lean corners, and deploy 14 original sci-fi operators — online via WebSockets or instantly offline against 8v8 tactical bots.

[![Play Now](https://img.shields.io/badge/Play_Online-GitHub_Pages-f59e0b?style=for-the-badge&logo=githubpages&logoColor=black)](https://h1177111.github.io/prism-arena/)
[![CI](https://img.shields.io/github/actions/workflow/status/h1177111/prism-arena/ci.yml?branch=main&style=for-the-badge&label=CI)](https://github.com/h1177111/prism-arena/actions/workflows/ci.yml)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-10b981?style=for-the-badge&logo=gnu&logoColor=white)](LICENSE)
[![Three.js](https://img.shields.io/badge/Three.js-WebGL_3D-0ea5e9?style=for-the-badge&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![React 19](https://img.shields.io/badge/React_19-TypeScript-38bdf8?style=for-the-badge&logo=react&logoColor=white)](https://react.dev/)

</div>

---

## Screenshots

| Combat Command Terminal | Operators Armory & Loadouts |
| :---: | :---: |
| ![Combat Title Screen](docs/screenshots/title-combat.png) | ![Operators Armory](docs/screenshots/operators-armory.png) |

| Live 3D Firing Range | 3D Map Vote & Blueprint Lobby |
| :---: | :---: |
| ![3D Firing Range](docs/screenshots/firing-range.png) | ![Siege 3D Map Vote Lobby](docs/screenshots/siege-lobby.png) |

<div align="center">

### Live 8v8 Tactical Breach Combat (PBR Weapons, 14 Unique Operator Kits & Compounds)
![Live Tactical HUD](docs/screenshots/tactical-hud.png)

</div>

---

## Core Features

- **Tactical Breach (8v8, Best of 5):** Round-based Attackers vs. Defenders with a 15s **Prep Phase**, single-life **Action Phase**, side swaps, dual objective sites, and **Prism Breach Charge** arming & defusing.
- **Classic Skirmish (8v8 TDM):** First to 50 tags across revamped compartmented arenas, complete with full squad map voting and operator selection.
- **Destructible Architecture & Rappelling:** Blast through soft breach walls (`G`), shatter glass panes to open sightlines, and scale building exteriors via rappel anchors (`F`).
- **Tactical Movement & Gunplay:** `Q` / `E` angular leaning/peeking, `C` crouch, `Z` / `Ctrl` prone (with true eye-height & hitbox reduction), 3 energy weapons (`Pulse Carbine`, `Scatter Prism`, `Rail Lance`), recoil kick, hit-marker pulse, and dynamic camera shake.
- **Operators & 3D Firing Range:** Dedicated top-bar Armory & live 3D Shooting Range with selectable target distance (`5m` / `10m` / `20m` / `30m`), Bullseye & Dummy modes, real-time scatter plot, accuracy/damage telemetry, and gadget testing.
- **Smart Multi-Floor AI:** Waypoint-graph pathfinding across staircases and breach lanes, tactical stances, objective planting/defusing, and automatic 8v8 squad balancing.
- **Cycles-Baked PBR 3D Art & Performance:** 41 hard-surface `.glb` assets (3 hero FPS weapons with animated bolt/mag pivots, 3 articulated operator rigs, 14 unique operator kits, 10 animated gadgets, and architectural facades/props) paired with seamless WebP PBR maps, static shadow baking, and shared GPU materials.
- **3D Map Vote & Blueprint Spawn Planner:** Accurate 3D PBR arena previews for all 4 sectors with an instant `3D View` / `Blueprint` toggle during Map Vote, followed by interactive floorplan spawn selection.
- **Desktop + Mobile Touch + Offline Mode:** Built-in twin-stick mobile touch HUD (`?touch=1` or auto-detected on phones/tablets), haptic feedback, and seamless client-side 8v8 AI fallback (`?offline=1` or static GitHub Pages builds).

---

## Operator Roster (14 Original Units)

All operators, codenames, and gadgets in Prism Arena are 100% original.

| Operator | Role | Specialty | Signature Gadget (`X`) |
| :--- | :---: | :--- | :--- |
| **Cinder** | `ATK` | Thermal Breacher | **Thermic Charge** — 1.8s fuse thermal canister that blasts enemies and shatters shields & barriers |
| **Torrent** | `ATK` | Hydro-Lance Breacher | **Pressurized Lance** — High-pressure forward shockwave dealing burst damage with knockback |
| **Bulwark** | `ATK` | Tower Shield Vanguard | **Aegis Tower Shield** — Frontal ballistic shield that blocks incoming beams with close-range bash |
| **Visor** | `ATK` | Front-Plate Striker | **Ballistic Faceplate** — Reinforced frontal armor plate enabling aggressive peeks |
| **Tether** | `ATK` | Area Denial Trapper | **Stasis Anchor** — Energy snare that slows and pins roaming defenders |
| **Plate** | `DEF` | Armor Supplier | **Tactical Vest Crate** — Deploys team armor packs granting bonus shielding & damage mitigation |
| **Mender** | `DEF` | Combat Medic | **Restoration Pulse** — Restores squad shield/integrity with brief post-heal resilience |
| **Static** | `DEF` | Signal Jammer | **Disruptor Node** — Jams nearby attacker optics, radar sweeps, and electronic gadgets |
| **Arc** | `DEF` | Perimeter Denial | **Arc Trip-Coil** — Shock emitter protecting doorways and breach lanes |
| **Siphon** | `DEF` | Projectile Interceptor | **Interceptor Pylon** — Automatically zaps incoming thermic & breach payloads |
| **Rampart** | `DEF` | Fortification Engineer | **Holo-Barricade** — Deploys reinforced energy cover across doorways and hallways |
| **Sonar** | `FLX` | Recon Sweeper | **Pulse Sweep** — Pings enemy signatures through walls across the tactical radar |
| **Veil** | `FLX` | Visual Obscurer | **Prism Aerosol Canister** — Deploys a dense refractive smoke cloud to mask plants & pushes |
| **Wraith** | `FLX` | Stealth Flanker | **Phase Shroud** — Cloaks signature from radar sweeps and dampens visual profile |

---

## Maps

| Map | Environment | Highlights |
| :--- | :--- | :--- |
| **Sovereign Annex** | `2F Compound` | 2-story diplomatic compound with exterior balconies, 4 rappel lines, soft breach walls, and Archive/Executive sites |
| **Aegis Foundry** | `2F Plant` | Industrial smelter featuring elevated catwalks, overhead observation glass, and Turbine Core / 2F Overlook |
| **Meridian Estate** | `CQB Manor` | Tight close-quarters manor with shatterable French glass, soft partitions, and Parlor / Gallery sites |
| **Prism Labyrinth** | `Revamped Arena` | Compartmented laser-tag CQB chambers rebuilt to block cross-map spawn sniping and reward flanking |

---

## Controls

| Action | Desktop | Mobile Touch (`?touch=1`) |
| :--- | :--- | :--- |
| **Move / Sprint** | `W A S D` + `Shift` | Left Virtual Joystick (push outer ring to sprint) |
| **Aim / Fire** | Mouse / `← →` · Left Click | Right-side drag aim · `FIRE` button |
| **Peek Left / Right** | `Q` / `E` | `PK-L` / `PK-R` toggle buttons |
| **Crouch / Prone / Jump** | `C` · `Z` (or `Ctrl`) · `Space` | `DUCK` · `PRN` · `JUMP` buttons |
| **Weapons / Vent Reload** | `1` `2` `3` · `R` | Weapon cycler & `VENT` button |
| **Operator Gadget** | `X` | `TECH` button |
| **Breach Charge** | `G` | `BREACH` button |
| **Rappel / Plant / Defuse** | `F` | `ACT` context button |
| **Scoreboard / Pause** | `Tab` · `P` / `Esc` | Top-right HUD menu |

---

## Quick Start (Local Multiplayer & Dev)

Requires **Node.js 20+**.

```bash
git clone https://github.com/h1177111/prism-arena.git
cd prism-arena
npm install
npm run dev
```

Open **`http://localhost:3000`** in your browser. The local Express + WebSocket server runs live multiplayer rooms and automatically fills empty slots up to 8v8 with bots.

### Useful Scripts

```bash
npm run dev          # Full-stack dev server (Express + WebSockets + Vite on :3000)
npm run lint         # TypeScript type-check (tsc --noEmit)
npm test             # Run all 32 unit tests (arena, tactical, simulation, animations, mobile)
npm run build        # Production web bundle
npm run build:pages  # Static offline-ready bundle for GitHub Pages (./ base path + 8v8 AI)
```

---

## Play Online (GitHub Pages) & Releases

This repo ships with ready-to-run GitHub Actions workflows in `.github/workflows/`:

1. **Instant Playable GitHub Website (`deploy-pages.yml`):**
   - Go to **Settings → Pages → Build and deployment → Source** and pick **GitHub Actions**.
   - Every push to `main` automatically builds the static offline-enabled 8v8 bundle (`npm run build:pages`) and publishes your live playable game at **[https://h1177111.github.io/prism-arena/](https://h1177111.github.io/prism-arena/)**.
   - Zero backend required — static hosts automatically boot into local 8v8 AI mode with zero console errors.
2. **Automated Game Releases (`release.yml`):**
   - Push a version tag (`git tag v1.0.0 && git push origin v1.0.0`) or run **Actions → Build & Publish Game Release → Run workflow**.
   - CI runs `npm run lint` + `npm test`, packages playable `.zip` and `.tar.gz` bundles, and publishes a GitHub Release with changelog notes automatically.
3. **Continuous Integration (`ci.yml`):**
   - Runs TypeScript checks, all unit tests, production build, and Pages build on every push and pull request.

See [CHANGELOG.md](CHANGELOG.md) for release history and [CONTRIBUTING.md](CONTRIBUTING.md) if you want to mod or contribute.

---

## Project Architecture

```text
├── server.ts                  # Express + WebSocket multiplayer game server
├── src/
│   ├── shared/                # Pure deterministic engine shared by server & offline client
│   │   ├── arena.ts           # Physics, AABB collision, raycasts, stances, lean & nav-graph pathfinding
│   │   ├── maps.ts            # 4 multi-floor maps (boxes, soft walls, glass, ramps, rappels, navNodes)
│   │   ├── operators.ts       # 14 original copyright-safe operators & gadget definitions
│   │   ├── matchSimulation.ts # Authoritative 8v8 rounds, planting/defusing, gadgets, and bot AI
│   │   └── types.ts           # Shared protocol & state contracts
│   ├── game/                  # Client-side Three.js 3D engine, models, Firing Range & Web Audio
│   └── components/            # Sci-fi HUD, Combat Terminal, Operators & Range tab, Blueprint Lobby
├── docs/                      # Banner art & captured live screenshots
└── .github/workflows/         # CI, GitHub Pages deploy, and tagged Release packaging
```

---

## License

**GNU General Public License v3.0 (GPL-3.0)** — see [LICENSE](LICENSE).

Everyone is free to run, study, fork, mod, break, and redistribute this code under the terms of the GNU GPL v3.0.
