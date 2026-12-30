import {
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  groundHeightAt,
  resolveHorizontalCollision,
  type ArenaBox,
  type ArenaRamp,
} from './arena.ts';

/** Grounded, weighty R6 Siege jump impulse (vs 7.8 in Classic Skirmish). */
export const TACTICAL_JUMP_VELOCITY = 6.25;
export const CLASSIC_JUMP_VELOCITY = 7.8;

export type TraversalAction = 'vault' | 'window_vault' | 'mantle';

export interface TraversalCandidate {
  action: TraversalAction;
  label: string;
  boxId: string;
  startX: number;
  startY: number;
  startZ: number;
  apexX: number;
  apexY: number;
  apexZ: number;
  endX: number;
  endY: number;
  endZ: number;
  durationMs: number;
}

export interface ActiveTraversal extends TraversalCandidate {
  startedAt: number;
}

export interface TraversalPoseSample {
  x: number;
  y: number;
  z: number;
  camPitchOffset: number;
  camRollOffset: number;
  camDipY: number;
  weaponTuck: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/**
 * C1-continuous smooth trapezoid ease: quadratic accel in [0, r], constant cruise in [r, 1-r],
 * quadratic decel in [1-r, 1]. Keeps peak velocity to 1/(1-r) (e.g. 1.18 vs 1.50 for smoothstep)
 * so vaults/mantles feel crisp and athletic with bounded per-50ms deltas.
 */
function easeTrapezoid(t: number, ramp = 0.15): number {
  const c = clamp(t, 0, 1);
  const r = clamp(ramp, 0.05, 0.45);
  const v = 1 / (1 - r);
  if (c < r) {
    return 0.5 * (v / r) * c * c;
  }
  if (c <= 1 - r) {
    return 0.5 * v * r + v * (c - r);
  }
  const rem = 1 - c;
  return 1 - 0.5 * (v / r) * rem * rem;
}

function isBoxDestructible(b: ArenaBox): boolean {
  return (
    b.kind === 'soft_wall' ||
    b.kind === 'glass' ||
    b.kind === 'barricade' ||
    b.kind === 'hatch'
  );
}

/** Checks if a standing cylinder of height `neededHeight` at `(x, footY, z)` intersects any solid obstacle. */
function hasClearanceAt(
  x: number,
  footY: number,
  z: number,
  neededHeight: number,
  boxes: ArenaBox[],
  brokenIds: ReadonlySet<string>,
  ignoreBoxId?: string
): boolean {
  const r = PLAYER_RADIUS * 0.88;
  for (const b of boxes) {
    if (b.id === ignoreBoxId) continue;
    if (isBoxDestructible(b) && brokenIds.has(b.id)) continue;
    if (footY + neededHeight <= b.minY + 0.06 || footY >= b.maxY - 0.06) continue;

    const minX = b.minX - r;
    const maxX = b.maxX + r;
    const minZ = b.minZ - r;
    const maxZ = b.maxZ + r;
    if (x > minX && x < maxX && z > minZ && z < maxZ) {
      return false;
    }
  }
  return true;
}

/** Closest point on box XZ footprint to `(px, pz)`. */
function closestPointOnBoxXZ(px: number, pz: number, b: ArenaBox): { cx: number; cz: number; dist: number } {
  const cx = clamp(px, b.minX, b.maxX);
  const cz = clamp(pz, b.minZ, b.maxZ);
  return { cx, cz, dist: Math.hypot(px - cx, pz - cz) };
}

/**
 * Context-sensitive R6 Siege vault / window-vault / ledge-mantle detector.
 * Evaluates broken windows, waist-to-chest cover boxes, and climbable ledges directly ahead
 * of the operator and validates headroom + landing safety.
 */
export function detectTraversalCandidate(
  px: number,
  py: number,
  pz: number,
  yaw: number,
  boxes: ArenaBox[],
  brokenIds: ReadonlySet<string>,
  ramps: ArenaRamp[] = [],
  grounded = true
): TraversalCandidate | null {
  const fwdX = -Math.sin(yaw);
  const fwdZ = -Math.cos(yaw);

  let bestScore = Infinity;
  let bestCandidate: TraversalCandidate | null = null;

  const consider = (score: number, candidate: TraversalCandidate) => {
    if (score < bestScore) {
      bestScore = score;
      bestCandidate = candidate;
    }
  };

  // 1. Broken Window Vaulting (clean climb-through on shattered glass / barricaded window frames)
  for (const b of boxes) {
    if ((b.kind !== 'glass' && b.kind !== 'barricade') || !brokenIds.has(b.id)) continue;

    const bx = (b.minX + b.maxX) * 0.5;
    const bz = (b.minZ + b.maxZ) * 0.5;
    const bw = b.maxX - b.minX;
    const bd = b.maxZ - b.minZ;
    const sillY = b.minY;
    const relSill = sillY - py;
    // Barricaded doorways sit at floor level (walkable); only vault raised window sills
    const minRelSill = b.kind === 'barricade' ? 0.25 : -0.25;
    if (relSill < minRelSill || relSill > 1.55) continue;

    const { cx, cz, dist } = closestPointOnBoxXZ(px, pz, b);
    if (dist > 1.55 || dist < 0.08) continue;

    // Must be generally facing the window opening
    const toX = bx - px;
    const toZ = bz - pz;
    const toLen = Math.hypot(toX, toZ);
    if (toLen < 0.05) continue;
    const dot = (toX * fwdX + toZ * fwdZ) / toLen;
    if (dot < 0.42) continue;

    // Determine window crossing normal (perpendicular to the thin axis of the window box)
    let crossX = 0;
    let crossZ = 0;
    let crossDepth = 0;
    if (bw >= bd) {
      crossZ = Math.sign(bz - pz) || Math.sign(fwdZ) || 1;
      crossDepth = bd;
    } else {
      crossX = Math.sign(bx - px) || Math.sign(fwdX) || 1;
      crossDepth = bw;
    }
    if (crossX * fwdX + crossZ * fwdZ < 0.25) continue;

    const apexX = bx;
    const apexZ = bz;
    const apexY = Math.max(py + 0.35, sillY + 0.14);

    const pushDist = crossDepth / 2 + PLAYER_RADIUS + 0.62;
    const rawEndX =
      crossX !== 0
        ? bx + crossX * pushDist
        : clamp(cx, b.minX + Math.min(0.35, bw * 0.4), b.maxX - Math.min(0.35, bw * 0.4));
    const rawEndZ =
      crossZ !== 0
        ? bz + crossZ * pushDist
        : clamp(cz, b.minZ + Math.min(0.35, bd * 0.4), b.maxZ - Math.min(0.35, bd * 0.4));

    const landingFloorY = groundHeightAt(rawEndX, rawEndZ, apexY + 0.45, boxes, ramps, brokenIds);
    if (apexY - landingFloorY > 4.2) continue;
    if (!hasClearanceAt(apexX, apexY, apexZ, 1.05, boxes, brokenIds, b.id)) continue;
    if (!hasClearanceAt(rawEndX, landingFloorY, rawEndZ, PLAYER_HEIGHT * 0.85, boxes, brokenIds, b.id)) {
      continue;
    }

    const winHorizDist = Math.hypot(rawEndX - px, rawEndZ - pz);
    const winRise = Math.max(0, apexY - py);
    const winDrop = Math.max(0, apexY - landingFloorY);
    const winDuration = Math.max(
      520,
      Math.round(winHorizDist * 240),
      Math.round(winRise * 320),
      Math.round(winDrop * 320)
    );

    consider(dist * 0.8, {
      action: 'window_vault',
      label: '[SPACE] VAULT WINDOW',
      boxId: b.id,
      startX: px,
      startY: py,
      startZ: pz,
      apexX,
      apexY,
      apexZ,
      endX: rawEndX,
      endY: landingFloorY,
      endZ: rawEndZ,
      durationMs: winDuration,
    });
  }

  // 2. Cover Vaulting & Ledge Mantling
  const maxMantleHeight = grounded ? 2.38 : 2.58;
  const maxVaultHeight = 1.68;

  for (const b of boxes) {
    if (isBoxDestructible(b) && brokenIds.has(b.id)) continue;
    if (b.kind === 'glass' || b.kind === 'soft_wall') continue;

    const bx = (b.minX + b.maxX) * 0.5;
    const bz = (b.minZ + b.maxZ) * 0.5;
    const bw = b.maxX - b.minX;
    const bd = b.maxZ - b.minZ;
    const topY = b.maxY;
    const relTop = topY - py;
    if (relTop < 0.44 || relTop > maxMantleHeight) continue;

    const { cx, cz, dist } = closestPointOnBoxXZ(px, pz, b);
    if (dist < 0.04 || dist > 1.38) continue;

    const toEdgeX = cx - px;
    const toEdgeZ = cz - pz;
    const edgeLen = Math.hypot(toEdgeX, toEdgeZ);
    if (edgeLen < 0.02) continue;
    const facingDot = (toEdgeX * fwdX + toEdgeZ * fwdZ) / edgeLen;
    if (facingDot < 0.5) continue;

    // Determine entry normal from the face we are closest to
    const dxEdge = cx - px;
    const dzEdge = cz - pz;
    let stepX = 0;
    let stepZ = 0;
    let axisSpan = 0;
    if (Math.abs(dxEdge) >= Math.abs(dzEdge)) {
      stepX = Math.sign(dxEdge) || Math.sign(fwdX) || 1;
      axisSpan = bw;
    } else {
      stepZ = Math.sign(dzEdge) || Math.sign(fwdZ) || 1;
      axisSpan = bd;
    }

    // Check Cover Vault first if it's a vaultable cover/barrier with moderate depth
    const canTryVault =
      relTop <= maxVaultHeight &&
      axisSpan <= 2.65 &&
      (b.kind === 'cover' || b.kind === 'wall' || b.kind === 'platform');

    if (canTryVault) {
      const vaultOverDist = axisSpan + PLAYER_RADIUS + 0.58;
      const farX = stepX !== 0 ? cx + stepX * vaultOverDist : cx + fwdX * 0.28;
      const farZ = stepZ !== 0 ? cz + stepZ * vaultOverDist : cz + fwdZ * 0.28;
      const resolvedFar = resolveHorizontalCollision(farX, topY, farZ, PLAYER_RADIUS, boxes, brokenIds);
      const farClearedBox =
        Math.abs(resolvedFar.x - bx) > bw / 2 + PLAYER_RADIUS * 0.4 ||
        Math.abs(resolvedFar.z - bz) > bd / 2 + PLAYER_RADIUS * 0.4;

      if (farClearedBox) {
        const apexX = stepX !== 0 ? bx : cx;
        const apexZ = stepZ !== 0 ? bz : cz;
        const apexY = topY + 0.12;
        const landY = groundHeightAt(resolvedFar.x, resolvedFar.z, apexY + 0.3, boxes, ramps, brokenIds);
        const dropHeight = apexY - landY;

        if (
          dropHeight >= -0.2 &&
          dropHeight <= 3.8 &&
          hasClearanceAt(px, apexY, pz, PLAYER_HEIGHT, boxes, brokenIds, b.id) &&
          hasClearanceAt(apexX, apexY, apexZ, PLAYER_HEIGHT, boxes, brokenIds, b.id) &&
          hasClearanceAt(resolvedFar.x, landY, resolvedFar.z, PLAYER_HEIGHT, boxes, brokenIds, b.id)
        ) {
          const vaultHorizDist = Math.hypot(resolvedFar.x - px, resolvedFar.z - pz);
          const riseH = Math.max(0, apexY - py);
          const dropH = Math.max(0, apexY - landY);
          const vaultDuration = Math.max(
            650,
            Math.round(riseH * 490),
            Math.round(dropH * 510),
            Math.round(vaultHorizDist * 305)
          );
          const vaultScore = dist + (b.kind === 'cover' ? -0.15 : 0.15);
          consider(vaultScore, {
            action: 'vault',
            label: '[SPACE] VAULT',
            boxId: b.id,
            startX: px,
            startY: py,
            startZ: pz,
            apexX,
            apexY,
            apexZ,
            endX: resolvedFar.x,
            endY: landY,
            endZ: resolvedFar.z,
            durationMs: vaultDuration,
          });
          continue;
        }
      }
    }

    // Ledge Mantle onto top surface of platform, floor_slab, cover, or reachable wall
    if (bw >= 0.72 && bd >= 0.72) {
      const inset = Math.min(0.62, Math.min(bw, bd) * 0.44);
      const standX =
        stepX !== 0
          ? clamp(cx + stepX * inset, b.minX + 0.25, b.maxX - 0.25)
          : clamp(cx, b.minX + 0.25, b.maxX - 0.25);
      const standZ =
        stepZ !== 0
          ? clamp(cz + stepZ * inset, b.minZ + 0.25, b.maxZ - 0.25)
          : clamp(cz, b.minZ + 0.25, b.maxZ - 0.25);

      if (
        hasClearanceAt(px, topY + 0.08, pz, PLAYER_HEIGHT + 0.14, boxes, brokenIds, b.id) &&
        hasClearanceAt(standX, topY + 0.08, standZ, PLAYER_HEIGHT + 0.14, boxes, brokenIds, b.id)
      ) {
        const apexX = (cx + standX) * 0.5;
        const apexZ = (cz + standZ) * 0.5;
        const apexY = topY + 0.08;
        const mantleHorizDist = Math.hypot(standX - px, standZ - pz);
        const riseH = Math.max(0, apexY - py);
        const mantleDuration = Math.max(
          580,
          Math.round(riseH * 275),
          Math.round(mantleHorizDist * 275)
        );

        consider(dist + 0.08, {
          action: 'mantle',
          label: '[SPACE] MANTLE',
          boxId: b.id,
          startX: px,
          startY: py,
          startZ: pz,
          apexX,
          apexY,
          apexZ,
          endX: standX,
          endY: topY,
          endZ: standZ,
          durationMs: mantleDuration,
        });
      }
    }
  }

  return bestCandidate;
}

/**
 * Evaluates smooth Siege traversal motion and first-person camera/viewmodel feel
 * for vaulting over cover/windows (3-phase clear-top trajectory) or mantling onto ledges.
 */
export function sampleTraversalPose(
  candidate: TraversalCandidate,
  progress01: number
): TraversalPoseSample {
  const t = clamp(progress01, 0, 1);

  if (candidate.action === 'mantle') {
    // Server-lag-safe vertical-first mantle trajectory:
    // Phase 1 [0, 0.58]: Hold (x, z) strictly at (startX, startZ) while lifting y smoothly
    //   to apexY over [0, 0.49], holding y = apexY > box.maxY for >= 52ms BEFORE entering the ledge.
    // Phase 2 (0.58, 1.0]: Glide horizontally from start through apex to end while settling
    //   y from apexY down to endY (keeping y >= endY = topY throughout).
    let x: number;
    let y: number;
    let z: number;
    if (t <= 0.58) {
      const uY = easeTrapezoid(t / 0.49, 0.15);
      x = candidate.startX;
      z = candidate.startZ;
      y = candidate.startY + (candidate.apexY - candidate.startY) * uY;
    } else {
      const u = easeTrapezoid((t - 0.58) / 0.42, 0.15);
      const inv = 1 - u;
      x = inv * inv * candidate.startX + 2 * inv * u * candidate.apexX + u * u * candidate.endX;
      z = inv * inv * candidate.startZ + 2 * inv * u * candidate.apexZ + u * u * candidate.endZ;
      y = candidate.apexY + (candidate.endY - candidate.apexY) * u;
    }

    const pullBell = Math.sin(Math.min(1, t / 0.72) * Math.PI);
    const settlePulse = t > 0.75 ? Math.sin(((t - 0.75) / 0.25) * Math.PI) : 0;
    return {
      x,
      y,
      z,
      camPitchOffset: -0.075 * pullBell + 0.02 * settlePulse,
      camRollOffset: Math.sin(t * Math.PI * 2) * 0.055 * (1 - t * 0.35),
      camDipY: -0.06 * pullBell - 0.045 * settlePulse,
      weaponTuck: Math.sin(t * Math.PI) * 0.92,
    };
  }

  if (candidate.action === 'window_vault') {
    // Broken window pane is already open (no solid box to vertically clear first):
    // glide (x, z) smoothly across the full [0, 1] duration so per-50ms horizontal step
    // stays well below server maxStep, while y arcs smoothly startY -> apexY -> endY.
    const u = easeTrapezoid(t, 0.15);
    const inv = 1 - u;
    const x = inv * inv * candidate.startX + 2 * inv * u * candidate.apexX + u * u * candidate.endX;
    const z = inv * inv * candidate.startZ + 2 * inv * u * candidate.apexZ + u * u * candidate.endZ;
    let y: number;
    if (t <= 0.5) {
      const uY = easeTrapezoid(t / 0.5, 0.15);
      y = candidate.startY + (candidate.apexY - candidate.startY) * uY;
    } else {
      const uY = easeTrapezoid((t - 0.5) / 0.5, 0.15);
      y = candidate.apexY + (candidate.endY - candidate.apexY) * uY;
    }

    const vaultArc = Math.sin(t * Math.PI);
    const landBounce = t > 0.78 ? Math.sin(((t - 0.78) / 0.22) * Math.PI) : 0;
    return {
      x,
      y,
      z,
      camPitchOffset: -0.055 * vaultArc,
      camRollOffset: 0.095 * vaultArc,
      camDipY: -0.04 * vaultArc - 0.06 * landBounce,
      weaponTuck: Math.sin(t * Math.PI) * 0.85,
    };
  }

  // Smooth 3-phase Siege vault trajectory (safe against 1-tick server Y lag):
  // Phase 1 [0, 0.35]: Hold (x, z) strictly at (startX, startZ) while y rises to apexY over [0, 0.27],
  //   giving a >= 52ms hold at y = apexY before any horizontal motion enters the cover footprint.
  // Phase 2 (0.35, 0.74]: Hold y = apexY while gliding (x, z) from start through apex to end.
  // Phase 3 (0.74, 1.0]: Hold (x, z) strictly at (endX, endZ) while descending from apexY to endY.
  let x: number;
  let y: number;
  let z: number;
  if (t <= 0.35) {
    const uY = easeTrapezoid(t / 0.27, 0.15);
    x = candidate.startX;
    z = candidate.startZ;
    y = candidate.startY + (candidate.apexY - candidate.startY) * uY;
  } else if (t <= 0.74) {
    const u = easeTrapezoid((t - 0.35) / 0.39, 0.15);
    const inv = 1 - u;
    x = inv * inv * candidate.startX + 2 * inv * u * candidate.apexX + u * u * candidate.endX;
    z = inv * inv * candidate.startZ + 2 * inv * u * candidate.apexZ + u * u * candidate.endZ;
    y = candidate.apexY;
  } else {
    const u = easeTrapezoid((t - 0.74) / 0.26, 0.15);
    x = candidate.endX;
    z = candidate.endZ;
    y = candidate.apexY + (candidate.endY - candidate.apexY) * u;
  }

  const vaultArc = Math.sin(t * Math.PI);
  const landBounce = t > 0.78 ? Math.sin(((t - 0.78) / 0.22) * Math.PI) : 0;
  return {
    x,
    y,
    z,
    camPitchOffset: -0.055 * vaultArc,
    camRollOffset: 0.095 * vaultArc,
    camDipY: -0.04 * vaultArc - 0.06 * landBounce,
    weaponTuck: Math.sin(t * Math.PI) * 0.85,
  };
}
