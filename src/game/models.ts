import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  ARENA_BOXES,
  ARENA_HALF_SIZE,
  ARENA_RAMPS,
  OBJECTIVE_SITES,
  PREP_BARRIER_ABS_X,
} from '../shared/arena.ts';
import type { ArenaBox } from '../shared/arena.ts';
import type { BotArchetype, GadgetKind, PickupKind, TeamId } from '../shared/types.ts';

export const TEAM_COLORS: Record<TeamId, { hex: number; css: string; emissive: number }> = {
  cobalt: { hex: 0x0ea5e9, css: '#22d3ee', emissive: 0x06b6d4 },
  crimson: { hex: 0xe11d48, css: '#fb7185', emissive: 0xf43f5e },
};

const MODEL_FILES = {
  striker: 'player_striker.glb',
  marksman: 'player_marksman.glb',
  bastion: 'player_bastion.glb',
  blaster: 'blaster_viewmodel.glb',
  spire: 'center_spire.glb',
  cover: 'cover_module.glb',
} as const;

/** Parsed GLB scenes, cached so every file is fetched/decoded exactly once. */
const modelCache = new Map<string, Promise<THREE.Group | null>>();
let detailedModelsEnabled = true;

/**
 * The software-WebGL path (SwiftShader/llvmpipe) keeps the cheap procedural
 * geometry and never fetches the GLB assets.
 */
export function setDetailedModelsEnabled(enabled: boolean): void {
  detailedModelsEnabled = enabled;
}

function loadModel(file: string): Promise<THREE.Group | null> {
  if (!detailedModelsEnabled) return Promise.resolve(null);
  const cached = modelCache.get(file);
  if (cached) return cached;

  const base = import.meta.env.BASE_URL || '/';
  const request = new GLTFLoader()
    .loadAsync(`${base}models/${file}`)
    .then((gltf) => gltf.scene)
    .catch((error: unknown) => {
      console.warn(`[models] could not load ${file}; keeping procedural fallback`, error);
      return null;
    });
  modelCache.set(file, request);
  return request;
}

interface ModelMaterialSlots {
  armor: THREE.MeshStandardMaterial | null;
  optic: THREE.MeshStandardMaterial | null;
}

/**
 * Clones every material of a model instance so per-player hit flashes and
 * team tints never leak across shared GLB assets.
 */
function cloneInstanceMaterials(instance: THREE.Object3D, team?: TeamId): ModelMaterialSlots {
  const cache = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  const slots: ModelMaterialSlots = { armor: null, optic: null };

  instance.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const swap = (material: THREE.Material): THREE.Material => {
      if (!(material instanceof THREE.MeshStandardMaterial)) return material;
      const cached = cache.get(material);
      if (cached) return cached;

      const clone = material.clone();
      clone.name = material.name;
      cache.set(material, clone);

      if (team && clone.name === 'Mat_TeamOptic') {
        const palette = TEAM_COLORS[team];
        clone.color.setHex(palette.hex);
        clone.emissive.setHex(palette.emissive);
        clone.emissiveIntensity = 1.25;
      }

      if (clone.name === 'Mat_ArmorPrimary') slots.armor = clone;
      if (clone.name === 'Mat_TeamOptic') slots.optic = clone;
      return clone;
    };

    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map((material) => swap(material))
      : swap(mesh.material);
  });

  return slots;
}

function markModelShadows(instance: THREE.Object3D): void {
  instance.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });
}

function createArenaFloorTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  ctx.fillStyle = '#111622';
  ctx.fillRect(0, 0, size, size);

  // Subtle metallic tile grid
  ctx.strokeStyle = '#1b2436';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  ctx.strokeStyle = '#161e2e';
  ctx.lineWidth = 2;
  for (let i = 1; i < 4; i++) {
    const p = (size / 4) * i;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Subtle corner bolts & tactical ticks
  ctx.fillStyle = '#253147';
  const offsets = [24, size - 24];
  for (const ox of offsets) {
    for (const oy of offsets) {
      ctx.beginPath();
      ctx.arc(ox, oy, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  bCtx.strokeStyle = '#383838';
  bCtx.lineWidth = 5;
  bCtx.strokeRect(2, 2, size - 4, size - 4);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(21, 21);
  map.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(21, 21);
  bumpMap.anisotropy = maxAnisotropy;

  return { map, bumpMap };
}

function createCarbonPanelTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#182030';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#1d273b';
  for (let y = 0; y < size; y += 32) {
    ctx.fillRect(0, y, size, 14);
  }
  ctx.strokeStyle = '#101520';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(canvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAnisotropy;

  return { map, bumpMap };
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0,0,0,0.75)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.32)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface ArenaBuildResult {
  prismCore: THREE.Group;
  wallMeshes: THREE.Object3D[];
  dispose: () => void;
}

export function buildArenaScene(scene: THREE.Scene, maxAnisotropy: number): ArenaBuildResult {
  const disposables: Array<{ dispose: () => void }> = [];
  const wallMeshes: THREE.Object3D[] = [];
  const coverSlots: Array<{ group: THREE.Group; box: ArenaBox }> = [];
  let disposed = false;

  const floorTex = createArenaFloorTextures(maxAnisotropy);
  const panelTex = createCarbonPanelTexture(maxAnisotropy);
  disposables.push(floorTex.map, floorTex.bumpMap, panelTex.map, panelTex.bumpMap);

  // Main Stadium Floor
  const floorGeo = new THREE.PlaneGeometry(ARENA_HALF_SIZE * 2, ARENA_HALF_SIZE * 2);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: floorTex.map,
    bumpMap: floorTex.bumpMap,
    bumpScale: 0.03,
    roughness: 0.45,
    metalness: 0.25,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  disposables.push(floorGeo, floorMat);

  // Team Wing Floor Trim Stripes (disjoint Y +0.025 to prevent Z-fighting)
  const stripeGeo = new THREE.PlaneGeometry(10, 28);
  const cobaltFloorMat = new THREE.MeshStandardMaterial({
    color: 0x0c4a6e,
    emissive: 0x0284c7,
    emissiveIntensity: 0.35,
    roughness: 0.35,
    metalness: 0.4,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const crimsonFloorMat = new THREE.MeshStandardMaterial({
    color: 0x881337,
    emissive: 0xe11d48,
    emissiveIntensity: 0.35,
    roughness: 0.35,
    metalness: 0.4,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const cobaltZone = new THREE.Mesh(stripeGeo, cobaltFloorMat);
  cobaltZone.rotation.x = -Math.PI / 2;
  cobaltZone.position.set(-34, 0.025, 0);
  scene.add(cobaltZone);

  const crimsonZone = new THREE.Mesh(stripeGeo, crimsonFloorMat);
  crimsonZone.rotation.x = -Math.PI / 2;
  crimsonZone.position.set(34, 0.025, 0);
  scene.add(crimsonZone);
  disposables.push(stripeGeo, cobaltFloorMat, crimsonFloorMat);

  // Shared materials for arena boxes
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: panelTex.map,
    bumpMap: panelTex.bumpMap,
    bumpScale: 0.04,
    roughness: 0.65,
    metalness: 0.2,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.42,
    metalness: 0.5,
  });
  const trimNeutralMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.75,
    roughness: 0.2,
    metalness: 0.1,
  });
  const trimCobaltMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x06b6d4,
    emissiveIntensity: 0.9,
    roughness: 0.2,
    metalness: 0.1,
  });
  const trimCrimsonMat = new THREE.MeshStandardMaterial({
    color: 0xfb7185,
    emissive: 0xe11d48,
    emissiveIntensity: 0.9,
    roughness: 0.2,
    metalness: 0.1,
  });
  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.8,
    metalness: 0.3,
  });
  disposables.push(wallMat, deckMat, trimNeutralMat, trimCobaltMat, trimCrimsonMat, plinthMat);

  for (const box of ARENA_BOXES) {
    const w = box.maxX - box.minX;
    const h = box.maxY - box.minY;
    const d = box.maxZ - box.minZ;
    const cx = (box.minX + box.maxX) / 2;
    const cy = (box.minY + box.maxY) / 2;
    const cz = (box.minZ + box.maxZ) / 2;

    const group = new THREE.Group();
    group.position.set(cx, cy, cz);

    const bodyGeo = new THREE.BoxGeometry(w, h, d);
    const bodyMat = box.kind === 'platform' ? deckMat : wallMat;
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.castShadow = box.kind !== 'wall';
    body.receiveShadow = true;
    group.add(body);
    wallMeshes.push(body);
    disposables.push(bodyGeo);

    // Architectural trim & plinth details so structures are composite, never bare boxes
    if (box.kind === 'cover' || box.kind === 'pillar' || box.kind === 'base_arch') {
      const trimMat =
        box.team === 'cobalt'
          ? trimCobaltMat
          : box.team === 'crimson'
          ? trimCrimsonMat
          : trimNeutralMat;

      // Top emissive optic strip
      const stripGeo = new THREE.BoxGeometry(w + 0.08, 0.1, d + 0.08);
      const strip = new THREE.Mesh(stripGeo, trimMat);
      strip.position.y = h / 2 - 0.18;
      group.add(strip);
      disposables.push(stripGeo);

      // Grounded heavy plinth collar
      const plinthGeo = new THREE.BoxGeometry(w + 0.22, 0.24, d + 0.22);
      const plinth = new THREE.Mesh(plinthGeo, plinthMat);
      plinth.position.y = -h / 2 + 0.12;
      group.add(plinth);
      disposables.push(plinthGeo);
    } else if (box.kind === 'platform') {
      const edgeGeo = new THREE.BoxGeometry(w + 0.12, 0.08, d + 0.12);
      const edge = new THREE.Mesh(edgeGeo, trimNeutralMat);
      edge.position.y = h / 2 - 0.04;
      group.add(edge);
      disposables.push(edgeGeo);
    } else if (box.kind === 'wall') {
      // Stadium perimeter light band at eye-line & upper cornice
      const bandGeo = new THREE.BoxGeometry(
        w > d ? w - 1 : w + 0.14,
        0.16,
        d > w ? d - 1 : d + 0.14
      );
      const band = new THREE.Mesh(bandGeo, trimNeutralMat);
      band.position.y = -0.5;
      group.add(band);
      disposables.push(bandGeo);
    }

    if (box.kind === 'cover' || box.kind === 'pillar' || box.kind === 'base_arch') {
      coverSlots.push({ group, box });
    }

    scene.add(group);
  }

  // Sloped Ramps matching ARENA_RAMPS
  for (const ramp of ARENA_RAMPS) {
    const w = ramp.maxX - ramp.minX;
    const d = ramp.maxZ - ramp.minZ;
    const rise = ramp.highY - ramp.lowY;
    const run = ramp.axis === 'x' ? w : d;
    const angle = Math.atan2(rise, run);
    const hyp = Math.hypot(run, rise);

    const geo =
      ramp.axis === 'x'
        ? new THREE.BoxGeometry(hyp, 0.18, d)
        : new THREE.BoxGeometry(w, 0.18, hyp);
    const mesh = new THREE.Mesh(geo, deckMat);
    mesh.position.set(
      (ramp.minX + ramp.maxX) / 2,
      (ramp.lowY + ramp.highY) / 2 - 0.08,
      (ramp.minZ + ramp.maxZ) / 2
    );
    if (ramp.axis === 'x') {
      mesh.rotation.z = ramp.highEnd === 'max' ? angle : -angle;
    } else {
      mesh.rotation.x = ramp.highEnd === 'max' ? -angle : angle;
    }
    mesh.receiveShadow = true;
    scene.add(mesh);
    disposables.push(geo);
  }

  // Architectural Ceiling Ribs & Overhead Stadium Ring (gives indoor scale + vista)
  const beamGeo = new THREE.BoxGeometry(84, 0.9, 1.4);
  const beamMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.55,
    metalness: 0.7,
  });
  const trussInst = new THREE.InstancedMesh(beamGeo, beamMat, 7);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 7; i++) {
    dummy.position.set(0, 11.5, -30 + i * 10);
    dummy.updateMatrix();
    trussInst.setMatrixAt(i, dummy.matrix);
  }
  trussInst.instanceMatrix.needsUpdate = true;
  trussInst.computeBoundingSphere();
  scene.add(trussInst);
  disposables.push(beamGeo, beamMat);

  const spineGeo = new THREE.BoxGeometry(74, 0.2, 0.45);
  const spineRail = new THREE.Mesh(spineGeo, trimNeutralMat);
  spineRail.position.set(0, 11.0, 0);
  scene.add(spineRail);
  disposables.push(spineGeo);

  // Towering Central Prism Spire Monument (visible from all spawns!)
  const prismCore = new THREE.Group();
  prismCore.position.set(0, 5.2, 0);

  const outerOctGeo = new THREE.OctahedronGeometry(1.55, 0);
  const outerOctMat = new THREE.MeshPhysicalMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.65,
    roughness: 0.12,
    metalness: 0.85,
    clearcoat: 1,
  });
  const outerOct = new THREE.Mesh(outerOctGeo, outerOctMat);
  prismCore.add(outerOct);

  const ringGeo = new THREE.TorusGeometry(2.5, 0.12, 12, 36);
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.9,
    roughness: 0.2,
    metalness: 0.8,
  });
  const ring1 = new THREE.Mesh(ringGeo, ringMat);
  ring1.name = 'prismRing1';
  ring1.rotation.x = Math.PI / 3;
  prismCore.add(ring1);

  const ring2 = new THREE.Mesh(ringGeo, trimCrimsonMat);
  ring2.name = 'prismRing2';
  ring2.rotation.y = Math.PI / 3;
  prismCore.add(ring2);

  scene.add(prismCore);
  disposables.push(outerOctGeo, outerOctMat, ringGeo, ringMat);

  // Asynchronously upgrade the procedural arena with Blender-authored shells.
  // The procedural build above stays as the instant/synchronous fallback.
  void mountArenaLandmarks(scene, prismCore, coverSlots, () => disposed);

  return {
    prismCore,
    wallMeshes,
    dispose: () => {
      disposed = true;
      for (const d of disposables) d.dispose();
    },
  };
}

