import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ARENA_HALF_SIZE, type ArenaBox } from '../shared/arena.ts';
import { getMapDefinition, type MapDefinition } from '../shared/maps.ts';
import { OPERATORS, type OperatorId } from '../shared/operators.ts';
import type { BotArchetype, GadgetKind, MapId, PickupKind, TeamId, WallHole, WeaponId } from '../shared/types.ts';
import { createHoleSpec, getSurfaceFrame } from '../shared/destruction.ts';
import { getMapSecurityCameras } from '../shared/siegeCameras.ts';
import { computeCombatantPose } from './animations.ts';
import {
  MAP_THEMES,
  buildSiegeMapDressing,
  createAsphaltCourtyardTexture,
  createSiegeBarricadeTexture,
  createSiegeDrywallTexture,
  isExteriorWindowBox,
} from './siegeAtmosphere.ts';

export const TEAM_COLORS: Record<TeamId, { hex: number; css: string; emissive: number }> = {
  cobalt: { hex: 0x0ea5e9, css: '#22d3ee', emissive: 0x06b6d4 },
  crimson: { hex: 0xe11d48, css: '#fb7185', emissive: 0xf43f5e },
};

const MODEL_FILES = {
  striker: 'player_striker.glb',
  marksman: 'player_marksman.glb',
  bastion: 'player_bastion.glb',
  blaster: 'blaster_viewmodel.glb',
  weapon_pulse: 'weapon_pulse.glb',
  weapon_scatter: 'weapon_scatter.glb',
  weapon_rail: 'weapon_rail.glb',
  spire: 'center_spire.glb',
  cover: 'cover_module.glb',
  windowFrame: 'arch_window_frame.glb',
  hvacRoof: 'arch_hvac_roof.glb',
  crateTactical: 'prop_crate_tactical.glb',
  serverRack: 'prop_server_rack.glb',
  consoleDesk: 'prop_console_desk.glb',
  objectiveCharge: 'gadget_objective_charge.glb',
} as const;

const WEAPON_MODEL_FILES: Record<WeaponId, string> = {
  pulse: MODEL_FILES.weapon_pulse,
  scatter: MODEL_FILES.weapon_scatter,
  rail: MODEL_FILES.weapon_rail,
  sidearm: MODEL_FILES.weapon_pulse,
};

const GADGET_MODEL_FILES: Partial<Record<GadgetKind, string>> = {
  thermic_charge: 'gadget_thermic_charge.glb',
  breach_charge: 'gadget_breach_charge.glb',
  vest_crate: 'gadget_vest_crate.glb',
  disruptor_node: 'gadget_disruptor_node.glb',
  arc_coil: 'gadget_arc_coil.glb',
  interceptor_pylon: 'gadget_interceptor_pylon.glb',
  smoke_cloud: 'gadget_smoke_canister.glb',
  holo_barricade: 'gadget_holo_barricade.glb',
  stasis_anchor: 'gadget_stasis_anchor.glb',
};

const MAP_FACADE_FILES: Partial<Record<MapId, string>> = {
  annex: 'map_annex_facade.glb',
  foundry: 'map_foundry_facade.glb',
  estate: 'map_estate_facade.glb',
};

type PbrTexturePrefix =
  | 'floor_tactical'
  | 'wall_concrete'
  | 'wall_interior'
  | 'soft_wall_breach'
  | 'metal_trim';

interface RefCountedModelEntry {
  promise: Promise<THREE.Group | null>;
  group: THREE.Group | null;
  refs: number;
}

interface RefCountedTextureEntry {
  promise: Promise<THREE.Texture | null>;
  texture: THREE.Texture | null;
  refs: number;
}

const modelCache = new Map<string, Promise<THREE.Group | null>>();
const transientModelCache = new Map<string, RefCountedModelEntry>();
const pbrBaseTexCache = new Map<string, RefCountedTextureEntry>();
const coverMaterialCache = new Map<string, Map<THREE.Material, THREE.Material>>();
const sharedGltfLoader = new GLTFLoader();
const sharedTextureLoader = new THREE.TextureLoader();
let detailedModelsEnabled = true;

const MATERIAL_TEX_KEYS = [
  'map',
  'bumpMap',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'alphaMap',
] as const;

function tagMaterialTexturesShared(mat: THREE.Material): void {
  const rec = mat as unknown as Record<string, unknown>;
  for (const key of MATERIAL_TEX_KEYS) {
    const tex = rec[key];
    if (tex instanceof THREE.Texture) {
      tex.userData.sharedTexture = true;
    }
  }
}

function normalizeGeometriesForMerge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry[] {
  if (geos.length <= 1) return geos;
  const anyIndexed = geos.some((g) => g.index !== null);
  const allIndexed = geos.every((g) => g.index !== null);
  const needNonIndexed = anyIndexed && !allIndexed;

  // Find intersection of attribute names present on every geometry
  const commonAttrs = new Set<string>(Object.keys(geos[0].attributes));
  for (let i = 1; i < geos.length; i++) {
    for (const k of [...commonAttrs]) {
      if (!geos[i].attributes[k]) commonAttrs.delete(k);
    }
  }

  return geos.map((g) => {
    const out = needNonIndexed && g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(out.attributes)) {
      if (!commonAttrs.has(k)) {
        out.deleteAttribute(k);
      }
    }
    return out;
  });
}

function mergeMeshGroupByMaterial(
  parent: THREE.Object3D,
  meshes: THREE.Mesh[],
  bakeRelativeTo: THREE.Object3D,
  markShared = true
): void {
  if (meshes.length <= 1) return;
  bakeRelativeTo.updateMatrixWorld(true);
  const invParent = new THREE.Matrix4().copy(bakeRelativeTo.matrixWorld).invert();
  const relMat = new THREE.Matrix4();

  const buckets = new Map<THREE.Material, THREE.Mesh[]>();
  for (const m of meshes) {
    if (Array.isArray(m.material) || !m.geometry) continue;
    let list = buckets.get(m.material);
    if (!list) {
      list = [];
      buckets.set(m.material, list);
    }
    list.push(m);
  }

  for (const [mat, list] of buckets.entries()) {
    if (list.length <= 1) continue;
    const clonedGeos: THREE.BufferGeometry[] = [];
    for (const m of list) {
      const g = m.geometry.clone();
      relMat.multiplyMatrices(invParent, m.matrixWorld);
      g.applyMatrix4(relMat);
      clonedGeos.push(g);
    }
    const normGeos = normalizeGeometriesForMerge(clonedGeos);
    const merged = mergeGeometries(normGeos, false);
    for (const g of clonedGeos) g.dispose();
    for (const g of normGeos) {
      if (!clonedGeos.includes(g)) g.dispose();
    }
    if (!merged) continue;
    if (markShared) merged.userData.sharedGeometry = true;
    const mergedMesh = new THREE.Mesh(merged, mat);
    mergedMesh.name = list[0].name;
    mergedMesh.castShadow = list[0].castShadow;
    mergedMesh.receiveShadow = list[0].receiveShadow;
    if (markShared) mergedMesh.userData.sharedGeometry = true;
    for (const m of list) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    parent.add(mergedMesh);
  }
}

function optimizeGlbGroup(root: THREE.Group, isStaticWhole: boolean, markShared = true): THREE.Group {
  root.updateMatrixWorld(true);
  if (markShared) {
    root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (mesh.geometry) mesh.geometry.userData.sharedGeometry = true;
      if (Array.isArray(mesh.material)) {
        for (const m of mesh.material) tagMaterialTexturesShared(m);
      } else if (mesh.material) {
        tagMaterialTexturesShared(mesh.material);
      }
    });
  }

  if (isStaticWhole) {
    const allMeshes: THREE.Mesh[] = [];
    root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh && !Array.isArray(mesh.material)) {
        allMeshes.push(mesh);
      }
    });
    if (allMeshes.length > 1) {
      mergeMeshGroupByMaterial(root, allMeshes, root, markShared);
    }
  } else {
    // Merge sibling static meshes sharing the exact same material within each named node/joint
    const containers: THREE.Object3D[] = [];
    root.traverse((node) => {
      if (node.children.length > 1) containers.push(node);
    });
    for (const container of containers) {
      const directLeafMeshes = container.children.filter(
        (c): c is THREE.Mesh =>
          (c as THREE.Mesh).isMesh && c.children.length === 0 && !Array.isArray((c as THREE.Mesh).material)
      );
      if (directLeafMeshes.length > 1) {
        mergeMeshGroupByMaterial(container, directLeafMeshes, container, markShared);
      }
    }
  }

  return root;
}

const STATIC_WHOLE_GLBS = new Set<string>([
  MODEL_FILES.cover,
  MODEL_FILES.windowFrame,
  MODEL_FILES.hvacRoof,
  MODEL_FILES.crateTactical,
  MODEL_FILES.serverRack,
  MODEL_FILES.consoleDesk,
]);

function freezeStaticHierarchy(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  root.traverse((node) => {
    node.matrixAutoUpdate = false;
  });
}

export function setDetailedModelsEnabled(enabled: boolean): void {
  detailedModelsEnabled = enabled;
}

function resolveAssetBase(): string {
  const rawBase = import.meta.env.BASE_URL || '/';
  return rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
}

function loadModel(file: string): Promise<THREE.Group | null> {
  if (!detailedModelsEnabled) return Promise.resolve(null);
  const cached = modelCache.get(file);
  if (cached) return cached;

  const base = resolveAssetBase();
  const isStaticWhole = STATIC_WHOLE_GLBS.has(file) || file.startsWith('map_');
  const request = sharedGltfLoader
    .loadAsync(`${base}models/${file}`)
    .then((gltf) => optimizeGlbGroup(gltf.scene, isStaticWhole))
    .catch((error: unknown) => {
      console.warn(`[models] could not load ${file}; keeping procedural fallback`, error);
      return null;
    });
  modelCache.set(file, request);
  return request;
}

function loadUncachedModel(file: string, isStaticWhole = true): Promise<THREE.Group | null> {
  if (!detailedModelsEnabled) return Promise.resolve(null);
  const base = resolveAssetBase();
  return sharedGltfLoader
    .loadAsync(`${base}models/${file}`)
    .then((gltf) => optimizeGlbGroup(gltf.scene, isStaticWhole, false))
    .catch((error: unknown) => {
      console.warn(`[models] could not load ${file}; keeping procedural fallback`, error);
      return null;
    });
}

function disposeTemplateGroup(root: THREE.Object3D): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();
  const disposedTexs = new Set<THREE.Texture>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
      disposedGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const mat of mats) {
      if (disposedMats.has(mat)) continue;
      disposedMats.add(mat);
      const rec = mat as unknown as Record<string, unknown>;
      for (const key of MATERIAL_TEX_KEYS) {
        const tex = rec[key];
        if (tex instanceof THREE.Texture && !disposedTexs.has(tex)) {
          disposedTexs.add(tex);
          tex.dispose();
        }
      }
      mat.dispose();
    }
  });
}

function acquireTransientModel(file: string): Promise<THREE.Group | null> {
  if (!detailedModelsEnabled) return Promise.resolve(null);
  let entry = transientModelCache.get(file);
  if (entry) {
    entry.refs += 1;
    return entry.promise;
  }

  const base = resolveAssetBase();
  const isStaticWhole = STATIC_WHOLE_GLBS.has(file);
  const newEntry: RefCountedModelEntry = {
    promise: Promise.resolve(null),
    group: null,
    refs: 1,
  };
  newEntry.promise = sharedGltfLoader
    .loadAsync(`${base}models/${file}`)
    .then((gltf) => {
      const group = optimizeGlbGroup(gltf.scene, isStaticWhole, true);
      if (newEntry.refs <= 0) {
        disposeTemplateGroup(group);
        return null;
      }
      newEntry.group = group;
      return group;
    })
    .catch((error: unknown) => {
      console.warn(`[models] could not load ${file}; keeping procedural fallback`, error);
      return null;
    });
  transientModelCache.set(file, newEntry);
  return newEntry.promise;
}

function releaseTransientModel(file: string): void {
  const entry = transientModelCache.get(file);
  if (!entry) return;
  entry.refs -= 1;
  if (entry.refs <= 0) {
    transientModelCache.delete(file);
    if (entry.group) {
      disposeTemplateGroup(entry.group);
      entry.group = null;
    }
  }
}

function registerDisposeHook(obj: THREE.Object3D, fn: () => void): void {
  let hooks = obj.userData.__onDispose as Array<() => void> | undefined;
  if (!hooks) {
    hooks = [];
    obj.userData.__onDispose = hooks;
  }
  hooks.push(fn);
}

function acquireBaseTexture(file: string): Promise<THREE.Texture | null> {
  if (!detailedModelsEnabled) return Promise.resolve(null);
  const cached = pbrBaseTexCache.get(file);
  if (cached) {
    cached.refs += 1;
    return cached.promise;
  }

  const base = resolveAssetBase();
  const entry: RefCountedTextureEntry = {
    promise: Promise.resolve(null),
    texture: null,
    refs: 1,
  };
  entry.promise = sharedTextureLoader
    .loadAsync(`${base}textures/${file}`)
    .then((tex) => {
      if (entry.refs <= 0) {
        tex.dispose();
        return null;
      }
      tex.userData.sharedTexture = true;
      entry.texture = tex;
      return tex;
    })
    .catch((error: unknown) => {
      console.warn(`[models] could not load texture ${file}; keeping procedural fallback`, error);
      return null;
    });
  pbrBaseTexCache.set(file, entry);
  return entry.promise;
}

function releaseBaseTexture(file: string): void {
  const entry = pbrBaseTexCache.get(file);
  if (!entry) return;
  entry.refs -= 1;
  if (entry.refs <= 0) {
    pbrBaseTexCache.delete(file);
    if (entry.texture) {
      entry.texture.dispose();
      entry.texture = null;
    }
  }
}

async function applyPbrTextureSet(
  material: THREE.MeshStandardMaterial,
  prefix: PbrTexturePrefix,
  opts: {
    maxAnisotropy: number;
    repeatX: number;
    repeatY: number;
    normalScale?: number;
    aoMapIntensity?: number;
    roughness?: number;
    metalness?: number;
    disposables: Array<{ dispose: () => void }>;
    isDisposed: () => boolean;
    texCache?: Map<string, THREE.Texture>;
  }
): Promise<void> {
  if (!detailedModelsEnabled || opts.isDisposed()) return;
  const baseFile = `${prefix}_basecolor.webp`;
  const normFile = `${prefix}_normal.webp`;
  const ormFile = `${prefix}_orm.webp`;
  let released = false;
  opts.disposables.push({
    dispose: () => {
      if (released) return;
      released = true;
      releaseBaseTexture(baseFile);
      releaseBaseTexture(normFile);
      releaseBaseTexture(ormFile);
    },
  });
  const [baseTex, normTex, ormTex] = await Promise.all([
    acquireBaseTexture(baseFile),
    acquireBaseTexture(normFile),
    acquireBaseTexture(ormFile),
  ]);
  if (opts.isDisposed()) return;

  const configure = (src: THREE.Texture, kind: 'base' | 'norm' | 'orm', srgb: boolean): THREE.Texture => {
    const key = `${prefix}:${kind}:${opts.repeatX}:${opts.repeatY}:${opts.maxAnisotropy}`;
    const existing = opts.texCache?.get(key);
    if (existing) return existing;
    const tex = src.clone();
    tex.userData.sharedTexture = false;
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(opts.repeatX, opts.repeatY);
    tex.anisotropy = opts.maxAnisotropy;
    tex.channel = 0;
    tex.needsUpdate = true;
    opts.texCache?.set(key, tex);
    opts.disposables.push(tex);
    return tex;
  };

  if (baseTex) {
    material.map = configure(baseTex, 'base', true);
  }
  if (normTex) {
    const ns = opts.normalScale ?? 0.75;
    material.normalMap = configure(normTex, 'norm', false);
    material.normalScale.set(ns, ns);
    material.bumpMap = null;
  }
  if (ormTex) {
    const orm = configure(ormTex, 'orm', false);
    material.roughnessMap = orm;
    material.metalnessMap = orm;
    material.aoMap = orm;
    material.aoMapIntensity = opts.aoMapIntensity ?? 0.85;
    material.roughness = opts.roughness ?? 1.0;
    material.metalness = opts.metalness ?? 1.0;
  }
  material.needsUpdate = true;
}

function cloneGlbSubtree(
  source: THREE.Object3D,
  opts: {
    castShadow?: boolean;
    receiveShadow?: boolean;
    shareMaterials?: boolean;
    materialCache?: Map<THREE.Material, THREE.Material>;
  } = {}
): { object: THREE.Object3D; materials: THREE.Material[] } {
  const object = source.clone(true);
  const materialMap = opts.materialCache ?? new Map<THREE.Material, THREE.Material>();
  const materials: THREE.Material[] = [];

  object.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.userData.sharedGeometry = true;
    if (opts.castShadow !== undefined) mesh.castShadow = opts.castShadow;
    if (opts.receiveShadow !== undefined) mesh.receiveShadow = opts.receiveShadow;

    if (opts.shareMaterials) {
      mesh.userData.sharedMaterial = true;
      return;
    }

    if (opts.materialCache) {
      mesh.userData.sharedMaterial = true;
    }

    const cloneMat = (mat: THREE.Material): THREE.Material => {
      const existing = materialMap.get(mat);
      if (existing) return existing;
      const cloned = mat.clone();
      cloned.name = mat.name;
      materialMap.set(mat, cloned);
      materials.push(cloned);
      return cloned;
    };

    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map((m) => cloneMat(m))
      : cloneMat(mesh.material);
  });

  return { object, materials };
}

function scaleBoxUVs(
  geo: THREE.BoxGeometry,
  w: number,
  h: number,
  d: number,
  tileMeters: number
): void {
  const uv = geo.attributes.uv;
  if (!uv || uv.count < 24) return;
  const inv = 1 / Math.max(0.25, tileMeters);
  const faceDims: Array<[number, number]> = [
    [d, h], // +X
    [d, h], // -X
    [w, d], // +Y
    [w, d], // -Y
    [w, h], // +Z
    [w, h], // -Z
  ];
  for (let face = 0; face < 6; face++) {
    const [fw, fh] = faceDims[face];
    const su = Math.max(0.25, fw * inv);
    const sv = Math.max(0.25, fh * inv);
    const start = face * 4;
    for (let i = 0; i < 4; i++) {
      uv.setXY(start + i, uv.getX(start + i) * su, uv.getY(start + i) * sv);
    }
  }
  uv.needsUpdate = true;
}

function isDisposedObject(root: THREE.Object3D): boolean {
  return Boolean(root.userData.__disposed);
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

  ctx.fillStyle = '#283448';
  ctx.fillRect(0, 0, size, size);

  // Subtle vertical architectural cladding panels + rivets
  ctx.fillStyle = '#2f3d54';
  for (let x = 0; x < size; x += 64) {
    ctx.fillRect(x + 2, 2, 58, size - 4);
  }
  ctx.strokeStyle = '#1b2434';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, size - 4, size - 4);
  ctx.beginPath();
  ctx.moveTo(0, size / 2);
  ctx.lineTo(size, size / 2);
  ctx.stroke();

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

function createSoftWallTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Reinforced plywood / composite tactical stud panel
  ctx.fillStyle = '#2b2520';
  ctx.fillRect(0, 0, size, size);

  // Vertical timber / composite ribs
  ctx.fillStyle = '#3b3127';
  for (let x = 0; x < size; x += 32) {
    ctx.fillRect(x, 0, 12, size);
  }

  // Amber-orange hazard chevron breach stripe across middle
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, size * 0.42, size, 32);
  ctx.fillStyle = '#1c1917';
  for (let x = -64; x < size + 64; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, size * 0.42);
    ctx.lineTo(x + 16, size * 0.42);
    ctx.lineTo(x + 34, size * 0.42 + 32);
    ctx.lineTo(x + 18, size * 0.42 + 32);
    ctx.closePath();
    ctx.fill();
  }

  ctx.strokeStyle = '#14110f';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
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

function createSiegeReinforcementTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Heavy corrugated dark gunmetal steel Siege reinforcement plates
  ctx.fillStyle = '#252c36';
  ctx.fillRect(0, 0, size, size);

  // Vertical corrugated ribs
  for (let x = 0; x < size; x += 24) {
    ctx.fillStyle = '#333d4b';
    ctx.fillRect(x, 0, 10, size);
    ctx.fillStyle = '#181e26';
    ctx.fillRect(x + 10, 0, 6, size);
    ctx.fillStyle = '#475569';
    ctx.fillRect(x + 1, 0, 2, size);
  }

  // Horizontal steel locking cross-beams & hydraulic anchor bolts
  for (const y of [44, 128, 212]) {
    ctx.fillStyle = '#1e2530';
    ctx.fillRect(0, y - 10, size, 20);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(0, y - 10, size, 2);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, y + 8, size, 2);
    // Steel bolt rivets
    for (let rx = 18; rx < size; rx += 48) {
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.arc(rx, y, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(rx, y, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Subtle metallic warning stencil stripe along top edge
  ctx.fillStyle = 'rgba(245, 158, 11, 0.55)';
  ctx.fillRect(0, 6, size, 5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

export interface DestructibleMeshEntry {
  group: THREE.Group;
  box: ArenaBox;
  reinforcedMesh?: THREE.Mesh;
  updateHoles?: (holes: readonly WallHole[]) => void;
}

export interface ArenaBuildResult {
  root: THREE.Group;
  prismCore: THREE.Group;
  trussInst: THREE.InstancedMesh;
  wallMeshes: THREE.Object3D[];
  destructibleMeshes: Map<string, DestructibleMeshEntry>;
  dispose: () => void;
}

function alignBoxUVsToSurfaceFrame(geo: THREE.BoxGeometry, box: ArenaBox): void {
  const frame = getSurfaceFrame(box);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  if (!pos || !uv) return;
  const w = Math.max(0.05, box.maxX - box.minX);
  const h = Math.max(0.05, box.maxY - box.minY);
  const d = Math.max(0.05, box.maxZ - box.minZ);
  const spanU = Math.max(0.05, frame.spanU);
  const spanV = Math.max(0.05, frame.spanV);
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const u = frame.axisU === 'x' ? (vx + w / 2) / spanU : (vz + d / 2) / spanU;
    const v = frame.axisV === 'y' ? (vy + h / 2) / spanV : (vz + d / 2) / spanV;
    uv.setXY(i, Math.max(0, Math.min(1, u)), Math.max(0, Math.min(1, v)));
  }
  uv.needsUpdate = true;
}

function createHoleCutoutSurface(
  mesh: THREE.Mesh,
  baseMat: THREE.MeshStandardMaterial,
  box: ArenaBox,
  disposables: Array<{ dispose: () => void }>,
  studs: Array<{ mesh: THREE.Mesh; uPos: number }> = []
): { updateHoles: (holes: readonly WallHole[]) => void } {
  const size = 128;
  let ctx: CanvasRenderingContext2D | null = null;
  let alphaTex: THREE.CanvasTexture | null = null;
  let cutoutMat: THREE.MeshStandardMaterial | null = null;

  const frame = getSurfaceFrame(box);
  const spanU = Math.max(0.05, frame.spanU);
  const spanV = Math.max(0.05, frame.spanV);

  const ensureCutoutAllocated = () => {
    if (cutoutMat && alphaTex && ctx) return;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);

    alphaTex = new THREE.CanvasTexture(canvas);
    alphaTex.minFilter = THREE.LinearFilter;
    alphaTex.magFilter = THREE.LinearFilter;
    alphaTex.generateMipmaps = false;
    alphaTex.needsUpdate = true;

    cutoutMat = baseMat.clone();
    cutoutMat.alphaMap = alphaTex;
    cutoutMat.alphaTest = 0.5;
    cutoutMat.side = THREE.DoubleSide;
    cutoutMat.needsUpdate = true;
    disposables.push(alphaTex, cutoutMat);
  };

  const updateHoles = (holes: readonly WallHole[]) => {
    if (holes.length === 0) {
      if (mesh.material !== baseMat) {
        mesh.material = baseMat;
      }
      for (const stud of studs) {
        stud.mesh.visible = false;
      }
      return;
    }

    ensureCutoutAllocated();
    if (!ctx || !alphaTex || !cutoutMat) return;
    if (mesh.material !== cutoutMat) {
      mesh.material = cutoutMat;
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#000000';

    for (const hole of holes) {
      const cx = (hole.u / spanU) * size;
      const cy = (1 - hole.v / spanV) * size;
      const rx = Math.max(2.2, (hole.radiusU / spanU) * size);
      const ry = Math.max(2.2, (hole.radiusV / spanV) * size);

      ctx.beginPath();
      if (hole.shape === 'bullet') {
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      } else if (hole.shape === 'melee') {
        // Jagged 6-point melee splinter hole
        for (let k = 0; k < 6; k++) {
          const ang = (k / 6) * Math.PI * 2 + 0.25;
          const jitter = k % 2 === 0 ? 1.08 : 0.84;
          const px = cx + Math.cos(ang) * rx * jitter;
          const py = cy + Math.sin(ang) * ry * jitter;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      } else {
        // Rough blast/shotgun/breach jagged edge
        const verts = hole.shape === 'shotgun' ? 9 : 12;
        for (let k = 0; k < verts; k++) {
          const ang = (k / verts) * Math.PI * 2;
          const jitter = 0.88 + (((k * 37 + Math.round(cx)) % 5) * 0.06);
          const px = cx + Math.cos(ang) * rx * jitter;
          const py = cy + Math.sin(ang) * ry * jitter;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      }
      ctx.fill();
    }
    alphaTex.needsUpdate = true;

    // Reveal intact internal studs/joists; hide those destroyed by shotgun or explosive breaches
    for (const stud of studs) {
      let broken = false;
      for (const hole of holes) {
        if (!createHoleSpec(hole.shape).breaksStuds) continue;
        if (Math.abs(stud.uPos - hole.u) <= hole.radiusU * 0.92) {
          broken = true;
          break;
        }
      }
      stud.mesh.visible = !broken;
    }
  };

  return { updateHoles };
}

export function buildArenaScene(
  scene: THREE.Scene,
  maxAnisotropy: number,
  mapDef: MapDefinition = getMapDefinition('annex'),
  onLandmarksReady?: () => void
): ArenaBuildResult {
  const root = new THREE.Group();
  root.name = `ArenaMap_${mapDef.id}`;
  scene.add(root);

  const disposables: Array<{ dispose: () => void }> = [];
  const pbrMapCache = new Map<string, THREE.Texture>();
  const pbrTasks: Array<Promise<void>> = [];
  const wallMeshes: THREE.Object3D[] = [];
  const destructibleMeshes = new Map<string, DestructibleMeshEntry>();
  const coverSlots: Array<{ group: THREE.Group; box: ArenaBox }> = [];
  const glassSlots: Array<{ box: ArenaBox; fallbackFrames: THREE.Object3D[] }> = [];
  let disposed = false;

  const theme = MAP_THEMES[mapDef.id];
  const isCompound = theme.isSiegeCompound;

  const floorTex = isCompound
    ? createAsphaltCourtyardTexture(maxAnisotropy)
    : createArenaFloorTextures(maxAnisotropy);
  const panelTex = createCarbonPanelTexture(maxAnisotropy);
  const siegeDrywallTex = isCompound ? createSiegeDrywallTexture(maxAnisotropy) : null;
  const softWallTex = siegeDrywallTex ? siegeDrywallTex.map : createSoftWallTexture(maxAnisotropy);
  const barricadeTex = isCompound ? createSiegeBarricadeTexture(maxAnisotropy) : null;
  disposables.push(floorTex.map, floorTex.bumpMap, panelTex.map, panelTex.bumpMap, softWallTex);
  if (siegeDrywallTex) disposables.push(siegeDrywallTex.bumpMap);
  if (barricadeTex) disposables.push(barricadeTex.map, barricadeTex.bumpMap);

  // Main Arena / Exterior Courtyard Ground
  const floorGeo = new THREE.PlaneGeometry(ARENA_HALF_SIZE * 2, ARENA_HALF_SIZE * 2);
  const floorMat = new THREE.MeshStandardMaterial({
    color: isCompound ? theme.exteriorGroundTint : 0xffffff,
    map: floorTex.map,
    bumpMap: floorTex.bumpMap,
    bumpScale: isCompound ? 0.04 : 0.03,
    roughness: isCompound ? 0.9 : 0.78,
    metalness: isCompound ? 0.04 : 0.12,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.matrixAutoUpdate = false;
  floor.updateMatrix();
  root.add(floor);
  disposables.push(floorGeo, floorMat);

  if (!isCompound) {
    pbrTasks.push(
      applyPbrTextureSet(floorMat, 'floor_tactical', {
        maxAnisotropy,
        repeatX: 21,
        repeatY: 21,
        normalScale: 0.7,
        aoMapIntensity: 0.85,
        disposables,
        isDisposed: () => disposed,
        texCache: pbrMapCache,
      })
    );
  }

  // Interior Building Flooring Contrast Pad (for compound maps, cleanly lifted with polygonOffset)
  if (isCompound) {
    const padW = mapDef.id === 'foundry' ? 42.2 : mapDef.id === 'estate' ? 34.2 : 38.2;
    const padD = mapDef.id === 'foundry' ? 36.2 : mapDef.id === 'estate' ? 30.2 : 34.2;
    const intFloorGeo = new THREE.PlaneGeometry(padW, padD);
    const intFloorMat = new THREE.MeshStandardMaterial({
      color: theme.interiorFloorTint,
      roughness: 0.64,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const intFloor = new THREE.Mesh(intFloorGeo, intFloorMat);
    intFloor.rotation.x = -Math.PI / 2;
    intFloor.position.y = 0.028;
    intFloor.receiveShadow = true;
    intFloor.matrixAutoUpdate = false;
    intFloor.updateMatrix();
    root.add(intFloor);
    disposables.push(intFloorGeo, intFloorMat);

    pbrTasks.push(
      applyPbrTextureSet(intFloorMat, 'floor_tactical', {
        maxAnisotropy,
        repeatX: Math.max(4, Math.round(padW / 3.6)),
        repeatY: Math.max(4, Math.round(padD / 3.6)),
        normalScale: 0.48,
        aoMapIntensity: 0.8,
        disposables,
        isDisposed: () => disposed,
        texCache: pbrMapCache,
      })
    );
  }

  // Neon Team Staging Strips (only on Prism Labyrinth laser-tag arena — never on realistic Siege compounds)
  if (!isCompound) {
    const stripeGeo = new THREE.PlaneGeometry(8, 22);
    const cobaltFloorMat = new THREE.MeshStandardMaterial({
      color: 0x0c4a6e,
      emissive: 0x0284c7,
      emissiveIntensity: 0.3,
      roughness: 0.35,
      metalness: 0.4,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const crimsonFloorMat = new THREE.MeshStandardMaterial({
      color: 0x881337,
      emissive: 0xe11d48,
      emissiveIntensity: 0.3,
      roughness: 0.35,
      metalness: 0.4,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const cobaltZone = new THREE.Mesh(stripeGeo, cobaltFloorMat);
    cobaltZone.rotation.x = -Math.PI / 2;
    cobaltZone.position.set(-34, 0.036, 0);
    cobaltZone.matrixAutoUpdate = false;
    cobaltZone.updateMatrix();
    root.add(cobaltZone);

    const crimsonZone = new THREE.Mesh(stripeGeo, crimsonFloorMat);
    crimsonZone.rotation.x = -Math.PI / 2;
    crimsonZone.position.set(34, 0.036, 0);
    crimsonZone.matrixAutoUpdate = false;
    crimsonZone.updateMatrix();
    root.add(crimsonZone);
    disposables.push(stripeGeo, cobaltFloorMat, crimsonFloorMat);
  }

  // Shared Architectural Materials (themed per Siege map & upgraded asynchronously with PBR sets)
  const wallMat = new THREE.MeshStandardMaterial({
    color: theme.exteriorWallTint,
    map: panelTex.map,
    bumpMap: panelTex.bumpMap,
    bumpScale: 0.04,
    roughness: isCompound ? 0.78 : 0.66,
    metalness: isCompound ? 0.08 : 0.22,
  });
  const interiorWallMat = new THREE.MeshStandardMaterial({
    color: theme.interiorWallTint,
    map: panelTex.map,
    bumpMap: panelTex.bumpMap,
    bumpScale: 0.03,
    roughness: isCompound ? 0.76 : 0.62,
    metalness: isCompound ? 0.06 : 0.18,
  });
  const softWallMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: softWallTex,
    bumpMap: siegeDrywallTex ? siegeDrywallTex.bumpMap : undefined,
    bumpScale: siegeDrywallTex ? 0.05 : 0,
    roughness: 0.86,
    metalness: 0.05,
  });
  const reinforcedWallTex = createSiegeReinforcementTexture(maxAnisotropy);
  const reinforcedWallMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: reinforcedWallTex,
    roughness: 0.36,
    metalness: 0.78,
  });
  disposables.push(reinforcedWallTex, reinforcedWallMat);
  // Iconic Siege destructible wooden Yellow-X barricade material for compound exterior windows
  const barricadeMat = barricadeTex
    ? new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: barricadeTex.map,
        bumpMap: barricadeTex.bumpMap,
        bumpScale: 0.05,
        roughness: 0.84,
        metalness: 0.04,
      })
    : null;
  // Glossy specular glass without MeshPhysicalMaterial transmission (avoids extra full-scene GPU pass!)
  const glassMat = new THREE.MeshStandardMaterial({
    color: isCompound ? 0x94b8cc : 0x7dd3fc,
    emissive: isCompound ? 0x0f172a : 0x0284c7,
    emissiveIntensity: isCompound ? 0.05 : 0.16,
    roughness: 0.08,
    metalness: 0.28,
    envMapIntensity: 1.4,
    transparent: true,
    opacity: isCompound ? 0.36 : 0.34,
    depthWrite: false,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    color: theme.deckTint,
    roughness: isCompound ? 0.66 : 0.45,
    metalness: isCompound ? 0.36 : 0.45,
  });
  const slabMat = new THREE.MeshStandardMaterial({
    color: theme.slabTint,
    roughness: isCompound ? 0.72 : 0.52,
    metalness: isCompound ? 0.12 : 0.32,
  });
  const trimNeutralMat = new THREE.MeshStandardMaterial({
    color: isCompound ? theme.trimTint : 0xf59e0b,
    emissive: isCompound ? 0x000000 : 0xf59e0b,
    emissiveIntensity: isCompound ? 0 : 0.72,
    roughness: isCompound ? 0.55 : 0.22,
    metalness: isCompound ? 0.45 : 0.12,
  });
  const trimCobaltMat = new THREE.MeshStandardMaterial({
    color: isCompound ? 0x3b4d63 : 0x22d3ee,
    emissive: isCompound ? 0x000000 : 0x06b6d4,
    emissiveIntensity: isCompound ? 0 : 0.85,
    roughness: isCompound ? 0.52 : 0.2,
    metalness: isCompound ? 0.45 : 0.1,
  });
  const trimCrimsonMat = new THREE.MeshStandardMaterial({
    color: isCompound ? 0x5c3a3a : 0xfb7185,
    emissive: isCompound ? 0x000000 : 0xe11d48,
    emissiveIntensity: isCompound ? 0 : 0.85,
    roughness: isCompound ? 0.52 : 0.2,
    metalness: isCompound ? 0.45 : 0.1,
  });
  const plinthMat = new THREE.MeshStandardMaterial({
    color: isCompound ? 0x4b535e : 0x8ea0b8,
    roughness: 0.78,
    metalness: isCompound ? 0.22 : 0.35,
  });
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xd97706,
    emissiveIntensity: 0.35,
    roughness: 0.35,
    metalness: 0.55,
  });

  const softFloorMat = softWallMat.clone();
  softFloorMat.color.setHex(0x8d6e53);
  const studMat = new THREE.MeshStandardMaterial({
    color: 0x7c5838,
    roughness: 0.9,
    metalness: 0.04,
  });
  const joistMat = new THREE.MeshStandardMaterial({
    color: 0x6b4c32,
    roughness: 0.9,
    metalness: 0.05,
  });
  const lightPropMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xfff3d1,
    emissiveIntensity: 1.8,
    roughness: 0.25,
    metalness: 0.2,
  });

  disposables.push(
    wallMat,
    interiorWallMat,
    softWallMat,
    softFloorMat,
    studMat,
    joistMat,
    lightPropMat,
    glassMat,
    deckMat,
    slabMat,
    trimNeutralMat,
    trimCobaltMat,
    trimCrimsonMat,
    plinthMat,
    cableMat
  );
  if (barricadeMat) disposables.push(barricadeMat);

  // Upgrade architectural materials with seamless 1024px/2048px PBR sets (BaseColor, Normal, ORM)
  pbrTasks.push(
    applyPbrTextureSet(wallMat, 'wall_concrete', {
      maxAnisotropy,
      repeatX: 1,
      repeatY: 1,
      normalScale: 0.78,
      aoMapIntensity: 0.85,
      disposables,
      isDisposed: () => disposed,
      texCache: pbrMapCache,
    }),
    applyPbrTextureSet(interiorWallMat, 'wall_interior', {
      maxAnisotropy,
      repeatX: 1,
      repeatY: 1,
      normalScale: 0.65,
      aoMapIntensity: 0.85,
      disposables,
      isDisposed: () => disposed,
      texCache: pbrMapCache,
    }),
    applyPbrTextureSet(deckMat, 'metal_trim', {
      maxAnisotropy,
      repeatX: 1,
      repeatY: 1,
      normalScale: 0.7,
      aoMapIntensity: 0.8,
      disposables,
      isDisposed: () => disposed,
      texCache: pbrMapCache,
    }),
    applyPbrTextureSet(slabMat, 'wall_interior', {
      maxAnisotropy,
      repeatX: 1,
      repeatY: 1,
      normalScale: 0.5,
      aoMapIntensity: 0.75,
      disposables,
      isDisposed: () => disposed,
      texCache: pbrMapCache,
    }),
    applyPbrTextureSet(plinthMat, 'metal_trim', {
      maxAnisotropy,
      repeatX: 1,
      repeatY: 1,
      normalScale: 0.65,
      aoMapIntensity: 0.8,
      disposables,
      isDisposed: () => disposed,
      texCache: pbrMapCache,
    })
  );
  if (!isCompound) {
    pbrTasks.push(
      applyPbrTextureSet(softWallMat, 'soft_wall_breach', {
        maxAnisotropy,
        repeatX: 1,
        repeatY: 1,
        normalScale: 0.85,
        aoMapIntensity: 0.9,
        disposables,
        isDisposed: () => disposed,
        texCache: pbrMapCache,
      }),
      applyPbrTextureSet(softFloorMat, 'soft_wall_breach', {
        maxAnisotropy,
        repeatX: 1,
        repeatY: 1,
        normalScale: 0.85,
        aoMapIntensity: 0.9,
        disposables,
        isDisposed: () => disposed,
        texCache: pbrMapCache,
      })
    );
  }

  const staticBuckets = {
    wallNoShadow: [] as THREE.BufferGeometry[],
    wallShadow: [] as THREE.BufferGeometry[],
    interiorWall: [] as THREE.BufferGeometry[],
    slab: [] as THREE.BufferGeometry[],
    deck: [] as THREE.BufferGeometry[],
    plinth: [] as THREE.BufferGeometry[],
    trimNeutral: [] as THREE.BufferGeometry[],
    trimCobalt: [] as THREE.BufferGeometry[],
    trimCrimson: [] as THREE.BufferGeometry[],
  };

  const pushBox = (
    bucket: THREE.BufferGeometry[],
    w: number,
    h: number,
    d: number,
    tx: number,
    ty: number,
    tz: number,
    tileMeters = 3.4
  ) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    scaleBoxUVs(geo, w, h, d, tileMeters);
    geo.translate(tx, ty, tz);
    bucket.push(geo);
  };

  for (const box of mapDef.boxes) {
    const w = Math.max(0.05, box.maxX - box.minX);
    const h = Math.max(0.05, box.maxY - box.minY);
    const d = Math.max(0.05, box.maxZ - box.minZ);
    const cx = (box.minX + box.maxX) / 2;
    const cy = (box.minY + box.maxY) / 2;
    const cz = (box.minZ + box.maxZ) / 2;

    if (box.kind === 'glass') {
      const group = new THREE.Group();
      group.position.set(cx, cy, cz);

      const useBarricade = barricadeMat !== null && isExteriorWindowBox(mapDef.id, box);
      const bodyGeo = new THREE.BoxGeometry(w, h, d);
      const body = new THREE.Mesh(bodyGeo, useBarricade ? barricadeMat! : glassMat);
      body.castShadow = useBarricade;
      body.receiveShadow = useBarricade;
      group.add(body);
      wallMeshes.push(body);
      disposables.push(bodyGeo);

      const frameH = 0.09;
      const topFrameGeo = new THREE.BoxGeometry(w + 0.08, frameH, d + 0.08);
      const topFrame = new THREE.Mesh(topFrameGeo, plinthMat);
      topFrame.position.y = h / 2 - frameH / 2;
      group.add(topFrame);

      const botFrame = new THREE.Mesh(topFrameGeo, plinthMat);
      botFrame.position.y = -h / 2 + frameH / 2;
      group.add(botFrame);
      disposables.push(topFrameGeo);

      glassSlots.push({ box, fallbackFrames: [topFrame, botFrame] });
      destructibleMeshes.set(box.id, { group, box });
      root.add(group);
      continue;
    }

    if (box.kind === 'soft_wall') {
      const group = new THREE.Group();
      group.position.set(cx, cy, cz);

      const frame = getSurfaceFrame(box);
      const studs: Array<{ mesh: THREE.Mesh; uPos: number }> = [];
      const studSpan = frame.spanU;
      const studCount = Math.max(2, Math.floor(studSpan / 0.72));
      const studThick = Math.max(0.04, Math.min(w, d) * 0.52);
      const studGeo =
        frame.axisU === 'x'
          ? new THREE.BoxGeometry(0.075, Math.max(0.1, h - 0.16), studThick)
          : new THREE.BoxGeometry(studThick, Math.max(0.1, h - 0.16), 0.075);
      disposables.push(studGeo);
      for (let i = 1; i < studCount; i++) {
        const uPos = (studSpan * i) / studCount;
        const localU = uPos - studSpan / 2;
        const stud = new THREE.Mesh(studGeo, studMat);
        if (frame.axisU === 'x') stud.position.set(localU, 0, 0);
        else stud.position.set(0, 0, localU);
        // Hidden while intact; revealed by updateHoles once >= 1 hole is punched
        stud.visible = false;
        group.add(stud);
        studs.push({ mesh: stud, uPos });
      }

      const bodyGeo = new THREE.BoxGeometry(w, h, d);
      alignBoxUVsToSurfaceFrame(bodyGeo, box);
      const body = new THREE.Mesh(bodyGeo, softWallMat);
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);
      wallMeshes.push(body);
      disposables.push(bodyGeo);
      const cutout = createHoleCutoutSurface(body, softWallMat, box, disposables, studs);

      // Merge static topRail and botRail frame geometries into static merged buckets
      pushBox(staticBuckets.trimNeutral, w + 0.06, 0.14, d + 0.06, cx, cy + h / 2 - 0.12, cz);
      pushBox(staticBuckets.plinth, w + 0.06, 0.14, d + 0.06, cx, cy - h / 2 + 0.08, cz);

      // Corrugated dark steel Siege wall reinforcement armor (toggled on when Defender reinforces)
      const reinfGeo = new THREE.BoxGeometry(w + 0.04, h + 0.02, d + 0.04);
      scaleBoxUVs(reinfGeo, w + 0.04, h + 0.02, d + 0.04, 2.2);
      const reinforcedMesh = new THREE.Mesh(reinfGeo, reinforcedWallMat);
      reinforcedMesh.visible = false;
      reinforcedMesh.castShadow = true;
      reinforcedMesh.receiveShadow = true;
      group.add(reinforcedMesh);
      disposables.push(reinfGeo);

      destructibleMeshes.set(box.id, { group, box, reinforcedMesh, updateHoles: cutout.updateHoles });
      root.add(group);
      continue;
    }

    if (box.kind === 'soft_floor') {
      const group = new THREE.Group();
      group.position.set(cx, cy, cz);

      const frame = getSurfaceFrame(box);
      const joists: Array<{ mesh: THREE.Mesh; uPos: number }> = [];
      const spanU = frame.spanU;
      const joistCount = Math.max(2, Math.floor(spanU / 0.78));
      const joistGeo = new THREE.BoxGeometry(0.09, Math.max(0.06, h * 0.55), Math.max(0.1, d - 0.12));
      disposables.push(joistGeo);
      for (let i = 1; i < joistCount; i++) {
        const uPos = (spanU * i) / joistCount;
        const joist = new THREE.Mesh(joistGeo, joistMat);
        joist.position.set(uPos - spanU / 2, 0, 0);
        // Hidden while intact; revealed by updateHoles once >= 1 hole is punched
        joist.visible = false;
        group.add(joist);
        joists.push({ mesh: joist, uPos });
      }

      const bodyGeo = new THREE.BoxGeometry(w, h, d);
      alignBoxUVsToSurfaceFrame(bodyGeo, box);
      const body = new THREE.Mesh(bodyGeo, softFloorMat);
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);
      wallMeshes.push(body);
      disposables.push(bodyGeo);
      const cutout = createHoleCutoutSurface(body, softFloorMat, box, disposables, joists);

      destructibleMeshes.set(box.id, { group, box, updateHoles: cutout.updateHoles });
      root.add(group);
      continue;
    }

    if (box.kind === 'hatch') {
      const group = new THREE.Group();
      group.position.set(cx, cy, cz);

      const bodyGeo = new THREE.BoxGeometry(w, h, d);
      alignBoxUVsToSurfaceFrame(bodyGeo, box);
      const hatchBaseMat = barricadeMat ?? softWallMat;
      const body = new THREE.Mesh(bodyGeo, hatchBaseMat);
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);
      wallMeshes.push(body);
      disposables.push(bodyGeo);
      const cutout = createHoleCutoutSurface(body, hatchBaseMat, box, disposables);

      // Steel perimeter hatch lip
      const rimGeo = new THREE.BoxGeometry(w + 0.08, h * 0.4, d + 0.08);
      const rim = new THREE.Mesh(rimGeo, trimNeutralMat);
      rim.position.y = h * 0.25;
      group.add(rim);
      disposables.push(rimGeo);

      // Reinforced steel hatch plate
      const reinfGeo = new THREE.BoxGeometry(w + 0.06, h + 0.04, d + 0.06);
      scaleBoxUVs(reinfGeo, w + 0.06, h + 0.04, d + 0.06, 1.8);
      const reinforcedMesh = new THREE.Mesh(reinfGeo, reinforcedWallMat);
      reinforcedMesh.visible = false;
      reinforcedMesh.castShadow = true;
      reinforcedMesh.receiveShadow = true;
      group.add(reinforcedMesh);
      disposables.push(reinfGeo);

      destructibleMeshes.set(box.id, { group, box, reinforcedMesh, updateHoles: cutout.updateHoles });
      root.add(group);
      continue;
    }

    if (box.kind === 'barricade') {
      const group = new THREE.Group();
      group.position.set(cx, cy, cz);

      const bodyGeo = new THREE.BoxGeometry(w, h, d);
      alignBoxUVsToSurfaceFrame(bodyGeo, box);
      const barBaseMat = barricadeMat ?? softWallMat;
      const body = new THREE.Mesh(bodyGeo, barBaseMat);
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);
      wallMeshes.push(body);
      disposables.push(bodyGeo);
      const cutout = createHoleCutoutSurface(body, barBaseMat, box, disposables);

      const barFrameGeo = new THREE.BoxGeometry(w + 0.06, 0.1, d + 0.06);
      const topBar = new THREE.Mesh(barFrameGeo, plinthMat);
      topBar.position.y = h / 2 - 0.05;
      group.add(topBar);
      disposables.push(barFrameGeo);

      destructibleMeshes.set(box.id, { group, box, updateHoles: cutout.updateHoles });
      root.add(group);
      continue;
    }

    if (box.kind === 'light_prop') {
      const group = new THREE.Group();
      group.position.set(cx, cy, cz);

      const housingGeo = new THREE.BoxGeometry(w, h, d);
      const lightMesh = new THREE.Mesh(housingGeo, lightPropMat);
      group.add(lightMesh);
      disposables.push(housingGeo);

      destructibleMeshes.set(box.id, { group, box });
      root.add(group);
      continue;
    }

    if (box.kind === 'cover') {
      const group = new THREE.Group();
      group.position.set(cx, cy, cz);

      const bodyGeo = new THREE.BoxGeometry(w, h, d);
      scaleBoxUVs(bodyGeo, w, h, d, 2.8);
      const body = new THREE.Mesh(bodyGeo, wallMat);
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);
      wallMeshes.push(body);
      disposables.push(bodyGeo);

      const trimMat =
        box.team === 'cobalt'
          ? trimCobaltMat
          : box.team === 'crimson'
            ? trimCrimsonMat
            : trimNeutralMat;
      const trimGeo = new THREE.BoxGeometry(w + 0.06, 0.1, d + 0.06);
      const trim = new THREE.Mesh(trimGeo, trimMat);
      trim.position.y = h / 2 - 0.18;
      group.add(trim);
      disposables.push(trimGeo);

      const pGeo = new THREE.BoxGeometry(w + 0.14, 0.18, d + 0.14);
      const pMesh = new THREE.Mesh(pGeo, plinthMat);
      pMesh.position.y = -h / 2 + 0.12;
      group.add(pMesh);
      disposables.push(pGeo);

      coverSlots.push({ group, box });
      root.add(group);
      continue;
    }

    // Batch ALL static boxes (walls, pillars, slabs, platforms) into merged geometry buckets to slash GPU draw calls
    if (box.kind === 'floor_slab') {
      // Single clean slab volume with zero coplanar top/bottom trim so floors NEVER Z-fight or flicker
      pushBox(staticBuckets.slab, w, h, d, cx, cy, cz, 4.0);
    } else if (box.kind === 'platform') {
      pushBox(staticBuckets.deck, w, h, d, cx, cy, cz, 3.0);
      // Recessed side-only accent collar well below walkable top (maxY - 0.06) to prevent top-face Z-fighting
      pushBox(staticBuckets.trimNeutral, w + 0.06, 0.08, d + 0.06, cx, cy + h / 2 - 0.12, cz);
    } else if (box.kind === 'pillar' || box.kind === 'base_arch') {
      pushBox(staticBuckets.wallShadow, w, h, d, cx, cy, cz, 3.4);
      const trimBucket =
        box.team === 'cobalt'
          ? staticBuckets.trimCobalt
          : box.team === 'crimson'
            ? staticBuckets.trimCrimson
            : staticBuckets.trimNeutral;
      pushBox(trimBucket, w + 0.06, 0.1, d + 0.06, cx, cy + h / 2 - 0.18, cz);
      // Keep base plinth lifted 0.03 above y=0 so it never Z-fights with ground/interior floor planes
      pushBox(staticBuckets.plinth, w + 0.14, 0.18, d + 0.14, cx, cy - h / 2 + 0.12, cz, 2.8);
    } else {
      // wall: distinguish interior partitions from concrete exterior/perimeter walls
      const isInteriorWall =
        box.id.includes('-int-') ||
        box.id.includes('2f-int') ||
        box.id.includes('lab-ring') ||
        box.id.includes('lab-ch');
      pushBox(
        isInteriorWall ? staticBuckets.interiorWall : staticBuckets.wallNoShadow,
        w,
        h,
        d,
        cx,
        cy,
        cz,
        isInteriorWall ? 3.2 : 3.8
      );
      const bandBucket =
        box.team === 'cobalt'
          ? staticBuckets.trimCobalt
          : box.team === 'crimson'
            ? staticBuckets.trimCrimson
            : staticBuckets.plinth;
      pushBox(
        bandBucket,
        w > d ? Math.max(0.1, w - 0.24) : w + 0.05,
        0.12,
        d > w ? Math.max(0.1, d - 0.24) : d + 0.05,
        cx,
        cy + h / 2 - 0.16,
        cz,
        2.8
      );
      if (box.minY < 0.2) {
        pushBox(
          staticBuckets.plinth,
          w > d ? Math.max(0.1, w - 0.12) : w + 0.06,
          0.18,
          d > w ? Math.max(0.1, d - 0.12) : d + 0.06,
          cx,
          cy - h / 2 + 0.12,
          cz,
          2.8
        );
      }
    }
  }

  // Ramps & Interior Staircases (merged into staticBuckets.deck to eliminate per-ramp draw calls)
  for (const ramp of mapDef.ramps) {
    const w = ramp.maxX - ramp.minX;
    const d = ramp.maxZ - ramp.minZ;
    const rise = ramp.highY - ramp.lowY;
    const run = ramp.axis === 'x' ? w : d;
    const angle = Math.atan2(rise, run);
    const hyp = Math.hypot(run, rise) - 0.04;

    const rw = ramp.axis === 'x' ? Math.max(0.2, hyp) : Math.max(0.2, w - 0.06);
    const rd = ramp.axis === 'x' ? Math.max(0.2, d - 0.06) : Math.max(0.2, hyp);
    const geo = new THREE.BoxGeometry(rw, 0.16, rd);
    scaleBoxUVs(geo, rw, 0.16, rd, 3.0);
    if (ramp.axis === 'x') {
      geo.rotateZ(ramp.highEnd === 'max' ? angle : -angle);
    } else {
      geo.rotateX(ramp.highEnd === 'max' ? -angle : angle);
    }
    geo.translate(
      (ramp.minX + ramp.maxX) / 2,
      (ramp.lowY + ramp.highY) / 2 - 0.1,
      (ramp.minZ + ramp.maxZ) / 2
    );
    staticBuckets.deck.push(geo);

    if (rise > 1.2) {
      const steps = 10;
      const tw = ramp.axis === 'x' ? 0.14 : Math.max(0.4, w - 0.34);
      const td = ramp.axis === 'x' ? Math.max(0.4, d - 0.34) : 0.14;
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const frac = ramp.highEnd === 'max' ? t : 1 - t;
        const sx = ramp.axis === 'x' ? ramp.minX + t * w : (ramp.minX + ramp.maxX) / 2;
        const sz = ramp.axis === 'z' ? ramp.minZ + t * d : (ramp.minZ + ramp.maxZ) / 2;
        const sy = ramp.lowY + frac * rise + 0.025;
        pushBox(staticBuckets.trimNeutral, tw, 0.05, td, sx, sy, sz);
      }
    }
  }

  // Exterior Rappel Anchor Lines & Carabiners (merged by material into static meshes)
  const rappelPadMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  disposables.push(rappelPadMat);
  const rappelCableGeos: THREE.BufferGeometry[] = [];
  const rappelPadGeos: THREE.BufferGeometry[] = [];
  for (const r of mapDef.rappels) {
    const cableH = Math.max(1.5, r.topY - r.bottomY + 1.8);
    const cableGeo = new THREE.CylinderGeometry(0.032, 0.032, cableH, 8);
    cableGeo.translate(r.x, r.bottomY + cableH / 2, r.z);
    rappelCableGeos.push(cableGeo);

    const padGeo = new THREE.RingGeometry(0.55, 0.72, 20);
    padGeo.rotateX(-Math.PI / 2);
    padGeo.translate(r.x, r.bottomY + 0.045, r.z);
    rappelPadGeos.push(padGeo);

    pushBox(staticBuckets.trimCobalt, 0.42, 0.18, 0.42, r.topX, r.topY + 0.12, r.topZ);
  }

  // Emit batched static BufferGeometry meshes
  const emitMerged = (
    geos: THREE.BufferGeometry[],
    mat: THREE.Material,
    castShadow: boolean,
    receiveShadow: boolean,
    addToWalls = true
  ) => {
    if (geos.length === 0) return;
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) return;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    root.add(mesh);
    if (addToWalls) wallMeshes.push(mesh);
    disposables.push(merged);
  };

  emitMerged(staticBuckets.wallNoShadow, wallMat, false, true);
  emitMerged(staticBuckets.wallShadow, wallMat, true, true);
  emitMerged(staticBuckets.interiorWall, interiorWallMat, false, true);
  emitMerged(staticBuckets.slab, slabMat, true, true);
  emitMerged(staticBuckets.deck, deckMat, true, true);
  emitMerged(staticBuckets.plinth, plinthMat, false, true);
  emitMerged(staticBuckets.trimNeutral, trimNeutralMat, false, false);
  emitMerged(staticBuckets.trimCobalt, trimCobaltMat, false, false);
  emitMerged(staticBuckets.trimCrimson, trimCrimsonMat, false, false);
  emitMerged(rappelCableGeos, cableMat, false, false, false);
  emitMerged(rappelPadGeos, rappelPadMat, false, false, false);

  // Overhead Architectural Beams
  const beamGeo = new THREE.BoxGeometry(84, 0.85, 1.3);
  scaleBoxUVs(beamGeo, 84, 0.85, 1.3, 3.5);
  const beamMat = new THREE.MeshStandardMaterial({
    color: 0x7b8ea6,
    roughness: 0.55,
    metalness: 0.7,
  });
  void applyPbrTextureSet(beamMat, 'metal_trim', {
    maxAnisotropy,
    repeatX: 1,
    repeatY: 1,
    normalScale: 0.6,
    aoMapIntensity: 0.8,
    disposables,
    isDisposed: () => disposed,
    texCache: pbrMapCache,
  });
  const trussInst = new THREE.InstancedMesh(beamGeo, beamMat, 7);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 7; i++) {
    dummy.position.set(0, 12.0, -30 + i * 10);
    dummy.updateMatrix();
    trussInst.setMatrixAt(i, dummy.matrix);
  }
  trussInst.instanceMatrix.needsUpdate = true;
  trussInst.computeBoundingSphere();
  trussInst.matrixAutoUpdate = false;
  trussInst.updateMatrix();
  // Only show floating stadium roof trusses on Prism Labyrinth; Siege compounds have real enclosed roofs!
  trussInst.visible = !isCompound;
  root.add(trussInst);
  disposables.push(trussInst, beamGeo, beamMat);

  // Central Prism Core Monument (only visible in Labyrinth arena; hidden on grounded Siege compounds)
  const hasCenterDais = mapDef.boxes.some((b) => b.id === 'center-dais');
  const prismCore = new THREE.Group();
  prismCore.position.set(0, hasCenterDais ? 5.2 : 10.6, 0);
  prismCore.visible = !isCompound;

  const outerOctGeo = new THREE.OctahedronGeometry(hasCenterDais ? 1.55 : 1.15, 0);
  const outerOctMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.65,
    roughness: 0.14,
    metalness: 0.85,
  });
  const outerOct = new THREE.Mesh(outerOctGeo, outerOctMat);
  prismCore.add(outerOct);

  const ringGeo = new THREE.TorusGeometry(hasCenterDais ? 2.5 : 1.9, 0.11, 12, 36);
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

  prismCore.userData.ring1 = ring1;
  prismCore.userData.ring2 = ring2;

  root.add(prismCore);
  disposables.push(outerOctGeo, outerOctMat, ringGeo, ringMat);

  // Build enclosed Siege roof, skylight, color-coded rooms, handrails, door frames, interior & exterior props
  buildSiegeMapDressing(root, mapDef, maxAnisotropy, disposables, wallMeshes);

  // Mount Siege Compound CCTV security camera domes with red indicator lens (merged into 2 static meshes)
  const mapCams = getMapSecurityCameras(mapDef.id);
  if (mapCams.length > 0) {
    const camShellMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.35,
      metalness: 0.72,
    });
    const camLedMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    disposables.push(camShellMat, camLedMat);

    const camShellGeos: THREE.BufferGeometry[] = [];
    const camLedGeos: THREE.BufferGeometry[] = [];
    for (const cam of mapCams) {
      const cy = cam.y + 0.14;
      const baseGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.08, 12);
      baseGeo.translate(cam.x, cy + 0.05, cam.z);
      camShellGeos.push(baseGeo);

      const domeGeo = new THREE.SphereGeometry(0.11, 12, 8);
      domeGeo.translate(cam.x, cy - 0.02, cam.z);
      camShellGeos.push(domeGeo);

      const ledGeo = new THREE.SphereGeometry(0.028, 8, 6);
      ledGeo.translate(
        cam.x - Math.sin(cam.baseYaw) * 0.095,
        cy - 0.04,
        cam.z - Math.cos(cam.baseYaw) * 0.095
      );
      camLedGeos.push(ledGeo);
    }
    emitMerged(camShellGeos, camShellMat, false, false, false);
    emitMerged(camLedGeos, camLedMat, false, false, false);
  }

  void Promise.all([
    ...pbrTasks,
    mountArenaLandmarks(
      root,
      prismCore,
      coverSlots,
      glassSlots,
      mapDef.id,
      hasCenterDais,
      isCompound,
      disposables,
      () => disposed
    ),
  ]).then(() => {
    if (!disposed) onLandmarksReady?.();
  });

  return {
    root,
    prismCore,
    trussInst,
    wallMeshes,
    destructibleMeshes,
    dispose: () => {
      disposed = true;
      root.userData.__disposed = true;
      scene.remove(root);
      for (const d of disposables) d.dispose();
    },
  };
}

