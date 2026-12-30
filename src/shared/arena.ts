import type { DestructibleState, GameMode, TeamId, WallHole } from './types.ts';
import { canPassThroughHoles, raycastWithDestruction } from './destruction.ts';
import {
  type ArenaBox,
  type ArenaRamp,
  type MapDefinition,
  type NamedSpawnPoint,
  type NavNode,
  type ObjectiveSite,
  type PickupPad,
  type RappelAnchor,
  type SpawnPoint,
} from './maps.ts';

export type {
  ArenaBox,
  ArenaBoxKind,
  ArenaRamp,
  MapDefinition,
  NamedSpawnPoint,
  NavNode,
  ObjectiveSite,
  PickupPad,
  RappelAnchor,
  RoomAnnotation,
  SpawnPoint,
} from './maps.ts';

export const ARENA_HALF_SIZE = 42;
export const PLAYER_RADIUS = 0.55;
export const PLAYER_EYE_HEIGHT = 1.62;
export const PLAYER_CROUCH_EYE_HEIGHT = 1.04;
export const PLAYER_PRONE_EYE_HEIGHT = 0.42;
export const PLAYER_HEIGHT = 1.88;
export const PLAYER_CROUCH_HEIGHT = 1.28;
export const PLAYER_PRONE_HEIGHT = 0.58;
export const GRAVITY = 24;
export const JUMP_VELOCITY = 8.8;

// Deliberate, weighted R6 Siege tactical movement pacing
export const BASE_MOVE_SPEED = 4.35;
export const SPRINT_MULTIPLIER = 1.24;
export const ADS_SPEED_MULTIPLIER = 0.62;
export const SLOW_WALK_MULTIPLIER = 0.58;
export const CROUCH_SPEED_MULTIPLIER = 0.60;
export const PRONE_SPEED_MULTIPLIER = 0.36;
export const RAPPEL_CLIMB_SPEED = 2.8;
export const PREP_BARRIER_ABS_X = 17;

export function getEyeHeightForStance(crouching: boolean, prone = false): number {
  if (prone) return PLAYER_PRONE_EYE_HEIGHT;
  return crouching ? PLAYER_CROUCH_EYE_HEIGHT : PLAYER_EYE_HEIGHT;
}

export function getHitboxHeightForStance(crouching: boolean, prone = false): number {
  if (prone) return PLAYER_PRONE_HEIGHT;
  return crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_HEIGHT;
}

export const LEAN_MAX_LATERAL = 0.44;
export const LEAN_DROP_Y = 0.08;
export const LEAN_MAX_ROLL_RAD = 0.24;
export const LEAN_TORSO_ROLL_RAD = 0.30;
export const HEAD_HITBOX_HALF_EXTENT = 0.16;

export const OBJECTIVE_SITES: ObjectiveSite[] = [
  { id: 'site-a', code: 'A', label: 'Site A · Dais', x: 0, y: 0.7, z: 0, radius: 5.8 },
  { id: 'site-b', code: 'B', label: 'Site B · North Deck', x: 0, y: 1.4, z: -26.5, radius: 4.8 },
];

export const ARENA_BOXES: ArenaBox[] = [
  // Outer stadium perimeter walls (height 8m)
  { id: 'wall-n', minX: -43, maxX: 43, minY: 0, maxY: 8, minZ: -43, maxZ: -42, kind: 'wall' },
  { id: 'wall-s', minX: -43, maxX: 43, minY: 0, maxY: 8, minZ: 42, maxZ: 43, kind: 'wall' },
  { id: 'wall-w', minX: -43, maxX: -42, minY: 0, maxY: 8, minZ: -42, maxZ: 42, kind: 'wall' },
  { id: 'wall-e', minX: 42, maxX: 43, minY: 0, maxY: 8, minZ: -42, maxZ: 42, kind: 'wall' },

  // Central Prism Dais (walkable raised octagon-like square deck)
  { id: 'center-dais', minX: -6.5, maxX: 6.5, minY: 0, maxY: 0.7, minZ: -6.5, maxZ: 6.5, kind: 'platform', walkableTop: true },
  // Central Prism Core pedestal (blocks shots through exact dead-center)
  { id: 'center-spire-base', minX: -1.4, maxX: 1.4, minY: 0.7, maxY: 3.1, minZ: -1.4, maxZ: 1.4, kind: 'pillar' },

  // 4 Symmetric Inner Tactical Pillars around Center Dais
  { id: 'pillar-nw', minX: -14.5, maxX: -11.5, minY: 0, maxY: 5.5, minZ: -14.5, maxZ: -11.5, kind: 'pillar' },
  { id: 'pillar-ne', minX: 11.5, maxX: 14.5, minY: 0, maxY: 5.5, minZ: -14.5, maxZ: -11.5, kind: 'pillar' },
  { id: 'pillar-sw', minX: -14.5, maxX: -11.5, minY: 0, maxY: 5.5, minZ: 11.5, maxZ: 14.5, kind: 'pillar' },
  { id: 'pillar-se', minX: 11.5, maxX: 14.5, minY: 0, maxY: 5.5, minZ: 11.5, maxZ: 14.5, kind: 'pillar' },

  // North & South Elevated Catwalk Decks (y = 1.4m)
  { id: 'catwalk-n', minX: -9, maxX: 9, minY: 0, maxY: 1.4, minZ: -29, maxZ: -24, kind: 'platform', walkableTop: true },
  { id: 'catwalk-s', minX: -9, maxX: 9, minY: 0, maxY: 1.4, minZ: 24, maxZ: 29, kind: 'platform', walkableTop: true },
  { id: 'catwalk-cover-n', minX: -3.2, maxX: 3.2, minY: 1.4, maxY: 2.55, minZ: -25.1, maxZ: -24.1, kind: 'cover' },
  { id: 'catwalk-cover-s', minX: -3.2, maxX: 3.2, minY: 1.4, maxY: 2.55, minZ: 24.1, maxZ: 25.1, kind: 'cover' },

  // Mid-field Tactical Cover Barriers (West Cobalt Side)
  { id: 'cov-w1', minX: -22, maxX: -19.5, minY: 0, maxY: 2.1, minZ: -8.5, maxZ: -2.5, kind: 'cover', team: 'cobalt' },
  { id: 'cov-w2', minX: -22, maxX: -19.5, minY: 0, maxY: 2.1, minZ: 2.5, maxZ: 8.5, kind: 'cover', team: 'cobalt' },
  { id: 'cov-w3', minX: -28, maxX: -25, minY: 0, maxY: 2.8, minZ: -20, maxZ: -15, kind: 'pillar', team: 'cobalt' },
  { id: 'cov-w4', minX: -28, maxX: -25, minY: 0, maxY: 2.8, minZ: 15, maxZ: 20, kind: 'pillar', team: 'cobalt' },

  // Mid-field Tactical Cover Barriers (East Crimson Side)
  { id: 'cov-e1', minX: 19.5, maxX: 22, minY: 0, maxY: 2.1, minZ: -8.5, maxZ: -2.5, kind: 'cover', team: 'crimson' },
  { id: 'cov-e2', minX: 19.5, maxX: 22, minY: 0, maxY: 2.1, minZ: 2.5, maxZ: 8.5, kind: 'cover', team: 'crimson' },
  { id: 'cov-e3', minX: 25, maxX: 28, minY: 0, maxY: 2.8, minZ: -20, maxZ: -15, kind: 'pillar', team: 'crimson' },
  { id: 'cov-e4', minX: 25, maxX: 28, minY: 0, maxY: 2.8, minZ: 15, maxZ: 20, kind: 'pillar', team: 'crimson' },

  // Central North/South Low Cover Walls
  { id: 'cov-mid-n', minX: -4, maxX: 4, minY: 0, maxY: 1.65, minZ: -16.5, maxZ: -14.8, kind: 'cover' },
  { id: 'cov-mid-s', minX: -4, maxX: 4, minY: 0, maxY: 1.65, minZ: 14.8, maxZ: 16.5, kind: 'cover' },

  // Base Staging Side Pylons
  { id: 'base-w-n', minX: -39, maxX: -36.5, minY: 0, maxY: 4.5, minZ: -13, maxZ: -10.5, kind: 'base_arch', team: 'cobalt' },
  { id: 'base-w-s', minX: -39, maxX: -36.5, minY: 0, maxY: 4.5, minZ: 10.5, maxZ: 13, kind: 'base_arch', team: 'cobalt' },
  { id: 'base-e-n', minX: 36.5, maxX: 39, minY: 0, maxY: 4.5, minZ: -13, maxZ: -10.5, kind: 'base_arch', team: 'crimson' },
  { id: 'base-e-s', minX: 36.5, maxX: 39, minY: 0, maxY: 4.5, minZ: 10.5, maxZ: 13, kind: 'base_arch', team: 'crimson' },
];

