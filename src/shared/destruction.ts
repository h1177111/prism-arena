import { getBoxSpatialGrid, nextGridStamp } from './arena.ts';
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

const HOLE_SPECS: Readonly<Record<HoleShape, HoleSpec>> = {
  bullet: { radiusU: 0.07, radiusV: 0.07, breaksStuds: false, isRect: false },
  melee: { radiusU: 0.24, radiusV: 0.24, breaksStuds: false, isRect: true },
  shotgun: { radiusU: 0.4, radiusV: 0.4, breaksStuds: true, isRect: false },
  impact: { radiusU: 0.85, radiusV: 0.85, breaksStuds: true, isRect: false },
  breach: { radiusU: 0.74, radiusV: 1.15, breaksStuds: true, isRect: true },
  hard_breach: { radiusU: 0.95, radiusV: 1.15, breaksStuds: true, isRect: true },
};

export function createHoleSpec(shape: HoleShape): HoleSpec {
  return HOLE_SPECS[shape];
}

export function isSoftDestructibleKind(kind: ArenaBox['kind']): boolean {
  return (
    kind === 'soft_wall' ||
    kind === 'soft_floor' ||
    kind === 'hatch' ||
    kind === 'barricade'
  );
}

const surfaceFrameCache = new WeakMap<ArenaBox, SurfaceFrame>();

