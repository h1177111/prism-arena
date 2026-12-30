import {
  GRAVITY,
  groundHeightAt,
  resolveHorizontalCollision,
  type ArenaBox,
  type ArenaRamp,
} from './arena.ts';
import { isSoftDestructibleKind, raycastWithDestruction } from './destruction.ts';
import type { DestructibleState, MapId, TeamId } from './types.ts';

export const DRONE_MAX_HP = 10;
export const DRONE_SPEED = 4.8;
export const DRONE_JUMP_VEL = 7.4;
export const DRONE_JUMP_COOLDOWN_MS = 2200;
export const DRONE_RADIUS = 0.24;
export const DRONE_HEIGHT = 0.22;
export const FIXED_CAM_MAX_HP = 10;
export const PLACEABLE_CAM_MAX_HP = 15;

export type SurfaceMaterial = 'concrete' | 'wood' | 'metal' | 'glass_debris' | 'gravel';

export interface DroneVent {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
}

export interface DroneState {
  id: string;
  ownerId: string;
  team: TeamId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  activePilotId: string | null;
  lastJumpAt: number;
  jumpCooldownMs: number;
  jammedUntil: number;
}

export interface CameraState {
  id: string;
  kind: 'fixed' | 'placeable';
  ownerId?: string;
  team: TeamId;
  label: string;
  floor: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  activeViewerIds: string[];
}

export interface DroneControlInput {
  moveFwd: number;
  moveRight: number;
  yaw: number;
  pitch: number;
  jump?: boolean;
}

export function isDroneInsideVent(
  x: number,
  y: number,
  z: number,
  vents?: readonly DroneVent[]
): boolean {
  if (!vents || vents.length === 0) return false;
  for (let i = 0; i < vents.length; i++) {
    const v = vents[i];
    if (
      x >= v.minX &&
      x <= v.maxX &&
      z >= v.minZ &&
      z <= v.maxZ &&
      Math.abs(y - v.y) <= 0.65
    ) {
      return true;
    }
  }
  return false;
}

function boxOverlapsVent(box: ArenaBox, vents?: readonly DroneVent[]): boolean {
  if (!vents || vents.length === 0) return false;
  for (let i = 0; i < vents.length; i++) {
    const v = vents[i];
    if (
      box.maxX >= v.minX &&
      box.minX <= v.maxX &&
      box.maxZ >= v.minZ &&
      box.minZ <= v.maxZ &&
      box.minY <= v.y + 0.5 &&
      box.maxY >= v.y
    ) {
      return true;
    }
  }
  return false;
}

const ventFilteredBoxesCache = new WeakMap<
  readonly ArenaBox[],
  WeakMap<readonly DroneVent[], ArenaBox[]>
>();

function getVentFilteredBoxes(boxes: ArenaBox[], vents: readonly DroneVent[]): ArenaBox[] {
  let byVents = ventFilteredBoxesCache.get(boxes);
  if (!byVents) {
    byVents = new WeakMap();
    ventFilteredBoxesCache.set(boxes, byVents);
  }
  let filtered = byVents.get(vents);
  if (!filtered) {
    filtered = boxes.filter((b) => !boxOverlapsVent(b, vents));
    byVents.set(vents, filtered);
  }
  return filtered;
}

