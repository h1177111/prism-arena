# Prism Arena — 3D Asset & Blender MCP Handoff

## 1. Tech Stack & Project Overview
- **Game:** Prism Arena — 8v8 Tactical Breach & Defend (R6-inspired) + Classic Skirmish FPS
- **Stack:** TypeScript, React 19, Vite, Express + `ws`, Three.js (`GLTFLoader` + `MeshStandardMaterial`)
- **Asset Folder:** `public/models/` (loaded at runtime via `${import.meta.env.BASE_URL}models/<file>.glb`)
- **3D Scene & Rig Code:** `src/game/models.ts`, `src/game/animations.ts`, `src/game/LaserArenaEngine.ts`
- **Map Geometry & Collision Truth:** `src/shared/maps.ts` (4 maps: `annex` — Sovereign Annex, `foundry` — Aegis Foundry, `estate` — Meridian Estate, `labyrinth` — Prism Labyrinth)

---

## 2. World Scale, Coordinate System & Hard Rules
- **Units:** `1 Blender unit = 1 meter = 1 Three.js unit` (Right-Handed, **Y-Up** on glTF export; Blender Z-Up auto-converts when exporting glTF/GLB with `+Y Up` enabled).
- **Forward Direction:** **`-Z` is forward** for all characters, weapons, and viewmodels.
- **Character Proportions:** Total standing height `1.82 m` (`0.0 m` soles of boots on origin, hip pivot `y = 0.78 m`, waist `y = 0.86 m`, neck `y = 1.50 m`, eye height `1.62 m`).
- **Arena Dimensions:** `84 m × 84 m` (`ARENA_HALF_SIZE = 42`), exterior walls `9 m` tall, 1F ceiling `3.4 m`, 2F deck `3.6 m`, 2F roof `7.2 m`.
- **Collision Rule (CRITICAL):** Gameplay collision, line-of-sight, soft-wall breaching, glass shattering, and bot navmesh are driven by the exact AABBs in `src/shared/maps.ts`. Any visual building/prop GLB must align to those coordinates so players never clip through walls or shoot invisible edges. Keep `soft_wall` and `glass` panels separate or visually matching their exact boxes so destruction still removes them cleanly.
- **IP Safety:** 100% original sci-fi tactical aesthetic (slate armor, carbon fiber, brushed alloy, cyan/amber/crimson emissive accents). Zero third-party/Ubisoft logos, operator names, or copyrighted IP.

---

## 3. Target GLB Deliverables (`public/models/`)

### A. Articulated Combatant Models (3 Archetypes)
Existing placeholders: `player_striker.glb`, `player_marksman.glb`, `player_bastion.glb`.
- **Poly Budget:** `4,000–8,000` tris each (single-draw-call friendly, 1–2 PBR materials).
- **Required Named Hierarchy (for procedural animation in `src/game/models.ts` & `animations.ts`):**
  - `Root` (origin at `0, 0, 0` between feet, facing `-Z`)
  - `BodyPivot`
    - `Pelvis`
    - `LegL` (`y ≈ 0.78`) → child `ShinL` (`y ≈ 0.42`)
    - `LegR` (`y ≈ 0.78`) → child `ShinR` (`y ≈ 0.42`)
    - `Torso` (`y ≈ 0.86`, chest armor + tactical rear power pack)
      - `Head` (`y ≈ 1.50`, helmet + glowing visor; archetype crest: Striker fin / Marksman optic antenna / Bastion heavy brow)
      - `ArmL` (support arm)
      - `ArmR` (weapon arm) → child `WeaponMount` (empty/socket at barrel grip)
- **Team Recolor Material Slot:** Name the glowing visor/trim material `TeamEmissive` and armor base `ArmorBase` so Three.js can tint Cobalt (`#0ea5e9`) vs Crimson (`#e11d48`) at runtime without duplicating GLBs.

### B. First-Person Weapons (3 Separate GLBs or Modular Parts)
- `weapon_pulse.glb` (Pulse Carbine — tactical sci-fi bullpup/carbine, reflex sight)
- `weapon_scatter.glb` (Scatter Prism — triple-emitter CQB tactical shotgun)
- `weapon_rail.glb` (Rail Lance — twin-prong electromagnetic marksman rifle with scope)
- **Poly Budget:** `3,500–7,000` tris each, facing `-Z`, receiver centered at `(0, 0, 0)` (about `0.65–0.90 m` long).
- **Required Animated Sub-Objects:**
  - `BoltSlide` (reciprocates along `+Z` on shot and locks back on reload)
  - `MagazineCore` (ejects along `-Y` and tilts on `X` during 4-stage reload)
  - `MuzzlePoint` (Empty at barrel tip for muzzle flash & laser beam origin)
  - Material `HeatVent` (emissive side cooling fins that glow during reload venting)

