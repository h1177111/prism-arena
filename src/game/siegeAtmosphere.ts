import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ArenaBox, MapDefinition } from '../shared/maps.ts';
import type { MapId } from '../shared/types.ts';

export interface MapAtmosphereTheme {
  id: MapId;
  isSiegeCompound: boolean;
  skyHex: number;
  fogHex: number;
  fogDensity: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  sunHex: number;
  sunIntensity: number;
  sunPos: [number, number, number];
  interiorLightHex: number;
  interiorLightIntensity: number;
  environmentIntensity: number;
  exposure: number;
  // Architectural surface tints
  exteriorGroundTint: number;
  interiorFloorTint: number;
  exteriorWallTint: number;
  interiorWallTint: number;
  slabTint: number;
  deckTint: number;
  trimTint: number;
  roofTint: number;
  parapetTint: number;
  hasHardwood2F: boolean;
  hasHardwood1F: boolean;
  buildingBounds: { minX: number; maxX: number; minZ: number; maxZ: number; roofY: number };
}

export const RANGE_ATMOSPHERE = {
  skyHex: 0x0b1220,
  fogHex: 0x0b1220,
  fogDensity: 0.0085,
  hemiSkyHex: 0xc7e0ff,
  hemiGroundHex: 0x1e293b,
  hemiIntensity: 1.24,
  sunHex: 0xffe9cf,
  sunIntensity: 1.45,
  sunPos: [16, 28, 12] as [number, number, number],
  interiorLightHex: 0xf59e0b,
  interiorLightIntensity: 26,
  environmentIntensity: 0.5,
  exposure: 1.12,
};

export const MAP_THEMES: Record<MapId, MapAtmosphereTheme> = {
  // Consulate / Bank crisp European overcast daylight compound (cool exterior vs warm-ivory interior)
  annex: {
    id: 'annex',
    isSiegeCompound: true,
    skyHex: 0x82a0bf,
    fogHex: 0x94aec8,
    fogDensity: 0.0042,
    hemiSkyHex: 0xd8eafc,
    hemiGroundHex: 0x475569,
    hemiIntensity: 1.34,
    sunHex: 0xfff3de,
    sunIntensity: 1.95,
    sunPos: [30, 44, 24],
    interiorLightHex: 0xfff4e0,
    interiorLightIntensity: 46,
    environmentIntensity: 0.62,
    exposure: 1.08,
    exteriorGroundTint: 0x525a64,
    interiorFloorTint: 0xd4d0c7,
    exteriorWallTint: 0xd9d5cc,
    interiorWallTint: 0xe6e1d6,
    slabTint: 0xc8c3b8,
    deckTint: 0x707882,
    trimTint: 0x3b4452,
    roofTint: 0x525861,
    parapetTint: 0xbcb6aa,
    hasHardwood2F: true,
    hasHardwood1F: false,
    buildingBounds: { minX: -20, maxX: 20, minZ: -18, maxZ: 18, roofY: 7.2 },
  },

  // Clubhouse / Kanal moody industrial dusk compound (cool dusk exterior vs warm sodium-amber interior)
  foundry: {
    id: 'foundry',
    isSiegeCompound: true,
    skyHex: 0x26354a,
    fogHex: 0x2e3d52,
    fogDensity: 0.0052,
    hemiSkyHex: 0x94b8e2,
    hemiGroundHex: 0x2c2a29,
    hemiIntensity: 1.16,
    sunHex: 0xffc994,
    sunIntensity: 1.78,
    sunPos: [-34, 26, 26],
    interiorLightHex: 0xffcc75,
    interiorLightIntensity: 54,
    environmentIntensity: 0.56,
    exposure: 1.12,
    exteriorGroundTint: 0x45494e,
    interiorFloorTint: 0x8f9499,
    exteriorWallTint: 0x8a8f96,
    interiorWallTint: 0xb2b6ba,
    slabTint: 0x777d85,
    deckTint: 0x5d6570,
    trimTint: 0x353b42,
    roofTint: 0x3f464f,
    parapetTint: 0x626973,
    hasHardwood2F: false,
    hasHardwood1F: false,
    buildingBounds: { minX: -22, maxX: 22, minZ: -19, maxZ: 19, roofY: 7.0 },
  },

  // Villa / Chalet / Kafe warm golden Mediterranean afternoon manor (crisp azure sky vs warm candle-cream interior)
  estate: {
    id: 'estate',
    isSiegeCompound: true,
    skyHex: 0x9cb9d6,
    fogHex: 0xc2b9a5,
    fogDensity: 0.0044,
    hemiSkyHex: 0xfef3dc,
    hemiGroundHex: 0x5c5349,
    hemiIntensity: 1.32,
    sunHex: 0xffdfab,
    sunIntensity: 2.02,
    sunPos: [32, 34, 26],
    interiorLightHex: 0xffe6c2,
    interiorLightIntensity: 46,
    environmentIntensity: 0.62,
    exposure: 1.07,
    exteriorGroundTint: 0x7a7368,
    interiorFloorTint: 0xcfbda3,
    exteriorWallTint: 0xe3d6bf,
    interiorWallTint: 0xede2cf,
    slabTint: 0xcabaa1,
    deckTint: 0x6e5946,
    trimTint: 0x4a3b2e,
    roofTint: 0x7c3f2e,
    parapetTint: 0xd9cbb3,
    hasHardwood2F: true,
    hasHardwood1F: true,
    buildingBounds: { minX: -18, maxX: 18, minZ: -16, maxZ: 16, roofY: 7.0 },
  },

  // Stadium Bravo tactical training facility (keeps arena core + trusses, crisp cool-vs-amber contrast)
  labyrinth: {
    id: 'labyrinth',
    isSiegeCompound: false,
    skyHex: 0x132033,
    fogHex: 0x18263b,
    fogDensity: 0.0054,
    hemiSkyHex: 0xc6e0ff,
    hemiGroundHex: 0x1e293b,
    hemiIntensity: 1.26,
    sunHex: 0xffe9cf,
    sunIntensity: 1.68,
    sunPos: [24, 38, 18],
    interiorLightHex: 0xfbbf24,
    interiorLightIntensity: 40,
    environmentIntensity: 0.56,
    exposure: 1.14,
    exteriorGroundTint: 0xffffff,
    interiorFloorTint: 0xb8c5d6,
    exteriorWallTint: 0xffffff,
    interiorWallTint: 0xe6edf6,
    slabTint: 0xc2cfe0,
    deckTint: 0xd0dce9,
    trimTint: 0xf59e0b,
    roofTint: 0x334155,
    parapetTint: 0x64748b,
    hasHardwood2F: false,
    hasHardwood1F: false,
    buildingBounds: { minX: -15.5, maxX: 15.5, minZ: -14.5, maxZ: 14.5, roofY: 7.0 },
  },

  // Vanguard Harbor — coastal maritime overcast twilight vault (cool ocean slate vs bright vault interior)
  harbor: {
    id: 'harbor',
    isSiegeCompound: true,
    skyHex: 0x43627d,
    fogHex: 0x547591,
    fogDensity: 0.0045,
    hemiSkyHex: 0xc5e1f7,
    hemiGroundHex: 0x2a3b4c,
    hemiIntensity: 1.26,
    sunHex: 0xffe4bd,
    sunIntensity: 1.88,
    sunPos: [-32, 34, 24],
    interiorLightHex: 0xe6f4ff,
    interiorLightIntensity: 50,
    environmentIntensity: 0.6,
    exposure: 1.09,
    exteriorGroundTint: 0x4a5562,
    interiorFloorTint: 0xa2b0bd,
    exteriorWallTint: 0xb7c4cf,
    interiorWallTint: 0xd3dde6,
    slabTint: 0x9aa8b6,
    deckTint: 0x4f6173,
    trimTint: 0x1e3a5f,
    roofTint: 0x3b4d5e,
    parapetTint: 0x8ea0b0,
    hasHardwood2F: false,
    hasHardwood1F: false,
    buildingBounds: { minX: -20, maxX: 20, minZ: -17, maxZ: 17, roofY: 7.2 },
  },

  // Solstice Observatory — crisp high-altitude alpine sunrise chalet (cool alpine snow vs warm hearth interior)
  observatory: {
    id: 'observatory',
    isSiegeCompound: true,
    skyHex: 0x576b99,
    fogHex: 0x7284b0,
    fogDensity: 0.0042,
    hemiSkyHex: 0xe4dfff,
    hemiGroundHex: 0x474a59,
    hemiIntensity: 1.3,
    sunHex: 0xffd5b0,
    sunIntensity: 1.95,
    sunPos: [30, 32, -26],
    interiorLightHex: 0xffe8c8,
    interiorLightIntensity: 48,
    environmentIntensity: 0.6,
    exposure: 1.08,
    exteriorGroundTint: 0xcbd5e1,
    interiorFloorTint: 0xc8b298,
    exteriorWallTint: 0xd8dce3,
    interiorWallTint: 0xe8dfd1,
    slabTint: 0xb9aa96,
    deckTint: 0x5c4f44,
    trimTint: 0x3d354b,
    roofTint: 0x434a5e,
    parapetTint: 0xc7cdd9,
    hasHardwood2F: true,
    hasHardwood1F: true,
    buildingBounds: { minX: -19, maxX: 19, minZ: -17, maxZ: 17, roofY: 7.2 },
  },
};

export function isSiegeCompoundMap(mapId: MapId): boolean {
  return MAP_THEMES[mapId].isSiegeCompound;
}

/**
 * Exterior compound windows become iconic R6 Siege wooden Yellow-X barricades.
 * Interior observation glass (like Foundry 2F Overlook) & Labyrinth panels stay tinted glass.
 */
export function isExteriorWindowBox(mapId: MapId, box: ArenaBox): boolean {
  if (box.kind !== 'glass') return false;
  if (!isSiegeCompoundMap(mapId)) return false;
  if (box.id.includes('-obs')) return false;
  return true;
}

export interface CompassHeading {
  cardinal: string;
  degrees: number;
}

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export function formatCompassHeading(yaw: number): CompassHeading {
  const rawDeg = ((-yaw * 180) / Math.PI) % 360;
  const normalized = ((rawDeg + 360) % 360);
  const degrees = Math.round(normalized) % 360;
  const sector = Math.round(normalized / 45) % 8;
  return {
    cardinal: CARDINALS[sector],
    degrees,
  };
}