export const ARENA_RAMPS: ArenaRamp[] = [
  { id: 'ramp-dais-w', minX: -10, maxX: -6.5, minZ: -2.8, maxZ: 2.8, axis: 'x', lowY: 0, highY: 0.7, highEnd: 'max' },
  { id: 'ramp-dais-e', minX: 6.5, maxX: 10, minZ: -2.8, maxZ: 2.8, axis: 'x', lowY: 0, highY: 0.7, highEnd: 'min' },
  { id: 'ramp-dais-n', minX: -2.8, maxX: 2.8, minZ: -10, maxZ: -6.5, axis: 'z', lowY: 0, highY: 0.7, highEnd: 'max' },
  { id: 'ramp-dais-s', minX: -2.8, maxX: 2.8, minZ: 6.5, maxZ: 10, axis: 'z', lowY: 0, highY: 0.7, highEnd: 'min' },
  { id: 'ramp-cat-nw', minX: -14.5, maxX: -9, minZ: -28.5, maxZ: -24.5, axis: 'x', lowY: 0, highY: 1.4, highEnd: 'max' },
  { id: 'ramp-cat-ne', minX: 9, maxX: 14.5, minZ: -28.5, maxZ: -24.5, axis: 'x', lowY: 0, highY: 1.4, highEnd: 'min' },
  { id: 'ramp-cat-sw', minX: -14.5, maxX: -9, minZ: 24.5, maxZ: 28.5, axis: 'x', lowY: 0, highY: 1.4, highEnd: 'max' },
  { id: 'ramp-cat-se', minX: 9, maxX: 14.5, minZ: 24.5, maxZ: 28.5, axis: 'x', lowY: 0, highY: 1.4, highEnd: 'min' },
];

export const COBALT_SPAWNS: SpawnPoint[] = [
  { x: -34, y: 0, z: 0, yaw: -Math.PI / 2 },
  { x: -34, y: 0, z: -2.2, yaw: -Math.PI / 2 },
  { x: -34, y: 0, z: 2.2, yaw: -Math.PI / 2 },
  { x: -33, y: 0, z: -11.5, yaw: -Math.PI / 2 + 0.08 },
  { x: -33, y: 0, z: 11.5, yaw: -Math.PI / 2 - 0.08 },
  { x: -34, y: 0, z: -23.5, yaw: -Math.PI / 2 + 0.12 },
  { x: -34, y: 0, z: 23.5, yaw: -Math.PI / 2 - 0.12 },
  { x: -36, y: 0, z: 0, yaw: -Math.PI / 2 },
];

export const CRIMSON_SPAWNS: SpawnPoint[] = [
  { x: 34, y: 0, z: 0, yaw: Math.PI / 2 },
  { x: 34, y: 0, z: -2.2, yaw: Math.PI / 2 },
  { x: 34, y: 0, z: 2.2, yaw: Math.PI / 2 },
  { x: 33, y: 0, z: -11.5, yaw: Math.PI / 2 - 0.08 },
  { x: 33, y: 0, z: 11.5, yaw: Math.PI / 2 + 0.08 },
  { x: 34, y: 0, z: -23.5, yaw: Math.PI / 2 - 0.12 },
  { x: 34, y: 0, z: 23.5, yaw: Math.PI / 2 + 0.12 },
  { x: 36, y: 0, z: 0, yaw: Math.PI / 2 },
];

export const PICKUP_PADS: PickupPad[] = [
  { id: 'pickup-center', kind: 'overcharge', x: 0, y: 0.7, z: -4.2 },
  { id: 'pickup-center-s', kind: 'overcharge', x: 0, y: 0.7, z: 4.2 },
  { id: 'pickup-n', kind: 'shield', x: 0, y: 1.4, z: -26.8 },
  { id: 'pickup-s', kind: 'shield', x: 0, y: 1.4, z: 26.8 },
  { id: 'pickup-w', kind: 'shield', x: -17, y: 0, z: 0 },
  { id: 'pickup-e', kind: 'shield', x: 17, y: 0, z: 0 },
];

const walkableBoxCache = new WeakMap<ArenaBox[], ArenaBox[]>();

function getWalkableBoxes(boxes: ArenaBox[]): ArenaBox[] {
  let cached = walkableBoxCache.get(boxes);
  if (!cached) {
    cached = boxes.filter((b) => b.walkableTop);
    walkableBoxCache.set(boxes, cached);
  }
  return cached;
}

const GRID_MIN = -44;
const GRID_MAX = 44;
const GRID_CELL_SIZE = 4;
const GRID_INV_CELL_SIZE = 1 / GRID_CELL_SIZE;
const GRID_DIM = 22; // 22 * 4 = 88m covering [-44, 44]
const EMPTY_INT32 = new Int32Array(0);

export interface BoxSpatialGrid {
  readonly boxes: readonly ArenaBox[];
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly cellSize: number;
  readonly invCellSize: number;
  readonly dim: number;
  /** cells[cz * dim + cx] contains sorted original box indices */
  readonly cells: readonly Int32Array[];
  readonly stamps: Uint32Array;
  stamp: number;
}

const boxGridCache = new WeakMap<readonly ArenaBox[], BoxSpatialGrid | null>();

export function getBoxSpatialGrid(boxes: readonly ArenaBox[]): BoxSpatialGrid | null {
  const cached = boxGridCache.get(boxes);
  if (cached !== undefined) return cached;

  if (boxes.length <= 12) {
    boxGridCache.set(boxes, null);
    return null;
  }

  const totalCells = GRID_DIM * GRID_DIM;
  const buckets: number[][] = new Array(totalCells);
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const cx0 = Math.max(0, Math.min(GRID_DIM - 1, Math.floor((b.minX - GRID_MIN) * GRID_INV_CELL_SIZE)));
    const cx1 = Math.max(0, Math.min(GRID_DIM - 1, Math.floor((b.maxX - GRID_MIN) * GRID_INV_CELL_SIZE)));
    const cz0 = Math.max(0, Math.min(GRID_DIM - 1, Math.floor((b.minZ - GRID_MIN) * GRID_INV_CELL_SIZE)));
    const cz1 = Math.max(0, Math.min(GRID_DIM - 1, Math.floor((b.maxZ - GRID_MIN) * GRID_INV_CELL_SIZE)));
    for (let cz = cz0; cz <= cz1; cz++) {
      const rowOff = cz * GRID_DIM;
      for (let cx = cx0; cx <= cx1; cx++) {
        const cellIdx = rowOff + cx;
        let bucket = buckets[cellIdx];
        if (!bucket) {
          bucket = [];
          buckets[cellIdx] = bucket;
        }
        bucket.push(i);
      }
    }
  }

  const cells: Int32Array[] = new Array(totalCells);
  for (let i = 0; i < totalCells; i++) {
    const bucket = buckets[i];
    cells[i] = bucket ? Int32Array.from(bucket) : EMPTY_INT32;
  }

  const grid: BoxSpatialGrid = {
    boxes,
    minX: GRID_MIN,
    maxX: GRID_MAX,
    minZ: GRID_MIN,
    maxZ: GRID_MAX,
    cellSize: GRID_CELL_SIZE,
    invCellSize: GRID_INV_CELL_SIZE,
    dim: GRID_DIM,
    cells,
    stamps: new Uint32Array(boxes.length),
    stamp: 0,
  };
  boxGridCache.set(boxes, grid);
  return grid;
}

export function nextGridStamp(grid: BoxSpatialGrid): number {
  let s = (grid.stamp + 1) >>> 0;
  if (s === 0) {
    grid.stamps.fill(0);
    s = 1;
  }
  grid.stamp = s;
  return s;
}

let collisionCandidates = new Int32Array(128);

