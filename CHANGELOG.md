# Changelog

All notable releases and gameplay milestones for **Prism Arena** are documented here.

## [v1.1.0] — PBR 3D Art, Operator Kits & Tactical Animation Overhaul

### Added
- **PBR-Baked First-Person Weapons:** Mounted dedicated `weapon_pulse.glb`, `weapon_scatter.glb`, and `weapon_rail.glb` hero viewmodels onto the live `BoltSlide`, `MagazineCore`, `MuzzlePoint`, `HeatVent`, `TeamCore`, and translucent `OpticGlass` pivots with full recoil, 4-stage reload venting, sprint cant, and muzzle flash support.
- **Articulated PBR Operators:** Integrated `player_striker.glb`, `player_marksman.glb`, and `player_bastion.glb` across the full procedural limb hierarchy (`BodyPivot`, `LegL`/`ShinL`, `LegR`/`ShinR`, `Torso`, `Head`, `ArmL`, `ArmR`, `WeaponMount`) with runtime Cobalt/Crimson `TeamEmissive` tinting and impact hit-flashing.
- **14 Unique Operator Kits:** Wired every operator's bespoke `op_kit_<operatorId>.glb` (`HeadGear`, `BackRig`, `WeaponMod`, and Bulwark's deployable `TowerShield`) in both live matches and the Firing Range Combat Dummy.
- **10 Animated PBR Tactical Gadgets:** Mounted `gadget_*.glb` models across deployed operator gadgets and the planted Prism Breach Charge with live `SpinNode`, `TurretHead`, `PulseCore`, and `LidPivot` animations.
- **Seamless PBR Map Textures & Architectural Assets:** Applied tileable `BaseColor` / `Normal` / `ORM` (`aoMap`, `roughnessMap`, `metalnessMap`) WebP texture sets from `public/textures/`, upgraded `cover_module.glb` and `center_spire.glb`, persistent `arch_window_frame.glb` surrounds, modular interior/rooftop props, and 1:1 exterior facade overlays (`map_annex_facade.glb`, `map_foundry_facade.glb`, `map_estate_facade.glb`) while preserving exact `src/shared/maps.ts` collision, breaching, and glass sightlines.

### Changed
- **Safe Shared GPU Resource Disposal:** Cloned GLB templates preserve cached GPU geometries across map hot-swaps, round resets, and respawns while cleanly disposing per-instance materials and PBR texture clones.

## [v1.0.0] — Tactical Breach & Operators Firing Range

### Added
- **Tactical Breach (8v8 Round-Based Mode):** Best-of-5 Attackers vs. Defenders loop with Prep Phase, single-life Action Phase, side swaps, and Prism Breach Charge arming/defusing across dual objective sites.
- **Map Vote & Blueprint Deploy Lobby:** Interactive squad map voting with bots, blueprint spawn-point selection, and live operator roster switching available across both Tactical Breach and Classic Skirmish.
- **14 Original Operators:** Cinder, Torrent, Bulwark, Visor, Tether, Plate, Mender, Static, Arc, Siphon, Rampart, Sonar, Veil, and Wraith — each with bespoke 3D world gadgets, tactical mechanics, and procedural audio.
- **4 Multi-Floor Maps:** *Sovereign Annex*, *Aegis Foundry*, *Meridian Estate*, and revamped *Prism Labyrinth* featuring destructible soft walls, shatterable glass panes, interior staircases, and exterior rappel anchors.
- **Operators & 3D Firing Range Tab:** Dedicated top-bar Armory & live 3D Shooting Range with selectable target distance (`5m` / `10m` / `20m`), live hit counter, weapon switching, gadget test bay, and instant operator swap.
- **Tactical Movement & Gunplay:** `Q` / `E` angular leaning/peeking, `C` crouch, `Z` / `Ctrl` prone with real hitbox & eye-height reduction, exterior rappelling (`V`), dynamic hit-marker animations, screen shake, and recoil impulse.
- **Smarter AI & Navigation:** Multi-floor waypoint graph pathfinding across all 4 maps, stance-aware bots, objective planting/defusing, and frame-rate-friendly spatial checks.
- **Mobile & Offline Playability:** Responsive touch controls (virtual twin-stick, fire, jump, crouch, prone, peek, gadget, interact), haptic feedback, and seamless client-side 8v8 AI fallback for static hosting (GitHub Pages) and future Capacitor APK builds.
- **Open Source (GNU GPL v3.0):** Full GPL-3.0 license, CI workflow, automated GitHub Pages deployment, and tagged GitHub Releases.
