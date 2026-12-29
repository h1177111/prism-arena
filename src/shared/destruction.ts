import type { ArenaBox } from './maps.ts';
import type { DestructibleState, HoleShape, WallHole } from './types.ts';

export const SOFT_PENETRATION_DAMAGE_MULT = 0.65;
export const MAX_SOFT_PENETRATION_LAYERS = 2;
export const MAX_HOLES_PER_SURFACE = 32;

export interface SurfaceFrame {
  axisU: 'x' | 'z';
  axisV: 'y' | 'z';
  originU: number;
  originV: number;
  spanU: number;
  spanV: number;
  isHorizontal: boolean;
}

export interface HoleSpec {
  radiusU: number;
  radiusV: number;
  breaksStuds: boolean;
  isRect: boolean;
}

export function createHoleSpec(shape: HoleShape): HoleSpec {
  switch (shape) {
    case 'bullet':
      return { radiusU: 0.07, radiusV: 0.07, breaksStuds: false, isRect: false };
    case 'melee':
      return { radiusU: 0.24, radiusV: 0.24, breaksStuds: false, isRect: true };
    case 'shotgun':
      return { radiusU: 0.4, radiusV: 0.4, breaksStuds: true, isRect: false };
    case 'impact':
      return { radiusU: 0.85, radiusV: 0.85, breaksStuds: true, isRect: false };
    case 'breach':
      return { radiusU: 0.74, radiusV: 1.15, breaksStuds: true, isRect: true };
    case 'hard_breach':
      return { radiusU: 0.95, radiusV: 1.15, breaksStuds: true, isRect: true };
  }
}

export function isSoftDestructibleKind(kind: ArenaBox['kind']): boolean {
  return (
    kind === 'soft_wall' ||
    kind === 'soft_floor' ||
    kind === 'hatch' ||
    kind === 'barricade'
  );
}

export function getSurfaceFrame(box: ArenaBox): SurfaceFrame {
  const isHorizontal = box.kind === 'soft_floor' || box.kind === 'hatch';
  if (isHorizontal) {
    return {
      axisU: 'x',
      axisV: 'z',
      originU: box.minX,
      originV: box.minZ,
      spanU: Math.max(0.1, box.maxX - box.minX),
      spanV: Math.max(0.1, box.maxZ - box.minZ),
      isHorizontal: true,
    };
  }
  const wx = box.maxX - box.minX;
  const wz = box.maxZ - box.minZ;
  if (wx >= wz) {
    return {
      axisU: 'x',
      axisV: 'y',
      originU: box.minX,
      originV: box.minY,
      spanU: Math.max(0.1, wx),
      spanV: Math.max(0.1, box.maxY - box.minY),
      isHorizontal: false,
    };
  }
  return {
    axisU: 'z',
    axisV: 'y',
    originU: box.minZ,
    originV: box.minY,
    spanU: Math.max(0.1, wz),
    spanV: Math.max(0.1, box.maxY - box.minY),
    isHorizontal: false,
  };
}

export function worldPointToSurfaceUV(
  box: ArenaBox,
  x: number,
  y: number,
  z: number
): { u: number; v: number } {
  const frame = getSurfaceFrame(box);
  const rawU = frame.axisU === 'x' ? x - frame.originU : z - frame.originU;
  const rawV = frame.axisV === 'y' ? y - frame.originV : z - frame.originV;
  return {
    u: Math.max(0, Math.min(frame.spanU, rawU)),
    v: Math.max(0, Math.min(frame.spanV, rawV)),
  };
}

export function isUVInsideHole(u: number, v: number, hole: WallHole): boolean {
  const du = (u - hole.u) / Math.max(0.01, hole.radiusU);
  const dv = (v - hole.v) / Math.max(0.01, hole.radiusV);
  const spec = createHoleSpec(hole.shape);
  if (spec.isRect) {
    return Math.abs(du) <= 1 && Math.abs(dv) <= 1;
  }
  return du * du + dv * dv <= 1;
}

export function isPointInsideHoles(
  box: ArenaBox,
  x: number,
  y: number,
  z: number,
  holes: readonly WallHole[] | undefined
): boolean {
  if (!holes || holes.length === 0) return false;
  const { u, v } = worldPointToSurfaceUV(box, x, y, z);
  for (let i = 0; i < holes.length; i++) {
    if (isUVInsideHole(u, v, holes[i])) return true;
  }
  return false;
}

export function addHoleToSurface(
  existing: WallHole[] | undefined,
  u: number,
  v: number,
  shape: HoleShape,
  nextId: string,
  maxHoles = MAX_HOLES_PER_SURFACE
): WallHole[] {
  const list = existing ? [...existing] : [];
  const spec = createHoleSpec(shape);

  // Coalesce near-duplicate tiny bullet punctures to keep snapshots compact
  if (shape === 'bullet') {
    for (const h of list) {
      if (Math.hypot(h.u - u, h.v - v) <= 0.045) {
        return list;
      }
    }
  }

  const newHole: WallHole = {
    id: nextId,
    u: Number(u.toFixed(2)),
    v: Number(v.toFixed(2)),
    radiusU: spec.radiusU,
    radiusV: spec.radiusV,
    shape,
  };
  list.push(newHole);

  while (list.length > maxHoles) {
    const bulletIdx = list.findIndex((h) => h.shape === 'bullet');
    if (bulletIdx >= 0) list.splice(bulletIdx, 1);
    else list.shift();
  }
  return list;
}

