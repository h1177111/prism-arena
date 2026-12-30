import { PLAYER_HEIGHT, raycastArenaWalls, type ArenaBox } from './arena.ts';
import type { MapId, PlayerState, TeamId } from './types.ts';

export interface SecurityCameraSpec {
  id: string;
  label: string;
  floor: string;
  x: number;
  y: number;
  z: number;
  baseYaw: number;
  basePitch: number;
}

/** Curated compound ceiling CCTV camera mounts across all 4 maps (4 feeds per compound). */
export const MAP_SECURITY_CAMERAS: Record<MapId, readonly SecurityCameraSpec[]> = {
  annex: [
    { id: 'cam_annex_1', label: 'CAM 01 · 1F ARCHIVE HALL', floor: '1F', x: -5.8, y: 2.95, z: -7.5, baseYaw: 2.35, basePitch: -0.26 },
    { id: 'cam_annex_2', label: 'CAM 02 · 1F CENTRAL CORRIDOR', floor: '1F', x: 6.0, y: 2.95, z: 8.5, baseYaw: -0.78, basePitch: -0.26 },
    { id: 'cam_annex_3', label: 'CAM 03 · 2F EXECUTIVE LOUNGE', floor: '2F', x: -7.0, y: 7.15, z: 6.5, baseYaw: 0.75, basePitch: -0.28 },
    { id: 'cam_annex_4', label: 'CAM 04 · EXTERIOR DRIVEWAY', floor: 'EXT', x: 0.0, y: 5.8, z: -20.5, baseYaw: Math.PI, basePitch: -0.28 },
  ],
  foundry: [
    { id: 'cam_foundry_1', label: 'CAM 01 · 1F SMELTER FLOOR', floor: '1F', x: -9.5, y: 2.95, z: -9.0, baseYaw: 2.35, basePitch: -0.26 },
    { id: 'cam_foundry_2', label: 'CAM 02 · 1F CONTROL BAY', floor: '1F', x: 9.5, y: 2.95, z: 9.0, baseYaw: -0.75, basePitch: -0.26 },
    { id: 'cam_foundry_3', label: 'CAM 03 · 2F CATWALK GANTRY', floor: '2F', x: 0.0, y: 7.15, z: -6.5, baseYaw: Math.PI, basePitch: -0.32 },
    { id: 'cam_foundry_4', label: 'CAM 04 · EXTERIOR LOADING YARD', floor: 'EXT', x: 0.0, y: 6.0, z: 20.5, baseYaw: 0, basePitch: -0.28 },
  ],
  estate: [
    { id: 'cam_estate_1', label: 'CAM 01 · 1F GRAND FOYER', floor: '1F', x: -8.0, y: 2.95, z: -7.5, baseYaw: 2.35, basePitch: -0.26 },
    { id: 'cam_estate_2', label: 'CAM 02 · 1F DINING & STAIRS', floor: '1F', x: 8.5, y: 2.95, z: 7.5, baseYaw: -0.78, basePitch: -0.26 },
    { id: 'cam_estate_3', label: 'CAM 03 · 2F MASTER GALLERY', floor: '2F', x: -6.5, y: 7.15, z: 6.0, baseYaw: 0.72, basePitch: -0.28 },
    { id: 'cam_estate_4', label: 'CAM 04 · FRONT COURTYARD', floor: 'EXT', x: 0.0, y: 5.9, z: -20.5, baseYaw: Math.PI, basePitch: -0.28 },
  ],
  labyrinth: [
    { id: 'cam_lab_1', label: 'CAM 01 · NORTH JUNCTION', floor: '1F', x: -9.0, y: 3.15, z: -9.0, baseYaw: 2.35, basePitch: -0.32 },
    { id: 'cam_lab_2', label: 'CAM 02 · SOUTH JUNCTION', floor: '1F', x: 9.0, y: 3.15, z: 9.0, baseYaw: -0.78, basePitch: -0.32 },
    { id: 'cam_lab_3', label: 'CAM 03 · CENTER CORE', floor: '1F', x: -8.5, y: 3.15, z: 8.5, baseYaw: 0.78, basePitch: -0.32 },
    { id: 'cam_lab_4', label: 'CAM 04 · EAST CORRIDOR', floor: '1F', x: 8.5, y: 3.15, z: -8.5, baseYaw: -2.35, basePitch: -0.32 },
  ],
  harbor: [
    { id: 'cam_harbor_1', label: 'CAM 01 · 1F CARGO VAULT', floor: '1F', x: -14.0, y: 2.95, z: -13.0, baseYaw: -2.35, basePitch: -0.26 },
    { id: 'cam_harbor_2', label: 'CAM 02 · 1F CENTRAL SLIP', floor: '1F', x: 11.5, y: 2.95, z: 6.5, baseYaw: 0.78, basePitch: -0.26 },
    { id: 'cam_harbor_3', label: 'CAM 03 · 2F TELEMETRY BRIDGE', floor: '2F', x: -5.5, y: 6.85, z: -14.0, baseYaw: -2.4, basePitch: -0.28 },
    { id: 'cam_harbor_4', label: 'CAM 04 · EXTERIOR PIER APRON', floor: 'EXT', x: 0.0, y: 5.8, z: -19.8, baseYaw: Math.PI, basePitch: -0.28 },
  ],
  observatory: [
    { id: 'cam_obs_1', label: 'CAM 01 · 1F CRYO LAB', floor: '1F', x: -4.5, y: 2.95, z: -14.0, baseYaw: -2.35, basePitch: -0.26 },
    { id: 'cam_obs_2', label: 'CAM 02 · 1F CENTRAL HEARTH', floor: '1F', x: 5.0, y: 2.95, z: 6.5, baseYaw: 0.78, basePitch: -0.26 },
    { id: 'cam_obs_3', label: 'CAM 03 · 2F DOME DECK', floor: '2F', x: 5.0, y: 6.85, z: -14.0, baseYaw: 2.4, basePitch: -0.28 },
    { id: 'cam_obs_4', label: 'CAM 04 · EXTERIOR SUMMIT', floor: 'EXT', x: 0.0, y: 5.8, z: -19.8, baseYaw: Math.PI, basePitch: -0.28 },
  ],
};

