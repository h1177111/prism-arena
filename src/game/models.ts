import * as THREE from 'three';
import { ARENA_BOXES, ARENA_HALF_SIZE, ARENA_RAMPS } from '../shared/arena.ts';
import type { BotArchetype, PickupKind, TeamId } from '../shared/types.ts';

export const TEAM_COLORS: Record<TeamId, { hex: number; css: string; emissive: number }> = {
  cobalt: { hex: 0x0ea5e9, css: '#22d3ee', emissive: 0x06b6d4 },
  crimson: { hex: 0xe11d48, css: '#fb7185', emissive: 0xf43f5e },
};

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
  ring1.rotation.x = Math.PI / 3;
  prismCore.add(ring1);

  const ring2 = new THREE.Mesh(ringGeo, trimCrimsonMat);
  ring2.rotation.y = Math.PI / 3;
  prismCore.add(ring2);

  scene.add(prismCore);
  disposables.push(outerOctGeo, outerOctMat, ringGeo, ringMat);

  return {
    prismCore,
    wallMeshes,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

export interface CombatantRig {
  root: THREE.Group;
  legL: THREE.Mesh;
  legR: THREE.Mesh;
  torso: THREE.Group;
  windupOrb: THREE.Mesh;
  hitFlashMaterials: THREE.MeshStandardMaterial[];
  shieldRing: THREE.Mesh;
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

  // Legs (articulated around hip height y=0.72)
  const legGeo = new THREE.BoxGeometry(0.22, 0.72, 0.24);
  const legL = new THREE.Mesh(legGeo, armorMat);
  legL.position.set(-0.18, 0.36, 0);
  legL.castShadow = true;
  root.add(legL);

  const legR = new THREE.Mesh(legGeo, armorMat);
  legR.position.set(0.18, 0.36, 0);
  legR.castShadow = true;
  root.add(legR);

  // Torso Assembly
  const torso = new THREE.Group();
  torso.position.set(0, 1.12, 0);
  root.add(torso);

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
  windupOrb.position.set(chestWidth / 2 + 0.12, 0.06, -barrelLen - 0.05);
  windupOrb.visible = false;
  torso.add(windupOrb);

  return {
    root,
    legL,
    legR,
    torso,
    windupOrb,
    hitFlashMaterials,
    shieldRing,
  };
}

export interface BlasterViewModel {
  root: THREE.Group;
  muzzlePoint: THREE.Object3D;
  coreMat: THREE.MeshStandardMaterial;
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

  return { root, muzzlePoint, coreMat };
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
