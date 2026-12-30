import { groundHeightAt } from './arena.ts';
import type { ArenaBox, ArenaRamp, BuildingBounds, RappelAnchor } from './maps.ts';

export const RAPPEL_ATTACH_CHANNEL_MS = 850;
export const RAPPEL_CANCEL_RECOVERY_MS = 250;
export const RAPPEL_WALK_SPEED = 2.8;
export const RAPPEL_SPRINT_SPEED = 4.4;
export const RAPPEL_ADS_SPEED = 1.4;
export const RAPPEL_CORNER_WRAP_MS = 1000;
export const RAPPEL_CREST_OVER_MS = 700;
export const RAPPEL_INVERT_TRANSITION_MS = 600;
export const RAPPEL_WINDOW_ENTRY_MS = 950;
export const RAPPEL_GADGET_DEPLOY_MS = 1200;
export const RAPPEL_YAW_CONE_RAD = (85 * Math.PI) / 180;
export const RAPPEL_PITCH_CONE_RAD = (75 * Math.PI) / 180;
export const RAPPEL_DEFAULT_HALF_SPAN = 4.8;

export interface RappelWallBasis {
  nx: number;
  nz: number;
  inX: number;
  inZ: number;
  rightX: number;
  rightZ: number;
  wallFacingYaw: number;
}