interface PropPlacement {
  kind: 'hvacRoof' | 'crateTactical' | 'serverRack' | 'consoleDesk';
  x: number;
  y: number;
  z: number;
  rotY?: number;
}

const MAP_PROP_PLACEMENTS: Record<MapId, PropPlacement[]> = {
  annex: [
    // Rooftop HVAC units sitting cleanly on top of enclosed 2F roof slab (y = 7.58)
    { kind: 'hvacRoof', x: -14, y: 7.58, z: -13, rotY: 0 },
    { kind: 'hvacRoof', x: 14, y: 7.58, z: -13, rotY: Math.PI },
    { kind: 'hvacRoof', x: -13, y: 7.58, z: 3.5, rotY: Math.PI / 2 },
    // 1F & 2F interior dressing tucked flush against solid walls off all nav lanes
    { kind: 'serverRack', x: -6.4, y: 0, z: -16.4, rotY: 0 },
    { kind: 'serverRack', x: -5.2, y: 0, z: -16.4, rotY: 0 },
    { kind: 'serverRack', x: 18.2, y: 0, z: -16.2, rotY: -Math.PI / 2 },
    { kind: 'consoleDesk', x: -15.5, y: 0, z: 16.2, rotY: Math.PI },
    { kind: 'consoleDesk', x: 0, y: 3.8, z: -16.2, rotY: 0 },
    // Exterior courtyard corner tactical crates
    { kind: 'crateTactical', x: -22.5, y: 0, z: -15.5, rotY: 0.35 },
    { kind: 'crateTactical', x: 22.5, y: 0, z: 15.5, rotY: -0.4 },
    { kind: 'crateTactical', x: -22.5, y: 0, z: 15.5, rotY: 0.2 },
  ],
  foundry: [
    { kind: 'hvacRoof', x: -15, y: 7.42, z: -15, rotY: 0 },
    { kind: 'hvacRoof', x: 15, y: 7.42, z: -15, rotY: Math.PI },
    { kind: 'serverRack', x: -19.8, y: 3.8, z: -16.8, rotY: 0 },
    { kind: 'serverRack', x: 19.8, y: 3.8, z: -16.8, rotY: 0 },
    { kind: 'consoleDesk', x: -9.5, y: 3.8, z: -16.8, rotY: 0 },
    { kind: 'consoleDesk', x: 9.5, y: 3.8, z: -16.8, rotY: 0 },
    { kind: 'crateTactical', x: -19.8, y: 0, z: -16.8, rotY: 0.25 },
    { kind: 'crateTactical', x: 19.8, y: 0, z: -16.8, rotY: -0.25 },
  ],
  estate: [
    { kind: 'hvacRoof', x: -12, y: 7.42, z: -11, rotY: 0 },
    { kind: 'hvacRoof', x: 12, y: 7.42, z: -11, rotY: Math.PI },
    { kind: 'consoleDesk', x: -15.6, y: 0, z: -13.8, rotY: Math.PI / 2 },
    { kind: 'serverRack', x: -8.0, y: 0, z: -14.0, rotY: 0 },
    { kind: 'consoleDesk', x: 15.6, y: 3.8, z: -13.8, rotY: -Math.PI / 2 },
    { kind: 'serverRack', x: -15.8, y: 3.8, z: -13.8, rotY: 0 },
    { kind: 'crateTactical', x: 15.6, y: 0, z: -13.8, rotY: -0.3 },
    { kind: 'crateTactical', x: 15.6, y: 0, z: 13.8, rotY: 0.4 },
  ],
  labyrinth: [
    { kind: 'crateTactical', x: -39.2, y: 0, z: -34, rotY: 0.3 },
    { kind: 'crateTactical', x: 39.2, y: 0, z: 34, rotY: -0.3 },
    { kind: 'crateTactical', x: -39.2, y: 0, z: 34, rotY: -0.2 },
    { kind: 'crateTactical', x: 39.2, y: 0, z: -34, rotY: 0.2 },
    { kind: 'serverRack', x: -13.4, y: 0, z: -22.5, rotY: Math.PI / 2 },
    { kind: 'serverRack', x: 13.4, y: 0, z: 22.5, rotY: -Math.PI / 2 },
  ],
  harbor: [
    { kind: 'hvacRoof', x: -13, y: 7.62, z: -12, rotY: 0 },
    { kind: 'hvacRoof', x: 13, y: 7.62, z: -12, rotY: Math.PI },
    { kind: 'serverRack', x: -17.8, y: 0, z: -14.8, rotY: 0 },
    { kind: 'serverRack', x: 17.8, y: 0, z: -14.8, rotY: 0 },
    { kind: 'consoleDesk', x: 0, y: 3.8, z: -15.0, rotY: 0 },
    { kind: 'crateTactical', x: -22.5, y: 0, z: -14.5, rotY: 0.3 },
    { kind: 'crateTactical', x: 22.5, y: 0, z: 14.5, rotY: -0.3 },
  ],
  observatory: [
    { kind: 'hvacRoof', x: -13, y: 7.62, z: 11, rotY: 0 },
    { kind: 'hvacRoof', x: 13, y: 7.62, z: 11, rotY: Math.PI },
    { kind: 'serverRack', x: -5.4, y: 0, z: -15.2, rotY: 0 },
    { kind: 'serverRack', x: 5.4, y: 0, z: -15.2, rotY: 0 },
    { kind: 'consoleDesk', x: 0, y: 3.8, z: -15.0, rotY: 0 },
    { kind: 'crateTactical', x: -21.5, y: 0, z: 14.0, rotY: 0.25 },
    { kind: 'crateTactical', x: 21.5, y: 0, z: -14.0, rotY: -0.25 },
  ],
};