export function groundHeightAt(
  x: number,
  z: number,
  currentFootY = 0,
  boxes: ArenaBox[] = ARENA_BOXES,
  ramps: ArenaRamp[] = ARENA_RAMPS,
  brokenIds?: ReadonlySet<string>
): number {
  let height = 0;

  for (let i = 0; i < ramps.length; i++) {
    const ramp = ramps[i];
    if (x >= ramp.minX && x <= ramp.maxX && z >= ramp.minZ && z <= ramp.maxZ) {
      const t =
        ramp.axis === 'x'
          ? (x - ramp.minX) / (ramp.maxX - ramp.minX)
          : (z - ramp.minZ) / (ramp.maxZ - ramp.minZ);
      const frac = ramp.highEnd === 'max' ? t : 1 - t;
      const rampY = ramp.lowY + Math.max(0, Math.min(1, frac)) * (ramp.highY - ramp.lowY);
      if (rampY <= currentFootY + 0.85 && rampY > height) {
        height = rampY;
      }
    }
  }

  const walkables = getWalkableBoxes(boxes);
  for (let i = 0; i < walkables.length; i++) {
    const box = walkables[i];
    if (brokenIds && brokenIds.has(box.id)) continue;
    if (
      x >= box.minX - PLAYER_RADIUS * 0.6 &&
      x <= box.maxX + PLAYER_RADIUS * 0.6 &&
      z >= box.minZ - PLAYER_RADIUS * 0.6 &&
      z <= box.maxZ + PLAYER_RADIUS * 0.6
    ) {
      if (box.maxY <= currentFootY + 0.55 && box.maxY > height) {
        height = box.maxY;
      }
    }
  }

  return height;
}

export function resolveHorizontalCollision(
  x: number,
  y: number,
  z: number,
  radius = PLAYER_RADIUS,
  boxes: ArenaBox[] = ARENA_BOXES,
  brokenIds?: ReadonlySet<string>,
  stanceHeight = PLAYER_HEIGHT,
  destructibleHoles?: ReadonlyMap<string, readonly WallHole[]>
): { x: number; z: number } {
  let outX = Math.max(-ARENA_HALF_SIZE + radius, Math.min(ARENA_HALF_SIZE - radius, x));
  let outZ = Math.max(-ARENA_HALF_SIZE + radius, Math.min(ARENA_HALF_SIZE - radius, z));
  const radiusSq = radius * radius;
  const grid = getBoxSpatialGrid(boxes);

  if (!grid) {
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < boxes.length; i++) {
        const box = boxes[i];
        if (brokenIds && brokenIds.has(box.id)) continue;
        if (box.kind === 'light_prop') continue;
        if (y + stanceHeight <= box.minY + 0.05) continue;
        if (y >= box.maxY - (box.walkableTop ? 0.58 : 0.05)) continue;
        if (destructibleHoles) {
          const holes = destructibleHoles.get(box.id);
          if (holes && canPassThroughHoles(box, outX, y, outZ, stanceHeight, holes)) {
            continue;
          }
        }

        const closestX = Math.max(box.minX, Math.min(outX, box.maxX));
        const closestZ = Math.max(box.minZ, Math.min(outZ, box.maxZ));
        const dx = outX - closestX;
        const dz = outZ - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < radiusSq) {
          if (distSq > 1e-6) {
            const dist = Math.sqrt(distSq);
            const push = radius - dist;
            outX += (dx / dist) * push;
            outZ += (dz / dist) * push;
          } else {
            const penLeft = Math.abs(outX - box.minX);
            const penRight = Math.abs(box.maxX - outX);
            const penTop = Math.abs(outZ - box.minZ);
            const penBottom = Math.abs(box.maxZ - outZ);
            const minPen = Math.min(penLeft, penRight, penTop, penBottom);
            if (minPen === penLeft) outX = box.minX - radius;
            else if (minPen === penRight) outX = box.maxX + radius;
            else if (minPen === penTop) outZ = box.minZ - radius;
            else outZ = box.maxZ + radius;
          }
        }
      }
    }
    return { x: outX, z: outZ };
  }

  const dim = grid.dim;
  const minX = grid.minX;
  const minZ = grid.minZ;
  const invCell = grid.invCellSize;
  const cells = grid.cells;
  const stamps = grid.stamps;

  for (let pass = 0; pass < 2; pass++) {
    const cx0 = Math.max(0, Math.min(dim - 1, Math.floor((outX - radius - minX) * invCell)));
    const cx1 = Math.max(0, Math.min(dim - 1, Math.floor((outX + radius - minX) * invCell)));
    const cz0 = Math.max(0, Math.min(dim - 1, Math.floor((outZ - radius - minZ) * invCell)));
    const cz1 = Math.max(0, Math.min(dim - 1, Math.floor((outZ + radius - minZ) * invCell)));

    let list: Int32Array;
    let count: number;

    if (cx0 === cx1 && cz0 === cz1) {
      // Single cell is already deduplicated and sorted by original box index
      list = cells[cz0 * dim + cx0];
      count = list.length;
    } else {
      const stamp = nextGridStamp(grid);
      count = 0;
      for (let cz = cz0; cz <= cz1; cz++) {
        const rowOff = cz * dim;
        for (let cx = cx0; cx <= cx1; cx++) {
          const cell = cells[rowOff + cx];
          for (let k = 0; k < cell.length; k++) {
            const idx = cell[k];
            if (stamps[idx] === stamp) continue;
            stamps[idx] = stamp;
            if (count >= collisionCandidates.length) {
              const grown = new Int32Array(collisionCandidates.length * 2);
              grown.set(collisionCandidates);
              collisionCandidates = grown;
            }
            collisionCandidates[count++] = idx;
          }
        }
      }
      // Insertion-sort candidates by original box index for bit-for-bit identical push order
      for (let i = 1; i < count; i++) {
        const v = collisionCandidates[i];
        let j = i - 1;
        while (j >= 0 && collisionCandidates[j] > v) {
          collisionCandidates[j + 1] = collisionCandidates[j];
          j--;
        }
        collisionCandidates[j + 1] = v;
      }
      list = collisionCandidates;
    }

    for (let k = 0; k < count; k++) {
      const box = boxes[list[k]];
      if (brokenIds && brokenIds.has(box.id)) continue;
      if (box.kind === 'light_prop') continue;
      if (y + stanceHeight <= box.minY + 0.05) continue;
      if (y >= box.maxY - (box.walkableTop ? 0.58 : 0.05)) continue;
      if (destructibleHoles) {
        const holes = destructibleHoles.get(box.id);
        if (holes && canPassThroughHoles(box, outX, y, outZ, stanceHeight, holes)) {
          continue;
        }
      }

      const closestX = Math.max(box.minX, Math.min(outX, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(outZ, box.maxZ));
      const dx = outX - closestX;
      const dz = outZ - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radiusSq) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          outX += (dx / dist) * push;
          outZ += (dz / dist) * push;
        } else {
          const penLeft = Math.abs(outX - box.minX);
          const penRight = Math.abs(box.maxX - outX);
          const penTop = Math.abs(outZ - box.minZ);
          const penBottom = Math.abs(box.maxZ - outZ);
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);
          if (minPen === penLeft) outX = box.minX - radius;
          else if (minPen === penRight) outX = box.maxX + radius;
          else if (minPen === penTop) outZ = box.minZ - radius;
          else outZ = box.maxZ + radius;
        }
      }
    }
  }

  return { x: outX, z: outZ };
}

export function rayIntersectsBox(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  box: Pick<ArenaBox, 'minX' | 'maxX' | 'minY' | 'maxY' | 'minZ' | 'maxZ'>,
  maxDist: number
): number | null {
  let tmin = 0;
  let tmax = maxDist;

  if (Math.abs(dx) < 1e-8) {
    if (ox < box.minX || ox > box.maxX) return null;
  } else {
    const inv = 1 / dx;
    let t1 = (box.minX - ox) * inv;
    let t2 = (box.maxX - ox) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dy) < 1e-8) {
    if (oy < box.minY || oy > box.maxY) return null;
  } else {
    const inv = 1 / dy;
    let t1 = (box.minY - oy) * inv;
    let t2 = (box.maxY - oy) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dz) < 1e-8) {
    if (oz < box.minZ || oz > box.maxZ) return null;
  } else {
    const inv = 1 / dz;
    let t1 = (box.minZ - oz) * inv;
    let t2 = (box.maxZ - oz) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  return tmin >= 0 && tmin <= maxDist ? tmin : null;
}

let lastRaycastHitBox: ArenaBox | null = null;

