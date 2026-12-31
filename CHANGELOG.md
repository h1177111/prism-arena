# Changelog

All notable releases and seasonal updates for **Prism Arena** are documented here.

## Release Cadence (Years & Seasons)
Starting after **Year 1 · Season 1 (`Y1S1` — *Prism Breach*)**, every Prism Arena update follows a Siege-style **Year & Season** cadence:
- **New Year (`Y2S1`, `Y3S1`, … / Major `vX.0.0`):** Major engine, mode, physics/destruction, or visual overhaul + new year theme and ranked reset.
- **New Season (`Y1S2`, `Y1S3`, `Y1S4`, … / Minor `vX.Y.0`):** Seasonal content & balance drop — new original operators, map additions or reworks, seasonal progression track & cosmetics, and ranked split.
- **Mid-Season / Patch (`Y1S1.x` / Patch `vX.Y.Z`):** Hotfixes, targeted balance tuning, stability, and performance patches.

---

## [v1.2.0 / Y1S1] — Year 1, Season 1: *Prism Breach*

The complete Year 1 launch milestone bringing Tactical Breach to full 5v5 competitive parity alongside untouched 8v8 Classic Skirmish, persistent accounts & Ranked progression, 20 original operators, 6 multi-floor maps, Siege-feel rappelling/vaulting, and 165 FPS WebGL optimization.

### Added
- **20 Original Operators (Side-Locked Attack/Defense + Flex):** Expanded the roster from 14 to 20 with **Quell** (EMP Disruptor Orb), **Glint** (Breach Mortar), **Volt** (Shock Clamp), **Prism** (Optic Sticky Cam), **Snare** (Laser Trip-Mine), and **Aegis** (Cryo-Mist Valve), complete with 20 bespoke SVG emblems, GLB silhouette kits, LOS-enforced counter matrix, and Siege side-locked selection (`ATK + FLX` vs `DEF + FLX`).
- **6 Multi-Floor Tactical Breach Maps:** Refined **Sovereign Annex**, **Aegis Foundry**, **Meridian Estate**, and **Prism Labyrinth**, and added 2 original 2-story sectors — **Vanguard Harbor** (Coastal Research Vault) and **Solstice Observatory** (Alpine Relay Chalet) — each with paired multi-floor sites, walkable hatches, soft walls, wooden barricades, 4+ exterior rappel facades with 90° corner wraps & aligned rappel windows, 3+ drone vents, fixed cameras, and live 1F/2F/EXT room callouts.
- **5v5 Tactical Breach Match Flow, Destruction & Intel:** Added Prep/Action/Overtime flow, Map Vote, Operator Bans, hidden sites discovered via visible/shootable recon drones, shared 10-reinforcement defender pool, bullet-level soft-wall penetration & shaped breach holes, wooden barricade bullet/melee destruction, DBNO/revive, 1-tap headshots, Reverse Friendly Fire (RFF), destructible CCTV cams, yellow/red ping scans, and wall-aware audio occlusion.
- **Siege-Feel Rappelling & 3-Phase Vaulting:** Overhauled exterior rappelling with braided 3D kernmantle ropes & rooftop parapet clamps, planar wall traversal/sprint/ADS, `[C]` 180° inverted rappel, 90° corner wraps, rooftop crest-over, feet-first window breach & hot-breach swing-in, zero-boost mid-wall detach, and smooth 3-phase cover vault, tall mantle, and window-sill vault trajectories with 1P weapon dip.
- **Full-Screen 3D Tactical Briefing Room & UI Overhaul:** Added live 3D Command Briefing Room main menu, connected 4-step `LOCATIONS — OPERATORS — LOADOUT — READY` lobby flow, zero-scroll 5×4 emblem grid, visual SVG weapon loadout customizer + live 3D weapon preview, decluttered Blue vs. Yellow HUD, killcam/replay, spectator switcher, saved settings, interactive tutorial, and `[F8]` 22-pose 3P Debug Viewer (`<= 2 cm` 1P/3P head-hitbox parity).
- **Accounts, Progression, Ranked, Leaderboards & Modes:** Added persistent `node:sqlite` backend with salted `scrypt` authentication and HMAC-SHA256 HTTP-only sessions, Career Hub, Clearance Level XP, **Season 01 · Prism Breach** 10-tier unlock track, Daily Challenges, 7 original Ranked tiers (`Prism Bronze` → `Apex Prism`) with placement matches & MMR, global Leaderboards, Custom Match rules, Recruit/Tactical/Veteran bot difficulties, plus **Secure Zone** and **VIP Extraction** modes.
- **Automated Verification & Benchmark Tooling:** Expanded automated coverage to **123 unit tests** and added `scripts/balanceTactical.ts`, `scripts/gauntletTactical.ts`, and `scripts/perfBenchmark.ts`.