export function getMapSecurityCameras(mapId: MapId): readonly SecurityCameraSpec[] {
  return MAP_SECURITY_CAMERAS[mapId] ?? MAP_SECURITY_CAMERAS.annex;
}

/**
 * Finds opposing players within the active Recon Drone or Security Camera field of view
 * with verified unobstructed line-of-sight (`raycastArenaWalls`).
 */
export function findVisibleCameraTargets(
  camX: number,
  camY: number,
  camZ: number,
  camYaw: number,
  camPitch: number,
  viewerTeam: TeamId,
  players: readonly PlayerState[],
  boxes: ArenaBox[],
  brokenIds: ReadonlySet<string>,
  nowEpoch: number,
  maxRange = 36
): PlayerState[] {
  const cosP = Math.cos(camPitch);
  const fwdX = -Math.sin(camYaw) * cosP;
  const fwdY = Math.sin(camPitch);
  const fwdZ = -Math.cos(camYaw) * cosP;

  const spotted: PlayerState[] = [];

  for (const p of players) {
    if (p.team === viewerTeam) continue;
    if (p.eliminated || p.deadUntil > nowEpoch) continue;
    if (p.cloakUntil > nowEpoch) continue;

    const targetY = p.y + (p.prone ? 0.35 : p.crouching ? 0.85 : PLAYER_HEIGHT * 0.62);
    const dx = p.x - camX;
    const dy = targetY - camY;
    const dz = p.z - camZ;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.35 || dist > maxRange) continue;

    const dirX = dx / dist;
    const dirY = dy / dist;
    const dirZ = dz / dist;
    const dot = dirX * fwdX + dirY * fwdY + dirZ * fwdZ;
    // ~96 deg cone (cos(48 deg) ~= 0.67)
    if (dot < 0.64) continue;

    const checkDist = Math.max(0.1, dist - 0.18);
    const hitDist = raycastArenaWalls(camX, camY, camZ, dirX, dirY, dirZ, checkDist, boxes, brokenIds);
    if (hitDist >= checkDist - 0.01) {
      spotted.push(p);
    }
  }

  return spotted;
}