export interface RoomCalloutInfo {
  floor: 'EXT' | '1F' | '2F';
  room: string;
}

export function resolveRoomCallout(
  mapDef: MapDefinition,
  x: number,
  y: number,
  z: number
): RoomCalloutInfo {
  const theme = MAP_THEMES[mapDef.id];
  const b = theme.buildingBounds;
  const isInsideFootprint =
    !theme.isSiegeCompound || (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ);

  if (!isInsideFootprint) {
    if (x < b.minX) {
      if (z < -12) return { floor: 'EXT', room: 'NW APPROACH' };
      if (z > 12) return { floor: 'EXT', room: 'SW APPROACH' };
      if (mapDef.id === 'harbor') return { floor: 'EXT', room: 'WEST PIER' };
      if (mapDef.id === 'observatory') return { floor: 'EXT', room: 'WEST RIDGE' };
      return { floor: 'EXT', room: mapDef.id === 'estate' ? 'WEST VERANDA' : 'WEST COURTYARD' };
    }
    if (x > b.maxX) {
      if (z < -12) return { floor: 'EXT', room: 'NE APPROACH' };
      if (z > 12) return { floor: 'EXT', room: 'SE APPROACH' };
      if (mapDef.id === 'harbor') return { floor: 'EXT', room: 'EAST DOCK' };
      if (mapDef.id === 'observatory') return { floor: 'EXT', room: 'EAST TERRACE' };
      return { floor: 'EXT', room: mapDef.id === 'estate' ? 'EAST GARDEN' : 'EAST COURTYARD' };
    }
    if (mapDef.id === 'harbor') {
      return { floor: 'EXT', room: z < 0 ? 'NORTH SEAWALL' : 'SOUTH QUAY' };
    }
    if (mapDef.id === 'observatory') {
      return { floor: 'EXT', room: z < 0 ? 'NORTH SUMMIT' : 'SOUTH TRAIL' };
    }
    return { floor: 'EXT', room: z < 0 ? 'NORTH STREET' : 'SOUTH PLAZA' };
  }

  const floor: '1F' | '2F' = y >= 2.2 ? '2F' : '1F';
  if (mapDef.roomVolumes) {
    for (const rv of mapDef.roomVolumes) {
      if (
        rv.floor === floor &&
        x >= rv.minX &&
        x <= rv.maxX &&
        z >= rv.minZ &&
        z <= rv.maxZ
      ) {
        return { floor, room: rv.label };
      }
    }
  }
  let bestLabel = floor === '2F' ? 'UPPER LEVEL' : 'MAIN FLOOR';
  let bestDistSq = Infinity;
  for (const r of mapDef.rooms) {
    if (r.floor !== floor) continue;
    const dx = x - r.x;
    const dz = z - r.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestLabel = r.label;
    }
  }
  return { floor, room: bestLabel };
}

// ============================================================================
// PROCEDURAL RAINBOW SIX SIEGE ARCHITECTURAL TEXTURES
// ============================================================================

/** Iconic R6 Siege destructible window barricade: weathered horizontal timber planks + bright yellow tactical X */
export function createSiegeBarricadeTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const bCtx = bump.getContext('2d')!;

  ctx.fillStyle = '#3b2919';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#404040';
  bCtx.fillRect(0, 0, size, size);

  // Horizontal overlapping wood slats (8 slats)
  const slats = 8;
  const slatH = size / slats;
  const woodPalette = ['#9a6c3c', '#8e6235', '#a67543', '#84592f', '#9c6e3d'];
  for (let i = 0; i < slats; i++) {
    const y = i * slatH;
    ctx.fillStyle = woodPalette[i % woodPalette.length];
    ctx.fillRect(4, y + 3, size - 8, slatH - 6);

    // Subtle wood grain lines
    ctx.strokeStyle = 'rgba(56, 34, 15, 0.28)';
    ctx.lineWidth = 2;
    for (let g = 1; g <= 4; g++) {
      const gy = y + (slatH / 5) * g;
      ctx.beginPath();
      ctx.moveTo(6, gy);
      ctx.lineTo(size - 6, gy + ((i + g) % 2 === 0 ? 3 : -3));
      ctx.stroke();
    }

    // Dark plank seam shadow
    ctx.fillStyle = '#24180d';
    ctx.fillRect(0, y, size, 5);
    ctx.fillRect(0, y + slatH - 3, size, 3);

    // Bump relief for slat + gap
    bCtx.fillStyle = '#c8c8c8';
    bCtx.fillRect(4, y + 4, size - 8, slatH - 8);
    bCtx.fillStyle = '#181818';
    bCtx.fillRect(0, y, size, 5);
  }

  // Left & Right vertical steel strap rails
  ctx.fillStyle = '#262b33';
  ctx.fillRect(0, 0, 22, size);
  ctx.fillRect(size - 22, 0, 22, size);

  // Iconic R6 Siege Yellow-X barricade tape across the wood slats
  ctx.save();
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 46;
  ctx.lineCap = 'square';
  ctx.beginPath();
  ctx.moveTo(56, 56);
  ctx.lineTo(size - 56, size - 56);
  ctx.moveTo(size - 56, 56);
  ctx.lineTo(56, size - 56);
  ctx.stroke();

  // Inner dark wear trim on the yellow X for high contrast
  ctx.strokeStyle = 'rgba(30, 24, 12, 0.45)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(56, 56);
  ctx.lineTo(size - 56, size - 56);
  ctx.moveTo(size - 56, 56);
  ctx.lineTo(56, size - 56);
  ctx.stroke();
  ctx.restore();

  // Center tactical stencil block
  ctx.fillStyle = '#1f1b16';
  ctx.fillRect(size / 2 - 42, size / 2 - 18, 84, 36);
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 3;
  ctx.strokeRect(size / 2 - 42, size / 2 - 18, 84, 36);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bump);
  bumpMap.anisotropy = maxAnisotropy;

  return { map, bumpMap };
}

/** Authentic R6 Siege destructible soft wall: gypsum drywall + exposed wooden 2x4 framing studs & cross-bracing */
export function createSiegeDrywallTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const bCtx = bump.getContext('2d')!;

  // Matte weathered gypsum / plywood base
  ctx.fillStyle = '#8b7b66';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Subtle horizontal drywall plaster joints & texture bands
  ctx.fillStyle = '#978772';
  ctx.fillRect(0, 20, size, 150);
  ctx.fillRect(0, 190, size, 145);
  ctx.fillRect(0, 355, size, 138);

  // Exposed timber 2x4 vertical framing studs (signature Siege breachable wall read!)
  const studPositions = [26, 152, 278, 404];
  for (const sx of studPositions) {
    ctx.fillStyle = '#5c4128';
    ctx.fillRect(sx, 0, 28, size);
    ctx.fillStyle = '#6f5032';
    ctx.fillRect(sx + 4, 0, 18, size);
    ctx.fillStyle = '#382515';
    ctx.fillRect(sx, 0, 3, size);
    ctx.fillRect(sx + 25, 0, 3, size);

    // Nail heads along studs
    ctx.fillStyle = '#27272a';
    for (let ny = 36; ny < size; ny += 88) {
      ctx.beginPath();
      ctx.arc(sx + 14, ny, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    bCtx.fillStyle = '#e5e5e5';
    bCtx.fillRect(sx + 2, 0, 24, size);
  }

  // Horizontal mid fire-block timber rail & top/bottom sole plates
  for (const ry of [0, 242, size - 22]) {
    ctx.fillStyle = '#4e3621';
    ctx.fillRect(0, ry, size, 22);
    bCtx.fillStyle = '#d4d4d4';
    bCtx.fillRect(0, ry, size, 22);
  }

  // Diagonal timber cross-bracing silhouette between studs for crisp breachable-wall readability
  ctx.save();
  ctx.strokeStyle = 'rgba(78, 54, 33, 0.42)';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(40, 24);
  ctx.lineTo(166, 240);
  ctx.moveTo(292, 240);
  ctx.lineTo(418, 24);
  ctx.moveTo(166, 266);
  ctx.lineTo(292, size - 24);
  ctx.stroke();
  ctx.restore();

  // Crisp perimeter framing trim & dual amber-chalk contractor breach bands (grounded visual affordance)
  ctx.strokeStyle = '#2b1d11';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, size - 6, size - 6);
  ctx.fillStyle = 'rgba(229, 168, 46, 0.84)';
  ctx.fillRect(0, 246, size, 12);
  ctx.fillStyle = 'rgba(30, 22, 14, 0.65)';
  ctx.fillRect(0, 244, size, 2);
  ctx.fillRect(0, 258, size, 2);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bump);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAnisotropy;

  return { map, bumpMap };
}

/** Weathered outdoor asphalt courtyard with aggregate grit & subtle expansion joints */
export function createAsphaltCourtyardTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#3a4048';
  ctx.fillRect(0, 0, size, size);

  // Deterministic pseudo-random asphalt aggregate speckles
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = Math.floor(46 + rand() * 38);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle asphalt expansion tar seams
  ctx.strokeStyle = 'rgba(24, 27, 32, 0.55)';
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
  map.repeat.set(16, 16);
  map.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(canvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(16, 16);
  bumpMap.anisotropy = maxAnisotropy;

  return { map, bumpMap };
}

/** Warm oak hardwood flooring planks for Annex 2F Executive & Estate Manor rooms */
export function createHardwoodFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const rows = 8;
  const rowH = size / rows;
  const tones = ['#8b5e34', '#7e532d', '#98693c', '#744b27', '#8f6237'];
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const offset = (r % 2) * 128;
    for (let c = -1; c < 3; c++) {
      const x = c * 256 + offset;
      ctx.fillStyle = tones[(r * 3 + c + 5) % tones.length];
      ctx.fillRect(x, y, 254, rowH - 2);
      ctx.strokeStyle = 'rgba(42, 24, 10, 0.25)';
      ctx.lineWidth = 1.5;
      for (let g = 1; g < 4; g++) {
        ctx.beginPath();
        ctx.moveTo(x + 4, y + (rowH / 4) * g);
        ctx.lineTo(x + 250, y + (rowH / 4) * g);
        ctx.stroke();
      }
      ctx.strokeStyle = '#3b2412';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, 256, rowH);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 5);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** Stenciled R6 Siege Bomb Site floor/wall placard ("A" or "B") */