### Changed & Optimized
- **WebGL Rendering & GPU Memory (`-53%` to `-69%` Draw Calls, 165 FPS):** Batched 9-joint articulated combatants into 2 cached `SkinnedMesh` draw calls, instanced repeated cover/window/prop GLBs via `InstancedMesh` (`118–139` draw calls in Tactical Breach, `158` in Classic Skirmish 8v8), deferred breach cutout surfaces lazily, and eliminated GPU memory leaks across map switches (`+1.6%` texture delta / `+3.0%` geometry delta across 3 switches).
- **Simulation & Network Hot Paths (`-89%` Tactical p95 Tick CPU):** Added `BoxSpatialGrid` broad-phase collision & Amanatides–Woo DDA raycasts, bounded cached dynamic Floyd–Warshall nav tables, shared per-tick ally LOS, copy-on-write snapshot quantization, and serialize-once WebSocket broadcasting (`1.25 ms → 0.14 ms` Tactical p95 tick; `-84.6%` 10-human snapshot CPU).
- **Bundle & React HUD (`-71.7%` Main Entry JS):** Added Vite 8 vendor chunk splitting (`three`, `react`, `motion`), lazy-loaded non-initial modals & offline session fallback (`1,614 KB → 457 KB` raw / `415 KB → 121 KB` gzip), and split `GameHud` into narrow `React.memo` slices.
- **Smart Tactical Bot AI (`0.00%` Stuck Rate, `0.0%` Timeouts):** Eliminated bot navigation hotspots, friendly-fire suicides, and barricade stalls; added Prep droning, concurrent reinforcements, hard-breach usage, post-plant retake/defuse priority, and interior-only roamer patrols.

---

## [v1.1.0] — PBR 3D Art, Operator Kits & Tactical Animation Overhaul

### Added
- **PBR-Baked First-Person Weapons:** Mounted dedicated `weapon_pulse.glb`, `weapon_scatter.glb`, and `weapon_rail.glb` hero viewmodels onto the live `BoltSlide`, `MagazineCore`, `MuzzlePoint`, `HeatVent`, `TeamCore`, and translucent `OpticGlass` pivots with full recoil, 4-stage reload venting, sprint cant, and muzzle flash support.
- **Articulated PBR Operators:** Integrated `player_striker.glb`, `player_marksman.glb`, and `player_bastion.glb` across the full procedural limb hierarchy (`BodyPivot`, `LegL`/`ShinL`, `LegR`/`ShinR`, `Torso`, `Head`, `ArmL`, `ArmR`, `WeaponMount`) with runtime Cobalt/Crimson `TeamEmissive` tinting and impact hit-flashing.
- **14 Unique Operator Kits:** Wired every operator's bespoke `op_kit_<operatorId>.glb` (`HeadGear`, `BackRig`, `WeaponMod`, and Bulwark's deployable `TowerShield`) in both live matches and the Firing Range Combat Dummy.
- **10 Animated PBR Tactical Gadgets:** Mounted `gadget_*.glb` models across deployed operator gadgets and the planted Prism Breach Charge with live `SpinNode`, `TurretHead`, `PulseCore`, and `LidPivot` animations.
- **Seamless PBR Map Textures & Architectural Assets:** Applied tileable `BaseColor` / `Normal` / `ORM` (`aoMap`, `roughnessMap`, `metalnessMap`) WebP texture sets from `public/textures/`, upgraded `cover_module.glb` and `center_spire.glb`, persistent `arch_window_frame.glb` surrounds, modular interior/rooftop props, and 1:1 exterior facade overlays (`map_annex_facade.glb`, `map_foundry_facade.glb`, `map_estate_facade.glb`) while preserving exact `src/shared/maps.ts` collision, breaching, and glass sightlines.

### Changed
- **Safe Shared GPU Resource Disposal:** Cloned GLB templates preserve cached GPU geometries across map hot-swaps, round resets, and respawns while cleanly disposing per-instance materials and PBR texture clones.

---

## [v1.0.0] — Tactical Breach & Operators Firing Range

### Added
- **Tactical Breach (8v8 Round-Based Mode):** Best-of-5 Attackers vs. Defenders loop with Prep Phase, single-life Action Phase, side swaps, and Prism Breach Charge arming/defusing across dual objective sites.
- **Map Vote & Blueprint Deploy Lobby:** Interactive squad map voting with bots, blueprint spawn-point selection, and live operator roster switching available across both Tactical Breach and Classic Skirmish.
- **14 Original Operators:** Cinder, Torrent, Bulwark, Visor, Tether, Plate, Mender, Static, Arc, Siphon, Rampart, Sonar, Veil, and Wraith — each with bespoke 3D world gadgets, tactical mechanics, and procedural audio.
- **4 Multi-Floor Maps:** *Sovereign Annex*, *Aegis Foundry*, *Meridian Estate*, and revamped *Prism Labyrinth* featuring destructible soft walls, shatterable glass panes, interior staircases, and exterior rappel anchors.
- **Operators & 3D Firing Range Tab:** Dedicated top-bar Armory & live 3D Shooting Range with selectable target distance (`5m` / `10m` / `20m`), live hit counter, weapon switching, gadget test bay, and instant operator swap.
- **Tactical Movement & Gunplay:** `Q` / `E` angular leaning/peeking, `C` crouch, `Z` / `Ctrl` prone with real hitbox & eye-height reduction, exterior rappelling, dynamic hit-marker animations, screen shake, and recoil impulse.
- **Smarter AI & Navigation:** Multi-floor waypoint graph pathfinding across all 4 maps, stance-aware bots, objective planting/defusing, and frame-rate-friendly spatial checks.
- **Mobile & Offline Playability:** Responsive touch controls (virtual twin-stick, fire, jump, crouch, prone, peek, gadget, interact), haptic feedback, and seamless client-side AI fallback for static hosting (GitHub Pages).
- **Open Source (GNU GPL v3.0):** Full GPL-3.0 license, CI workflow, automated GitHub Pages deployment, and tagged GitHub Releases.