function raycastArenaWallsInternal(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  boxes: ArenaBox[],
  brokenIds?: ReadonlySet<string>
): number {
  let closest = maxDist;
  let hitBox: ArenaBox | null = null;

  const grid = getBoxSpatialGrid(boxes);
  if (
    !grid ||
    ox < grid.minX ||
    ox >= grid.maxX ||
    oz < grid.minZ ||
    oz >= grid.maxZ
  ) {
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (brokenIds && brokenIds.has(box.id)) continue;
      const t = rayIntersectsBox(ox, oy, oz, dx, dy, dz, box, closest);
      if (t !== null && t < closest) {
        closest = t;
        hitBox = box;
      }
    }
    lastRaycastHitBox = hitBox;
    return closest;
  }

  const dim = grid.dim;
  const minX = grid.minX;
  const minZ = grid.minZ;
  const cellSize = grid.cellSize;
  const invCell = grid.invCellSize;
  const cells = grid.cells;
  const stamps = grid.stamps;
  const stamp = nextGridStamp(grid);

  let cx = Math.floor((ox - minX) * invCell);
  let cz = Math.floor((oz - minZ) * invCell);

  const stepX = dx > 1e-8 ? 1 : dx < -1e-8 ? -1 : 0;
  const stepZ = dz > 1e-8 ? 1 : dz < -1e-8 ? -1 : 0;

  let tDeltaX = Infinity;
  let tMaxX = Infinity;
  if (stepX !== 0) {
    const invDx = 1 / dx;
    tDeltaX = Math.abs(cellSize * invDx);
    const nextBoundX = minX + (cx + (stepX > 0 ? 1 : 0)) * cellSize;
    tMaxX = (nextBoundX - ox) * invDx;
  }

  let tDeltaZ = Infinity;
  let tMaxZ = Infinity;
  if (stepZ !== 0) {
    const invDz = 1 / dz;
    tDeltaZ = Math.abs(cellSize * invDz);
    const nextBoundZ = minZ + (cz + (stepZ > 0 ? 1 : 0)) * cellSize;
    tMaxZ = (nextBoundZ - oz) * invDz;
  }

  let cellEntryT = 0;
  while (cx >= 0 && cx < dim && cz >= 0 && cz < dim && cellEntryT <= closest) {
    const cell = cells[cz * dim + cx];
    for (let k = 0; k < cell.length; k++) {
      const idx = cell[k];
      if (stamps[idx] === stamp) continue;
      stamps[idx] = stamp;
      const box = boxes[idx];
      if (brokenIds && brokenIds.has(box.id)) continue;
      const t = rayIntersectsBox(ox, oy, oz, dx, dy, dz, box, closest);
      if (t !== null && t < closest) {
        closest = t;
        hitBox = box;
      }
    }

    if (tMaxX < tMaxZ) {
      cellEntryT = tMaxX;
      tMaxX += tDeltaX;
      cx += stepX;
    } else {
      if (tMaxZ === Infinity) break;
      cellEntryT = tMaxZ;
      tMaxZ += tDeltaZ;
      cz += stepZ;
    }
  }

  lastRaycastHitBox = hitBox;
  return closest;
}

export function raycastArenaWallsWithHit(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  boxes: ArenaBox[] = ARENA_BOXES,
  brokenIds?: ReadonlySet<string>
): { dist: number; hitBox: ArenaBox | null } {
  const dist = raycastArenaWallsInternal(ox, oy, oz, dx, dy, dz, maxDist, boxes, brokenIds);
  return { dist, hitBox: lastRaycastHitBox };
}

export function raycastArenaWalls(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  boxes: ArenaBox[] = ARENA_BOXES,
  brokenIds?: ReadonlySet<string>
): number {
  return raycastArenaWallsInternal(ox, oy, oz, dx, dy, dz, maxDist, boxes, brokenIds);
}

export function rayIntersectsPlayerHitbox(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  px: number,
  py: number,
  pz: number,
  maxDist: number,
  hitRadius = 0.62,
  hitHeight = PLAYER_HEIGHT
): number | null {
  return rayIntersectsBox(
    ox,
    oy,
    oz,
    dx,
    dy,
    dz,
    {
      minX: px - hitRadius,
      maxX: px + hitRadius,
      minY: py,
      maxY: py + hitHeight,
      minZ: pz - hitRadius,
      maxZ: pz + hitRadius,
    },
    maxDist
  );
}

export function hasLineOfSight(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  boxes: ArenaBox[] = ARENA_BOXES,
  brokenIds?: ReadonlySet<string>
): boolean {
  const vx = bx - ax;
  const vy = by - ay;
  const vz = bz - az;
  const dist = Math.hypot(vx, vy, vz);
  if (dist <= 0.1) return true;
  const inv = 1 / dist;
  const dx = vx * inv;
  const dy = vy * inv;
  const dz = vz * inv;
  const limit = dist - 0.1;

  const grid = getBoxSpatialGrid(boxes);
  if (
    !grid ||
    ax < grid.minX ||
    ax >= grid.maxX ||
    az < grid.minZ ||
    az >= grid.maxZ
  ) {
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (brokenIds && brokenIds.has(box.id)) continue;
      const t = rayIntersectsBox(ax, ay, az, dx, dy, dz, box, limit);
      if (t !== null && t < limit) return false;
    }
    return true;
  }

  const dim = grid.dim;
  const minX = grid.minX;
  const minZ = grid.minZ;
  const cellSize = grid.cellSize;
  const invCell = grid.invCellSize;
  const cells = grid.cells;
  const stamps = grid.stamps;
  const stamp = nextGridStamp(grid);

  let cx = Math.floor((ax - minX) * invCell);
  let cz = Math.floor((az - minZ) * invCell);

  const stepX = dx > 1e-8 ? 1 : dx < -1e-8 ? -1 : 0;
  const stepZ = dz > 1e-8 ? 1 : dz < -1e-8 ? -1 : 0;

  let tDeltaX = Infinity;
  let tMaxX = Infinity;
  if (stepX !== 0) {
    const invDx = 1 / dx;
    tDeltaX = Math.abs(cellSize * invDx);
    const nextBoundX = minX + (cx + (stepX > 0 ? 1 : 0)) * cellSize;
    tMaxX = (nextBoundX - ax) * invDx;
  }

  let tDeltaZ = Infinity;
  let tMaxZ = Infinity;
  if (stepZ !== 0) {
    const invDz = 1 / dz;
    tDeltaZ = Math.abs(cellSize * invDz);
    const nextBoundZ = minZ + (cz + (stepZ > 0 ? 1 : 0)) * cellSize;
    tMaxZ = (nextBoundZ - az) * invDz;
  }

  let cellEntryT = 0;
  while (cx >= 0 && cx < dim && cz >= 0 && cz < dim && cellEntryT < limit) {
    const cell = cells[cz * dim + cx];
    for (let k = 0; k < cell.length; k++) {
      const idx = cell[k];
      if (stamps[idx] === stamp) continue;
      stamps[idx] = stamp;
      const box = boxes[idx];
      if (brokenIds && brokenIds.has(box.id)) continue;
      const t = rayIntersectsBox(ax, ay, az, dx, dy, dz, box, limit);
      if (t !== null && t < limit) return false;
    }

    if (tMaxX < tMaxZ) {
      cellEntryT = tMaxX;
      tMaxX += tDeltaX;
      cx += stepX;
    } else {
      if (tMaxZ === Infinity) break;
      cellEntryT = tMaxZ;
      tMaxZ += tDeltaZ;
      cz += stepZ;
    }
  }

  return true;
}

export function hasLineOfSightWithHoles(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  boxes: ArenaBox[],
  brokenIds: ReadonlySet<string>,
  destructibles: ReadonlyMap<string, DestructibleState>
): boolean {
  const vx = bx - ax;
  const vy = by - ay;
  const vz = bz - az;
  const dist = Math.hypot(vx, vy, vz);
  if (dist < 1e-4) return true;
  const inv = 1 / dist;
  const res = raycastWithDestruction(
    ax,
    ay,
    az,
    vx * inv,
    vy * inv,
    vz * inv,
    dist,
    boxes,
    brokenIds,
    destructibles
  );
  // Clear sightline only if NO intact surface blocks it (passes cleanly through carved holes)
  return res.hits.length === 0;
}

export function yawToForward(yaw: number): { x: number; z: number } {
  return {
    x: -Math.sin(yaw),
    z: -Math.cos(yaw),
  };
}

export function computeLeanCameraOffset(
  px: number,
  py: number,
  pz: number,
  yaw: number,
  lean: number,
  eyeHeight = PLAYER_EYE_HEIGHT,
  boxes: ArenaBox[] = ARENA_BOXES,
  brokenIds?: ReadonlySet<string>
): { x: number; y: number; z: number } {
  const clamped = Math.max(-1, Math.min(1, lean));
  if (Math.abs(clamped) < 0.005) {
    return { x: 0, y: 0, z: 0 };
  }
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);
  const sign = clamped < 0 ? -1 : 1;
  const desiredMag = Math.abs(clamped) * LEAN_MAX_LATERAL;
  const clearance = 0.24;
  const wallDist = raycastArenaWalls(
    px,
    py + eyeHeight,
    pz,
    sign * rightX,
    0,
    sign * rightZ,
    desiredMag + clearance,
    boxes,
    brokenIds
  );
  const actualMag = Math.max(0, Math.min(desiredMag, wallDist - clearance));
  const actualRatio = actualMag / LEAN_MAX_LATERAL;
  return {
    x: sign * rightX * actualMag,
    y: -actualRatio * LEAN_DROP_Y,
    z: sign * rightZ * actualMag,
  };
}