/**
 * Mounts center_spire.glb + cover_module.glb onto the procedural arena once the
 * assets resolve. Cover shells are unit cubes scaled to the exact ARENA_BOXES
 * bounds, so they can never desync from server-authoritative collision.
 */
async function mountArenaLandmarks(
  scene: THREE.Scene,
  prismCore: THREE.Group,
  coverSlots: Array<{ group: THREE.Group; box: ArenaBox }>,
  isDisposed: () => boolean
): Promise<void> {
  const [spire, cover] = await Promise.all([
    loadModel(MODEL_FILES.spire),
    loadModel(MODEL_FILES.cover),
  ]);
  if (isDisposed()) return;

  if (spire) {
    const base = spire.getObjectByName('SpireBase');
    if (base) {
      const baseInstance = base.clone(true);
      markModelShadows(baseInstance);
      // Sits on the central dais deck (top at y = 0.7).
      baseInstance.position.set(0, 0.7, 0);
      scene.add(baseInstance);
    }

    const crystal = spire.getObjectByName('SpireCrystal');
    if (crystal) {
      const crystalInstance = crystal.clone(true);
      markModelShadows(crystalInstance);
      // Clears the static capital while prismCore bobs at y = 5.2 +- 0.28.
      crystalInstance.position.set(0, 1.6, 0);
      // Keep the engine's spin/bob group as the parent of the ornament.
      for (const child of [...prismCore.children]) prismCore.remove(child);
      prismCore.add(crystalInstance);
    }

    const arch = spire.getObjectByName('StadiumArch');
    if (arch) {
      const placements: Array<[number, number, number]> = [
        [0, -24, 0],
        [0, 24, 0],
        [-24, 0, Math.PI / 2],
        [24, 0, Math.PI / 2],
      ];
      for (const [x, z, ry] of placements) {
        const archInstance = arch.clone(true);
        markModelShadows(archInstance);
        archInstance.position.set(x, 9.2, z);
        archInstance.rotation.y = ry;
        scene.add(archInstance);
      }
    }
  }

  if (cover) {
    for (const slot of coverSlots) {
      const { box, group } = slot;
      const instance = cover.clone(true);
      const tint =
        box.team === 'cobalt'
          ? TEAM_COLORS.cobalt.hex
          : box.team === 'crimson'
          ? TEAM_COLORS.crimson.hex
          : 0xf59e0b;
      tintCoverModules(instance, tint);

      const w = Math.max(0.05, box.maxX - box.minX);
      const h = Math.max(0.05, box.maxY - box.minY);
      const d = Math.max(0.05, box.maxZ - box.minZ);
      instance.scale.set(w, h, d);
      // Unit shell pivots at bottom-center; the group pivots at the box center.
      instance.position.set(0, -h / 2, 0);
      group.add(instance);
      for (const child of group.children) {
        if (child !== instance) child.visible = false;
      }
    }
  }
}