function emitInstancedGlb(
  root: THREE.Object3D,
  template: THREE.Object3D,
  placements: THREE.Matrix4[],
  disposables: Array<{ dispose: () => void }>,
  opts: {
    castShadow?: boolean;
    receiveShadow?: boolean;
    materialCache?: Map<THREE.Material, THREE.Material>;
    onNewMaterial?: (mat: THREE.Material) => void;
  } = {}
): void {
  if (placements.length === 0) return;
  template.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(template.matrixWorld).invert();
  const relMat = new THREE.Matrix4();
  const finalMat = new THREE.Matrix4();

  const resolveMat = (src: THREE.Material): THREE.Material => {
    if (!opts.materialCache) return src;
    const existing = opts.materialCache.get(src);
    if (existing) return existing;
    const cloned = src.clone();
    cloned.name = src.name;
    opts.materialCache.set(src, cloned);
    opts.onNewMaterial?.(cloned);
    return cloned;
  };

  template.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    relMat.multiplyMatrices(invRoot, mesh.matrixWorld);
    const mat = Array.isArray(mesh.material)
      ? mesh.material.map(resolveMat)
      : resolveMat(mesh.material);

    const inst = new THREE.InstancedMesh(mesh.geometry, mat, placements.length);
    inst.userData.sharedGeometry = true;
    inst.userData.sharedMaterial = true;
    if (opts.castShadow !== undefined) inst.castShadow = opts.castShadow;
    if (opts.receiveShadow !== undefined) inst.receiveShadow = opts.receiveShadow;

    for (let i = 0; i < placements.length; i++) {
      finalMat.multiplyMatrices(placements[i], relMat);
      inst.setMatrixAt(i, finalMat);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.matrixAutoUpdate = false;
    inst.updateMatrix();
    root.add(inst);
    disposables.push(inst);
  });
}

async function mountArenaLandmarks(
  root: THREE.Group,
  prismCore: THREE.Group,
  coverSlots: Array<{ group: THREE.Group; box: ArenaBox }>,
  glassSlots: Array<{ box: ArenaBox; fallbackFrames: THREE.Object3D[] }>,
  mapId: MapId,
  hasCenterDais: boolean,
  isCompound: boolean,
  disposables: Array<{ dispose: () => void }>,
  isDisposed: () => boolean,
  onLandmarksReady?: () => void
): Promise<void> {
  const facadeFile = MAP_FACADE_FILES[mapId];
  const [spire, cover, windowFrame, facade, hvacRoof, crateTactical, serverRack, consoleDesk] =
    await Promise.all([
      hasCenterDais ? loadModel(MODEL_FILES.spire) : Promise.resolve(null),
      coverSlots.length > 0 ? loadModel(MODEL_FILES.cover) : Promise.resolve(null),
      glassSlots.length > 0 ? loadModel(MODEL_FILES.windowFrame) : Promise.resolve(null),
      facadeFile ? loadUncachedModel(facadeFile, true) : Promise.resolve(null),
      loadModel(MODEL_FILES.hvacRoof),
      loadModel(MODEL_FILES.crateTactical),
      loadModel(MODEL_FILES.serverRack),
      loadModel(MODEL_FILES.consoleDesk),
    ]);
  if (isDisposed()) {
    if (facade) disposeObject3D(facade);
    return;
  }

  if (spire && hasCenterDais) {
    const base = spire.getObjectByName('SpireBase');
    if (base) {
      const clonedBase = cloneGlbSubtree(base, {
        castShadow: true,
        receiveShadow: true,
        shareMaterials: true,
      });
      clonedBase.object.position.set(0, 0.7, 0);
      root.add(clonedBase.object);
      freezeStaticHierarchy(clonedBase.object);
    }

    const crystal = spire.getObjectByName('SpireCrystal');
    if (crystal) {
      const clonedCrystal = cloneGlbSubtree(crystal, {
        castShadow: false,
        receiveShadow: true,
        shareMaterials: true,
      });
      clonedCrystal.object.position.set(0, 0, 0);
      for (const child of [...prismCore.children]) {
        prismCore.remove(child);
        disposeObject3D(child);
      }
      prismCore.userData.ring1 = undefined;
      prismCore.userData.ring2 = undefined;
      prismCore.add(clonedCrystal.object);
    }
  }

  const dummy = new THREE.Object3D();

  // Instanced cover modules grouped by team palette (1-3 InstancedMesh groups instead of N*prims)
  if (cover && coverSlots.length > 0) {
    const byTeam = new Map<
      string,
      { team: ArenaBox['team']; matrices: THREE.Matrix4[] }
    >();
    for (const slot of coverSlots) {
      const { box, group } = slot;
      const teamKey = `${isCompound ? 'siege' : 'arena'}:${box.team ?? 'neutral'}`;
      let entry = byTeam.get(teamKey);
      if (!entry) {
        entry = { team: box.team, matrices: [] };
        byTeam.set(teamKey, entry);
      }
      const w = Math.max(0.05, box.maxX - box.minX);
      const h = Math.max(0.05, box.maxY - box.minY);
      const d = Math.max(0.05, box.maxZ - box.minZ);
      const cx = (box.minX + box.maxX) / 2;
      const cz = (box.minZ + box.maxZ) / 2;
      dummy.position.set(cx, box.minY, cz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      entry.matrices.push(dummy.matrix.clone());

      // Immediately remove & dispose procedural fallback cover meshes to prevent GPU geometry asymmetry
      for (const child of [...group.children]) {
        group.remove(child);
        const m = child as THREE.Mesh;
        if (m.geometry && !m.userData.sharedGeometry) m.geometry.dispose();
      }
      group.removeFromParent();
    }

    for (const [teamKey, entry] of byTeam.entries()) {
      let cachedMap = coverMaterialCache.get(teamKey);
      if (!cachedMap) {
        cachedMap = new Map<THREE.Material, THREE.Material>();
        coverMaterialCache.set(teamKey, cachedMap);
      }
      const tint = isCompound
        ? entry.team === 'cobalt'
          ? 0x475569
          : entry.team === 'crimson'
            ? 0x57534e
            : 0x64748b
        : entry.team === 'cobalt'
          ? TEAM_COLORS.cobalt.hex
          : entry.team === 'crimson'
            ? TEAM_COLORS.crimson.hex
            : 0xf59e0b;
      const emissiveIntensity = isCompound ? 0.06 : 1.1;

      emitInstancedGlb(root, cover, entry.matrices, disposables, {
        castShadow: true,
        receiveShadow: true,
        materialCache: cachedMap,
        onNewMaterial: (mat) => tintCoverMaterials([mat], tint, emissiveIntensity),
      });
    }
  }

  // Instanced persistent architectural frames around destructible glass openings
  if (windowFrame && glassSlots.length > 0) {
    const wfMatrices: THREE.Matrix4[] = [];
    for (const slot of glassSlots) {
      const { box, fallbackFrames } = slot;
      const w = Math.max(0.05, box.maxX - box.minX);
      const h = Math.max(0.05, box.maxY - box.minY);
      const d = Math.max(0.05, box.maxZ - box.minZ);
      const cx = (box.minX + box.maxX) / 2;
      const cz = (box.minZ + box.maxZ) / 2;

      dummy.position.set(cx, box.minY, cz);
      if (d > w) {
        dummy.rotation.set(0, Math.PI / 2, 0);
        dummy.scale.set(d, h, Math.max(0.46, w + 0.14));
      } else {
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(w, h, Math.max(0.46, d + 0.14));
      }
      dummy.updateMatrix();
      wfMatrices.push(dummy.matrix.clone());

      for (const f of fallbackFrames) {
        f.removeFromParent();
        const m = f as THREE.Mesh;
        if (m.geometry && !m.userData.sharedGeometry) m.geometry.dispose();
      }
    }
    emitInstancedGlb(root, windowFrame, wfMatrices, disposables, {
      castShadow: false,
      receiveShadow: true,
    });
  }

  // Mount 1:1 world-aligned exterior architectural facade shell overlay (map-scoped, uncached)
  if (facade) {
    facade.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
    facade.position.set(0, 0, 0);
    root.add(facade);
    freezeStaticHierarchy(facade);
    disposables.push({ dispose: () => disposeObject3D(facade) });
  }

  // Instanced modular architectural & interior props off nav chokepoints
  const propTemplates = {
    hvacRoof,
    crateTactical,
    serverRack,
    consoleDesk,
  };
  const placements = MAP_PROP_PLACEMENTS[mapId] ?? [];
  const propBuckets = new Map<PropPlacement['kind'], THREE.Matrix4[]>();
  for (const p of placements) {
    if (!propTemplates[p.kind]) continue;
    let list = propBuckets.get(p.kind);
    if (!list) {
      list = [];
      propBuckets.set(p.kind, list);
    }
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.rotY ?? 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    list.push(dummy.matrix.clone());
  }
  for (const [kind, matrices] of propBuckets.entries()) {
    const tpl = propTemplates[kind];
    if (!tpl) continue;
    emitInstancedGlb(root, tpl, matrices, disposables, {
      castShadow: true,
      receiveShadow: true,
    });
  }

  onLandmarksReady?.();
}

function tintCoverMaterials(
  materials: THREE.Material[],
  color: number,
  emissiveIntensity = 1.1
): void {
  for (const mat of materials) {
    if (mat instanceof THREE.MeshStandardMaterial && mat.name === 'Mat_ModuleTrim') {
      mat.color.setHex(color);
      mat.emissive.setHex(color);
      mat.emissiveIntensity = emissiveIntensity;
    }
  }
}

function disposeMaterialAndTextures(mat: THREE.Material): void {
  const rec = mat as unknown as Record<string, unknown>;
  for (const key of MATERIAL_TEX_KEYS) {
    const tex = rec[key];
    if (tex instanceof THREE.Texture && !tex.userData?.sharedTexture) {
      tex.dispose();
    }
  }
  mat.dispose();
}

export function disposeObject3D(root: THREE.Object3D): void {
  root.userData.__disposed = true;
  root.traverse((obj) => {
    const hooks = obj.userData.__onDispose as Array<() => void> | undefined;
    if (hooks && hooks.length > 0) {
      obj.userData.__onDispose = undefined;
      for (const fn of hooks) fn();
    }
    const inst = obj as THREE.InstancedMesh;
    if (inst.isInstancedMesh) {
      inst.dispose();
    }
    const skinned = obj as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh && skinned.skeleton) {
      skinned.skeleton.dispose();
      skinned.skeleton.boneTexture = null;
    }
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !mesh.userData.sharedGeometry && !mesh.geometry.userData?.sharedGeometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (mesh.userData.sharedMaterial) return;
    if (Array.isArray(mat)) {
      for (const m of mat) disposeMaterialAndTextures(m);
    } else if (mat) {
      disposeMaterialAndTextures(mat);
    }
  });
}

export interface EmissiveFlashEntry {
  mat: THREE.MeshStandardMaterial;
  baseHex: number;
  baseIntensity: number;
}

export interface CombatantRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  shinL: THREE.Object3D;
  shinR: THREE.Object3D;
  torso: THREE.Object3D;
  head: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  weaponGroup: THREE.Object3D;
  muzzleFlash: THREE.Group;
  muzzleFlashMat: THREE.MeshBasicMaterial;
  windupOrb: THREE.Mesh;
  hitFlashMaterials: THREE.MeshStandardMaterial[];
  armorFlashMaterials: THREE.MeshStandardMaterial[];
  emissiveFlashMaterials: EmissiveFlashEntry[];
  shieldRing: THREE.Mesh;
  frontalShield: THREE.Group;
  sonarBeacon: THREE.Mesh;
  shadowDisc: THREE.Mesh | null;
  fallbackBody: THREE.Group;
  setOperatorKit: (operatorId: OperatorId) => void;
  setLodTier: (tier: 0 | 1 | 2) => void;
}

export function updateCombatantRigLod(
  rig: CombatantRig,
  distMeters: number,
  showShadow = true
): void {
  const tier: 0 | 1 | 2 = distMeters < 22 ? 0 : distMeters < 36 ? 1 : 2;
  rig.setLodTier(tier);
  if (rig.shadowDisc) {
    rig.shadowDisc.visible = showShadow && distMeters <= 26;
  }
}

export function applyCombatantHitFlash(
  rig: CombatantRig,
  pulseFactor: number,
  flashHex: number
): void {
  const flashing = pulseFactor > 0.01;
  for (const m of rig.armorFlashMaterials) {
    if (flashing) {
      m.emissive.setHex(flashHex);
      m.emissiveIntensity = 0.95 * pulseFactor;
    } else {
      m.emissive.setHex(0x000000);
      m.emissiveIntensity = 0;
    }
  }
  for (const entry of rig.emissiveFlashMaterials) {
    if (flashing) {
      entry.mat.emissive.setHex(flashHex);
      entry.mat.emissiveIntensity = entry.baseIntensity + 1.45 * pulseFactor;
    } else {
      entry.mat.emissive.setHex(entry.baseHex);
      entry.mat.emissiveIntensity = entry.baseIntensity;
    }
  }
}

const sharedShadowTex = typeof document !== 'undefined' ? createContactShadowTexture() : null;
if (sharedShadowTex) sharedShadowTex.userData.sharedTexture = true;

function createMuzzleFlashTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Soft outer plasma halo
  const halo = ctx.createRadialGradient(cx, cy, 2, cx, cy, size * 0.46);
  halo.addColorStop(0, 'rgba(255,255,255,1)');
  halo.addColorStop(0.22, 'rgba(255,248,210,0.88)');
  halo.addColorStop(0.55, 'rgba(255,210,120,0.22)');
  halo.addColorStop(1, 'rgba(255,210,120,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  // 4 razor-sharp plasma starburst spikes + 4 diagonal sub-spikes
  const drawSpike = (angle: number, len: number, width: number, alpha: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    const grad = ctx.createLinearGradient(0, 0, len, 0);
    grad.addColorStop(0, `rgba(255,255,255,${alpha})`);
    grad.addColorStop(0.45, `rgba(255,240,180,${alpha * 0.55})`);
    grad.addColorStop(1, 'rgba(255,220,120,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, -width);
    ctx.lineTo(len, 0);
    ctx.lineTo(0, width);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  for (let i = 0; i < 4; i++) {
    drawSpike((i * Math.PI) / 2, size * 0.48, 5.5, 0.96);
    drawSpike((i * Math.PI) / 2 + Math.PI / 4, size * 0.34, 3.2, 0.65);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const sharedMuzzleFlashTex = createMuzzleFlashTexture();
if (sharedMuzzleFlashTex) sharedMuzzleFlashTex.userData.sharedTexture = true;

const RIG_BONE_NAMES = [
  'Pelvis',
  'LegL',
  'ShinL',
  'LegR',
  'ShinR',
  'Torso',
  'Head',
  'ArmL',
  'ArmR',
] as const;
const RIG_JOINT_STOP_NAMES = new Set<string>([...RIG_BONE_NAMES, 'WeaponMount']);
const RIG_IDENTITY_MAT4 = new THREE.Matrix4().identity();
const RIG_IDENTITY_INVERSES = RIG_BONE_NAMES.map(() => new THREE.Matrix4().identity());

interface SkinnedArchetypeData {
  jointPositions: Partial<Record<(typeof RIG_BONE_NAMES)[number] | 'WeaponMount', THREE.Vector3>>;
  parts: Array<{ geometry: THREE.BufferGeometry; templateMaterial: THREE.Material }>;
}

const skinnedArchetypeCache = new Map<BotArchetype, SkinnedArchetypeData>();

function getSkinnedArchetypeData(
  archetype: BotArchetype,
  template: THREE.Group
): SkinnedArchetypeData | null {
  const cached = skinnedArchetypeCache.get(archetype);
  if (cached) return cached;

  template.updateMatrixWorld(true);
  const jointPositions: SkinnedArchetypeData['jointPositions'] = {};
  const matBuckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const invJoint = new THREE.Matrix4();
  const relMat = new THREE.Matrix4();

  const wm = template.getObjectByName('WeaponMount');
  if (wm) jointPositions.WeaponMount = wm.position.clone();

  for (let boneIdx = 0; boneIdx < RIG_BONE_NAMES.length; boneIdx++) {
    const boneName = RIG_BONE_NAMES[boneIdx];
    const jointNode = template.getObjectByName(boneName);
    if (!jointNode) continue;
    jointPositions[boneName] = jointNode.position.clone();
    invJoint.copy(jointNode.matrixWorld).invert();

    const collectMeshes = (obj: THREE.Object3D) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry && !Array.isArray(mesh.material)) {
        const g = mesh.geometry.clone();
        relMat.multiplyMatrices(invJoint, mesh.matrixWorld);
        g.applyMatrix4(relMat);

        const vertCount = g.attributes.position.count;
        const skinIndices = new Uint16Array(vertCount * 4);
        const skinWeights = new Float32Array(vertCount * 4);
        for (let v = 0; v < vertCount; v++) {
          skinIndices[v * 4] = boneIdx;
          skinWeights[v * 4] = 1;
        }
        g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
        g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

        let list = matBuckets.get(mesh.material);
        if (!list) {
          list = [];
          matBuckets.set(mesh.material, list);
        }
        list.push(g);
      }
      for (const child of obj.children) {
        if (child !== jointNode && RIG_JOINT_STOP_NAMES.has(child.name)) continue;
        collectMeshes(child);
      }
    };
    collectMeshes(jointNode);
  }

  const parts: SkinnedArchetypeData['parts'] = [];
  for (const [mat, geos] of matBuckets.entries()) {
    if (geos.length === 0) continue;
    const normGeos = normalizeGeometriesForMerge(geos);
    const merged = mergeGeometries(normGeos, false);
    for (const g of geos) g.dispose();
    for (const g of normGeos) {
      if (!geos.includes(g)) g.dispose();
    }
    if (!merged) continue;
    merged.userData.sharedGeometry = true;
    merged.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.0, 0), 2.6);
    parts.push({ geometry: merged, templateMaterial: mat });
  }

  if (parts.length === 0) return null;
  const data: SkinnedArchetypeData = { jointPositions, parts };
  skinnedArchetypeCache.set(archetype, data);
  return data;
}

function buildMuzzleFlashMesh(colorHex: number, scale = 1): {
  group: THREE.Group;
  mat: THREE.MeshBasicMaterial;
} {
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    map: sharedMuzzleFlashTex ?? undefined,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const finGeo = new THREE.PlaneGeometry(0.28 * scale, 0.28 * scale);
  const finA = new THREE.Mesh(finGeo, mat);
  finA.rotation.y = Math.PI / 2;
  group.add(finA);

  const finB = new THREE.Mesh(finGeo, mat);
  finB.rotation.x = Math.PI / 2;
  group.add(finB);

  const finC = new THREE.Mesh(finGeo, mat);
  finC.rotation.z = Math.PI / 4;
  group.add(finC);

  group.visible = false;
  return { group, mat };
}