export function computeOpenAreaRatio(box: ArenaBox, holes: readonly WallHole[] | undefined): number {
  if (!holes || holes.length === 0) return 0;
  const frame = getSurfaceFrame(box);
  const cols = 8;
  const rows = 8;
  let open = 0;
  for (let r = 0; r < rows; r++) {
    const v = ((r + 0.5) / rows) * frame.spanV;
    for (let c = 0; c < cols; c++) {
      const u = ((c + 0.5) / cols) * frame.spanU;
      for (let i = 0; i < holes.length; i++) {
        if (isUVInsideHole(u, v, holes[i])) {
          open += 1;
          break;
        }
      }
    }
  }
  return open / (cols * rows);
}

/**
 * Checks whether a player/bot capsule can pass through carved rotation holes in a vertical
 * soft_wall or barricade (e.g. impact hole, breach archway, hard breach, or multi-shell shotgun opening).
 */
export function canPassThroughHoles(
  box: ArenaBox,
  px: number,
  py: number,
  pz: number,
  stanceHeight: number,
  holes: readonly WallHole[] | undefined
): boolean {
  if (!holes || holes.length === 0) return false;
  if (box.kind !== 'soft_wall' && box.kind !== 'barricade') return false;

  const frame = getSurfaceFrame(box);
  const uCenter = frame.axisU === 'x' ? px - frame.originU : pz - frame.originU;
  const vFoot = py - frame.originV;
  const vMid = vFoot + Math.min(stanceHeight * 0.52, 0.72);
  const vHead = vFoot + Math.min(stanceHeight * 0.82, 1.15);

  // Sample 3 horizontal x 2 vertical points across player shoulder width (0.68m)
  const uOffsets = [-0.32, 0, 0.32];
  const vSamples = [vMid, vHead];
  for (const du of uOffsets) {
    const su = uCenter + du;
    if (su < 0 || su > frame.spanU) return false;
    for (const sv of vSamples) {
      let covered = false;
      for (let i = 0; i < holes.length; i++) {
        const h = holes[i];
        if (h.shape === 'bullet' || h.shape === 'melee') continue;
        if (isUVInsideHole(su, sv, h)) {
          covered = true;
          break;
        }
      }
      if (!covered) return false;
    }
  }
  return true;
}

export interface DestructionRayHit {
  dist: number;
  exitDist: number;
  hitX: number;
  hitY: number;
  hitZ: number;
  box: ArenaBox;
  isPenetrable: boolean;
  reinforced: boolean;
}

function rayBoxEntryExit(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  box: ArenaBox,
  minT: number,
  maxT: number
): { entry: number; exit: number } | null {
  let tmin = minT;
  let tmax = maxT;

  const checkAxis = (o: number, d: number, bmin: number, bmax: number): boolean => {
    if (Math.abs(d) < 1e-8) {
      return o >= bmin && o <= bmax;
    }
    const inv = 1 / d;
    let t1 = (bmin - o) * inv;
    let t2 = (bmax - o) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    return tmin <= tmax;
  };

  if (!checkAxis(ox, dx, box.minX, box.maxX)) return null;
  if (!checkAxis(oy, dy, box.minY, box.maxY)) return null;
  if (!checkAxis(oz, dz, box.minZ, box.maxZ)) return null;
  if (tmin < minT || tmin > maxT) return null;
  return { entry: tmin, exit: Math.min(maxT, tmax) };
}

/**
 * Marches a ray through arena geometry respecting see-through WallHoles and soft penetration.
 * - Passes through existing holes with zero obstruction.
 * - Returns ordered hits up to the first solid/reinforced blocker (or MAX_SOFT_PENETRATION_LAYERS).
 */
export function raycastWithDestruction(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  boxes: readonly ArenaBox[],
  brokenIds: ReadonlySet<string>,
  destructibles: ReadonlyMap<string, DestructibleState>
): { hits: DestructionRayHit[]; stopDist: number } {
  const hits: DestructionRayHit[] = [];
  let cursorT = 0;
  let softLayers = 0;

  for (let step = 0; step < 12 && cursorT < maxDist; step++) {
    let bestBox: ArenaBox | null = null;
    let bestEntry = maxDist;
    let bestExit = maxDist;

    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (brokenIds.has(box.id)) continue;
      const res = rayBoxEntryExit(ox, oy, oz, dx, dy, dz, box, cursorT + 1e-4, bestEntry);
      if (res && res.entry < bestEntry) {
        bestEntry = res.entry;
        bestExit = res.exit;
        bestBox = box;
      }
    }

    if (!bestBox) {
      return { hits, stopDist: maxDist };
    }

    const hitX = ox + dx * bestEntry;
    const hitY = oy + dy * bestEntry;
    const hitZ = oz + dz * bestEntry;
    const st = destructibles.get(bestBox.id);

    // If hitting an unreinforced soft surface inside an ALREADY carved see-through hole, pass straight through!
    if (st && !st.reinforced && isPointInsideHoles(bestBox, hitX, hitY, hitZ, st.holes)) {
      cursorT = Math.max(bestEntry + 0.02, bestExit + 0.01);
      continue;
    }

    const isLightOrGlass = bestBox.kind === 'glass' || bestBox.kind === 'light_prop';
    const isSoft = isSoftDestructibleKind(bestBox.kind);
    const reinforced = Boolean(st?.reinforced);
    const isPenetrable = !reinforced && (isLightOrGlass || (isSoft && softLayers < MAX_SOFT_PENETRATION_LAYERS));

    hits.push({
      dist: bestEntry,
      exitDist: bestExit,
      hitX,
      hitY,
      hitZ,
      box: bestBox,
      isPenetrable,
      reinforced,
    });

    if (!isPenetrable) {
      return { hits, stopDist: bestEntry };
    }

    if (isSoft) softLayers += 1;
    cursorT = Math.max(bestEntry + 0.02, bestExit + 0.01);
  }

  return { hits, stopDist: maxDist };
}
