import type { DroneVent, MapId, PickupKind, TeamId } from './types.ts';

export type ArenaBoxKind =
  | 'wall'
  | 'pillar'
  | 'cover'
  | 'platform'
  | 'base_arch'
  | 'floor_slab'
  | 'soft_wall'
  | 'soft_floor'
  | 'hatch'
  | 'barricade'
  | 'light_prop'
  | 'glass';

export interface ArenaBox {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  kind: ArenaBoxKind;
  team?: TeamId;
  walkableTop?: boolean;
  maxHp?: number;
}

export interface ArenaRamp {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  axis: 'x' | 'z';
  lowY: number;
  highY: number;
  highEnd: 'min' | 'max';
}

export interface ObjectiveSite {
  id: string;
  code: 'A' | 'B';
  label: string;
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface SpawnPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface NamedSpawnPoint {
  id: string;
  label: string;
  side: 'cobalt' | 'crimson';
  floorLabel: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface RappelAnchor {
  id: string;
  label: string;
  /** Ground base coordinate just outside the exterior wall */
  x: number;
  z: number;
  bottomY: number;
  topY: number;
  /** Top landing coordinate onto 2F terrace / balcony / window ledge */
  topX: number;
  topZ: number;
  /** Outward wall normal (facing away from building) */
  normalX: number;
  normalZ: number;
}

export interface PickupPad {
  id: string;
  kind: PickupKind;
  x: number;
  y: number;
  z: number;
}

export interface NavNode {
  id: string;
  x: number;
  y: number;
  z: number;
  neighbors: string[];
}

export interface RoomAnnotation {
  label: string;
  x: number;
  z: number;
  floor: '1F' | '2F' | 'EXT';
}

export interface RoomVolume {
  label: string;
  floor: '1F' | '2F' | 'EXT';
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ObjectiveSitePair {
  id: string;
  label: string;
  floorLabel: string;
  sites: [ObjectiveSite, ObjectiveSite];
  defenderSpawns: NamedSpawnPoint[];
}

export interface BuildingBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface MapDefinition {
  id: MapId;
  name: string;
  subtitle: string;
  environmentTag: string;
  accentHex: string;
  prepBarrierAbsX: number;
  buildingBounds?: BuildingBounds;
  droneVents?: DroneVent[];
  boxes: ArenaBox[];
  ramps: ArenaRamp[];
  objectiveSites: ObjectiveSite[];
  sitePairs: ObjectiveSitePair[];
  cobaltSpawns: NamedSpawnPoint[];
  crimsonSpawns: NamedSpawnPoint[];
  rappels: RappelAnchor[];
  pickups: PickupPad[];
  navNodes: NavNode[];
  rooms: RoomAnnotation[];
  roomVolumes?: RoomVolume[];
}

function makePerimeterWalls(): ArenaBox[] {
  return [
    { id: 'wall-n', minX: -43, maxX: 43, minY: 0, maxY: 9, minZ: -43, maxZ: -42, kind: 'wall' },
    { id: 'wall-s', minX: -43, maxX: 43, minY: 0, maxY: 9, minZ: 42, maxZ: 43, kind: 'wall' },
    { id: 'wall-w', minX: -43, maxX: -42, minY: 0, maxY: 9, minZ: -42, maxZ: 42, kind: 'wall' },
    { id: 'wall-e', minX: 42, maxX: 43, minY: 0, maxY: 9, minZ: -42, maxZ: 42, kind: 'wall' },
  ];
}

// ============================================================================
// MAP 1: SOVEREIGN ANNEX (2-Story Diplomatic Compound + Courtyard + Rappels)
// ============================================================================
const ANNEX_BOXES: ArenaBox[] = [
  ...makePerimeterWalls(),

  // Exterior Courtyard Cover (West & East Approaches)
  { id: 'anx-ext-w1', minX: -31, maxX: -29, minY: 0, maxY: 1.5, minZ: -11, maxZ: -5, kind: 'cover', team: 'cobalt' },
  { id: 'anx-ext-w2', minX: -31, maxX: -29, minY: 0, maxY: 1.5, minZ: 5, maxZ: 11, kind: 'cover', team: 'cobalt' },
  { id: 'anx-ext-n1', minX: -7, maxX: 7, minY: 0, maxY: 1.6, minZ: -31, maxZ: -29, kind: 'cover' },
  { id: 'anx-ext-s1', minX: -7, maxX: 7, minY: 0, maxY: 1.6, minZ: 29, maxZ: 31, kind: 'cover' },
  { id: 'anx-ext-e1', minX: 29, maxX: 31, minY: 0, maxY: 1.5, minZ: -11, maxZ: -5, kind: 'cover', team: 'crimson' },
  { id: 'anx-ext-e2', minX: 29, maxX: 31, minY: 0, maxY: 1.5, minZ: 5, maxZ: 11, kind: 'cover', team: 'crimson' },

  // Building Exterior 1F Shell (x: [-20, 20], z: [-18, 18], H: 3.4 cleanly supporting 2F slab at 3.4..3.8)
  // West Facade (x = -20..-19.2): Front Lobby Door (-2.2..2.2), Soft Breach (-10..-6), Glass Window (6..11)
  { id: 'anx-w-nw', minX: -20, maxX: -19.2, minY: 0, maxY: 3.4, minZ: -18, maxZ: -10, kind: 'wall' },
  { id: 'anx-soft-w1', minX: -20, maxX: -19.2, minY: 0, maxY: 3.4, minZ: -10, maxZ: -6, kind: 'soft_wall', maxHp: 140 },
  { id: 'anx-w-mw', minX: -20, maxX: -19.2, minY: 0, maxY: 3.4, minZ: -6, maxZ: -2.2, kind: 'wall' },
  { id: 'anx-w-doorhdr', minX: -20, maxX: -19.2, minY: 2.75, maxY: 3.4, minZ: -2.2, maxZ: 2.2, kind: 'wall' },
  { id: 'anx-w-ms', minX: -20, maxX: -19.2, minY: 0, maxY: 3.4, minZ: 2.2, maxZ: 6, kind: 'wall' },
  { id: 'anx-glass-w1', minX: -19.8, maxX: -19.4, minY: 0, maxY: 2.8, minZ: 6, maxZ: 11, kind: 'glass', maxHp: 30 },
  { id: 'anx-w-glhdr', minX: -20, maxX: -19.2, minY: 2.8, maxY: 3.4, minZ: 6, maxZ: 11, kind: 'wall' },
  { id: 'anx-w-sw', minX: -20, maxX: -19.2, minY: 0, maxY: 3.4, minZ: 11, maxZ: 18, kind: 'wall' },

  // East Facade (x = 19.2..20): East Rear Door (-2.2..2.2), Glass Window (-11..-6), Soft Breach (6..10)
  { id: 'anx-e-nw', minX: 19.2, maxX: 20, minY: 0, maxY: 3.4, minZ: -18, maxZ: -11, kind: 'wall' },
  { id: 'anx-glass-e1', minX: 19.4, maxX: 19.8, minY: 0, maxY: 2.8, minZ: -11, maxZ: -6, kind: 'glass', maxHp: 30 },
  { id: 'anx-e-glhdr', minX: 19.2, maxX: 20, minY: 2.8, maxY: 3.4, minZ: -11, maxZ: -6, kind: 'wall' },
  { id: 'anx-e-mw', minX: 19.2, maxX: 20, minY: 0, maxY: 3.4, minZ: -6, maxZ: -2.2, kind: 'wall' },
  { id: 'anx-e-doorhdr', minX: 19.2, maxX: 20, minY: 2.75, maxY: 3.4, minZ: -2.2, maxZ: 2.2, kind: 'wall' },
  { id: 'anx-e-ms', minX: 19.2, maxX: 20, minY: 0, maxY: 3.4, minZ: 2.2, maxZ: 6, kind: 'wall' },
  { id: 'anx-soft-e1', minX: 19.2, maxX: 20, minY: 0, maxY: 3.4, minZ: 6, maxZ: 10, kind: 'soft_wall', maxHp: 140 },
  { id: 'anx-e-sw', minX: 19.2, maxX: 20, minY: 0, maxY: 3.4, minZ: 10, maxZ: 18, kind: 'wall' },

  // North Facade (z = -18..-17.2): North Door (-2.2..2.2), Soft Wall (-13..-9), Glass (8..13)
  { id: 'anx-n-w', minX: -19.2, maxX: -13, minY: 0, maxY: 3.4, minZ: -18, maxZ: -17.2, kind: 'wall' },
  { id: 'anx-soft-n1', minX: -13, maxX: -9, minY: 0, maxY: 3.4, minZ: -18, maxZ: -17.2, kind: 'soft_wall', maxHp: 140 },
  { id: 'anx-n-m1', minX: -9, maxX: -2.2, minY: 0, maxY: 3.4, minZ: -18, maxZ: -17.2, kind: 'wall' },
  { id: 'anx-n-doorhdr', minX: -2.2, maxX: 2.2, minY: 2.75, maxY: 3.4, minZ: -18, maxZ: -17.2, kind: 'wall' },
  { id: 'anx-n-m2', minX: 2.2, maxX: 8, minY: 0, maxY: 3.4, minZ: -18, maxZ: -17.2, kind: 'wall' },
  { id: 'anx-glass-n1', minX: 8, maxX: 13, minY: 0, maxY: 2.8, minZ: -17.8, maxZ: -17.4, kind: 'glass', maxHp: 30 },
  { id: 'anx-n-glhdr', minX: 8, maxX: 13, minY: 2.8, maxY: 3.4, minZ: -18, maxZ: -17.2, kind: 'wall' },
  { id: 'anx-n-e', minX: 13, maxX: 19.2, minY: 0, maxY: 3.4, minZ: -18, maxZ: -17.2, kind: 'wall' },

  // South Facade (z = 17.2..18): South Door (-2.2..2.2), Glass (-13..-8), Soft Wall (9..13)
  { id: 'anx-s-w', minX: -19.2, maxX: -13, minY: 0, maxY: 3.4, minZ: 17.2, maxZ: 18, kind: 'wall' },
  { id: 'anx-glass-s1', minX: -13, maxX: -8, minY: 0, maxY: 2.8, minZ: 17.4, maxZ: 17.8, kind: 'glass', maxHp: 30 },
  { id: 'anx-s-glhdr', minX: -13, maxX: -8, minY: 2.8, maxY: 3.4, minZ: 17.2, maxZ: 18, kind: 'wall' },
  { id: 'anx-s-m1', minX: -8, maxX: -2.2, minY: 0, maxY: 3.4, minZ: 17.2, maxZ: 18, kind: 'wall' },
  { id: 'anx-s-doorhdr', minX: -2.2, maxX: 2.2, minY: 2.75, maxY: 3.4, minZ: 17.2, maxZ: 18, kind: 'wall' },
  { id: 'anx-s-m2', minX: 2.2, maxX: 9, minY: 0, maxY: 3.4, minZ: 17.2, maxZ: 18, kind: 'wall' },
  { id: 'anx-soft-s1', minX: 9, maxX: 13, minY: 0, maxY: 3.4, minZ: 17.2, maxZ: 18, kind: 'soft_wall', maxHp: 140 },
  { id: 'anx-s-e', minX: 13, maxX: 19.2, minY: 0, maxY: 3.4, minZ: 17.2, maxZ: 18, kind: 'wall' },

  // Interior 1F Room Partitions (Archive Room + Security Hall + Atrium)
  // West Wing divider (x = -7.5): doorway (-2..2) and soft breach (-11..-7)
  { id: 'anx-int-w1', minX: -7.8, maxX: -7.2, minY: 0, maxY: 3.4, minZ: -17.2, maxZ: -11, kind: 'wall' },
  { id: 'anx-soft-int1', minX: -7.8, maxX: -7.2, minY: 0, maxY: 3.4, minZ: -11, maxZ: -7, kind: 'soft_wall', maxHp: 140 },
  { id: 'anx-int-w2', minX: -7.8, maxX: -7.2, minY: 0, maxY: 3.4, minZ: -7, maxZ: -2, kind: 'wall' },
  { id: 'anx-int-w3', minX: -7.8, maxX: -7.2, minY: 0, maxY: 3.4, minZ: 2, maxZ: 11, kind: 'wall' },

  // East Wing divider (x = 7.5): doorway (-2..2), retake doorway (-14..-11), rotation soft wall (-11..-7), and glass partition (6..11)
  { id: 'anx-int-e1a', minX: 7.2, maxX: 7.8, minY: 0, maxY: 3.4, minZ: -17.2, maxZ: -14, kind: 'wall' },
  { id: 'anx-soft-rot-e1', minX: 7.2, maxX: 7.8, minY: 0, maxY: 3.4, minZ: -11, maxZ: -7, kind: 'soft_wall', maxHp: 140 },
  { id: 'anx-int-e1b', minX: 7.2, maxX: 7.8, minY: 0, maxY: 3.4, minZ: -7, maxZ: -2, kind: 'wall' },
  { id: 'anx-soft-int4', minX: 7.2, maxX: 7.8, minY: 0, maxY: 3.4, minZ: 2, maxZ: 6, kind: 'soft_wall', maxHp: 140 },
  { id: 'anx-glass-int1', minX: 7.3, maxX: 7.7, minY: 0, maxY: 2.8, minZ: 6, maxZ: 11, kind: 'glass', maxHp: 30 },
  { id: 'anx-int-e3', minX: 7.2, maxX: 7.8, minY: 0, maxY: 3.4, minZ: 11, maxZ: 17.2, kind: 'wall' },

  // Archive Room South Partition (z = -6.5) with doorway (-2..2) & soft walls (-6..-2, 2..6)
  { id: 'anx-int-n1', minX: -7.2, maxX: -6.0, minY: 0, maxY: 3.4, minZ: -6.8, maxZ: -6.2, kind: 'wall' },
  { id: 'anx-soft-int3', minX: -6.0, maxX: -2.0, minY: 0, maxY: 3.4, minZ: -6.8, maxZ: -6.2, kind: 'soft_wall', maxHp: 140 },
  { id: 'anx-soft-int2', minX: 2, maxX: 6, minY: 0, maxY: 3.4, minZ: -6.8, maxZ: -6.2, kind: 'soft_wall', maxHp: 140 },

  // Interior Cover Desks / Pillars (1F) — split with clean center walkways so nav edges never jam!
  { id: 'anx-desk-a1w', minX: -3.2, maxX: -1.1, minY: 0, maxY: 1.25, minZ: -12.5, maxZ: -11.3, kind: 'cover' },
  { id: 'anx-desk-a1e', minX: 1.1, maxX: 3.2, minY: 0, maxY: 1.25, minZ: -12.5, maxZ: -11.3, kind: 'cover' },
  { id: 'anx-atrium-cov-sw', minX: -4.8, maxX: -2.4, minY: 0, maxY: 1.45, minZ: 4.2, maxZ: 5.4, kind: 'cover' },
  { id: 'anx-atrium-cov-se', minX: 2.4, maxX: 4.8, minY: 0, maxY: 1.45, minZ: 4.2, maxZ: 5.4, kind: 'cover' },
  { id: 'anx-desk-c1n', minX: -14, maxX: -11.5, minY: 0, maxY: 1.4, minZ: -5.4, maxZ: -1.8, kind: 'cover' },
  { id: 'anx-desk-c1s', minX: -14, maxX: -11.5, minY: 0, maxY: 1.4, minZ: 1.8, maxZ: 5.4, kind: 'cover' },
  { id: 'anx-desk-e1n', minX: 11.5, maxX: 14, minY: 0, maxY: 1.4, minZ: -5.4, maxZ: -1.8, kind: 'cover' },
  { id: 'anx-desk-e1s', minX: 11.5, maxX: 14, minY: 0, maxY: 1.4, minZ: 1.8, maxZ: 5.4, kind: 'cover' },

  // Interior Doorway Barricade & Destructible Ceiling Light (1F)
  { id: 'anx-bar-1', minX: 7.4, maxX: 7.6, minY: 0, maxY: 2.75, minZ: -2, maxZ: 2, kind: 'barricade', maxHp: 90 },
  { id: 'anx-light-1', minX: -0.8, maxX: 0.8, minY: 3.1, maxY: 3.35, minZ: -0.4, maxZ: 0.4, kind: 'light_prop', maxHp: 15 },

  // 2F Floor Slabs, Hatches & Soft Floor (y = 3.4..3.8, strictly non-overlapping flush seams!)
  { id: 'anx-slab-north', minX: -20, maxX: 20, minY: 3.4, maxY: 3.8, minZ: -18, maxZ: -14, kind: 'floor_slab', walkableTop: true },
  { id: 'anx-slab-hr-w', minX: -20, maxX: -2, minY: 3.4, maxY: 3.8, minZ: -14, maxZ: -11.8, kind: 'floor_slab', walkableTop: true },
  { id: 'anx-hatch-archive', minX: -2, maxX: 0.2, minY: 3.4, maxY: 3.8, minZ: -14, maxZ: -11.8, kind: 'hatch', walkableTop: true, maxHp: 90 },
  { id: 'anx-slab-hr-m', minX: 0.2, maxX: 12, minY: 3.4, maxY: 3.8, minZ: -14, maxZ: -11.8, kind: 'floor_slab', walkableTop: true },
  { id: 'anx-hatch-east', minX: 12, maxX: 14.2, minY: 3.4, maxY: 3.8, minZ: -14, maxZ: -11.8, kind: 'hatch', walkableTop: true, maxHp: 90 },
  { id: 'anx-slab-hr-e', minX: 14.2, maxX: 20, minY: 3.4, maxY: 3.8, minZ: -14, maxZ: -11.8, kind: 'floor_slab', walkableTop: true },
  { id: 'anx-slab-mid-n', minX: -20, maxX: 20, minY: 3.4, maxY: 3.8, minZ: -11.8, maxZ: -2, kind: 'floor_slab', walkableTop: true },
  { id: 'anx-slab-sf-w', minX: -20, maxX: -3, minY: 3.4, maxY: 3.8, minZ: -2, maxZ: 2, kind: 'floor_slab', walkableTop: true },
  { id: 'anx-soft-floor-1', minX: -3, maxX: 3, minY: 3.4, maxY: 3.8, minZ: -2, maxZ: 2, kind: 'soft_floor', walkableTop: true, maxHp: 220 },
  { id: 'anx-slab-sf-e', minX: 3, maxX: 20, minY: 3.4, maxY: 3.8, minZ: -2, maxZ: 2, kind: 'floor_slab', walkableTop: true },
  { id: 'anx-slab-mid-s', minX: -20, maxX: 20, minY: 3.4, maxY: 3.8, minZ: 2, maxZ: 7.5, kind: 'floor_slab', walkableTop: true },
  { id: 'anx-slab-south', minX: -7.5, maxX: 7.5, minY: 3.4, maxY: 3.8, minZ: 7.5, maxZ: 18, kind: 'floor_slab', walkableTop: true },
  { id: 'anx-balc-w', minX: -22.2, maxX: -20, minY: 3.4, maxY: 3.8, minZ: -7.5, maxZ: 7.5, kind: 'floor_slab', walkableTop: true },
  { id: 'anx-balc-e', minX: 20, maxX: 22.2, minY: 3.4, maxY: 3.8, minZ: -7.5, maxZ: 7.5, kind: 'floor_slab', walkableTop: true },

  // 2F Walls, Glass Windows & Soft Breach Panels (y = 3.8..7.2)
  // West 2F Balcony Wall (with wide glass window -3..3)
  { id: 'anx-2f-w1', minX: -20, maxX: -19.2, minY: 3.8, maxY: 7.2, minZ: -18, maxZ: -3, kind: 'wall' },
  { id: 'anx-glass-2fw', minX: -19.8, maxX: -19.4, minY: 3.8, maxY: 6.4, minZ: -3, maxZ: 3, kind: 'glass', maxHp: 30 },
  { id: 'anx-2f-w2', minX: -20, maxX: -19.2, minY: 3.8, maxY: 7.2, minZ: 3, maxZ: 18, kind: 'wall' },

  // East 2F Balcony Wall (with wide glass window -3..3)
  { id: 'anx-2f-e1', minX: 19.2, maxX: 20, minY: 3.8, maxY: 7.2, minZ: -18, maxZ: -3, kind: 'wall' },
  { id: 'anx-glass-2fe', minX: 19.4, maxX: 19.8, minY: 3.8, maxY: 6.4, minZ: -3, maxZ: 3, kind: 'glass', maxHp: 30 },
  { id: 'anx-2f-e2', minX: 19.2, maxX: 20, minY: 3.8, maxY: 7.2, minZ: 3, maxZ: 18, kind: 'wall' },

  // 2F North Wall (split around exterior rappel windows at -13.5..-10.5 and 9..12) & South Parapet
  { id: 'anx-2f-n1', minX: -19.2, maxX: -13.5, minY: 3.8, maxY: 7.2, minZ: -18, maxZ: -17.2, kind: 'wall' },
  { id: 'anx-glass-2fn1', minX: -13.5, maxX: -10.5, minY: 3.8, maxY: 6.4, minZ: -17.8, maxZ: -17.4, kind: 'glass', maxHp: 30 },
  { id: 'anx-2f-n2', minX: -10.5, maxX: 9, minY: 3.8, maxY: 7.2, minZ: -18, maxZ: -17.2, kind: 'wall' },
  { id: 'anx-glass-2fn2', minX: 9, maxX: 12, minY: 3.8, maxY: 6.4, minZ: -17.8, maxZ: -17.4, kind: 'glass', maxHp: 30 },
  { id: 'anx-2f-n3', minX: 12, maxX: 19.2, minY: 3.8, maxY: 7.2, minZ: -18, maxZ: -17.2, kind: 'wall' },
  { id: 'anx-2f-s', minX: -7.5, maxX: 7.5, minY: 3.8, maxY: 5.0, minZ: 17.2, maxZ: 18, kind: 'cover' },
  { id: 'anx-glass-2fs1', minX: -12, maxX: -9, minY: 3.8, maxY: 6.4, minZ: 17.4, maxZ: 17.8, kind: 'glass', maxHp: 30 },
  { id: 'anx-glass-2fs2', minX: 10.5, maxX: 13.5, minY: 3.8, maxY: 6.4, minZ: 17.4, maxZ: 17.8, kind: 'glass', maxHp: 30 },

  // 2F Interior Executive Room Partition (around Site B at (0, 3.8, 0))
  { id: 'anx-soft-2f-w', minX: -8.5, maxX: -7.9, minY: 3.8, maxY: 7.0, minZ: -5, maxZ: 1, kind: 'soft_wall', maxHp: 140 },
  { id: 'anx-2f-int-w', minX: -8.5, maxX: -7.9, minY: 3.8, maxY: 7.0, minZ: 4.5, maxZ: 7.5, kind: 'wall' },
  { id: 'anx-soft-2f-e', minX: 7.9, maxX: 8.5, minY: 3.8, maxY: 7.0, minZ: -5, maxZ: 1, kind: 'soft_wall', maxHp: 140 },
  { id: 'anx-2f-int-e', minX: 7.9, maxX: 8.5, minY: 3.8, maxY: 7.0, minZ: 4.5, maxZ: 7.5, kind: 'wall' },
  { id: 'anx-2f-cover-n', minX: -2.2, maxX: 2.2, minY: 3.8, maxY: 5.05, minZ: -7.2, maxZ: -6.2, kind: 'cover' },
  { id: 'anx-2f-cover-b', minX: -2.2, maxX: 2.2, minY: 3.8, maxY: 5.05, minZ: 3.2, maxZ: 4.2, kind: 'cover' },
];

const ANNEX_RAMPS: ArenaRamp[] = [
  // West Interior Staircase (x: [-17.5, -8.5], z: [10.5, 14.5], climbs East up to x=-7.5 slab!)
  { id: 'anx-stair-w', minX: -17.5, maxX: -7.5, minZ: 10.5, maxZ: 14.5, axis: 'x', lowY: 0, highY: 3.8, highEnd: 'max' },
  // East Interior Staircase (x: [7.5, 17.5], z: [10.5, 14.5], climbs West up to x=7.5 slab!)
  { id: 'anx-stair-e', minX: 7.5, maxX: 17.5, minZ: 10.5, maxZ: 14.5, axis: 'x', lowY: 0, highY: 3.8, highEnd: 'min' },
];

// ============================================================================
// MAP 2: AEGIS FOUNDRY (Multi-Bay Industrial Plant + Gantry + Rappel Towers)
// ============================================================================
const FOUNDRY_BOXES: ArenaBox[] = [
  ...makePerimeterWalls(),

  // Exterior Yard Cover — split with 4.4m center approach lane so West/East spawns never stall
  { id: 'fnd-ext-w1n', minX: -32, maxX: -30, minY: 0, maxY: 1.7, minZ: -10, maxZ: -2.2, kind: 'cover', team: 'cobalt' },
  { id: 'fnd-ext-w1s', minX: -32, maxX: -30, minY: 0, maxY: 1.7, minZ: 2.2, maxZ: 10, kind: 'cover', team: 'cobalt' },
  { id: 'fnd-ext-e1n', minX: 30, maxX: 32, minY: 0, maxY: 1.7, minZ: -10, maxZ: -2.2, kind: 'cover', team: 'crimson' },
  { id: 'fnd-ext-e1s', minX: 30, maxX: 32, minY: 0, maxY: 1.7, minZ: 2.2, maxZ: 10, kind: 'cover', team: 'crimson' },

  // Foundry Shell (x: [-22, 22], z: [-19, 19], H: 3.4 cleanly supporting 2F mezzanine at 3.4..3.8)
  // West Wall: North Door (-13..-9), Center Soft Wall (-4..4), South Door (9..13)
  { id: 'fnd-w1', minX: -22, maxX: -21.2, minY: 0, maxY: 3.4, minZ: -19, maxZ: -13, kind: 'wall' },
  { id: 'fnd-w2', minX: -22, maxX: -21.2, minY: 0, maxY: 3.4, minZ: -9, maxZ: -4, kind: 'wall' },
  { id: 'fnd-soft-w', minX: -22, maxX: -21.2, minY: 0, maxY: 3.4, minZ: -4, maxZ: 4, kind: 'soft_wall', maxHp: 140 },
  { id: 'fnd-w3', minX: -22, maxX: -21.2, minY: 0, maxY: 3.4, minZ: 4, maxZ: 9, kind: 'wall' },
  { id: 'fnd-w4', minX: -22, maxX: -21.2, minY: 0, maxY: 3.4, minZ: 13, maxZ: 19, kind: 'wall' },

  // East Wall: North Door (-13..-9), Center Soft Wall (-4..4), South Door (9..13)
  { id: 'fnd-e1', minX: 21.2, maxX: 22, minY: 0, maxY: 3.4, minZ: -19, maxZ: -13, kind: 'wall' },
  { id: 'fnd-e2', minX: 21.2, maxX: 22, minY: 0, maxY: 3.4, minZ: -9, maxZ: -4, kind: 'wall' },
  { id: 'fnd-soft-e', minX: 21.2, maxX: 22, minY: 0, maxY: 3.4, minZ: -4, maxZ: 4, kind: 'soft_wall', maxHp: 140 },
  { id: 'fnd-e3', minX: 21.2, maxX: 22, minY: 0, maxY: 3.4, minZ: 4, maxZ: 9, kind: 'wall' },
  { id: 'fnd-e4', minX: 21.2, maxX: 22, minY: 0, maxY: 3.4, minZ: 13, maxZ: 19, kind: 'wall' },

  // North & South Walls with Glass Loading Windows & Doors
  { id: 'fnd-n1', minX: -21.2, maxX: -12, minY: 0, maxY: 3.4, minZ: -19, maxZ: -18.2, kind: 'wall' },
  { id: 'fnd-glass-n', minX: -12, maxX: -6, minY: 0, maxY: 2.8, minZ: -18.8, maxZ: -18.4, kind: 'glass', maxHp: 30 },
  { id: 'fnd-n2', minX: -6, maxX: -2.2, minY: 0, maxY: 3.4, minZ: -19, maxZ: -18.2, kind: 'wall' },
  { id: 'fnd-n3', minX: 2.2, maxX: 12, minY: 0, maxY: 3.4, minZ: -19, maxZ: -18.2, kind: 'wall' },
  { id: 'fnd-soft-n', minX: 12, maxX: 17, minY: 0, maxY: 3.4, minZ: -19, maxZ: -18.2, kind: 'soft_wall', maxHp: 140 },
  { id: 'fnd-n4', minX: 17, maxX: 21.2, minY: 0, maxY: 3.4, minZ: -19, maxZ: -18.2, kind: 'wall' },

  { id: 'fnd-s1', minX: -21.2, maxX: -17, minY: 0, maxY: 3.4, minZ: 18.2, maxZ: 19, kind: 'wall' },
  { id: 'fnd-soft-s', minX: -17, maxX: -12, minY: 0, maxY: 3.4, minZ: 18.2, maxZ: 19, kind: 'soft_wall', maxHp: 140 },
  { id: 'fnd-s2', minX: -12, maxX: -2.2, minY: 0, maxY: 3.4, minZ: 18.2, maxZ: 19, kind: 'wall' },
  { id: 'fnd-s3', minX: 2.2, maxX: 6, minY: 0, maxY: 3.4, minZ: 18.2, maxZ: 19, kind: 'wall' },
  { id: 'fnd-glass-s', minX: 6, maxX: 12, minY: 0, maxY: 2.8, minZ: 18.4, maxZ: 18.8, kind: 'glass', maxHp: 30 },
  { id: 'fnd-s4', minX: 12, maxX: 21.2, minY: 0, maxY: 3.4, minZ: 18.2, maxZ: 19, kind: 'wall' },

  // Interior Foundry Bulkheads & Smelting Pillars (clear of fnd-stair-mid)
  { id: 'fnd-pil-1', minX: -14.8, maxX: -12.4, minY: 0, maxY: 3.4, minZ: -8.5, maxZ: -6.2, kind: 'pillar' },
  { id: 'fnd-pil-2', minX: 7.5, maxX: 10, minY: 0, maxY: 3.4, minZ: -7.5, maxZ: -5, kind: 'pillar' },
  { id: 'fnd-pil-3', minX: -10, maxX: -7.5, minY: 0, maxY: 3.4, minZ: 5, maxZ: 7.5, kind: 'pillar' },
  { id: 'fnd-pil-4', minX: 7.5, maxX: 10, minY: 0, maxY: 3.4, minZ: 5, maxZ: 7.5, kind: 'pillar' },
  { id: 'fnd-soft-mid1', minX: -3.5, maxX: 3.5, minY: 0, maxY: 3.4, minZ: -6, maxZ: -5.4, kind: 'soft_wall', maxHp: 140 },
  // Interior Turbine Core soft walls for real defender reinforcements & CQB cover spacing
  { id: 'fnd-soft-core-w', minX: -6.8, maxX: -6.2, minY: 0, maxY: 3.4, minZ: -5.2, maxZ: -1.2, kind: 'soft_wall', maxHp: 140 },
  { id: 'fnd-soft-core-e', minX: 6.2, maxX: 6.8, minY: 0, maxY: 3.4, minZ: -5.2, maxZ: -1.2, kind: 'soft_wall', maxHp: 140 },
  { id: 'fnd-soft-core-s', minX: -3.2, maxX: 3.2, minY: 0, maxY: 3.4, minZ: 6.0, maxZ: 6.6, kind: 'soft_wall', maxHp: 140 },
  { id: 'fnd-cov-core-sw', minX: -3.4, maxX: -1.3, minY: 0, maxY: 1.45, minZ: 3.0, maxZ: 4.2, kind: 'cover' },
  { id: 'fnd-cov-core-se', minX: 1.3, maxX: 3.4, minY: 0, maxY: 1.45, minZ: 3.0, maxZ: 4.2, kind: 'cover' },
  // Anchor cover flanking Turbine Core so Foundry defenders aren't exposed in open bay
  { id: 'fnd-cov-core-w', minX: -4.2, maxX: -2.8, minY: 0, maxY: 1.5, minZ: -2.2, maxZ: 1.8, kind: 'cover' },
  { id: 'fnd-cov-core-e', minX: 2.8, maxX: 4.2, minY: 0, maxY: 1.85, minZ: -2.2, maxZ: 1.8, kind: 'cover' },
  // North Loading defender anchor cover (clear of North Door x=-2.2..2.2 & n-door nav node at (0,0,-15))
  { id: 'fnd-cov-load', minX: 1.2, maxX: 4.2, minY: 0, maxY: 1.4, minZ: -15.5, maxZ: -14.5, kind: 'cover' },

  // Foundry Interior Cover, Doorway Barricades & Ceiling Light
  { id: 'fnd-core-baffle-w', minX: -6.8, maxX: -6.2, minY: 0, maxY: 2.2, minZ: 0.8, maxZ: 4.8, kind: 'wall' },
  { id: 'fnd-core-baffle-e', minX: 5.8, maxX: 6.4, minY: 0, maxY: 2.4, minZ: -0.2, maxZ: 3.8, kind: 'wall' },
  { id: 'fnd-cov-core-n', minX: 1.8, maxX: 4.4, minY: 0, maxY: 1.65, minZ: -8.6, maxZ: -7.6, kind: 'cover' },
  { id: 'fnd-bar-nw', minX: -21.7, maxX: -21.5, minY: 0, maxY: 2.75, minZ: -13, maxZ: -9, kind: 'barricade', maxHp: 90 },
  { id: 'fnd-bar-sw', minX: -21.7, maxX: -21.5, minY: 0, maxY: 2.75, minZ: 9, maxZ: 13, kind: 'barricade', maxHp: 90 },
  { id: 'fnd-light-1', minX: -0.8, maxX: 0.8, minY: 3.1, maxY: 3.35, minZ: -10.4, maxZ: -9.6, kind: 'light_prop', maxHp: 15 },

  // 2F Control Mezzanine Slabs, Hatches & Soft Floor (strictly non-overlapping flush seams)
  { id: 'fnd-slab-n-back', minX: -22, maxX: 22, minY: 3.4, maxY: 3.8, minZ: -19, maxZ: -15, kind: 'floor_slab', walkableTop: true },
  { id: 'fnd-slab-n-w', minX: -22, maxX: -1, minY: 3.4, maxY: 3.8, minZ: -15, maxZ: -12.8, kind: 'floor_slab', walkableTop: true },
  { id: 'fnd-hatch-north', minX: -1, maxX: 1.2, minY: 3.4, maxY: 3.8, minZ: -15, maxZ: -12.8, kind: 'hatch', walkableTop: true, maxHp: 90 },
  { id: 'fnd-slab-n-m', minX: 1.2, maxX: 14, minY: 3.4, maxY: 3.8, minZ: -15, maxZ: -12.8, kind: 'floor_slab', walkableTop: true },
  { id: 'fnd-hatch-east', minX: 14, maxX: 16.2, minY: 3.4, maxY: 3.8, minZ: -15, maxZ: -12.8, kind: 'hatch', walkableTop: true, maxHp: 90 },
  { id: 'fnd-slab-n-e', minX: 16.2, maxX: 22, minY: 3.4, maxY: 3.8, minZ: -15, maxZ: -12.8, kind: 'floor_slab', walkableTop: true },
  { id: 'fnd-slab-n-fw', minX: -22, maxX: -4, minY: 3.4, maxY: 3.8, minZ: -12.8, maxZ: -6, kind: 'floor_slab', walkableTop: true },
  { id: 'fnd-soft-floor-1', minX: -4, maxX: 4, minY: 3.4, maxY: 3.8, minZ: -12.8, maxZ: -6, kind: 'soft_floor', walkableTop: true, maxHp: 220 },
  { id: 'fnd-slab-n-fe', minX: 4, maxX: 22, minY: 3.4, maxY: 3.8, minZ: -12.8, maxZ: -6, kind: 'floor_slab', walkableTop: true },
  { id: 'fnd-slab-w', minX: -22, maxX: -12, minY: 3.4, maxY: 3.8, minZ: -6, maxZ: 9, kind: 'floor_slab', walkableTop: true },
  { id: 'fnd-slab-e', minX: 12, maxX: 22, minY: 3.4, maxY: 3.8, minZ: -6, maxZ: 9, kind: 'floor_slab', walkableTop: true },
  // 2F North Control Room Glass Observation Wall (looking over 1F Turbine Floor!)
  { id: 'fnd-glass-2f-obs', minX: -7, maxX: 7, minY: 3.8, maxY: 6.6, minZ: -6.4, maxZ: -6.0, kind: 'glass', maxHp: 30 },
  // Split 2F North wall cleanly around the (-4..4) rappel glass breach window!
  { id: 'fnd-2f-wall-nw', minX: -21.2, maxX: -4, minY: 3.8, maxY: 7.0, minZ: -19, maxZ: -18.2, kind: 'wall' },
  { id: 'fnd-2f-wall-ne', minX: 4, maxX: 21.2, minY: 3.8, maxY: 7.0, minZ: -19, maxZ: -18.2, kind: 'wall' },
  { id: 'fnd-2f-wall-nhdr', minX: -4, maxX: 4, minY: 6.4, maxY: 7.0, minZ: -19, maxZ: -18.2, kind: 'wall' },
  { id: 'fnd-2f-soft-n', minX: -4, maxX: 4, minY: 3.8, maxY: 7.0, minZ: -13, maxZ: -12.4, kind: 'soft_wall', maxHp: 140 },
  // 2F Overlook defender anchor cover watching West Catwalk & Central Gantry Stair
  { id: 'fnd-2f-cov-w', minX: -5.6, maxX: -4.4, minY: 3.8, maxY: 5.45, minZ: -11.4, maxZ: -9.0, kind: 'cover' },
  { id: 'fnd-2f-cov-e', minX: 4.4, maxX: 5.6, minY: 3.8, maxY: 5.45, minZ: -11.6, maxZ: -8.4, kind: 'cover' },
  // 2F Rappel Landing Terrace (flush with north exterior wall at z = -19) + West/East 2F rappel windows
  { id: 'fnd-balc-n', minX: -6, maxX: 6, minY: 3.4, maxY: 3.8, minZ: -21.5, maxZ: -19, kind: 'floor_slab', walkableTop: true },
  { id: 'fnd-glass-2fn', minX: -4, maxX: 4, minY: 3.8, maxY: 6.4, minZ: -18.8, maxZ: -18.4, kind: 'glass', maxHp: 30 },
  { id: 'fnd-glass-2fw', minX: -21.8, maxX: -21.4, minY: 3.8, maxY: 6.4, minZ: -14, maxZ: -10, kind: 'glass', maxHp: 30 },
  { id: 'fnd-glass-2fe', minX: 21.4, maxX: 21.8, minY: 3.8, maxY: 6.4, minZ: -14, maxZ: -10, kind: 'glass', maxHp: 30 },
];

const FOUNDRY_RAMPS: ArenaRamp[] = [
  { id: 'fnd-stair-w', minX: -19.5, maxX: -13.5, minZ: 9, maxZ: 17.5, axis: 'z', lowY: 0, highY: 3.8, highEnd: 'min' },
  { id: 'fnd-stair-e', minX: 13.5, maxX: 19.5, minZ: 9, maxZ: 17.5, axis: 'z', lowY: 0, highY: 3.8, highEnd: 'min' },
  // Central-West industrial gantry stair climbing North onto 2F Overlook slab (cuts attacker 2F travel in half!)
  { id: 'fnd-stair-mid', minX: -11.4, maxX: -7.6, minZ: -6, maxZ: 2.2, axis: 'z', lowY: 0, highY: 3.8, highEnd: 'min' },
];

// ============================================================================
// MAP 3: MERIDIAN ESTATE (Tight CQB Multi-Room Manor + Terrace Rappels)
// ============================================================================
const ESTATE_BOXES: ArenaBox[] = [
  ...makePerimeterWalls(),

  // Garden Hedges / Cover (with North, South & West Veranda approach cover to prevent spawn-peek wipes)
  { id: 'est-ext-w1', minX: -30, maxX: -28.2, minY: 0, maxY: 1.5, minZ: -14, maxZ: -6, kind: 'cover', team: 'cobalt' },
  { id: 'est-ext-w2', minX: -30, maxX: -28.2, minY: 0, maxY: 1.5, minZ: 6, maxZ: 14, kind: 'cover', team: 'cobalt' },
  { id: 'est-ext-porch-n', minX: -22.2, maxX: -20.8, minY: 0, maxY: 1.45, minZ: -4.8, maxZ: -2.2, kind: 'cover', team: 'cobalt' },
  { id: 'est-ext-porch-s', minX: -22.2, maxX: -20.8, minY: 0, maxY: 1.45, minZ: 2.2, maxZ: 4.8, kind: 'cover', team: 'cobalt' },
  { id: 'est-ext-n1', minX: -10, maxX: -4, minY: 0, maxY: 1.6, minZ: -23, maxZ: -21.5, kind: 'cover' },
  { id: 'est-ext-s1', minX: -10, maxX: -4, minY: 0, maxY: 1.6, minZ: 21.5, maxZ: 23, kind: 'cover' },
  { id: 'est-ext-e1', minX: 28.2, maxX: 30, minY: 0, maxY: 1.5, minZ: -14, maxZ: -6, kind: 'cover', team: 'crimson' },
  { id: 'est-ext-e2', minX: 28.2, maxX: 30, minY: 0, maxY: 1.5, minZ: 6, maxZ: 14, kind: 'cover', team: 'crimson' },

  // Manor Perimeter (x: [-18, 18], z: [-16, 16], H: 3.4 cleanly supporting 2F Gallery slab at 3.4..3.8)
  // West Wing with French Glass Doors & Grand Entry
  { id: 'est-w1', minX: -18, maxX: -17.2, minY: 0, maxY: 3.4, minZ: -16, maxZ: -9, kind: 'wall' },
  { id: 'est-glass-w1', minX: -17.8, maxX: -17.4, minY: 0, maxY: 2.8, minZ: -9, maxZ: -4, kind: 'glass', maxHp: 30 },
  { id: 'est-w2', minX: -18, maxX: -17.2, minY: 0, maxY: 3.4, minZ: -4, maxZ: -2, kind: 'wall' },
  { id: 'est-w3', minX: -18, maxX: -17.2, minY: 0, maxY: 3.4, minZ: 2, maxZ: 6, kind: 'wall' },
  { id: 'est-soft-w1', minX: -18, maxX: -17.2, minY: 0, maxY: 3.4, minZ: 6, maxZ: 11, kind: 'soft_wall', maxHp: 140 },
  { id: 'est-w4', minX: -18, maxX: -17.2, minY: 0, maxY: 3.4, minZ: 11, maxZ: 16, kind: 'wall' },

  // East Wing
  { id: 'est-e1', minX: 17.2, maxX: 18, minY: 0, maxY: 3.4, minZ: -16, maxZ: -11, kind: 'wall' },
  { id: 'est-soft-e1', minX: 17.2, maxX: 18, minY: 0, maxY: 3.4, minZ: -11, maxZ: -6, kind: 'soft_wall', maxHp: 140 },
  { id: 'est-e2', minX: 17.2, maxX: 18, minY: 0, maxY: 3.4, minZ: -6, maxZ: -2, kind: 'wall' },
  { id: 'est-e3', minX: 17.2, maxX: 18, minY: 0, maxY: 3.4, minZ: 2, maxZ: 4, kind: 'wall' },
  { id: 'est-glass-e1', minX: 17.4, maxX: 17.8, minY: 0, maxY: 2.8, minZ: 4, maxZ: 9, kind: 'glass', maxHp: 30 },
  { id: 'est-e4', minX: 17.2, maxX: 18, minY: 0, maxY: 3.4, minZ: 9, maxZ: 16, kind: 'wall' },

  // North & South Walls (North Parlor features a soft-breach panel for attacker entry flow)
  { id: 'est-n1a', minX: -17.2, maxX: -12.5, minY: 0, maxY: 3.4, minZ: -16, maxZ: -15.2, kind: 'wall' },
  { id: 'est-soft-n1', minX: -12.5, maxX: -8.5, minY: 0, maxY: 3.4, minZ: -16, maxZ: -15.2, kind: 'soft_wall', maxHp: 140 },
  { id: 'est-n1b', minX: -8.5, maxX: -2.2, minY: 0, maxY: 3.4, minZ: -16, maxZ: -15.2, kind: 'wall' },
  { id: 'est-n2', minX: 2.2, maxX: 17.2, minY: 0, maxY: 3.4, minZ: -16, maxZ: -15.2, kind: 'wall' },
  { id: 'est-s1', minX: -17.2, maxX: -2.2, minY: 0, maxY: 3.4, minZ: 15.2, maxZ: 16, kind: 'wall' },
  { id: 'est-s2', minX: 2.2, maxX: 17.2, minY: 0, maxY: 3.4, minZ: 15.2, maxZ: 16, kind: 'wall' },

  // Interior Parlor / Dining Room Soft Partitions & Cover (split West partition for CQB breach flow)
  { id: 'est-int-1a', minX: -6.5, maxX: -5.9, minY: 0, maxY: 3.4, minZ: -15.2, maxZ: -10, kind: 'wall' },
  { id: 'est-soft-in0', minX: -6.5, maxX: -5.9, minY: 0, maxY: 3.4, minZ: -10, maxZ: -6, kind: 'soft_wall', maxHp: 140 },
  { id: 'est-int-1b', minX: -6.5, maxX: -5.9, minY: 0, maxY: 3.4, minZ: -6, maxZ: -4, kind: 'wall' },
  { id: 'est-soft-in1', minX: -6.5, maxX: -5.9, minY: 0, maxY: 3.4, minZ: 2, maxZ: 8, kind: 'soft_wall', maxHp: 140 },
  { id: 'est-int-2', minX: 5.9, maxX: 6.5, minY: 0, maxY: 3.4, minZ: -8, maxZ: -2, kind: 'soft_wall', maxHp: 140 },
  { id: 'est-int-3', minX: 5.9, maxX: 6.5, minY: 0, maxY: 3.4, minZ: 4, maxZ: 15.2, kind: 'wall' },
  { id: 'est-table-1', minX: -2.4, maxX: 2.4, minY: 0, maxY: 1.25, minZ: -1.2, maxZ: 1.2, kind: 'cover' },
  { id: 'est-parlor-cov-w', minX: -14.2, maxX: -12.8, minY: 0, maxY: 1.45, minZ: -5.2, maxZ: -2.4, kind: 'cover' },
  // 1F Parlor plant-pocket cover shielding North Parlor planters from Foyer/Dining crossfire
  { id: 'est-parlor-plant-cov', minX: -12.2, maxX: -10.8, minY: 0, maxY: 1.45, minZ: -8.2, maxZ: -6.6, kind: 'cover' },
  // Foyer CQB sightline baffles preventing instant cross-manor wipes
  { id: 'est-baffle-n', minX: -2.2, maxX: 2.2, minY: 0, maxY: 1.85, minZ: -8.2, maxZ: -7.2, kind: 'cover' },
  { id: 'est-baffle-s', minX: -2.2, maxX: 2.2, minY: 0, maxY: 1.85, minZ: 6.2, maxZ: 7.2, kind: 'cover' },
  { id: 'est-soft-rot-1', minX: -3.2, maxX: 3.2, minY: 0, maxY: 3.4, minZ: -11.6, maxZ: -11.0, kind: 'soft_wall', maxHp: 140 },

  // Estate Ceiling Light (North Door kept open for attacker flow into Foyer/Parlor)
  { id: 'est-light-1', minX: -0.8, maxX: 0.8, minY: 3.1, maxY: 3.35, minZ: 1.5, maxZ: 2.3, kind: 'light_prop', maxHp: 15 },

  // 2F Gallery Slabs, Hatches & Soft Floor (strictly non-overlapping flush seams)
  { id: 'est-slab-n', minX: -18, maxX: 18, minY: 3.4, maxY: 3.8, minZ: -16, maxZ: -4, kind: 'floor_slab', walkableTop: true },
  { id: 'est-slab-hw', minX: -18, maxX: -12, minY: 3.4, maxY: 3.8, minZ: -4, maxZ: -1.8, kind: 'floor_slab', walkableTop: true },
  { id: 'est-hatch-parlor', minX: -12, maxX: -9.8, minY: 3.4, maxY: 3.8, minZ: -4, maxZ: -1.8, kind: 'hatch', walkableTop: true, maxHp: 90 },
  { id: 'est-slab-hm', minX: -9.8, maxX: 9.8, minY: 3.4, maxY: 3.8, minZ: -4, maxZ: -1.8, kind: 'floor_slab', walkableTop: true },
  { id: 'est-hatch-dining', minX: 9.8, maxX: 12, minY: 3.4, maxY: 3.8, minZ: -4, maxZ: -1.8, kind: 'hatch', walkableTop: true, maxHp: 90 },
  { id: 'est-slab-he', minX: 12, maxX: 18, minY: 3.4, maxY: 3.8, minZ: -4, maxZ: -1.8, kind: 'floor_slab', walkableTop: true },
  { id: 'est-slab-sw', minX: -18, maxX: -3, minY: 3.4, maxY: 3.8, minZ: -1.8, maxZ: 5, kind: 'floor_slab', walkableTop: true },
  { id: 'est-soft-floor-1', minX: -3, maxX: 3, minY: 3.4, maxY: 3.8, minZ: -1.8, maxZ: 5, kind: 'soft_floor', walkableTop: true, maxHp: 220 },
  { id: 'est-slab-se', minX: 3, maxX: 18, minY: 3.4, maxY: 3.8, minZ: -1.8, maxZ: 5, kind: 'floor_slab', walkableTop: true },
  { id: 'est-slab-mid-w', minX: -18, maxX: -7, minY: 3.4, maxY: 3.8, minZ: 5, maxZ: 8.5, kind: 'floor_slab', walkableTop: true },
  { id: 'est-slab-mid-e', minX: 7, maxX: 18, minY: 3.4, maxY: 3.8, minZ: 5, maxZ: 8.5, kind: 'floor_slab', walkableTop: true },
  { id: 'est-slab-south', minX: -7, maxX: 7, minY: 3.4, maxY: 3.8, minZ: 5, maxZ: 16, kind: 'floor_slab', walkableTop: true },
  { id: 'est-slab-balc-n', minX: -6, maxX: 6, minY: 3.4, maxY: 3.8, minZ: -18.5, maxZ: -16, kind: 'floor_slab', walkableTop: true },
  { id: 'est-glass-2fn', minX: -4, maxX: 4, minY: 3.8, maxY: 6.4, minZ: -15.8, maxZ: -15.4, kind: 'glass', maxHp: 30 },
  { id: 'est-glass-2fw', minX: -17.8, maxX: -17.4, minY: 3.8, maxY: 6.4, minZ: -8.5, maxZ: -4.5, kind: 'glass', maxHp: 30 },
  { id: 'est-glass-2fe', minX: 17.4, maxX: 17.8, minY: 3.8, maxY: 6.4, minZ: 4.5, maxZ: 8.5, kind: 'glass', maxHp: 30 },
  { id: 'est-2f-soft', minX: -0.3, maxX: 0.3, minY: 3.8, maxY: 7.0, minZ: -12, maxZ: -4, kind: 'soft_wall', maxHp: 140 },
  { id: 'est-2f-cov', minX: 6, maxX: 10, minY: 3.8, maxY: 5.0, minZ: -8, maxZ: -6.8, kind: 'cover' },
  { id: 'est-2f-plant-cov', minX: 4.2, maxX: 5.2, minY: 3.8, maxY: 5.15, minZ: -6.8, maxZ: -4.4, kind: 'cover' },
  { id: 'est-2f-cov-w', minX: -10, maxX: -6, minY: 3.8, maxY: 5.0, minZ: -8, maxZ: -6.8, kind: 'cover' },
];

const ESTATE_RAMPS: ArenaRamp[] = [
  { id: 'est-stair-w', minX: -16, maxX: -7, minZ: 8.5, maxZ: 12.5, axis: 'x', lowY: 0, highY: 3.8, highEnd: 'max' },
  { id: 'est-stair-e', minX: 7, maxX: 16, minZ: 8.5, maxZ: 12.5, axis: 'x', lowY: 0, highY: 3.8, highEnd: 'min' },
];

// ============================================================================
// MAP 4: PRISM LABYRINTH (Revamped Laser Tag Arena — Tight Multi-Chamber CQB!)
// No open cross-map instant spawn-kills! Staggered corridors, glass & soft walls!
// ============================================================================
const LABYRINTH_BOXES: ArenaBox[] = [
  ...makePerimeterWalls(),

  // Cobalt West Staging Baffle Wall (blocks cross-map spawn sightlines while keeping clean exterior approach to rappels!)
  { id: 'lab-baf-w1', minX: -27, maxX: -25.8, minY: 0, maxY: 4.0, minZ: -20, maxZ: -11.2, kind: 'wall', team: 'cobalt' },
  { id: 'lab-baf-w2', minX: -27, maxX: -25.8, minY: 0, maxY: 4.0, minZ: 11.2, maxZ: 20, kind: 'wall', team: 'cobalt' },
  { id: 'lab-cov-w0', minX: -28, maxX: -25.8, minY: 0, maxY: 2.1, minZ: -2.5, maxZ: 2.5, kind: 'cover', team: 'cobalt' },

  // Crimson East Staging Baffle Wall
  { id: 'lab-baf-e1', minX: 25.8, maxX: 27, minY: 0, maxY: 4.0, minZ: -20, maxZ: -11.2, kind: 'wall', team: 'crimson' },
  { id: 'lab-baf-e2', minX: 25.8, maxX: 27, minY: 0, maxY: 4.0, minZ: 11.2, maxZ: 20, kind: 'wall', team: 'crimson' },
  { id: 'lab-cov-e0', minX: 25.8, maxX: 28, minY: 0, maxY: 2.1, minZ: -2.5, maxZ: 2.5, kind: 'cover', team: 'crimson' },

  // Inner Labyrinth Ring Walls aligned to buildingBounds (-15.5..15.5, -14.5..14.5) with Doorways, Glass Windows & Soft Breaches
  { id: 'lab-ring-w1', minX: -15.5, maxX: -14.7, minY: 0, maxY: 3.8, minZ: -14.5, maxZ: -11, kind: 'wall' },
  { id: 'lab-glass-w1', minX: -15.3, maxX: -14.9, minY: 0, maxY: 2.8, minZ: -11, maxZ: -5, kind: 'glass', maxHp: 30 },
  { id: 'lab-soft-w0', minX: -15.5, maxX: -14.7, minY: 0, maxY: 3.8, minZ: -5, maxZ: -1.8, kind: 'wall' },
  { id: 'lab-soft-w2', minX: -15.5, maxX: -14.7, minY: 0, maxY: 3.8, minZ: 1.8, maxZ: 5, kind: 'wall' },
  { id: 'lab-soft-w1', minX: -15.5, maxX: -14.7, minY: 0, maxY: 3.8, minZ: 5, maxZ: 10, kind: 'soft_wall', maxHp: 140 },
  { id: 'lab-ring-w2', minX: -15.5, maxX: -14.7, minY: 0, maxY: 3.8, minZ: 10, maxZ: 14.5, kind: 'wall' },

  { id: 'lab-ring-e1', minX: 14.7, maxX: 15.5, minY: 0, maxY: 3.8, minZ: -14.5, maxZ: -10, kind: 'wall' },
  { id: 'lab-soft-e1', minX: 14.7, maxX: 15.5, minY: 0, maxY: 3.8, minZ: -10, maxZ: -5, kind: 'soft_wall', maxHp: 140 },
  { id: 'lab-soft-e0', minX: 14.7, maxX: 15.5, minY: 0, maxY: 3.8, minZ: 1.8, maxZ: 5, kind: 'soft_wall', maxHp: 140 },
  { id: 'lab-glass-e1', minX: 14.9, maxX: 15.3, minY: 0, maxY: 2.8, minZ: 5, maxZ: 11, kind: 'glass', maxHp: 30 },
  { id: 'lab-ring-e2', minX: 14.7, maxX: 15.5, minY: 0, maxY: 3.8, minZ: 11, maxZ: 14.5, kind: 'wall' },

  // Core Perimeter Soft Walls (reinforceable & breachable CQB baffles around Prism Core, clear of CCTV cameras)
  { id: 'lab-soft-core-nw', minX: -6.5, maxX: -2.5, minY: 0, maxY: 3.4, minZ: -10.8, maxZ: -10.2, kind: 'soft_wall', maxHp: 140 },
  { id: 'lab-soft-core-sw', minX: -6.5, maxX: -2.5, minY: 0, maxY: 3.4, minZ: 10.2, maxZ: 10.8, kind: 'soft_wall', maxHp: 140 },

  // North & South Chamber Dividers (isolate Site B & North/South lanes)
  { id: 'lab-ch-n1', minX: -14.7, maxX: -4.5, minY: 0, maxY: 3.8, minZ: -14.5, maxZ: -13.7, kind: 'wall' },
  { id: 'lab-soft-n1', minX: -4.5, maxX: 0, minY: 0, maxY: 3.8, minZ: -14.5, maxZ: -13.7, kind: 'soft_wall', maxHp: 140 },
  { id: 'lab-ch-n2', minX: 4.5, maxX: 14.7, minY: 0, maxY: 3.8, minZ: -14.5, maxZ: -13.7, kind: 'wall' },

  { id: 'lab-ch-s1', minX: -14.7, maxX: -4.5, minY: 0, maxY: 3.8, minZ: 13.7, maxZ: 14.5, kind: 'wall' },
  { id: 'lab-soft-s1', minX: 0, maxX: 4.5, minY: 0, maxY: 3.8, minZ: 13.7, maxZ: 14.5, kind: 'soft_wall', maxHp: 140 },
  { id: 'lab-ch-s2', minX: 4.5, maxX: 14.7, minY: 0, maxY: 3.8, minZ: 13.7, maxZ: 14.5, kind: 'wall' },

  // Central Prism Junction (walkable dais + angled interior cover pillars with 3.6m center walkways)
  { id: 'center-dais', minX: -6.2, maxX: 6.2, minY: 0, maxY: 0.7, minZ: -6.2, maxZ: 6.2, kind: 'platform', walkableTop: true },
  { id: 'center-spire-base', minX: -1.4, maxX: 1.4, minY: 0.7, maxY: 3.1, minZ: -1.4, maxZ: 1.4, kind: 'pillar' },
  { id: 'lab-core-cov-en', minX: 2.6, maxX: 3.6, minY: 0.7, maxY: 2.4, minZ: -4.4, maxZ: -2.0, kind: 'cover' },
  { id: 'lab-core-cov-es', minX: 2.6, maxX: 3.6, minY: 0.7, maxY: 2.4, minZ: 2.0, maxZ: 4.4, kind: 'cover' },
  { id: 'lab-core-cov-emid', minX: 2.8, maxX: 3.8, minY: 0.7, maxY: 2.25, minZ: -1.2, maxZ: 1.2, kind: 'cover' },
  { id: 'lab-dais-baffle-wn', minX: -4.2, maxX: -3.2, minY: 0.7, maxY: 2.05, minZ: -4.2, maxZ: -2.0, kind: 'cover' },
  { id: 'lab-dais-baffle-ws', minX: -4.2, maxX: -3.2, minY: 0.7, maxY: 2.05, minZ: 2.0, maxZ: 4.2, kind: 'cover' },
  { id: 'lab-ndeck-cov-e', minX: 2.6, maxX: 3.8, minY: 2.6, maxY: 4.05, minZ: -28.2, maxZ: -26.8, kind: 'cover' },
  { id: 'lab-ndeck-cov-w', minX: -4.5, maxX: -3.3, minY: 2.6, maxY: 4.0, minZ: -29.2, maxZ: -27.4, kind: 'cover' },
  { id: 'lab-sdeck-cov-e', minX: 3.3, maxX: 4.5, minY: 2.6, maxY: 4.0, minZ: 25.4, maxZ: 27.6, kind: 'cover' },
  { id: 'lab-mid-cov-wn', minX: -10.5, maxX: -8.8, minY: 0, maxY: 1.75, minZ: -6.2, maxZ: -1.8, kind: 'cover' },
  { id: 'lab-mid-cov-ws', minX: -10.5, maxX: -8.8, minY: 0, maxY: 1.75, minZ: 1.8, maxZ: 6.2, kind: 'cover' },
  { id: 'lab-mid-cov-en', minX: 8.8, maxX: 10.5, minY: 0, maxY: 1.75, minZ: -6.2, maxZ: -1.8, kind: 'cover' },
  { id: 'lab-mid-cov-es', minX: 8.8, maxX: 10.5, minY: 0, maxY: 1.75, minZ: 1.8, maxZ: 6.2, kind: 'cover' },

  // Labyrinth Doorway Barricade & Ceiling Light (West mid doorway kept unobstructed for ramp & Classic flow)
  { id: 'lab-bar-1', minX: 0, maxX: 4.5, minY: 0, maxY: 2.75, minZ: -14.2, maxZ: -14.0, kind: 'barricade', maxHp: 90 },
  { id: 'lab-light-1', minX: -0.6, maxX: 0.6, minY: 3.4, maxY: 3.65, minZ: -10, maxZ: -9.2, kind: 'light_prop', maxHp: 15 },

  // North & South Elevated Observation Decks (y = 2.2..2.6, with hatches & soft floor, zero overlap!)
  { id: 'lab-deck-n-back', minX: -8.5, maxX: 8.5, minY: 2.2, maxY: 2.6, minZ: -30, maxZ: -27.1, kind: 'floor_slab', walkableTop: true },
  { id: 'lab-deck-n-w', minX: -8.5, maxX: -1.1, minY: 2.2, maxY: 2.6, minZ: -27.1, maxZ: -24.9, kind: 'floor_slab', walkableTop: true },
  { id: 'lab-hatch-n', minX: -1.1, maxX: 1.1, minY: 2.2, maxY: 2.6, minZ: -27.1, maxZ: -24.9, kind: 'hatch', walkableTop: true, maxHp: 90 },
  { id: 'lab-deck-n-m', minX: 1.1, maxX: 2.5, minY: 2.2, maxY: 2.6, minZ: -27.1, maxZ: -24.9, kind: 'floor_slab', walkableTop: true },
  { id: 'lab-soft-floor-n', minX: 2.5, maxX: 6.5, minY: 2.2, maxY: 2.6, minZ: -27.1, maxZ: -24.9, kind: 'soft_floor', walkableTop: true, maxHp: 220 },
  { id: 'lab-deck-n-e', minX: 6.5, maxX: 8.5, minY: 2.2, maxY: 2.6, minZ: -27.1, maxZ: -24.9, kind: 'floor_slab', walkableTop: true },
  { id: 'lab-deck-n-front', minX: -8.5, maxX: 8.5, minY: 2.2, maxY: 2.6, minZ: -24.9, maxZ: -22, kind: 'floor_slab', walkableTop: true },

  { id: 'lab-deck-s-front', minX: -8.5, maxX: 8.5, minY: 2.2, maxY: 2.6, minZ: 22, maxZ: 24.9, kind: 'floor_slab', walkableTop: true },
  { id: 'lab-deck-s-w', minX: -8.5, maxX: -1.1, minY: 2.2, maxY: 2.6, minZ: 24.9, maxZ: 27.1, kind: 'floor_slab', walkableTop: true },
  { id: 'lab-hatch-s', minX: -1.1, maxX: 1.1, minY: 2.2, maxY: 2.6, minZ: 24.9, maxZ: 27.1, kind: 'hatch', walkableTop: true, maxHp: 90 },
  { id: 'lab-deck-s-e', minX: 1.1, maxX: 8.5, minY: 2.2, maxY: 2.6, minZ: 24.9, maxZ: 27.1, kind: 'floor_slab', walkableTop: true },
  { id: 'lab-deck-s-back', minX: -8.5, maxX: 8.5, minY: 2.2, maxY: 2.6, minZ: 27.1, maxZ: 30, kind: 'floor_slab', walkableTop: true },
  { id: 'lab-glass-dn', minX: -5, maxX: 5, minY: 2.6, maxY: 4.3, minZ: -22.5, maxZ: -22.1, kind: 'glass', maxHp: 30 },
  { id: 'lab-glass-ds', minX: -5, maxX: 5, minY: 2.6, maxY: 4.3, minZ: 22.1, maxZ: 22.5, kind: 'glass', maxHp: 30 },
];

const LABYRINTH_RAMPS: ArenaRamp[] = [
  { id: 'lab-ramp-dw', minX: -9, maxX: -6.2, minZ: -2.6, maxZ: 2.6, axis: 'x', lowY: 0, highY: 0.7, highEnd: 'max' },
  { id: 'lab-ramp-de', minX: 6.2, maxX: 9, minZ: -2.6, maxZ: 2.6, axis: 'x', lowY: 0, highY: 0.7, highEnd: 'min' },
  { id: 'lab-ramp-nw', minX: -15, maxX: -8.5, minZ: -28, maxZ: -24, axis: 'x', lowY: 0, highY: 2.6, highEnd: 'max' },
  { id: 'lab-ramp-ne', minX: 8.5, maxX: 15, minZ: -28, maxZ: -24, axis: 'x', lowY: 0, highY: 2.6, highEnd: 'min' },
  { id: 'lab-ramp-sw', minX: -15, maxX: -8.5, minZ: 24, maxZ: 28, axis: 'x', lowY: 0, highY: 2.6, highEnd: 'max' },
  { id: 'lab-ramp-se', minX: 8.5, maxX: 15, minZ: 24, maxZ: 28, axis: 'x', lowY: 0, highY: 2.6, highEnd: 'min' },
];

// ============================================================================
// MAP 5: VANGUARD HARBOR (2-Story Coastal Research Vault + Pier & Telemetry Deck)
// ============================================================================
const HARBOR_BOXES: ArenaBox[] = [
  ...makePerimeterWalls(),

  // Exterior Pier & Quay Cover (West Pier & East Dock Approaches)
  { id: 'har-ext-w1', minX: -31, maxX: -28.8, minY: 0, maxY: 1.8, minZ: -11, maxZ: -4.5, kind: 'cover', team: 'cobalt' },
  { id: 'har-ext-w2', minX: -31, maxX: -28.8, minY: 0, maxY: 1.8, minZ: 4.5, maxZ: 11, kind: 'cover', team: 'cobalt' },
  { id: 'har-ext-n1w', minX: -6.5, maxX: -1.8, minY: 0, maxY: 1.6, minZ: -27, maxZ: -25.4, kind: 'cover' },
  { id: 'har-ext-n1e', minX: 1.8, maxX: 6.5, minY: 0, maxY: 1.6, minZ: -27, maxZ: -25.4, kind: 'cover' },
  { id: 'har-ext-s1', minX: -6, maxX: 6, minY: 0, maxY: 1.6, minZ: 25.4, maxZ: 27, kind: 'cover' },
  { id: 'har-ext-e1', minX: 28.8, maxX: 31, minY: 0, maxY: 1.8, minZ: -11, maxZ: -4.5, kind: 'cover', team: 'crimson' },
  { id: 'har-ext-e2', minX: 28.8, maxX: 31, minY: 0, maxY: 1.8, minZ: 4.5, maxZ: 11, kind: 'cover', team: 'crimson' },

  // Coastal Vault 1F Shell (x: [-20, 20], z: [-17, 17], H: 3.4)
  // West Facade: Main Door (-2.2..2.2), Soft Breach (-10..-6), Glass Window (6..10.5)
  { id: 'har-w1', minX: -20, maxX: -19.2, minY: 0, maxY: 3.4, minZ: -17, maxZ: -10, kind: 'wall' },
  { id: 'har-soft-w1', minX: -20, maxX: -19.2, minY: 0, maxY: 3.4, minZ: -10, maxZ: -6, kind: 'soft_wall', maxHp: 140 },
  { id: 'har-w2', minX: -20, maxX: -19.2, minY: 0, maxY: 3.4, minZ: -6, maxZ: -2.2, kind: 'wall' },
  { id: 'har-w-hdr', minX: -20, maxX: -19.2, minY: 2.75, maxY: 3.4, minZ: -2.2, maxZ: 2.2, kind: 'wall' },
  { id: 'har-w3', minX: -20, maxX: -19.2, minY: 0, maxY: 3.4, minZ: 2.2, maxZ: 6, kind: 'wall' },
  { id: 'har-glass-w1', minX: -19.8, maxX: -19.4, minY: 0, maxY: 2.8, minZ: 6, maxZ: 10.5, kind: 'glass', maxHp: 30 },
  { id: 'har-w4', minX: -20, maxX: -19.2, minY: 0, maxY: 3.4, minZ: 10.5, maxZ: 17, kind: 'wall' },

  // East Facade: Main Door (-2.2..2.2), Glass Window (-10.5..-6), Soft Breach (6..10)
  { id: 'har-e1', minX: 19.2, maxX: 20, minY: 0, maxY: 3.4, minZ: -17, maxZ: -10.5, kind: 'wall' },
  { id: 'har-glass-e1', minX: 19.4, maxX: 19.8, minY: 0, maxY: 2.8, minZ: -10.5, maxZ: -6, kind: 'glass', maxHp: 30 },
  { id: 'har-e2', minX: 19.2, maxX: 20, minY: 0, maxY: 3.4, minZ: -6, maxZ: -2.2, kind: 'wall' },
  { id: 'har-e-hdr', minX: 19.2, maxX: 20, minY: 2.75, maxY: 3.4, minZ: -2.2, maxZ: 2.2, kind: 'wall' },
  { id: 'har-e3', minX: 19.2, maxX: 20, minY: 0, maxY: 3.4, minZ: 2.2, maxZ: 6, kind: 'wall' },
  { id: 'har-soft-e1', minX: 19.2, maxX: 20, minY: 0, maxY: 3.4, minZ: 6, maxZ: 10, kind: 'soft_wall', maxHp: 140 },
  { id: 'har-e4', minX: 19.2, maxX: 20, minY: 0, maxY: 3.4, minZ: 10, maxZ: 17, kind: 'wall' },

  // North Facade: North Bulkhead Door (-2.2..2.2), Soft Wall (-12..-8), Glass (8..12.5)
  { id: 'har-n1', minX: -19.2, maxX: -12, minY: 0, maxY: 3.4, minZ: -17, maxZ: -16.2, kind: 'wall' },
  { id: 'har-soft-n1', minX: -12, maxX: -8, minY: 0, maxY: 3.4, minZ: -17, maxZ: -16.2, kind: 'soft_wall', maxHp: 140 },
  { id: 'har-n2', minX: -8, maxX: -2.2, minY: 0, maxY: 3.4, minZ: -17, maxZ: -16.2, kind: 'wall' },
  { id: 'har-n-hdr', minX: -2.2, maxX: 2.2, minY: 2.75, maxY: 3.4, minZ: -17, maxZ: -16.2, kind: 'wall' },
  { id: 'har-n3', minX: 2.2, maxX: 8, minY: 0, maxY: 3.4, minZ: -17, maxZ: -16.2, kind: 'wall' },
  { id: 'har-glass-n1', minX: 8, maxX: 12.5, minY: 0, maxY: 2.8, minZ: -16.8, maxZ: -16.4, kind: 'glass', maxHp: 30 },
  { id: 'har-n4', minX: 12.5, maxX: 19.2, minY: 0, maxY: 3.4, minZ: -17, maxZ: -16.2, kind: 'wall' },

  // South Facade: South Slip Door (-2.2..2.2), Glass (-12.5..-8), Soft Wall (8..12)
  { id: 'har-s1', minX: -19.2, maxX: -12.5, minY: 0, maxY: 3.4, minZ: 16.2, maxZ: 17, kind: 'wall' },
  { id: 'har-glass-s1', minX: -12.5, maxX: -8, minY: 0, maxY: 2.8, minZ: 16.4, maxZ: 16.8, kind: 'glass', maxHp: 30 },
  { id: 'har-s2', minX: -8, maxX: -2.2, minY: 0, maxY: 3.4, minZ: 16.2, maxZ: 17, kind: 'wall' },
  { id: 'har-s-hdr', minX: -2.2, maxX: 2.2, minY: 2.75, maxY: 3.4, minZ: 16.2, maxZ: 17, kind: 'wall' },
  { id: 'har-s3', minX: 2.2, maxX: 8, minY: 0, maxY: 3.4, minZ: 16.2, maxZ: 17, kind: 'wall' },
  { id: 'har-soft-s1', minX: 8, maxX: 12, minY: 0, maxY: 3.4, minZ: 16.2, maxZ: 17, kind: 'soft_wall', maxHp: 140 },
  { id: 'har-s4', minX: 12, maxX: 19.2, minY: 0, maxY: 3.4, minZ: 16.2, maxZ: 17, kind: 'wall' },

  // 1F Interior Partitions (Cargo Vault West vs Hydro Bay East, plus South Slip Corridor)
  // Center divider between Cargo Vault and Hydro Bay: north Hydro baffle (x=2.4..3.0), soft rotation wall (-12.5..-7.5), doorway (-7.5..-3.5)
  { id: 'har-int-c1-e', minX: 2.4, maxX: 3.0, minY: 0, maxY: 3.4, minZ: -16.2, maxZ: -12.0, kind: 'wall' },
  { id: 'har-soft-rot-c', minX: -0.3, maxX: 0.3, minY: 0, maxY: 3.4, minZ: -12.5, maxZ: -7.5, kind: 'soft_wall', maxHp: 140 },
  { id: 'har-int-c2', minX: -0.3, maxX: 0.3, minY: 0, maxY: 3.4, minZ: -3.5, maxZ: -1.5, kind: 'wall' },

  // South-North Vault Bulkhead z = -1.5 with three doors (-11..-6.2, -2.5..2.5, 7..11) and rotation soft wall (2.5..7)
  { id: 'har-int-b1', minX: -19.2, maxX: -11, minY: 0, maxY: 3.4, minZ: -1.8, maxZ: -1.2, kind: 'wall' },
  { id: 'har-int-b2', minX: -6.2, maxX: -2.5, minY: 0, maxY: 3.4, minZ: -1.8, maxZ: -1.2, kind: 'wall' },
  { id: 'har-soft-rot-s', minX: 2.5, maxX: 7, minY: 0, maxY: 3.4, minZ: -1.8, maxZ: -1.2, kind: 'soft_wall', maxHp: 140 },
  { id: 'har-int-b4', minX: 11, maxX: 19.2, minY: 0, maxY: 3.4, minZ: -1.8, maxZ: -1.2, kind: 'wall' },

  // 1F Tactical Cover Crates & Pillars (clear 3.5m+ nav lanes & balanced post-plant pockets)
  { id: 'har-cov-vault', minX: -12.5, maxX: -9.5, minY: 0, maxY: 1.45, minZ: -7.5, maxZ: -6.0, kind: 'cover' },
  { id: 'har-cov-vault-n', minX: -5.5, maxX: -3.5, minY: 0, maxY: 1.45, minZ: -11.8, maxZ: -10.0, kind: 'cover' },
  { id: 'har-cov-vault-e', minX: -4.4, maxX: -3.2, minY: 0, maxY: 1.55, minZ: -10.4, maxZ: -8.4, kind: 'cover' },
  { id: 'har-cov-hydro', minX: 9.5, maxX: 12.5, minY: 0, maxY: 1.45, minZ: -7.5, maxZ: -6.0, kind: 'cover' },
  { id: 'har-cov-slip-w', minX: -7.5, maxX: -5.2, minY: 0, maxY: 1.5, minZ: 5.2, maxZ: 7.2, kind: 'cover' },
  { id: 'har-cov-slip-e', minX: 5.2, maxX: 7.5, minY: 0, maxY: 1.5, minZ: 3.2, maxZ: 5.5, kind: 'cover' },
  { id: 'har-cov-slip-entry', minX: -14.2, maxX: -12.8, minY: 0, maxY: 1.45, minZ: 1.8, maxZ: 4.5, kind: 'cover' },

  // 1F Doorway Barricade (East Hydro Door) & Destructible Lights (West Vault Door open for active flow)
  { id: 'har-bar-2', minX: 7, maxX: 11, minY: 0, maxY: 2.75, minZ: -1.6, maxZ: -1.4, kind: 'barricade', maxHp: 90 },
  { id: 'har-light-1', minX: -9.8, maxX: -8.2, minY: 3.1, maxY: 3.35, minZ: -9.4, maxZ: -8.6, kind: 'light_prop', maxHp: 15 },
  { id: 'har-light-2', minX: 8.2, maxX: 9.8, minY: 3.1, maxY: 3.35, minZ: -9.4, maxZ: -8.6, kind: 'light_prop', maxHp: 15 },

  // 2F Floor Slabs, 3 Hatches & 1 Soft Floor (y = 3.4..3.8, strictly non-overlapping flush seams!)
  { id: 'har-slab-n', minX: -20, maxX: 20, minY: 3.4, maxY: 3.8, minZ: -17, maxZ: -12.5, kind: 'floor_slab', walkableTop: true },
  { id: 'har-slab-h1', minX: -20, maxX: -10.5, minY: 3.4, maxY: 3.8, minZ: -12.5, maxZ: -10.3, kind: 'floor_slab', walkableTop: true },
  { id: 'har-hatch-vault', minX: -10.5, maxX: -8.3, minY: 3.4, maxY: 3.8, minZ: -12.5, maxZ: -10.3, kind: 'hatch', walkableTop: true, maxHp: 90 },
  { id: 'har-slab-h2', minX: -8.3, maxX: 8.3, minY: 3.4, maxY: 3.8, minZ: -12.5, maxZ: -10.3, kind: 'floor_slab', walkableTop: true },
  { id: 'har-hatch-hydro', minX: 8.3, maxX: 10.5, minY: 3.4, maxY: 3.8, minZ: -12.5, maxZ: -10.3, kind: 'hatch', walkableTop: true, maxHp: 90 },
  { id: 'har-slab-h3', minX: 10.5, maxX: 20, minY: 3.4, maxY: 3.8, minZ: -12.5, maxZ: -10.3, kind: 'floor_slab', walkableTop: true },

  { id: 'har-slab-mid-w', minX: -20, maxX: 5, minY: 3.4, maxY: 3.8, minZ: -10.3, maxZ: -5.5, kind: 'floor_slab', walkableTop: true },
  { id: 'har-soft-floor-1', minX: 5, maxX: 11, minY: 3.4, maxY: 3.8, minZ: -10.3, maxZ: -5.5, kind: 'soft_floor', walkableTop: true, maxHp: 220 },
  { id: 'har-slab-mid-e', minX: 11, maxX: 20, minY: 3.4, maxY: 3.8, minZ: -10.3, maxZ: -5.5, kind: 'floor_slab', walkableTop: true },

  { id: 'har-slab-c1', minX: -20, maxX: -1.1, minY: 3.4, maxY: 3.8, minZ: -5.5, maxZ: -3.3, kind: 'floor_slab', walkableTop: true },
  { id: 'har-hatch-mid', minX: -1.1, maxX: 1.1, minY: 3.4, maxY: 3.8, minZ: -5.5, maxZ: -3.3, kind: 'hatch', walkableTop: true, maxHp: 90 },
  { id: 'har-slab-c2', minX: 1.1, maxX: 20, minY: 3.4, maxY: 3.8, minZ: -5.5, maxZ: -3.3, kind: 'floor_slab', walkableTop: true },

  { id: 'har-slab-s-main', minX: -20, maxX: 20, minY: 3.4, maxY: 3.8, minZ: -3.3, maxZ: 7.5, kind: 'floor_slab', walkableTop: true },
  { id: 'har-slab-s-ctr', minX: -7.5, maxX: 7.5, minY: 3.4, maxY: 3.8, minZ: 7.5, maxZ: 17, kind: 'floor_slab', walkableTop: true },
  { id: 'har-balc-w', minX: -22.2, maxX: -20, minY: 3.4, maxY: 3.8, minZ: -6, maxZ: 6, kind: 'floor_slab', walkableTop: true },
  { id: 'har-balc-e', minX: 20, maxX: 22.2, minY: 3.4, maxY: 3.8, minZ: -6, maxZ: 6, kind: 'floor_slab', walkableTop: true },

  // 2F Walls & Aligned Exterior Rappel Windows (y = 3.8..7.2)
  { id: 'har-2f-w1', minX: -20, maxX: -19.2, minY: 3.8, maxY: 7.2, minZ: -17, maxZ: -3, kind: 'wall' },
  { id: 'har-glass-2fw', minX: -19.8, maxX: -19.4, minY: 3.8, maxY: 6.4, minZ: -3, maxZ: 3, kind: 'glass', maxHp: 30 },
  { id: 'har-2f-w2', minX: -20, maxX: -19.2, minY: 3.8, maxY: 7.2, minZ: 3, maxZ: 17, kind: 'wall' },

  { id: 'har-2f-e1', minX: 19.2, maxX: 20, minY: 3.8, maxY: 7.2, minZ: -17, maxZ: -3, kind: 'wall' },
  { id: 'har-glass-2fe', minX: 19.4, maxX: 19.8, minY: 3.8, maxY: 6.4, minZ: -3, maxZ: 3, kind: 'glass', maxHp: 30 },
  { id: 'har-2f-e2', minX: 19.2, maxX: 20, minY: 3.8, maxY: 7.2, minZ: 3, maxZ: 17, kind: 'wall' },

  { id: 'har-2f-n1', minX: -19.2, maxX: -3, minY: 3.8, maxY: 7.2, minZ: -17, maxZ: -16.2, kind: 'wall' },
  { id: 'har-glass-2fn', minX: -3, maxX: 3, minY: 3.8, maxY: 6.4, minZ: -16.8, maxZ: -16.4, kind: 'glass', maxHp: 30 },
  { id: 'har-2f-n2', minX: 3, maxX: 19.2, minY: 3.8, maxY: 7.2, minZ: -17, maxZ: -16.2, kind: 'wall' },

  { id: 'har-2f-s1', minX: -7.5, maxX: -2.5, minY: 3.8, maxY: 7.2, minZ: 16.2, maxZ: 17, kind: 'wall' },
  { id: 'har-glass-2fs', minX: -2.5, maxX: 2.5, minY: 3.8, maxY: 6.4, minZ: 16.4, maxZ: 16.8, kind: 'glass', maxHp: 30 },
  { id: 'har-2f-s2', minX: 2.5, maxX: 7.5, minY: 3.8, maxY: 7.2, minZ: 16.2, maxZ: 17, kind: 'wall' },

  // 2F Interior Telemetry Bridge Partitions & Soft Walls
  { id: 'har-soft-2f-w', minX: -7.8, maxX: -7.2, minY: 3.8, maxY: 7.0, minZ: -12, maxZ: -6, kind: 'soft_wall', maxHp: 140 },
  { id: 'har-soft-2f-e', minX: 7.2, maxX: 7.8, minY: 3.8, maxY: 7.0, minZ: -12, maxZ: -6, kind: 'soft_wall', maxHp: 140 },
  { id: 'har-2f-cov-1', minX: -2.4, maxX: 2.4, minY: 3.8, maxY: 5.1, minZ: -5.2, maxZ: -4.2, kind: 'cover' },
  { id: 'har-2f-cov-bridge-e', minX: 3.6, maxX: 4.8, minY: 3.8, maxY: 5.2, minZ: -10.2, maxZ: -7.8, kind: 'cover' },
  { id: 'har-2f-cov-2', minX: -12.5, maxX: -9.5, minY: 3.8, maxY: 5.1, minZ: 0.2, maxZ: 1.2, kind: 'cover' },
];

const HARBOR_RAMPS: ArenaRamp[] = [
  { id: 'har-stair-w', minX: -17.5, maxX: -7.5, minZ: 9.5, maxZ: 13.5, axis: 'x', lowY: 0, highY: 3.8, highEnd: 'max' },
  { id: 'har-stair-e', minX: 7.5, maxX: 17.5, minZ: 9.5, maxZ: 13.5, axis: 'x', lowY: 0, highY: 3.8, highEnd: 'min' },
];

// ============================================================================
// MAP 6: SOLSTICE OBSERVATORY (2-Story Alpine Relay Chalet + Skylight Dome)
// ============================================================================
const OBSERVATORY_BOXES: ArenaBox[] = [
  ...makePerimeterWalls(),

  // Exterior Alpine Snow Ridge Cover
  { id: 'obs-ext-w1', minX: -30, maxX: -28.2, minY: 0, maxY: 1.65, minZ: -10.5, maxZ: -4, kind: 'cover', team: 'cobalt' },
  { id: 'obs-ext-w2', minX: -30, maxX: -28.2, minY: 0, maxY: 1.65, minZ: 4, maxZ: 10.5, kind: 'cover', team: 'cobalt' },
  { id: 'obs-ext-n1', minX: -6, maxX: 6, minY: 0, maxY: 1.6, minZ: -26.5, maxZ: -25, kind: 'cover' },
  { id: 'obs-ext-s1', minX: -6, maxX: 6, minY: 0, maxY: 1.6, minZ: 25, maxZ: 26.5, kind: 'cover' },
  { id: 'obs-ext-e1', minX: 28.2, maxX: 30, minY: 0, maxY: 1.65, minZ: -10.5, maxZ: -4, kind: 'cover', team: 'crimson' },
  { id: 'obs-ext-e2', minX: 28.2, maxX: 30, minY: 0, maxY: 1.65, minZ: 4, maxZ: 10.5, kind: 'cover', team: 'crimson' },

  // Chalet 1F Shell (x: [-19, 19], z: [-17, 17], H: 3.4)
  // West Facade
  { id: 'obs-w1', minX: -19, maxX: -18.2, minY: 0, maxY: 3.4, minZ: -17, maxZ: -9.5, kind: 'wall' },
  { id: 'obs-glass-w1', minX: -18.8, maxX: -18.4, minY: 0, maxY: 2.8, minZ: -9.5, maxZ: -5, kind: 'glass', maxHp: 30 },
  { id: 'obs-w2', minX: -19, maxX: -18.2, minY: 0, maxY: 3.4, minZ: -5, maxZ: -2.2, kind: 'wall' },
  { id: 'obs-w-hdr', minX: -19, maxX: -18.2, minY: 2.75, maxY: 3.4, minZ: -2.2, maxZ: 2.2, kind: 'wall' },
  { id: 'obs-w3', minX: -19, maxX: -18.2, minY: 0, maxY: 3.4, minZ: 2.2, maxZ: 5.5, kind: 'wall' },
  { id: 'obs-soft-w1', minX: -19, maxX: -18.2, minY: 0, maxY: 3.4, minZ: 5.5, maxZ: 9.5, kind: 'soft_wall', maxHp: 140 },
  { id: 'obs-w4', minX: -19, maxX: -18.2, minY: 0, maxY: 3.4, minZ: 9.5, maxZ: 17, kind: 'wall' },

  // East Facade
  { id: 'obs-e1', minX: 18.2, maxX: 19, minY: 0, maxY: 3.4, minZ: -17, maxZ: -9.5, kind: 'wall' },
  { id: 'obs-soft-e1', minX: 18.2, maxX: 19, minY: 0, maxY: 3.4, minZ: -9.5, maxZ: -5.5, kind: 'soft_wall', maxHp: 140 },
  { id: 'obs-e2', minX: 18.2, maxX: 19, minY: 0, maxY: 3.4, minZ: -5.5, maxZ: -2.2, kind: 'wall' },
  { id: 'obs-e-hdr', minX: 18.2, maxX: 19, minY: 2.75, maxY: 3.4, minZ: -2.2, maxZ: 2.2, kind: 'wall' },
  { id: 'obs-e3', minX: 18.2, maxX: 19, minY: 0, maxY: 3.4, minZ: 2.2, maxZ: 5, kind: 'wall' },
  { id: 'obs-glass-e1', minX: 18.4, maxX: 18.8, minY: 0, maxY: 2.8, minZ: 5, maxZ: 9.5, kind: 'glass', maxHp: 30 },
  { id: 'obs-e4', minX: 18.2, maxX: 19, minY: 0, maxY: 3.4, minZ: 9.5, maxZ: 17, kind: 'wall' },

  // North Facade
  { id: 'obs-n1', minX: -18.2, maxX: -11.5, minY: 0, maxY: 3.4, minZ: -17, maxZ: -16.2, kind: 'wall' },
  { id: 'obs-soft-n1', minX: -11.5, maxX: -7.5, minY: 0, maxY: 3.4, minZ: -17, maxZ: -16.2, kind: 'soft_wall', maxHp: 140 },
  { id: 'obs-n2', minX: -7.5, maxX: -2.2, minY: 0, maxY: 3.4, minZ: -17, maxZ: -16.2, kind: 'wall' },
  { id: 'obs-n-hdr', minX: -2.2, maxX: 2.2, minY: 2.75, maxY: 3.4, minZ: -17, maxZ: -16.2, kind: 'wall' },
  { id: 'obs-n3', minX: 2.2, maxX: 7.5, minY: 0, maxY: 3.4, minZ: -17, maxZ: -16.2, kind: 'wall' },
  { id: 'obs-glass-n1', minX: 7.5, maxX: 11.5, minY: 0, maxY: 2.8, minZ: -16.8, maxZ: -16.4, kind: 'glass', maxHp: 30 },
  { id: 'obs-n4', minX: 11.5, maxX: 18.2, minY: 0, maxY: 3.4, minZ: -17, maxZ: -16.2, kind: 'wall' },

  // South Facade
  { id: 'obs-s1', minX: -18.2, maxX: -11.5, minY: 0, maxY: 3.4, minZ: 16.2, maxZ: 17, kind: 'wall' },
  { id: 'obs-glass-s1', minX: -11.5, maxX: -7.5, minY: 0, maxY: 2.8, minZ: 16.4, maxZ: 16.8, kind: 'glass', maxHp: 30 },
  { id: 'obs-s2', minX: -7.5, maxX: -2.2, minY: 0, maxY: 3.4, minZ: 16.2, maxZ: 17, kind: 'wall' },
  { id: 'obs-s-hdr', minX: -2.2, maxX: 2.2, minY: 2.75, maxY: 3.4, minZ: 16.2, maxZ: 17, kind: 'wall' },
  { id: 'obs-s3', minX: 2.2, maxX: 7.5, minY: 0, maxY: 3.4, minZ: 16.2, maxZ: 17, kind: 'wall' },
  { id: 'obs-soft-s1', minX: 7.5, maxX: 11.5, minY: 0, maxY: 3.4, minZ: 16.2, maxZ: 17, kind: 'soft_wall', maxHp: 140 },
  { id: 'obs-s4', minX: 11.5, maxX: 18.2, minY: 0, maxY: 3.4, minZ: 16.2, maxZ: 17, kind: 'wall' },

  // 1F Interior Partitions (Cryo Lab North-Center + Timber Lodge West + Generator East)
  { id: 'obs-int-w1', minX: -6.8, maxX: -6.2, minY: 0, maxY: 3.4, minZ: -16.2, maxZ: -10.5, kind: 'wall' },
  { id: 'obs-soft-int1', minX: -6.8, maxX: -6.2, minY: 0, maxY: 3.4, minZ: -10.5, maxZ: -6.2, kind: 'soft_wall', maxHp: 140 },
  { id: 'obs-int-w2', minX: -6.8, maxX: -6.2, minY: 0, maxY: 3.4, minZ: -1.8, maxZ: 2.2, kind: 'wall' },
  { id: 'obs-soft-int4', minX: -6.8, maxX: -6.2, minY: 0, maxY: 3.4, minZ: 2.2, maxZ: 6.5, kind: 'soft_wall', maxHp: 140 },

  { id: 'obs-int-e1', minX: 6.2, maxX: 6.8, minY: 0, maxY: 3.4, minZ: -16.2, maxZ: -10.5, kind: 'wall' },
  { id: 'obs-soft-int2', minX: 6.2, maxX: 6.8, minY: 0, maxY: 3.4, minZ: -10.5, maxZ: -6.2, kind: 'soft_wall', maxHp: 140 },
  { id: 'obs-int-e2', minX: 6.2, maxX: 6.8, minY: 0, maxY: 3.4, minZ: -1.8, maxZ: 2.2, kind: 'wall' },
  { id: 'obs-soft-int5', minX: 6.2, maxX: 6.8, minY: 0, maxY: 3.4, minZ: 2.2, maxZ: 6.5, kind: 'soft_wall', maxHp: 140 },

  // Widened West/Timber Lodge -> Cryo Lab choke (clear 2.0m entry at x=-6.2..-4.2) + soft partition
  { id: 'obs-int-mid-s', minX: -4.2, maxX: -2.2, minY: 0, maxY: 3.4, minZ: -4.8, maxZ: -4.2, kind: 'soft_wall', maxHp: 140 },
  { id: 'obs-soft-int3', minX: 2.4, maxX: 6.2, minY: 0, maxY: 3.4, minZ: -4.8, maxZ: -4.2, kind: 'soft_wall', maxHp: 140 },

  // 1F Interior Cover (with safe Cryo Lab plant-pocket cover)
  { id: 'obs-cov-cryo-w', minX: -3.0, maxX: -1.1, minY: 0, maxY: 1.4, minZ: -12.2, maxZ: -11.0, kind: 'cover' },
  { id: 'obs-cov-cryo-e', minX: 1.1, maxX: 3.0, minY: 0, maxY: 1.4, minZ: -12.2, maxZ: -11.0, kind: 'cover' },
  { id: 'obs-cov-cryo-plant', minX: -4.2, maxX: -2.6, minY: 0, maxY: 1.45, minZ: -9.2, maxZ: -7.8, kind: 'cover' },
  { id: 'obs-cov-lodge', minX: -12.5, maxX: -9.5, minY: 0, maxY: 1.4, minZ: -1.5, maxZ: -0.2, kind: 'cover' },
  { id: 'obs-cov-gen', minX: 9.5, maxX: 12.5, minY: 0, maxY: 1.4, minZ: -1.5, maxZ: -0.2, kind: 'cover' },
  { id: 'obs-cov-hearth', minX: -2.2, maxX: 2.2, minY: 0, maxY: 1.45, minZ: 2.4, maxZ: 3.6, kind: 'cover' },

  // 1F South Door Barricade & Lights (interior Hearth/Cryo -> Generator corridor stays open for smooth flow!)
  { id: 'obs-bar-1', minX: -2.2, maxX: 2.2, minY: 0, maxY: 2.75, minZ: 16.5, maxZ: 16.7, kind: 'barricade', maxHp: 90 },
  { id: 'obs-light-1', minX: -0.8, maxX: 0.8, minY: 3.1, maxY: 3.35, minZ: -9.4, maxZ: -8.6, kind: 'light_prop', maxHp: 15 },
  { id: 'obs-light-2', minX: -10.8, maxX: -9.2, minY: 3.1, maxY: 3.35, minZ: 1.6, maxZ: 2.4, kind: 'light_prop', maxHp: 15 },

  // 2F Floor Slabs, 3 Hatches & 1 Soft Floor (y = 3.4..3.8, strictly non-overlapping flush seams!)
  { id: 'obs-slab-n', minX: -19, maxX: 19, minY: 3.4, maxY: 3.8, minZ: -17, maxZ: -12.5, kind: 'floor_slab', walkableTop: true },
  { id: 'obs-slab-h1', minX: -19, maxX: -1.1, minY: 3.4, maxY: 3.8, minZ: -12.5, maxZ: -10.3, kind: 'floor_slab', walkableTop: true },
  { id: 'obs-hatch-cryo', minX: -1.1, maxX: 1.1, minY: 3.4, maxY: 3.8, minZ: -12.5, maxZ: -10.3, kind: 'hatch', walkableTop: true, maxHp: 90 },
  { id: 'obs-slab-h2', minX: 1.1, maxX: 11.5, minY: 3.4, maxY: 3.8, minZ: -12.5, maxZ: -10.3, kind: 'floor_slab', walkableTop: true },
  { id: 'obs-hatch-east', minX: 11.5, maxX: 13.7, minY: 3.4, maxY: 3.8, minZ: -12.5, maxZ: -10.3, kind: 'hatch', walkableTop: true, maxHp: 90 },
  { id: 'obs-slab-h3', minX: 13.7, maxX: 19, minY: 3.4, maxY: 3.8, minZ: -12.5, maxZ: -10.3, kind: 'floor_slab', walkableTop: true },

  { id: 'obs-slab-mid', minX: -19, maxX: 19, minY: 3.4, maxY: 3.8, minZ: -10.3, maxZ: -2, kind: 'floor_slab', walkableTop: true },

  { id: 'obs-slab-l1', minX: -19, maxX: -12.2, minY: 3.4, maxY: 3.8, minZ: -2, maxZ: 2.5, kind: 'floor_slab', walkableTop: true },
  { id: 'obs-soft-floor-1', minX: -12.2, maxX: -7.5, minY: 3.4, maxY: 3.8, minZ: -2, maxZ: 2.5, kind: 'soft_floor', walkableTop: true, maxHp: 220 },
  { id: 'obs-slab-l2', minX: -7.5, maxX: 9.5, minY: 3.4, maxY: 3.8, minZ: -2, maxZ: 2.5, kind: 'floor_slab', walkableTop: true },
  { id: 'obs-hatch-lodge', minX: 9.5, maxX: 11.7, minY: 3.4, maxY: 3.8, minZ: -2, maxZ: 2.5, kind: 'hatch', walkableTop: true, maxHp: 90 },
  { id: 'obs-slab-l3', minX: 11.7, maxX: 19, minY: 3.4, maxY: 3.8, minZ: -2, maxZ: 2.5, kind: 'floor_slab', walkableTop: true },

  { id: 'obs-slab-s-main', minX: -19, maxX: 19, minY: 3.4, maxY: 3.8, minZ: 2.5, maxZ: 7.5, kind: 'floor_slab', walkableTop: true },
  { id: 'obs-slab-s-ctr', minX: -7.5, maxX: 7.5, minY: 3.4, maxY: 3.8, minZ: 7.5, maxZ: 17, kind: 'floor_slab', walkableTop: true },
  { id: 'obs-balc-w', minX: -21.2, maxX: -19, minY: 3.4, maxY: 3.8, minZ: -6, maxZ: 6, kind: 'floor_slab', walkableTop: true },
  { id: 'obs-balc-e', minX: 19, maxX: 21.2, minY: 3.4, maxY: 3.8, minZ: -6, maxZ: 6, kind: 'floor_slab', walkableTop: true },

  // 2F Walls & Aligned Exterior Rappel Windows (y = 3.8..7.2)
  { id: 'obs-2f-w1', minX: -19, maxX: -18.2, minY: 3.8, maxY: 7.2, minZ: -17, maxZ: -3, kind: 'wall' },
  { id: 'obs-glass-2fw', minX: -18.8, maxX: -18.4, minY: 3.8, maxY: 6.4, minZ: -3, maxZ: 3, kind: 'glass', maxHp: 30 },
  { id: 'obs-2f-w2', minX: -19, maxX: -18.2, minY: 3.8, maxY: 7.2, minZ: 3, maxZ: 17, kind: 'wall' },

  { id: 'obs-2f-e1', minX: 18.2, maxX: 19, minY: 3.8, maxY: 7.2, minZ: -17, maxZ: -3, kind: 'wall' },
  { id: 'obs-glass-2fe', minX: 18.4, maxX: 18.8, minY: 3.8, maxY: 6.4, minZ: -3, maxZ: 3, kind: 'glass', maxHp: 30 },
  { id: 'obs-2f-e2', minX: 18.2, maxX: 19, minY: 3.8, maxY: 7.2, minZ: 3, maxZ: 17, kind: 'wall' },

  { id: 'obs-2f-n1', minX: -18.2, maxX: -3, minY: 3.8, maxY: 7.2, minZ: -17, maxZ: -16.2, kind: 'wall' },
  { id: 'obs-glass-2fn', minX: -3, maxX: 3, minY: 3.8, maxY: 6.4, minZ: -16.8, maxZ: -16.4, kind: 'glass', maxHp: 30 },
  { id: 'obs-2f-n2', minX: 3, maxX: 18.2, minY: 3.8, maxY: 7.2, minZ: -17, maxZ: -16.2, kind: 'wall' },

  { id: 'obs-2f-s1', minX: -7.5, maxX: -2.5, minY: 3.8, maxY: 7.2, minZ: 16.2, maxZ: 17, kind: 'wall' },
  { id: 'obs-glass-2fs', minX: -2.5, maxX: 2.5, minY: 3.8, maxY: 6.4, minZ: 16.4, maxZ: 16.8, kind: 'glass', maxHp: 30 },
  { id: 'obs-2f-s2', minX: 2.5, maxX: 7.5, minY: 3.8, maxY: 7.2, minZ: 16.2, maxZ: 17, kind: 'wall' },

  // 2F Interior Dome Deck Partitions & Cover
  { id: 'obs-soft-2f-w', minX: -7.2, maxX: -6.6, minY: 3.8, maxY: 7.0, minZ: -11, maxZ: -5, kind: 'soft_wall', maxHp: 140 },
  { id: 'obs-soft-2f-e', minX: 6.6, maxX: 7.2, minY: 3.8, maxY: 7.0, minZ: -11, maxZ: -5, kind: 'soft_wall', maxHp: 140 },
  { id: 'obs-2f-cov-dome', minX: -2.2, maxX: 2.2, minY: 3.8, maxY: 5.05, minZ: -4.2, maxZ: -3.2, kind: 'cover' },
  { id: 'obs-2f-cov-dome-w', minX: -4.6, maxX: -3.4, minY: 3.8, maxY: 5.15, minZ: -9.8, maxZ: -7.4, kind: 'cover' },
  { id: 'obs-2f-cov-study', minX: 8.5, maxX: 11.5, minY: 3.8, maxY: 5.05, minZ: -0.5, maxZ: 0.5, kind: 'cover' },
];

const OBSERVATORY_RAMPS: ArenaRamp[] = [
  { id: 'obs-stair-w', minX: -16.8, maxX: -7.5, minZ: 9.5, maxZ: 13.5, axis: 'x', lowY: 0, highY: 3.8, highEnd: 'max' },
  { id: 'obs-stair-e', minX: 7.5, maxX: 16.8, minZ: 9.5, maxZ: 13.5, axis: 'x', lowY: 0, highY: 3.8, highEnd: 'min' },
];

export const MAP_DEFINITIONS: Record<MapId, MapDefinition> = {
  annex: {
    id: 'annex',
    name: 'Sovereign Annex',
    subtitle: '2-Story Diplomatic Compound · Rappels & Soft Breaches',
    environmentTag: '2F COMPOUND',
    accentHex: '#f59e0b',
    prepBarrierAbsX: 22,
    buildingBounds: { minX: -20, maxX: 20, minZ: -18, maxZ: 18 },
    droneVents: [
      { id: 'anx-vent-w', minX: -21.2, maxX: -18.8, minZ: -4.6, maxZ: -3.4, y: 0 },
      { id: 'anx-vent-n', minX: -0.6, maxX: 0.6, minZ: -19.2, maxZ: -16.8, y: 0 },
      { id: 'anx-vent-e', minX: 18.8, maxX: 21.2, minZ: 3.4, maxZ: 4.6, y: 0 },
    ],
    boxes: ANNEX_BOXES,
    ramps: ANNEX_RAMPS,
    objectiveSites: [
      { id: 'site-a', code: 'A', label: 'Site A · 1F Archive', x: 0, y: 0, z: -12, radius: 5.0 },
      { id: 'site-b', code: 'B', label: 'Site B · 2F Executive', x: 0, y: 3.8, z: 0, radius: 5.0 },
    ],
    sitePairs: [
      {
        id: 'anx-pair-1f',
        label: '1F Archive & Central Atrium',
        floorLabel: '1F',
        sites: [
          { id: 'site-a', code: 'A', label: 'Site A · 1F Archive', x: 0, y: 0, z: -12, radius: 5.5 },
          { id: 'site-b', code: 'B', label: 'Site B · 1F Atrium', x: 0, y: 0, z: 0, radius: 5.2 },
        ],
        defenderSpawns: [
          { id: 'anx-r-archive', label: '1F Archive Vault', side: 'crimson', floorLabel: '1F', x: 0, y: 0, z: -14, yaw: Math.PI / 2 },
          { id: 'anx-r-atrium', label: '1F Central Atrium', side: 'crimson', floorLabel: '1F', x: 3.5, y: 0, z: 2, yaw: Math.PI / 2 },
          { id: 'anx-r-east', label: 'East Security Hall', side: 'crimson', floorLabel: '1F', x: 16, y: 0, z: 0, yaw: Math.PI / 2 },
        ],
      },
      {
        id: 'anx-pair-2f',
        label: '2F Executive & East Office',
        floorLabel: '2F',
        sites: [
          { id: 'site-a', code: 'A', label: 'Site A · 2F Executive', x: 0, y: 3.8, z: 0, radius: 5.0 },
          { id: 'site-b', code: 'B', label: 'Site B · 2F East Office', x: 13.5, y: 3.8, z: -4, radius: 4.6 },
        ],
        defenderSpawns: [
          { id: 'anx-r-exec', label: '2F Executive', side: 'crimson', floorLabel: '2F', x: 0, y: 3.8, z: 0, yaw: Math.PI / 2 },
          { id: 'anx-r-east-2f', label: '2F East Office', side: 'crimson', floorLabel: '2F', x: 13.5, y: 3.8, z: -4, yaw: Math.PI / 2 },
          { id: 'anx-r-west-2f', label: '2F West Office', side: 'crimson', floorLabel: '2F', x: -13.5, y: 3.8, z: -4, yaw: Math.PI / 2 },
        ],
      },
    ],
    cobaltSpawns: [
      { id: 'anx-c-west', label: 'West Courtyard', side: 'cobalt', floorLabel: 'EXT', x: -34, y: 0, z: 0, yaw: -Math.PI / 2 },
      { id: 'anx-c-nw', label: 'North-West Gate', side: 'cobalt', floorLabel: 'EXT', x: -33, y: 0, z: -27, yaw: -Math.PI / 2 - 0.65 },
      { id: 'anx-c-sw', label: 'South-West Garden', side: 'cobalt', floorLabel: 'EXT', x: -28, y: 0, z: 24, yaw: -Math.PI / 2 + 0.65 },
      { id: 'anx-c-balc', label: 'South Courtyard', side: 'cobalt', floorLabel: 'EXT', x: -12, y: 0, z: 34, yaw: -0.34 },
    ],
    crimsonSpawns: [
      { id: 'anx-r-archive', label: '1F Archive Vault', side: 'crimson', floorLabel: '1F', x: 0, y: 0, z: -14, yaw: Math.PI / 2 },
      { id: 'anx-r-exec', label: '2F Executive', side: 'crimson', floorLabel: '2F', x: 0, y: 3.8, z: 0, yaw: Math.PI / 2 },
      { id: 'anx-r-east', label: 'East Security Hall', side: 'crimson', floorLabel: '1F', x: 16, y: 0, z: 0, yaw: Math.PI / 2 },
      { id: 'anx-r-courtyard', label: 'East Courtyard', side: 'crimson', floorLabel: 'EXT', x: 34, y: 0, z: 0, yaw: Math.PI / 2 },
    ],
    rappels: [
      { id: 'anx-rap-w1', label: 'West Balcony Rappel', x: -23.1, z: -3.5, bottomY: 0, topY: 3.8, topX: -20.8, topZ: -3.5, normalX: -1, normalZ: 0 },
      { id: 'anx-rap-w2', label: 'West Window Rappel', x: -23.1, z: 3.5, bottomY: 0, topY: 3.8, topX: -20.8, topZ: 3.5, normalX: -1, normalZ: 0 },
      { id: 'anx-rap-e1', label: 'East Balcony Rappel', x: 23.1, z: -3.5, bottomY: 0, topY: 3.8, topX: 20.8, topZ: -3.5, normalX: 1, normalZ: 0 },
      { id: 'anx-rap-e2', label: 'East Window Rappel', x: 23.1, z: 3.5, bottomY: 0, topY: 3.8, topX: 20.8, topZ: 3.5, normalX: 1, normalZ: 0 },
      { id: 'anx-rap-n1', label: 'North Facade Rappel', x: -12, z: -19.4, bottomY: 0, topY: 3.8, topX: -12, topZ: -17.2, normalX: 0, normalZ: -1 },
      { id: 'anx-rap-n2', label: 'North Window Rappel', x: 10.5, z: -19.4, bottomY: 0, topY: 3.8, topX: 10.5, topZ: -17.2, normalX: 0, normalZ: -1 },
      { id: 'anx-rap-s1', label: 'South Window Rappel', x: -10.5, z: 19.4, bottomY: 0, topY: 3.8, topX: -10.5, topZ: 17.2, normalX: 0, normalZ: 1 },
      { id: 'anx-rap-s2', label: 'South Facade Rappel', x: 12, z: 19.4, bottomY: 0, topY: 3.8, topX: 12, topZ: 17.2, normalX: 0, normalZ: 1 },
    ],
    pickups: [
      { id: 'pk-anx-1', kind: 'overcharge', x: 0, y: 0, z: 0 },
      { id: 'pk-anx-2', kind: 'shield', x: 0, y: 3.8, z: 11 },
      { id: 'pk-anx-3', kind: 'shield', x: -12, y: 0, z: -12 },
      { id: 'pk-anx-4', kind: 'overcharge', x: 12, y: 0, z: 12 },
    ],
    navNodes: [
      { id: 'w-ext', x: -24, y: 0, z: 0, neighbors: ['w-lobby', 'nw-ext', 'sw-ext'] },
      { id: 'nw-ext', x: -24, y: 0, z: -18, neighbors: ['w-ext', 'n-ext'] },
      { id: 'sw-ext', x: -24, y: 0, z: 18, neighbors: ['w-ext', 's-ext'] },
      { id: 'n-ext', x: 0, y: 0, z: -22, neighbors: ['nw-ext', 'ne-ext', 'n-door'] },
      { id: 's-ext', x: 0, y: 0, z: 22, neighbors: ['sw-ext', 'se-ext', 's-door'] },
      { id: 'ne-ext', x: 24, y: 0, z: -18, neighbors: ['n-ext', 'e-ext'] },
      { id: 'se-ext', x: 24, y: 0, z: 18, neighbors: ['s-ext', 'e-ext'] },
      { id: 'e-ext', x: 24, y: 0, z: 0, neighbors: ['ne-ext', 'se-ext', 'e-lobby'] },
      { id: 'w-lobby', x: -15.5, y: 0, z: 0, neighbors: ['w-ext', 'w-door-mid', 'w-sw-hall'] },
      { id: 'w-door-mid', x: -7.5, y: 0, z: 0, neighbors: ['w-lobby', 'atrium'] },
      { id: 'w-sw-hall', x: -15.5, y: 0, z: 7.5, neighbors: ['w-lobby', 'w-stair-bot'] },
      { id: 'e-lobby', x: 15.5, y: 0, z: 0, neighbors: ['e-ext', 'e-door-mid', 'e-sw-hall', 'e-ne-hall'] },
      { id: 'e-ne-hall', x: 15.5, y: 0, z: -12.5, neighbors: ['e-lobby', 'e-retake'] },
      { id: 'e-retake', x: 10.5, y: 0, z: -12.5, neighbors: ['e-ne-hall', 'site-a'] },
      { id: 'e-door-mid', x: 7.5, y: 0, z: 0, neighbors: ['e-lobby', 'atrium'] },
      { id: 'e-sw-hall', x: 15.5, y: 0, z: 7.5, neighbors: ['e-lobby', 'e-stair-bot'] },
      { id: 'atrium', x: 0, y: 0, z: 0, neighbors: ['w-door-mid', 'e-door-mid', 'archive-door', 's-door'] },
      { id: 'archive-door', x: 0, y: 0, z: -6.5, neighbors: ['atrium', 'site-a'] },
      { id: 'n-door', x: 0, y: 0, z: -15, neighbors: ['n-ext', 'site-a'] },
      { id: 's-door', x: 0, y: 0, z: 14, neighbors: ['s-ext', 'atrium'] },
      { id: 'site-a', x: 0, y: 0, z: -10.2, neighbors: ['archive-door', 'n-door', 'e-retake'] },
      { id: 'w-stair-bot', x: -17.5, y: 0, z: 12.5, neighbors: ['w-sw-hall', 'w-stair-top'] },
      { id: 'e-stair-bot', x: 17.5, y: 0, z: 12.5, neighbors: ['e-sw-hall', 'e-stair-top'] },
      { id: 'w-stair-top', x: -5.5, y: 3.8, z: 12.5, neighbors: ['w-stair-bot', 'w-2f-door', 'e-stair-top'] },
      { id: 'e-stair-top', x: 5.5, y: 3.8, z: 12.5, neighbors: ['e-stair-bot', 'e-2f-door', 'w-stair-top'] },
      { id: 'w-2f-door', x: -8.2, y: 3.8, z: 2.8, neighbors: ['w-stair-top', 'site-b', 'n-2f'] },
      { id: 'e-2f-door', x: 8.2, y: 3.8, z: 2.8, neighbors: ['e-stair-top', 'site-b', 'n-2f'] },
      { id: 'site-b', x: 0, y: 3.8, z: 0, neighbors: ['w-2f-door', 'e-2f-door', 'n-2f'] },
      { id: 'n-2f', x: 0, y: 3.8, z: -12.5, neighbors: ['site-b', 'w-2f-door', 'e-2f-door'] },
    ],
    rooms: [
      { label: 'ARCHIVE (A)', x: 0, z: -12, floor: '1F' },
      { label: 'CENTRAL ATRIUM', x: 0, z: 0, floor: '1F' },
      { label: 'WEST LOBBY', x: -13.5, z: -2, floor: '1F' },
      { label: 'EAST HALL', x: 13.5, z: -2, floor: '1F' },
      { label: 'RED STAIRS', x: -13.5, z: 12.5, floor: '1F' },
      { label: 'YELLOW STAIRS', x: 13.5, z: 12.5, floor: '1F' },
      { label: 'EXECUTIVE (B)', x: 0, z: -2, floor: '2F' },
      { label: 'WEST OFFICE', x: -13.5, z: -4, floor: '2F' },
      { label: 'EAST OFFICE', x: 13.5, z: -4, floor: '2F' },
      { label: 'SOUTH LANDING', x: 0, z: 12.5, floor: '2F' },
    ],
    roomVolumes: [
      { label: 'ARCHIVE (A)', floor: '1F', minX: -7.5, maxX: 7.5, minZ: -18, maxZ: -6.5 },
      { label: 'CENTRAL ATRIUM', floor: '1F', minX: -7.5, maxX: 7.5, minZ: -6.5, maxZ: 9.5 },
      { label: 'WEST LOBBY', floor: '1F', minX: -20, maxX: -7.5, minZ: -18, maxZ: 9.5 },
      { label: 'EAST HALL', floor: '1F', minX: 7.5, maxX: 20, minZ: -18, maxZ: 9.5 },
      { label: 'RED STAIRS', floor: '1F', minX: -20, maxX: -7.5, minZ: 9.5, maxZ: 18 },
      { label: 'YELLOW STAIRS', floor: '1F', minX: 7.5, maxX: 20, minZ: 9.5, maxZ: 18 },
      { label: 'EXECUTIVE (B)', floor: '2F', minX: -8.2, maxX: 8.2, minZ: -18, maxZ: 7.5 },
      { label: 'WEST OFFICE', floor: '2F', minX: -20, maxX: -8.2, minZ: -18, maxZ: 7.5 },
      { label: 'EAST OFFICE', floor: '2F', minX: 8.2, maxX: 20, minZ: -18, maxZ: 7.5 },
      { label: 'SOUTH LANDING', floor: '2F', minX: -7.5, maxX: 7.5, minZ: 7.5, maxZ: 18 },
    ],
  },

  foundry: {
    id: 'foundry',
    name: 'Aegis Foundry',
    subtitle: 'Industrial Smelter · Overhead Observation Glass & Gantry',
    environmentTag: '2F PLANT',
    accentHex: '#06b6d4',
    prepBarrierAbsX: 24,
    buildingBounds: { minX: -22, maxX: 22, minZ: -19, maxZ: 19 },
    droneVents: [
      { id: 'fnd-vent-w', minX: -23.2, maxX: -20.8, minZ: -4.6, maxZ: -3.4, y: 0 },
      { id: 'fnd-vent-s', minX: -0.6, maxX: 0.6, minZ: 17.8, maxZ: 20.2, y: 0 },
      { id: 'fnd-vent-n', minX: 4.4, maxX: 5.6, minZ: -20.2, maxZ: -17.8, y: 0 },
    ],
    boxes: FOUNDRY_BOXES,
    ramps: FOUNDRY_RAMPS,
    objectiveSites: [
      { id: 'site-a', code: 'A', label: 'Site A · Turbine Core', x: 0, y: 0, z: 0, radius: 5.2 },
      { id: 'site-b', code: 'B', label: 'Site B · 2F Overlook', x: 0, y: 3.8, z: -11, radius: 4.8 },
    ],
    sitePairs: [
      {
        id: 'fnd-pair-1f',
        label: '1F Turbine Core & North Loading',
        floorLabel: '1F',
        sites: [
          { id: 'site-a', code: 'A', label: 'Site A · Turbine Core', x: 0, y: 0, z: 0, radius: 5.2 },
          { id: 'site-b', code: 'B', label: 'Site B · North Loading', x: 0, y: 0, z: -13, radius: 4.8 },
        ],
        defenderSpawns: [
          { id: 'fnd-r-core', label: '1F Turbine Core', side: 'crimson', floorLabel: '1F', x: 1.5, y: 0, z: 4.8, yaw: Math.PI / 2 },
          { id: 'fnd-r-east-bay', label: '1F East Core', side: 'crimson', floorLabel: '1F', x: 5.0, y: 0, z: -0.5, yaw: Math.PI / 2 },
          { id: 'fnd-r-load', label: '1F North Loading', side: 'crimson', floorLabel: '1F', x: 2.5, y: 0, z: -13.5, yaw: Math.PI / 2 },
        ],
      },
      {
        id: 'fnd-pair-2f',
        label: '2F Overlook & West Catwalk',
        floorLabel: '2F',
        sites: [
          { id: 'site-a', code: 'A', label: 'Site A · 2F Overlook', x: 0, y: 3.8, z: -11, radius: 4.8 },
          { id: 'site-b', code: 'B', label: 'Site B · 2F West Catwalk', x: -16.5, y: 3.8, z: -2, radius: 4.4 },
        ],
        defenderSpawns: [
          { id: 'fnd-r-ctrl', label: '2F Control Deck', side: 'crimson', floorLabel: '2F', x: 0, y: 3.8, z: -11, yaw: Math.PI / 2 },
          { id: 'fnd-r-overlook-e', label: '2F Overlook East', side: 'crimson', floorLabel: '2F', x: 6.8, y: 3.8, z: -10, yaw: Math.PI / 2 },
          { id: 'fnd-r-cat', label: '2F East Catwalk', side: 'crimson', floorLabel: '2F', x: 16.5, y: 3.8, z: -2, yaw: Math.PI / 2 },
        ],
      },
    ],
    cobaltSpawns: [
      { id: 'fnd-c-west', label: 'West Loading Yard', side: 'cobalt', floorLabel: 'EXT', x: -38, y: 0, z: 0, yaw: -Math.PI / 2 },
      { id: 'fnd-c-nw', label: 'North Gantry Gate', side: 'cobalt', floorLabel: 'EXT', x: -27, y: 0, z: -29, yaw: -Math.PI * 0.75 },
      { id: 'fnd-c-sw', label: 'South Rail Yard', side: 'cobalt', floorLabel: 'EXT', x: -27, y: 0, z: 29, yaw: -Math.PI / 4 },
    ],
    crimsonSpawns: [
      { id: 'fnd-r-core', label: '1F Turbine Core', side: 'crimson', floorLabel: '1F', x: 0, y: 0, z: 1, yaw: Math.PI / 2 },
      { id: 'fnd-r-ctrl', label: '2F Control Deck', side: 'crimson', floorLabel: '2F', x: 0, y: 3.8, z: -11, yaw: Math.PI / 2 },
      { id: 'fnd-r-east', label: 'East Smelter Yard', side: 'crimson', floorLabel: 'EXT', x: 35, y: 0, z: 0, yaw: Math.PI / 2 },
    ],
    rappels: [
      { id: 'fnd-rap-n1', label: 'North Control Rappel', x: -3, z: -22.3, bottomY: 0, topY: 3.8, topX: -3, topZ: -19.8, normalX: 0, normalZ: -1 },
      { id: 'fnd-rap-n2', label: 'North Gantry Rappel', x: 3, z: -22.3, bottomY: 0, topY: 3.8, topX: 3, topZ: -19.8, normalX: 0, normalZ: -1 },
      { id: 'fnd-rap-w1', label: 'West Facade Rappel', x: -23.4, z: -12, bottomY: 0, topY: 3.8, topX: -21.2, topZ: -12, normalX: -1, normalZ: 0 },
      { id: 'fnd-rap-e1', label: 'East Facade Rappel', x: 23.4, z: -12, bottomY: 0, topY: 3.8, topX: 21.2, topZ: -12, normalX: 1, normalZ: 0 },
      { id: 'fnd-rap-s1', label: 'South Yard Rappel', x: -10, z: 20.4, bottomY: 0, topY: 3.8, topX: -10, topZ: 18.2, normalX: 0, normalZ: 1 },
    ],
    pickups: [
      { id: 'pk-fnd-1', kind: 'overcharge', x: 0, y: 0, z: 8 },
      { id: 'pk-fnd-2', kind: 'shield', x: 0, y: 3.8, z: -14 },
      { id: 'pk-fnd-3', kind: 'shield', x: -16, y: 0, z: 0 },
      { id: 'pk-fnd-4', kind: 'overcharge', x: 16, y: 0, z: 0 },
    ],
    navNodes: [
      { id: 'w-ext', x: -26, y: 0, z: 0, neighbors: ['nw-ext', 'sw-ext'] },
      { id: 'nw-ext', x: -25, y: 0, z: -11, neighbors: ['w-ext', 'nw-door', 'n-ext'] },
      { id: 'sw-ext', x: -25, y: 0, z: 11, neighbors: ['w-ext', 'sw-door', 's-ext'] },
      { id: 'e-ext', x: 26, y: 0, z: 0, neighbors: ['ne-ext', 'se-ext'] },
      { id: 'ne-ext', x: 25, y: 0, z: -11, neighbors: ['e-ext', 'ne-door', 'n-ext'] },
      { id: 'se-ext', x: 25, y: 0, z: 11, neighbors: ['e-ext', 'se-door', 's-ext'] },
      { id: 'n-ext', x: 0, y: 0, z: -24, neighbors: ['nw-ext', 'ne-ext', 'n-door'] },
      { id: 's-ext', x: 0, y: 0, z: 24, neighbors: ['sw-ext', 'se-ext', 's-door'] },
      { id: 'nw-door', x: -17, y: 0, z: -11, neighbors: ['nw-ext', 'sw-door', 'core-n-w', 'core-n'] },
      { id: 'sw-door', x: -20.4, y: 0, z: 11, neighbors: ['sw-ext', 'nw-door', 'core', 'w-stair-bot'] },
      { id: 'ne-door', x: 17, y: 0, z: -11, neighbors: ['ne-ext', 'se-door', 'core-n-e', 'core-n'] },
      { id: 'se-door', x: 20.4, y: 0, z: 11, neighbors: ['se-ext', 'ne-door', 'core', 'e-stair-bot'] },
      { id: 'n-door', x: 0, y: 0, z: -15, neighbors: ['n-ext', 'core-n'] },
      { id: 's-door', x: 0, y: 0, z: 15, neighbors: ['s-ext', 'core'] },
      { id: 'core-n', x: 0, y: 0, z: -10, neighbors: ['n-door', 'nw-door', 'ne-door', 'core-n-w', 'core-n-e'] },
      { id: 'core-n-w', x: -5.5, y: 0, z: -10, neighbors: ['core-w', 'core-n', 'nw-door'] },
      { id: 'core-n-e', x: 5.5, y: 0, z: -10, neighbors: ['core-e', 'core-n', 'ne-door'] },
      { id: 'core-w', x: -5.5, y: 0, z: -2, neighbors: ['core-n-w', 'core', 'sw-door', 'mid-stair-bot'] },
      { id: 'core-e', x: 5.5, y: 0, z: -2, neighbors: ['core-n-e', 'core', 'se-door'] },
      { id: 'core', x: 0, y: 0, z: 0, neighbors: ['core-w', 'core-e', 'sw-door', 'se-door', 's-door', 'mid-stair-bot'] },
      { id: 'mid-stair-bot', x: -9.5, y: 0, z: 2.8, neighbors: ['core-w', 'core', 'sw-door', 'mid-stair-top'] },
      { id: 'mid-stair-top', x: -9.5, y: 3.8, z: -8.5, neighbors: ['mid-stair-bot', 'w-catwalk', 'site-b'] },
      { id: 'w-stair-bot', x: -16.5, y: 0, z: 17.2, neighbors: ['sw-door', 'w-stair-top'] },
      { id: 'e-stair-bot', x: 16.5, y: 0, z: 17.2, neighbors: ['se-door', 'e-stair-top'] },
      { id: 'w-stair-top', x: -16.5, y: 3.8, z: 7, neighbors: ['w-stair-bot', 'w-catwalk'] },
      { id: 'e-stair-top', x: 16.5, y: 3.8, z: 7, neighbors: ['e-stair-bot', 'e-catwalk'] },
      { id: 'w-catwalk', x: -14.5, y: 3.8, z: -9, neighbors: ['w-stair-top', 'mid-stair-top', 'site-b'] },
      { id: 'e-catwalk', x: 14.5, y: 3.8, z: -9, neighbors: ['e-stair-top', 'site-b'] },
      { id: 'site-b', x: 0, y: 3.8, z: -10.5, neighbors: ['w-catwalk', 'e-catwalk', 'mid-stair-top'] },
    ],
    rooms: [
      { label: 'TURBINE CORE (A)', x: 0, z: 0, floor: '1F' },
      { label: 'NORTH LOADING', x: 0, z: -14, floor: '1F' },
      { label: 'WEST BAY', x: -16, z: 0, floor: '1F' },
      { label: 'EAST BAY', x: 16, z: 0, floor: '1F' },
      { label: 'WEST STAIRS', x: -16.5, z: 14, floor: '1F' },
      { label: 'EAST STAIRS', x: 16.5, z: 14, floor: '1F' },
      { label: 'OVERLOOK (B)', x: 0, z: -11, floor: '2F' },
      { label: 'WEST CATWALK', x: -16.5, z: 1, floor: '2F' },
      { label: 'EAST CATWALK', x: 16.5, z: 1, floor: '2F' },
    ],
    roomVolumes: [
      { label: 'NORTH LOADING', floor: '1F', minX: -12, maxX: 12, minZ: -19, maxZ: -6.5 },
      { label: 'TURBINE CORE (A)', floor: '1F', minX: -12, maxX: 12, minZ: -6.5, maxZ: 19 },
      { label: 'WEST BAY', floor: '1F', minX: -22, maxX: -12, minZ: -19, maxZ: 9 },
      { label: 'EAST BAY', floor: '1F', minX: 12, maxX: 22, minZ: -19, maxZ: 9 },
      { label: 'WEST STAIRS', floor: '1F', minX: -22, maxX: -12, minZ: 9, maxZ: 19 },
      { label: 'EAST STAIRS', floor: '1F', minX: 12, maxX: 22, minZ: 9, maxZ: 19 },
      { label: 'OVERLOOK (B)', floor: '2F', minX: -12, maxX: 12, minZ: -19, maxZ: -6 },
      { label: 'WEST CATWALK', floor: '2F', minX: -22, maxX: -12, minZ: -19, maxZ: 9 },
      { label: 'EAST CATWALK', floor: '2F', minX: 12, maxX: 22, minZ: -19, maxZ: 9 },
    ],
  },

  estate: {
    id: 'estate',
    name: 'Meridian Estate',
    subtitle: 'Close-Quarters Manor · French Glass & Partition Walls',
    environmentTag: 'CQB MANOR',
    accentHex: '#10b981',
    prepBarrierAbsX: 20,
    buildingBounds: { minX: -18, maxX: 18, minZ: -16, maxZ: 16 },
    droneVents: [
      { id: 'est-vent-w', minX: -19.2, maxX: -16.8, minZ: -3.6, maxZ: -2.4, y: 0 },
      { id: 'est-vent-n', minX: -0.6, maxX: 0.6, minZ: -17.2, maxZ: -14.8, y: 0 },
      { id: 'est-vent-s', minX: -0.6, maxX: 0.6, minZ: 14.8, maxZ: 17.2, y: 0 },
    ],
    boxes: ESTATE_BOXES,
    ramps: ESTATE_RAMPS,
    objectiveSites: [
      { id: 'site-a', code: 'A', label: 'Site A · 1F Parlor', x: -11, y: 0, z: 0, radius: 4.8 },
      { id: 'site-b', code: 'B', label: 'Site B · 2F Gallery', x: 8, y: 3.8, z: -6, radius: 4.8 },
    ],
    sitePairs: [
      {
        id: 'est-pair-1f',
        label: '1F Parlor & East Dining',
        floorLabel: '1F',
        sites: [
          { id: 'site-a', code: 'A', label: 'Site A · 1F Parlor', x: -10.5, y: 0, z: -9.5, radius: 5.0 },
          { id: 'site-b', code: 'B', label: 'Site B · 1F East Dining', x: 11, y: 0, z: -2, radius: 4.6 },
        ],
        defenderSpawns: [
          { id: 'est-r-parlor', label: '1F North Foyer', side: 'crimson', floorLabel: '1F', x: 2.0, y: 0, z: -13.2, yaw: Math.PI / 2 },
          { id: 'est-r-foyer', label: '1F Central Foyer', side: 'crimson', floorLabel: '1F', x: 1.5, y: 0, z: -6.5, yaw: Math.PI / 2 },
          { id: 'est-r-dining', label: '1F East Dining', side: 'crimson', floorLabel: '1F', x: 10.5, y: 0, z: -3.5, yaw: Math.PI / 2 },
        ],
      },
      {
        id: 'est-pair-2f',
        label: '2F Gallery & Master Study',
        floorLabel: '2F',
        sites: [
          { id: 'site-a', code: 'A', label: 'Site A · 2F Gallery', x: 8, y: 3.8, z: -6, radius: 4.8 },
          { id: 'site-b', code: 'B', label: 'Site B · 2F Master Study', x: -9, y: 3.8, z: -6, radius: 4.6 },
        ],
        defenderSpawns: [
          { id: 'est-r-gallery', label: '2F Gallery', side: 'crimson', floorLabel: '2F', x: 8, y: 3.8, z: -6, yaw: Math.PI / 2 },
          { id: 'est-r-study', label: '2F North Study', side: 'crimson', floorLabel: '2F', x: -3.5, y: 3.8, z: -10.5, yaw: Math.PI / 2 },
        ],
      },
    ],
    cobaltSpawns: [
      { id: 'est-c-west', label: 'West Veranda', side: 'cobalt', floorLabel: 'EXT', x: -29, y: 0, z: 0, yaw: -Math.PI / 2 },
      { id: 'est-c-north', label: 'North Pergola', side: 'cobalt', floorLabel: 'EXT', x: -11, y: 0, z: -24, yaw: Math.PI },
      { id: 'est-c-south', label: 'South Fountain', side: 'cobalt', floorLabel: 'EXT', x: -11, y: 0, z: 24, yaw: 0 },
    ],
    crimsonSpawns: [
      { id: 'est-r-parlor', label: '1F Parlor', side: 'crimson', floorLabel: '1F', x: -11, y: 0, z: 0, yaw: Math.PI / 2 },
      { id: 'est-r-gallery', label: '2F Gallery', side: 'crimson', floorLabel: '2F', x: 8, y: 3.8, z: -6, yaw: Math.PI / 2 },
      { id: 'est-r-east', label: 'East Conservatory', side: 'crimson', floorLabel: 'EXT', x: 33, y: 0, z: 0, yaw: Math.PI / 2 },
    ],
    rappels: [
      { id: 'est-rap-n1', label: 'North Gallery Rappel', x: -3, z: -19.3, bottomY: 0, topY: 3.8, topX: -3, topZ: -16.8, normalX: 0, normalZ: -1 },
      { id: 'est-rap-n2', label: 'East Terrace Rappel', x: 3, z: -19.3, bottomY: 0, topY: 3.8, topX: 3, topZ: -16.8, normalX: 0, normalZ: -1 },
      { id: 'est-rap-w1', label: 'West Window Rappel', x: -19.4, z: -6.5, bottomY: 0, topY: 3.8, topX: -17.2, topZ: -6.5, normalX: -1, normalZ: 0 },
      { id: 'est-rap-e1', label: 'East Window Rappel', x: 19.4, z: 6.5, bottomY: 0, topY: 3.8, topX: 17.2, topZ: 6.5, normalX: 1, normalZ: 0 },
      { id: 'est-rap-s1', label: 'South Veranda Rappel', x: 0, z: 17.4, bottomY: 0, topY: 3.8, topX: 0, topZ: 15.2, normalX: 0, normalZ: 1 },
    ],
    pickups: [
      { id: 'pk-est-1', kind: 'overcharge', x: 0, y: 0, z: 6 },
      { id: 'pk-est-2', kind: 'shield', x: 0, y: 3.8, z: -2 },
      { id: 'pk-est-3', kind: 'shield', x: -11, y: 0, z: -10 },
      { id: 'pk-est-4', kind: 'overcharge', x: 11, y: 0, z: 10 },
    ],
    navNodes: [
      { id: 'w-ext', x: -24, y: 0, z: 0, neighbors: ['w-door', 'nw-ext', 'sw-ext', 'w-breach-ext'] },
      { id: 'w-breach-ext', x: -20.2, y: 0, z: 8.5, neighbors: ['w-ext', 'sw-ext', 'parlor-sw'] },
      { id: 'nw-ext', x: -22, y: 0, z: -18, neighbors: ['w-ext', 'n-breach-ext', 'n-ext'] },
      { id: 'n-breach-ext', x: -10.5, y: 0, z: -18.5, neighbors: ['nw-ext', 'n-ext', 'parlor-n'] },
      { id: 'parlor-n', x: -10.5, y: 0, z: -12.5, neighbors: ['n-breach-ext', 'w-door', 'parlor-s'] },
      { id: 'sw-ext', x: -22, y: 0, z: 18, neighbors: ['w-ext', 'w-breach-ext', 's-ext'] },
      { id: 'e-ext', x: 24, y: 0, z: 0, neighbors: ['e-door', 'ne-ext', 'se-ext'] },
      { id: 'ne-ext', x: 22, y: 0, z: -18, neighbors: ['e-ext', 'n-ext'] },
      { id: 'se-ext', x: 22, y: 0, z: 18, neighbors: ['e-ext', 's-ext'] },
      { id: 'n-ext', x: 0, y: 0, z: -22, neighbors: ['nw-ext', 'n-breach-ext', 'ne-ext', 'n-door'] },
      { id: 's-ext', x: 0, y: 0, z: 22, neighbors: ['sw-ext', 'se-ext', 's-door'] },
      { id: 'w-door', x: -14, y: 0, z: 0, neighbors: ['w-ext', 'parlor-n', 'parlor-s', 'parlor-sw', 'w-stair-bot'] },
      { id: 'parlor-sw', x: -12.5, y: 0, z: 6.5, neighbors: ['w-breach-ext', 'w-door', 'parlor-s', 'w-stair-bot'] },
      { id: 'parlor-s', x: -6.2, y: 0, z: -1, neighbors: ['w-door', 'parlor-n', 'parlor-sw', 'foyer-n', 'foyer-s'] },
      { id: 'e-door', x: 14, y: 0, z: 0, neighbors: ['e-ext', 'east-gap', 'e-stair-bot'] },
      { id: 'east-gap', x: 6.2, y: 0, z: 1, neighbors: ['e-door', 'foyer-n', 'foyer-s'] },
      { id: 'n-door', x: 0, y: 0, z: -13, neighbors: ['n-ext', 'foyer-n'] },
      { id: 's-door', x: 0, y: 0, z: 13, neighbors: ['s-ext', 'foyer-s', 'w-stair-bot', 'e-stair-bot'] },
      { id: 'foyer-n', x: 0, y: 0, z: -3.2, neighbors: ['n-door', 'parlor-s', 'east-gap'] },
      { id: 'foyer-s', x: 0, y: 0, z: 3.2, neighbors: ['s-door', 'parlor-s', 'east-gap'] },
      { id: 'w-stair-bot', x: -16, y: 0, z: 10.5, neighbors: ['w-door', 'parlor-sw', 's-door', 'w-stair-top'] },
      { id: 'e-stair-bot', x: 16, y: 0, z: 10.5, neighbors: ['e-door', 's-door', 'e-stair-top'] },
      { id: 'w-stair-top', x: -5.5, y: 3.8, z: 10.5, neighbors: ['w-stair-bot', 's-2f-landing-w', 'gallery-s'] },
      { id: 'e-stair-top', x: 5.5, y: 3.8, z: 10.5, neighbors: ['e-stair-bot', 's-2f-landing-e', 'gallery-s'] },
      { id: 's-2f-landing-w', x: -5.5, y: 3.8, z: 4.5, neighbors: ['w-stair-top', 'study-2f', 'gallery-s'] },
      { id: 's-2f-landing-e', x: 5.5, y: 3.8, z: 4.5, neighbors: ['e-stair-top', 'site-b', 'gallery-s'] },
      { id: 'study-2f', x: -9, y: 3.8, z: -4, neighbors: ['s-2f-landing-w', 'gallery-s'] },
      { id: 'gallery-s', x: 0, y: 3.8, z: -1, neighbors: ['w-stair-top', 'e-stair-top', 's-2f-landing-w', 's-2f-landing-e', 'study-2f', 'site-b'] },
      { id: 'site-b', x: 8, y: 3.8, z: -6, neighbors: ['gallery-s', 's-2f-landing-e'] },
    ],
    rooms: [
      { label: 'PARLOR (A)', x: -11, z: -2, floor: '1F' },
      { label: 'CENTRAL FOYER', x: 0, z: 0, floor: '1F' },
      { label: 'EAST DINING', x: 11, z: -2, floor: '1F' },
      { label: 'WEST STAIRS', x: -11, z: 10.5, floor: '1F' },
      { label: 'EAST STAIRS', x: 11, z: 10.5, floor: '1F' },
      { label: 'GALLERY (B)', x: 8, z: -6, floor: '2F' },
      { label: 'MASTER STUDY', x: -9, z: -6, floor: '2F' },
    ],
    roomVolumes: [
      { label: 'PARLOR (A)', floor: '1F', minX: -18, maxX: -6.2, minZ: -16, maxZ: 8 },
      { label: 'CENTRAL FOYER', floor: '1F', minX: -6.2, maxX: 6.2, minZ: -16, maxZ: 16 },
      { label: 'EAST DINING', floor: '1F', minX: 6.2, maxX: 18, minZ: -16, maxZ: 8 },
      { label: 'WEST STAIRS', floor: '1F', minX: -18, maxX: -6.2, minZ: 8, maxZ: 16 },
      { label: 'EAST STAIRS', floor: '1F', minX: 6.2, maxX: 18, minZ: 8, maxZ: 16 },
      { label: 'GALLERY (B)', floor: '2F', minX: 0, maxX: 18, minZ: -16, maxZ: 5 },
      { label: 'MASTER STUDY', floor: '2F', minX: -18, maxX: 0, minZ: -16, maxZ: 5 },
    ],
  },

  labyrinth: {
    id: 'labyrinth',
    name: 'Prism Labyrinth',
    subtitle: 'Revamped Tactical Laser Tag · Compartmented CQB Chambers',
    environmentTag: 'REVAMPED ARENA',
    accentHex: '#22d3ee',
    prepBarrierAbsX: 21,
    buildingBounds: { minX: -15.5, maxX: 15.5, minZ: -14.5, maxZ: 14.5 },
    boxes: LABYRINTH_BOXES,
    droneVents: [
      { id: 'lab-vent-w', minX: -16.5, maxX: -14.5, minZ: -2.6, maxZ: -1.4, y: 0 },
      { id: 'lab-vent-e', minX: 14.5, maxX: 16.5, minZ: 1.4, maxZ: 2.6, y: 0 },
      { id: 'lab-vent-n', minX: -0.6, maxX: 0.6, minZ: -15.2, maxZ: -13.2, y: 0 },
      { id: 'lab-vent-s', minX: -0.6, maxX: 0.6, minZ: 13.2, maxZ: 15.2, y: 0 },
    ],
    ramps: LABYRINTH_RAMPS,
    objectiveSites: [
      { id: 'site-a', code: 'A', label: 'Site A · Prism Core', x: 0, y: 0.7, z: 0, radius: 5.0 },
      { id: 'site-b', code: 'B', label: 'Site B · North Deck', x: 0, y: 2.6, z: -26, radius: 4.8 },
    ],
    sitePairs: [
      {
        id: 'lab-pair-core',
        label: '1F Prism Core & North Deck',
        floorLabel: '1F',
        sites: [
          { id: 'site-a', code: 'A', label: 'Site A · Prism Core', x: 0, y: 0.7, z: 0, radius: 5.0 },
          { id: 'site-b', code: 'B', label: 'Site B · North Deck', x: 0, y: 2.6, z: -26, radius: 4.8 },
        ],
        defenderSpawns: [
          { id: 'lab-r-mid', label: '1F East Core North', side: 'crimson', floorLabel: '1F', x: 5.2, y: 0.7, z: -3.0, yaw: Math.PI / 2 },
          { id: 'lab-r-core-s', label: '1F East Core South', side: 'crimson', floorLabel: '1F', x: 5.2, y: 0.7, z: 3.0, yaw: Math.PI / 2 },
          { id: 'lab-r-east-flank', label: '1F East Chamber North', side: 'crimson', floorLabel: '1F', x: 11.2, y: 0, z: -3.5, yaw: Math.PI / 2 },
          { id: 'lab-r-core-e', label: '1F East Chamber South', side: 'crimson', floorLabel: '1F', x: 11.2, y: 0, z: 3.5, yaw: Math.PI / 2 },
          { id: 'lab-r-ndeck-core', label: '2F North Deck', side: 'crimson', floorLabel: '2F', x: 3.5, y: 2.6, z: -26, yaw: Math.PI / 2 },
        ],
      },
      {
        id: 'lab-pair-decks',
        label: 'North Deck & South Deck',
        floorLabel: '2F',
        sites: [
          { id: 'site-a', code: 'A', label: 'Site A · North Deck', x: 0, y: 2.6, z: -26, radius: 4.8 },
          { id: 'site-b', code: 'B', label: 'Site B · South Deck', x: 0, y: 2.6, z: 26, radius: 4.8 },
        ],
        defenderSpawns: [
          { id: 'lab-r-ndeck-1', label: '2F North Deck East', side: 'crimson', floorLabel: '2F', x: 2, y: 2.6, z: -26, yaw: Math.PI / 2 },
          { id: 'lab-r-sdeck-1', label: '2F South Deck West', side: 'crimson', floorLabel: '2F', x: -2, y: 2.6, z: 26, yaw: Math.PI / 2 },
          { id: 'lab-r-ndeck-2', label: '2F North Deck Anchor', side: 'crimson', floorLabel: '2F', x: 4, y: 2.6, z: -25, yaw: Math.PI / 2 },
          { id: 'lab-r-ne-ramp', label: '1F North-East Ramp', side: 'crimson', floorLabel: '1F', x: 16, y: 0, z: -26, yaw: Math.PI / 2 },
        ],
      },
    ],
    cobaltSpawns: [
      { id: 'lab-c-mid', label: 'West Airlock', side: 'cobalt', floorLabel: '1F', x: -32, y: 0, z: 0, yaw: -Math.PI / 2 },
      { id: 'lab-c-n', label: 'North-West Wing', side: 'cobalt', floorLabel: '1F', x: -31, y: 0, z: -14, yaw: -Math.PI / 2 + 0.15 },
      { id: 'lab-c-s', label: 'South-West Wing', side: 'cobalt', floorLabel: '1F', x: -31, y: 0, z: 14, yaw: -Math.PI / 2 - 0.15 },
    ],
    crimsonSpawns: [
      { id: 'lab-r-mid', label: 'East Airlock', side: 'crimson', floorLabel: '1F', x: 34, y: 0, z: 0, yaw: Math.PI / 2 },
      { id: 'lab-r-n', label: 'North-East Wing', side: 'crimson', floorLabel: '1F', x: 33, y: 0, z: -18, yaw: Math.PI / 2 - 0.15 },
      { id: 'lab-r-s', label: 'South-East Wing', side: 'crimson', floorLabel: '1F', x: 33, y: 0, z: 18, yaw: Math.PI / 2 + 0.15 },
    ],
    rappels: [
      { id: 'lab-rap-n', label: 'North Deck Rappel', x: 0, z: -31.2, bottomY: 0, topY: 2.6, topX: 0, topZ: -28.8, normalX: 0, normalZ: -1 },
      { id: 'lab-rap-s', label: 'South Deck Rappel', x: 0, z: 31.2, bottomY: 0, topY: 2.6, topX: 0, topZ: 28.8, normalX: 0, normalZ: 1 },
      { id: 'lab-rap-w', label: 'West Core Rappel', x: -16.8, z: 0, bottomY: 0, topY: 3.4, topX: -14.8, topZ: 0, normalX: -1, normalZ: 0 },
      { id: 'lab-rap-e', label: 'East Core Rappel', x: 16.8, z: 0, bottomY: 0, topY: 3.4, topX: 14.8, topZ: 0, normalX: 1, normalZ: 0 },
      { id: 'lab-rap-nc', label: 'North Core Rappel', x: 0, z: -15.8, bottomY: 0, topY: 3.4, topX: 0, topZ: -13.8, normalX: 0, normalZ: -1 },
      { id: 'lab-rap-sc', label: 'South Core Rappel', x: 0, z: 15.8, bottomY: 0, topY: 3.4, topX: 0, topZ: 13.8, normalX: 0, normalZ: 1 },
    ],
    pickups: [
      { id: 'pk-lab-1', kind: 'overcharge', x: 0, y: 0.7, z: -4.0 },
      { id: 'pk-lab-2', kind: 'overcharge', x: 0, y: 0.7, z: 4.0 },
      { id: 'pk-lab-3', kind: 'shield', x: 0, y: 2.6, z: -26 },
      { id: 'pk-lab-4', kind: 'shield', x: 0, y: 2.6, z: 26 },
      { id: 'pk-lab-5', kind: 'shield', x: -20, y: 0, z: 0 },
      { id: 'pk-lab-6', kind: 'shield', x: 20, y: 0, z: 0 },
    ],
    navNodes: [
      { id: 'w-air', x: -31, y: 0, z: 0, neighbors: ['w-baf-n-out', 'w-baf-s-out', 'w-n-wing', 'w-s-wing'] },
      { id: 'w-baf-n-out', x: -30, y: 0, z: -4.2, neighbors: ['w-air', 'w-baf-n', 'w-n-wing'] },
      { id: 'w-baf-s-out', x: -30, y: 0, z: 4.2, neighbors: ['w-air', 'w-baf-s', 'w-s-wing'] },
      { id: 'w-baf-n', x: -23, y: 0, z: -4.2, neighbors: ['w-baf-n-out', 'w-door-mid', 'w-n-lane'] },
      { id: 'w-baf-s', x: -23, y: 0, z: 4.2, neighbors: ['w-baf-s-out', 'w-door-mid', 'w-s-lane'] },
      { id: 'w-n-wing', x: -30, y: 0, z: -22, neighbors: ['w-air', 'n-deck-ramp'] },
      { id: 'w-s-wing', x: -30, y: 0, z: 22, neighbors: ['w-air', 's-lane-outer'] },
      { id: 'w-n-lane', x: -19, y: 0, z: -14, neighbors: ['w-baf-n', 'w-door-mid', 'w-nw-corner'] },
      { id: 'w-nw-corner', x: -19, y: 0, z: -26, neighbors: ['w-n-lane', 'w-n-wing', 'n-deck-ramp', 'n-outer-w'] },
      { id: 'w-s-lane', x: -19, y: 0, z: 14, neighbors: ['w-baf-s', 'w-door-mid', 'w-soft-in', 'w-sw-corner'] },
      { id: 'w-sw-corner', x: -19, y: 0, z: 26, neighbors: ['w-s-lane', 'w-s-wing', 's-lane-outer', 's-outer-w'] },
      { id: 'w-soft-in', x: -12.5, y: 0, z: 7.5, neighbors: ['w-s-lane', 'center-w'] },
      { id: 'w-door-mid', x: -15, y: 0, z: 0, neighbors: ['w-baf-n', 'w-baf-s', 'w-n-lane', 'w-s-lane', 'center-w'] },
      { id: 'e-air', x: 31, y: 0, z: 0, neighbors: ['e-baf-n-out', 'e-baf-s-out', 'e-n-wing', 'e-s-wing'] },
      { id: 'e-baf-n-out', x: 30, y: 0, z: -4.2, neighbors: ['e-air', 'e-baf-n', 'e-n-wing'] },
      { id: 'e-baf-s-out', x: 30, y: 0, z: 4.2, neighbors: ['e-air', 'e-baf-s', 'e-s-wing'] },
      { id: 'e-baf-n', x: 23, y: 0, z: -4.2, neighbors: ['e-baf-n-out', 'e-door-mid', 'e-n-lane'] },
      { id: 'e-baf-s', x: 23, y: 0, z: 4.2, neighbors: ['e-baf-s-out', 'e-door-mid', 'e-s-lane'] },
      { id: 'e-n-wing', x: 30, y: 0, z: -22, neighbors: ['e-air', 'n-lane-outer'] },
      { id: 'e-s-wing', x: 30, y: 0, z: 22, neighbors: ['e-air', 's-deck-ramp'] },
      { id: 'e-n-lane', x: 19, y: 0, z: -14, neighbors: ['e-baf-n', 'e-door-mid', 'n-lane-outer'] },
      { id: 'e-s-lane', x: 19, y: 0, z: 14, neighbors: ['e-baf-s', 'e-door-mid', 's-deck-ramp'] },
      { id: 'e-door-mid', x: 15, y: 0, z: 0, neighbors: ['e-baf-n', 'e-baf-s', 'e-n-lane', 'e-s-lane', 'center-e'] },
      { id: 'center-w', x: -7.5, y: 0.35, z: 0, neighbors: ['w-door-mid', 'w-soft-in', 'center-w-top'] },
      { id: 'center-w-top', x: -5.2, y: 0.7, z: 0, neighbors: ['center-w', 'center-nw', 'center-sw'] },
      { id: 'center-e', x: 7.5, y: 0.35, z: 0, neighbors: ['e-door-mid', 'center-e-top'] },
      { id: 'center-e-top', x: 5.2, y: 0.7, z: 0, neighbors: ['center-e', 'center-ne', 'center-se'] },
      { id: 'center-nw', x: -4.8, y: 0.7, z: -4.8, neighbors: ['center-w-top', 'center-n'] },
      { id: 'center-sw', x: -4.8, y: 0.7, z: 4.8, neighbors: ['center-w-top', 'center-s'] },
      { id: 'center-ne', x: 4.8, y: 0.7, z: -4.8, neighbors: ['center-e-top', 'center-n'] },
      { id: 'center-se', x: 4.8, y: 0.7, z: 4.8, neighbors: ['center-e-top', 'center-s'] },
      { id: 'center-n', x: 0, y: 0.7, z: -4.8, neighbors: ['center-nw', 'center-ne', 'n-door'] },
      { id: 'center-s', x: 0, y: 0.7, z: 4.8, neighbors: ['center-sw', 'center-se', 's-door'] },
      { id: 'n-door', x: 2.2, y: 0, z: -14, neighbors: ['center-n', 'n-door-out'] },
      { id: 'n-door-out', x: 2.2, y: 0, z: -19.5, neighbors: ['n-door', 'n-outer-w', 'n-outer-e'] },
      { id: 's-door', x: -2.2, y: 0, z: 14, neighbors: ['center-s', 's-door-out'] },
      { id: 's-door-out', x: -2.2, y: 0, z: 19.5, neighbors: ['s-door', 's-outer-w', 's-outer-e'] },
      { id: 'n-outer-w', x: -16, y: 0, z: -31.5, neighbors: ['w-nw-corner', 'n-deck-ramp', 'n-door-out', 'n-outer-e'] },
      { id: 'n-outer-e', x: 16, y: 0, z: -31.5, neighbors: ['n-outer-w', 'n-lane-outer', 'n-door-out'] },
      { id: 's-outer-w', x: -16, y: 0, z: 31.5, neighbors: ['w-sw-corner', 's-lane-outer', 's-door-out', 's-outer-e'] },
      { id: 's-outer-e', x: 16, y: 0, z: 31.5, neighbors: ['s-outer-w', 's-deck-ramp', 's-door-out'] },
      { id: 'n-lane-outer', x: 16, y: 0, z: -26, neighbors: ['e-n-wing', 'e-n-lane', 'n-outer-e', 'n-deck-e'] },
      { id: 's-lane-outer', x: -16, y: 0, z: 26, neighbors: ['w-s-wing', 'w-sw-corner', 's-outer-w', 's-deck-w'] },
      { id: 'n-deck-ramp', x: -16, y: 0, z: -26, neighbors: ['w-n-wing', 'w-nw-corner', 'n-outer-w', 'n-deck-w'] },
      { id: 'n-deck-w', x: -7.5, y: 2.6, z: -26, neighbors: ['n-deck-ramp', 'n-deck'] },
      { id: 'n-deck-e', x: 7.5, y: 2.6, z: -26, neighbors: ['n-lane-outer', 'n-deck'] },
      { id: 'n-deck', x: 0, y: 2.6, z: -26, neighbors: ['n-deck-w', 'n-deck-e'] },
      { id: 's-deck-ramp', x: 16, y: 0, z: 26, neighbors: ['e-s-wing', 'e-s-lane', 's-outer-e', 's-deck-e'] },
      { id: 's-deck-w', x: -7.5, y: 2.6, z: 26, neighbors: ['s-lane-outer', 's-deck'] },
      { id: 's-deck-e', x: 7.5, y: 2.6, z: 26, neighbors: ['s-deck-ramp', 's-deck'] },
      { id: 's-deck', x: 0, y: 2.6, z: 26, neighbors: ['s-deck-w', 's-deck-e'] },
    ],
    rooms: [
      { label: 'PRISM CORE (A)', x: 0, z: 0, floor: '1F' },
      { label: 'WEST CHAMBER', x: -20, z: 0, floor: '1F' },
      { label: 'EAST CHAMBER', x: 20, z: 0, floor: '1F' },
      { label: 'NORTH DECK (B)', x: 0, z: -26, floor: '2F' },
      { label: 'SOUTH DECK', x: 0, z: 26, floor: '2F' },
    ],
    roomVolumes: [
      { label: 'PRISM CORE (A)', floor: '1F', minX: -14.8, maxX: 14.8, minZ: -14, maxZ: 14 },
      { label: 'WEST CHAMBER', floor: '1F', minX: -42, maxX: -14.8, minZ: -24, maxZ: 24 },
      { label: 'EAST CHAMBER', floor: '1F', minX: 14.8, maxX: 42, minZ: -24, maxZ: 24 },
      { label: 'NORTH DECK (B)', floor: '2F', minX: -10, maxX: 10, minZ: -31, maxZ: -21 },
      { label: 'SOUTH DECK', floor: '2F', minX: -10, maxX: 10, minZ: 21, maxZ: 31 },
    ],
  },

  harbor: {
    id: 'harbor',
    name: 'Vanguard Harbor',
    subtitle: 'Coastal Research Vault · Pier Bulkheads & Telemetry Bridge',
    environmentTag: '2F COASTAL VAULT',
    accentHex: '#0ea5e9',
    prepBarrierAbsX: 23,
    buildingBounds: { minX: -20, maxX: 20, minZ: -17, maxZ: 17 },
    droneVents: [
      { id: 'har-vent-w', minX: -21.2, maxX: -18.8, minZ: -4.6, maxZ: -3.4, y: 0 },
      { id: 'har-vent-e', minX: 18.8, maxX: 21.2, minZ: 3.4, maxZ: 4.6, y: 0 },
      { id: 'har-vent-n', minX: -5.6, maxX: -4.4, minZ: -18.2, maxZ: -15.8, y: 0 },
      { id: 'har-vent-s', minX: 4.4, maxX: 5.6, minZ: 15.8, maxZ: 18.2, y: 0 },
    ],
    boxes: HARBOR_BOXES,
    ramps: HARBOR_RAMPS,
    objectiveSites: [
      { id: 'site-a', code: 'A', label: 'Site A · 1F Cargo Vault', x: -9, y: 0, z: -9, radius: 5.0 },
      { id: 'site-b', code: 'B', label: 'Site B · 2F Telemetry Bridge', x: 0, y: 3.8, z: -9, radius: 5.0 },
    ],
    sitePairs: [
      {
        id: 'har-pair-1f',
        label: '1F Cargo Vault & Hydro Bay',
        floorLabel: '1F',
        sites: [
          { id: 'site-a', code: 'A', label: 'Site A · 1F Cargo Vault', x: -9, y: 0, z: -9, radius: 5.0 },
          { id: 'site-b', code: 'B', label: 'Site B · 1F Hydro Bay', x: 9, y: 0, z: -9, radius: 5.0 },
        ],
        defenderSpawns: [
          { id: 'har-r-vault', label: '1F North Connector', side: 'crimson', floorLabel: '1F', x: 5.5, y: 0, z: -13.5, yaw: Math.PI / 2 },
          { id: 'har-r-hydro', label: '1F Hydro Bay', side: 'crimson', floorLabel: '1F', x: 12.5, y: 0, z: -11, yaw: Math.PI / 2 },
          { id: 'har-r-slip', label: '1F East Hydro', side: 'crimson', floorLabel: '1F', x: 12, y: 0, z: -3.5, yaw: Math.PI / 2 },
        ],
      },
      {
        id: 'har-pair-2f',
        label: '2F Telemetry Bridge & Comms Deck',
        floorLabel: '2F',
        sites: [
          { id: 'site-a', code: 'A', label: 'Site A · 2F Telemetry Bridge', x: 0, y: 3.8, z: -9, radius: 5.0 },
          { id: 'site-b', code: 'B', label: 'Site B · 2F Comms Deck', x: -11, y: 3.8, z: 3, radius: 4.8 },
        ],
        defenderSpawns: [
          { id: 'har-r-bridge', label: '2F Telemetry Bridge', side: 'crimson', floorLabel: '2F', x: 0, y: 3.8, z: -9, yaw: Math.PI / 2 },
          { id: 'har-r-comms', label: '2F Comms Deck', side: 'crimson', floorLabel: '2F', x: -11, y: 3.8, z: 3, yaw: Math.PI / 2 },
          { id: 'har-r-ebridge', label: '2F East Bridge', side: 'crimson', floorLabel: '2F', x: 11, y: 3.8, z: 3, yaw: Math.PI / 2 },
        ],
      },
    ],
    cobaltSpawns: [
      { id: 'har-c-west', label: 'West Pier', side: 'cobalt', floorLabel: 'EXT', x: -34, y: 0, z: 0, yaw: -Math.PI / 2 },
      { id: 'har-c-nw', label: 'North-West Seawall', side: 'cobalt', floorLabel: 'EXT', x: -27, y: 0, z: -24, yaw: -Math.PI / 2 - 0.6 },
      { id: 'har-c-sw', label: 'South-West Quay', side: 'cobalt', floorLabel: 'EXT', x: -27, y: 0, z: 24, yaw: -Math.PI / 2 + 0.6 },
      { id: 'har-c-north', label: 'North Breakwater', side: 'cobalt', floorLabel: 'EXT', x: -8, y: 0, z: -31, yaw: Math.PI },
    ],
    crimsonSpawns: [
      { id: 'har-r-vault', label: '1F Cargo Vault', side: 'crimson', floorLabel: '1F', x: -9, y: 0, z: -12, yaw: Math.PI / 2 },
      { id: 'har-r-bridge', label: '2F Telemetry Bridge', side: 'crimson', floorLabel: '2F', x: 0, y: 3.8, z: -9, yaw: Math.PI / 2 },
      { id: 'har-r-east', label: 'East Dock Apron', side: 'crimson', floorLabel: 'EXT', x: 34, y: 0, z: 0, yaw: Math.PI / 2 },
    ],
    rappels: [
      { id: 'har-rap-w1', label: 'West Pier Balcony Rappel', x: -23.1, z: -2.5, bottomY: 0, topY: 3.8, topX: -20.8, topZ: -2.5, normalX: -1, normalZ: 0 },
      { id: 'har-rap-w2', label: 'West Window Rappel', x: -23.1, z: 2.5, bottomY: 0, topY: 3.8, topX: -20.8, topZ: 2.5, normalX: -1, normalZ: 0 },
      { id: 'har-rap-e1', label: 'East Dock Balcony Rappel', x: 23.1, z: -2.5, bottomY: 0, topY: 3.8, topX: 20.8, topZ: -2.5, normalX: 1, normalZ: 0 },
      { id: 'har-rap-e2', label: 'East Window Rappel', x: 23.1, z: 2.5, bottomY: 0, topY: 3.8, topX: 20.8, topZ: 2.5, normalX: 1, normalZ: 0 },
      { id: 'har-rap-n1', label: 'North Telemetry Rappel', x: 0, z: -18.4, bottomY: 0, topY: 3.8, topX: 0, topZ: -16.0, normalX: 0, normalZ: -1 },
      { id: 'har-rap-s1', label: 'South Slip Rappel', x: 0, z: 18.4, bottomY: 0, topY: 3.8, topX: 0, topZ: 16.0, normalX: 0, normalZ: 1 },
    ],
    pickups: [
      { id: 'pk-har-1', kind: 'overcharge', x: 0, y: 0, z: 4 },
      { id: 'pk-har-2', kind: 'shield', x: 0, y: 3.8, z: 6 },
      { id: 'pk-har-3', kind: 'shield', x: -14, y: 0, z: -12 },
      { id: 'pk-har-4', kind: 'overcharge', x: 14, y: 0, z: -12 },
    ],
    navNodes: [
      { id: 'w-ext', x: -24, y: 0, z: 0, neighbors: ['w-door', 'nw-ext', 'sw-ext', 'w-breach-ext'] },
      { id: 'w-breach-ext', x: -21, y: 0, z: -8, neighbors: ['w-ext', 'nw-ext', 'vault-w'] },
      { id: 'vault-w', x: -15.5, y: 0, z: -8, neighbors: ['w-breach-ext', 'vault-mid'] },
      { id: 'nw-ext', x: -24, y: 0, z: -19, neighbors: ['w-ext', 'w-breach-ext', 'n-breach-ext', 'n-ext'] },
      { id: 'n-breach-ext', x: -10, y: 0, z: -19.5, neighbors: ['nw-ext', 'n-ext', 'vault-n'] },
      { id: 'vault-n', x: -10, y: 0, z: -14, neighbors: ['n-breach-ext', 'vault-mid', 'n-door'] },
      { id: 'sw-ext', x: -24, y: 0, z: 19, neighbors: ['w-ext', 's-ext'] },
      { id: 'n-ext', x: 0, y: 0, z: -21, neighbors: ['nw-ext', 'n-breach-ext', 'ne-ext', 'n-door'] },
      { id: 's-ext', x: 0, y: 0, z: 21, neighbors: ['sw-ext', 'se-ext', 's-door'] },
      { id: 'ne-ext', x: 24, y: 0, z: -19, neighbors: ['n-ext', 'e-ext'] },
      { id: 'se-ext', x: 24, y: 0, z: 19, neighbors: ['s-ext', 'e-ext'] },
      { id: 'e-ext', x: 24, y: 0, z: 0, neighbors: ['ne-ext', 'se-ext', 'e-door'] },
      { id: 'w-door', x: -15, y: 0, z: 0, neighbors: ['w-ext', 'slip-w', 'w-stair-bot'] },
      { id: 'e-door', x: 15, y: 0, z: 0, neighbors: ['e-ext', 'slip-e', 'e-stair-bot'] },
      { id: 'n-door', x: 0, y: 0, z: -14, neighbors: ['n-ext', 'vault-n', 'vault-mid', 'hydro-mid'] },
      { id: 's-door', x: 0, y: 0, z: 13, neighbors: ['s-ext', 'slip-ctr', 'w-stair-bot', 'e-stair-bot'] },
      { id: 'slip-w', x: -9, y: 0, z: 2.5, neighbors: ['w-door', 'slip-ctr', 'vault-door', 'w-stair-bot'] },
      { id: 'slip-e', x: 9, y: 0, z: 2.5, neighbors: ['e-door', 'slip-ctr', 'hydro-door', 'e-stair-bot'] },
      { id: 'slip-ctr', x: 0, y: 0, z: 4.5, neighbors: ['s-door', 'slip-w', 'slip-e', 'center-gap'] },
      { id: 'vault-door', x: -9, y: 0, z: -1.5, neighbors: ['slip-w', 'vault-mid'] },
      { id: 'hydro-door', x: 9, y: 0, z: -1.5, neighbors: ['slip-e', 'hydro-mid'] },
      { id: 'vault-mid', x: -9, y: 0, z: -9, neighbors: ['vault-door', 'vault-w', 'vault-n', 'n-door', 'center-gap'] },
      { id: 'hydro-mid', x: 9, y: 0, z: -9, neighbors: ['hydro-door', 'n-door', 'center-gap'] },
      { id: 'center-gap', x: 0, y: 0, z: -5.5, neighbors: ['slip-ctr', 'vault-mid', 'hydro-mid'] },
      { id: 'w-stair-bot', x: -17, y: 0, z: 11.5, neighbors: ['w-door', 'slip-w', 's-door', 'w-stair-top'] },
      { id: 'e-stair-bot', x: 17, y: 0, z: 11.5, neighbors: ['e-door', 'slip-e', 's-door', 'e-stair-top'] },
      { id: 'w-stair-top', x: -7, y: 3.8, z: 11.5, neighbors: ['w-stair-bot', 'e-stair-top', 's-2f-mid-w'] },
      { id: 'e-stair-top', x: 7, y: 3.8, z: 11.5, neighbors: ['e-stair-bot', 'w-stair-top', 's-2f-mid-e'] },
      { id: 's-2f-mid-w', x: -5.0, y: 3.8, z: 5.5, neighbors: ['w-stair-top', 's-2f-mid-e', 'comms-2f'] },
      { id: 's-2f-mid-e', x: 5.0, y: 3.8, z: 5.5, neighbors: ['e-stair-top', 's-2f-mid-w', 'ebridge-2f'] },
      { id: 'comms-2f', x: -11, y: 3.8, z: 3, neighbors: ['s-2f-mid-w', 'bridge-2f'] },
      { id: 'ebridge-2f', x: 11, y: 3.8, z: 3, neighbors: ['s-2f-mid-e', 'bridge-2f'] },
      { id: 'bridge-2f', x: 0, y: 3.8, z: -9, neighbors: ['comms-2f', 'ebridge-2f'] },
    ],
    rooms: [
      { label: 'CARGO VAULT (A)', x: -9, z: -9, floor: '1F' },
      { label: 'HYDRO BAY (B)', x: 9, z: -9, floor: '1F' },
      { label: 'CENTRAL SLIP', x: 0, z: 5, floor: '1F' },
      { label: 'WEST STAIRS', x: -13, z: 11.5, floor: '1F' },
      { label: 'EAST STAIRS', x: 13, z: 11.5, floor: '1F' },
      { label: 'TELEMETRY BRIDGE', x: 0, z: -9, floor: '2F' },
      { label: 'COMMS DECK', x: -11, z: 3, floor: '2F' },
      { label: 'EAST BRIDGE', x: 11, z: 3, floor: '2F' },
      { label: 'SOUTH CATWALK', x: 0, z: 11.5, floor: '2F' },
    ],
    roomVolumes: [
      { label: 'CARGO VAULT (A)', floor: '1F', minX: -20, maxX: 0, minZ: -17, maxZ: -1.5 },
      { label: 'HYDRO BAY (B)', floor: '1F', minX: 0, maxX: 20, minZ: -17, maxZ: -1.5 },
      { label: 'CENTRAL SLIP', floor: '1F', minX: -20, maxX: 20, minZ: -1.5, maxZ: 8.5 },
      { label: 'WEST STAIRS', floor: '1F', minX: -20, maxX: -7.5, minZ: 8.5, maxZ: 17 },
      { label: 'EAST STAIRS', floor: '1F', minX: 7.5, maxX: 20, minZ: 8.5, maxZ: 17 },
      { label: 'TELEMETRY BRIDGE', floor: '2F', minX: -7.5, maxX: 7.5, minZ: -17, maxZ: -2 },
      { label: 'COMMS DECK', floor: '2F', minX: -20, maxX: -7.5, minZ: -17, maxZ: 7.5 },
      { label: 'EAST BRIDGE', floor: '2F', minX: 7.5, maxX: 20, minZ: -17, maxZ: 7.5 },
      { label: 'SOUTH CATWALK', floor: '2F', minX: -7.5, maxX: 7.5, minZ: -2, maxZ: 17 },
    ],
  },

  observatory: {
    id: 'observatory',
    name: 'Solstice Observatory',
    subtitle: 'Alpine Relay Chalet · Skylight Dome & Cryo Wing',
    environmentTag: '2F ALPINE RELAY',
    accentHex: '#a855f7',
    prepBarrierAbsX: 22,
    buildingBounds: { minX: -19, maxX: 19, minZ: -17, maxZ: 17 },
    droneVents: [
      { id: 'obs-vent-w', minX: -20.2, maxX: -17.8, minZ: -4.6, maxZ: -3.4, y: 0 },
      { id: 'obs-vent-e', minX: 17.8, maxX: 20.2, minZ: 3.4, maxZ: 4.6, y: 0 },
      { id: 'obs-vent-n', minX: -5.6, maxX: -4.4, minZ: -18.2, maxZ: -15.8, y: 0 },
      { id: 'obs-vent-s', minX: 4.4, maxX: 5.6, minZ: 15.8, maxZ: 18.2, y: 0 },
    ],
    boxes: OBSERVATORY_BOXES,
    ramps: OBSERVATORY_RAMPS,
    objectiveSites: [
      { id: 'site-a', code: 'A', label: 'Site A · 1F Cryo Lab', x: 0, y: 0, z: -10, radius: 5.0 },
      { id: 'site-b', code: 'B', label: 'Site B · 2F Dome Deck', x: 0, y: 3.8, z: -8, radius: 5.0 },
    ],
    sitePairs: [
      {
        id: 'obs-pair-1f',
        label: '1F Cryo Lab & Generator Room',
        floorLabel: '1F',
        sites: [
          { id: 'site-a', code: 'A', label: 'Site A · 1F Cryo Lab', x: 0, y: 0, z: -10, radius: 5.5 },
          { id: 'site-b', code: 'B', label: 'Site B · 1F Generator Room', x: 10, y: 0, z: -2, radius: 5.0 },
        ],
        defenderSpawns: [
          { id: 'obs-r-cryo', label: '1F Cryo Lab', side: 'crimson', floorLabel: '1F', x: 0, y: 0, z: -13.5, yaw: Math.PI },
          { id: 'obs-r-lodge', label: '1F Central Cryo', side: 'crimson', floorLabel: '1F', x: 4.0, y: 0, z: -10.5, yaw: Math.PI / 2 },
          { id: 'obs-r-gen', label: '1F Generator Room', side: 'crimson', floorLabel: '1F', x: 10, y: 0, z: -5, yaw: Math.PI / 2 },
        ],
      },
      {
        id: 'obs-pair-2f',
        label: '2F Dome Deck & Relay Study',
        floorLabel: '2F',
        sites: [
          { id: 'site-a', code: 'A', label: 'Site A · 2F Dome Deck', x: 0, y: 3.8, z: -8, radius: 5.0 },
          { id: 'site-b', code: 'B', label: 'Site B · 2F Relay Study', x: 10, y: 3.8, z: 2, radius: 4.8 },
        ],
        defenderSpawns: [
          { id: 'obs-r-dome', label: '2F Dome Deck', side: 'crimson', floorLabel: '2F', x: 0, y: 3.8, z: -8, yaw: Math.PI / 2 },
          { id: 'obs-r-study', label: '2F Relay Study', side: 'crimson', floorLabel: '2F', x: 10, y: 3.8, z: 2, yaw: Math.PI / 2 },
          { id: 'obs-r-wgal', label: '2F North Dome', side: 'crimson', floorLabel: '2F', x: -3.5, y: 3.8, z: -11.0, yaw: Math.PI / 2 },
        ],
      },
    ],
    cobaltSpawns: [
      { id: 'obs-c-west', label: 'West Ridge', side: 'cobalt', floorLabel: 'EXT', x: -29, y: 0, z: 0, yaw: -Math.PI / 2 },
      { id: 'obs-c-nw', label: 'North-West Summit', side: 'cobalt', floorLabel: 'EXT', x: -22, y: 0, z: -21, yaw: -Math.PI / 2 - 0.6 },
      { id: 'obs-c-sw', label: 'South-West Trail', side: 'cobalt', floorLabel: 'EXT', x: -22, y: 0, z: 21, yaw: -Math.PI / 2 + 0.6 },
      { id: 'obs-c-south', label: 'South Snow Court', side: 'cobalt', floorLabel: 'EXT', x: -7.5, y: 0, z: 27.5, yaw: 0 },
    ],
    crimsonSpawns: [
      { id: 'obs-r-cryo', label: '1F Cryo Lab', side: 'crimson', floorLabel: '1F', x: 0, y: 0, z: -13, yaw: Math.PI / 2 },
      { id: 'obs-r-dome', label: '2F Dome Deck', side: 'crimson', floorLabel: '2F', x: 0, y: 3.8, z: -8, yaw: Math.PI / 2 },
      { id: 'obs-r-east', label: 'East Terrace', side: 'crimson', floorLabel: 'EXT', x: 33, y: 0, z: 0, yaw: Math.PI / 2 },
    ],
    rappels: [
      { id: 'obs-rap-w1', label: 'West Ridge Balcony Rappel', x: -22.1, z: -2.5, bottomY: 0, topY: 3.8, topX: -19.8, topZ: -2.5, normalX: -1, normalZ: 0 },
      { id: 'obs-rap-w2', label: 'West Lodge Window Rappel', x: -22.1, z: 2.5, bottomY: 0, topY: 3.8, topX: -19.8, topZ: 2.5, normalX: -1, normalZ: 0 },
      { id: 'obs-rap-e1', label: 'East Terrace Balcony Rappel', x: 22.1, z: -2.5, bottomY: 0, topY: 3.8, topX: 19.8, topZ: -2.5, normalX: 1, normalZ: 0 },
      { id: 'obs-rap-e2', label: 'East Study Window Rappel', x: 22.1, z: 2.5, bottomY: 0, topY: 3.8, topX: 19.8, topZ: 2.5, normalX: 1, normalZ: 0 },
      { id: 'obs-rap-n1', label: 'North Dome Rappel', x: 0, z: -18.4, bottomY: 0, topY: 3.8, topX: 0, topZ: -16.0, normalX: 0, normalZ: -1 },
      { id: 'obs-rap-s1', label: 'South Chalet Rappel', x: 0, z: 18.4, bottomY: 0, topY: 3.8, topX: 0, topZ: 16.0, normalX: 0, normalZ: 1 },
    ],
    pickups: [
      { id: 'pk-obs-1', kind: 'overcharge', x: 0, y: 0, z: 1 },
      { id: 'pk-obs-2', kind: 'shield', x: 0, y: 3.8, z: 6 },
      { id: 'pk-obs-3', kind: 'shield', x: -12, y: 0, z: -11 },
      { id: 'pk-obs-4', kind: 'overcharge', x: 12, y: 0, z: -11 },
    ],
    navNodes: [
      { id: 'w-ext', x: -23, y: 0, z: 0, neighbors: ['w-door', 'nw-ext', 'sw-ext', 'w-breach-ext'] },
      { id: 'w-breach-ext', x: -21, y: 0, z: -7.2, neighbors: ['w-ext', 'nw-ext', 'lodge-nw'] },
      { id: 'nw-ext', x: -23, y: 0, z: -19, neighbors: ['w-ext', 'w-breach-ext', 'nw-breach-ext', 'n-ext'] },
      { id: 'nw-breach-ext', x: -9.5, y: 0, z: -19.2, neighbors: ['nw-ext', 'n-ext', 'lodge-nw'] },
      { id: 'lodge-nw', x: -9.5, y: 0, z: -13.5, neighbors: ['nw-breach-ext', 'w-breach-ext', 'lodge-gap', 'w-door'] },
      { id: 'sw-ext', x: -23, y: 0, z: 19, neighbors: ['w-ext', 's-ext'] },
      { id: 'n-ext', x: 0, y: 0, z: -21, neighbors: ['nw-ext', 'nw-breach-ext', 'ne-ext', 'n-door'] },
      { id: 's-ext', x: 0, y: 0, z: 21, neighbors: ['sw-ext', 'se-ext', 's-door'] },
      { id: 'ne-ext', x: 23, y: 0, z: -19, neighbors: ['n-ext', 'e-ext'] },
      { id: 'se-ext', x: 23, y: 0, z: 19, neighbors: ['s-ext', 'e-ext'] },
      { id: 'e-ext', x: 23, y: 0, z: 0, neighbors: ['ne-ext', 'se-ext', 'e-door'] },
      { id: 'w-door', x: -14, y: 0, z: 0, neighbors: ['w-ext', 'lodge-mid', 'lodge-nw', 'w-stair-bot'] },
      { id: 'e-door', x: 14, y: 0, z: 0, neighbors: ['e-ext', 'gen-mid', 'e-stair-bot'] },
      { id: 'n-door', x: 0, y: 0, z: -14, neighbors: ['n-ext', 'cryo-mid'] },
      { id: 's-door', x: 0, y: 0, z: 13, neighbors: ['s-ext', 'hearth-mid', 'w-stair-bot', 's-hall-e'] },
      { id: 's-hall-e', x: 8.5, y: 0, z: 11.5, neighbors: ['s-door', 'e-stair-bot'] },
      { id: 'lodge-mid', x: -10, y: 0, z: 2, neighbors: ['w-door', 'lodge-gap', 'w-stair-bot'] },
      { id: 'lodge-gap', x: -5.4, y: 0, z: -4.8, neighbors: ['lodge-mid', 'lodge-nw', 'cryo-mid', 'hearth-mid'] },
      { id: 'gen-mid', x: 10, y: 0, z: 2, neighbors: ['e-door', 'gen-gap', 'e-stair-bot'] },
      { id: 'gen-door', x: 4.5, y: 0, z: -3.2, neighbors: ['hearth-mid', 'gen-gap'] },
      { id: 'gen-gap', x: 8.0, y: 0, z: -3.5, neighbors: ['gen-mid', 'gen-door'] },
      { id: 'cryo-mid', x: 0, y: 0, z: -10, neighbors: ['n-door', 'cryo-door', 'lodge-gap'] },
      { id: 'cryo-door', x: 0, y: 0, z: -4.5, neighbors: ['cryo-mid', 'hearth-mid'] },
      { id: 'hearth-mid', x: 0, y: 0, z: 0.5, neighbors: ['cryo-door', 'lodge-gap', 'gen-door', 's-door'] },
      { id: 'w-stair-bot', x: -17.0, y: 0, z: 11.5, neighbors: ['w-door', 'lodge-mid', 's-door', 'w-stair-top'] },
      { id: 'e-stair-bot', x: 17.0, y: 0, z: 11.5, neighbors: ['e-door', 'gen-mid', 's-hall-e', 'e-stair-top'] },
      { id: 'w-stair-top', x: -7, y: 3.8, z: 11.5, neighbors: ['w-stair-bot', 'e-stair-top', 's-2f-mid-w'] },
      { id: 'e-stair-top', x: 7, y: 3.8, z: 11.5, neighbors: ['e-stair-bot', 'w-stair-top', 's-2f-mid-e'] },
      { id: 's-2f-mid-w', x: -5.0, y: 3.8, z: 5.5, neighbors: ['w-stair-top', 's-2f-mid-e', 'wgal-2f', 'dome-entry-w'] },
      { id: 's-2f-mid-e', x: 5.0, y: 3.8, z: 5.5, neighbors: ['e-stair-top', 's-2f-mid-w', 'study-2f', 'dome-entry-e'] },
      { id: 'dome-entry-w', x: -4.5, y: 3.8, z: -3.5, neighbors: ['s-2f-mid-w', 'wgal-2f', 'dome-2f'] },
      { id: 'dome-entry-e', x: 4.5, y: 3.8, z: -3.5, neighbors: ['s-2f-mid-e', 'study-2f', 'dome-2f'] },
      { id: 'wgal-2f', x: -10, y: 3.8, z: 2, neighbors: ['s-2f-mid-w', 'dome-entry-w', 'dome-2f'] },
      { id: 'study-2f', x: 10, y: 3.8, z: 2, neighbors: ['s-2f-mid-e', 'dome-entry-e', 'dome-2f'] },
      { id: 'dome-2f', x: 0, y: 3.8, z: -8, neighbors: ['wgal-2f', 'study-2f', 'dome-entry-w', 'dome-entry-e'] },
    ],
    rooms: [
      { label: 'CRYO LAB (A)', x: 0, z: -10, floor: '1F' },
      { label: 'TIMBER LODGE (B)', x: -10, z: 2, floor: '1F' },
      { label: 'GENERATOR ROOM', x: 10, z: 2, floor: '1F' },
      { label: 'CENTRAL HEARTH', x: 0, z: 1, floor: '1F' },
      { label: 'WEST STAIRS', x: -12, z: 11.5, floor: '1F' },
      { label: 'EAST STAIRS', x: 12, z: 11.5, floor: '1F' },
      { label: 'DOME DECK', x: 0, z: -8, floor: '2F' },
      { label: 'RELAY STUDY', x: 10, z: 2, floor: '2F' },
      { label: 'WEST GALLERY', x: -10, z: 2, floor: '2F' },
      { label: 'SOUTH BALCONY', x: 0, z: 11.5, floor: '2F' },
    ],
    roomVolumes: [
      { label: 'CRYO LAB (A)', floor: '1F', minX: -6.5, maxX: 6.5, minZ: -17, maxZ: -4.5 },
      { label: 'CENTRAL HEARTH', floor: '1F', minX: -6.5, maxX: 6.5, minZ: -4.5, maxZ: 8.5 },
      { label: 'TIMBER LODGE (B)', floor: '1F', minX: -19, maxX: -6.5, minZ: -17, maxZ: 8.5 },
      { label: 'GENERATOR ROOM', floor: '1F', minX: 6.5, maxX: 19, minZ: -17, maxZ: 8.5 },
      { label: 'WEST STAIRS', floor: '1F', minX: -19, maxX: -7.5, minZ: 8.5, maxZ: 17 },
      { label: 'EAST STAIRS', floor: '1F', minX: 7.5, maxX: 19, minZ: 8.5, maxZ: 17 },
      { label: 'DOME DECK', floor: '2F', minX: -7, maxX: 7, minZ: -17, maxZ: -1 },
      { label: 'WEST GALLERY', floor: '2F', minX: -19, maxX: -7, minZ: -17, maxZ: 7.5 },
      { label: 'RELAY STUDY', floor: '2F', minX: 7, maxX: 19, minZ: -17, maxZ: 7.5 },
      { label: 'SOUTH BALCONY', floor: '2F', minX: -7.5, maxX: 7.5, minZ: -1, maxZ: 17 },
    ],
  },
};

export const MAP_LIST: MapDefinition[] = Object.values(MAP_DEFINITIONS);
export const DEFAULT_MAP_ID: MapId = 'annex';

export function getMapDefinition(mapId?: MapId | null): MapDefinition {
  if (mapId && mapId in MAP_DEFINITIONS) {
    return MAP_DEFINITIONS[mapId];
  }
  return MAP_DEFINITIONS[DEFAULT_MAP_ID];
}

export function isValidMapId(value: unknown): value is MapId {
  return typeof value === 'string' && value in MAP_DEFINITIONS;
}