function tintCoverModules(instance: THREE.Object3D, color: number): void {
  const cache = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  instance.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const swap = (material: THREE.Material): THREE.Material => {
      if (!(material instanceof THREE.MeshStandardMaterial)) return material;
      const cached = cache.get(material);
      if (cached) return cached;
      const clone = material.clone();
      clone.name = material.name;
      if (clone.name === 'Mat_ModuleTrim') {
        clone.color.setHex(color);
        clone.emissive.setHex(color);
        clone.emissiveIntensity = 1.1;
      }
      cache.set(material, clone);
      return clone;
    };

    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map((material) => swap(material))
      : swap(mesh.material);
  });
}

export interface CombatantRig {
  root: THREE.Group;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  torso: THREE.Object3D;
  windupOrb: THREE.Mesh;
  hitFlashMaterials: THREE.MeshStandardMaterial[];
  shieldRing: THREE.Mesh;
  frontalShield: THREE.Mesh;
  sonarBeacon: THREE.Mesh;
  fallbackBody: THREE.Group;
}

const sharedShadowTex = typeof document !== 'undefined' ? createContactShadowTexture() : null;

export function buildCombatantRig(team: TeamId, archetype: BotArchetype): CombatantRig {
  const root = new THREE.Group();
  const teamPalette = TEAM_COLORS[team];
  const hitFlashMaterials: THREE.MeshStandardMaterial[] = [];

  // Contact shadow disc grounded at y = 0.02
  if (sharedShadowTex) {
    const shadowGeo = new THREE.CircleGeometry(0.68, 20);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: sharedShadowTex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.02;
    root.add(shadowDisc);
  }

  // Invulnerability / Spawn Shield Ring
  const shieldRingGeo = new THREE.RingGeometry(0.62, 0.76, 24);
  const shieldRingMat = new THREE.MeshBasicMaterial({
    color: teamPalette.hex,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.7,
  });
  const shieldRing = new THREE.Mesh(shieldRingGeo, shieldRingMat);
  shieldRing.rotation.x = -Math.PI / 2;
  shieldRing.position.y = 0.04;
  shieldRing.visible = false;
  root.add(shieldRing);

  const armorMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.65,
    metalness: 0.35,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.3,
    metalness: 0.75,
  });
  const opticMat = new THREE.MeshStandardMaterial({
    color: teamPalette.hex,
    emissive: teamPalette.emissive,
    emissiveIntensity: 1.25,
    roughness: 0.15,
    metalness: 0.2,
  });
  hitFlashMaterials.push(armorMat, opticMat);

  // Everything procedural lives in one group so the GLB can replace it.
  const fallbackBody = new THREE.Group();
  fallbackBody.name = 'ProceduralBody';
  root.add(fallbackBody);

  // Legs (articulated around hip height y=0.72)
  const legGeo = new THREE.BoxGeometry(0.22, 0.72, 0.24);
  const legL = new THREE.Mesh(legGeo, armorMat);
  legL.position.set(-0.18, 0.36, 0);
  legL.castShadow = true;
  fallbackBody.add(legL);

  const legR = new THREE.Mesh(legGeo, armorMat);
  legR.position.set(0.18, 0.36, 0);
  legR.castShadow = true;
  fallbackBody.add(legR);

  // Torso Assembly
  const torso = new THREE.Group();
  torso.position.set(0, 1.12, 0);
  fallbackBody.add(torso);

  const chestWidth = archetype === 'bastion' ? 0.68 : 0.56;
  const chestGeo = new THREE.BoxGeometry(chestWidth, 0.62, 0.34);
  const chest = new THREE.Mesh(chestGeo, armorMat);
  chest.castShadow = true;
  torso.add(chest);

  // Glowing Chest Target Sensor Plate (front & back laser tag vest!)
  const sensorGeo = new THREE.BoxGeometry(0.36, 0.26, 0.38);
  const sensor = new THREE.Mesh(sensorGeo, opticMat);
  sensor.position.set(0, 0.05, 0);
  torso.add(sensor);

  // Shoulder Pauldrons (differentiate archetype silhouette)
  const pauldronSize = archetype === 'bastion' ? 0.28 : archetype === 'marksman' ? 0.18 : 0.21;
  const pauldronGeo = new THREE.BoxGeometry(pauldronSize, 0.22, 0.36);
  const pLeft = new THREE.Mesh(pauldronGeo, trimMat);
  pLeft.position.set(-chestWidth / 2 - pauldronSize * 0.4, 0.22, 0);
  torso.add(pLeft);

  const pRight = new THREE.Mesh(pauldronGeo, trimMat);
  pRight.position.set(chestWidth / 2 + pauldronSize * 0.4, 0.22, 0);
  torso.add(pRight);

  // Helmet + Visor
  const headGeo = new THREE.BoxGeometry(0.34, 0.34, 0.36);
  const head = new THREE.Mesh(headGeo, armorMat);
  head.position.set(0, 0.52, 0);
  head.castShadow = true;
  torso.add(head);

  const visorGeo = new THREE.BoxGeometry(0.32, 0.11, 0.12);
  const visor = new THREE.Mesh(visorGeo, opticMat);
  visor.position.set(0, 0.54, -0.15);
  torso.add(visor);

  if (archetype === 'marksman') {
    const antennaGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.38, 6);
    const antenna = new THREE.Mesh(antennaGeo, opticMat);
    antenna.position.set(0.16, 0.72, 0.08);
    torso.add(antenna);
  } else if (archetype === 'striker') {
    const finGeo = new THREE.BoxGeometry(0.06, 0.16, 0.26);
    const fin = new THREE.Mesh(finGeo, opticMat);
    fin.position.set(0, 0.72, 0.04);
    torso.add(fin);
  }

  // Laser Carbine in right hand (pointing -Z forward)
  const barrelLen = archetype === 'marksman' ? 1.05 : archetype === 'bastion' ? 0.65 : 0.75;
  const gunBodyGeo = new THREE.BoxGeometry(0.11, 0.16, barrelLen);
  const gunBody = new THREE.Mesh(gunBodyGeo, trimMat);
  gunBody.position.set(chestWidth / 2 + 0.12, 0.04, -barrelLen * 0.42);
  torso.add(gunBody);

  const gunRailGeo = new THREE.BoxGeometry(0.05, 0.05, barrelLen * 0.85);
  const gunRail = new THREE.Mesh(gunRailGeo, opticMat);
  gunRail.position.set(chestWidth / 2 + 0.12, 0.12, -barrelLen * 0.44);
  torso.add(gunRail);

  // Marksman windup telegraph orb at muzzle
  const orbGeo = new THREE.SphereGeometry(0.15, 10, 10);
  const orbMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.9,
  });
  const windupOrb = new THREE.Mesh(orbGeo, orbMat);
  windupOrb.position.set(chestWidth / 2 + 0.12, 1.18, -barrelLen - 0.05);
  windupOrb.visible = false;
  root.add(windupOrb);

  // Frontal Aegis Shield / Ballistic Faceplate projection
  const fShieldGeo = new THREE.BoxGeometry(1.15, 1.38, 0.08);
  const fShieldMat = new THREE.MeshBasicMaterial({
    color: teamPalette.hex,
    transparent: true,
    opacity: 0.48,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const frontalShield = new THREE.Mesh(fShieldGeo, fShieldMat);
  frontalShield.position.set(0, 0.05, -0.62);
  frontalShield.visible = false;
  torso.add(frontalShield);

  // Sonar Intel Reveal Beacon above head
  const beaconGeo = new THREE.OctahedronGeometry(0.22, 0);
  const beaconMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.92,
  });
  const sonarBeacon = new THREE.Mesh(beaconGeo, beaconMat);
  sonarBeacon.position.set(0, 2.38, 0);
  sonarBeacon.visible = false;
  root.add(sonarBeacon);

  const rig: CombatantRig = {
    root,
    legL,
    legR,
    torso,
    windupOrb,
    hitFlashMaterials,
    shieldRing,
    frontalShield,
    sonarBeacon,
    fallbackBody,
  };

  void upgradeCombatantRig(rig, team, archetype);
  return rig;
}