export function buildCombatantRig(
  team: TeamId,
  archetype: BotArchetype,
  operatorId?: OperatorId
): CombatantRig {
  const root = new THREE.Group();
  const teamPalette = TEAM_COLORS[team];
  const hitFlashMaterials: THREE.MeshStandardMaterial[] = [];
  const armorFlashMaterials: THREE.MeshStandardMaterial[] = [];
  const emissiveFlashMaterials: EmissiveFlashEntry[] = [];
  const proceduralBodyMeshes: THREE.Object3D[] = [];

  let shadowDisc: THREE.Mesh | null = null;
  if (sharedShadowTex) {
    const shadowGeo = new THREE.CircleGeometry(0.72, 20);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: sharedShadowTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.022;
    root.add(shadowDisc);
  }

  const shieldRingGeo = new THREE.RingGeometry(0.62, 0.76, 24);
  const shieldRingMat = new THREE.MeshBasicMaterial({
    color: teamPalette.hex,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const shieldRing = new THREE.Mesh(shieldRingGeo, shieldRingMat);
  shieldRing.rotation.x = -Math.PI / 2;
  shieldRing.position.y = 0.04;
  shieldRing.visible = false;
  root.add(shieldRing);

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'BodyPivot';
  root.add(bodyPivot);

  const armorMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.62,
    metalness: 0.38,
  });
  const underSuitMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.82,
    metalness: 0.18,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.28,
    metalness: 0.78,
  });
  const opticMat = new THREE.MeshStandardMaterial({
    color: teamPalette.hex,
    emissive: teamPalette.emissive,
    emissiveIntensity: 1.35,
    roughness: 0.15,
    metalness: 0.22,
  });
  hitFlashMaterials.push(armorMat, opticMat);
  armorFlashMaterials.push(armorMat);
  emissiveFlashMaterials.push({
    mat: opticMat,
    baseHex: teamPalette.emissive,
    baseIntensity: 1.35,
  });

  const fallbackBody = new THREE.Group();
  fallbackBody.name = 'ProceduralBody';
  bodyPivot.add(fallbackBody);

  // Pelvis / Hip Bridge (sits at y = 0.80 so legs pivot cleanly from hip)
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.28), underSuitMat);
  pelvis.position.set(0, 0.8, 0);
  pelvis.castShadow = true;
  fallbackBody.add(pelvis);
  proceduralBodyMeshes.push(pelvis);

  // Helper for articulated hip + knee leg assembly
  const makeLeg = (side: -1 | 1) => {
    const hipGroup = new THREE.Group();
    hipGroup.position.set(side * 0.165, 0.78, 0);

    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.36, 0.22), armorMat);
    thigh.position.set(0, -0.18, 0);
    thigh.castShadow = true;
    hipGroup.add(thigh);

    const kneeCap = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.1, 0.14), trimMat);
    kneeCap.position.set(0, -0.36, -0.07);
    hipGroup.add(kneeCap);

    const shinGroup = new THREE.Group();
    shinGroup.position.set(0, -0.36, 0);
    hipGroup.add(shinGroup);

    const shin = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.34, 0.2), underSuitMat);
    shin.position.set(0, -0.17, 0.01);
    shin.castShadow = true;
    shinGroup.add(shin);

    const greave = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.24, 0.08), armorMat);
    greave.position.set(0, -0.16, -0.09);
    shinGroup.add(greave);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.11, 0.28), trimMat);
    boot.position.set(0, -0.37, -0.03);
    boot.castShadow = true;
    shinGroup.add(boot);

    proceduralBodyMeshes.push(thigh, kneeCap, shin, greave, boot);
    return { hipGroup, shinGroup };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  fallbackBody.add(leftLeg.hipGroup);
  fallbackBody.add(rightLeg.hipGroup);

  // Articulated Torso pivoted at waist (y = 0.86)
  const torso = new THREE.Group();
  torso.position.set(0, 0.86, 0);
  fallbackBody.add(torso);

  const chestWidth = archetype === 'bastion' ? 0.66 : archetype === 'marksman' ? 0.52 : 0.56;
  const abdomen = new THREE.Mesh(new THREE.BoxGeometry(chestWidth * 0.76, 0.22, 0.26), underSuitMat);
  abdomen.position.set(0, 0.11, 0);
  torso.add(abdomen);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(chestWidth, 0.44, 0.34), armorMat);
  chest.position.set(0, 0.39, 0);
  chest.castShadow = true;
  torso.add(chest);

  const sensor = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.38), opticMat);
  sensor.position.set(0, 0.41, 0);
  torso.add(sensor);

  // Tactical Rear Power Pack
  const pack = new THREE.Mesh(new THREE.BoxGeometry(chestWidth * 0.62, 0.38, 0.18), trimMat);
  pack.position.set(0, 0.4, 0.23);
  torso.add(pack);

  const packVent = new THREE.Mesh(new THREE.BoxGeometry(chestWidth * 0.42, 0.08, 0.06), opticMat);
  packVent.position.set(0, 0.46, 0.31);
  torso.add(packVent);

  const pauldronSize = archetype === 'bastion' ? 0.26 : archetype === 'marksman' ? 0.17 : 0.2;
  const pauldronGeo = new THREE.BoxGeometry(pauldronSize, 0.2, 0.32);
  const pLeft = new THREE.Mesh(pauldronGeo, trimMat);
  pLeft.position.set(-chestWidth / 2 - pauldronSize * 0.32, 0.54, 0);
  torso.add(pLeft);

  const pRight = new THREE.Mesh(pauldronGeo, trimMat);
  pRight.position.set(chestWidth / 2 + pauldronSize * 0.32, 0.54, 0);
  torso.add(pRight);

  proceduralBodyMeshes.push(abdomen, chest, sensor, pack, packVent, pLeft, pRight);

  // Articulated Head pivoted at neck (y = 0.64 above waist -> 1.50m world)
  const head = new THREE.Group();
  head.position.set(0, 0.64, 0);
  torso.add(head);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.12, 8), underSuitMat);
  neck.position.set(0, 0.04, 0);
  head.add(neck);

  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.31, 0.35), armorMat);
  helmet.position.set(0, 0.21, 0);
  helmet.castShadow = true;
  head.add(helmet);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.1), opticMat);
  visor.position.set(0, 0.22, -0.15);
  head.add(visor);

  proceduralBodyMeshes.push(neck, helmet, visor);

  if (archetype === 'marksman') {
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.36, 6), opticMat);
    antenna.position.set(0.14, 0.42, 0.06);
    head.add(antenna);
    proceduralBodyMeshes.push(antenna);
  } else if (archetype === 'striker') {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.26), opticMat);
    fin.position.set(0, 0.4, 0.04);
    head.add(fin);
    proceduralBodyMeshes.push(fin);
  } else {
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.08, 0.16), trimMat);
    brow.position.set(0, 0.32, -0.13);
    head.add(brow);
    proceduralBodyMeshes.push(brow);
  }

  // Articulated Left Support Arm pivoted at left shoulder
  const armL = new THREE.Group();
  armL.position.set(-chestWidth / 2 - 0.1, 0.48, 0);
  torso.add(armL);

  const upperArmL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.3, 0.15), armorMat);
  upperArmL.position.set(0, -0.13, -0.05);
  upperArmL.rotation.x = 0.45;
  armL.add(upperArmL);

  const foreArmL = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.32), trimMat);
  foreArmL.position.set(0.12, -0.22, -0.25);
  foreArmL.rotation.y = -0.45;
  armL.add(foreArmL);

  proceduralBodyMeshes.push(upperArmL, foreArmL);

  // Articulated Right Weapon Arm pivoted at right shoulder
  const armR = new THREE.Group();
  armR.position.set(chestWidth / 2 + 0.1, 0.48, 0);
  torso.add(armR);

  const upperArmR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 0.15), armorMat);
  upperArmR.position.set(0, -0.12, -0.06);
  upperArmR.rotation.x = 0.55;
  armR.add(upperArmR);

  const foreArmR = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.32), trimMat);
  foreArmR.position.set(-0.04, -0.2, -0.24);
  armR.add(foreArmR);

  proceduralBodyMeshes.push(upperArmR, foreArmR);

  // Weapon Group attached to right arm so recoil & aim pitch move the rifle cleanly
  const weaponGroup = new THREE.Group();
  weaponGroup.name = 'WeaponMount';
  weaponGroup.position.set(-0.04, -0.18, -0.32);
  armR.add(weaponGroup);

  const barrelLen = archetype === 'marksman' ? 1.05 : archetype === 'bastion' ? 0.68 : 0.78;
  const gunBody = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.15, barrelLen), trimMat);
  gunBody.position.set(0, 0, -barrelLen * 0.36);
  weaponGroup.add(gunBody);

  const gunRail = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, barrelLen * 0.84), opticMat);
  gunRail.position.set(0, 0.085, -barrelLen * 0.38);
  weaponGroup.add(gunRail);
  proceduralBodyMeshes.push(gunBody, gunRail);

  const muzzleFlashBuilt = buildMuzzleFlashMesh(teamPalette.hex, 1.15);
  muzzleFlashBuilt.group.position.set(0, 0.02, -barrelLen * 0.82);
  weaponGroup.add(muzzleFlashBuilt.group);

  const orbGeo = new THREE.SphereGeometry(0.14, 10, 10);
  const orbMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.9,
  });
  const windupOrb = new THREE.Mesh(orbGeo, orbMat);
  windupOrb.position.set(0, 0.02, -barrelLen * 0.84);
  windupOrb.visible = false;
  weaponGroup.add(windupOrb);

  const frontalShield = new THREE.Group();
  frontalShield.position.set(0, 0.32, -0.62);
  frontalShield.visible = false;
  torso.add(frontalShield);

  const fShieldGeo = new THREE.BoxGeometry(1.15, 1.38, 0.08);
  const fShieldMat = new THREE.MeshBasicMaterial({
    color: teamPalette.hex,
    transparent: true,
    opacity: 0.48,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const frontalShieldFallback = new THREE.Mesh(fShieldGeo, fShieldMat);
  frontalShield.add(frontalShieldFallback);

  const beaconGeo = new THREE.OctahedronGeometry(0.22, 0);
  const beaconMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.92,
  });
  const sonarBeacon = new THREE.Mesh(beaconGeo, beaconMat);
  sonarBeacon.position.set(0, 2.38, 0);
  sonarBeacon.visible = false;
  bodyPivot.add(sonarBeacon);

  // Async mount rigid-skinned PBR operator archetype GLB onto the exact animation pivots (2 draw calls instead of 17!)
  void loadModel(MODEL_FILES[archetype]).then((template) => {
    if (!template || isDisposedObject(root)) return;

    const skinnedData = getSkinnedArchetypeData(archetype, template);
    if (skinnedData) {
      const jp = skinnedData.jointPositions;
      if (jp.LegL) leftLeg.hipGroup.position.copy(jp.LegL);
      if (jp.ShinL) leftLeg.shinGroup.position.copy(jp.ShinL);
      if (jp.LegR) rightLeg.hipGroup.position.copy(jp.LegR);
      if (jp.ShinR) rightLeg.shinGroup.position.copy(jp.ShinR);
      if (jp.Torso) torso.position.copy(jp.Torso);
      if (jp.Head) head.position.copy(jp.Head);
      if (jp.ArmL) armL.position.copy(jp.ArmL);
      if (jp.ArmR) armR.position.copy(jp.ArmR);
      if (jp.WeaponMount) weaponGroup.position.copy(jp.WeaponMount);

      const pelvisBone = new THREE.Bone();
      if (jp.Pelvis) pelvisBone.position.copy(jp.Pelvis);
      bodyPivot.add(pelvisBone);

      const legLBone = new THREE.Bone();
      leftLeg.hipGroup.add(legLBone);
      const shinLBone = new THREE.Bone();
      leftLeg.shinGroup.add(shinLBone);
      const legRBone = new THREE.Bone();
      rightLeg.hipGroup.add(legRBone);
      const shinRBone = new THREE.Bone();
      rightLeg.shinGroup.add(shinRBone);
      const torsoBone = new THREE.Bone();
      torso.add(torsoBone);
      const headBone = new THREE.Bone();
      head.add(headBone);
      const armLBone = new THREE.Bone();
      armL.add(armLBone);
      const armRBone = new THREE.Bone();
      armR.add(armRBone);

      const skeleton = new THREE.Skeleton(
        [pelvisBone, legLBone, shinLBone, legRBone, shinRBone, torsoBone, headBone, armLBone, armRBone],
        RIG_IDENTITY_INVERSES
      );

      for (const part of skinnedData.parts) {
        const mat = part.templateMaterial.clone();
        mat.name = part.templateMaterial.name;
        if (mat instanceof THREE.MeshStandardMaterial) {
          if (mat.name === 'TeamEmissive') {
            mat.color.setHex(teamPalette.hex);
            mat.emissive.setHex(teamPalette.emissive);
            mat.emissiveIntensity = 1.35;
            hitFlashMaterials.push(mat);
            emissiveFlashMaterials.push({
              mat,
              baseHex: teamPalette.emissive,
              baseIntensity: 1.35,
            });
          } else if (mat.name === 'ArmorBase') {
            hitFlashMaterials.push(mat);
            armorFlashMaterials.push(mat);
          }
        }
        const sm = new THREE.SkinnedMesh(part.geometry, mat);
        sm.userData.sharedGeometry = true;
        sm.castShadow = false;
        sm.receiveShadow = true;
        sm.bind(skeleton, RIG_IDENTITY_MAT4);
        bodyPivot.add(sm);
      }
    } else {
      // Fallback per-joint mount if archetype GLB lacks standard bone names
      const cloned = cloneGlbSubtree(template, { castShadow: false, receiveShadow: true });
      for (const mat of cloned.materials) {
        if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
        if (mat.name === 'TeamEmissive') {
          mat.color.setHex(teamPalette.hex);
          mat.emissive.setHex(teamPalette.emissive);
          mat.emissiveIntensity = 1.35;
          hitFlashMaterials.push(mat);
          emissiveFlashMaterials.push({
            mat,
            baseHex: teamPalette.emissive,
            baseIntensity: 1.35,
          });
        } else if (mat.name === 'ArmorBase') {
          hitFlashMaterials.push(mat);
          armorFlashMaterials.push(mat);
        }
      }

      const glbPelvis = cloned.object.getObjectByName('Pelvis');
      const glbLegL = cloned.object.getObjectByName('LegL');
      const glbShinL = cloned.object.getObjectByName('ShinL');
      const glbLegR = cloned.object.getObjectByName('LegR');
      const glbShinR = cloned.object.getObjectByName('ShinR');
      const glbTorso = cloned.object.getObjectByName('Torso');
      const glbHead = cloned.object.getObjectByName('Head');
      const glbArmL = cloned.object.getObjectByName('ArmL');
      const glbArmR = cloned.object.getObjectByName('ArmR');
      const glbWeaponMount = cloned.object.getObjectByName('WeaponMount');

      if (glbLegL) leftLeg.hipGroup.position.copy(glbLegL.position);
      if (glbShinL) leftLeg.shinGroup.position.copy(glbShinL.position);
      if (glbLegR) rightLeg.hipGroup.position.copy(glbLegR.position);
      if (glbShinR) rightLeg.shinGroup.position.copy(glbShinR.position);
      if (glbTorso) torso.position.copy(glbTorso.position);
      if (glbHead) head.position.copy(glbHead.position);
      if (glbArmL) armL.position.copy(glbArmL.position);
      if (glbArmR) armR.position.copy(glbArmR.position);
      if (glbWeaponMount) weaponGroup.position.copy(glbWeaponMount.position);

      if (glbLegL && glbShinL) glbLegL.remove(glbShinL);
      if (glbLegR && glbShinR) glbLegR.remove(glbShinR);
      if (glbTorso) {
        if (glbHead) glbTorso.remove(glbHead);
        if (glbArmL) glbTorso.remove(glbArmL);
        if (glbArmR) glbTorso.remove(glbArmR);
      }
      if (glbArmR && glbWeaponMount) glbArmR.remove(glbWeaponMount);

      const mountPart = (part: THREE.Object3D | undefined, target: THREE.Object3D, keepPos = false) => {
        if (!part) return;
        part.removeFromParent();
        if (!keepPos) part.position.set(0, 0, 0);
        part.rotation.set(0, 0, 0);
        part.scale.set(1, 1, 1);
        target.add(part);
      };

      mountPart(glbPelvis, bodyPivot, true);
      mountPart(glbLegL, leftLeg.hipGroup);
      mountPart(glbShinL, leftLeg.shinGroup);
      mountPart(glbLegR, rightLeg.hipGroup);
      mountPart(glbShinR, rightLeg.shinGroup);
      mountPart(glbTorso, torso);
      mountPart(glbHead, head);
      mountPart(glbArmL, armL);
      mountPart(glbArmR, armR);
      disposeObject3D(cloned.object);
    }

    for (const mesh of proceduralBodyMeshes) {
      mesh.visible = false;
      mesh.removeFromParent();
      const m = mesh as THREE.Mesh;
      if (m.geometry && !m.userData.sharedGeometry) m.geometry.dispose();
    }
  });

  // Operator-specific kit mounting (`HeadGear` -> Head, `BackRig` -> Torso, `WeaponMod` -> WeaponMount, Bulwark `TowerShield`)
  let activeKitNodes: THREE.Object3D[] = [];
  let activeKitArmorMats: THREE.MeshStandardMaterial[] = [];
  let activeKitEmissiveEntries: EmissiveFlashEntry[] = [];
  let activeKitFile: string | null = null;
  let kitRequestSeq = 0;

  const clearOperatorKit = () => {
    for (const node of activeKitNodes) {
      node.removeFromParent();
      disposeObject3D(node);
    }
    activeKitNodes = [];
    for (const mat of activeKitArmorMats) {
      const i = armorFlashMaterials.indexOf(mat);
      if (i !== -1) armorFlashMaterials.splice(i, 1);
      const hi = hitFlashMaterials.indexOf(mat);
      if (hi !== -1) hitFlashMaterials.splice(hi, 1);
    }
    activeKitArmorMats = [];
    for (const entry of activeKitEmissiveEntries) {
      const i = emissiveFlashMaterials.indexOf(entry);
      if (i !== -1) emissiveFlashMaterials.splice(i, 1);
      const hi = hitFlashMaterials.indexOf(entry.mat);
      if (hi !== -1) hitFlashMaterials.splice(hi, 1);
    }
    activeKitEmissiveEntries = [];
    if (activeKitFile) {
      releaseTransientModel(activeKitFile);
      activeKitFile = null;
    }
    frontalShieldFallback.visible = true;
  };

  registerDisposeHook(root, () => {
    kitRequestSeq += 1;
    clearOperatorKit();
  });

  const setOperatorKit = (nextOpId: OperatorId) => {
    kitRequestSeq += 1;
    const reqId = kitRequestSeq;
    clearOperatorKit();
    if (isDisposedObject(root)) return;

    const kitFile = `op_kit_${nextOpId}.glb`;
    activeKitFile = kitFile;
    void acquireTransientModel(kitFile).then((template) => {
      if (!template || isDisposedObject(root) || reqId !== kitRequestSeq) return;
      const cloned = cloneGlbSubtree(template, { castShadow: false, receiveShadow: true });

      for (const mat of cloned.materials) {
        if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
        if (mat.name === 'OpticGlass') {
          mat.transparent = true;
          mat.depthWrite = false;
        } else if (mat.name === 'TeamEmissive') {
          const baseHex = mat.emissive.getHex() || teamPalette.emissive;
          mat.emissiveIntensity = Math.max(1.15, mat.emissiveIntensity);
          const entry: EmissiveFlashEntry = {
            mat,
            baseHex,
            baseIntensity: mat.emissiveIntensity,
          };
          emissiveFlashMaterials.push(entry);
          activeKitEmissiveEntries.push(entry);
          hitFlashMaterials.push(mat);
        } else {
          armorFlashMaterials.push(mat);
          activeKitArmorMats.push(mat);
          hitFlashMaterials.push(mat);
        }
      }

      const headGear = cloned.object.getObjectByName('HeadGear');
      const backRig = cloned.object.getObjectByName('BackRig');
      const weaponMod = cloned.object.getObjectByName('WeaponMod');
      const towerShield = cloned.object.getObjectByName('TowerShield');

      const attachKitPart = (part: THREE.Object3D | undefined, parent: THREE.Object3D) => {
        if (!part) return;
        part.removeFromParent();
        parent.add(part);
        activeKitNodes.push(part);
      };

      attachKitPart(headGear, head);
      attachKitPart(backRig, torso);
      attachKitPart(weaponMod, weaponGroup);
      if (towerShield) {
        attachKitPart(towerShield, frontalShield);
        frontalShieldFallback.visible = false;
      }
      disposeObject3D(cloned.object);
      // Sync newly attached kit nodes with current LOD tier
      for (const node of activeKitNodes) {
        if (node.name === 'TowerShield') continue;
        node.visible = currentLodTier === 0;
      }
    });
  };

  if (operatorId) {
    setOperatorKit(operatorId);
  }

  let currentLodTier: 0 | 1 | 2 = 0;
  const setLodTier = (tier: 0 | 1 | 2) => {
    if (tier === currentLodTier) return;
    currentLodTier = tier;
    // Tier 0 (<22m): Full detail with operator kit & fine attachments
    // Tier 1/2 (>=22m): Hide operator kit attachments (except Bulwark TowerShield)
    for (const node of activeKitNodes) {
      if (node.name === 'TowerShield') continue;
      node.visible = tier === 0;
    }
  };

  return {
    root,
    bodyPivot,
    legL: leftLeg.hipGroup,
    legR: rightLeg.hipGroup,
    shinL: leftLeg.shinGroup,
    shinR: rightLeg.shinGroup,
    torso,
    head,
    armL,
    armR,
    weaponGroup,
    muzzleFlash: muzzleFlashBuilt.group,
    muzzleFlashMat: muzzleFlashBuilt.mat,
    windupOrb,
    hitFlashMaterials,
    armorFlashMaterials,
    emissiveFlashMaterials,
    shieldRing,
    frontalShield,
    sonarBeacon,
    shadowDisc,
    fallbackBody,
    setOperatorKit,
    setLodTier,
  };
}

export interface BlasterViewModel {
  root: THREE.Group;
  muzzlePoint: THREE.Object3D;
  coreMat: THREE.MeshStandardMaterial;
  coreMaterials: THREE.MeshStandardMaterial[];
  boltSlide: THREE.Group;
  magazineCore: THREE.Group;
  muzzleFlash: THREE.Group;
  muzzleFlashMat: THREE.MeshBasicMaterial;
  ventMat: THREE.MeshStandardMaterial;
  ventMaterials: THREE.MeshStandardMaterial[];
  setWeapon: (weapon: WeaponId) => void;
}