export function wrapAngleRad(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * C1-continuous smooth trapezoid ease for bounded per-50ms rappel transition deltas.
 */
function easeRappelTrapezoid(t: number, ramp = 0.18): number {
  const c = Math.max(0, Math.min(1, t));
  const r = Math.max(0.05, Math.min(0.45, ramp));
  const v = 1 / (1 - r);
  if (c < r) return 0.5 * (v / r) * c * c;
  if (c <= 1 - r) return 0.5 * v * r + v * (c - r);
  const rem = 1 - c;
  return 1 - 0.5 * (v / r) * rem * rem;
}

/**
 * Computes orthonormal exterior wall basis for a rappel anchor.
 * Outward normal = (nx, nz), inward wall-facing = (-nx, -nz),
 * screen-right when facing wall upright = (nz, -nx).
 */
export function getRappelWallBasis(anchor: RappelAnchor): RappelWallBasis {
  const len = Math.hypot(anchor.normalX, anchor.normalZ) || 1;
  const nx = anchor.normalX / len;
  const nz = anchor.normalZ / len;
  const inX = -nx;
  const inZ = -nz;
  const rightX = nz;
  const rightZ = -nx;
  const wallFacingYaw = Math.atan2(-inX, -inZ);
  return { nx, nz, inX, inZ, rightX, rightZ, wallFacingYaw };
}

/**
 * Returns the continuous lateral offset bounds [minOffset, maxOffset] along wallRight
 * relative to (anchor.x, anchor.z). Uses buildingBounds when present so operators can
 * traverse across the entire exterior facade up to its corners.
 */
export function getRappelFacadeSpan(
  anchor: RappelAnchor,
  buildingBounds?: BuildingBounds
): { minOffset: number; maxOffset: number } {
  if (!buildingBounds) {
    return { minOffset: -RAPPEL_DEFAULT_HALF_SPAN, maxOffset: RAPPEL_DEFAULT_HALF_SPAN };
  }
  const basis = getRappelWallBasis(anchor);
  const cornerMargin = 0.85;
  if (Math.abs(basis.nx) >= Math.abs(basis.nz)) {
    // West or East wall -> runs along Z
    const minZ = buildingBounds.minZ + cornerMargin;
    const maxZ = buildingBounds.maxZ - cornerMargin;
    const offA = (minZ - anchor.z) * basis.rightZ;
    const offB = (maxZ - anchor.z) * basis.rightZ;
    return { minOffset: Math.min(offA, offB), maxOffset: Math.max(offA, offB) };
  }
  // North or South wall -> runs along X
  const minX = buildingBounds.minX + cornerMargin;
  const maxX = buildingBounds.maxX - cornerMargin;
  const offA = (minX - anchor.x) * basis.rightX;
  const offB = (maxX - anchor.x) * basis.rightX;
  return { minOffset: Math.min(offA, offB), maxOffset: Math.max(offA, offB) };
}

export interface RappelCandidate {
  anchor: RappelAnchor;
  mode: 'ground_up' | 'roof_drop';
  attachX: number;
  attachY: number;
  attachZ: number;
  prompt: string;
}

/**
 * Detects if the player is standing next to and facing a tagged climbable exterior wall
 * or rooftop drop-in edge.
 */
export function findRappelCandidate(
  px: number,
  py: number,
  pz: number,
  yaw: number,
  rappels: readonly RappelAnchor[],
  buildingBounds?: BuildingBounds,
  maxDist = 2.65
): RappelCandidate | null {
  const lookX = -Math.sin(yaw);
  const lookZ = -Math.cos(yaw);

  let best: RappelCandidate | null = null;
  let bestScore = Infinity;

  for (const anchor of rappels) {
    if (py < anchor.bottomY - 0.55 || py > anchor.topY + 1.15) continue;
    const basis = getRappelWallBasis(anchor);
    const span = getRappelFacadeSpan(anchor, buildingBounds);

    const relX = px - anchor.x;
    const relZ = pz - anchor.z;
    const lateral = relX * basis.rightX + relZ * basis.rightZ;
    const perp = relX * basis.nx + relZ * basis.nz;

    const onTop = py >= anchor.topY - 0.65;
    if (onTop) {
      const topRelX = px - anchor.topX;
      const topRelZ = pz - anchor.topZ;
      const topLateral = topRelX * basis.rightX + topRelZ * basis.rightZ;
      const clampedLat = Math.max(span.minOffset, Math.min(span.maxOffset, topLateral));
      const edgeX = anchor.topX + basis.rightX * clampedLat;
      const edgeZ = anchor.topZ + basis.rightZ * clampedLat;
      const distTop = Math.hypot(px - edgeX, pz - edgeZ);
      const facingOut = lookX * basis.nx + lookZ * basis.nz;
      if (distTop <= maxDist && facingOut >= 0.1) {
        if (distTop < bestScore) {
          bestScore = distTop;
          best = {
            anchor,
            mode: 'roof_drop',
            attachX: anchor.x + basis.rightX * clampedLat,
            attachY: Math.max(anchor.bottomY + 0.4, anchor.topY - 0.35),
            attachZ: anchor.z + basis.rightZ * clampedLat,
            prompt: 'HOLD [SPACE] TO RAPPEL',
          };
        }
      }
      continue;
    }

    // Ground / exterior facade attach: check proximity along continuous facade plane
    const clampedLat = Math.max(span.minOffset, Math.min(span.maxOffset, lateral));
    const wallX = anchor.x + basis.rightX * clampedLat;
    const wallZ = anchor.z + basis.rightZ * clampedLat;
    const distWall = Math.hypot(px - wallX, pz - wallZ);
    const facingWall = lookX * basis.inX + lookZ * basis.inZ;

    if (distWall <= maxDist && perp >= -1.1 && facingWall >= 0.25) {
      if (distWall < bestScore) {
        bestScore = distWall;
        best = {
          anchor,
          mode: 'ground_up',
          attachX: wallX,
          attachY: Math.max(anchor.bottomY, Math.min(anchor.topY - 0.2, py)),
          attachZ: wallZ,
          prompt: 'HOLD [SPACE] TO RAPPEL',
        };
      }
    }
  }

  return best;
}

/**
 * Early rappel-attach cancellation anti-exploit: grants 0.25s recovery and ZERO upward boost.
 */
export function resolveRappelAttachCancel(
  nowMs: number,
  currentVy: number
): { recoveryUntil: number; clampedVy: number; verticalBoost: number } {
  return {
    recoveryUntil: nowMs + RAPPEL_CANCEL_RECOVERY_MS,
    clampedVy: Math.min(0, currentVy),
    verticalBoost: 0,
  };
}

/**
 * Clamps mouse-look within a natural ±85° yaw / ±75° pitch cone facing the wall/windows.
 */
export function clampRappelLook(
  yaw: number,
  pitch: number,
  anchor: RappelAnchor
): { yaw: number; pitch: number } {
  const basis = getRappelWallBasis(anchor);
  const relYaw = wrapAngleRad(yaw - basis.wallFacingYaw);
  const clampedRelYaw = Math.max(-RAPPEL_YAW_CONE_RAD, Math.min(RAPPEL_YAW_CONE_RAD, relYaw));
  const clampedPitch = Math.max(-RAPPEL_PITCH_CONE_RAD, Math.min(RAPPEL_PITCH_CONE_RAD, pitch));
  return {
    yaw: wrapAngleRad(basis.wallFacingYaw + clampedRelYaw),
    pitch: clampedPitch,
  };
}

/**
 * Maps movement and mouse-look inputs so inverted rappel aligns cleanly to screen space
 * (mouse never fights the player, A/D move screen-left/right, W climbs up, S descends).
 */
export function mapRappelInputs(
  moveFwd: number,
  moveRight: number,
  mouseDx: number,
  mouseDy: number,
  inverted: boolean
): {
  climbInput: number;
  strafeInput: number;
  lookDx: number;
  lookDy: number;
} {
  return {
    climbInput: moveFwd,
    strafeInput: inverted ? -moveRight : moveRight,
    lookDx: inverted ? -mouseDx : mouseDx,
    lookDy: inverted ? -mouseDy : mouseDy,
  };
}

export interface RappelMovementStepResult {
  x: number;
  y: number;
  z: number;
  horizSpeed: number;
  vertSpeed: number;
  wallSprinting: boolean;
  hitCornerDir: -1 | 0 | 1;
  atTop: boolean;
  atBottom: boolean;
}

/**
 * Advances planar wall movement smoothly along the anchor's exterior facade without snapping back.
 */
export function stepRappelPlanarMovement(opts: {
  px: number;
  py: number;
  pz: number;
  anchor: RappelAnchor;
  buildingBounds?: BuildingBounds;
  moveFwd: number;
  moveRight: number;
  sprinting: boolean;
  ads: boolean;
  inverted: boolean;
  dt: number;
}): RappelMovementStepResult {
  const { px, py, pz, anchor, buildingBounds, moveFwd, moveRight, sprinting, ads, inverted, dt } = opts;
  const basis = getRappelWallBasis(anchor);
  const span = getRappelFacadeSpan(anchor, buildingBounds);
  const mapped = mapRappelInputs(moveFwd, moveRight, 0, 0, inverted);

  const hasInput = Math.abs(mapped.climbInput) > 0.05 || Math.abs(mapped.strafeInput) > 0.05;
  const wallSprinting = Boolean(sprinting && !ads && hasInput);
  const moveSpeed = ads
    ? RAPPEL_ADS_SPEED
    : wallSprinting
      ? RAPPEL_SPRINT_SPEED
      : RAPPEL_WALK_SPEED;

  const curLateral = (px - anchor.x) * basis.rightX + (pz - anchor.z) * basis.rightZ;
  const rawLateral = curLateral + mapped.strafeInput * moveSpeed * dt;

  let hitCornerDir: -1 | 0 | 1 = 0;
  let nextLateral = rawLateral;
  if (rawLateral > span.maxOffset) {
    nextLateral = span.maxOffset;
    if (mapped.strafeInput > 0.25) hitCornerDir = 1;
  } else if (rawLateral < span.minOffset) {
    nextLateral = span.minOffset;
    if (mapped.strafeInput < -0.25) hitCornerDir = -1;
  }

  const nextX = anchor.x + basis.rightX * nextLateral;
  const nextZ = anchor.z + basis.rightZ * nextLateral;
  const rawY = py + mapped.climbInput * moveSpeed * dt;
  const nextY = Math.max(anchor.bottomY, Math.min(anchor.topY, rawY));

  return {
    x: nextX,
    y: nextY,
    z: nextZ,
    horizSpeed: Math.abs(nextLateral - curLateral) / Math.max(0.001, dt),
    vertSpeed: Math.abs(nextY - py) / Math.max(0.001, dt),
    wallSprinting,
    hitCornerDir,
    atTop: rawY >= anchor.topY - 0.06 && mapped.climbInput > 0.2,
    atBottom: rawY <= anchor.bottomY + 0.05 && mapped.climbInput < -0.2,
  };
}

export interface CornerWrapTarget {
  targetAnchor: RappelAnchor;
  cornerX: number;
  cornerZ: number;
  endX: number;
  endZ: number;
  endYaw: number;
}

/**
 * Finds an adjacent 90° perpendicular exterior facade anchor when traversing into a building corner.
 */
export function findCornerWrapTarget(
  px: number,
  pz: number,
  activeAnchor: RappelAnchor,
  hitCornerDir: -1 | 1,
  rappels: readonly RappelAnchor[],
  buildingBounds?: BuildingBounds
): CornerWrapTarget | null {
  const curBasis = getRappelWallBasis(activeAnchor);
  const travelDirX = curBasis.rightX * hitCornerDir;
  const travelDirZ = curBasis.rightZ * hitCornerDir;

  let bestAnchor: RappelAnchor | null = null;
  let bestDist = Infinity;

  for (const cand of rappels) {
    if (cand.id === activeAnchor.id) continue;
    const candBasis = getRappelWallBasis(cand);
    // Must be perpendicular (~90° exterior corner) and face in the travel direction
    const normalDot = curBasis.nx * candBasis.nx + curBasis.nz * candBasis.nz;
    if (Math.abs(normalDot) > 0.25) continue;
    const alignTravel = candBasis.nx * travelDirX + candBasis.nz * travelDirZ;
    if (alignTravel < 0.5) continue;

    const d = Math.hypot(cand.x - px, cand.z - pz);
    if (d < bestDist && d <= 26) {
      bestDist = d;
      bestAnchor = cand;
    }
  }

  if (!bestAnchor) return null;

  const nextBasis = getRappelWallBasis(bestAnchor);
  const nextSpan = getRappelFacadeSpan(bestAnchor, buildingBounds);

  // Corner pivot sits 1.15m outside the building corner along both normals
  const cornerX =
    Math.abs(curBasis.nx) >= Math.abs(curBasis.nz)
      ? activeAnchor.x + nextBasis.nx * 0.65
      : bestAnchor.x + curBasis.nx * 0.65;
  const cornerZ =
    Math.abs(curBasis.nx) >= Math.abs(curBasis.nz)
      ? bestAnchor.z + curBasis.nz * 0.65
      : activeAnchor.z + nextBasis.nz * 0.65;

  // Land cleanly on the near edge of the perpendicular facade (never teleporting to center)
  const relCornerX = cornerX - bestAnchor.x;
  const relCornerZ = cornerZ - bestAnchor.z;
  const projLat = relCornerX * nextBasis.rightX + relCornerZ * nextBasis.rightZ;
  const clampedEndLat = Math.max(nextSpan.minOffset, Math.min(nextSpan.maxOffset, projLat));
  const endX = bestAnchor.x + nextBasis.rightX * clampedEndLat;
  const endZ = bestAnchor.z + nextBasis.rightZ * clampedEndLat;

  return {
    targetAnchor: bestAnchor,
    cornerX,
    cornerZ,
    endX,
    endZ,
    endYaw: nextBasis.wallFacingYaw,
  };
}

export function computeCornerWrapDurationMs(
  startX: number,
  startZ: number,
  cornerX: number,
  cornerZ: number,
  endX: number,
  endZ: number
): number {
  const leg1 = Math.hypot(cornerX - startX, cornerZ - startZ);
  const leg2 = Math.hypot(endX - cornerX, endZ - cornerZ);
  const maxLeg = Math.max(leg1, leg2);
  const totalDist = leg1 + leg2;
  return Math.max(
    RAPPEL_CORNER_WRAP_MS,
    Math.round(totalDist * 155),
    Math.round(maxLeg * 240)
  );
}

export interface AlignedRappelWindow {
  box: ArenaBox;
  intact: boolean;
  midX: number;
  midY: number;
  midZ: number;
  landX: number;
  landY: number;
  landZ: number;
}

/**
 * Finds an exterior window (barricade or glass) aligned with the rappelling operator for feet-first entry.
 */
export function findAlignedRappelWindow(
  px: number,
  py: number,
  pz: number,
  anchor: RappelAnchor,
  boxes: readonly ArenaBox[],
  brokenIds: ReadonlySet<string>,
  ramps: readonly ArenaRamp[] = []
): AlignedRappelWindow | null {
  const basis = getRappelWallBasis(anchor);
  let best: AlignedRappelWindow | null = null;
  let bestDist = 4.2;

  for (const box of boxes) {
    if (box.kind !== 'glass' && box.kind !== 'barricade') continue;
    const cx = (box.minX + box.maxX) / 2;
    const cy = (box.minY + box.maxY) / 2;
    const cz = (box.minZ + box.maxZ) / 2;

    // Must be in front of the operator (along inward normal) and vertically reachable
    const toWinX = cx - px;
    const toWinZ = cz - pz;
    const inDist = toWinX * basis.inX + toWinZ * basis.inZ;
    if (inDist < 0.2 || inDist > 4.2) continue;
    if (py + 1.4 < box.minY - 0.6 || py > box.maxY + 0.35) continue;

    // Check lateral alignment along window span
    const latDist = Math.abs(toWinX * basis.rightX + toWinZ * basis.rightZ);
    const winHalfWidth =
      Math.abs(basis.rightX) >= Math.abs(basis.rightZ)
        ? (box.maxX - box.minX) * 0.5
        : (box.maxZ - box.minZ) * 0.5;
    if (latDist > winHalfWidth + 0.85) continue;

    const d = Math.hypot(toWinX, cy - (py + 0.9), toWinZ);
    if (d < bestDist) {
      bestDist = d;
      const landX = cx + basis.inX * 1.45;
      const landZ = cz + basis.inZ * 1.45;
      const landY = groundHeightAt(
        landX,
        landZ,
        Math.max(py, box.minY + 0.2),
        boxes as ArenaBox[],
        ramps as ArenaRamp[],
        brokenIds
      );
      best = {
        box,
        intact: !brokenIds.has(box.id),
        midX: cx,
        midY: Math.max(box.minY + 0.15, landY + 0.25),
        midZ: cz,
        landX,
        landY,
        landZ,
      };
    }
  }

  return best;
}

export type RappelTransitionKind = 'corner_wrap' | 'crest_over' | 'window_entry';

export interface ActiveRappelTransition {
  kind: RappelTransitionKind;
  startedAt: number;
  durationMs: number;
  startX: number;
  startY: number;
  startZ: number;
  ctrlX: number;
  ctrlY: number;
  ctrlZ: number;
  endX: number;
  endY: number;
  endZ: number;
  startYaw: number;
  endYaw: number;
  anchorId: string;
  targetAnchorId?: string;
  windowId?: string;
  windowIntact?: boolean;
  impactFired?: boolean;
  rollDir?: number;
}

export interface RappelTransitionSample {
  x: number;
  y: number;
  z: number;
  yaw: number;
  camPitchOffset: number;
  camRollOffset: number;
  camDip: number;
  weaponTuck: number;
  progress: number;
  shouldTriggerImpact: boolean;
  done: boolean;
}

/**
 * Samples smooth continuous motion for corner wrap (1.0s+), rooftop crest-over (0.7s),
 * and feet-first window breach entry (0.95s).
 */
export function sampleRappelTransition(
  tr: ActiveRappelTransition,
  nowMs: number
): RappelTransitionSample {
  const rawT = Math.max(0, Math.min(1, (nowMs - tr.startedAt) / Math.max(1, tr.durationMs)));
  const s = easeRappelTrapezoid(rawT, 0.18);
  const done = rawT >= 1;

  if (tr.kind === 'corner_wrap') {
    const u = 1 - s;
    const x = u * u * tr.startX + 2 * u * s * tr.ctrlX + s * s * tr.endX;
    const y = tr.startY + (tr.endY - tr.startY) * s;
    const z = u * u * tr.startZ + 2 * u * s * tr.ctrlZ + s * s * tr.endZ;
    const yawDelta = wrapAngleRad(tr.endYaw - tr.startYaw);
    const yaw = wrapAngleRad(tr.startYaw + yawDelta * s);
    const arc = Math.sin(rawT * Math.PI);
    return {
      x,
      y,
      z,
      yaw,
      camPitchOffset: -arc * 0.04,
      camRollOffset: (tr.rollDir ?? 1) * arc * 0.085,
      camDip: arc * 0.04,
      weaponTuck: arc * 0.55,
      progress: rawT,
      shouldTriggerImpact: false,
      done,
    };
  }

  if (tr.kind === 'crest_over') {
    const u = 1 - s;
    const x = u * u * tr.startX + 2 * u * s * tr.ctrlX + s * s * tr.endX;
    const y = u * u * tr.startY + 2 * u * s * tr.ctrlY + s * s * tr.endY;
    const z = u * u * tr.startZ + 2 * u * s * tr.ctrlZ + s * s * tr.endZ;
    const arc = Math.sin(rawT * Math.PI);
    return {
      x,
      y,
      z,
      yaw: tr.startYaw,
      camPitchOffset: -arc * 0.14,
      camRollOffset: arc * 0.05,
      camDip: rawT > 0.78 ? Math.sin(((rawT - 0.78) / 0.22) * Math.PI) * 0.07 : 0,
      weaponTuck: rawT < 0.8 ? Math.sin((rawT / 0.8) * Math.PI) * 0.85 : 0,
      progress: rawT,
      shouldTriggerImpact: false,
      done,
    };
  }

  // Feet-first window breach / entry (0.95s):
  // Phase 1 (0..0.22): backward push-off along outward normal (ctrl point)
  // Phase 2 (0.22..0.82): wide smooth forward surge smashing straight through window center
  // Phase 3 (0.82..1.00): damped landing dip inside + weapon snaps straight to ready
  if (rawT < 0.22) {
    const p = easeRappelTrapezoid(rawT / 0.22, 0.16);
    return {
      x: tr.startX + (tr.ctrlX - tr.startX) * p,
      y: tr.startY + (tr.ctrlY - tr.startY) * p,
      z: tr.startZ + (tr.ctrlZ - tr.startZ) * p,
      yaw: tr.startYaw,
      camPitchOffset: 0.1 * p,
      camRollOffset: 0.04 * p,
      camDip: 0,
      weaponTuck: 0.75 * p,
      progress: rawT,
      shouldTriggerImpact: false,
      done: false,
    };
  }

  if (rawT < 0.82) {
    const p = easeRappelTrapezoid((rawT - 0.22) / 0.6, 0.18);
    const arc = Math.sin(p * Math.PI);
    const verticalDrop = Math.max(0, tr.ctrlY - tr.endY);
    const arcLift = Math.max(0.04, 0.2 - verticalDrop * 0.045);
    return {
      x: tr.ctrlX + (tr.endX - tr.ctrlX) * p,
      y: tr.ctrlY + (tr.endY - tr.ctrlY) * p + arc * arcLift,
      z: tr.ctrlZ + (tr.endZ - tr.ctrlZ) * p,
      yaw: tr.startYaw,
      camPitchOffset: 0.1 * (1 - p) - 0.09 * arc,
      camRollOffset: -0.06 * arc,
      camDip: 0,
      weaponTuck: 0.75 * (1 - p * 0.45),
      progress: rawT,
      shouldTriggerImpact: rawT >= 0.46 && !tr.impactFired,
      done: false,
    };
  }

  const p = smoothstep01((rawT - 0.82) / 0.18);
  const landDip = Math.sin(p * Math.PI) * 0.11;
  return {
    x: tr.endX,
    y: tr.endY,
    z: tr.endZ,
    yaw: tr.startYaw,
    camPitchOffset: -landDip * 0.6,
    camRollOffset: 0,
    camDip: landDip,
    weaponTuck: 0.4 * (1 - p),
    progress: rawT,
    shouldTriggerImpact: !tr.impactFired,
    done,
  };
}