export function stepDronePhysics(
  drone: DroneState,
  input: DroneControlInput | null,
  dt: number,
  boxes: ArenaBox[],
  ramps: ArenaRamp[],
  brokenIds: ReadonlySet<string>,
  vents: readonly DroneVent[] | undefined,
  now: number
): void {
  if (drone.destroyed) return;
  const clampedDt = Math.max(0.005, Math.min(0.12, dt));
  const jammed = drone.jammedUntil > now;

  if (input && !jammed) {
    drone.yaw = Number.isFinite(input.yaw) ? input.yaw : drone.yaw;
    drone.pitch = Number.isFinite(input.pitch)
      ? Math.max(-0.55, Math.min(1.05, input.pitch))
      : drone.pitch;

    const fwd = Math.max(-1, Math.min(1, input.moveFwd));
    const right = Math.max(-1, Math.min(1, input.moveRight));
    const mag = Math.hypot(fwd, right);
    const nf = mag > 1 ? fwd / mag : fwd;
    const nr = mag > 1 ? right / mag : right;

    const fwdX = -Math.sin(drone.yaw);
    const fwdZ = -Math.cos(drone.yaw);
    const rightX = Math.cos(drone.yaw);
    const rightZ = -Math.sin(drone.yaw);

    drone.vx = (fwdX * nf + rightX * nr) * DRONE_SPEED;
    drone.vz = (fwdZ * nf + rightZ * nr) * DRONE_SPEED;

    const floorY = groundHeightAt(drone.x, drone.z, drone.y + 0.2, boxes, ramps, brokenIds);
    const grounded = drone.y <= floorY + 0.06 && drone.vy <= 0.1;
    if (input.jump && grounded && now - drone.lastJumpAt >= drone.jumpCooldownMs) {
      drone.vy = DRONE_JUMP_VEL;
      drone.lastJumpAt = now;
    }
  } else {
    // Friction decay when unpiloted or jammed
    const drag = Math.max(0, 1 - clampedDt * 8);
    drone.vx *= drag;
    drone.vz *= drag;
  }

  drone.vy -= GRAVITY * clampedDt;
  const nx = drone.x + drone.vx * clampedDt;
  const nz = drone.z + drone.vz * clampedDt;

  // Drones roll cleanly through ground-level DroneVents (even under intact walls/barricades)
  const inVent =
    isDroneInsideVent(drone.x, drone.y, drone.z, vents) ||
    isDroneInsideVent(nx, drone.y, nz, vents);
  const effectiveBoxes = inVent && vents ? getVentFilteredBoxes(boxes, vents) : boxes;

  const resolved = resolveHorizontalCollision(
    nx,
    drone.y,
    nz,
    DRONE_RADIUS,
    effectiveBoxes,
    brokenIds,
    DRONE_HEIGHT
  );
  drone.x = resolved.x;
  drone.z = resolved.z;

  drone.y += drone.vy * clampedDt;
  const nextFloorY = groundHeightAt(drone.x, drone.z, drone.y + 0.25, boxes, ramps, brokenIds);
  if (drone.y <= nextFloorY) {
    drone.y = nextFloorY;
    drone.vy = 0;
  }
}

export function resolveSurfaceMaterial(
  mapId: MapId,
  x: number,
  y: number,
  z: number,
  boxes: readonly ArenaBox[],
  brokenIds: ReadonlySet<string>,
  buildingBounds?: { minX: number; maxX: number; minZ: number; maxZ: number }
): SurfaceMaterial {
  if (
    buildingBounds &&
    (x < buildingBounds.minX ||
      x > buildingBounds.maxX ||
      z < buildingBounds.minZ ||
      z > buildingBounds.maxZ)
  ) {
    return 'gravel';
  }

  // Check nearby shattered glass or wood barricade debris
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if ((b.kind === 'glass' || b.kind === 'barricade') && brokenIds.has(b.id)) {
      const cx = (b.minX + b.maxX) / 2;
      const cz = (b.minZ + b.maxZ) / 2;
      if (Math.hypot(x - cx, z - cz) <= 1.65 && Math.abs(y - b.minY) <= 1.4) {
        return 'glass_debris';
      }
    }
    if (b.kind === 'soft_floor' || b.kind === 'hatch') {
      if (
        !brokenIds.has(b.id) &&
        x >= b.minX &&
        x <= b.maxX &&
        z >= b.minZ &&
        z <= b.maxZ &&
        Math.abs(y - b.maxY) <= 0.45
      ) {
        return 'wood';
      }
    }
  }

  if (y >= 2.2) {
    if (mapId === 'foundry') return 'metal';
    if (mapId === 'annex' || mapId === 'estate') return 'wood';
  }
  if (mapId === 'estate' && y < 2.2) return 'wood';
  return 'concrete';
}

export interface AudioOcclusionResult {
  occluded: boolean;
  attenuationDb: number;
  lowpassHz: number;
}

/**
 * Computes acoustic occlusion between a sound source and listener.
 * - Unobstructed or passing through an open breach/bullet hole: -1 dB, 18 kHz
 * - Blocked by intact soft drywall/barricade/floor: -8 dB, 1.8 kHz LPF
 * - Blocked by solid concrete/reinforced steel: -14 dB, 950 Hz LPF
 */
export function computeAudioOcclusion(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  boxes: readonly ArenaBox[],
  brokenIds: ReadonlySet<string>,
  destructibles: ReadonlyMap<string, DestructibleState>
): AudioOcclusionResult {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.2) {
    return { occluded: false, attenuationDb: 0, lowpassHz: 18000 };
  }

  const res = raycastWithDestruction(
    ax,
    ay,
    az,
    dx / dist,
    dy / dist,
    dz / dist,
    Math.max(0.05, dist - 0.12),
    boxes,
    brokenIds,
    destructibles
  );

  if (res.hits.length === 0) {
    return { occluded: false, attenuationDb: -1, lowpassHz: 18000 };
  }

  const hasHardBlocker = res.hits.some(
    (h) => h.reinforced || !isSoftDestructibleKind(h.box.kind)
  );
  if (hasHardBlocker) {
    return { occluded: true, attenuationDb: -14, lowpassHz: 950 };
  }

  return { occluded: true, attenuationDb: -8, lowpassHz: 1800 };
}