### C. Modular Architectural & Prop Kit + Hero Buildings
Instead of one giant unoptimized mesh per map, build a **clean modular architectural & prop kit** plus hero landmark models so Three.js can instance them at 60 FPS:
- `center_spire.glb` (existing hero landmark — floating prism monument & pedestal)
- `cover_module.glb` (existing tactical ballistic barrier — angled alloy plates, caution trim, bolts)
- `prop_crate_tactical.glb`, `prop_server_rack.glb`, `prop_console_desk.glb`, `prop_barricade.glb` (interior room dressing placed off nav-chokepoints)
- `arch_wall_panel.glb`, `arch_pillar_heavy.glb`, `arch_soft_wall.glb` (wooden/composite breachable stud panel with yellow hazard trim), `arch_window_frame.glb` (frame matching glass panes)
- Optional per-map exterior architectural facade shell overlays (`map_annex_facade.glb`, `map_foundry_facade.glb`, `map_estate_facade.glb`) aligned 1:1 to `src/shared/maps.ts` coordinates.

---

## 4. PBR Texturing, High-to-Low Baking & WebGL Budgets
- **Workstation Workflow (High-to-Low Bake):** Model detailed high-poly bevels, panel seams, vents, bolts, and edge-wear shaders in Blender, then bake onto clean game-ready low-poly meshes using **Cycles (HIP GPU)** so the models look AAA while staying fast in WebGL/mobile APK builds.
- **Baked PBR Maps (embedded in `.glb` or saved in `public/textures/`):**
  - Base Color (sRGB, with subtle baked Ambient Occlusion & edge-wear cavity shading)
  - Normal Map (OpenGL `+Y`, baked from high-poly bevels/panel details)
  - Roughness + Metallic (linear, ORM-packed or separate maps for realistic brushed alloy vs matte polymer vs concrete)
  - Emissive (visors, cooling vents, optics, console screens)
- **Target Poly & Texture Budgets (Desktop 120+ FPS & Future Mobile APK Ready):**
  - Hero FPS Weapons: `8,000–15,000` tris, `2048×2048` PBR maps
  - Articulated Operators: `8,000–14,000` tris, `1024×1024` or `2048×2048` PBR maps
  - Modular Building Tiles & Seamless Materials (`public/textures/`): `1024×1024` or `2048×2048` tileable PBR (`wall_concrete_panel`, `floor_tactical_grid`, `soft_wall_breach`, `metal_trim_scuffed`, `roof_industrial`)
  - Interior/Exterior Props: `1,000–4,000` tris, `1024×1024` PBR maps
- **Blender Export Settings:**
  - Format: `glTF Binary (.glb)`
  - Apply all transforms (`Ctrl+A` → Rotation & Scale) before export
  - Include: Selected Objects, `+Y Up`, Apply Modifiers, Normals, Tangents, Materials (Export)
  - Use WebP/PNG textures; keep hero GLBs `< 5 MB` and props `< 1.5 MB` (wire `DRACOLoader` in `src/game/models.ts` if enabling Draco mesh compression).

---

## 5. Wiring New GLBs Into Prism Arena (`src/game/models.ts`)
1. `loadModel()` already loads from `public/models/<file>` via `GLTFLoader`.
2. In `buildCombatantRig()` and `buildBlasterViewModel()`, attach loaded GLB meshes to the existing named pivot nodes (`legL`, `shinL`, `torso`, `head`, `armL`, `armR`, `boltSlide`, `magazineCore`) so **all existing procedural animations in `src/game/animations.ts` continue working automatically**.
3. For buildings/maps, load tileable PBR texture sets (`map`, `normalMap`, `roughnessMap`) into `buildArenaScene()` in `src/game/models.ts` and mount modular prop/facade GLBs using `InstancedMesh` or cloned groups aligned to `src/shared/maps.ts`.
4. Verify after every change with:
   ```bash
   npm run lint
   npm test
   npm run build
   ```