export function computeLeaningHitboxCenter(
  px: number,
  pz: number,
  yaw: number,
  lean: number
): { x: number; z: number } {
  const clamped = Math.max(-1, Math.min(1, lean));
  if (Math.abs(clamped) < 0.005) {
    return { x: px, z: pz };
  }
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);
  const shift = clamped * LEAN_MAX_LATERAL;
  return {
    x: px + rightX * shift,
    z: pz + rightZ * shift,
  };
}

/**
 * Exact server-authoritative 3P head hitbox center matching the 1P camera eye position
 * across stand, crouch, prone, and wall-clamped lean (<= 2 cm parity guarantee).
 */
export function computeAuthoritativeHeadPos(
  px: number,
  py: number,
  pz: number,
  yaw: number,
  lean: number,
  crouching: boolean,
  prone: boolean,
  boxes: ArenaBox[] = ARENA_BOXES,
  brokenIds?: ReadonlySet<string>
): { x: number; y: number; z: number; clampedLeanRatio: number } {
  const eyeH = getEyeHeightForStance(crouching, prone);
  const leanOff = computeLeanCameraOffset(px, py, pz, yaw, lean, eyeH, boxes, brokenIds);
  const clamped = Math.max(-1, Math.min(1, lean));
  const rawMag = Math.abs(clamped) * LEAN_MAX_LATERAL;
  const actualMag = Math.hypot(leanOff.x, leanOff.z);
  const clampedLeanRatio = rawMag > 1e-4 ? Math.max(0, Math.min(1, actualMag / rawMag)) : 1;
  return {
    x: px + leanOff.x,
    y: py + eyeH + leanOff.y,
    z: pz + leanOff.z,
    clampedLeanRatio,
  };
}

export function computeDamageBreakdown(
  currentShield: number,
  currentHp: number,
  incomingDamage: number
): { shield: number; hp: number; lethal: boolean } {
  const shieldAbsorbed = Math.min(currentShield, incomingDamage);
  const nextShield = Math.max(0, currentShield - shieldAbsorbed);
  const overflow = incomingDamage - shieldAbsorbed;
  const nextHp = Math.max(0, currentHp - overflow);
  return {
    shield: nextShield,
    hp: nextHp,
    lethal: nextHp <= 0,
  };
}

export function findObjectiveSiteAt(
  x: number,
  y: number,
  z: number,
  sites: ObjectiveSite[] = OBJECTIVE_SITES
): ObjectiveSite | null {
  for (const site of sites) {
    if (Math.hypot(x - site.x, z - site.z) <= site.radius && Math.abs(y - site.y) <= 1.8) {
      return site;
    }
  }
  return null;
}