/**
 * Swaps the procedural body for the Blender-authored GLB once it resolves.
 * Leg pivots (LegL/LegR, hip at y = 0.72) and Torso stay named so
 * LaserArenaEngine's walk-cycle and hit-flash code keep working untouched.
 */
async function upgradeCombatantRig(
  rig: CombatantRig,
  team: TeamId,
  archetype: BotArchetype
): Promise<void> {
  const source = await loadModel(MODEL_FILES[archetype]);
  if (!source) return;

  const instance = source.clone(true);
  const slots = cloneInstanceMaterials(instance, team);

  const legL = instance.getObjectByName('LegL');
  const legR = instance.getObjectByName('LegR');
  const torso = instance.getObjectByName('Torso');
  if (!legL || !legR || !torso) {
    console.warn(`[models] ${MODEL_FILES[archetype]} is missing LegL/LegR/Torso`);
    return;
  }

  rig.root.add(instance);
  rig.root.remove(rig.fallbackBody);
  rig.legL = legL;
  rig.legR = legR;
  rig.torso = torso;
  torso.add(rig.frontalShield);

  const armorMat = slots.armor ?? rig.hitFlashMaterials[0];
  const opticMat = slots.optic ?? rig.hitFlashMaterials[1];
  rig.hitFlashMaterials.splice(0, rig.hitFlashMaterials.length, armorMat, opticMat);
}