export function createSiteStencilTexture(code: 'A' | 'B', maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);

  // Subtle tactical dark backing
  ctx.fillStyle = 'rgba(15, 20, 28, 0.72)';
  ctx.fillRect(16, 16, size - 32, size - 32);

  // Yellow/Amber hazard border
  const accent = code === 'A' ? '#eab308' : '#f59e0b';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 12;
  ctx.strokeRect(22, 22, size - 44, size - 44);

  // Bold stenciled site letter
  ctx.fillStyle = accent;
  ctx.font = '900 132px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code, size / 2, size / 2 - 8);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 22px monospace';
  ctx.fillText(`SITE ${code}`, size / 2, size - 42);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

// ============================================================================
// MERGED LOW-DRAW-CALL RAINBOW SIX SIEGE ARCHITECTURAL DRESSING
// ============================================================================

interface BoxBuckets {
  roof: THREE.BufferGeometry[];
  parapet: THREE.BufferGeometry[];
  darkSteel: THREE.BufferGeometry[];
  concreteProp: THREE.BufferGeometry[];
  woodFurniture: THREE.BufferGeometry[];
  vehicleBody: THREE.BufferGeometry[];
  vehicleGlass: THREE.BufferGeometry[];
  accentRed: THREE.BufferGeometry[];
  accentYellow: THREE.BufferGeometry[];
  accentNavy: THREE.BufferGeometry[];
  accentGreen: THREE.BufferGeometry[];
  whitePaint: THREE.BufferGeometry[];
  monitorGlow: THREE.BufferGeometry[];
  bombYellow: THREE.BufferGeometry[];
}

function addBox(
  bucket: THREE.BufferGeometry[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rotY = 0
): void {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (rotY !== 0) geo.rotateY(rotY);
  geo.translate(x, y, z);
  bucket.push(geo);
}

/** Adds a multi-part parked tactical SWAT SUV/Van safely in exterior courtyards */
function addParkedVehicle(
  buckets: BoxBuckets,
  x: number,
  z: number,
  rotY: number
): void {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const place = (
    bucket: THREE.BufferGeometry[],
    lx: number,
    ly: number,
    lz: number,
    w: number,
    h: number,
    d: number
  ) => {
    const wx = x + lx * cos + lz * sin;
    const wz = z - lx * sin + lz * cos;
    addBox(bucket, w, h, d, wx, ly, wz, rotY);
  };

  // Lower chassis body
  place(buckets.vehicleBody, 0, 0.72, 0, 2.05, 0.82, 4.65);
  // Upper cabin
  place(buckets.vehicleBody, 0, 1.44, -0.22, 1.92, 0.68, 2.65);
  // Tinted windshield + side windows
  place(buckets.vehicleGlass, 0, 1.42, 1.09, 1.76, 0.48, 0.12);
  place(buckets.vehicleGlass, 0, 1.42, -1.52, 1.74, 0.44, 0.12);
  place(buckets.vehicleGlass, -0.95, 1.42, -0.22, 0.08, 0.44, 2.3);
  place(buckets.vehicleGlass, 0.95, 1.42, -0.22, 0.08, 0.44, 2.3);
  // Front & rear steel bumpers + roof rack
  place(buckets.darkSteel, 0, 0.44, 2.36, 2.08, 0.24, 0.18);
  place(buckets.darkSteel, 0, 0.44, -2.36, 2.08, 0.24, 0.18);
  place(buckets.darkSteel, 0, 1.82, -0.22, 1.56, 0.08, 2.1);
  // 4 chunky off-road tires
  for (const wx of [-0.96, 0.96]) {
    for (const wz of [-1.42, 1.42]) {
      place(buckets.darkSteel, wx, 0.36, wz, 0.34, 0.72, 0.72);
    }
  }
  // Tactical amber/white headlights
  place(buckets.monitorGlow, -0.68, 0.74, 2.34, 0.34, 0.16, 0.06);
  place(buckets.monitorGlow, 0.68, 0.74, 2.34, 0.34, 0.16, 0.06);
}

/** Adds an office desk + glowing dual workstation monitors flush against walls */
function addWorkstationDesk(
  buckets: BoxBuckets,
  x: number,
  y: number,
  z: number,
  rotY: number
): void {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const place = (
    bucket: THREE.BufferGeometry[],
    lx: number,
    ly: number,
    lz: number,
    w: number,
    h: number,
    d: number
  ) => {
    const wx = x + lx * cos + lz * sin;
    const wz = z - lx * sin + lz * cos;
    addBox(bucket, w, h, d, wx, y + ly, wz, rotY);
  };
  // Tabletop
  place(buckets.woodFurniture, 0, 0.76, 0, 1.8, 0.07, 0.82);
  // Side pedestal cabinets
  place(buckets.darkSteel, -0.72, 0.38, 0, 0.34, 0.74, 0.74);
  place(buckets.darkSteel, 0.72, 0.38, 0, 0.34, 0.74, 0.74);
  // Dual monitor stands + screens
  place(buckets.darkSteel, -0.34, 1.06, -0.22, 0.56, 0.36, 0.06);
  place(buckets.darkSteel, 0.34, 1.06, -0.22, 0.56, 0.36, 0.06);
  place(buckets.monitorGlow, -0.34, 1.06, -0.18, 0.48, 0.28, 0.02);
  place(buckets.monitorGlow, 0.34, 1.06, -0.18, 0.48, 0.28, 0.02);
}

/** Adds a tall metal archive shelving unit or steel locker bank flush against a wall */
function addLockerBank(
  buckets: BoxBuckets,
  x: number,
  y: number,
  z: number,
  width: number,
  rotY: number,
  isWood = false
): void {
  const bucket = isWood ? buckets.woodFurniture : buckets.darkSteel;
  addBox(bucket, width, 2.05, 0.52, x, y + 1.03, z, rotY);
  // Top cornice cap
  addBox(buckets.concreteProp, width + 0.06, 0.08, 0.56, x, y + 2.08, z, rotY);
}

/** Adds a grounded Siege Bomb / Bio-Container dual-canister prop near a Bomb Site corner */
function addBombChassisProp(
  buckets: BoxBuckets,
  x: number,
  y: number,
  z: number,
  rotY = 0
): void {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const place = (
    bucket: THREE.BufferGeometry[],
    lx: number,
    ly: number,
    lz: number,
    w: number,
    h: number,
    d: number
  ) => {
    const wx = x + lx * cos + lz * sin;
    const wz = z - lx * sin + lz * cos;
    addBox(bucket, w, h, d, wx, y + ly, wz, rotY);
  };
  // Armored base skid
  place(buckets.darkSteel, 0, 0.12, 0, 1.15, 0.24, 0.72);
  // Twin armored chemical canisters (yellow-black R6 Siege bomb silhouette!)
  place(buckets.bombYellow, -0.28, 0.78, 0, 0.42, 1.08, 0.44);
  place(buckets.bombYellow, 0.28, 0.78, 0, 0.42, 1.08, 0.44);
  // Top manifold bridge + timer console
  place(buckets.darkSteel, 0, 1.38, 0, 1.06, 0.18, 0.48);
  place(buckets.monitorGlow, 0, 1.14, 0.25, 0.34, 0.16, 0.04);
}

/** Adds a tubular safety railing run (top bar + mid bar + vertical stanchions) */
function addRailingSegment(
  buckets: BoxBuckets,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  height = 0.98,
  useWood = false
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dz = z2 - z1;
  const horizLen = Math.hypot(dx, dz);
  if (horizLen < 0.2) return;
  const totalLen = Math.hypot(horizLen, dy);
  const yaw = Math.atan2(dx, dz);
  const pitch = Math.atan2(dy, horizLen);
  const bucket = useWood ? buckets.woodFurniture : buckets.darkSteel;

  // Top & mid rail bars (properly sloped if on stairs!)
  for (const hOff of [height, height * 0.52]) {
    const barGeo = new THREE.BoxGeometry(0.06, 0.06, totalLen);
    barGeo.rotateX(-pitch);
    barGeo.rotateY(yaw);
    barGeo.translate((x1 + x2) / 2, (y1 + y2) / 2 + hOff, (z1 + z2) / 2);
    bucket.push(barGeo);
  }

  // Vertical posts every ~1.8m
  const posts = Math.max(2, Math.ceil(horizLen / 1.8) + 1);
  for (let i = 0; i < posts; i++) {
    const t = i / (posts - 1);
    const px = x1 + dx * t;
    const py = y1 + dy * t;
    const pz = z1 + dz * t;
    addBox(bucket, 0.055, height, 0.055, px, py + height / 2, pz);
  }
}

/** Adds a clean architectural door jamb & header frame around an exterior/interior doorway */
function addDoorFrame(
  buckets: BoxBuckets,
  cx: number,
  cy: number,
  cz: number,
  width: number,
  height: number,
  axis: 'x' | 'z',
  depth = 0.92
): void {
  const jamb = 0.14;
  if (axis === 'z') {
    // Door opens along Z (wall runs along X)
    addBox(buckets.darkSteel, jamb, height, depth, cx - width / 2, cy + height / 2, cz);
    addBox(buckets.darkSteel, jamb, height, depth, cx + width / 2, cy + height / 2, cz);
    addBox(buckets.darkSteel, width + jamb, 0.18, depth, cx, cy + height - 0.09, cz);
  } else {
    // Door opens along X (wall runs along Z)
    addBox(buckets.darkSteel, depth, height, jamb, cx, cy + height / 2, cz - width / 2);
    addBox(buckets.darkSteel, depth, height, jamb, cx, cy + height / 2, cz + width / 2);
    addBox(buckets.darkSteel, depth, 0.18, width + jamb, cx, cy + height - 0.09, cz);
  }
}

/** Adds a concrete Jersey barrier on exterior roads/courtyards */
function addJerseyBarrier(buckets: BoxBuckets, x: number, z: number, rotY = 0): void {
  addBox(buckets.concreteProp, 2.8, 0.36, 0.72, x, 0.18, z, rotY);
  addBox(buckets.concreteProp, 2.78, 0.56, 0.34, x, 0.64, z, rotY);
  addBox(buckets.accentYellow, 2.74, 0.08, 0.36, x, 0.88, z, rotY);
}

/** Adds an exterior compound streetlamp pole */
function addStreetLamp(buckets: BoxBuckets, x: number, z: number): void {
  addBox(buckets.concreteProp, 0.55, 0.45, 0.55, x, 0.225, z);
  addBox(buckets.darkSteel, 0.16, 6.4, 0.16, x, 3.4, z);
  addBox(buckets.darkSteel, 1.35, 0.14, 0.28, x + (x < 0 ? 0.55 : -0.55), 6.55, z);
  addBox(buckets.monitorGlow, 0.65, 0.08, 0.22, x + (x < 0 ? 0.88 : -0.88), 6.46, z);
}

/** Adds a framed architectural 2F exterior wall run with tall tinted clerestory/manor windows so roofs never float */
function addEnclosedUpperWallWithWindows(
  buckets: BoxBuckets,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  yBottom: number,
  yTop: number,
  thickness: number,
  windowCount: number,
  wallBucket: THREE.BufferGeometry[],
  useWoodMullions = false
): void {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.5) return;
  const alongX = Math.abs(dx) >= Math.abs(dz);
  const cx = (x1 + x2) / 2;
  const cz = (z1 + z2) / 2;
  const wallH = yTop - yBottom;
  const mullionBucket = useWoodMullions ? buckets.woodFurniture : buckets.darkSteel;

  // Solid lower sill spandrel (0.95m tall) + solid upper header lintel (0.62m tall)
  const sillH = 0.95;
  const headH = 0.62;
  const winH = Math.max(0.4, wallH - sillH - headH);
  const winY = yBottom + sillH + winH / 2;

  if (alongX) {
    addBox(wallBucket, len, sillH, thickness, cx, yBottom + sillH / 2, cz);
    addBox(wallBucket, len, headH, thickness, cx, yTop - headH / 2, cz);
    addBox(mullionBucket, len + 0.06, 0.09, thickness + 0.1, cx, yBottom + sillH + 0.03, cz);
    addBox(mullionBucket, len + 0.06, 0.09, thickness + 0.1, cx, yTop - headH - 0.03, cz);

    const bayW = len / Math.max(1, windowCount);
    const pierW = Math.min(1.5, bayW * 0.34);
    for (let i = 0; i <= windowCount; i++) {
      const px = Math.min(x1, x2) + i * bayW;
      const pw = i === 0 || i === windowCount ? pierW * 0.75 : pierW;
      addBox(wallBucket, pw, winH, thickness, px, winY, cz);
    }
    for (let i = 0; i < windowCount; i++) {
      const wx = Math.min(x1, x2) + (i + 0.5) * bayW;
      const glassW = Math.max(0.4, bayW - pierW);
      addBox(buckets.vehicleGlass, glassW, winH, 0.12, wx, winY, cz);
      // Center vertical window mullion
      addBox(mullionBucket, 0.08, winH, 0.18, wx, winY, cz);
    }
  } else {
    addBox(wallBucket, thickness, sillH, len, cx, yBottom + sillH / 2, cz);
    addBox(wallBucket, thickness, headH, len, cx, yTop - headH / 2, cz);
    addBox(mullionBucket, thickness + 0.1, 0.09, len + 0.06, cx, yBottom + sillH + 0.03, cz);
    addBox(mullionBucket, thickness + 0.1, 0.09, len + 0.06, cx, yTop - headH - 0.03, cz);

    const bayD = len / Math.max(1, windowCount);
    const pierD = Math.min(1.5, bayD * 0.34);
    for (let i = 0; i <= windowCount; i++) {
      const pz = Math.min(z1, z2) + i * bayD;
      const pd = i === 0 || i === windowCount ? pierD * 0.75 : pierD;
      addBox(wallBucket, thickness, winH, pd, cx, winY, pz);
    }
    for (let i = 0; i < windowCount; i++) {
      const wz = Math.min(z1, z2) + (i + 0.5) * bayD;
      const glassD = Math.max(0.4, bayD - pierD);
      addBox(buckets.vehicleGlass, 0.12, winH, glassD, cx, winY, wz);
      addBox(mullionBucket, 0.18, winH, 0.08, cx, winY, wz);
    }
  }
}

