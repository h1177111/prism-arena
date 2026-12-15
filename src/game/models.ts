import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ARENA_HALF_SIZE, type ArenaBox } from '../shared/arena.ts';
import { getMapDefinition, type MapDefinition } from '../shared/maps.ts';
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

const modelCache = new Map<string, Promise<THREE.Group | null>>();
let detailedModelsEnabled = true;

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

export interface ArenaBuildResult {
  root: THREE.Group;
  prismCore: THREE.Group;
  wallMeshes: THREE.Object3D[];
  destructibleMeshes: Map<string, { group: THREE.Group; box: ArenaBox }>;
  dispose: () => void;
}

export function buildArenaScene(
  scene: THREE.Scene,
  maxAnisotropy: number,
  mapDef: MapDefinition = getMapDefinition('annex')
): ArenaBuildResult {
  const root = new THREE.Group();
  root.name = `ArenaMap_${mapDef.id}`;
  scene.add(root);

  const disposables: Array<{ dispose: () => void }> = [];
  const wallMeshes: THREE.Object3D[] = [];
  const destructibleMeshes = new Map<string, { group: THREE.Group; box: ArenaBox }>();
  const coverSlots: Array<{ group: THREE.Group; box: ArenaBox }> = [];
  let disposed = false;

  const floorTex = createArenaFloorTextures(maxAnisotropy);
  const panelTex = createCarbonPanelTexture(maxAnisotropy);
  const softWallTex = createSoftWallTexture(maxAnisotropy);
  disposables.push(floorTex.map, floorTex.bumpMap, panelTex.map, panelTex.bumpMap, softWallTex);

  // Main Arena Ground
  const floorGeo = new THREE.PlaneGeometry(ARENA_HALF_SIZE * 2, ARENA_HALF_SIZE * 2);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: floorTex.map,
    bumpMap: floorTex.bumpMap,
    bumpScale: 0.03,
    roughness: 0.78,
    metalness: 0.12,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);
  disposables.push(floorGeo, floorMat);

  // Interior Building Flooring Contrast Pad (for compound maps)
  if (mapDef.id !== 'labyrinth') {
    const padW = mapDef.id === 'foundry' ? 42.4 : mapDef.id === 'estate' ? 34.4 : 38.4;
    const padD = mapDef.id === 'foundry' ? 36.4 : mapDef.id === 'estate' ? 30.4 : 34.4;
    const intFloorGeo = new THREE.PlaneGeometry(padW, padD);
    const intFloorMat = new THREE.MeshStandardMaterial({
      color: 0x1a2232,
      roughness: 0.56,
      metalness: 0.16,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const intFloor = new THREE.Mesh(intFloorGeo, intFloorMat);
    intFloor.rotation.x = -Math.PI / 2;
    intFloor.position.y = 0.02;
    intFloor.receiveShadow = true;
    root.add(intFloor);
    disposables.push(intFloorGeo, intFloorMat);
  }

  // Team Wing Staging Accent Strips
  const stripeGeo = new THREE.PlaneGeometry(8, 22);
  const cobaltFloorMat = new THREE.MeshStandardMaterial({
    color: 0x0c4a6e,
    emissive: 0x0284c7,
    emissiveIntensity: 0.3,
    roughness: 0.35,
    metalness: 0.4,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const crimsonFloorMat = new THREE.MeshStandardMaterial({
    color: 0x881337,
    emissive: 0xe11d48,
    emissiveIntensity: 0.3,
    roughness: 0.35,
    metalness: 0.4,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const cobaltZone = new THREE.Mesh(stripeGeo, cobaltFloorMat);
  cobaltZone.rotation.x = -Math.PI / 2;
  cobaltZone.position.set(-34, 0.025, 0);
  root.add(cobaltZone);

  const crimsonZone = new THREE.Mesh(stripeGeo, crimsonFloorMat);
  crimsonZone.rotation.x = -Math.PI / 2;
  crimsonZone.position.set(34, 0.025, 0);
  root.add(crimsonZone);
  disposables.push(stripeGeo, cobaltFloorMat, crimsonFloorMat);

  // Shared Architectural Materials
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: panelTex.map,
    bumpMap: panelTex.bumpMap,
    bumpScale: 0.04,
    roughness: 0.66,
    metalness: 0.22,
  });
  const softWallMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: softWallTex,
    roughness: 0.82,
    metalness: 0.08,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x7dd3fc,
    emissive: 0x0284c7,
    emissiveIntensity: 0.14,
    roughness: 0.08,
    metalness: 0.12,
    transparent: true,
    opacity: 0.36,
    transmission: 0.2,
    depthWrite: false,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.45,
    metalness: 0.45,
  });
  const slabMat = new THREE.MeshStandardMaterial({
    color: 0x263246,
    roughness: 0.52,
    metalness: 0.32,
  });
  const trimNeutralMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.72,
    roughness: 0.22,
    metalness: 0.12,
  });
  const trimCobaltMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x06b6d4,
    emissiveIntensity: 0.85,
    roughness: 0.2,
    metalness: 0.1,
  });
  const trimCrimsonMat = new THREE.MeshStandardMaterial({
    color: 0xfb7185,
    emissive: 0xe11d48,
    emissiveIntensity: 0.85,
    roughness: 0.2,
    metalness: 0.1,
  });
  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.78,
    metalness: 0.35,
  });
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xd97706,
    emissiveIntensity: 0.45,
    roughness: 0.35,
    metalness: 0.55,
  });

  disposables.push(
    wallMat,
    softWallMat,
    glassMat,
    deckMat,
    slabMat,
    trimNeutralMat,
    trimCobaltMat,
    trimCrimsonMat,
    plinthMat,
    cableMat
  );

  for (const box of mapDef.boxes) {
    const w = Math.max(0.05, box.maxX - box.minX);
    const h = Math.max(0.05, box.maxY - box.minY);
    const d = Math.max(0.05, box.maxZ - box.minZ);
    const cx = (box.minX + box.maxX) / 2;
    const cy = (box.minY + box.maxY) / 2;
    const cz = (box.minZ + box.maxZ) / 2;

    const group = new THREE.Group();
    group.position.set(cx, cy, cz);

    const bodyGeo = new THREE.BoxGeometry(w, h, d);
    const bodyMat =
      box.kind === 'glass'
        ? glassMat
        : box.kind === 'soft_wall'
          ? softWallMat
          : box.kind === 'floor_slab'
            ? slabMat
            : box.kind === 'platform'
              ? deckMat
              : wallMat;
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.castShadow = box.kind !== 'wall' && box.kind !== 'glass';
    body.receiveShadow = box.kind !== 'glass';
    group.add(body);
    wallMeshes.push(body);
    disposables.push(bodyGeo);

    if (box.kind === 'glass') {
      // Aluminum window frame mullions around glass pane
      const frameH = 0.09;
      const topFrameGeo = new THREE.BoxGeometry(w + 0.08, frameH, d + 0.08);
      const topFrame = new THREE.Mesh(topFrameGeo, plinthMat);
      topFrame.position.y = h / 2 - frameH / 2;
      group.add(topFrame);

      const botFrame = new THREE.Mesh(topFrameGeo, plinthMat);
      botFrame.position.y = -h / 2 + frameH / 2;
      group.add(botFrame);
      disposables.push(topFrameGeo);

      destructibleMeshes.set(box.id, { group, box });
    } else if (box.kind === 'soft_wall') {
      // Tactical breach frame rails top and bottom
      const railGeo = new THREE.BoxGeometry(w + 0.06, 0.14, d + 0.06);
      const topRail = new THREE.Mesh(railGeo, trimNeutralMat);
      topRail.position.y = h / 2 - 0.12;
      group.add(topRail);

      const botRail = new THREE.Mesh(railGeo, plinthMat);
      botRail.position.y = -h / 2 + 0.08;
      group.add(botRail);
      disposables.push(railGeo);

      destructibleMeshes.set(box.id, { group, box });
    } else if (box.kind === 'cover' || box.kind === 'pillar' || box.kind === 'base_arch') {
      const trimMat =
        box.team === 'cobalt'
          ? trimCobaltMat
          : box.team === 'crimson'
            ? trimCrimsonMat
            : trimNeutralMat;

      const stripGeo = new THREE.BoxGeometry(w + 0.08, 0.1, d + 0.08);
      const strip = new THREE.Mesh(stripGeo, trimMat);
      strip.position.y = h / 2 - 0.18;
      group.add(strip);
      disposables.push(stripGeo);

      const plinthGeo = new THREE.BoxGeometry(w + 0.2, 0.22, d + 0.2);
      const plinth = new THREE.Mesh(plinthGeo, plinthMat);
      plinth.position.y = -h / 2 + 0.11;
      group.add(plinth);
      disposables.push(plinthGeo);

      coverSlots.push({ group, box });
    } else if (box.kind === 'platform' || box.kind === 'floor_slab') {
      const edgeGeo = new THREE.BoxGeometry(w + 0.08, 0.08, d + 0.08);
      const edge = new THREE.Mesh(edgeGeo, box.kind === 'platform' ? trimNeutralMat : plinthMat);
      edge.position.y = h / 2 - 0.04;
      group.add(edge);
      disposables.push(edgeGeo);
    } else if (box.kind === 'wall') {
      const trimMat =
        box.team === 'cobalt'
          ? trimCobaltMat
          : box.team === 'crimson'
            ? trimCrimsonMat
            : plinthMat;
      const bandGeo = new THREE.BoxGeometry(
        w > d ? Math.max(0.1, w - 0.2) : w + 0.06,
        0.14,
        d > w ? Math.max(0.1, d - 0.2) : d + 0.06
      );
      const band = new THREE.Mesh(bandGeo, trimMat);
      band.position.y = h / 2 - 0.16;
      group.add(band);

      if (box.minY < 0.2) {
        const baseGeo = new THREE.BoxGeometry(w + 0.08, 0.22, d + 0.08);
        const basePlinth = new THREE.Mesh(baseGeo, plinthMat);
        basePlinth.position.y = -h / 2 + 0.11;
        group.add(basePlinth);
        disposables.push(baseGeo);
      }
      disposables.push(bandGeo);
    }

    root.add(group);
  }

  // Ramps & Interior Staircases
  for (const ramp of mapDef.ramps) {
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
    root.add(mesh);
    disposables.push(geo);

    // Add readable stair tread ribs on full-story staircases
    if (rise > 1.2) {
      const steps = 10;
      const treadGeo =
        ramp.axis === 'x'
          ? new THREE.BoxGeometry(0.14, 0.06, Math.max(0.4, d - 0.3))
          : new THREE.BoxGeometry(Math.max(0.4, w - 0.3), 0.06, 0.14);
      disposables.push(treadGeo);
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const frac = ramp.highEnd === 'max' ? t : 1 - t;
        const sx = ramp.axis === 'x' ? ramp.minX + t * w : (ramp.minX + ramp.maxX) / 2;
        const sz = ramp.axis === 'z' ? ramp.minZ + t * d : (ramp.minZ + ramp.maxZ) / 2;
        const sy = ramp.lowY + frac * rise + 0.03;
        const tread = new THREE.Mesh(treadGeo, trimNeutralMat);
        tread.position.set(sx, sy, sz);
        root.add(tread);
      }
    }
  }

  // Exterior Rappel Anchor Lines & Carabiners
  for (const r of mapDef.rappels) {
    const cableH = Math.max(1.5, r.topY - r.bottomY + 1.8);
    const cableGeo = new THREE.CylinderGeometry(0.032, 0.032, cableH, 8);
    const cable = new THREE.Mesh(cableGeo, cableMat);
    cable.position.set(r.x, r.bottomY + cableH / 2, r.z);
    root.add(cable);

    const padGeo = new THREE.RingGeometry(0.55, 0.72, 20);
    const pad = new THREE.Mesh(padGeo, trimNeutralMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(r.x, r.bottomY + 0.04, r.z);
    root.add(pad);

    const hookGeo = new THREE.BoxGeometry(0.42, 0.18, 0.42);
    const hook = new THREE.Mesh(hookGeo, trimCobaltMat);
    hook.position.set(r.topX, r.topY + 0.12, r.topZ);
    root.add(hook);

    disposables.push(cableGeo, padGeo, hookGeo);
  }

  // Overhead Architectural Beams
  const beamGeo = new THREE.BoxGeometry(84, 0.85, 1.3);
  const beamMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.55,
    metalness: 0.7,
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
  root.add(trussInst);
  disposables.push(beamGeo, beamMat);

  // Central Prism Core Monument (floats at 5.2 in Labyrinth, 10.6 above roof in compound maps)
  const hasCenterDais = mapDef.boxes.some((b) => b.id === 'center-dais');
  const prismCore = new THREE.Group();
  prismCore.position.set(0, hasCenterDais ? 5.2 : 10.6, 0);

  const outerOctGeo = new THREE.OctahedronGeometry(hasCenterDais ? 1.55 : 1.15, 0);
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

  root.add(prismCore);
  disposables.push(outerOctGeo, outerOctMat, ringGeo, ringMat);

  void mountArenaLandmarks(root, prismCore, coverSlots, hasCenterDais, () => disposed);

  return {
    root,
    prismCore,
    wallMeshes,
    destructibleMeshes,
    dispose: () => {
      disposed = true;
      scene.remove(root);
      for (const d of disposables) d.dispose();
    },
  };
}

