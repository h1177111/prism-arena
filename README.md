<div align="center">

![Prism Arena Banner](docs/banner.svg)

# PRISM ARENA

**A browser-native 3D Tactical Breach & Laser Skirmish FPS built with Three.js, React 19, TypeScript, WebSockets, and `node:sqlite`.**
Breach 6 multi-floor compounds, carve soft-wall sightlines, rappel upside-down across facades, drone sites, and master 20 original operators across 5v5 Tactical Breach and 8v8 Classic Skirmish — online with persistent accounts & Ranked MMR or instantly offline against bots.

[![Play Now](https://img.shields.io/badge/Play_Online-GitHub_Pages-f59e0b?style=for-the-badge&logo=githubpages&logoColor=black)](https://h1177111.github.io/prism-arena/)
[![Season](https://img.shields.io/badge/Current_Release-Y1S1_Prism_Breach-eab308?style=for-the-badge)](CHANGELOG.md)
[![CI](https://img.shields.io/github/actions/workflow/status/h1177111/prism-arena/ci.yml?branch=main&style=for-the-badge&label=CI)](https://github.com/h1177111/prism-arena/actions/workflows/ci.yml)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-10b981?style=for-the-badge&logo=gnu&logoColor=white)](LICENSE)
[![Three.js](https://img.shields.io/badge/Three.js-WebGL_3D-0ea5e9?style=for-the-badge&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![React 19](https://img.shields.io/badge/React_19-TypeScript-38bdf8?style=for-the-badge&logo=react&logoColor=white)](https://react.dev/)

</div>

---

## Live Release: Year 1 · Season 1 (`Y1S1` — *Prism Breach*)

Prism Arena uses a **Year & Season** live-update model for all future releases:

| Cadence | Naming / Tag | Scope |
| :--- | :--- | :--- |
| **New Year (Major Update)** | `Y2S1`, `Y3S1`, … (`v2.0.0`, `v3.0.0`) | Massive overhaul — core engine, destruction/physics systems, flagship modes, major map/UI redesigns, and ranked year reset |
| **New Season (Minor Update)** | `Y1S2`, `Y1S3`, `Y1S4`, … (`v1.3.0`, `v1.4.0`) | Seasonal drop — new original operators, map additions or reworks, seasonal progression track & cosmetics, ranked split, and meta balance |
| **Mid-Season / Hotfix** | `Y1S1.x` (`v1.2.1`, …) | Targeted balance tuning, bug fixes, anti-cheat/stability patches, and performance refinements |

> **Current baseline:** **`Y1S1` (*Prism Breach* · `v1.2.0`)** — the complete foundation featuring 20 original operators, 6 multi-floor maps, full Tactical Breach + Classic Skirmish modes, persistent accounts/Ranked progression, and 165 FPS WebGL optimization.

---

## Screenshots

| Tactical Briefing Room | Operators & Weapon Lab |
| :---: | :---: |
| ![Combat Title Screen](docs/screenshots/title-combat.png) | ![Operators Armory](docs/screenshots/operators-armory.png) |

| Live 3D Firing Range | 3D Map Vote & Blueprint Lobby |
| :---: | :---: |
| ![3D Firing Range](docs/screenshots/firing-range.png) | ![Siege 3D Map Vote Lobby](docs/screenshots/siege-lobby.png) |

<div align="center">

### Live Tactical Breach Combat (PBR Weapons, 20 Unique Operator Kits & 6 Multi-Floor Compounds)
![Live Tactical HUD](docs/screenshots/tactical-hud.png)

</div>

---

## Core Features

- **Tactical Breach (5v5 — Bomb, Secure Zone & VIP Extraction):** Full Siege-inspired round loop with Map Vote, Operator Bans, 4-step pre-round planning (`LOCATIONS — OPERATORS — LOADOUT — READY`), side-locked Attack/Defense + Flex rosters, Prep & Action phases, hidden bomb sites discovered by drones, overtime side swaps, Reverse Friendly Fire (RFF), DBNO/revive, and 1-tap headshots.
- **Playlists & Custom Match Rules:** Play **Quick Match**, **Unranked**, **Ranked**, **Versus Bots** (Recruit / Tactical / Veteran AI), **Private / Custom Rooms** (configurable objective mode, rounds to win, overtime, timers, bans, friendly fire, and map pool), **Firing Range**, and **Interactive Tutorial**.
- **Classic Skirmish (8v8 TDM):** Fast-paced, first-to-50 arena laser skirmish across all sectors, completely separate from Tactical Breach rules.
- **Destruction, Reinforcement & Vertical Play:** Bullet-level soft-wall penetration & shaped breach holes, destructible wooden doorway/window barricades, walkable floor hatches, a shared **10-reinforcement defender pool**, and hard-breach vs. wall-denial counter-play (`Cinder` / `Hard Breach` vs. `Volt` / `Quell`).
- **Siege-Feel Rappelling, Vaulting & Movement:** Full exterior rappelling with braided 3D kernmantle ropes and rooftop parapet clamps, planar wall walk/sprint/ADS, `[C]` 180° upside-down inverted rappel, 90° corner wraps, rooftop crest-over, feet-first window breach & hot-breach swing-in, 3-phase cover vault/mantle & window-sill vaults, `Q`/`E` lean with `<= 2 cm` 1P/3P head-hitbox parity, crouch/prone stances, and chambered `+1` tactical reloads.
- **Drones, Security Cameras & LOS Gadgets:** Server-simulated visible & shootable attacker recon drones with ground-level drone vents, destructible CCTV security cameras & sticky cams, yellow/red ping scanning, LOS-enforced gadgets with counter relationships, and wall-aware audio occlusion.
- **Accounts, Career Hub, Season 01 & Ranked:** Persistent `node:sqlite` backend with salted `scrypt` password hashing and HMAC-SHA256 HTTP-only session cookies, Clearance Level XP, **Season 01 · Prism Breach** 10-tier unlock track, Daily Challenges, per-operator career stats, global Leaderboards, and 7 Ranked tiers (`Prism Bronze` → `Apex Prism`) with placement matches & MMR.
- **Live 3D Menus & Visual Loadout Customizer:** Full-screen 3D Briefing Room with idle-breathing featured operator, zero-scroll 5×4 original SVG operator emblem grid, live 3D weapon turntable (`Pulse Carbine`, `Scatter Prism`, `Rail Lance`) with visual optics/barrels/grips/underbarrels, replay killcam, spectator switcher, and `[F8]` 22-pose 3P Debug Viewer.
- **Engineered for Performance (165 FPS):** Skinned-mesh combatant batching & GLB instancing (`118–139` draw calls in Tactical Breach, `158` in 8v8 Classic Skirmish), complete GPU disposal across map switches, spatial broad-phase + DDA raycast simulation (`0.14 ms` p95 tick), code-split Vite 8 bundle (`121 KB` gzip main entry), and Desktop + Mobile Touch (`?touch=1`) + Offline AI (`?offline=1`) support.

---

## Operator Roster (20 Original Units)

All operators, codenames, emblems, silhouette kits, and gadgets in Prism Arena are 100% original. In Tactical Breach, **Attackers** select from `ATK + FLX` (10 units) and **Defenders** select from `DEF + FLX` (13 units).

| Operator | Role | Speed / Armor | Specialty | Signature Gadget (`X`) |
| :--- | :---: | :---: | :--- | :--- |
| **Cinder** | `ATK` | `2 / 2` | Thermal Breacher | **Thermic Charge** — 1.8s-fuse hard-breach canister that destroys reinforced walls, hatches & shields |
| **Torrent** | `ATK` | `3 / 1` | Hydro-Lance Breacher | **Pressurized Lance** — Focused 14m hydro-shock pulse dealing burst damage with knockback |
| **Bulwark** | `ATK` | `1 / 3` | Tower Shield Vanguard | **Aegis Tower Shield** — Frontal hardlight shield (180 durability) with close-range shove |
| **Visor** | `ATK` | `3 / 1` | Front-Plate Striker | **Ballistic Faceplate** — Agile frontal armor plate absorbing 65 frontal damage for 8s |
| **Tether** | `ATK` | `2 / 2` | Gravity Trapper | **Stasis Anchor** — Snare trap slowing nearby enemies by 45% and locking sprint/jump |
| **Quell** | `ATK` | `2 / 2` | Anti-Gadget EMP | **EMP Disruptor Orb** — 0.9s EMP orb disabling and destroying defender electronics & cameras in 6.5m |
| **Glint** | `ATK` | `2 / 2` | Ranged Soft Breacher | **Breach Mortar** — Delayed soft-breach shell shattering soft walls, barricades, shields & wire from range |
| **Plate** | `DEF` | `1 / 3` | Armor Supplier | **Tactical Vest Crate** — Team armor crate granting +35 shielding and 15% damage mitigation |
| **Mender** | `DEF` | `2 / 2` | Combat Medic | **Restoration Pulse** — Restorative nano-dart healing allies (or self) for +45 vitality with brief resilience |
| **Static** | `DEF` | `2 / 2` | Signal Jammer | **Disruptor Node** — 7.5m jammer scrambling attacker radar, locking gadgets, and interrupting plants |
| **Arc** | `DEF` | `2 / 2` | Perimeter Shock | **Arc Trip-Coil** — High-voltage lane coils zapping intruders for 18 damage and slowing movement |
| **Siphon** | `DEF` | `1 / 3` | Active Interceptor | **Interceptor Pylon** — Automated turret intercepting incoming thermal charges & canisters |
| **Rampart** | `DEF` | `1 / 3` | Barrier Architect | **Holo-Barricade** — Deployable 2.8m hardlight waist-cover barrier (140 HP) blocking laser fire |
| **Volt** | `DEF` | `3 / 1` | Wall Denial Specialist | **Shock Clamp** — Electrifies reinforced walls & hatches to destroy breach charges on contact |
| **Prism** | `DEF` | `2 / 2` | Optic Recon Defender | **Optic Sticky Cam** — Deploys 2 extra destructible wide-angle sticky cameras on walls or ceilings |
| **Snare** | `DEF` | `2 / 2` | Doorway Trap Specialist | **Laser Trip-Mine** — Doorway LOS laser mine dealing 50 blast damage when crossed |
| **Aegis** | `DEF` | `1 / 3` | Cryo Area Anchor | **Cryo-Mist Valve** — Frost canister slowing attackers in LOS by 45% to stall plants and pushes |
| **Sonar** | `FLX` | `2 / 2` | Intel & Motion Recon | **Pulse Sweep** — 28m recon wave revealing enemy positions to the squad for 5s |
| **Veil** | `FLX` | `3 / 1` | Optic Concealment | **Prism Aerosol Canister** — Dense 5.5m optical smoke cloud for 10s masking plants & rotations |
| **Wraith** | `FLX` | `3 / 1` | Phase Infiltrator | **Phase Shroud** — Cloaks silhouette for 7.5s with silent footsteps (shimmers on fire/hit) |

---

## Maps (6 Multi-Floor Sectors)

Every Tactical Breach map includes paired multi-floor objective sites, walkable floor hatches, soft walls & barricades, 4+ exterior rappel facades with 90° corner wraps & aligned rappel windows, 3+ ground drone vents, fixed security cameras, and live 1F/2F/EXT room compass callouts.

| Map | Environment | Highlights |
| :--- | :--- | :--- |
| **Sovereign Annex** | `2F Diplomatic Compound` | Exterior balconies, 4 rappel facades, soft interior breach lanes, and Archive / Executive bomb sites |
| **Aegis Foundry** | `2F Industrial Smelter` | Elevated catwalks, overhead observation glass, vertical hatches, and Turbine Core / 2F Overlook |
| **Meridian Estate** | `2F CQB Manor` | Close-quarters manor with shatterable French glass, soft partitions, and Parlor / Gallery sites |
| **Prism Labyrinth** | `Compartmented Arena` | Multi-level laser-tag CQB compound with elevated core walkways, exterior window rappels, and tight flanks |
| **Vanguard Harbor** | `2F Coastal Research Vault` | Harbor pier bulkheads, Cargo Vault (1F) & Telemetry Bridge (2F), vertical hatches, and pier rappel flanks |
| **Solstice Observatory** | `2F Alpine Relay Chalet` | Skylight Dome Deck (2F) & Cryo Lab (1F), snow-ridge exterior approaches, and multi-angle rappel windows |

---

## Controls

| Action | Desktop | Mobile Touch (`?touch=1`) |
| :--- | :--- | :--- |
| **Move / Sprint** | `W A S D` + `Shift` | Left Virtual Joystick (push outer ring to sprint) |
| **Aim / ADS / Fire** | Mouse · Right Click (ADS) · Left Click | Right-side drag aim · `ADS` / `FIRE` buttons |
| **Peek Left / Right** | `Q` / `E` | `PK-L` / `PK-R` toggle buttons |
| **Crouch / Prone / Vault** | `C` · `Z` (or `Ctrl`) · `Space` | `DUCK` · `PRN` · `JUMP` buttons |
| **Weapons / Reload / Melee** | `1` `2` `3` · `R` · `V` | Weapon cycler · `RELOAD` / `MELEE` |
| **Signature / Secondary Gadget** | `X` · `G` | `TECH` · `BREACH` buttons |
| **Interact / Reinforce / Plant / Defuse** | Hold `F` | `ACT` context button |
| **Rappel / Invert / Window Breach** | Hold `Space` or `F` on facade · `C` to invert · `Space` to enter | Context `RAPPEL` / `INVERT` controls |
| **Drone / Security Cameras / Ping** | `5` / `6` · `Z` / Middle Click | HUD tactical utility buttons |
| **Scoreboard / Pause / Pose Viewer** | `Tab` · `Esc` · `F8` (3P Pose Debug) | Top-right HUD menu |

---

## Quick Start (Local Multiplayer & Dev)

Requires **Node.js 22+** (uses built-in `node:sqlite` for local account, career, and Ranked persistence).

```bash
git clone https://github.com/h1177111/prism-arena.git
cd prism-arena
npm install
npm run dev
```

Open **`http://localhost:3000`** in your browser. The local Express + WebSocket + SQLite server runs live multiplayer rooms, accounts, Ranked MMR, and bots automatically.

### Useful Scripts

```bash
npm run dev               # Full-stack dev server (Express + WebSockets + SQLite + Vite on :3000)
npm run lint              # TypeScript type-check (tsc --noEmit)
npm test                  # Run all 123 unit tests (physics, traversal, rappel, gadgets, Phase 7-9, server)
npm run build             # Production web bundle (code-split Vite 8 build)
npm run build:pages       # Static offline-ready bundle for GitHub Pages (./ base path + local AI)
npm run balance:tactical  # Headless 6-map Tactical Breach ATK/DEF & objective balance runner
npm run gauntlet:tactical # Full 6-map movement, rappel, vault, bot stuck & mechanics audit harness
npm run perf:benchmark    # Simulation p95 tick, snapshot JSON & dist bundle size benchmark
```

---

## Play Online (GitHub Pages) & Releases

This repo ships with automated GitHub Actions workflows in `.github/workflows/`:

1. **Instant Playable GitHub Website (`deploy-pages.yml`):**
   - Every push to `main` automatically builds the static offline-enabled bundle (`npm run build:pages`) and publishes the playable game at **[https://h1177111.github.io/prism-arena/](https://h1177111.github.io/prism-arena/)**.
   - Zero backend required — static hosts automatically boot into local AI mode with zero console errors.
2. **Seasonal & Yearly Game Releases (`release.yml`):**
   - Tag seasonal or yearly milestones (e.g. `git tag v1.2.0 && git push origin v1.2.0`) or trigger **Actions → Build & Publish Game Release**.
   - CI validates `npm run lint` + `npm test`, packages playable `.zip` and `.tar.gz` bundles, and publishes a GitHub Release automatically.
3. **Continuous Integration (`ci.yml`):**
   - Runs TypeScript checks, all 123 unit tests, production build, and GitHub Pages build on every push and pull request.

See [CHANGELOG.md](CHANGELOG.md) for the full release history and seasonal roadmap, and [CONTRIBUTING.md](CONTRIBUTING.md) if you want to mod or contribute.

---

## Project Architecture

```text
├── server.ts                  # Express + WebSocket multiplayer server & REST account API
├── scripts/
│   ├── balanceTactical.ts     # Headless 6-map ATK/DEF & objective balance simulator
│   ├── gauntletTactical.ts    # Movement, rappel, vault, continuity, bot & mechanics audit suite
│   └── perfBenchmark.ts       # Simulation tick CPU, snapshot payload & bundle size profiler
├── src/
│   ├── shared/                # Deterministic engine shared by server & offline client
│   │   ├── arena.ts           # Spatial grid collision, DDA raycasts, stances, lean & nav-graph
│   │   ├── maps.ts            # 6 multi-floor maps (boxes, soft walls, hatches, rappels, vents, rooms)
│   │   ├── operators.ts       # 20 original operators, side-locked rosters & gadget definitions
│   │   ├── matchSimulation.ts # Authoritative 5v5 Tactical Breach & 8v8 Classic Skirmish + bot AI
│   │   ├── rappel.ts          # Siege-style planar wall rappel, invert, corner wrap & window swing-in
│   │   ├── traversal.ts       # 3-phase cover vault, tall mantle & window-sill vault trajectories
│   │   ├── destruction.ts     # Bullet penetration, shaped breach holes, reinforcement & barricades
│   │   ├── gunplay.ts         # Recoil, ADS, damage falloff, chambered +1 reloads & attachments
│   │   ├── gadgets.ts         # LOS-enforced operator gadgets & counter matrix
│   │   ├── intel.ts           # Recon drones, security cameras, yellow/red pings & audio occlusion
│   │   ├── progression.ts     # Clearance XP, Season 01 track, Ranked MMR tiers & custom match rules
│   │   └── types.ts           # Shared WebSocket protocol & snapshot contracts
│   ├── server/                # Room manager, WebSocket transport, SQLite DB, scrypt auth & API router
│   ├── game/                  # Three.js engine, skinned-mesh/instanced PBR models, audio & local session
│   └── components/            # Tactical Briefing Room, 4-step Lobby, Visual Loadout, Career Hub & HUD
├── docs/                      # Banner art & captured live screenshots
└── .github/workflows/         # CI, GitHub Pages deploy, and tagged Release packaging
```

---

## License

**GNU General Public License v3.0 (GPL-3.0)** — see [LICENSE](LICENSE).

Everyone is free to run, study, fork, mod, break, and redistribute this code under the terms of the GNU GPL v3.0.