/** Adds finished wainscoting panel + dark chair-rail molding cap so room accent walls look architectural */
function addWainscotingPanel(
  buckets: BoxBuckets,
  colorBucket: THREE.BufferGeometry[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number
): void {
  addBox(colorBucket, w, h, d, x, y, z);
  addBox(
    buckets.darkSteel,
    w > d ? w + 0.04 : w + 0.05,
    0.07,
    d > w ? d + 0.04 : d + 0.05,
    x,
    y + h / 2 + 0.03,
    z
  );
}

export interface SiegeDressingResult {
  roofGroup: THREE.Group;
}

/**
 * Builds rich, authentic Rainbow Six Siege architectural detail (enclosed roofs, skylights,
 * enclosed 2F facades with framed windows, color-coded room wainscoting with chair rails,
 * handrails, door frames, ceiling fluorescent troffers, bomb-site stencils & bomb chassis,
 * interior office/archive/parlor clutter, exterior sidewalks, crosswalks, Jersey barriers,
 * parked SWAT vehicles, and streetlamps).
 * Everything is merged by material or instanced to keep draw calls minimal!
 */
export function buildSiegeMapDressing(
  root: THREE.Group,
  mapDef: MapDefinition,
  maxAnisotropy: number,
  disposables: Array<{ dispose: () => void }>,
  wallMeshes: THREE.Object3D[]
): SiegeDressingResult {
  const theme = MAP_THEMES[mapDef.id];
  const roofGroup = new THREE.Group();
  roofGroup.name = `SiegeRoof_${mapDef.id}`;
  root.add(roofGroup);

  const buckets: BoxBuckets = {
    roof: [],
    parapet: [],
    darkSteel: [],
    concreteProp: [],
    woodFurniture: [],
    vehicleBody: [],
    vehicleGlass: [],
    accentRed: [],
    accentYellow: [],
    accentNavy: [],
    accentGreen: [],
    whitePaint: [],
    monitorGlow: [],
    bombYellow: [],
  };

  const ceilingLightPositions: Array<[number, number, number, number, number]> = [];

  // ==========================================================================
  // 1. BOMB SITE STENCIL FLOOR MARKERS (ALL MAPS)
  // ==========================================================================
  for (const site of mapDef.objectiveSites) {
    const stencilTex = createSiteStencilTexture(site.code, maxAnisotropy);
    const stencilMat = new THREE.MeshBasicMaterial({
      map: stencilTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const stencilGeo = new THREE.PlaneGeometry(2.2, 2.2);
    const stencilMesh = new THREE.Mesh(stencilGeo, stencilMat);
    stencilMesh.rotation.x = -Math.PI / 2;
    stencilMesh.position.set(site.x, site.y + 0.055, site.z);
    stencilMesh.matrixAutoUpdate = false;
    stencilMesh.updateMatrix();
    root.add(stencilMesh);
    disposables.push(stencilTex, stencilMat, stencilGeo);
  }

  // ==========================================================================
  // 2. STAIRCASE HANDRAILS (ALL COMPOUND MAPS)
  // ==========================================================================
  const useWoodRails = mapDef.id === 'estate';
  for (const ramp of mapDef.ramps) {
    if (ramp.highY - ramp.lowY < 1.5) continue;
    if (ramp.axis === 'x') {
      const yMin = ramp.highEnd === 'max' ? ramp.lowY : ramp.highY;
      const yMax = ramp.highEnd === 'max' ? ramp.highY : ramp.lowY;
      addRailingSegment(buckets, ramp.minX, yMin, ramp.minZ + 0.08, ramp.maxX, yMax, ramp.minZ + 0.08, 0.96, useWoodRails);
      addRailingSegment(buckets, ramp.minX, yMin, ramp.maxZ - 0.08, ramp.maxX, yMax, ramp.maxZ - 0.08, 0.96, useWoodRails);
    } else {
      const yMin = ramp.highEnd === 'max' ? ramp.lowY : ramp.highY;
      const yMax = ramp.highEnd === 'max' ? ramp.highY : ramp.lowY;
      addRailingSegment(buckets, ramp.minX + 0.08, yMin, ramp.minZ, ramp.minX + 0.08, yMax, ramp.maxZ, 0.96, useWoodRails);
      addRailingSegment(buckets, ramp.maxX - 0.08, yMin, ramp.minZ, ramp.maxX - 0.08, yMax, ramp.maxZ, 0.96, useWoodRails);
    }
  }

  // ==========================================================================
  // 3. PER-MAP RAINBOW SIX SIEGE ARCHITECTURE, ROOFS, COLOR-CODED ROOMS & PROPS
  // ==========================================================================
  if (mapDef.id === 'annex') {
    // --- ENCLOSED 2F ROOF + CENTRAL SKYLIGHT ATRIUM + PARAPET ---
    addBox(buckets.roof, 40.4, 0.38, 25.8, 0, 7.39, -5.1);
    addBox(buckets.roof, 12.7, 0.38, 10.4, -13.85, 7.39, 13.0);
    addBox(buckets.roof, 12.7, 0.38, 10.4, 13.85, 7.39, 13.0);
    for (const sz of [9.5, 12.5, 15.5]) {
      addBox(buckets.darkSteel, 15.2, 0.22, 0.24, 0, 7.42, sz);
    }
    for (const sx of [-3.5, 0, 3.5]) {
      addBox(buckets.darkSteel, 0.24, 0.22, 10.2, sx, 7.42, 12.8);
    }
    addBox(buckets.parapet, 40.6, 0.82, 0.48, 0, 7.98, -18.0);
    addBox(buckets.parapet, 40.6, 0.82, 0.48, 0, 7.98, 18.0);
    addBox(buckets.parapet, 0.48, 0.82, 36.2, -20.05, 7.98, 0);
    addBox(buckets.parapet, 0.48, 0.82, 36.2, 20.05, 7.98, 0);

    // Connect Annex South 2F facade cleanly up to roof parapet (tall glass atrium windows + structural columns!)
    addEnclosedUpperWallWithWindows(buckets, -19.2, 17.6, -7.5, 17.6, 3.4, 7.2, 0.72, 2, buckets.parapet);
    addEnclosedUpperWallWithWindows(buckets, 7.5, 17.6, 19.2, 17.6, 3.4, 7.2, 0.72, 2, buckets.parapet);
    // Tall architectural columns & glazed transom over South 2F balcony
    addBox(buckets.parapet, 0.78, 3.8, 0.78, -7.5, 5.3, 17.6);
    addBox(buckets.parapet, 0.78, 3.8, 0.78, 7.5, 5.3, 17.6);
    addBox(buckets.parapet, 15.0, 0.55, 0.72, 0, 6.92, 17.6);
    for (const mx of [-3.75, 0, 3.75]) {
      addBox(buckets.darkSteel, 0.12, 1.8, 0.18, mx, 5.85, 17.6);
    }

    // --- WARM HARDWOOD FLOOR OVERLAY IN 2F EXECUTIVE (SITE B) ---
    const woodTex = createHardwoodFloorTexture(maxAnisotropy);
    const woodFloorMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.46,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const execFloorGeo = new THREE.PlaneGeometry(15.6, 24.4);
    const execFloor = new THREE.Mesh(execFloorGeo, woodFloorMat);
    execFloor.rotation.x = -Math.PI / 2;
    execFloor.position.set(0, 3.83, -5.0);
    execFloor.receiveShadow = true;
    execFloor.matrixAutoUpdate = false;
    execFloor.updateMatrix();
    root.add(execFloor);
    disposables.push(woodTex, woodFloorMat, execFloorGeo);

    // --- COLOR-CODED R6 SIEGE ROOM ACCENT WALLS WITH CHAIR-RAIL MOLDING ---
    // RED STAIRS (West Stairwell walls)
    addWainscotingPanel(buckets, buckets.accentRed, 0.08, 2.8, 7.2, -19.14, 1.5, 13.0);
    addWainscotingPanel(buckets, buckets.accentRed, 10.6, 2.1, 0.08, -13.2, 1.15, 17.14);
    // YELLOW STAIRS (East Stairwell walls)
    addWainscotingPanel(buckets, buckets.accentYellow, 0.08, 2.8, 7.2, 19.14, 1.5, 13.0);
    addWainscotingPanel(buckets, buckets.accentYellow, 10.6, 2.1, 0.08, 13.2, 1.15, 17.14);
    // NAVY ARCHIVE (Site A 1F wainscoting — spans clean continuous wall segments!)
    addWainscotingPanel(buckets, buckets.accentNavy, 16.8, 1.28, 0.08, -10.8, 0.72, -17.14);
    addWainscotingPanel(buckets, buckets.accentNavy, 16.8, 1.28, 0.08, 10.8, 0.72, -17.14);
    addWainscotingPanel(buckets, buckets.accentNavy, 0.08, 1.28, 10.2, -19.14, 0.72, -12.0);
    addWainscotingPanel(buckets, buckets.accentNavy, 0.08, 1.28, 10.2, 19.14, 0.72, -12.0);
    // 2F EXECUTIVE dark wood wainscoting
    addWainscotingPanel(buckets, buckets.woodFurniture, 15.6, 1.2, 0.08, 0, 4.48, -17.14);

    // --- 2F BALCONY & STAIRWELL OVERLOOK RAILINGS ---
    addRailingSegment(buckets, -22.1, 3.8, -7.4, -22.1, 3.8, 7.4);
    addRailingSegment(buckets, -22.1, 3.8, -7.4, -20.0, 3.8, -7.4);
    addRailingSegment(buckets, -22.1, 3.8, 7.4, -20.0, 3.8, 7.4);
    addRailingSegment(buckets, 22.1, 3.8, -7.4, 22.1, 3.8, 7.4);
    addRailingSegment(buckets, 20.0, 3.8, -7.4, 22.1, 3.8, -7.4);
    addRailingSegment(buckets, 20.0, 3.8, 7.4, 22.1, 3.8, 7.4);
    addRailingSegment(buckets, -7.4, 3.8, 7.6, -7.4, 3.8, 10.4);
    addRailingSegment(buckets, -7.4, 3.8, 14.6, -7.4, 3.8, 17.1);
    addRailingSegment(buckets, 7.4, 3.8, 7.6, 7.4, 3.8, 10.4);
    addRailingSegment(buckets, 7.4, 3.8, 14.6, 7.4, 3.8, 17.1);

    // --- ARCHITECTURAL DOOR FRAMES ---
    addDoorFrame(buckets, -19.6, 0, 0, 4.0, 3.1, 'x');
    addDoorFrame(buckets, 19.6, 0, 0, 4.0, 3.1, 'x');
    addDoorFrame(buckets, 0, 0, -17.6, 4.4, 3.1, 'z');
    addDoorFrame(buckets, 0, 0, 17.6, 4.4, 3.1, 'z');
    addDoorFrame(buckets, 0, 0, -6.5, 4.4, 3.1, 'z');

    // --- LIVED-IN INTERIOR FURNITURE & BOMB CHASSIS (OFF ALL NAV LANES) ---
    addBombChassisProp(buckets, -3.8, 0, -15.6, 0);
    addBombChassisProp(buckets, 3.8, 0, -15.6, 0);
    addBombChassisProp(buckets, -4.6, 3.8, -15.4, 0.25);
    addBombChassisProp(buckets, 4.6, 3.8, -15.4, -0.25);
    addLockerBank(buckets, -12.5, 0, -16.7, 3.2, 0);
    addLockerBank(buckets, 12.5, 0, -16.7, 3.2, 0);
    addWorkstationDesk(buckets, -15.5, 0, -14.8, 0);
    addWorkstationDesk(buckets, 15.5, 0, -14.8, 0);
    addWorkstationDesk(buckets, -12.5, 3.8, -15.8, 0);
    addWorkstationDesk(buckets, 12.5, 3.8, -15.8, 0);
    addLockerBank(buckets, -18.7, 3.8, -11.5, 2.8, Math.PI / 2, true);
    addLockerBank(buckets, 18.7, 3.8, -11.5, 2.8, Math.PI / 2, true);

    // --- EXTERIOR COURTYARD: WEATHERED CONCRETE SIDEWALK, CROSSWALKS, JERSEY BARRIERS, SWAT SUVs ---
    addBox(buckets.concreteProp, 46.0, 0.1, 2.4, 0, 0.05, -19.2);
    addBox(buckets.concreteProp, 46.0, 0.1, 2.4, 0, 0.05, 19.2);
    addBox(buckets.concreteProp, 2.4, 0.1, 36.4, -21.2, 0.05, 0);
    addBox(buckets.concreteProp, 2.4, 0.1, 36.4, 21.2, 0.05, 0);
    for (let i = -2; i <= 2; i++) {
      addBox(buckets.whitePaint, 2.2, 0.02, 0.45, -24.0, 0.025, i * 1.15);
      addBox(buckets.whitePaint, 2.2, 0.02, 0.45, 24.0, 0.025, i * 1.15);
    }
    for (const pz of [-22, -17, -12, 12, 17, 22]) {
      addBox(buckets.whitePaint, 4.6, 0.02, 0.16, -34.0, 0.025, pz);
      addBox(buckets.whitePaint, 4.6, 0.02, 0.16, 34.0, 0.025, pz);
    }
    // Parked SWAT SUVs (clear of all spawns & navNodes, visible in exterior approach!)
    addParkedVehicle(buckets, -26.8, 19.8, -0.35);
    addParkedVehicle(buckets, -31.8, -14.8, 0.18);
    addParkedVehicle(buckets, 31.8, 14.8, Math.PI + 0.15);
    addJerseyBarrier(buckets, -26.5, -18.5, 0.35);
    addJerseyBarrier(buckets, -23.0, 22.8, 0.15);
    addJerseyBarrier(buckets, 26.5, -18.5, -0.35);
    addJerseyBarrier(buckets, 26.5, 18.5, 0.35);
    addStreetLamp(buckets, -25.2, -23.0);
    addStreetLamp(buckets, -25.2, 23.0);
    addStreetLamp(buckets, 25.2, -23.0);
    addStreetLamp(buckets, 25.2, 23.0);

    for (const lx of [-14, -4, 4, 14]) {
      for (const lz of [-13, -3, 3]) {
        ceilingLightPositions.push([lx, 3.36, lz, 2.2, 0.48]);
      }
    }
    for (const lx of [-13, -4, 4, 13]) {
      for (const lz of [-13, -5, 2]) {
        ceilingLightPositions.push([lx, 7.16, lz, 2.4, 0.52]);
      }
    }
  } else if (mapDef.id === 'foundry') {
    // --- ENCLOSED INDUSTRIAL FACTORY ROOF + FULL 2F PERIMETER CLERESTORY WALLS ---
    addBox(buckets.roof, 44.6, 0.42, 38.6, 0, 7.21, 0);
    addBox(buckets.parapet, 44.8, 0.72, 0.5, 0, 7.75, -19.1);
    addBox(buckets.parapet, 44.8, 0.72, 0.5, 0, 7.75, 19.1);
    addBox(buckets.parapet, 0.5, 0.72, 38.6, -22.15, 7.75, 0);
    addBox(buckets.parapet, 0.5, 0.72, 38.6, 22.15, 7.75, 0);

    // Enclose Foundry 2F West, East, and South exterior walls with industrial factory clerestory windows!
    addEnclosedUpperWallWithWindows(buckets, -21.6, -18.8, -21.6, 18.8, 3.4, 7.0, 0.76, 5, buckets.parapet);
    addEnclosedUpperWallWithWindows(buckets, 21.6, -18.8, 21.6, 18.8, 3.4, 7.0, 0.76, 5, buckets.parapet);
    addEnclosedUpperWallWithWindows(buckets, -21.6, 18.6, 21.6, 18.6, 3.4, 7.0, 0.76, 6, buckets.parapet);
    // Heavy steel structural corner pilasters supporting the industrial roof
    for (const [cx, cz] of [
      [-21.8, -18.8],
      [21.8, -18.8],
      [-21.8, 18.8],
      [21.8, 18.8],
    ]) {
      addBox(buckets.darkSteel, 1.05, 7.5, 1.05, cx, 3.75, cz);
    }

    // Exposed industrial steel ceiling I-beams across Turbine Core
    for (const bz of [-14, -8, -2, 4, 10, 15]) {
      addBox(buckets.darkSteel, 42.4, 0.42, 0.36, 0, 6.82, bz);
    }

    // --- OSHA INDUSTRIAL YELLOW HAZARD BANDS ON 4 CORE PILLARS & WALLS ---
    for (const [px, pz] of [
      [-8.75, -6.25],
      [8.75, -6.25],
      [-8.75, 6.25],
      [8.75, 6.25],
    ]) {
      addBox(buckets.accentYellow, 2.6, 0.32, 2.6, px, 1.35, pz);
      addBox(buckets.darkSteel, 2.62, 0.22, 2.62, px, 0.28, pz);
    }
    addWainscotingPanel(buckets, buckets.accentYellow, 0.08, 0.45, 16.0, -21.14, 1.2, 0);
    addWainscotingPanel(buckets, buckets.accentYellow, 0.08, 0.45, 16.0, 21.14, 1.2, 0);

    // --- 2F CATWALK & NORTH OVERLOOK SAFETY RAILINGS ---
    addRailingSegment(buckets, -12.05, 3.8, -6.0, -12.05, 3.8, 8.9);
    addRailingSegment(buckets, 12.05, 3.8, -6.0, 12.05, 3.8, 8.9);
    addRailingSegment(buckets, -12.05, 3.8, -6.0, -7.1, 3.8, -6.0);
    addRailingSegment(buckets, 7.1, 3.8, -6.0, 12.05, 3.8, -6.0);
    addRailingSegment(buckets, -5.9, 3.8, -21.4, 5.9, 3.8, -21.4);
    addRailingSegment(buckets, -5.9, 3.8, -21.4, -5.9, 3.8, -19.0);
    addRailingSegment(buckets, 5.9, 3.8, -21.4, 5.9, 3.8, -19.0);

    // --- INDUSTRIAL DOOR FRAMES ---
    addDoorFrame(buckets, -21.6, 0, -11, 4.0, 3.1, 'x');
    addDoorFrame(buckets, -21.6, 0, 11, 4.0, 3.1, 'x');
    addDoorFrame(buckets, 21.6, 0, -11, 4.0, 3.1, 'x');
    addDoorFrame(buckets, 21.6, 0, 11, 4.0, 3.1, 'x');
    addDoorFrame(buckets, 0, 0, -18.6, 4.4, 3.1, 'z');
    addDoorFrame(buckets, 0, 0, 18.6, 4.4, 3.1, 'z');

    // --- BOMB CHASSIS + INDUSTRIAL CONTROL CABINETS ---
    addBombChassisProp(buckets, -3.6, 0, -1.5, 0.2);
    addBombChassisProp(buckets, 3.6, 0, -1.5, -0.2);
    addBombChassisProp(buckets, -5.2, 3.8, -15.8, 0);
    addBombChassisProp(buckets, 5.2, 3.8, -15.8, 0);
    addLockerBank(buckets, -15.0, 0, -17.6, 4.0, 0);
    addLockerBank(buckets, 15.0, 0, -17.6, 4.0, 0);
    addWorkstationDesk(buckets, -15.0, 3.8, -17.0, 0);
    addWorkstationDesk(buckets, 15.0, 3.8, -17.0, 0);

    // --- EXTERIOR LOADING YARD VEHICLES, JERSEY BARRIERS & SAFETY STRIPES ---
    addParkedVehicle(buckets, 27.2, 20.5, Math.PI + 0.32);
    addParkedVehicle(buckets, -33.2, -16.2, 0.12);
    addJerseyBarrier(buckets, -27.5, -19.5, 0.25);
    addJerseyBarrier(buckets, -27.5, 19.5, -0.25);
    addJerseyBarrier(buckets, 27.5, -19.5, -0.25);
    addJerseyBarrier(buckets, 23.0, 23.2, -0.18);
    addStreetLamp(buckets, -27.5, -24.0);
    addStreetLamp(buckets, -27.5, 24.0);
    addStreetLamp(buckets, 27.5, -24.0);
    addStreetLamp(buckets, 27.5, 24.0);

    for (const lx of [-16, -6, 6, 16]) {
      ceilingLightPositions.push([lx, 6.72, -12, 2.4, 0.62]);
      ceilingLightPositions.push([lx, 6.72, 0, 2.4, 0.62]);
      ceilingLightPositions.push([lx, 6.72, 12, 2.4, 0.62]);
    }
    for (const lx of [-16, 0, 16]) {
      ceilingLightPositions.push([lx, 3.36, -12, 2.2, 0.5]);
    }
  } else if (mapDef.id === 'estate') {
    // --- ENCLOSED MEDITERRANEAN MANOR ROOF + FULL 2F MANOR FACADE WALLS ---
    addBox(buckets.roof, 36.8, 0.42, 22.0, 0, 7.21, -5.0);
    addBox(buckets.roof, 12.2, 0.42, 10.6, -12.3, 7.21, 11.0);
    addBox(buckets.roof, 12.2, 0.42, 10.6, 12.3, 7.21, 11.0);
    for (const sz of [7.5, 10.8, 14.0]) {
      addBox(buckets.woodFurniture, 12.6, 0.26, 0.28, 0, 7.18, sz);
    }
    addBox(buckets.parapet, 37.0, 0.72, 0.52, 0, 7.75, -16.1);
    addBox(buckets.parapet, 37.0, 0.72, 0.52, 0, 7.75, 16.1);
    addBox(buckets.parapet, 0.52, 0.72, 32.6, -18.15, 7.75, 0);
    addBox(buckets.parapet, 0.52, 0.72, 32.6, 18.15, 7.75, 0);

    // Enclose Estate 2F exterior manor walls with warm stucco + tall framed French windows!
    addEnclosedUpperWallWithWindows(buckets, -17.6, -15.6, -17.6, 15.6, 3.4, 7.0, 0.76, 4, buckets.parapet, true);
    addEnclosedUpperWallWithWindows(buckets, 17.6, -15.6, 17.6, 15.6, 3.4, 7.0, 0.76, 4, buckets.parapet, true);
    addEnclosedUpperWallWithWindows(buckets, -17.6, 15.6, 17.6, 15.6, 3.4, 7.0, 0.76, 5, buckets.parapet, true);
    // North 2F walls flanking the breakable North Terrace window (x ∈ [-4, 4])
    addEnclosedUpperWallWithWindows(buckets, -17.6, -15.6, -4.0, -15.6, 3.4, 7.0, 0.76, 2, buckets.parapet, true);
    addEnclosedUpperWallWithWindows(buckets, 4.0, -15.6, 17.6, -15.6, 3.4, 7.0, 0.76, 2, buckets.parapet, true);
    addBox(buckets.parapet, 8.2, 0.62, 0.76, 0, 6.7, -15.6);
    // Manor limestone corner quoins
    for (const [cx, cz] of [
      [-17.85, -15.85],
      [17.85, -15.85],
      [-17.85, 15.85],
      [17.85, 15.85],
    ]) {
      addBox(buckets.parapet, 1.0, 7.45, 1.0, cx, 3.72, cz);
    }

    // --- WARM HARDWOOD MANOR FLOORS (1F & 2F) ---
    const woodTex = createHardwoodFloorTexture(maxAnisotropy);
    const woodFloorMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.44,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const f1WoodGeo = new THREE.PlaneGeometry(34.2, 30.2);
    const f1Wood = new THREE.Mesh(f1WoodGeo, woodFloorMat);
    f1Wood.rotation.x = -Math.PI / 2;
    f1Wood.position.set(0, 0.038, 0);
    f1Wood.receiveShadow = true;
    f1Wood.matrixAutoUpdate = false;
    f1Wood.updateMatrix();
    root.add(f1Wood);

    const f2WoodGeo = new THREE.PlaneGeometry(35.0, 20.6);
    const f2Wood = new THREE.Mesh(f2WoodGeo, woodFloorMat);
    f2Wood.rotation.x = -Math.PI / 2;
    f2Wood.position.set(0, 3.83, -5.4);
    f2Wood.receiveShadow = true;
    f2Wood.matrixAutoUpdate = false;
    f2Wood.updateMatrix();
    root.add(f2Wood);
    disposables.push(woodTex, woodFloorMat, f1WoodGeo, f2WoodGeo);

    // --- COLOR-CODED MANOR WAINSCOTING (BURGUNDY PARLOR / FOREST GREEN DINING) ---
    addWainscotingPanel(buckets, buckets.accentRed, 10.6, 1.35, 0.08, -11.9, 0.75, -15.14);
    addWainscotingPanel(buckets, buckets.accentRed, 0.08, 1.35, 6.2, -17.14, 0.75, -12.2);
    addWainscotingPanel(buckets, buckets.accentGreen, 10.6, 1.35, 0.08, 11.9, 0.75, -15.14);
    addWainscotingPanel(buckets, buckets.accentGreen, 10.6, 1.35, 0.08, 11.9, 0.75, 15.14);
    addWainscotingPanel(buckets, buckets.woodFurniture, 10.8, 1.25, 0.08, 11.5, 4.48, -15.14);

    // --- WOODEN GALLERY & TERRACE RAILINGS ---
    addRailingSegment(buckets, -17.2, 3.8, 4.92, -7.2, 3.8, 4.92, 0.98, true);
    addRailingSegment(buckets, -6.2, 3.8, 4.92, 6.2, 3.8, 4.92, 0.98, true);
    addRailingSegment(buckets, 7.2, 3.8, 4.92, 17.2, 3.8, 4.92, 0.98, true);
    addRailingSegment(buckets, -5.9, 3.8, -18.4, 5.9, 3.8, -18.4, 0.98, true);
    addRailingSegment(buckets, -5.9, 3.8, -18.4, -5.9, 3.8, -16.0, 0.98, true);
    addRailingSegment(buckets, 5.9, 3.8, -18.4, 5.9, 3.8, -16.0, 0.98, true);

    // --- MANOR DOOR FRAMES ---
    addDoorFrame(buckets, -17.6, 0, 0, 4.0, 3.1, 'x');
    addDoorFrame(buckets, 17.6, 0, 0, 4.0, 3.1, 'x');
    addDoorFrame(buckets, 0, 0, -15.6, 4.4, 3.1, 'z');
    addDoorFrame(buckets, 0, 0, 15.6, 4.4, 3.1, 'z');

    // --- BOMB CHASSIS + MANOR BOOKSHELVES & DESKS ---
    addBombChassisProp(buckets, -12.6, 0, -13.2, 0.15);
    addBombChassisProp(buckets, -12.6, 0, 4.2, -0.15);
    addBombChassisProp(buckets, 12.5, 3.8, -12.5, -0.2);
    addBombChassisProp(buckets, 4.5, 3.8, -12.5, 0.2);
    addLockerBank(buckets, -11.5, 0, -14.7, 3.4, 0, true);
    addLockerBank(buckets, 11.5, 0, -14.7, 3.4, 0, true);
    addLockerBank(buckets, 11.5, 3.8, -14.7, 3.4, 0, true);
    addWorkstationDesk(buckets, -12.0, 3.8, -13.6, 0);

    // --- EXTERIOR STONE APRON & PARKED VIP VEHICLES ---
    addBox(buckets.concreteProp, 40.4, 0.1, 2.2, 0, 0.05, -17.2);
    addBox(buckets.concreteProp, 40.4, 0.1, 2.2, 0, 0.05, 17.2);
    addBox(buckets.concreteProp, 2.2, 0.1, 32.4, -19.2, 0.05, 0);
    addBox(buckets.concreteProp, 2.2, 0.1, 32.4, 19.2, 0.05, 0);
    addParkedVehicle(buckets, -25.8, 12.2, -0.22);
    addParkedVehicle(buckets, -28.8, -18.5, 0.24);
    addParkedVehicle(buckets, 28.8, 18.5, Math.PI + 0.2);
    addStreetLamp(buckets, -23.0, -21.0);
    addStreetLamp(buckets, -23.0, 21.0);
    addStreetLamp(buckets, 23.0, -21.0);
    addStreetLamp(buckets, 23.0, 21.0);

    for (const lx of [-11, 0, 11]) {
      for (const lz of [-10, -1]) {
        ceilingLightPositions.push([lx, 3.36, lz, 2.0, 0.45]);
        ceilingLightPositions.push([lx, 6.96, lz, 2.0, 0.45]);
      }
    }
  } else if (mapDef.id === 'harbor') {
    // --- VANGUARD HARBOR: COASTAL VAULT ROOF, GANTRY CRANE SILHOUETTE & SHIPPING CONTAINERS ---
    addBox(buckets.roof, 40.6, 0.42, 34.6, 0, 7.41, 0);
    addBox(buckets.parapet, 40.8, 0.82, 0.5, 0, 8.0, -17.1);
    addBox(buckets.parapet, 40.8, 0.82, 0.5, 0, 8.0, 17.1);
    addBox(buckets.parapet, 0.5, 0.82, 34.6, -20.15, 8.0, 0);
    addBox(buckets.parapet, 0.5, 0.82, 34.6, 20.15, 8.0, 0);

    // Coastal Gantry Crane Silhouette across roof (distinctive landmark!)
    for (const gx of [-14, 14]) {
      addBox(buckets.accentYellow, 0.65, 3.4, 0.65, gx, 9.2, -10);
      addBox(buckets.accentYellow, 0.65, 3.4, 0.65, gx, 9.2, 6);
    }
    addBox(buckets.accentYellow, 29.5, 0.55, 0.85, 0, 10.9, -10);
    addBox(buckets.accentYellow, 29.5, 0.55, 0.85, 0, 10.9, 6);
    addBox(buckets.darkSteel, 1.1, 0.45, 16.5, -14, 10.6, -2);
    addBox(buckets.darkSteel, 1.1, 0.45, 16.5, 14, 10.6, -2);

    // Enclose South 2F flanking walls cleanly up to roof
    addEnclosedUpperWallWithWindows(buckets, -19.2, 16.6, -7.5, 16.6, 3.4, 7.2, 0.72, 2, buckets.parapet);
    addEnclosedUpperWallWithWindows(buckets, 7.5, 16.6, 19.2, 16.6, 3.4, 7.2, 0.72, 2, buckets.parapet);

    // Color-coded Maritime Room Wainscoting (Navy Cargo Vault / Teal-Green Hydro Bay / Amber Stairs)
    addWainscotingPanel(buckets, buckets.accentNavy, 16.0, 1.35, 0.08, -10.0, 0.75, -16.14);
    addWainscotingPanel(buckets, buckets.accentGreen, 16.0, 1.35, 0.08, 10.0, 0.75, -16.14);
    addWainscotingPanel(buckets, buckets.accentYellow, 0.08, 2.6, 6.4, -19.14, 1.4, 12.2);
    addWainscotingPanel(buckets, buckets.accentRed, 0.08, 2.6, 6.4, 19.14, 1.4, 12.2);
    addWainscotingPanel(buckets, buckets.accentNavy, 13.0, 1.25, 0.08, 0, 4.5, -16.14);

    // 2F Pier Balcony & Stairwell Railings
    addRailingSegment(buckets, -22.1, 3.8, -5.9, -22.1, 3.8, 5.9);
    addRailingSegment(buckets, -22.1, 3.8, -5.9, -20.0, 3.8, -5.9);
    addRailingSegment(buckets, -22.1, 3.8, 5.9, -20.0, 3.8, 5.9);
    addRailingSegment(buckets, 22.1, 3.8, -5.9, 22.1, 3.8, 5.9);
    addRailingSegment(buckets, 20.0, 3.8, -5.9, 22.1, 3.8, -5.9);
    addRailingSegment(buckets, 20.0, 3.8, 5.9, 22.1, 3.8, 5.9);

    // Maritime Bulkhead Door Frames
    addDoorFrame(buckets, -19.6, 0, 0, 4.2, 3.1, 'x');
    addDoorFrame(buckets, 19.6, 0, 0, 4.2, 3.1, 'x');
    addDoorFrame(buckets, 0, 0, -16.6, 4.4, 3.1, 'z');
    addDoorFrame(buckets, 0, 0, 16.6, 4.4, 3.1, 'z');

    // Bomb Chassis, Telemetry Consoles & Exterior Shipping Containers (off all nav lanes)
    addBombChassisProp(buckets, -12.8, 0, -13.4, 0.15);
    addBombChassisProp(buckets, 12.8, 0, -13.4, -0.15);
    addBombChassisProp(buckets, -4.2, 3.8, -14.2, 0.2);
    addBombChassisProp(buckets, 4.2, 3.8, -14.2, -0.2);
    addWorkstationDesk(buckets, -14.5, 3.8, -14.6, 0);
    addWorkstationDesk(buckets, 14.5, 3.8, -14.6, 0);
    addLockerBank(buckets, -15.5, 0, -15.4, 3.4, 0);
    addLockerBank(buckets, 15.5, 0, -15.4, 3.4, 0);

    // Exterior Pier Apron, Shipping Containers & Vehicles
    addBox(buckets.concreteProp, 46.0, 0.12, 2.6, 0, 0.06, -18.4);
    addBox(buckets.concreteProp, 46.0, 0.12, 2.6, 0, 0.06, 18.4);
    addBox(buckets.accentNavy, 6.2, 2.55, 2.45, -31.5, 1.28, -17.5, 0.1);
    addBox(buckets.accentRed, 6.2, 2.55, 2.45, 31.5, 1.28, 17.5, -0.1);
    addParkedVehicle(buckets, -28.0, 19.5, -0.28);
    addParkedVehicle(buckets, 28.0, -19.5, Math.PI + 0.22);
    addJerseyBarrier(buckets, -25.5, -16.5, 0.25);
    addJerseyBarrier(buckets, 25.5, 16.5, -0.25);
    addStreetLamp(buckets, -25.0, -22.0);
    addStreetLamp(buckets, -25.0, 22.0);
    addStreetLamp(buckets, 25.0, -22.0);
    addStreetLamp(buckets, 25.0, 22.0);

    for (const lx of [-13, -4, 4, 13]) {
      for (const lz of [-11, 2]) {
        ceilingLightPositions.push([lx, 3.36, lz, 2.2, 0.48]);
        ceilingLightPositions.push([lx, 7.16, lz, 2.2, 0.48]);
      }
    }
  } else if (mapDef.id === 'observatory') {
    // --- SOLSTICE OBSERVATORY: ALPINE CHALET ROOF + SKYLIGHT DOME RING & RELAY DISHES ---
    addBox(buckets.roof, 38.6, 0.42, 34.6, 0, 7.41, 0);
    addBox(buckets.parapet, 38.8, 0.78, 0.52, 0, 7.98, -17.1);
    addBox(buckets.parapet, 38.8, 0.78, 0.52, 0, 7.98, 17.1);
    addBox(buckets.parapet, 0.52, 0.78, 34.6, -19.15, 7.98, 0);
    addBox(buckets.parapet, 0.52, 0.78, 34.6, 19.15, 7.98, 0);

    // Iconic Observatory Dome Ring & Relay Mast Silhouette on roof
    addBox(buckets.darkSteel, 11.4, 0.55, 11.4, 0, 7.85, -8);
    addBox(buckets.vehicleGlass, 9.6, 1.35, 9.6, 0, 8.75, -8);
    addBox(buckets.darkSteel, 10.2, 0.25, 0.3, 0, 9.5, -8);
    addBox(buckets.darkSteel, 0.3, 0.25, 10.2, 0, 9.5, -8);
    addBox(buckets.darkSteel, 0.4, 3.6, 0.4, 13.5, 9.4, -12.0);
    addBox(buckets.whitePaint, 2.4, 1.6, 0.25, 13.5, 10.6, -11.4, -0.35);

    // Enclose South 2F flanking walls with alpine wood-mullion windows
    addEnclosedUpperWallWithWindows(buckets, -18.2, 16.6, -7.5, 16.6, 3.4, 7.2, 0.72, 2, buckets.parapet, true);
    addEnclosedUpperWallWithWindows(buckets, 7.5, 16.6, 18.2, 16.6, 3.4, 7.2, 0.72, 2, buckets.parapet, true);

    // Warm Alpine Timber Floors (1F & 2F)
    const woodTex = createHardwoodFloorTexture(maxAnisotropy);
    const woodFloorMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.45,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const f1WoodGeo = new THREE.PlaneGeometry(36.2, 32.2);
    const f1Wood = new THREE.Mesh(f1WoodGeo, woodFloorMat);
    f1Wood.rotation.x = -Math.PI / 2;
    f1Wood.position.set(0, 0.038, 0);
    f1Wood.receiveShadow = true;
    f1Wood.matrixAutoUpdate = false;
    f1Wood.updateMatrix();
    root.add(f1Wood);

    const f2WoodGeo = new THREE.PlaneGeometry(36.2, 24.4);
    const f2Wood = new THREE.Mesh(f2WoodGeo, woodFloorMat);
    f2Wood.rotation.x = -Math.PI / 2;
    f2Wood.position.set(0, 3.83, -4.5);
    f2Wood.receiveShadow = true;
    f2Wood.matrixAutoUpdate = false;
    f2Wood.updateMatrix();
    root.add(f2Wood);
    disposables.push(woodTex, woodFloorMat, f1WoodGeo, f2WoodGeo);

    // Color-coded Alpine Room Wainscoting (Navy Cryo Lab / Cedar Lodge / Forest Generator)
    addWainscotingPanel(buckets, buckets.accentNavy, 12.2, 1.35, 0.08, 0, 0.75, -16.14);
    addWainscotingPanel(buckets, buckets.woodFurniture, 11.4, 1.35, 0.08, -12.6, 0.75, -16.14);
    addWainscotingPanel(buckets, buckets.accentGreen, 11.4, 1.35, 0.08, 12.6, 0.75, -16.14);
    addWainscotingPanel(buckets, buckets.accentRed, 0.08, 2.5, 6.2, -18.14, 1.4, 12.2);
    addWainscotingPanel(buckets, buckets.accentYellow, 0.08, 2.5, 6.2, 18.14, 1.4, 12.2);

    // 2F Alpine Timber Balcony Railings
    addRailingSegment(buckets, -21.1, 3.8, -5.9, -21.1, 3.8, 5.9, 0.98, true);
    addRailingSegment(buckets, -21.1, 3.8, -5.9, -19.0, 3.8, -5.9, 0.98, true);
    addRailingSegment(buckets, -21.1, 3.8, 5.9, -19.0, 3.8, 5.9, 0.98, true);
    addRailingSegment(buckets, 21.1, 3.8, -5.9, 21.1, 3.8, 5.9, 0.98, true);
    addRailingSegment(buckets, 19.0, 3.8, -5.9, 21.1, 3.8, -5.9, 0.98, true);
    addRailingSegment(buckets, 19.0, 3.8, 5.9, 21.1, 3.8, 5.9, 0.98, true);

    // Chalet Door Frames
    addDoorFrame(buckets, -18.6, 0, 0, 4.2, 3.1, 'x');
    addDoorFrame(buckets, 18.6, 0, 0, 4.2, 3.1, 'x');
    addDoorFrame(buckets, 0, 0, -16.6, 4.4, 3.1, 'z');
    addDoorFrame(buckets, 0, 0, 16.6, 4.4, 3.1, 'z');

    // Bomb Chassis, Telemetry Desks & Exterior Alpine Utility Vehicles
    addBombChassisProp(buckets, -3.8, 0, -14.2, 0.12);
    addBombChassisProp(buckets, -14.2, 0, 5.2, -0.2);
    addBombChassisProp(buckets, 3.8, 3.8, -13.6, -0.15);
    addBombChassisProp(buckets, 14.2, 3.8, 5.0, 0.2);
    addWorkstationDesk(buckets, -13.5, 3.8, -14.5, 0);
    addWorkstationDesk(buckets, 13.5, 3.8, -14.5, 0);
    addLockerBank(buckets, 14.5, 0, -15.4, 3.2, 0, true);
    addLockerBank(buckets, -14.5, 0, -15.4, 3.2, 0, true);

    addBox(buckets.concreteProp, 42.4, 0.1, 2.4, 0, 0.05, -18.2);
    addBox(buckets.concreteProp, 42.4, 0.1, 2.4, 0, 0.05, 18.2);
    addParkedVehicle(buckets, -27.5, -17.5, 0.25);
    addParkedVehicle(buckets, 27.5, 17.5, Math.PI + 0.25);
    addStreetLamp(buckets, -24.0, -21.5);
    addStreetLamp(buckets, -24.0, 21.5);
    addStreetLamp(buckets, 24.0, -21.5);
    addStreetLamp(buckets, 24.0, 21.5);

    for (const lx of [-12, 0, 12]) {
      for (const lz of [-11, 2]) {
        ceilingLightPositions.push([lx, 3.36, lz, 2.0, 0.45]);
        ceilingLightPositions.push([lx, 7.16, lz, 2.0, 0.45]);
      }
    }
  } else {
    // PRISM LABYRINTH: keep open stadium roof, add Bomb Chassis at Site A & B edges + under-deck soffit lights
    addBombChassisProp(buckets, -4.4, 0.7, -4.4, 0.7);
    addBombChassisProp(buckets, 4.4, 2.6, -27.5, -0.3);
    for (const lx of [-5, 5]) {
      ceilingLightPositions.push([lx, 2.16, -26, 2.2, 0.45]);
      ceilingLightPositions.push([lx, 2.16, 26, 2.2, 0.45]);
    }
  }

  // Add dark recessed steel troffer housings around every fluorescent ceiling light fixture
  for (const [lx, ly, lz, sx, sz] of ceilingLightPositions) {
    addBox(buckets.darkSteel, sx + 0.14, 0.05, sz + 0.14, lx, ly + 0.02, lz);
  }

  // ==========================================================================
  // 4. EMIT MERGED STATIC MESHES (LOW DRAW CALLS!)
  // ==========================================================================
  const emitBucket = (
    geos: THREE.BufferGeometry[],
    mat: THREE.Material,
    target: THREE.Group,
    castShadow: boolean,
    receiveShadow: boolean,
    addToRaycast = false
  ) => {
    if (geos.length === 0) {
      mat.dispose();
      return;
    }
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) {
      mat.dispose();
      return;
    }
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    target.add(mesh);
    if (addToRaycast) wallMeshes.push(mesh);
    disposables.push(merged, mat);
  };

  const concreteApronColor =
    mapDef.id === 'estate' ? 0x8f8370 : mapDef.id === 'foundry' ? 0x5c626b : 0x767d87;

  emitBucket(
    buckets.roof,
    new THREE.MeshStandardMaterial({ color: theme.roofTint, roughness: 0.85, metalness: 0.14 }),
    roofGroup,
    true,
    true,
    false
  );
  emitBucket(
    buckets.parapet,
    new THREE.MeshStandardMaterial({ color: theme.parapetTint, roughness: 0.78, metalness: 0.1 }),
    roofGroup,
    true,
    true,
    false
  );
  emitBucket(
    buckets.darkSteel,
    new THREE.MeshStandardMaterial({ color: 0x2b313a, roughness: 0.46, metalness: 0.72 }),
    root,
    true,
    true,
    false
  );
  emitBucket(
    buckets.concreteProp,
    new THREE.MeshStandardMaterial({ color: concreteApronColor, roughness: 0.88, metalness: 0.05 }),
    root,
    true,
    true,
    false
  );
  emitBucket(
    buckets.woodFurniture,
    new THREE.MeshStandardMaterial({ color: 0x6b4628, roughness: 0.62, metalness: 0.06 }),
    root,
    true,
    true,
    false
  );
  emitBucket(
    buckets.vehicleBody,
    new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.34, metalness: 0.58 }),
    root,
    true,
    true,
    false
  );
  emitBucket(
    buckets.vehicleGlass,
    new THREE.MeshStandardMaterial({
      color: 0x1a2a3a,
      roughness: 0.1,
      metalness: 0.82,
      envMapIntensity: 1.3,
    }),
    root,
    false,
    false,
    false
  );
  emitBucket(
    buckets.accentRed,
    new THREE.MeshStandardMaterial({ color: 0x8f2424, roughness: 0.72, metalness: 0.05 }),
    root,
    false,
    true,
    false
  );
  emitBucket(
    buckets.accentYellow,
    new THREE.MeshStandardMaterial({ color: 0xc28a12, roughness: 0.66, metalness: 0.08 }),
    root,
    false,
    true,
    false
  );
  emitBucket(
    buckets.accentNavy,
    new THREE.MeshStandardMaterial({ color: 0x264369, roughness: 0.72, metalness: 0.06 }),
    root,
    false,
    true,
    false
  );
  emitBucket(
    buckets.accentGreen,
    new THREE.MeshStandardMaterial({ color: 0x235238, roughness: 0.72, metalness: 0.06 }),
    root,
    false,
    true,
    false
  );
  emitBucket(
    buckets.whitePaint,
    new THREE.MeshStandardMaterial({
      color: 0xdbe2ea,
      roughness: 0.9,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    root,
    false,
    true,
    false
  );
  emitBucket(
    buckets.monitorGlow,
    new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.1,
    }),
    root,
    false,
    false,
    false
  );
  emitBucket(
    buckets.bombYellow,
    new THREE.MeshStandardMaterial({
      color: 0xd99b16,
      roughness: 0.42,
      metalness: 0.35,
    }),
    root,
    true,
    true,
    false
  );

  // ==========================================================================
  // 5. INSTANCED FLUORESCENT CEILING LIGHT FIXTURES (1 DRAW CALL!)
  // ==========================================================================
  if (ceilingLightPositions.length > 0) {
    const lightGeo = new THREE.BoxGeometry(1, 0.05, 1);
    const fixtureEmissive =
      mapDef.id === 'foundry'
        ? 0xffd58a
        : mapDef.id === 'estate' || mapDef.id === 'observatory'
          ? 0xffe8c2
          : mapDef.id === 'labyrinth'
            ? 0xfcd34d
            : 0xf8fafc;
    const lightMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: fixtureEmissive,
      emissiveIntensity: 1.65,
      roughness: 0.18,
      metalness: 0.08,
    });
    const inst = new THREE.InstancedMesh(lightGeo, lightMat, ceilingLightPositions.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < ceilingLightPositions.length; i++) {
      const [lx, ly, lz, sx, sz] = ceilingLightPositions[i];
      dummy.position.set(lx, ly, lz);
      dummy.scale.set(sx, 1, sz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.matrixAutoUpdate = false;
    inst.updateMatrix();
    root.add(inst);
    disposables.push(inst, lightGeo, lightMat);
  }

  return { roofGroup };
}