export interface BlasterViewModel {
  root: THREE.Group;
  muzzlePoint: THREE.Object3D;
  coreMat: THREE.MeshStandardMaterial;
  coreMaterials: THREE.MeshStandardMaterial[];
}

export function buildBlasterViewModel(team: TeamId): BlasterViewModel {
  const root = new THREE.Group();
  const teamPalette = TEAM_COLORS[team];

  const chassisMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.45,
    metalness: 0.72,
  });
  const shroudMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.25,
    metalness: 0.85,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: teamPalette.hex,
    emissive: teamPalette.emissive,
    emissiveIntensity: 1.4,
    roughness: 0.15,
    metalness: 0.2,
  });

  // Main receiver
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.13, 0.56), chassisMat);
  receiver.position.set(0, 0, -0.15);
  root.add(receiver);

  // Upper split magnetic rail
  const upperRailL = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.04, 0.58), shroudMat);
  upperRailL.position.set(-0.035, 0.075, -0.22);
  root.add(upperRailL);

  const upperRailR = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.04, 0.58), shroudMat);
  upperRailR.position.set(0.035, 0.075, -0.22);
  root.add(upperRailR);

  // Glowing energy core tube
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.42, 10), coreMat);
  core.rotation.x = Math.PI / 2;
  core.position.set(0, 0.065, -0.22);
  root.add(core);

  // Holographic sight housing
  const sightFrame = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.006, 8, 18), shroudMat);
  sightFrame.position.set(0, 0.125, -0.06);
  root.add(sightFrame);

  // Muzzle emitter shroud
  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.042, 0.12, 8), shroudMat);
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(0, 0.035, -0.5);
  root.add(muzzle);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.04, -0.58);
  root.add(muzzlePoint);

  // Position viewmodel comfortably in lower-right FPS frame
  root.position.set(0.28, -0.24, -0.45);

  // Keep the procedural gun as the instant fallback, then swap in the GLB.
  const fallbackBody = new THREE.Group();
  fallbackBody.name = 'ProceduralViewmodel';
  for (const child of [...root.children]) {
    if (child !== muzzlePoint) fallbackBody.add(child);
  }
  root.add(fallbackBody);

  const coreMaterials = [coreMat];
  const vm: BlasterViewModel = { root, muzzlePoint, coreMat, coreMaterials };

  void upgradeBlasterViewModel(vm, team, fallbackBody);

  return vm;
}

