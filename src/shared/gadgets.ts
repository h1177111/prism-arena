import {
  hasLineOfSightWithHoles,
  raycastArenaWallsWithHit,
  type ArenaBox,
} from './arena.ts';
import type {
  DeployedGadgetState,
  DestructibleState,
  GadgetKind,
} from './types.ts';

export interface PlacementPreviewResult {
  valid: boolean;
  reason?: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  attachedBoxId?: string;
}

const WALL_ATTACH_KINDS = new Set<GadgetKind>([
  'shock_clamp',
  'trip_mine',
  'thermic_charge',
  'breach_charge',
]);

const DEFENDER_PICKUPABLE_KINDS = new Set<GadgetKind>([
  'disruptor_node',
  'arc_coil',
  'interceptor_pylon',
  'shock_clamp',
  'trip_mine',
  'holo_barricade',
  'barbed_wire',
  'deploy_shield',
  'cryo_valve',
]);

export function isDefenderPickupableGadget(kind: GadgetKind): boolean {
  return DEFENDER_PICKUPABLE_KINDS.has(kind);
}

export function hasGadgetLineOfSight(
  gx: number,
  gy: number,
  gz: number,
  tx: number,
  ty: number,
  tz: number,
  boxes: ArenaBox[],
  brokenIds: ReadonlySet<string>,
  destructibles: ReadonlyMap<string, DestructibleState>
): boolean {
  return hasLineOfSightWithHoles(gx, gy, gz, tx, ty, tz, boxes, brokenIds, destructibles);
}

export function isBoxElectrified(
  boxId: string,
  gadgets: readonly DeployedGadgetState[],
  now: number
): boolean {
  for (let i = 0; i < gadgets.length; i++) {
    const g = gadgets[i];
    if (
      g.kind === 'shock_clamp' &&
      g.hp > 0 &&
      g.expiresAt > now &&
      g.attachedBoxId === boxId
    ) {
      return true;
    }
  }
  return false;
}

export function evaluateGadgetPlacement(
  origin: [number, number, number],
  dir: [number, number, number],
  kind: GadgetKind,
  boxes: ArenaBox[],
  brokenIds: ReadonlySet<string>,
  destructibles: ReadonlyMap<string, DestructibleState>,
  maxRange = 3.6
): PlacementPreviewResult {
  const [ox, oy, oz] = origin;
  const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const dx = dir[0] / len;
  const dy = dir[1] / len;
  const dz = dir[2] / len;
  const yaw = Math.atan2(-dx, -dz);

  const hit = raycastArenaWallsWithHit(ox, oy, oz, dx, dy, dz, maxRange, boxes, brokenIds);
  let placeDist = hit.hitBox && hit.dist < maxRange - 0.05 ? hit.dist : -1;
  let attachedBoxId = hit.hitBox?.id;

  // Allow floor-plane placement (y = 0) for non-wall-only gadgets
  if (placeDist < 0 && !WALL_ATTACH_KINDS.has(kind) && dy < -0.1) {
    const floorT = -oy / dy;
    if (floorT > 0.2 && floorT <= maxRange) {
      placeDist = floorT;
      attachedBoxId = undefined;
    }
  }

  if (placeDist < 0) {
    return {
      valid: false,
      reason: 'Out of placement range',
      x: ox + dx * Math.min(2.2, maxRange),
      y: Math.max(0.05, oy + dy * Math.min(2.2, maxRange)),
      z: oz + dz * Math.min(2.2, maxRange),
      yaw,
    };
  }

  const px = ox + dx * Math.max(0.25, placeDist - 0.16);
  const py = Math.max(0.04, oy + dy * Math.max(0.25, placeDist - 0.16));
  const pz = oz + dz * Math.max(0.25, placeDist - 0.16);

  if (kind === 'shock_clamp') {
    const st = attachedBoxId ? destructibles.get(attachedBoxId) : undefined;
    if (!st || !st.reinforced || st.broken) {
      return {
        valid: false,
        reason: 'Requires reinforced steel wall or hatch',
        x: px,
        y: py,
        z: pz,
        yaw,
        attachedBoxId,
      };
    }
  }

  return {
    valid: true,
    x: px,
    y: py,
    z: pz,
    yaw,
    attachedBoxId,
  };
}