export function buildBlasterViewModel(team: TeamId): BlasterViewModel {
  const root = new THREE.Group();
  const teamPalette = TEAM_COLORS[team];

  const chassisMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.48,
    metalness: 0.72,
  });
  const shroudMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.24,
    metalness: 0.86,
  });
  const accentMetalMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.22,
    metalness: 0.9,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: teamPalette.hex,
    emissive: teamPalette.emissive,
    emissiveIntensity: 1.45,
    roughness: 0.14,
    metalness: 0.22,
  });
  const ventMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.35,
    roughness: 0.2,
    metalness: 0.25,
  });
  const reticleMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });

  // Procedural fallback body group (hidden per-weapon once that weapon's PBR GLB mounts)
  const proceduralBody = new THREE.Group();
  proceduralBody.name = 'ProceduralBlasterBody';
  root.add(proceduralBody);

  // Lower Receiver + Grip + Side Cooling Fins
  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.115, 0.52), chassisMat);
  receiver.position.set(0, -0.005, -0.14);
  proceduralBody.add(receiver);

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.15, 0.085), chassisMat);
  grip.position.set(0, -0.11, 0.03);
  grip.rotation.x = 0.26;
  proceduralBody.add(grip);

  const handGuard = new THREE.Mesh(new THREE.BoxGeometry(0.098, 0.068, 0.28), shroudMat);
  handGuard.position.set(0, -0.015, -0.34);
  proceduralBody.add(handGuard);

  // Side heat-vent strips (glow hot during reload venting!)
  const ventL = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.022, 0.22), ventMat);
  ventL.position.set(-0.048, 0.025, -0.24);
  proceduralBody.add(ventL);
  const ventR = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.022, 0.22), ventMat);
  ventR.position.set(0.048, 0.025, -0.24);
  proceduralBody.add(ventR);

  // Reflex Holographic Optic Housing + Floating Dot
  const sightBase = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.024, 0.12), accentMetalMat);
  sightBase.position.set(0, 0.078, -0.07);
  proceduralBody.add(sightBase);

  const sightFrame = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.0055, 8, 20), shroudMat);
  sightFrame.position.set(0, 0.122, -0.065);
  proceduralBody.add(sightFrame);

  const sightDot = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 6, 6), reticleMat);
  sightDot.position.set(0, 0.122, -0.065);
  proceduralBody.add(sightDot);

  // Reciprocating Upper Bolt Slide (kicks backward on shot & locks during reload!)
  const boltSlide = new THREE.Group();
  boltSlide.name = 'BoltSlide';
  root.add(boltSlide);

  const proceduralBolt = new THREE.Group();
  boltSlide.add(proceduralBolt);

  const upperRailL = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.038, 0.42), shroudMat);
  upperRailL.position.set(-0.034, 0.062, -0.2);
  proceduralBolt.add(upperRailL);

  const upperRailR = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.038, 0.42), shroudMat);
  upperRailR.position.set(0.034, 0.062, -0.2);
  proceduralBolt.add(upperRailR);

  const boltBridge = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.02, 0.12), accentMetalMat);
  boltBridge.position.set(0, 0.072, 0.04);
  proceduralBolt.add(boltBridge);

  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.36, 10), coreMat);
  core.rotation.x = Math.PI / 2;
  core.position.set(0, 0.056, -0.22);
  proceduralBolt.add(core);

  // Ejectable / Slammable Energy Magazine Core (animates down & back in during reload!)
  const magazineCore = new THREE.Group();
  magazineCore.name = 'MagazineCore';
  magazineCore.position.set(0, -0.075, -0.2);
  root.add(magazineCore);

  const proceduralMag = new THREE.Group();
  magazineCore.add(proceduralMag);

  const magShell = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.12, 0.092), accentMetalMat);
  proceduralMag.add(magShell);

  const magGlow = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.072, 0.052), coreMat);
  magGlow.position.set(0, -0.008, 0);
  proceduralMag.add(magGlow);

  // Weapon-Specific Procedural Barrel & Front Assemblies
  const pulseGroup = new THREE.Group();
  const pulseBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.034, 0.18, 10), shroudMat);
  pulseBarrel.rotation.x = Math.PI / 2;
  pulseBarrel.position.set(0, 0.032, -0.5);
  pulseGroup.add(pulseBarrel);
  const pulseTip = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.005, 6, 14), coreMat);
  pulseTip.position.set(0, 0.032, -0.58);
  pulseGroup.add(pulseTip);
  proceduralBody.add(pulseGroup);

  const scatterGroup = new THREE.Group();
  scatterGroup.visible = false;
  const scatterHousing = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.088, 0.2), shroudMat);
  scatterHousing.position.set(0, 0.024, -0.49);
  scatterGroup.add(scatterHousing);
  for (const ox of [-0.042, 0, 0.042]) {
    const subBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.14, 8), accentMetalMat);
    subBarrel.rotation.x = Math.PI / 2;
    subBarrel.position.set(ox, 0.026, -0.57);
    scatterGroup.add(subBarrel);
  }
  const scatterCoil = new THREE.Mesh(new THREE.BoxGeometry(0.148, 0.022, 0.12), coreMat);
  scatterCoil.position.set(0, 0.062, -0.49);
  scatterGroup.add(scatterCoil);
  proceduralBody.add(scatterGroup);

  const railGroup = new THREE.Group();
  railGroup.visible = false;
  const railProngL = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.036, 0.42), accentMetalMat);
  railProngL.position.set(-0.038, 0.036, -0.62);
  railGroup.add(railProngL);
  const railProngR = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.036, 0.42), accentMetalMat);
  railProngR.position.set(0.038, 0.036, -0.62);
  railGroup.add(railProngR);
  const railBeamCore = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.4, 8), coreMat);
  railBeamCore.rotation.x = Math.PI / 2;
  railBeamCore.position.set(0, 0.036, -0.62);
  railGroup.add(railBeamCore);
  const railScope = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.22, 12), chassisMat);
  railScope.rotation.x = Math.PI / 2;
  railScope.position.set(0, 0.13, -0.12);
  railGroup.add(railScope);
  proceduralBody.add(railGroup);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.032, -0.6);
  root.add(muzzlePoint);

  const muzzleFlashBuilt = buildMuzzleFlashMesh(0xfef08a, 1.0);
  muzzlePoint.add(muzzleFlashBuilt.group);

  root.position.set(0.28, -0.24, -0.45);

  const coreMaterials: THREE.MeshStandardMaterial[] = [coreMat];
  const ventMaterials: THREE.MeshStandardMaterial[] = [ventMat];

  // Per-weapon PBR GLB mount slots attached to the live animated pivots
  const glbBodies: Record<WeaponId, THREE.Group> = {
    pulse: new THREE.Group(),
    scatter: new THREE.Group(),
    rail: new THREE.Group(),
    sidearm: new THREE.Group(),
  };
  const glbBolts: Record<WeaponId, THREE.Group> = {
    pulse: new THREE.Group(),
    scatter: new THREE.Group(),
    rail: new THREE.Group(),
    sidearm: new THREE.Group(),
  };
  const glbMags: Record<WeaponId, THREE.Group> = {
    pulse: new THREE.Group(),
    scatter: new THREE.Group(),
    rail: new THREE.Group(),
    sidearm: new THREE.Group(),
  };
  const glbLoaded: Record<WeaponId, boolean> = {
    pulse: false,
    scatter: false,
    rail: false,
    sidearm: false,
  };
  const defaultMuzzlePos: Record<WeaponId, THREE.Vector3> = {
    pulse: new THREE.Vector3(0, 0.032, -0.6),
    scatter: new THREE.Vector3(0, 0.026, -0.65),
    rail: new THREE.Vector3(0, 0.036, -0.84),
    sidearm: new THREE.Vector3(0, 0.024, -0.38),
  };
  const glbMuzzlePos: Record<WeaponId, THREE.Vector3> = {
    pulse: defaultMuzzlePos.pulse.clone(),
    scatter: defaultMuzzlePos.scatter.clone(),
    rail: defaultMuzzlePos.rail.clone(),
    sidearm: defaultMuzzlePos.sidearm.clone(),
  };

  for (const w of ['pulse', 'scatter', 'rail', 'sidearm'] as const) {
    glbBodies[w].visible = false;
    glbBolts[w].visible = false;
    glbMags[w].visible = false;
    if (w === 'sidearm') {
      glbBodies[w].scale.set(0.68, 0.68, 0.56);
      glbBolts[w].scale.set(0.68, 0.68, 0.56);
      glbMags[w].scale.set(0.68, 0.68, 0.56);
    }
    root.add(glbBodies[w]);
    boltSlide.add(glbBolts[w]);
    magazineCore.add(glbMags[w]);
  }

  let activeWeapon: WeaponId = 'pulse';

  const syncWeaponVisibility = () => {
    const useGlb = glbLoaded[activeWeapon];
    proceduralBody.visible = !useGlb;
    proceduralBolt.visible = !useGlb;
    proceduralMag.visible = !useGlb;
    pulseGroup.visible = activeWeapon === 'pulse' || activeWeapon === 'sidearm';
    scatterGroup.visible = activeWeapon === 'scatter';
    railGroup.visible = activeWeapon === 'rail';
    root.scale.setScalar(activeWeapon === 'sidearm' && !useGlb ? 0.68 : 1.0);

    for (const w of ['pulse', 'scatter', 'rail', 'sidearm'] as const) {
      const show = useGlb && w === activeWeapon;
      glbBodies[w].visible = show;
      glbBolts[w].visible = show;
      glbMags[w].visible = show;
    }

    muzzlePoint.position.copy(useGlb ? glbMuzzlePos[activeWeapon] : defaultMuzzlePos[activeWeapon]);
  };

  const setWeapon = (weapon: WeaponId) => {
    activeWeapon = weapon;
    syncWeaponVisibility();
  };

  // Async load all 3 PBR hero FPS weapon GLBs onto BoltSlide / MagazineCore / MuzzlePoint pivots
  for (const w of ['pulse', 'scatter', 'rail'] as const) {
    void loadModel(WEAPON_MODEL_FILES[w]).then((template) => {
      if (!template || isDisposedObject(root)) return;
      const cloned = cloneGlbSubtree(template, { castShadow: false, receiveShadow: false });

      for (const mat of cloned.materials) {
        if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
        if (mat.name === 'TeamCore') {
          mat.color.setHex(teamPalette.hex);
          mat.emissive.setHex(teamPalette.emissive);
          mat.emissiveIntensity = 1.45;
          coreMaterials.push(mat);
        } else if (mat.name === 'HeatVent') {
          mat.color.setHex(0x38bdf8);
          mat.emissive.setHex(0x0ea5e9);
          mat.emissiveIntensity = 0.35;
          ventMaterials.push(mat);
        } else if (mat.name === 'OpticGlass') {
          mat.transparent = true;
          mat.depthWrite = false;
        }
      }

      const glbBolt = cloned.object.getObjectByName('BoltSlide');
      const glbMag = cloned.object.getObjectByName('MagazineCore');
      const glbMuzzle = cloned.object.getObjectByName('MuzzlePoint');
      const glbBody = cloned.object.getObjectByName('WeaponBody');

      if (glbMuzzle) {
        glbMuzzlePos[w].copy(glbMuzzle.position);
      }
      if (glbBolt) {
        glbBolt.removeFromParent();
        glbBolts[w].add(glbBolt);
      }
      if (glbMag) {
        glbMag.removeFromParent();
        // Compensate for magazineCore pivot at (0, -0.075, -0.2)
        glbMag.position.set(glbMag.position.x, glbMag.position.y + 0.075, glbMag.position.z + 0.2);
        glbMags[w].add(glbMag);
      }
      if (glbBody) {
        glbBody.removeFromParent();
        glbBodies[w].add(glbBody);
        disposeObject3D(cloned.object);
      } else {
        // Fallback if any extra static meshes remain on cloned root
        glbBodies[w].add(cloned.object);
      }

      glbLoaded[w] = true;
      syncWeaponVisibility();
    });
  }

  return {
    root,
    muzzlePoint,
    coreMat,
    coreMaterials,
    boltSlide,
    magazineCore,
    muzzleFlash: muzzleFlashBuilt.group,
    muzzleFlashMat: muzzleFlashBuilt.mat,
    ventMat,
    ventMaterials,
    setWeapon,
  };
}

export function buildPickupRig(kind: PickupKind): THREE.Group {
  const group = new THREE.Group();
  const color = kind === 'overcharge' ? 0xf59e0b : 0x22d3ee;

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

  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0), glowMat);
  crystal.position.y = 0.85;
  crystal.name = 'crystal';
  group.add(crystal);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.04, 8, 24), glowMat);
  ring.position.y = 0.85;
  ring.rotation.x = Math.PI / 2.4;
  ring.name = 'ring';
  group.add(ring);

  group.userData.crystal = crystal;
  group.userData.ring = ring;

  return group;
}

export interface TacticalWorldVisuals {
  root: THREE.Group;
  prepBarrierWest: THREE.Mesh;
  prepBarrierEast: THREE.Mesh;
  plantedCharge: THREE.Group;
  droppedDefuser: THREE.Group;
  siteRings: Array<{ id: string; baseY: number; ring: THREE.Mesh; beacon: THREE.Mesh }>;
  dispose: () => void;
}

export function buildTacticalWorldVisuals(
  scene: THREE.Scene,
  mapDef: MapDefinition = getMapDefinition('annex')
): TacticalWorldVisuals {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const siteRings: Array<{ id: string; baseY: number; ring: THREE.Mesh; beacon: THREE.Mesh }> = [];

  const isCompound = MAP_THEMES[mapDef.id].isSiegeCompound;
  for (const site of mapDef.objectiveSites) {
    const ringGeo = new THREE.RingGeometry(site.radius - 0.14, site.radius, 40);
    const ringMat = new THREE.MeshBasicMaterial({
      color: site.code === 'A' ? 0xf59e0b : 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: isCompound ? 0.28 : 0.45,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(site.x, site.y + 0.048, site.z);
    root.add(ring);

    const beaconGeo = new THREE.OctahedronGeometry(0.42, 0);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: site.code === 'A' ? 0xf59e0b : 0x38bdf8,
      transparent: true,
      opacity: 0.72,
      wireframe: true,
    });
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    const baseY = site.y + 2.6;
    beacon.position.set(site.x, baseY, site.z);
    // Siege compounds use stenciled floor placards + physical twin bomb chassis instead of sci-fi floating octahedrons
    beacon.visible = !isCompound;
    root.add(beacon);

    siteRings.push({ id: site.id, baseY, ring, beacon });
    disposables.push(ringGeo, ringMat, beaconGeo, beaconMat);
  }

  // Prep Phase Energy Barrier Curtain at X = +-mapDef.prepBarrierAbsX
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
  prepBarrierWest.position.set(-mapDef.prepBarrierAbsX, 3.75, 0);
  prepBarrierWest.visible = false;
  root.add(prepBarrierWest);

  const prepBarrierEast = new THREE.Mesh(barrierGeo, barrierMat);
  prepBarrierEast.rotation.y = Math.PI / 2;
  prepBarrierEast.position.set(mapDef.prepBarrierAbsX, 3.75, 0);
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
  plantedCharge.userData.chargeCore = core;
  plantedCharge.userData.chargeRing = pulseRing;

  plantedCharge.visible = false;
  root.add(plantedCharge);
  disposables.push(baseGeo, baseMat, coreGeo, coreMat, pulseRingGeo, pulseRingMat);

  // Dropped Tactical Defuser Case visual (amber pulsing pickup)
  const droppedDefuser = new THREE.Group();
  const caseGeo = new THREE.BoxGeometry(0.48, 0.16, 0.34);
  const caseMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.4,
    metalness: 0.65,
  });
  const caseMesh = new THREE.Mesh(caseGeo, caseMat);
  caseMesh.position.y = 0.09;
  droppedDefuser.add(caseMesh);
  const caseTrimGeo = new THREE.BoxGeometry(0.5, 0.05, 0.36);
  const caseTrimMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  const caseTrim = new THREE.Mesh(caseTrimGeo, caseTrimMat);
  caseTrim.position.y = 0.16;
  droppedDefuser.add(caseTrim);
  const dropRingGeo = new THREE.RingGeometry(0.45, 0.56, 20);
  const dropRingMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.78,
  });
  const dropRing = new THREE.Mesh(dropRingGeo, dropRingMat);
  dropRing.rotation.x = -Math.PI / 2;
  dropRing.position.y = 0.03;
  droppedDefuser.add(dropRing);
  droppedDefuser.visible = false;
  root.add(droppedDefuser);
  disposables.push(caseGeo, caseMat, caseTrimGeo, caseTrimMat, dropRingGeo, dropRingMat);

  let disposed = false;
  void loadModel(MODEL_FILES.objectiveCharge).then((template) => {
    if (!template || disposed) return;
    const cloned = cloneGlbSubtree(template, { castShadow: false, receiveShadow: true });
    disposables.push(...cloned.materials);
    const pulseMaterials: THREE.MeshStandardMaterial[] = [];
    for (const mat of cloned.materials) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      if (mat.name === 'OpticGlass') {
        mat.transparent = true;
        mat.depthWrite = false;
      } else if (mat.name === 'TeamEmissive') {
        pulseMaterials.push(mat);
      }
    }
    plantedCharge.add(cloned.object);
    base.visible = false;
    core.visible = false;
    plantedCharge.userData.spinNode = cloned.object.getObjectByName('SpinNode') ?? undefined;
    plantedCharge.userData.pulseCore = cloned.object.getObjectByName('PulseCore') ?? undefined;
    plantedCharge.userData.pulseMaterials = pulseMaterials;
  });

  scene.add(root);
  return {
    root,
    prepBarrierWest,
    prepBarrierEast,
    plantedCharge,
    droppedDefuser,
    siteRings,
    dispose: () => {
      disposed = true;
      scene.remove(root);
      for (const d of disposables) d.dispose();
    },
  };
}

function mountGadgetModel(
  group: THREE.Group,
  kind: GadgetKind,
  team: TeamId,
  fallbackSolidMeshes: THREE.Object3D[]
): void {
  const file = GADGET_MODEL_FILES[kind];
  if (!file) return;
  let released = false;
  registerDisposeHook(group, () => {
    if (released) return;
    released = true;
    releaseTransientModel(file);
  });
  void acquireTransientModel(file).then((template) => {
    if (!template || isDisposedObject(group)) return;
    const cloned = cloneGlbSubtree(template, { castShadow: false, receiveShadow: true });
    const teamPalette = TEAM_COLORS[team];
    const pulseMaterials: THREE.MeshStandardMaterial[] = [];

    for (const mat of cloned.materials) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      if (mat.name === 'OpticGlass') {
        mat.transparent = true;
        mat.depthWrite = false;
      } else if (mat.name === 'TeamEmissive') {
        if (kind === 'holo_barricade') {
          mat.color.setHex(teamPalette.hex);
          mat.emissive.setHex(teamPalette.emissive);
          mat.emissiveIntensity = 1.25;
        }
        pulseMaterials.push(mat);
      }
    }

    group.add(cloned.object);
    for (const m of fallbackSolidMeshes) {
      m.visible = false;
    }

    group.userData.spinNode = cloned.object.getObjectByName('SpinNode') ?? undefined;
    group.userData.turretHead = cloned.object.getObjectByName('TurretHead') ?? undefined;
    group.userData.pulseCore = cloned.object.getObjectByName('PulseCore') ?? undefined;
    group.userData.lidPivot = cloned.object.getObjectByName('LidPivot') ?? undefined;
    group.userData.pulseMaterials = pulseMaterials;
  });
}

export function buildGadgetVisual(kind: GadgetKind, team: TeamId): THREE.Group {
  const group = new THREE.Group();
  const teamColor = TEAM_COLORS[team].hex;

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.4,
    metalness: 0.75,
  });

  if (kind === 'breach_charge') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.24, 0.42), metalMat);
    body.position.y = 0.12;
    group.add(body);

    const flashMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), flashMat);
    beacon.position.y = 0.3;
    beacon.name = 'pulseNode';
    group.add(beacon);
    group.userData.pulseNode = beacon;

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.62, 20), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    group.add(ring);

    mountGadgetModel(group, kind, team, [body, beacon]);
    return group;
  }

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

    mountGadgetModel(group, kind, team, [base]);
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
    group.userData.smokeCore = sphere;

    const outerMat = new THREE.MeshBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    const outer = new THREE.Mesh(new THREE.SphereGeometry(4.6, 14, 12), outerMat);
    outer.position.y = 1.65;
    group.add(outer);

    mountGadgetModel(group, kind, team, []);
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
    group.userData.pulseNode = strip;

    mountGadgetModel(group, kind, team, [crate, strip]);
    return group;
  }

  if (kind === 'deploy_shield') {
    const shieldMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.35,
      metalness: 0.72,
    });
    const slitMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.45,
      roughness: 0.15,
    });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.12, 0.14), shieldMat);
    base.position.y = 0.56;
    group.add(base);
    const slit = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.16), slitMat);
    slit.position.y = 0.88;
    group.add(slit);
    return group;
  }

  if (kind === 'barbed_wire') {
    const wireMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.4,
      metalness: 0.85,
      wireframe: true,
    });
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.16, 6, 16), wireMat);
    coil.rotation.x = Math.PI / 2;
    coil.position.y = 0.16;
    group.add(coil);
    return group;
  }

  if (kind === 'claymore' || kind === 'trip_mine') {
    const mine = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.2, 0.1), metalMat);
    mine.position.y = 0.22;
    group.add(mine);
    const laserMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.7 });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 1.4), laserMat);
    beam.position.set(0, 0.24, -0.75);
    group.add(beam);
    return group;
  }

  const accentHex =
    kind === 'thermic_charge' || kind === 'frag_grenade' || kind === 'breach_mortar'
      ? 0xf97316
      : kind === 'disruptor_node'
        ? 0xa855f7
        : kind === 'arc_coil' || kind === 'shock_clamp'
          ? 0x0ea5e9
          : kind === 'interceptor_pylon' || kind === 'cryo_valve'
            ? 0x14b8a6
            : kind === 'emp_orb'
              ? 0x818cf8
              : kind === 'flash_grenade'
                ? 0xfef08a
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
  group.userData.pulseNode = core;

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

  mountGadgetModel(group, kind, team, [plinth, core]);
  return group;
}

export function buildPlacementPreviewVisual(): {
  group: THREE.Group;
  mat: THREE.MeshBasicMaterial;
} {
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: 0x14b8a6,
    transparent: true,
    opacity: 0.42,
    wireframe: true,
  });
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.45, 0.4), mat);
  box.position.y = 0.225;
  group.add(box);
  group.visible = false;
  return { group, mat };
}

export interface RangeHitDot {
  x: number; // normalized [-1..1] horizontal on bullseye board
  y: number; // normalized [-1..1] vertical on bullseye board
  critical: boolean;
}

export interface FiringRangeScene {
  root: THREE.Group;
  carriageGroup: THREE.Group;
  bullseyeGroup: THREE.Group;
  dummyGroup: THREE.Group;
  dummyRig: CombatantRig;
  bullseyeCenterY: number;
  bullseyeRadius: number;
  setTargetMode: (mode: 'bullseye' | 'dummy') => void;
  setDummyOperator: (operatorId: OperatorId) => void;
  setHitDots: (dots: RangeHitDot[]) => void;
  updateConsole: (opts: {
    distanceM: 5 | 10 | 20 | 30;
    liveDistanceM: number;
    targetMode: 'bullseye' | 'dummy';
    dots: RangeHitDot[];
  }) => void;
  dispose: () => void;
}