export function getSurfaceFrame(box: ArenaBox): SurfaceFrame {
  const cached = surfaceFrameCache.get(box);
  if (cached) return cached;

  let frame: SurfaceFrame;
  const isHorizontal = box.kind === 'soft_floor' || box.kind === 'hatch';
  if (isHorizontal) {
    frame = {
      axisU: 'x',
      axisV: 'z',
      originU: box.minX,
      originV: box.minZ,
      spanU: Math.max(0.1, box.maxX - box.minX),
      spanV: Math.max(0.1, box.maxZ - box.minZ),
      isHorizontal: true,
    };
  } else {
    const wx = box.maxX - box.minX;
    const wz = box.maxZ - box.minZ;
    if (wx >= wz) {
      frame = {
        axisU: 'x',
        axisV: 'y',
        originU: box.minX,
        originV: box.minY,
        spanU: Math.max(0.1, wx),
        spanV: Math.max(0.1, box.maxY - box.minY),
        isHorizontal: false,
      };
    } else {
      frame = {
        axisU: 'z',
        axisV: 'y',
        originU: box.minZ,
        originV: box.minY,
        spanU: Math.max(0.1, wz),
        spanV: Math.max(0.1, box.maxY - box.minY),
        isHorizontal: false,
      };
    }
  }
  surfaceFrameCache.set(box, frame);
  return frame;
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

const PASS_U_OFFSETS = [-0.32, 0, 0.32] as const;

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
  for (let uIdx = 0; uIdx < 3; uIdx++) {
    const su = uCenter + PASS_U_OFFSETS[uIdx];
    if (su < 0 || su > frame.spanU) return false;
    let coveredMid = false;
    let coveredHead = false;
    for (let i = 0; i < holes.length; i++) {
      const h = holes[i];
      if (h.shape === 'bullet' || h.shape === 'melee') continue;
      if (!coveredMid && isUVInsideHole(su, vMid, h)) coveredMid = true;
      if (!coveredHead && isUVInsideHole(su, vHead, h)) coveredHead = true;
      if (coveredMid && coveredHead) break;
    }
    if (!coveredMid || !coveredHead) return false;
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

let slabEntry = 0;
let slabExit = 0;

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
): boolean {
  let tmin = minT;
  let tmax = maxT;

  if (Math.abs(dx) < 1e-8) {
    if (ox < box.minX || ox > box.maxX) return false;
  } else {
    const inv = 1 / dx;
    let t1 = (box.minX - ox) * inv;
    let t2 = (box.maxX - ox) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }

  if (Math.abs(dy) < 1e-8) {
    if (oy < box.minY || oy > box.maxY) return false;
  } else {
    const inv = 1 / dy;
    let t1 = (box.minY - oy) * inv;
    let t2 = (box.maxY - oy) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }

  if (Math.abs(dz) < 1e-8) {
    if (oz < box.minZ || oz > box.maxZ) return false;
  } else {
    const inv = 1 / dz;
    let t1 = (box.minZ - oz) * inv;
    let t2 = (box.maxZ - oz) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }

  if (tmin < minT || tmin > maxT) return false;
  slabEntry = tmin;
  slabExit = tmax < maxT ? tmax : maxT;
  return true;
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
  const grid = getBoxSpatialGrid(boxes);
  const stepX = dx > 1e-8 ? 1 : dx < -1e-8 ? -1 : 0;
  const stepZ = dz > 1e-8 ? 1 : dz < -1e-8 ? -1 : 0;
  const invDx = stepX !== 0 ? 1 / dx : 0;
  const invDz = stepZ !== 0 ? 1 / dz : 0;
  const tDeltaX = grid && stepX !== 0 ? Math.abs(grid.cellSize * invDx) : Infinity;
  const tDeltaZ = grid && stepZ !== 0 ? Math.abs(grid.cellSize * invDz) : Infinity;

  for (let step = 0; step < 12 && cursorT < maxDist; step++) {
    let bestBox: ArenaBox | null = null;
    let bestEntry = maxDist;
    let bestExit = maxDist;
    const minT = cursorT + 1e-4;

    const sx = ox + dx * cursorT;
    const sz = oz + dz * cursorT;

    if (
      grid &&
      sx >= grid.minX &&
      sx < grid.maxX &&
      sz >= grid.minZ &&
      sz < grid.maxZ
    ) {
      const dim = grid.dim;
      const minX = grid.minX;
      const minZ = grid.minZ;
      const cellSize = grid.cellSize;
      const invCell = grid.invCellSize;
      const cells = grid.cells;
      const stamps = grid.stamps;
      const stamp = nextGridStamp(grid);

      let cx = Math.floor((sx - minX) * invCell);
      let cz = Math.floor((sz - minZ) * invCell);

      let tMaxX = stepX !== 0 ? (minX + (cx + (stepX > 0 ? 1 : 0)) * cellSize - sx) * invDx : Infinity;
      let tMaxZ = stepZ !== 0 ? (minZ + (cz + (stepZ > 0 ? 1 : 0)) * cellSize - sz) * invDz : Infinity;
      let cellEntryT = cursorT;

      while (cx >= 0 && cx < dim && cz >= 0 && cz < dim && cellEntryT <= bestEntry) {
        const cell = cells[cz * dim + cx];
        for (let k = 0; k < cell.length; k++) {
          const idx = cell[k];
          if (stamps[idx] === stamp) continue;
          stamps[idx] = stamp;
          const box = boxes[idx];
          if (brokenIds.has(box.id)) continue;
          if (rayBoxEntryExit(ox, oy, oz, dx, dy, dz, box, minT, bestEntry) && slabEntry < bestEntry) {
            bestEntry = slabEntry;
            bestExit = slabExit;
            bestBox = box;
          }
        }

        if (tMaxX < tMaxZ) {
          cellEntryT = cursorT + tMaxX;
          tMaxX += tDeltaX;
          cx += stepX;
        } else {
          if (tMaxZ === Infinity) break;
          cellEntryT = cursorT + tMaxZ;
          tMaxZ += tDeltaZ;
          cz += stepZ;
        }
      }
    } else {
      for (let i = 0; i < boxes.length; i++) {
        const box = boxes[i];
        if (brokenIds.has(box.id)) continue;
        if (rayBoxEntryExit(ox, oy, oz, dx, dy, dz, box, minT, bestEntry) && slabEntry < bestEntry) {
          bestEntry = slabEntry;
          bestExit = slabExit;
          bestBox = box;
        }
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