export function findNearbyRappelAnchor(
  x: number,
  y: number,
  z: number,
  rappels: RappelAnchor[],
  maxDist = 2.4
): RappelAnchor | null {
  let best: RappelAnchor | null = null;
  let bestD = maxDist;
  for (const r of rappels) {
    const dGround = Math.hypot(x - r.x, z - r.z);
    const dTop = Math.hypot(x - r.topX, z - r.topZ);
    const d = y > (r.bottomY + r.topY) * 0.5 ? Math.min(dGround, dTop) : dGround;
    if (d <= bestD && y >= r.bottomY - 0.5 && y <= r.topY + 1.0) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

export function clampToPrepStagingZone(
  x: number,
  team: TeamId,
  attackingTeam: TeamId,
  radius = PLAYER_RADIUS,
  barrierAbsX = PREP_BARRIER_ABS_X
): number {
  if (team !== attackingTeam) return x;
  if (attackingTeam === 'cobalt') {
    return Math.min(x, -barrierAbsX - radius);
  }
  return Math.max(x, barrierAbsX + radius);
}

export function getTeamSpawnPool(
  map: MapDefinition,
  mode: GameMode,
  team: TeamId,
  attackingTeam: TeamId
): NamedSpawnPoint[] {
  if (mode === 'tactical' && map.id !== 'labyrinth') {
    return team === attackingTeam ? map.cobaltSpawns : map.crimsonSpawns;
  }
  return team === 'cobalt' ? map.cobaltSpawns : map.crimsonSpawns;
}

export function clampToPrepStagingPosition(
  x: number,
  z: number,
  team: TeamId,
  attackingTeam: TeamId,
  map: MapDefinition,
  radius = PLAYER_RADIUS
): { x: number; z: number } {
  if (team !== attackingTeam) return { x, z };
  if (map.id === 'labyrinth') {
    return {
      x: clampToPrepStagingZone(x, team, attackingTeam, radius, map.prepBarrierAbsX),
      z,
    };
  }
  const bx = map.prepBarrierAbsX + radius;
  const bz = Math.max(16, map.prepBarrierAbsX - 2) + radius;
  if (Math.abs(x) < bx && Math.abs(z) < bz) {
    const pushLeft = Math.abs(-bx - x);
    const pushRight = Math.abs(bx - x);
    const pushNorth = Math.abs(-bz - z);
    const pushSouth = Math.abs(bz - z);
    const best = Math.min(pushLeft, pushRight, pushNorth, pushSouth);
    if (best === pushLeft) return { x: -bx, z };
    if (best === pushRight) return { x: bx, z };
    if (best === pushNorth) return { x, z: -bz };
    return { x, z: bz };
  }
  return { x, z };
}

export function rayIntersectsSphere(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  maxDist: number
): number | null {
  const fx = ox - cx;
  const fy = oy - cy;
  const fz = oz - cz;
  const b = fx * dx + fy * dy + fz * dz;
  const c = fx * fx + fy * fy + fz * fz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const t0 = -b - sqrtD;
  const t1 = -b + sqrtD;
  if (t0 >= 0 && t0 <= maxDist) return t0;
  if (t1 >= 0 && t1 <= maxDist) return t1;
  return null;
}

export function rayIntersectsOrientedBarricade(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  bx: number,
  by: number,
  bz: number,
  yaw: number,
  maxDist: number,
  halfWidth = 1.4,
  height = 1.35,
  halfDepth = 0.18
): number | null {
  const cos = Math.cos(-yaw);
  const sin = Math.sin(-yaw);
  const rx = ox - bx;
  const rz = oz - bz;
  const localOx = rx * cos - rz * sin;
  const localOz = rx * sin + rz * cos;
  const localDx = dx * cos - dz * sin;
  const localDz = dx * sin + dz * cos;
  return rayIntersectsBox(
    localOx,
    oy,
    localOz,
    localDx,
    dy,
    localDz,
    {
      minX: -halfWidth,
      maxX: halfWidth,
      minY: by,
      maxY: by + height,
      minZ: -halfDepth,
      maxZ: halfDepth,
    },
    maxDist
  );
}

export function computeSpawnOffsetForIndex(
  base: { x: number; y: number; z: number; yaw: number },
  slotIndex: number,
  boxes: ArenaBox[]
): SpawnPoint {
  if (slotIndex === 0) {
    return { x: base.x, y: base.y, z: base.z, yaw: base.yaw };
  }
  const angle = (slotIndex * Math.PI) / 4;
  const ring = slotIndex <= 4 ? 1.55 : 2.65;
  const candX = base.x + Math.cos(angle) * ring;
  const candZ = base.z + Math.sin(angle) * ring;
  const resolved = resolveHorizontalCollision(candX, base.y, candZ, PLAYER_RADIUS, boxes);
  return { x: resolved.x, y: base.y, z: resolved.z, yaw: base.yaw };
}

interface CachedNavEdge {
  to: number;
  baseWeight: number;
  /** Indices into CachedNavTable.relevantBoxes that intersect this horizontal edge */
  blockingBoxIndices: Int16Array;
}

interface CachedNavTable {
  n: number;
  /** nextHop[s * n + t] holds the index of the first step from s toward t (-1 if unreachable) */
  nextHop: Int16Array;
  /** Undirected adjacency list with precomputed intersecting destructible/barricade indices */
  adj: CachedNavEdge[][];
  /** Destructible/barricade boxes that actually intersect at least one nav edge */
  relevantBoxes: ArenaBox[];
  /** Bounded cache (max 32 entries) of dynamic Floyd-Warshall nextHop tables keyed by active barricade+reinforced state */
  dynamicCache: Map<string, Int16Array>;
}

const navCache = new WeakMap<MapDefinition, CachedNavTable>();
const MAX_DYNAMIC_NAV_CACHE = 32;
const EMPTY_INT16 = new Int16Array(0);

function getNavTable(map: MapDefinition): CachedNavTable {
  const existing = navCache.get(map);
  if (existing) return existing;

  const nodes = map.navNodes;
  const n = nodes.length;
  const nextHop = new Int16Array(n * n).fill(-1);
  const adj: CachedNavEdge[][] = Array.from({ length: n }, () => []);
  const addEdge = (a: number, b: number, w: number) => {
    const existingEdge = adj[a].find((e) => e.to === b);
    if (existingEdge) {
      if (w < existingEdge.baseWeight) existingEdge.baseWeight = w;
    } else {
      adj[a].push({ to: b, baseWeight: w, blockingBoxIndices: EMPTY_INT16 });
    }
  };

  if (n > 0) {
    const idToIdx = new Map<string, number>();
    for (let i = 0; i < n; i++) idToIdx.set(nodes[i].id, i);

    const dist = new Float64Array(n * n).fill(Infinity);
    for (let i = 0; i < n; i++) {
      dist[i * n + i] = 0;
      nextHop[i * n + i] = i;
      const nu = nodes[i];
      for (const nbId of nu.neighbors) {
        const j = idToIdx.get(nbId);
        if (j === undefined || j === i) continue;
        const nv = nodes[j];
        const voidPenalty =
          nu.y > 1.5 &&
          nv.y > 1.5 &&
          Math.abs(nu.y - nv.y) <= 1.2 &&
          !hasContinuousFloor(nu.x, nu.y, nu.z, nv.x, nv.z, map.boxes, map.ramps, undefined, 0.28)
            ? 60
            : 0;
        const w = Math.hypot(nv.x - nu.x, nv.z - nu.z) + Math.abs(nv.y - nu.y) * 2.1 + voidPenalty;
        addEdge(i, j, w);
        addEdge(j, i, w);
        if (w < dist[i * n + j]) {
          dist[i * n + j] = w;
          nextHop[i * n + j] = j;
        }
        // Treat map waypoints as walkable in both directions unless explicitly blocked
        if (w < dist[j * n + i]) {
          dist[j * n + i] = w;
          nextHop[j * n + i] = i;
        }
      }
    }

    // Floyd-Warshall over small nav graph (n <= 32): zero allocations at runtime!
    for (let k = 0; k < n; k++) {
      for (let i = 0; i < n; i++) {
        const ik = dist[i * n + k];
        if (!Number.isFinite(ik)) continue;
        for (let j = 0; j < n; j++) {
          const throughK = ik + dist[k * n + j];
          if (throughK < dist[i * n + j]) {
            dist[i * n + j] = throughK;
            nextHop[i * n + j] = nextHop[i * n + k];
          }
        }
      }
    }
  }

  // Precompute which soft_wall / barricade / hatch boxes intersect each horizontal nav edge
  const candidateBoxes: ArenaBox[] = [];
  for (let i = 0; i < map.boxes.length; i++) {
    const b = map.boxes[i];
    if (b.kind === 'soft_wall' || b.kind === 'barricade' || b.kind === 'hatch') {
      candidateBoxes.push(b);
    }
  }

  const relevantBoxes: ArenaBox[] = [];
  const boxToRelIdx = new Map<ArenaBox, number>();

  if (candidateBoxes.length > 0 && n > 0) {
    for (let u = 0; u < n; u++) {
      const nu = nodes[u];
      const edges = adj[u];
      for (let eIdx = 0; eIdx < edges.length; eIdx++) {
        const edge = edges[eIdx];
        const nv = nodes[edge.to];
        if (Math.abs(nu.y - nv.y) > 1.2) continue;
        const dx = nv.x - nu.x;
        const dz = nv.z - nu.z;
        const segLen = Math.hypot(dx, dz);
        if (segLen <= 1e-4) continue;
        const inv = 1 / segLen;
        const ox = nu.x;
        const oy = Math.min(nu.y, nv.y) + 1.0;
        const oz = nu.z;
        const dirX = dx * inv;
        const dirZ = dz * inv;

        let hits: number[] | null = null;
        for (let c = 0; c < candidateBoxes.length; c++) {
          const box = candidateBoxes[c];
          if (rayIntersectsBox(ox, oy, oz, dirX, 0, dirZ, box, segLen) !== null) {
            let relIdx = boxToRelIdx.get(box);
            if (relIdx === undefined) {
              relIdx = relevantBoxes.length;
              relevantBoxes.push(box);
              boxToRelIdx.set(box, relIdx);
            }
            if (!hits) hits = [];
            hits.push(relIdx);
          }
        }
        if (hits) {
          edge.blockingBoxIndices = Int16Array.from(hits);
        }
      }
    }
  }

  const table: CachedNavTable = {
    n,
    nextHop,
    adj,
    relevantBoxes,
    dynamicCache: new Map(),
  };
  navCache.set(map, table);
  return table;
}

let navBoxPenalties = new Float64Array(64);

function getDynamicNextHopTable(
  table: CachedNavTable,
  brokenIds?: ReadonlySet<string>,
  reinforcedIds?: ReadonlySet<string>
): Int16Array {
  const rel = table.relevantBoxes;
  const relLen = rel.length;
  if (relLen === 0) return table.nextHop;

  if (navBoxPenalties.length < relLen) {
    navBoxPenalties = new Float64Array(relLen);
  }

  let anyActive = false;
  let key = '';
  for (let i = 0; i < relLen; i++) {
    const b = rel[i];
    let pen = 0;
    let code = '0';
    if (!brokenIds || !brokenIds.has(b.id)) {
      if (reinforcedIds && reinforcedIds.has(b.id)) {
        pen = 220;
        code = '2';
        anyActive = true;
      } else if (b.kind === 'barricade') {
        pen = 14;
        code = '1';
        anyActive = true;
      }
    }
    navBoxPenalties[i] = pen;
    key += code;
  }

  if (!anyActive) return table.nextHop;

  const cached = table.dynamicCache.get(key);
  if (cached) return cached;

  const n = table.n;
  const nextHop = new Int16Array(n * n).fill(-1);
  const dist = new Float64Array(n * n).fill(Infinity);

  for (let u = 0; u < n; u++) {
    dist[u * n + u] = 0;
    nextHop[u * n + u] = u;
    const edges = table.adj[u];
    for (let eIdx = 0; eIdx < edges.length; eIdx++) {
      const edge = edges[eIdx];
      let w = edge.baseWeight;
      const blockers = edge.blockingBoxIndices;
      for (let b = 0; b < blockers.length; b++) {
        w += navBoxPenalties[blockers[b]];
      }
      const v = edge.to;
      if (w < dist[u * n + v]) {
        dist[u * n + v] = w;
        nextHop[u * n + v] = v;
      }
    }
  }

  for (let k = 0; k < n; k++) {
    const kRow = k * n;
    for (let i = 0; i < n; i++) {
      const iRow = i * n;
      const ik = dist[iRow + k];
      if (!Number.isFinite(ik)) continue;
      const firstHop = nextHop[iRow + k];
      for (let j = 0; j < n; j++) {
        const throughK = ik + dist[kRow + j];
        if (throughK < dist[iRow + j]) {
          dist[iRow + j] = throughK;
          nextHop[iRow + j] = firstHop;
        }
      }
    }
  }

  if (table.dynamicCache.size >= MAX_DYNAMIC_NAV_CACHE) {
    const oldest = table.dynamicCache.keys().next().value;
    if (oldest !== undefined) table.dynamicCache.delete(oldest);
  }
  table.dynamicCache.set(key, nextHop);
  return nextHop;
}

// Module-scope scratch arrays for getMapNavStep lower-bound pruning
let navStartLB = new Float64Array(64);
let navStartElev = new Float64Array(64);
let navStartNearRamp = new Uint8Array(64);
let navEndLB = new Float64Array(64);
let navEndElev = new Float64Array(64);
let navOrder = new Int16Array(64);

export function hasWalkableClearance(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  boxes: ArenaBox[] = ARENA_BOXES,
  brokenIds?: ReadonlySet<string>,
  halfWidth = 0.4
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const horizDist = Math.hypot(dx, dz);
  if (horizDist < 0.15) return true;

  // Check waist height (catches desks, barriers, low cover) and chest height
  if (!hasLineOfSight(ax, ay + 0.58, az, bx, by + 0.58, bz, boxes, brokenIds)) {
    return false;
  }
  if (!hasLineOfSight(ax, ay + 1.18, az, bx, by + 1.18, bz, boxes, brokenIds)) {
    return false;
  }

  // Shoulder-width rays prevent bots from clipping door frames or pillar corners
  if (halfWidth > 0.05) {
    const px = (-dz / horizDist) * halfWidth;
    const pz = (dx / horizDist) * halfWidth;
    if (
      !hasLineOfSight(
        ax + px,
        ay + 0.62,
        az + pz,
        bx + px,
        by + 0.62,
        bz + pz,
        boxes,
        brokenIds
      )
    ) {
      return false;
    }
    if (
      !hasLineOfSight(
        ax - px,
        ay + 0.62,
        az - pz,
        bx - px,
        by + 0.62,
        bz - pz,
        boxes,
        brokenIds
      )
    ) {
      return false;
    }
  }
  return true;
}

const STEER_PROBE_ANGLES = [
  0,
  0.55,
  -0.55,
  1.1,
  -1.1,
  1.65,
  -1.65,
  2.3,
  -2.3,
  Math.PI,
];

export function findOpenSteeringDirection(
  x: number,
  y: number,
  z: number,
  desiredDx: number,
  desiredDz: number,
  boxes: ArenaBox[] = ARENA_BOXES,
  brokenIds?: ReadonlySet<string>,
  probeDist = 3.4
): { x: number; z: number } {
  const len = Math.hypot(desiredDx, desiredDz);
  const baseDx = len > 1e-4 ? desiredDx / len : 0;
  const baseDz = len > 1e-4 ? desiredDz / len : -1;

  let bestScore = -Infinity;
  let bestX = baseDx;
  let bestZ = baseDz;

  for (let i = 0; i < STEER_PROBE_ANGLES.length; i++) {
    const ang = STEER_PROBE_ANGLES[i];
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    const dirX = baseDx * cos - baseDz * sin;
    const dirZ = baseDx * sin + baseDz * cos;

    // Probe at waist height + slight shoulder offsets so we pick genuinely wide openings
    const dCenter = raycastArenaWalls(x, y + 0.65, z, dirX, 0, dirZ, probeDist, boxes, brokenIds);
    const dChest = raycastArenaWalls(x, y + 1.25, z, dirX, 0, dirZ, probeDist, boxes, brokenIds);
    const clearance = Math.min(dCenter, dChest);
    const align = dirX * baseDx + dirZ * baseDz;
    const score = clearance * 1.45 + align * 1.65;
    if (score > bestScore) {
      bestScore = score;
      bestX = dirX;
      bestZ = dirZ;
    }
  }

  return { x: bestX, z: bestZ };
}

function hasContinuousFloor(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  bz: number,
  boxes: ArenaBox[],
  ramps: ArenaRamp[],
  brokenIds?: ReadonlySet<string>,
  lateralMargin = 0
): boolean {
  if (ay <= 1.5) return true;
  const dx = bx - ax;
  const dz = bz - az;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.4) return true;
  const px = (-dz / dist) * lateralMargin;
  const pz = (dx / dist) * lateralMargin;
  const steps = Math.min(18, Math.max(2, Math.ceil(dist / 1.4)));
  for (let i = 1; i < steps; i++) {
    const f = i / steps;
    const sx = ax + dx * f;
    const sz = az + dz * f;
    if (groundHeightAt(sx, sz, ay + 0.2, boxes, ramps, brokenIds) < ay - 0.55) {
      return false;
    }
    if (lateralMargin > 0.05) {
      if (
        groundHeightAt(sx + px, sz + pz, ay + 0.2, boxes, ramps, brokenIds) < ay - 0.55 ||
        groundHeightAt(sx - px, sz - pz, ay + 0.2, boxes, ramps, brokenIds) < ay - 0.55
      ) {
        return false;
      }
    }
  }
  return true;
}

function rampYAt(x: number, z: number, r: ArenaRamp): number {
  const t =
    r.axis === 'x'
      ? (x - r.minX) / Math.max(1e-5, r.maxX - r.minX)
      : (z - r.minZ) / Math.max(1e-5, r.maxZ - r.minZ);
  const frac = r.highEnd === 'max' ? t : 1 - t;
  return r.lowY + Math.max(0, Math.min(1, frac)) * (r.highY - r.lowY);
}

function distPointToRampXZ(x: number, z: number, ramp: ArenaRamp): number {
  const cx = Math.max(ramp.minX, Math.min(x, ramp.maxX));
  const cz = Math.max(ramp.minZ, Math.min(z, ramp.maxZ));
  return Math.hypot(x - cx, z - cz);
}

function isRampEndpointNode(node: { x: number; z: number }, ramp: ArenaRamp): boolean {
  if (distPointToRampXZ(node.x, node.z, ramp) > 3.5) return false;
  if (ramp.axis === 'x') {
    return node.z >= ramp.minZ - 0.8 && node.z <= ramp.maxZ + 0.8;
  }
  return node.x >= ramp.minX - 0.8 && node.x <= ramp.maxX + 0.8;
}

export function getMapNavStep(
  map: MapDefinition,
  fromX: number,
  fromY: number,
  fromZ: number,
  goalX: number,
  goalY: number,
  goalZ: number,
  brokenIds?: ReadonlySet<string>,
  reinforcedIds?: ReadonlySet<string>
): { x: number; y: number; z: number } {
  const nodes = map.navNodes;
  if (nodes.length === 0) return { x: goalX, y: goalY, z: goalZ };

  // Detect if actor is currently on or within 0.6m of any staircase/ramp
  // AND vertically on the ramp surface (never treat someone standing at y=0 underneath a high stair flight as "on" the ramp!)
  let activeRamp: ArenaRamp | null = null;
  for (let i = 0; i < map.ramps.length; i++) {
    const r = map.ramps[i];
    if (
      distPointToRampXZ(fromX, fromZ, r) <= 0.6 &&
      fromY >= r.lowY - 0.5 &&
      fromY <= r.highY + 0.5 &&
      Math.abs(fromY - rampYAt(fromX, fromZ, r)) <= 0.75
    ) {
      activeRamp = r;
      break;
    }
  }

  const isMidRamp =
    activeRamp !== null &&
    activeRamp.highY - activeRamp.lowY >= 1.5 &&
    fromY > activeRamp.lowY + 0.35 &&
    fromY < activeRamp.highY - 0.05;

  // Direct unobstructed walkable path on same elevation skips graph completely
  // (never shortcut off the side of a ramp or across a 2F stairwell void!)
  if (
    !isMidRamp &&
    Math.abs(fromY - goalY) < 1.0 &&
    hasWalkableClearance(fromX, fromY, fromZ, goalX, goalY, goalZ, map.boxes, brokenIds, 0.4) &&
    hasContinuousFloor(fromX, fromY, fromZ, goalX, goalZ, map.boxes, map.ramps, brokenIds)
  ) {
    return { x: goalX, y: goalY, z: goalZ };
  }

  const table = getNavTable(map);
  const n = table.n;

  if (navStartLB.length < n) {
    navStartLB = new Float64Array(n);
    navStartElev = new Float64Array(n);
    navStartNearRamp = new Uint8Array(n);
    navEndLB = new Float64Array(n);
    navEndElev = new Float64Array(n);
    navOrder = new Int16Array(n);
  }

  // Precompute cheap lower bounds for all nodes before running any raycasts
  for (let i = 0; i < n; i++) {
    const node = nodes[i];
    const startElevDiff = Math.abs(node.y - fromY);
    const startDist = Math.hypot(node.x - fromX, node.z - fromZ);
    const nearActiveRamp = activeRamp !== null && isRampEndpointNode(node, activeRamp);
    navStartElev[i] = startElevDiff;
    navStartNearRamp[i] = nearActiveRamp ? 1 : 0;
    navStartLB[i] = startDist + startElevDiff * 3.8 + (isMidRamp && !nearActiveRamp ? 24 : 0);

    const endElevDiff = Math.abs(node.y - goalY);
    const endDist = Math.hypot(node.x - goalX, node.z - goalZ);
    navEndElev[i] = endElevDiff;
    navEndLB[i] = endDist + endElevDiff * 16.0;
    navOrder[i] = i;
  }

  // Insertion-sort node order by start lower bound (ascending) so we prune ~90% of raycasts
  for (let i = 1; i < n; i++) {
    const idx = navOrder[i];
    const lb = navStartLB[idx];
    let j = i - 1;
    while (j >= 0 && navStartLB[navOrder[j]] > lb) {
      navOrder[j + 1] = navOrder[j];
      j--;
    }
    navOrder[j + 1] = idx;
  }

  let startIdx = 0;
  let bestStartScore = Infinity;
  for (let k = 0; k < n; k++) {
    const i = navOrder[k];
    const lb = navStartLB[i];
    if (lb > bestStartScore) break;
    if (lb === bestStartScore && i >= startIdx) continue;
    const node = nodes[i];
    const startClear =
      navStartNearRamp[i] === 1
        ? true
        : navStartElev[i] < 1.15
          ? hasWalkableClearance(fromX, fromY, fromZ, node.x, node.y, node.z, map.boxes, brokenIds, 0.34)
          : hasLineOfSight(fromX, fromY + 1.0, fromZ, node.x, node.y + 1.0, node.z, map.boxes, brokenIds);
    const ds = lb + (startClear ? 0 : 48);
    if (ds < bestStartScore || (ds === bestStartScore && i < startIdx)) {
      bestStartScore = ds;
      startIdx = i;
    }
  }

  // Insertion-sort node order by end lower bound (ascending)
  for (let i = 0; i < n; i++) navOrder[i] = i;
  for (let i = 1; i < n; i++) {
    const idx = navOrder[i];
    const lb = navEndLB[idx];
    let j = i - 1;
    while (j >= 0 && navEndLB[navOrder[j]] > lb) {
      navOrder[j + 1] = navOrder[j];
      j--;
    }
    navOrder[j + 1] = idx;
  }

  let endIdx = 0;
  let bestEndScore = Infinity;
  for (let k = 0; k < n; k++) {
    const i = navOrder[k];
    const lb = navEndLB[i];
    if (lb > bestEndScore) break;
    if (lb === bestEndScore && i >= endIdx) continue;
    const node = nodes[i];
    const endClear =
      navEndElev[i] < 1.15
        ? hasWalkableClearance(goalX, goalY, goalZ, node.x, node.y, node.z, map.boxes, brokenIds, 0.32)
        : hasLineOfSight(goalX, goalY + 1.0, goalZ, node.x, node.y + 1.0, node.z, map.boxes, brokenIds);
    const de = lb + (endClear ? 0 : 32);
    if (de < bestEndScore || (de === bestEndScore && i < endIdx)) {
      bestEndScore = de;
      endIdx = i;
    }
  }

  if (startIdx === endIdx) {
    const node = nodes[startIdx];
    if (isMidRamp && Math.abs(node.y - fromY) >= 0.1) {
      return { x: node.x, y: node.y, z: node.z };
    }
    if (Math.hypot(node.x - fromX, node.z - fromZ) < 2.0 && Math.abs(node.y - fromY) < 1.2) {
      return { x: goalX, y: goalY, z: goalZ };
    }
    return { x: node.x, y: node.y, z: node.z };
  }

  const startNode = nodes[startIdx];
  const distToStart = Math.hypot(startNode.x - fromX, startNode.z - fromZ);

  const activeNextHop = getDynamicNextHopTable(table, brokenIds, reinforcedIds);
  const hopIdx = activeNextHop[startIdx * n + endIdx];
  const hop2Idx = hopIdx >= 0 ? activeNextHop[hopIdx * n + endIdx] : -1;

  if (hopIdx < 0) {
    return { x: startNode.x, y: startNode.y, z: startNode.z };
  }

  const hopNode = nodes[hopIdx];
  const isFloorTransition = Math.abs(hopNode.y - startNode.y) > 1.0;

  if (isFloorTransition) {
    // Once committed onto a ramp (climbing toward higher hopNode or descending toward lower hopNode),
    // return hopNode directly so the actor commits cleanly all the way up/down the stairs.
    const climbingRamp =
      activeRamp !== null && fromY > activeRamp.lowY + 0.35 && hopNode.y > fromY;
    const descendingRamp =
      activeRamp !== null && fromY < activeRamp.highY - 0.35 && hopNode.y < fromY;

    // Also detect if actor is already on activeRamp and inside the ramp approach corridor
    const segDx = hopNode.x - startNode.x;
    const segDz = hopNode.z - startNode.z;
    const segLen = Math.hypot(segDx, segDz);
    let onTransitionCorridor = false;
    if (activeRamp !== null && segLen > 0.2) {
      const relX = fromX - startNode.x;
      const relZ = fromZ - startNode.z;
      const proj = (relX * segDx + relZ * segDz) / segLen;
      const lat = Math.abs(relX * (-segDz / segLen) + relZ * (segDx / segLen));
      onTransitionCorridor = proj > -0.25 && proj < segLen && lat < 1.85;
    }

    if (
      climbingRamp ||
      descendingRamp ||
      distToStart <= 1.6 ||
      (onTransitionCorridor && Math.abs(fromY - startNode.y) < 1.2)
    ) {
      return { x: hopNode.x, y: hopNode.y, z: hopNode.z };
    }
    // Actor has not reached the ramp entry yet — guide them to startNode first
    return { x: startNode.x, y: startNode.y, z: startNode.z };
  }

  // If actor is still mid-ramp climbing/descending toward startNode (the ramp exit in goal's direction), finish the ramp first
  const startIsRampExitTowardGoal =
    (goalY > fromY + 0.05 && startNode.y > fromY + 0.05) ||
    (goalY < fromY - 0.05 && startNode.y < fromY - 0.05);
  if (isMidRamp && startIsRampExitTowardGoal) {
    return { x: startNode.x, y: startNode.y, z: startNode.z };
  }

  // String-pulling: if the node AFTER hopNode is already cleanly walkable from here, cut the corner smoothly
  // (never string-pull while on a ramp or across a floor drop / stairwell cutout)
  if (activeRamp === null && hop2Idx >= 0 && hop2Idx !== hopIdx) {
    const hop2Node = nodes[hop2Idx];
    if (
      Math.abs(startNode.y - fromY) < 0.4 &&
      Math.abs(hop2Node.y - fromY) < 0.9 &&
      Math.abs(hopNode.y - fromY) < 0.9 &&
      hasWalkableClearance(fromX, fromY, fromZ, hop2Node.x, hop2Node.y, hop2Node.z, map.boxes, brokenIds, 0.48)
    ) {
      const safeFloor = hasContinuousFloor(
        fromX,
        fromY,
        fromZ,
        hop2Node.x,
        hop2Node.z,
        map.boxes,
        map.ramps,
        brokenIds
      );
      if (safeFloor) {
        return { x: hop2Node.x, y: hop2Node.y, z: hop2Node.z };
      }
    }
  }

  // If already close to startNode, cleanly walkable to hopNode on the same floor,
  // or already progressing along the startNode -> hopNode segment with clear LOS, advance directly to hopNode
  // (never backtrack to startNode once past it on the same floor!).
  let onSameFloorSegment = false;
  if (Math.abs(fromY - hopNode.y) < 0.85) {
    const segDx = hopNode.x - startNode.x;
    const segDz = hopNode.z - startNode.z;
    const segLen = Math.hypot(segDx, segDz);
    if (segLen > 0.2) {
      const relX = fromX - startNode.x;
      const relZ = fromZ - startNode.z;
      const proj = (relX * segDx + relZ * segDz) / segLen;
      const lat = Math.abs(relX * (-segDz / segLen) + relZ * (segDx / segLen));
      if (
        proj > 0 &&
        proj < segLen &&
        lat < 2.2 &&
        hasLineOfSight(fromX, fromY + 0.8, fromZ, hopNode.x, hopNode.y + 0.8, hopNode.z, map.boxes, brokenIds)
      ) {
        onSameFloorSegment = true;
      }
    }
  }

  const hopHasFloor = hasContinuousFloor(
    fromX,
    fromY,
    fromZ,
    hopNode.x,
    hopNode.z,
    map.boxes,
    map.ramps,
    brokenIds
  );

  if (
    distToStart < 0.35 ||
    (hopHasFloor &&
      (distToStart < 2.25 ||
        onSameFloorSegment ||
        (Math.abs(fromY - hopNode.y) < 0.85 &&
          hasWalkableClearance(fromX, fromY, fromZ, hopNode.x, hopNode.y, hopNode.z, map.boxes, brokenIds, 0.32))))
  ) {
    return { x: hopNode.x, y: hopNode.y, z: hopNode.z };
  }
  return { x: startNode.x, y: startNode.y, z: startNode.z };
}
