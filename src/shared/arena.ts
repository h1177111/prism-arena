import type { PickupKind, TeamId } from './types.ts';

export const ARENA_HALF_SIZE = 42;
export const PLAYER_RADIUS = 0.55;
export const PLAYER_EYE_HEIGHT = 1.62;
export const PLAYER_CROUCH_EYE_HEIGHT = 1.04;
export const PLAYER_HEIGHT = 1.88;
export const PLAYER_CROUCH_HEIGHT = 1.28;
export const GRAVITY = 24;
export const JUMP_VELOCITY = 8.8;
export const BASE_MOVE_SPEED = 9.2;
export const SPRINT_MULTIPLIER = 1.38;
export const CROUCH_SPEED_MULTIPLIER = 0.66;
export const PREP_BARRIER_ABS_X = 17;

export interface ObjectiveSite {
  id: string;
  code: 'A' | 'B';
  label: string;
  x: number;
  y: number;
  z: number;
  radius: number;
}

export const OBJECTIVE_SITES: ObjectiveSite[] = [
  { id: 'site-a', code: 'A', label: 'Site A · Dais', x: 0, y: 0.7, z: 0, radius: 5.8 },
  { id: 'site-b', code: 'B', label: 'Site B · North Deck', x: 0, y: 1.4, z: -26.5, radius: 4.8 },
];

export interface ArenaBox {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  kind: 'wall' | 'pillar' | 'cover' | 'platform' | 'base_arch';
  team?: TeamId;
  walkableTop?: boolean;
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
  /** Which end has highY: 'max' means maxX/maxZ is highY, 'min' means minX/minZ is highY */
  highEnd: 'min' | 'max';
}

export interface SpawnPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface PickupPad {
  id: string;
  kind: PickupKind;
  x: number;
  y: number;
  z: number;
}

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
  // Chest-high cover parapets on catwalks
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

  // Base Staging Side Pylons (frame spawns cleanly without blocking sightlines)
  { id: 'base-w-n', minX: -39, maxX: -36.5, minY: 0, maxY: 4.5, minZ: -13, maxZ: -10.5, kind: 'base_arch', team: 'cobalt' },
  { id: 'base-w-s', minX: -39, maxX: -36.5, minY: 0, maxY: 4.5, minZ: 10.5, maxZ: 13, kind: 'base_arch', team: 'cobalt' },
  { id: 'base-e-n', minX: 36.5, maxX: 39, minY: 0, maxY: 4.5, minZ: -13, maxZ: -10.5, kind: 'base_arch', team: 'crimson' },
  { id: 'base-e-s', minX: 36.5, maxX: 39, minY: 0, maxY: 4.5, minZ: 10.5, maxZ: 13, kind: 'base_arch', team: 'crimson' },
];

export const ARENA_RAMPS: ArenaRamp[] = [
  // 4 ramps leading onto the Central Dais
  { id: 'ramp-dais-w', minX: -10, maxX: -6.5, minZ: -2.8, maxZ: 2.8, axis: 'x', lowY: 0, highY: 0.7, highEnd: 'max' },
  { id: 'ramp-dais-e', minX: 6.5, maxX: 10, minZ: -2.8, maxZ: 2.8, axis: 'x', lowY: 0, highY: 0.7, highEnd: 'min' },
  { id: 'ramp-dais-n', minX: -2.8, maxX: 2.8, minZ: -10, maxZ: -6.5, axis: 'z', lowY: 0, highY: 0.7, highEnd: 'max' },
  { id: 'ramp-dais-s', minX: -2.8, maxX: 2.8, minZ: 6.5, maxZ: 10, axis: 'z', lowY: 0, highY: 0.7, highEnd: 'min' },

  // Ramps up to North & South Catwalks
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

export function groundHeightAt(x: number, z: number, currentFootY = 0): number {
  let height = 0;

  for (const ramp of ARENA_RAMPS) {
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

  for (const box of ARENA_BOXES) {
    if (!box.walkableTop) continue;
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
  radius = PLAYER_RADIUS
): { x: number; z: number } {
  let outX = Math.max(-ARENA_HALF_SIZE + radius, Math.min(ARENA_HALF_SIZE - radius, x));
  let outZ = Math.max(-ARENA_HALF_SIZE + radius, Math.min(ARENA_HALF_SIZE - radius, z));

  for (let pass = 0; pass < 2; pass++) {
    for (const box of ARENA_BOXES) {
      // Skip if player is cleanly standing above or below the box
      if (y + PLAYER_HEIGHT <= box.minY + 0.05) continue;
      if (y >= box.maxY - (box.walkableTop ? 0.35 : 0.05)) continue;

      const closestX = Math.max(box.minX, Math.min(outX, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(outZ, box.maxZ));
      const dx = outX - closestX;
      const dz = outZ - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          outX += (dx / dist) * push;
          outZ += (dz / dist) * push;
        } else {
          // Center inside AABB: push out along shallowest axis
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

  // X slab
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

  // Y slab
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

  // Z slab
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

export function raycastArenaWalls(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number
): number {
  let closest = maxDist;
  for (const box of ARENA_BOXES) {
    const t = rayIntersectsBox(ox, oy, oz, dx, dy, dz, box, closest);
    if (t !== null && t < closest) {
      closest = t;
    }
  }
  return closest;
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
  bz: number
): boolean {
  const vx = bx - ax;
  const vy = by - ay;
  const vz = bz - az;
  const dist = Math.hypot(vx, vy, vz);
  if (dist < 1e-4) return true;
  const inv = 1 / dist;
  const hitWallDist = raycastArenaWalls(ax, ay, az, vx * inv, vy * inv, vz * inv, dist);
  return hitWallDist >= dist - 0.1;
}

export function yawToForward(yaw: number): { x: number; z: number } {
  return {
    x: -Math.sin(yaw),
    z: -Math.cos(yaw),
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

export function findObjectiveSiteAt(x: number, y: number, z: number): ObjectiveSite | null {
  for (const site of OBJECTIVE_SITES) {
    if (Math.hypot(x - site.x, z - site.z) <= site.radius && Math.abs(y - site.y) <= 1.8) {
      return site;
    }
  }
  return null;
}

export function clampToPrepStagingZone(
  x: number,
  team: TeamId,
  attackingTeam: TeamId,
  radius = PLAYER_RADIUS
): number {
  if (team !== attackingTeam) return x;
  if (attackingTeam === 'cobalt') {
    return Math.min(x, -PREP_BARRIER_ABS_X - radius);
  }
  return Math.max(x, PREP_BARRIER_ABS_X + radius);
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