async function upgradeBlasterViewModel(
  vm: BlasterViewModel,
  team: TeamId,
  fallbackBody: THREE.Group
): Promise<void> {
  const source = await loadModel(MODEL_FILES.blaster);
  if (!source) return;

  const instance = source.clone(true);
  const slots = cloneInstanceMaterials(instance, team);
  if (slots.optic) {
    vm.coreMaterials.push(slots.optic);
  }

  // Preserve the muzzlePoint identity the engine already captured; the GLB's
  // own MuzzlePoint node only donates its local transform.
  const glbMuzzle = instance.getObjectByName('MuzzlePoint');
  if (glbMuzzle) vm.muzzlePoint.position.copy(glbMuzzle.position);

  vm.root.add(instance);
  vm.root.remove(fallbackBody);
}

export function buildPickupRig(kind: PickupKind): THREE.Group {
  const group = new THREE.Group();
  const color = kind === 'overcharge' ? 0xf59e0b : 0x22d3ee;

  // Ground pad
  const padMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.4,
    metalness: 0.7,
  });
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.75, 0.12, 16), padMat);
  pad.position.y = 0.06;
  group.add(pad);

  const glowMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 1.2,
    roughness: 0.15,
    metalness: 0.2,
  });

  // Hovering crystal
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0), glowMat);
  crystal.position.y = 0.85;
  crystal.name = 'crystal';
  group.add(crystal);

  // Orbiting ring
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.04, 8, 24), glowMat);
  ring.position.y = 0.85;
  ring.rotation.x = Math.PI / 2.4;
  ring.name = 'ring';
  group.add(ring);

  return group;
}

export interface TacticalWorldVisuals {
  root: THREE.Group;
  prepBarrierWest: THREE.Mesh;
  prepBarrierEast: THREE.Mesh;
  plantedCharge: THREE.Group;
  siteRings: Array<{ id: string; ring: THREE.Mesh; beacon: THREE.Mesh }>;
  dispose: () => void;
}