export function buildFiringRangeScene(
  scene: THREE.Scene,
  maxAnisotropy: number
): FiringRangeScene {
  const root = new THREE.Group();
  root.name = 'FiringRangeBay';
  root.visible = false;
  scene.add(root);

  const disposables: Array<{ dispose: () => void }> = [];
  let rangeDisposed = false;

  // 1. Structural bay floor, threshold stripe, steel walls & ceiling
  const floorTex = createArenaFloorTextures(maxAnisotropy);
  floorTex.map.repeat.set(4, 14);
  floorTex.bumpMap.repeat.set(4, 14);
  disposables.push(floorTex.map, floorTex.bumpMap);

  const bayFloorGeo = new THREE.PlaneGeometry(13.6, 40);
  const bayFloorMat = new THREE.MeshStandardMaterial({
    color: 0xd0d9e6,
    map: floorTex.map,
    bumpMap: floorTex.bumpMap,
    bumpScale: 0.025,
    roughness: 0.62,
    metalness: 0.22,
  });
  const bayFloor = new THREE.Mesh(bayFloorGeo, bayFloorMat);
  bayFloor.rotation.x = -Math.PI / 2;
  bayFloor.position.set(0, 0, -15.5);
  bayFloor.receiveShadow = true;
  root.add(bayFloor);
  disposables.push(bayFloorGeo, bayFloorMat);

  void applyPbrTextureSet(bayFloorMat, 'floor_tactical', {
    maxAnisotropy,
    repeatX: 4,
    repeatY: 12,
    normalScale: 0.65,
    aoMapIntensity: 0.8,
    disposables,
    isDisposed: () => rangeDisposed,
  });

  const steelWallMat = new THREE.MeshStandardMaterial({
    color: 0x263246,
    roughness: 0.56,
    metalness: 0.48,
  });
  const darkFrameMat = new THREE.MeshStandardMaterial({
    color: 0x101724,
    roughness: 0.45,
    metalness: 0.78,
  });
  const railMetalMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.28,
    metalness: 0.85,
  });
  const amberAccentMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.65,
    roughness: 0.28,
    metalness: 0.35,
  });
  const coolLightStripMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
  const warmCrateMat = new THREE.MeshStandardMaterial({
    color: 0xeab308,
    roughness: 0.45,
    metalness: 0.12,
  });
  disposables.push(
    steelWallMat,
    darkFrameMat,
    railMetalMat,
    amberAccentMat,
    coolLightStripMat,
    warmCrateMat
  );

  // Batch bay perimeter walls & structural ribs cleanly
  const wallGeos: THREE.BufferGeometry[] = [];
  const frameGeos: THREE.BufferGeometry[] = [];
  const pushGeo = (arr: THREE.BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    arr.push(g);
  };
  // Left, Right, Back-end & Behind-shooter walls + Ceiling
  pushGeo(wallGeos, 0.5, 4.8, 40, -6.5, 2.4, -15.5);
  pushGeo(wallGeos, 0.5, 4.8, 40, 6.5, 2.4, -15.5);
  pushGeo(wallGeos, 13.5, 4.8, 0.6, 0, 2.4, -35.2);
  pushGeo(wallGeos, 13.5, 4.8, 0.6, 0, 2.4, 4.5);
  pushGeo(frameGeos, 13.5, 0.4, 40, 0, 4.75, -15.5);

  // Side wall ribs & overhead gantry crossbeams every 4.5m
  for (let z = 1.5; z >= -33; z -= 4.5) {
    pushGeo(frameGeos, 0.28, 4.6, 0.42, -6.15, 2.3, z);
    pushGeo(frameGeos, 0.28, 4.6, 0.42, 6.15, 2.3, z);
    pushGeo(frameGeos, 12.6, 0.36, 0.42, 0, 4.42, z);
  }
  // Center track trolley guide rails (-1.8 to -33.8)
  pushGeo(frameGeos, 0.14, 0.08, 32.5, -0.78, 0.04, -17.8);
  pushGeo(frameGeos, 0.14, 0.08, 32.5, 0.78, 0.04, -17.8);
  // Left & Right workbenches
  pushGeo(frameGeos, 1.3, 0.88, 3.6, -4.3, 0.44, -1.6);
  pushGeo(frameGeos, 1.3, 0.88, 3.6, 4.3, 0.44, -1.6);
  // Safety threshold waist barrier frame beside benches (clear center shooting lane)
  pushGeo(frameGeos, 2.6, 0.92, 0.12, -3.1, 0.46, -1.8);
  pushGeo(frameGeos, 2.6, 0.92, 0.12, 3.1, 0.46, -1.8);

  const mergedBayWalls = mergeGeometries(wallGeos, false);
  for (const g of wallGeos) g.dispose();
  if (mergedBayWalls) {
    const m = new THREE.Mesh(mergedBayWalls, steelWallMat);
    m.receiveShadow = true;
    root.add(m);
    disposables.push(mergedBayWalls);
  }

  const mergedBayFrames = mergeGeometries(frameGeos, false);
  for (const g of frameGeos) g.dispose();
  if (mergedBayFrames) {
    const m = new THREE.Mesh(mergedBayFrames, darkFrameMat);
    m.receiveShadow = true;
    root.add(m);
    disposables.push(mergedBayFrames);
  }

  // Yellow "DO NOT CROSS" floor hazard plate at z = -1.75
  const hazardCanvas = document.createElement('canvas');
  hazardCanvas.width = 512;
  hazardCanvas.height = 128;
  const hCtx = hazardCanvas.getContext('2d')!;
  hCtx.fillStyle = '#eab308';
  hCtx.fillRect(0, 0, 512, 128);
  hCtx.fillStyle = '#111827';
  for (let x = -128; x < 640; x += 48) {
    hCtx.beginPath();
    hCtx.moveTo(x, 0);
    hCtx.lineTo(x + 24, 0);
    hCtx.lineTo(x - 16, 128);
    hCtx.lineTo(x - 40, 128);
    hCtx.closePath();
    hCtx.fill();
  }
  hCtx.fillStyle = '#090d14';
  hCtx.fillRect(110, 32, 292, 64);
  hCtx.fillStyle = '#facc15';
  hCtx.font = 'bold 34px Oxanium, sans-serif';
  hCtx.textAlign = 'center';
  hCtx.textBaseline = 'middle';
  hCtx.fillText('DO NOT CROSS', 256, 65);
  const hazardTex = new THREE.CanvasTexture(hazardCanvas);
  hazardTex.colorSpace = THREE.SRGBColorSpace;
  hazardTex.anisotropy = maxAnisotropy;
  disposables.push(hazardTex);

  const hazardGeo = new THREE.PlaneGeometry(5.6, 0.52);
  const hazardMat = new THREE.MeshBasicMaterial({
    map: hazardTex,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const hazardPlate = new THREE.Mesh(hazardGeo, hazardMat);
  hazardPlate.rotation.x = -Math.PI / 2;
  hazardPlate.position.set(0, 0.028, -1.75);
  root.add(hazardPlate);
  disposables.push(hazardGeo, hazardMat);

  // Overhead bay light strips & workbench target cases
  const stripGeo = new THREE.BoxGeometry(0.18, 0.05, 3.2);
  disposables.push(stripGeo);
  for (let z = -2; z >= -31; z -= 6.5) {
    const lightStripL = new THREE.Mesh(stripGeo, coolLightStripMat);
    lightStripL.position.set(-2.4, 4.5, z);
    root.add(lightStripL);
    const lightStripR = new THREE.Mesh(stripGeo, coolLightStripMat);
    lightStripR.position.set(2.4, 4.5, z);
    root.add(lightStripR);
  }
  const crateGeo = new THREE.BoxGeometry(0.38, 0.22, 0.28);
  disposables.push(crateGeo);
  const crateL = new THREE.Mesh(crateGeo, warmCrateMat);
  crateL.position.set(-4.1, 0.99, -1.1);
  root.add(crateL);
  const crateR = new THREE.Mesh(crateGeo, warmCrateMat);
  crateR.position.set(4.1, 0.99, -1.1);
  root.add(crateR);

  // Dedicated range lights inside root so they automatically hide outside Firing Range
  const rangeSpot = new THREE.PointLight(0xfff1d6, 26, 26, 1.3);
  rangeSpot.position.set(0, 3.8, -5.5);
  root.add(rangeSpot);
  const farSpot = new THREE.PointLight(0xbae6fd, 24, 28, 1.3);
  farSpot.position.set(0, 3.8, -20);
  root.add(farSpot);

  // 2. Left-Wall Diegetic Range Console Screen (matches Siege reference left panel)
  const consoleCanvas = document.createElement('canvas');
  consoleCanvas.width = 512;
  consoleCanvas.height = 384;
  const consoleCtx = consoleCanvas.getContext('2d')!;
  const consoleTex = new THREE.CanvasTexture(consoleCanvas);
  consoleTex.colorSpace = THREE.SRGBColorSpace;
  consoleTex.anisotropy = maxAnisotropy;
  disposables.push(consoleTex);

  const consoleFrameGeo = new THREE.BoxGeometry(2.35, 1.75, 0.1);
  const consoleFrame = new THREE.Mesh(consoleFrameGeo, darkFrameMat);
  consoleFrame.position.set(-3.95, 2.02, -4.4);
  consoleFrame.rotation.y = 0.34;
  root.add(consoleFrame);

  const consoleScreenGeo = new THREE.PlaneGeometry(2.18, 1.58);
  const consoleScreenMat = new THREE.MeshBasicMaterial({ map: consoleTex });
  const consoleScreen = new THREE.Mesh(consoleScreenGeo, consoleScreenMat);
  consoleScreen.position.z = 0.056;
  consoleFrame.add(consoleScreen);
  disposables.push(consoleFrameGeo, consoleScreenGeo, consoleScreenMat);

  // 3. Motorized Target Carriage Group
  const carriageGroup = new THREE.Group();
  carriageGroup.position.set(0, 0, -10);
  root.add(carriageGroup);

  const baseChassisGeo = new THREE.BoxGeometry(2.15, 0.2, 1.25);
  const baseChassis = new THREE.Mesh(baseChassisGeo, darkFrameMat);
  baseChassis.position.set(0, 0.1, 0);
  carriageGroup.add(baseChassis);

  const bumperGeo = new THREE.BoxGeometry(2.22, 0.14, 0.14);
  const bumper = new THREE.Mesh(bumperGeo, amberAccentMat);
  bumper.position.set(0, 0.1, 0.6);
  carriageGroup.add(bumper);
  disposables.push(baseChassisGeo, bumperGeo);

  // Bullseye Target Assembly
  const bullseyeGroup = new THREE.Group();
  carriageGroup.add(bullseyeGroup);

  const bullseyeCenterY = 1.48;
  const bullseyeRadius = 0.82;
  const boardGeo = new THREE.BoxGeometry(2.05, 2.15, 0.12);
  const boardMesh = new THREE.Mesh(boardGeo, railMetalMat);
  boardMesh.position.set(0, bullseyeCenterY, -0.08);
  bullseyeGroup.add(boardMesh);
  disposables.push(boardGeo);

  const targetCanvas = document.createElement('canvas');
  targetCanvas.width = 512;
  targetCanvas.height = 512;
  const tCtx = targetCanvas.getContext('2d')!;
  tCtx.fillStyle = '#cfd8e3';
  tCtx.fillRect(0, 0, 512, 512);
  // Concentric scoring rings matching reference screenshot
  const ringRadii = [232, 194, 156, 118, 80, 44];
  ringRadii.forEach((r, idx) => {
    tCtx.beginPath();
    tCtx.arc(256, 256, r, 0, Math.PI * 2);
    tCtx.fillStyle = idx === 5 ? '#e11d48' : idx % 2 === 0 ? '#1e293b' : '#475569';
    tCtx.fill();
    tCtx.lineWidth = 3;
    tCtx.strokeStyle = '#94a3b8';
    tCtx.stroke();
  });
  tCtx.strokeStyle = 'rgba(248, 250, 252, 0.45)';
  tCtx.lineWidth = 2;
  tCtx.beginPath();
  tCtx.moveTo(256, 18);
  tCtx.lineTo(256, 494);
  tCtx.moveTo(18, 256);
  tCtx.lineTo(494, 256);
  tCtx.stroke();

  const targetTex = new THREE.CanvasTexture(targetCanvas);
  targetTex.colorSpace = THREE.SRGBColorSpace;
  targetTex.anisotropy = maxAnisotropy;
  disposables.push(targetTex);

  const faceGeo = new THREE.PlaneGeometry(1.88, 1.88);
  const faceMat = new THREE.MeshBasicMaterial({ map: targetTex });
  const faceMesh = new THREE.Mesh(faceGeo, faceMat);
  faceMesh.position.set(0, bullseyeCenterY, -0.014);
  bullseyeGroup.add(faceMesh);
  disposables.push(faceGeo, faceMat);

  // Pre-allocated 3D bullet impact markers on the bullseye board
  const hitDotGeo = new THREE.CircleGeometry(0.032, 12);
  const hitDotNormalMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
  const hitDotCritMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const hitDotMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < 36; i++) {
    const dot = new THREE.Mesh(hitDotGeo, hitDotNormalMat);
    dot.visible = false;
    dot.position.set(0, bullseyeCenterY, 0.004 + i * 0.0002);
    bullseyeGroup.add(dot);
    hitDotMeshes.push(dot);
  }
  disposables.push(hitDotGeo, hitDotNormalMat, hitDotCritMat);

  // Combat Dummy Assembly (Crimson operator rig with matching archetype & op_kit, facing the shooter!)
  const dummyGroup = new THREE.Group();
  dummyGroup.visible = false;
  carriageGroup.add(dummyGroup);

  let dummyOperatorId: OperatorId = 'cinder';
  let dummyArchetype: BotArchetype = OPERATORS.cinder.archetype;
  let dummyRig = buildCombatantRig('crimson', dummyArchetype, dummyOperatorId);
  dummyRig.root.position.set(0, 0.2, 0);
  dummyRig.root.rotation.y = Math.PI;
  dummyGroup.add(dummyRig.root);

  const updateConsole = (opts: {
    distanceM: 5 | 10 | 20 | 30;
    liveDistanceM: number;
    targetMode: 'bullseye' | 'dummy';
    dots: RangeHitDot[];
  }) => {
    consoleCtx.fillStyle = '#090e17';
    consoleCtx.fillRect(0, 0, 512, 384);
    consoleCtx.strokeStyle = '#38bdf8';
    consoleCtx.lineWidth = 4;
    consoleCtx.strokeRect(6, 6, 500, 372);

    // Left distance stack
    const dists: Array<5 | 10 | 20 | 30> = [5, 10, 20, 30];
    dists.forEach((d, idx) => {
      const y = 32 + idx * 72;
      const active = opts.distanceM === d;
      consoleCtx.fillStyle = active ? 'rgba(14, 165, 233, 0.28)' : 'rgba(15, 23, 42, 0.9)';
      consoleCtx.fillRect(22, y, 138, 56);
      consoleCtx.strokeStyle = active ? '#22d3ee' : '#334155';
      consoleCtx.lineWidth = active ? 3 : 2;
      consoleCtx.strokeRect(22, y, 138, 56);
      consoleCtx.fillStyle = active ? '#e0f2fe' : '#94a3b8';
      consoleCtx.font = 'bold 26px JetBrains Mono, monospace';
      consoleCtx.textAlign = 'center';
      consoleCtx.textBaseline = 'middle';
      consoleCtx.fillText(`${d} M`, 91, y + 29);
    });

    consoleCtx.fillStyle = '#38bdf8';
    consoleCtx.font = 'bold 28px JetBrains Mono, monospace';
    consoleCtx.textAlign = 'center';
    consoleCtx.fillText(`${Math.round(opts.liveDistanceM)} M`, 91, 344);

    // Right panel header + Bullseye / Dummy summary + live scatter preview
    consoleCtx.fillStyle = '#94a3b8';
    consoleCtx.font = 'bold 20px Oxanium, sans-serif';
    consoleCtx.fillText('TARGET MODE', 340, 38);

    consoleCtx.fillStyle = opts.targetMode === 'bullseye' ? '#0284c7' : '#e11d48';
    consoleCtx.fillRect(235, 56, 210, 34);
    consoleCtx.fillStyle = '#f8fafc';
    consoleCtx.font = 'bold 20px Oxanium, sans-serif';
    consoleCtx.fillText(opts.targetMode === 'bullseye' ? 'BULLSEYE BOARD' : 'COMBAT DUMMY', 340, 74);

    // Concentric preview circles
    consoleCtx.strokeStyle = '#64748b';
    consoleCtx.lineWidth = 2;
    for (const r of [96, 72, 48, 24]) {
      consoleCtx.beginPath();
      consoleCtx.arc(340, 208, r, 0, Math.PI * 2);
      consoleCtx.stroke();
    }
    consoleCtx.fillStyle = 'rgba(225, 29, 72, 0.85)';
    consoleCtx.beginPath();
    consoleCtx.arc(340, 208, 16, 0, Math.PI * 2);
    consoleCtx.fill();

    // Live hit dots on console display
    for (const dot of opts.dots.slice(-28)) {
      consoleCtx.fillStyle = dot.critical ? '#fef08a' : '#fb7185';
      consoleCtx.beginPath();
      consoleCtx.arc(340 + dot.x * 88, 208 - dot.y * 88, 4.5, 0, Math.PI * 2);
      consoleCtx.fill();
    }

    consoleCtx.fillStyle = '#1e293b';
    consoleCtx.fillRect(216, 324, 248, 38);
    consoleCtx.strokeStyle = '#64748b';
    consoleCtx.lineWidth = 2;
    consoleCtx.strokeRect(216, 324, 248, 38);
    consoleCtx.fillStyle = '#f8fafc';
    consoleCtx.font = 'bold 20px Oxanium, sans-serif';
    consoleCtx.fillText(`HITS: ${opts.dots.length}`, 340, 344);

    consoleTex.needsUpdate = true;
  };

  const setHitDots = (dots: RangeHitDot[]) => {
    const startIdx = Math.max(0, dots.length - hitDotMeshes.length);
    for (let i = 0; i < hitDotMeshes.length; i++) {
      const m = hitDotMeshes[i];
      const dot = dots[startIdx + i];
      if (!dot) {
        m.visible = false;
      } else {
        m.visible = true;
        m.material = dot.critical ? hitDotCritMat : hitDotNormalMat;
        m.position.x = dot.x * bullseyeRadius;
        m.position.y = bullseyeCenterY + dot.y * bullseyeRadius;
      }
    }
  };

  const setTargetMode = (mode: 'bullseye' | 'dummy') => {
    bullseyeGroup.visible = mode === 'bullseye';
    dummyGroup.visible = mode === 'dummy';
  };

  updateConsole({
    distanceM: 10,
    liveDistanceM: 10,
    targetMode: 'bullseye',
    dots: [],
  });

  const api: FiringRangeScene = {
    root,
    carriageGroup,
    bullseyeGroup,
    dummyGroup,
    dummyRig,
    bullseyeCenterY,
    bullseyeRadius,
    setTargetMode,
    setDummyOperator: (operatorId: OperatorId) => {
      const nextArchetype = OPERATORS[operatorId]?.archetype ?? 'striker';
      if (nextArchetype !== dummyArchetype) {
        dummyGroup.remove(dummyRig.root);
        disposeObject3D(dummyRig.root);
        dummyArchetype = nextArchetype;
        dummyOperatorId = operatorId;
        dummyRig = buildCombatantRig('crimson', dummyArchetype, operatorId);
        dummyRig.root.position.set(0, 0.2, 0);
        dummyRig.root.rotation.y = Math.PI;
        dummyGroup.add(dummyRig.root);
        api.dummyRig = dummyRig;
      } else if (operatorId !== dummyOperatorId) {
        dummyOperatorId = operatorId;
        dummyRig.setOperatorKit(operatorId);
      }
    },
    setHitDots,
    updateConsole,
    dispose: () => {
      rangeDisposed = true;
      scene.remove(root);
      disposeObject3D(dummyRig.root);
      for (const d of disposables) d.dispose();
    },
  };

  return api;
}

/**
 * Compact 2-wheeled tactical recon drone visual (visible & shootable in world space).
 */
export function buildDroneVisual(team: TeamId): {
  group: THREE.Group;
  lensMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.45,
    metalness: 0.55,
  });
  const wheelMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.85,
    metalness: 0.15,
  });
  const lensMat = new THREE.MeshStandardMaterial({
    color: TEAM_COLORS[team].hex,
    emissive: TEAM_COLORS[team].emissive,
    emissiveIntensity: 0.8,
    roughness: 0.2,
    metalness: 0.4,
  });

  const chassis = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.22, 12), bodyMat);
  chassis.rotation.z = Math.PI / 2;
  chassis.position.y = 0.12;
  group.add(chassis);

  const wheelGeo = new THREE.CylinderGeometry(0.135, 0.135, 0.045, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const leftW = new THREE.Mesh(wheelGeo, wheelMat);
  leftW.position.set(-0.13, 0.135, 0);
  const rightW = new THREE.Mesh(wheelGeo, wheelMat);
  rightW.position.set(0.13, 0.135, 0);
  group.add(leftW, rightW);

  const lens = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), lensMat);
  lens.position.set(0, 0.13, -0.1);
  group.add(lens);

  const antGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6);
  const antL = new THREE.Mesh(antGeo, bodyMat);
  antL.position.set(-0.06, 0.24, 0.05);
  antL.rotation.x = 0.22;
  const antR = new THREE.Mesh(antGeo, bodyMat);
  antR.position.set(0.06, 0.24, 0.05);
  antR.rotation.x = 0.22;
  group.add(antL, antR);

  return { group, lensMat };
}

/**
 * Destructible fixed CCTV dome or placeable tactical sticky camera visual.
 */
export function buildCameraVisual(kind: 'fixed' | 'placeable'): {
  group: THREE.Group;
  ledMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  const housingMat = new THREE.MeshStandardMaterial({
    color: kind === 'fixed' ? 0x334155 : 0x0f172a,
    roughness: 0.4,
    metalness: 0.65,
  });
  const ledMat = new THREE.MeshStandardMaterial({
    color: kind === 'fixed' ? 0xf43f5e : 0x38bdf8,
    emissive: kind === 'fixed' ? 0xf43f5e : 0x0ea5e9,
    emissiveIntensity: 1.4,
    roughness: 0.2,
    metalness: 0.3,
  });

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(kind === 'fixed' ? 0.16 : 0.12, 12, 12),
    housingMat
  );
  group.add(dome);

  const led = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), ledMat);
  led.position.set(0, -0.05, 0.12);
  group.add(led);

  return { group, ledMat };
}

/**
 * Loads a cached PBR hero weapon GLB template for 3D studio loadout previews.
 */
export function loadWeaponShowcaseTemplate(weaponId: WeaponId): Promise<THREE.Group | null> {
  return loadModel(WEAPON_MODEL_FILES[weaponId]);
}