async function mountArenaLandmarks(
  root: THREE.Group,
  prismCore: THREE.Group,
  coverSlots: Array<{ group: THREE.Group; box: ArenaBox }>,
  hasCenterDais: boolean,
  isDisposed: () => boolean
): Promise<void> {
  const [spire, cover] = await Promise.all([
    hasCenterDais ? loadModel(MODEL_FILES.spire) : Promise.resolve(null),
    loadModel(MODEL_FILES.cover),
  ]);
  if (isDisposed()) return;

  if (spire && hasCenterDais) {
    const base = spire.getObjectByName('SpireBase');
    if (base) {
      const baseInstance = base.clone(true);
      markModelShadows(baseInstance);
      baseInstance.position.set(0, 0.7, 0);
      root.add(baseInstance);
    }

    const crystal = spire.getObjectByName('SpireCrystal');
    if (crystal) {
      const crystalInstance = crystal.clone(true);
      markModelShadows(crystalInstance);
      crystalInstance.position.set(0, 1.6, 0);
      for (const child of [...prismCore.children]) prismCore.remove(child);
      prismCore.add(crystalInstance);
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

  const fallbackBody = new THREE.Group();
  fallbackBody.name = 'ProceduralBody';
  root.add(fallbackBody);

  const legGeo = new THREE.BoxGeometry(0.22, 0.72, 0.24);
  const legL = new THREE.Mesh(legGeo, armorMat);
  legL.position.set(-0.18, 0.36, 0);
  legL.castShadow = true;
  fallbackBody.add(legL);

  const legR = new THREE.Mesh(legGeo, armorMat);
  legR.position.set(0.18, 0.36, 0);
  legR.castShadow = true;
  fallbackBody.add(legR);

  const torso = new THREE.Group();
  torso.position.set(0, 1.12, 0);
  fallbackBody.add(torso);

  const chestWidth = archetype === 'bastion' ? 0.68 : 0.56;
  const chestGeo = new THREE.BoxGeometry(chestWidth, 0.62, 0.34);
  const chest = new THREE.Mesh(chestGeo, armorMat);
  chest.castShadow = true;
  torso.add(chest);

  const sensorGeo = new THREE.BoxGeometry(0.36, 0.26, 0.38);
  const sensor = new THREE.Mesh(sensorGeo, opticMat);
  sensor.position.set(0, 0.05, 0);
  torso.add(sensor);

  const pauldronSize = archetype === 'bastion' ? 0.28 : archetype === 'marksman' ? 0.18 : 0.21;
  const pauldronGeo = new THREE.BoxGeometry(pauldronSize, 0.22, 0.36);
  const pLeft = new THREE.Mesh(pauldronGeo, trimMat);
  pLeft.position.set(-chestWidth / 2 - pauldronSize * 0.4, 0.22, 0);
  torso.add(pLeft);

  const pRight = new THREE.Mesh(pauldronGeo, trimMat);
  pRight.position.set(chestWidth / 2 + pauldronSize * 0.4, 0.22, 0);
  torso.add(pRight);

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

  const barrelLen = archetype === 'marksman' ? 1.05 : archetype === 'bastion' ? 0.65 : 0.75;
  const gunBodyGeo = new THREE.BoxGeometry(0.11, 0.16, barrelLen);
  const gunBody = new THREE.Mesh(gunBodyGeo, trimMat);
  gunBody.position.set(chestWidth / 2 + 0.12, 0.04, -barrelLen * 0.42);
  torso.add(gunBody);

  const gunRailGeo = new THREE.BoxGeometry(0.05, 0.05, barrelLen * 0.85);
  const gunRail = new THREE.Mesh(gunRailGeo, opticMat);
  gunRail.position.set(chestWidth / 2 + 0.12, 0.12, -barrelLen * 0.44);
  torso.add(gunRail);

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

  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.13, 0.56), chassisMat);
  receiver.position.set(0, 0, -0.15);
  root.add(receiver);

  const upperRailL = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.04, 0.58), shroudMat);
  upperRailL.position.set(-0.035, 0.075, -0.22);
  root.add(upperRailL);

  const upperRailR = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.04, 0.58), shroudMat);
  upperRailR.position.set(0.035, 0.075, -0.22);
  root.add(upperRailR);

  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.42, 10), coreMat);
  core.rotation.x = Math.PI / 2;
  core.position.set(0, 0.065, -0.22);
  root.add(core);

  const sightFrame = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.006, 8, 18), shroudMat);
  sightFrame.position.set(0, 0.125, -0.06);
  root.add(sightFrame);

  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.042, 0.12, 8), shroudMat);
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(0, 0.035, -0.5);
  root.add(muzzle);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.04, -0.58);
  root.add(muzzlePoint);

  root.position.set(0.28, -0.24, -0.45);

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

  const glbMuzzle = instance.getObjectByName('MuzzlePoint');
  if (glbMuzzle) vm.muzzlePoint.position.copy(glbMuzzle.position);

  vm.root.add(instance);
  vm.root.remove(fallbackBody);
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

  return group;
}

export interface TacticalWorldVisuals {
  root: THREE.Group;
  prepBarrierWest: THREE.Mesh;
  prepBarrierEast: THREE.Mesh;
  plantedCharge: THREE.Group;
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

  for (const site of mapDef.objectiveSites) {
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
    const baseY = site.y + 2.6;
    beacon.position.set(site.x, baseY, site.z);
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

  if (kind === 'breach_charge') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.24, 0.42), metalMat);
    body.position.y = 0.12;
    group.add(body);

    const flashMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), flashMat);
    beacon.position.y = 0.3;
    beacon.name = 'pulseNode';
    group.add(beacon);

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