export function buildTacticalWorldVisuals(scene: THREE.Scene): TacticalWorldVisuals {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const siteRings: Array<{ id: string; ring: THREE.Mesh; beacon: THREE.Mesh }> = [];

  for (const site of OBJECTIVE_SITES) {
    const ringGeo = new THREE.RingGeometry(site.radius - 0.18, site.radius, 40);
    const ringMat = new THREE.MeshBasicMaterial({
      color: site.code === 'A' ? 0xf59e0b : 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(site.x, site.y + 0.04, site.z);
    root.add(ring);

    const beaconGeo = new THREE.OctahedronGeometry(0.42, 0);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: site.code === 'A' ? 0xf59e0b : 0x38bdf8,
      transparent: true,
      opacity: 0.72,
      wireframe: true,
    });
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(site.x, site.y + 3.2, site.z);
    root.add(beacon);

    siteRings.push({ id: site.id, ring, beacon });
    disposables.push(ringGeo, ringMat, beaconGeo, beaconMat);
  }

  // Prep Phase Energy Barrier Curtain at X = +-PREP_BARRIER_ABS_X
  const barrierGeo = new THREE.PlaneGeometry(82, 7.5);
  const barrierMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const prepBarrierWest = new THREE.Mesh(barrierGeo, barrierMat);
  prepBarrierWest.rotation.y = Math.PI / 2;
  prepBarrierWest.position.set(-PREP_BARRIER_ABS_X, 3.75, 0);
  prepBarrierWest.visible = false;
  root.add(prepBarrierWest);

  const prepBarrierEast = new THREE.Mesh(barrierGeo, barrierMat);
  prepBarrierEast.rotation.y = Math.PI / 2;
  prepBarrierEast.position.set(PREP_BARRIER_ABS_X, 3.75, 0);
  prepBarrierEast.visible = false;
  root.add(prepBarrierEast);
  disposables.push(barrierGeo, barrierMat);

  // Planted Prism Breach Charge visual
  const plantedCharge = new THREE.Group();
  const baseGeo = new THREE.CylinderGeometry(0.38, 0.46, 0.22, 8);
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.35,
    metalness: 0.8,
  });
  const base = new THREE.Mesh(baseGeo, baseMat);
  base.position.y = 0.11;
  plantedCharge.add(base);

  const coreGeo = new THREE.OctahedronGeometry(0.24, 0);
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e });
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.position.y = 0.48;
  core.name = 'chargeCore';
  plantedCharge.add(core);

  const pulseRingGeo = new THREE.RingGeometry(0.55, 0.72, 24);
  const pulseRingMat = new THREE.MeshBasicMaterial({
    color: 0xf43f5e,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
  });
  const pulseRing = new THREE.Mesh(pulseRingGeo, pulseRingMat);
  pulseRing.rotation.x = -Math.PI / 2;
  pulseRing.position.y = 0.05;
  pulseRing.name = 'chargeRing';
  plantedCharge.add(pulseRing);

  plantedCharge.visible = false;
  root.add(plantedCharge);
  disposables.push(baseGeo, baseMat, coreGeo, coreMat, pulseRingGeo, pulseRingMat);

  scene.add(root);
  return {
    root,
    prepBarrierWest,
    prepBarrierEast,
    plantedCharge,
    siteRings,
    dispose: () => {
      scene.remove(root);
      for (const d of disposables) d.dispose();
    },
  };
}

export function buildGadgetVisual(kind: GadgetKind, team: TeamId): THREE.Group {
  const group = new THREE.Group();
  const teamColor = TEAM_COLORS[team].hex;

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.4,
    metalness: 0.75,
  });

  if (kind === 'holo_barricade') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.24, 0.34), metalMat);
    base.position.y = 0.12;
    group.add(base);

    const panelMat = new THREE.MeshBasicMaterial({
      color: teamColor,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const panel = new THREE.Mesh(new THREE.BoxGeometry(2.72, 1.15, 0.08), panelMat);
    panel.position.y = 0.8;
    panel.name = 'holoPanel';
    group.add(panel);
    return group;
  }

  if (kind === 'smoke_cloud') {
    const cloudMat = new THREE.MeshBasicMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
    const sphere = new THREE.Mesh(new THREE.IcosahedronGeometry(3.2, 1), cloudMat);
    sphere.position.y = 1.65;
    sphere.name = 'smokeCore';
    group.add(sphere);

    const outerMat = new THREE.MeshBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    const outer = new THREE.Mesh(new THREE.SphereGeometry(4.6, 14, 12), outerMat);
    outer.position.y = 1.65;
    group.add(outer);
    return group;
  }

  if (kind === 'vest_crate') {
    const crate = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 0.65), metalMat);
    crate.position.y = 0.21;
    group.add(crate);

    const stripMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.12, 0.45), stripMat);
    strip.position.y = 0.46;
    strip.name = 'pulseNode';
    group.add(strip);
    return group;
  }

  const accentHex =
    kind === 'thermic_charge'
      ? 0xf97316
      : kind === 'disruptor_node'
        ? 0xa855f7
        : kind === 'arc_coil'
          ? 0x0ea5e9
          : kind === 'interceptor_pylon'
            ? 0x14b8a6
            : 0xec4899;

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.22, 10), metalMat);
  plinth.position.y = 0.11;
  group.add(plinth);

  const coreMat = new THREE.MeshBasicMaterial({ color: accentHex });
  const core = new THREE.Mesh(
    kind === 'interceptor_pylon'
      ? new THREE.CylinderGeometry(0.12, 0.18, 0.65, 8)
      : new THREE.OctahedronGeometry(0.22, 0),
    coreMat
  );
  core.position.y = kind === 'interceptor_pylon' ? 0.52 : 0.42;
  core.name = 'pulseNode';
  group.add(core);

  const ringMat = new THREE.MeshBasicMaterial({
    color: accentHex,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.58, 20), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  ring.name = 'auraRing';
  group.add(ring);

  return group;
}