function createBriefingMonitorTexture(
  kind: 'radar' | 'telemetry' | 'sector',
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 288;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#070e1b';
  ctx.fillRect(0, 0, 512, 288);

  // Subtle dark-slate blueprint grid
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= 512; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 288);
    ctx.stroke();
  }
  for (let y = 0; y <= 288; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  // Top tactical status strip
  ctx.fillStyle = 'rgba(14, 165, 233, 0.2)';
  ctx.fillRect(0, 0, 512, 28);
  ctx.fillStyle = '#38bdf8';
  ctx.font = '700 13px monospace';
  ctx.fillText(
    kind === 'radar'
      ? 'PRISM CMD // TACTICAL SECTOR GRID'
      : kind === 'telemetry'
        ? 'PRISM OPS // UNIT TELEMETRY LINK'
        : 'SEASON 01 // PRISM BREACH BRIEFING',
    14,
    19
  );
  ctx.fillStyle = '#facc15';
  ctx.fillRect(458, 9, 40, 10);

  if (kind === 'radar') {
    // Architectural sector floorplan + concentric radar rings
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 52, 220, 196);
    ctx.strokeRect(92, 84, 132, 132);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(158, 52);
    ctx.lineTo(158, 248);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1.5;
    for (const r of [28, 54, 80]) {
      ctx.beginPath();
      ctx.arc(388, 152, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(124, 120, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(204, 182, 7, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'telemetry') {
    // Waveform & bar gauges
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let x = 24; x < 488; x += 8) {
      const y = 112 + Math.sin(x * 0.045) * 28 + Math.cos(x * 0.11) * 10;
      if (x === 24) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    for (let i = 0; i < 12; i++) {
      const h = 24 + ((i * 37) % 66);
      ctx.fillStyle = i % 3 === 0 ? '#facc15' : '#0ea5e9';
      ctx.fillRect(28 + i * 38, 252 - h, 24, h);
    }
  } else {
    // Sector status cards
    const sectors = ['FOUNDRY // BOMB', 'ANNEX // BOMB', 'ESTATE // BOMB', 'LABYRINTH // TDM'];
    sectors.forEach((label, idx) => {
      const y = 50 + idx * 54;
      ctx.fillStyle = idx === 0 ? 'rgba(250, 204, 21, 0.16)' : 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(24, y, 464, 42);
      ctx.strokeStyle = idx === 0 ? '#facc15' : 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(24, y, 464, 42);
      ctx.fillStyle = idx === 0 ? '#fef08a' : '#e2e8f0';
      ctx.font = '700 15px monospace';
      ctx.fillText(label, 40, y + 26);
      ctx.fillStyle = '#38bdf8';
      ctx.fillText('ONLINE', 410, y + 26);
    });
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, maxAnisotropy);
  return tex;
}

export interface LobbyBriefingScene {
  root: THREE.Group;
  setOperator: (operatorId: OperatorId, team?: TeamId) => void;
  setOperatorVisible: (visible: boolean) => void;
  update: (nowSec: number) => void;
  dispose: () => void;
}

/**
 * Moody 3D Tactical Command & Briefing Room for Main Menu, Operator Pick, and Operators Lab.
 * Reuses existing Prism Arena GLB props and operator rigs with dramatic blue/amber rim lighting.
 */
export function buildLobbyBriefingScene(
  scene: THREE.Scene,
  maxAnisotropy: number
): LobbyBriefingScene {
  const root = new THREE.Group();
  root.name = 'LobbyBriefingRoom';
  root.visible = false;
  scene.add(root);

  const disposables: Array<{ dispose: () => void }> = [];
  let disposed = false;

  // Dark brushed tactical floor with subtle blue/amber floor conduits
  const floorTex = createArenaFloorTextures(maxAnisotropy);
  floorTex.map.repeat.set(7, 5);
  floorTex.bumpMap.repeat.set(7, 5);
  disposables.push(floorTex.map, floorTex.bumpMap);

  const floorGeo = new THREE.PlaneGeometry(16, 12);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x101828,
    map: floorTex.map,
    bumpMap: floorTex.bumpMap,
    bumpScale: 0.02,
    roughness: 0.56,
    metalness: 0.34,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);
  disposables.push(floorGeo, floorMat);

  // Subtle hero stage ring on floor beneath featured operator
  const stageRingGeo = new THREE.RingGeometry(0.68, 0.74, 48);
  const stageRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const stageRing = new THREE.Mesh(stageRingGeo, stageRingMat);
  stageRing.rotation.x = -Math.PI / 2;
  stageRing.position.set(0, 0.012, 0);
  root.add(stageRing);
  disposables.push(stageRingGeo, stageRingMat);

  const outerRingGeo = new THREE.RingGeometry(1.18, 1.21, 48);
  const outerRingMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.2,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
  outerRing.rotation.x = -Math.PI / 2;
  outerRing.position.set(0, 0.01, 0);
  root.add(outerRing);
  disposables.push(outerRingGeo, outerRingMat);

  // Structural dark-slate backdrop wall + angled wing bays
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x111a2c,
    roughness: 0.74,
    metalness: 0.28,
  });
  const ribMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.42,
    metalness: 0.65,
  });
  const cyanStripMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.35,
    roughness: 0.2,
    metalness: 0.2,
  });
  const amberStripMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.25,
    roughness: 0.2,
    metalness: 0.2,
  });
  disposables.push(wallMat, ribMat, cyanStripMat, amberStripMat);

  const backWallGeo = new THREE.BoxGeometry(10.5, 4.6, 0.24);
  const backWall = new THREE.Mesh(backWallGeo, wallMat);
  backWall.position.set(0, 2.3, -3.4);
  root.add(backWall);

  const wingGeo = new THREE.BoxGeometry(4.6, 4.6, 0.24);
  const leftWing = new THREE.Mesh(wingGeo, wallMat);
  leftWing.position.set(-5.8, 2.3, -2.1);
  leftWing.rotation.y = 0.56;
  const rightWing = new THREE.Mesh(wingGeo, wallMat);
  rightWing.position.set(5.8, 2.3, -2.1);
  rightWing.rotation.y = -0.56;
  root.add(leftWing, rightWing);
  disposables.push(backWallGeo, wingGeo);

  // Ceiling gantry beams & subtle light tubes
  const beamGeo = new THREE.BoxGeometry(11.2, 0.22, 0.34);
  const lightBarGeo = new THREE.BoxGeometry(4.2, 0.04, 0.06);
  for (const bz of [-2.4, -0.8, 0.8]) {
    const beam = new THREE.Mesh(beamGeo, ribMat);
    beam.position.set(0, 3.9, bz);
    root.add(beam);
  }
  const topCyanBar = new THREE.Mesh(lightBarGeo, cyanStripMat);
  topCyanBar.position.set(-2.2, 3.76, -1.6);
  const topAmberBar = new THREE.Mesh(lightBarGeo, amberStripMat);
  topAmberBar.position.set(2.2, 3.76, -1.6);
  root.add(topCyanBar, topAmberBar);
  disposables.push(beamGeo, lightBarGeo);

  // Vertical architectural ribs along rear wall
  const vRibGeo = new THREE.BoxGeometry(0.16, 4.4, 0.28);
  for (const rx of [-4.2, -1.6, 1.6, 4.2]) {
    const rib = new THREE.Mesh(vRibGeo, ribMat);
    rib.position.set(rx, 2.2, -3.22);
    root.add(rib);
  }
  disposables.push(vRibGeo);

  // 3 Illuminated Holographic Tactical Command Displays
  const monitorMats: THREE.MeshStandardMaterial[] = [];
  const monitorConfigs: Array<{
    kind: 'radar' | 'telemetry' | 'sector';
    pos: [number, number, number];
    rotY: number;
    w: number;
    h: number;
  }> = [
    { kind: 'sector', pos: [-2.85, 2.08, -3.14], rotY: 0.14, w: 2.15, h: 1.18 },
    { kind: 'radar', pos: [0, 2.16, -3.22], rotY: 0, w: 2.75, h: 1.48 },
    { kind: 'telemetry', pos: [2.85, 2.08, -3.14], rotY: -0.14, w: 2.15, h: 1.18 },
  ];
  for (const mc of monitorConfigs) {
    const tex = createBriefingMonitorTexture(mc.kind, maxAnisotropy);
    const frameGeo = new THREE.BoxGeometry(mc.w + 0.1, mc.h + 0.1, 0.08);
    const screenGeo = new THREE.PlaneGeometry(mc.w, mc.h);
    const screenMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex,
      emissive: 0xbae6fd,
      emissiveMap: tex,
      emissiveIntensity: 0.72,
      roughness: 0.22,
      metalness: 0.12,
    });
    monitorMats.push(screenMat);
    const mGroup = new THREE.Group();
    mGroup.position.set(mc.pos[0], mc.pos[1], mc.pos[2]);
    mGroup.rotation.y = mc.rotY;
    const frame = new THREE.Mesh(frameGeo, ribMat);
    const screen = new THREE.Mesh(screenGeo, screenMat);
    screen.position.z = 0.045;
    mGroup.add(frame, screen);
    root.add(mGroup);
    disposables.push(tex, frameGeo, screenGeo, screenMat);
  }

  // Floor conduit strips leading to operator stage
  const conduitGeo = new THREE.BoxGeometry(0.05, 0.012, 3.6);
  const conduitL = new THREE.Mesh(conduitGeo, cyanStripMat);
  conduitL.position.set(-1.35, 0.008, -1.5);
  const conduitR = new THREE.Mesh(conduitGeo, amberStripMat);
  conduitR.position.set(1.35, 0.008, -1.5);
  root.add(conduitL, conduitR);
  disposables.push(conduitGeo);

  // Command room GLB props (console desks, server racks, tactical crates) + clean procedural fallback
  const propsGroup = new THREE.Group();
  root.add(propsGroup);

  const fallbackDeskGeo = new THREE.BoxGeometry(1.4, 0.85, 0.65);
  const fallbackRackGeo = new THREE.BoxGeometry(0.85, 2.2, 0.65);
  const fallbackDesks: THREE.Object3D[] = [];
  for (const [dx, dz, ry] of [
    [2.35, -2.05, -0.35],
    [-2.55, -2.15, 0.35],
  ] as const) {
    const desk = new THREE.Mesh(fallbackDeskGeo, ribMat);
    desk.position.set(dx, 0.425, dz);
    desk.rotation.y = ry;
    propsGroup.add(desk);
    fallbackDesks.push(desk);
  }
  const fallbackRacks: THREE.Object3D[] = [];
  for (const [rx, rz, ry] of [
    [4.2, -2.2, -0.5],
    [-4.2, -2.2, 0.5],
  ] as const) {
    const rack = new THREE.Mesh(fallbackRackGeo, wallMat);
    rack.position.set(rx, 1.1, rz);
    rack.rotation.y = ry;
    propsGroup.add(rack);
    fallbackRacks.push(rack);
  }
  disposables.push(fallbackDeskGeo, fallbackRackGeo);

  void loadModel(MODEL_FILES.consoleDesk).then((tmpl) => {
    if (!tmpl || disposed) return;
    for (const fb of fallbackDesks) fb.visible = false;
    for (const [dx, dz, ry] of [
      [2.35, -2.05, -0.35],
      [-2.55, -2.15, 0.35],
    ] as const) {
      const cloned = cloneGlbSubtree(tmpl, { castShadow: false, receiveShadow: true, shareMaterials: true });
      cloned.object.position.set(dx, 0, dz);
      cloned.object.rotation.y = ry;
      propsGroup.add(cloned.object);
    }
  });

  void loadModel(MODEL_FILES.serverRack).then((tmpl) => {
    if (!tmpl || disposed) return;
    for (const fb of fallbackRacks) fb.visible = false;
    for (const [rx, rz, ry] of [
      [4.2, -2.2, -0.5],
      [-4.2, -2.2, 0.5],
    ] as const) {
      const cloned = cloneGlbSubtree(tmpl, { castShadow: false, receiveShadow: true, shareMaterials: true });
      cloned.object.position.set(rx, 0, rz);
      cloned.object.rotation.y = ry;
      propsGroup.add(cloned.object);
    }
  });

  void loadModel(MODEL_FILES.crateTactical).then((tmpl) => {
    if (!tmpl || disposed) return;
    const cloned = cloneGlbSubtree(tmpl, { castShadow: false, receiveShadow: true, shareMaterials: true });
    cloned.object.position.set(3.4, 0, -1.1);
    cloned.object.rotation.y = -0.45;
    propsGroup.add(cloned.object);
  });

  // Dramatic 3-point hero lighting scoped to briefing room
  const heroKey = new THREE.PointLight(0xf1f5f9, 18, 12, 1.35);
  heroKey.position.set(1.3, 2.7, 2.4);
  const cyanRim = new THREE.PointLight(0x38bdf8, 16, 10, 1.4);
  cyanRim.position.set(-2.1, 2.2, -0.9);
  const amberRim = new THREE.PointLight(0xf59e0b, 14, 10, 1.4);
  amberRim.position.set(2.2, 1.9, -0.8);
  const floorFill = new THREE.PointLight(0x0ea5e9, 4.5, 6, 1.6);
  floorFill.position.set(0, 0.4, 1.1);
  root.add(heroKey, cyanRim, amberRim, floorFill);

  // Featured / Previewed 3D Operator Mount (rotated +Math.PI so front visor/chest/weapon face camera at ~15° 3/4 stance)
  const operatorMount = new THREE.Group();
  operatorMount.position.set(0, 0, 0);
  operatorMount.rotation.y = Math.PI + 0.26;
  root.add(operatorMount);

  let activeRig: CombatantRig | null = null;
  let activeOpId: OperatorId | null = null;
  let activeTeam: TeamId | null = null;

  const setOperator = (operatorId: OperatorId, team: TeamId = 'cobalt') => {
    if (activeOpId === operatorId && activeTeam === team && activeRig) return;
    if (activeRig) {
      operatorMount.remove(activeRig.root);
      disposeObject3D(activeRig.root);
      activeRig = null;
    }
    activeOpId = operatorId;
    activeTeam = team;
    const spec = OPERATORS[operatorId];
    activeRig = buildCombatantRig(team, spec.archetype, operatorId);
    operatorMount.add(activeRig.root);
  };

  const setOperatorVisible = (visible: boolean) => {
    operatorMount.visible = visible;
  };

  const update = (nowSec: number) => {
    if (activeRig && operatorMount.visible) {
      const pose = computeCombatantPose({
        stridePhase: 0,
        horizontalSpeed: 0,
        verticalVelocity: 0,
        spawnElapsedSec: 1,
        koElapsedSec: 0,
        isDead: false,
        lean: 0,
        crouching: false,
        prone: false,
      });
      const breathe = Math.sin(nowSec * 1.65) * 0.008;
      const sway = Math.sin(nowSec * 0.65) * 0.032;
      const headLook = Math.sin(nowSec * 0.48) * 0.065;

      activeRig.root.scale.set(1, 1, 1);
      activeRig.bodyPivot.rotation.set(pose.bodyPitch, 0, 0);
      activeRig.bodyPivot.position.y = pose.bodyOffsetY + breathe;
      activeRig.legL.rotation.x = -0.05;
      activeRig.legR.rotation.x = 0.06;
      activeRig.shinL.rotation.x = 0.06;
      activeRig.shinR.rotation.x = 0.04;
      activeRig.torso.position.set(pose.torsoOffsetX, 0.86 + pose.torsoOffsetY + breathe * 0.5, 0);
      activeRig.torso.rotation.set(pose.torsoLean + breathe * 1.2, pose.torsoTwist + sway, pose.torsoRoll);
      activeRig.head.rotation.set(-0.02 + breathe * 0.8, headLook - 0.16, 0);
      activeRig.armL.rotation.set(pose.armLRotX + 0.12, pose.armLRotY, pose.armLRotZ);
      activeRig.armR.rotation.set(pose.armRRotX + 0.1 + breathe * 0.6, pose.armRRotY, pose.armRRotZ);
      activeRig.weaponGroup.visible = true;
      activeRig.weaponGroup.position.z = -0.32;
    }

    const pulse = 0.66 + Math.sin(nowSec * 1.4) * 0.08;
    for (const mat of monitorMats) {
      mat.emissiveIntensity = pulse;
    }
  };

  const dispose = () => {
    disposed = true;
    if (activeRig) {
      operatorMount.remove(activeRig.root);
      disposeObject3D(activeRig.root);
      activeRig = null;
    }
    disposeObject3D(propsGroup);
    for (const d of disposables) {
      d.dispose();
    }
    scene.remove(root);
  };

  return {
    root,
    setOperator,
    setOperatorVisible,
    update,
    dispose,
  };
}

export interface RappelRopeVisual {
  group: THREE.Group;
  update: (
    fromX: number,
    fromY: number,
    fromZ: number,
    toX: number,
    toY: number,
    toZ: number
  ) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

const _ropeFrom = new THREE.Vector3();
const _ropeTo = new THREE.Vector3();
const _ropeDir = new THREE.Vector3();
const _ropeMid = new THREE.Vector3();
const _ropeUp = new THREE.Vector3(0, 1, 0);

let _braidedRopeBaseTextures: { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } | null = null;

function getBraidedRopeBaseTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } | null {
  if (_braidedRopeBaseTextures) return _braidedRopeBaseTextures;
  if (typeof document === 'undefined') return null;

  const w = 128;
  const h = 128;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d');
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d');
  if (!ctx || !bCtx) return null;

  // Tactical kernmantle charcoal/olive-slate braided cordage
  ctx.fillStyle = '#242b35';
  ctx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#686868';
  bCtx.fillRect(0, 0, w, h);

  // Diagonal braided strands & ribbed relief
  const step = 16;
  for (let offset = -h; offset < w + h; offset += step) {
    // Primary braided cord ridge
    ctx.strokeStyle = '#384352';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(offset, 0);
    ctx.lineTo(offset + h, h);
    ctx.stroke();

    // Counter-weave groove shadow
    ctx.strokeStyle = '#141920';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(offset + 6, 0);
    ctx.lineTo(offset + 6 - h, h);
    ctx.stroke();

    // High-contrast bump rib
    bCtx.strokeStyle = '#dcdcdc';
    bCtx.lineWidth = 6;
    bCtx.beginPath();
    bCtx.moveTo(offset, 0);
    bCtx.lineTo(offset + h, h);
    bCtx.stroke();

    bCtx.strokeStyle = '#242424';
    bCtx.lineWidth = 2.5;
    bCtx.beginPath();
    bCtx.moveTo(offset + 6, 0);
    bCtx.lineTo(offset + 6 - h, h);
    bCtx.stroke();
  }

  // Subtle tactical amber safety tracer filament woven into the braid
  ctx.strokeStyle = 'rgba(217, 155, 38, 0.72)';
  ctx.lineWidth = 2.2;
  for (let offset = -h; offset < w + h; offset += step * 4) {
    ctx.beginPath();
    ctx.moveTo(offset + 2, 0);
    ctx.lineTo(offset + 2 + h, h);
    ctx.stroke();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.userData.sharedTexture = true;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.userData.sharedTexture = true;

  _braidedRopeBaseTextures = { map, bump };
  return _braidedRopeBaseTextures;
}

/**
 * Taut braided 3D tactical rappel rope stretching from operator harness clip
 * up to a rugged metallic rooftop parapet grapple anchor clamp & locking carabiner.
 * Used for both 1P local peripheral rope and 3P teammate/enemy visibility.
 */
export function buildRappelRopeVisual(): RappelRopeVisual {
  const group = new THREE.Group();
  group.visible = false;

  const baseTex = getBraidedRopeBaseTextures();
  const ropeMap = baseTex ? baseTex.map.clone() : null;
  const ropeBump = baseTex ? baseTex.bump.clone() : null;
  if (ropeMap) {
    ropeMap.needsUpdate = true;
    ropeMap.repeat.set(1, 8);
  }
  if (ropeBump) {
    ropeBump.needsUpdate = true;
    ropeBump.repeat.set(1, 8);
  }

  const ropeGeo = new THREE.CylinderGeometry(0.019, 0.019, 1, 12, 1, false);
  const ropeMat = new THREE.MeshStandardMaterial({
    color: ropeMap ? 0xdbe4ee : 0x334155,
    map: ropeMap ?? undefined,
    bumpMap: ropeBump ?? undefined,
    bumpScale: ropeBump ? 0.018 : 0,
    emissive: 0x0f172a,
    emissiveIntensity: 0.25,
    roughness: 0.86,
    metalness: 0.14,
  });
  const ropeMesh = new THREE.Mesh(ropeGeo, ropeMat);
  ropeMesh.frustumCulled = false;
  group.add(ropeMesh);

  // Shared hardware materials for parapet grapple clamp & operator harness clip
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x2a323d,
    roughness: 0.34,
    metalness: 0.86,
  });
  const carabinerMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xb45309,
    emissiveIntensity: 0.32,
    roughness: 0.26,
    metalness: 0.84,
  });
  const gateMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.24,
    metalness: 0.9,
  });

  // Rooftop Parapet Grapple Anchor Clamp + Locking Carabiner
  const anchorGroup = new THREE.Group();
  const clampPlateGeo = new THREE.BoxGeometry(0.14, 0.06, 0.16);
  const clampPlate = new THREE.Mesh(clampPlateGeo, steelMat);
  clampPlate.frustumCulled = false;
  anchorGroup.add(clampPlate);

  const clawGeo = new THREE.BoxGeometry(0.032, 0.13, 0.045);
  const leftClaw = new THREE.Mesh(clawGeo, steelMat);
  leftClaw.position.set(-0.048, -0.055, -0.062);
  leftClaw.rotation.x = 0.22;
  leftClaw.frustumCulled = false;
  anchorGroup.add(leftClaw);

  const rightClaw = new THREE.Mesh(clawGeo, steelMat);
  rightClaw.position.set(0.048, -0.055, -0.062);
  rightClaw.rotation.x = 0.22;
  rightClaw.frustumCulled = false;
  anchorGroup.add(rightClaw);

  const hookGeo = new THREE.TorusGeometry(0.055, 0.014, 8, 16);
  const hookMesh = new THREE.Mesh(hookGeo, carabinerMat);
  hookMesh.position.set(0, -0.052, 0.042);
  hookMesh.rotation.y = Math.PI / 2;
  hookMesh.frustumCulled = false;
  anchorGroup.add(hookMesh);

  const lockSleeveGeo = new THREE.CylinderGeometry(0.019, 0.019, 0.046, 8);
  const lockSleeve = new THREE.Mesh(lockSleeveGeo, gateMat);
  lockSleeve.position.set(0, -0.052, 0.095);
  lockSleeve.frustumCulled = false;
  anchorGroup.add(lockSleeve);

  group.add(anchorGroup);

  // Operator Harness Clip & Tactical Ascender at bottom end
  const harnessGroup = new THREE.Group();
  const ascenderGeo = new THREE.BoxGeometry(0.052, 0.088, 0.044);
  const ascenderMesh = new THREE.Mesh(ascenderGeo, steelMat);
  ascenderMesh.position.set(0, 0.044, 0);
  ascenderMesh.frustumCulled = false;
  harnessGroup.add(ascenderMesh);

  const clipRingGeo = new THREE.TorusGeometry(0.036, 0.01, 8, 14);
  const clipRing = new THREE.Mesh(clipRingGeo, gateMat);
  clipRing.position.set(0, -0.012, 0);
  clipRing.frustumCulled = false;
  harnessGroup.add(clipRing);

  group.add(harnessGroup);

  const update = (
    fromX: number,
    fromY: number,
    fromZ: number,
    toX: number,
    toY: number,
    toZ: number
  ) => {
    _ropeFrom.set(fromX, fromY, fromZ);
    _ropeTo.set(toX, toY, toZ);
    _ropeDir.subVectors(_ropeTo, _ropeFrom);
    const len = _ropeDir.length();
    if (len < 0.08) {
      group.visible = false;
      return;
    }
    _ropeMid.addVectors(_ropeFrom, _ropeTo).multiplyScalar(0.5);
    ropeMesh.position.copy(_ropeMid);
    ropeMesh.scale.set(1, len, 1);
    _ropeDir.divideScalar(len);
    ropeMesh.quaternion.setFromUnitVectors(_ropeUp, _ropeDir);

    if (ropeMap && ropeBump) {
      const repY = Math.max(2, len * 3.8);
      ropeMap.repeat.set(1, repY);
      ropeBump.repeat.set(1, repY);
    }

    // Seat rooftop parapet grapple clamp facing horizontally toward operator
    anchorGroup.position.copy(_ropeTo);
    const horizLen = Math.hypot(_ropeFrom.x - _ropeTo.x, _ropeFrom.z - _ropeTo.z);
    if (horizLen > 0.01) {
      anchorGroup.rotation.set(0, Math.atan2(_ropeFrom.x - _ropeTo.x, _ropeFrom.z - _ropeTo.z), 0);
    }

    // Seat operator harness ascender clip aligned cleanly to taut cable
    harnessGroup.position.copy(_ropeFrom);
    harnessGroup.quaternion.copy(ropeMesh.quaternion);
  };

  const setVisible = (visible: boolean) => {
    group.visible = visible;
  };

  const dispose = () => {
    ropeGeo.dispose();
    ropeMat.dispose();
    ropeMap?.dispose();
    ropeBump?.dispose();
    steelMat.dispose();
    carabinerMat.dispose();
    gateMat.dispose();
    clampPlateGeo.dispose();
    clawGeo.dispose();
    hookGeo.dispose();
    lockSleeveGeo.dispose();
    ascenderGeo.dispose();
    clipRingGeo.dispose();
  };

  return { group, update, setVisible, dispose };
}
