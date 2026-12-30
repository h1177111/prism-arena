import {
  ARENA_HALF_SIZE,
  BASE_MOVE_SPEED,
  computeAuthoritativeHeadPos,
  computeLeanCameraOffset,
  findOpenSteeringDirection,
  getEyeHeightForStance,
  getHitboxHeightForStance,
  getMapNavStep,
  groundHeightAt,
  resolveHorizontalCollision,
} from '../src/shared/arena.ts';
import {
  SOFT_PENETRATION_DAMAGE_MULT,
  addHoleToSurface,
  canPassThroughHoles,
  createHoleSpec,
  raycastWithDestruction,
  worldPointToSurfaceUV,
} from '../src/shared/destruction.ts';
import {
  hasGadgetLineOfSight,
  isBoxElectrified,
} from '../src/shared/gadgets.ts';
import {
  TACTICAL_WEAPON_PROFILES,
  computeEffectiveAdsMs,
  computeReloadDurationMs,
  getTacticalMaxAmmo,
  sampleWeaponRecoil,
} from '../src/shared/gunplay.ts';
import {
  DRONE_JUMP_COOLDOWN_MS,
  DRONE_MAX_HP,
  isDroneInsideVent,
  stepDronePhysics,
  type DroneState,
} from '../src/shared/intel.ts';
import {
  MAP_LIST,
  getMapDefinition,
  type ArenaBox,
  type MapDefinition,
  type RappelAnchor,
} from '../src/shared/maps.ts';
import {
  ArenaSimulation,
  TACTICAL_ACTION_MS,
  TACTICAL_DEFUSE_MS,
  TACTICAL_DETONATE_MS,
  TACTICAL_HOSTAGE_PICKUP_MS,
  TACTICAL_PLANT_MS,
  TACTICAL_PREP_MS,
  TACTICAL_REINFORCE_MS,
  TACTICAL_REVIVE_MS,
  TACTICAL_SECURE_ZONE_SEC,
} from '../src/shared/matchSimulation.ts';
import { getDefaultRulesForPlaylist } from '../src/shared/progression.ts';
import {
  RAPPEL_CORNER_WRAP_MS,
  RAPPEL_CREST_OVER_MS,
  RAPPEL_INVERT_TRANSITION_MS,
  RAPPEL_WALK_SPEED,
  RAPPEL_WINDOW_ENTRY_MS,
  findAlignedRappelWindow,
  findCornerWrapTarget,
  findRappelCandidate,
  getRappelFacadeSpan,
  getRappelWallBasis,
  mapRappelInputs,
  resolveRappelAttachCancel,
  sampleRappelTransition,
  smoothstep01,
  stepRappelPlanarMovement,
} from '../src/shared/rappel.ts';
import { findVisibleCameraTargets } from '../src/shared/siegeCameras.ts';
import {
  detectTraversalCandidate,
  sampleTraversalPose,
} from '../src/shared/traversal.ts';
import type {
  DestructibleState,
  MapId,
  PlayerState,
  RoundWinReason,
  ServerMessage,
  TacticalSide,
  WallHole,
} from '../src/shared/types.ts';
import {
  computeCombatantPose,
  computeRigHeadEyeWorldPos,
} from '../src/game/animations.ts';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface StuckHotspot {
  mapId: MapId;
  side: TacticalSide;
  x: number;
  y: number;
  z: number;
  ticks: number;
  botName: string;
}

interface MapTelemetryStats {
  mapId: MapId;
  rounds: number;
  attackerWins: number;
  defenderWins: number;
  reasons: Record<RoundWinReason, number>;
  plants: number;
  defuseAttempts: number;
  defuses: number;
  droneDiscoveries: number;
  totalReinforcements: number;
  wallsBreached: number;
  totalActionSec: number;
  selfBlastSuicides: number;
  friendlyFirePenalties: number;
  navigatingTicks: number;
  stuckTicks: number;
  simNanCount: number;
  simOobCount: number;
  simClipCount: number;
  clipSamples: string[];
  stuckHotspots: Map<string, StuckHotspot>;
}

interface MovementAuditResult {
  mapId: MapId;
  nanCount: number;
  oobClipCount: number;
  snapBackCount: number;
  maneuverFailures: number;
  rampsPassed: number;
  rampsTotal: number;
  vaultPassed: boolean;
  hatchPassed: boolean;
  breachHolePassed: boolean;
  ventsPassed: number;
  ventsTotal: number;
  rappelPassed: boolean;
  continuityPassed: boolean;
  defects: string[];
}

interface MechanicsCheckResult {
  name: string;
  pass: boolean;
  detail: string;
}

interface BotSample {
  x: number;
  y: number;
  z: number;
  speed: number;
}

// ---------------------------------------------------------------------------
// CLI Parsing
// ---------------------------------------------------------------------------

function parseArgs(): { rounds: number; maps: MapDefinition[] } {
  let rounds = 16;
  let singleMapId: string | null = null;

  for (const arg of process.argv.slice(2)) {
    const rm = /^--rounds=(\d+)$/.exec(arg);
    if (rm) {
      rounds = Math.max(2, Math.min(200, Number(rm[1])));
      continue;
    }
    const mm = /^--map=([a-z0-9_-]+)$/i.exec(arg);
    if (mm) {
      singleMapId = mm[1].toLowerCase();
    }
  }

  if (singleMapId) {
    const found = MAP_LIST.find((m) => m.id === singleMapId);
    if (!found) {
      console.error(
        `Unknown --map=${singleMapId}. Valid maps: ${MAP_LIST.map((m) => m.id).join(', ')}`
      );
      process.exit(1);
    }
    return { rounds, maps: [found] };
  }

  return { rounds, maps: MAP_LIST };
}

// ---------------------------------------------------------------------------
// Shared Geometry & Clipping Helpers
// ---------------------------------------------------------------------------

function findClippingBox(
  x: number,
  y: number,
  z: number,
  stanceH: number,
  boxes: readonly ArenaBox[],
  brokenIds: ReadonlySet<string>,
  holesByBox: ReadonlyMap<string, readonly WallHole[]>
): ArenaBox | null {
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (brokenIds.has(b.id)) continue;
    if (b.kind === 'light_prop') continue;
    if (y + stanceH <= b.minY + 0.08) continue;
    if (y >= b.maxY - (b.walkableTop ? 0.4 : 0.08)) continue;
    if (x > b.minX + 0.08 && x < b.maxX - 0.08 && z > b.minZ + 0.08 && z < b.maxZ - 0.08) {
      const holes = holesByBox.get(b.id);
      if (holes && holes.length > 0 && canPassThroughHoles(b, x, y, z, stanceH, holes)) {
        continue;
      }
      return b;
    }
  }
  return null;
}

function buildDestructibleLookups(destructibles: readonly DestructibleState[]): {
  brokenIds: Set<string>;
  holesByBox: Map<string, readonly WallHole[]>;
} {
  const brokenIds = new Set<string>();
  const holesByBox = new Map<string, readonly WallHole[]>();
  for (const d of destructibles) {
    if (d.broken) brokenIds.add(d.id);
    if (d.holes && d.holes.length > 0) holesByBox.set(d.id, d.holes);
  }
  return { brokenIds, holesByBox };
}

function isFinitePos(x: number, y: number, z: number): boolean {
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z);
}

function isInBounds(x: number, y: number, z: number): boolean {
  return (
    Math.abs(x) <= ARENA_HALF_SIZE &&
    Math.abs(z) <= ARENA_HALF_SIZE &&
    y >= -0.1 &&
    y <= 12
  );
}

// ---------------------------------------------------------------------------
// PART A — Bot Telemetry & Balance Simulation
// ---------------------------------------------------------------------------

function simulateMapTelemetry(map: MapDefinition, roundsToRun: number): MapTelemetryStats {
  const stats: MapTelemetryStats = {
    mapId: map.id,
    rounds: 0,
    attackerWins: 0,
    defenderWins: 0,
    reasons: {
      elimination: 0,
      detonated: 0,
      defused: 0,
      time_expired: 0,
      zone_secured: 0,
      hostage_extracted: 0,
      surrender: 0,
    },
    plants: 0,
    defuseAttempts: 0,
    defuses: 0,
    droneDiscoveries: 0,
    totalReinforcements: 0,
    wallsBreached: 0,
    totalActionSec: 0,
    selfBlastSuicides: 0,
    friendlyFirePenalties: 0,
    navigatingTicks: 0,
    stuckTicks: 0,
    simNanCount: 0,
    simOobCount: 0,
    simClipCount: 0,
    clipSamples: [],
    stuckHotspots: new Map<string, StuckHotspot>(),
  };

  const dtMs = 50; // 20 Hz simulation tick
  const maxRoundMs = TACTICAL_PREP_MS + TACTICAL_ACTION_MS + TACTICAL_DETONATE_MS + 10_000;

  for (let r = 0; r < roundsToRun; r++) {
    let plantedThisRound = false;
    let defusedThisRound = false;
    let defuseAttemptCountedThisRound = false;
    let activeDefusePlayerId: string | null = null;
    let discoveredThisRound = false;
    let reinforcementsThisRound = 0;
    let wallsBreachedThisRound = 0;
    let actionStartedAt = 0;
    let immediateSnapshotNeeded = false;

    const botHistory = new Map<string, BotSample[]>();

    const onMsg = (msg: ServerMessage) => {
      if (msg.type === 'tactical_event') {
        if (msg.kind === 'action_start') {
          if (actionStartedAt === 0) actionStartedAt = currentNow;
          immediateSnapshotNeeded = true;
        } else if (msg.kind === 'planted') {
          plantedThisRound = true;
          immediateSnapshotNeeded = true;
        } else if (msg.kind === 'defused') {
          defusedThisRound = true;
          if (!defuseAttemptCountedThisRound) {
            stats.defuseAttempts += 1;
            defuseAttemptCountedThisRound = true;
          }
          immediateSnapshotNeeded = true;
        } else if (msg.kind === 'round_end') {
          immediateSnapshotNeeded = true;
        } else if (msg.kind === 'sites_discovered') {
          discoveredThisRound = true;
        } else if (msg.kind === 'wall_reinforce' || msg.kind === 'hatch_reinforce') {
          reinforcementsThisRound += 1;
        } else if (
          msg.kind === 'wall_breach' ||
          msg.kind === 'hatch_break' ||
          msg.kind === 'impact_breach'
        ) {
          wallsBreachedThisRound += 1;
        } else if (msg.kind === 'friendly_fire_penalty') {
          stats.friendlyFirePenalties += 1;
        }
      } else if (msg.type === 'elimination') {
        const ev = msg.event;
        if (ev.killerId === ev.victimId || ev.killerTeam === ev.victimTeam) {
          stats.selfBlastSuicides += 1;
        }
      }
    };

    let currentNow = Date.now();
    const sim = new ArenaSimulation(
      { broadcast: onMsg, sendToPlayer: () => {} },
      'tactical',
      map.id
    );
    const startNow = currentNow;
    let outcomeFound = false;
    let tickIdx = 0;

    while (currentNow - startNow < maxRoundMs) {
      currentNow += dtMs;
      tickIdx += 1;
      immediateSnapshotNeeded = false;
      sim.step(currentNow);

      const isPeriodicSample = tickIdx % 4 === 0;
      if (!isPeriodicSample && !immediateSnapshotNeeded) continue;

      const snap = sim.buildSnapshot(currentNow);
      const tac = snap.tactical;
      if (!tac) break;

      if (actionStartedAt === 0 && tac.roundPhase === 'action') {
        actionStartedAt = currentNow;
      }
      if (tac.objectivesDiscovered) {
        discoveredThisRound = true;
      }

      // Track distinct defuse channel starts
      if (tac.channelState?.action === 'defuse') {
        if (activeDefusePlayerId !== tac.channelState.playerId) {
          activeDefusePlayerId = tac.channelState.playerId;
          stats.defuseAttempts += 1;
          defuseAttemptCountedThisRound = true;
        }
      } else {
        activeDefusePlayerId = null;
      }

      // Periodic 200ms bot telemetry (bounds, NaN, clipping, 2.0s stuck detection)
      if (isPeriodicSample) {
        const { brokenIds, holesByBox } = buildDestructibleLookups(snap.destructibles);
        const channelingPlayerId = tac.channelState?.playerId ?? null;

        for (const p of snap.players) {
          if (p.eliminated || p.downed) {
            botHistory.delete(p.id);
            continue;
          }

          if (!isFinitePos(p.x, p.y, p.z)) {
            stats.simNanCount += 1;
            continue;
          }
          if (!isInBounds(p.x, p.y, p.z)) {
            stats.simOobCount += 1;
          }

          const stanceH = getHitboxHeightForStance(p.crouching, p.prone);
          const clipBox = findClippingBox(p.x, p.y, p.z, stanceH, map.boxes, brokenIds, holesByBox);
          if (clipBox) {
            stats.simClipCount += 1;
            if (stats.clipSamples.length < 5) {
              stats.clipSamples.push(
                `${p.name} inside ${clipBox.id} at (${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)})`
              );
            }
          }

          if (tac.roundPhase === 'action') {
            let hist = botHistory.get(p.id);
            if (!hist) {
              hist = [];
              botHistory.set(p.id, hist);
            }
            hist.push({
              x: p.x,
              y: p.y,
              z: p.z,
              speed: Math.hypot(p.vx, p.vz),
            });
            if (hist.length > 10) hist.shift();

            if (hist.length === 10 && channelingPlayerId !== p.id) {
              let movingSamples = 0;
              for (let i = 0; i < 10; i++) {
                if (hist[i].speed > 0.25) movingSamples += 1;
              }
              if (movingSamples >= 5) {
                stats.navigatingTicks += 1;
                const w0 = hist[0];
                const w9 = hist[9];
                const netDisp = Math.hypot(w9.x - w0.x, w9.z - w0.z);
                if (netDisp < 0.15) {
                  let maxDisp = 0;
                  for (let i = 1; i < 10; i++) {
                    const d = Math.hypot(hist[i].x - w0.x, hist[i].z - w0.z);
                    if (d > maxDisp) maxDisp = d;
                  }
                  if (maxDisp < 0.15) {
                    stats.stuckTicks += 1;
                    const side: TacticalSide =
                      p.team === tac.attackingTeam ? 'attackers' : 'defenders';
                    const bx = Math.round(p.x);
                    const by = Math.round(p.y);
                    const bz = Math.round(p.z);
                    const key = `${map.id}|${side}|${bx}|${by}|${bz}`;
                    const existing = stats.stuckHotspots.get(key);
                    if (existing) {
                      existing.ticks += 1;
                    } else {
                      stats.stuckHotspots.set(key, {
                        mapId: map.id,
                        side,
                        x: bx,
                        y: by,
                        z: bz,
                        ticks: 1,
                        botName: p.name,
                      });
                    }
                  }
                }
              }
            }
          }
        }
      }

      if (tac.roundPhase === 'round_end' && tac.lastRoundOutcome) {
        const out = tac.lastRoundOutcome;
        stats.rounds += 1;
        if (out.winnerSide === 'attackers') stats.attackerWins += 1;
        else stats.defenderWins += 1;
        stats.reasons[out.reason] += 1;
        if (plantedThisRound) stats.plants += 1;
        if (defusedThisRound || out.reason === 'defused') stats.defuses += 1;
        if (discoveredThisRound) stats.droneDiscoveries += 1;
        stats.totalReinforcements += reinforcementsThisRound;
        stats.wallsBreached += wallsBreachedThisRound;
        const actionDurSec =
          actionStartedAt > 0
            ? Math.max(1, (currentNow - actionStartedAt) / 1000)
            : TACTICAL_ACTION_MS / 1000;
        stats.totalActionSec += actionDurSec;
        outcomeFound = true;
        break;
      }
    }

    if (!outcomeFound) {
      stats.rounds += 1;
      stats.defenderWins += 1;
      stats.reasons.time_expired += 1;
      if (plantedThisRound) stats.plants += 1;
      if (discoveredThisRound) stats.droneDiscoveries += 1;
      stats.totalReinforcements += reinforcementsThisRound;
      stats.wallsBreached += wallsBreachedThisRound;
      stats.totalActionSec += TACTICAL_ACTION_MS / 1000;
    }
  }

  return stats;
}

// ---------------------------------------------------------------------------
// PART B — Movement & Traversal Stress Audit
// ---------------------------------------------------------------------------

interface AuditSimContext {
  sim: ArenaSimulation;
  playerId: string;
  now: number;
  messages: ServerMessage[];
}

function createCleanAuditSim(mapId: MapId): AuditSimContext {
  const messages: ServerMessage[] = [];
  const sim = new ArenaSimulation(
    {
      broadcast: (m) => messages.push(m),
      sendToPlayer: (_pid, m) => messages.push(m),
    },
    'tactical',
    mapId
  );
  const playerId = sim.joinPlayer(null, 'AuditAtk', 'cobalt', 'tactical', 'cinder', { mapId });
  // Fill remaining 9 slots with idle humans so bots do not interfere during deterministic movement probes
  for (let i = 0; i < 4; i++) {
    sim.joinPlayer(null, `IdleAtk${i}`, 'cobalt', 'tactical', 'visor', { mapId });
  }
  for (let i = 0; i < 5; i++) {
    sim.joinPlayer(null, `IdleDef${i}`, 'crimson', 'tactical', 'plate', { mapId });
  }
  let now = Date.now() + 500;
  sim.step(now);
  now += TACTICAL_PREP_MS + 150;
  sim.step(now);
  return { sim, playerId, now, messages };
}

function getPlayer(sim: ArenaSimulation, playerId: string, now: number): PlayerState {
  const p = sim.buildSnapshot(now).players.find((pl) => pl.id === playerId);
  if (!p) throw new Error(`Player ${playerId} missing from snapshot`);
  return p;
}

function sendMeasuredState(
  ctx: AuditSimContext,
  req: {
    x: number;
    y: number;
    z: number;
    yaw?: number;
    pitch?: number;
    vx?: number;
    vz?: number;
    crouching?: boolean;
    prone?: boolean;
    sprinting?: boolean;
    rappelling?: boolean;
    rappelAnchorId?: string | null;
    rappelInverted?: boolean;
  },
  audit: MovementAuditResult,
  label: string,
  checkSnapBack = true,
  checkClip = true
): PlayerState {
  ctx.now += 50;
  ctx.sim.handleClientMessage(
    ctx.playerId,
    {
      type: 'state',
      x: req.x,
      y: req.y,
      z: req.z,
      yaw: req.yaw ?? 0,
      pitch: req.pitch ?? 0,
      vx: req.vx ?? 0,
      vz: req.vz ?? 0,
      weapon: 'pulse',
      crouching: req.crouching ?? false,
      prone: req.prone ?? false,
      sprinting: req.sprinting ?? false,
      rappelling: req.rappelling ?? false,
      rappelAnchorId: req.rappelAnchorId ?? null,
      rappelInverted: req.rappelInverted ?? false,
    },
    ctx.now
  );
  const snap = ctx.sim.buildSnapshot(ctx.now);
  const p = snap.players.find((pl) => pl.id === ctx.playerId)!;

  if (!isFinitePos(p.x, p.y, p.z)) {
    audit.nanCount += 1;
    if (audit.defects.length < 15) audit.defects.push(`${label}: NaN position`);
    return p;
  }
  if (!isInBounds(p.x, p.y, p.z)) {
    audit.oobClipCount += 1;
    if (audit.defects.length < 15) {
      audit.defects.push(`${label}: OOB (${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)})`);
    }
  }
  if (checkClip && !p.rappelling) {
    const { brokenIds, holesByBox } = buildDestructibleLookups(snap.destructibles);
    const stanceH = getHitboxHeightForStance(p.crouching, p.prone);
    const clip = findClippingBox(p.x, p.y, p.z, stanceH, ctx.sim.getMap().boxes, brokenIds, holesByBox);
    if (clip) {
      audit.oobClipCount += 1;
      if (audit.defects.length < 15) {
        audit.defects.push(
          `${label}: clipped ${clip.id} at (${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)})`
        );
      }
    }
  }
  if (checkSnapBack) {
    const hDiff = Math.hypot(p.x - req.x, p.z - req.z);
    const yDiff = Math.abs(p.y - req.y);
    if (hDiff > 0.2 || yDiff > 0.25) {
      audit.snapBackCount += 1;
      if (audit.defects.length < 15) {
        audit.defects.push(
          `${label}: snap-back req=(${req.x.toFixed(2)},${req.y.toFixed(2)},${req.z.toFixed(2)}) srv=(${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)})`
        );
      }
    }
  }
  return p;
}

/**
 * Legally navigates the audit player to (tx, ty, tz) using map navNodes + collision + groundHeightAt.
 * Not counted as measured maneuver defects; returns true if within reachDist of target.
 */
function navigatePlayerLegally(
  ctx: AuditSimContext,
  tx: number,
  ty: number,
  tz: number,
  maxSteps = 1200,
  reachDist = 0.55
): boolean {
  const map = ctx.sim.getMap();
  const stepDist = BASE_MOVE_SPEED * 0.05; // 0.2175m per 50ms
  let lastCheckX = NaN;
  let lastCheckZ = NaN;
  let stuckCounter = 0;

  for (let i = 0; i < maxSteps; i++) {
    const snap = ctx.sim.buildSnapshot(ctx.now);
    const p = snap.players.find((pl) => pl.id === ctx.playerId)!;
    const hDist = Math.hypot(tx - p.x, tz - p.z);
    const vDist = Math.abs(ty - p.y);
    if (hDist <= reachDist && vDist <= 0.65) {
      return true;
    }

    const { brokenIds, holesByBox } = buildDestructibleLookups(snap.destructibles);

    // If blocked by an intact doorway barricade or window, melee it open like a real player
    if (i > 0 && i % 8 === 0) {
      const moved = Number.isFinite(lastCheckX) ? Math.hypot(p.x - lastCheckX, p.z - lastCheckZ) : 1;
      if (moved < 0.08) {
        stuckCounter += 1;
        const nearbyBarrier = map.boxes.find((b) => {
          if (brokenIds.has(b.id)) return false;
          if (b.kind !== 'barricade' && b.kind !== 'glass') return false;
          if (Math.abs(b.minY - p.y) > 1.8) return false;
          const bx = (b.minX + b.maxX) / 2;
          const bz = (b.minZ + b.maxZ) / 2;
          return Math.hypot(bx - p.x, bz - p.z) < 2.6;
        });
        if (nearbyBarrier) {
          const bx = (nearbyBarrier.minX + nearbyBarrier.maxX) / 2;
          const by = (nearbyBarrier.minY + nearbyBarrier.maxY) / 2;
          const bz = (nearbyBarrier.minZ + nearbyBarrier.maxZ) / 2;
          const mdx = bx - p.x;
          const mdy = by - (p.y + 1.5);
          const mdz = bz - p.z;
          const mlen = Math.hypot(mdx, mdy, mdz) || 1;
          ctx.now += 750;
          ctx.sim.handleClientMessage(
            ctx.playerId,
            { type: 'melee', origin: [p.x, p.y + 1.5, p.z], dir: [mdx / mlen, mdy / mlen, mdz / mlen] },
            ctx.now
          );
          stuckCounter = 0;
          continue;
        }
      } else {
        stuckCounter = 0;
      }
      lastCheckX = p.x;
      lastCheckZ = p.z;
      if (stuckCounter >= 12) break;
    }

    const navStep = getMapNavStep(map, p.x, p.y, p.z, tx, ty, tz, brokenIds);
    const gx = hDist < 2.5 && vDist < 0.8 ? tx : navStep.x;
    const gz = hDist < 2.5 && vDist < 0.8 ? tz : navStep.z;
    const rawDx = gx - p.x;
    const rawDz = gz - p.z;
    const d = Math.hypot(rawDx, rawDz) || 1;
    const climbingStairs = Math.abs(navStep.y - p.y) > 0.2 || Math.abs(ty - p.y) > 0.5 && p.y > 0.25;
    let dirX = rawDx / d;
    let dirZ = rawDz / d;
    if (!climbingStairs) {
      const steer = findOpenSteeringDirection(
        p.x,
        p.y,
        p.z,
        dirX,
        dirZ,
        map.boxes,
        brokenIds,
        1.4
      );
      const sLen = Math.hypot(steer.x, steer.z) || 1;
      dirX = steer.x / sLen;
      dirZ = steer.z / sLen;
    }
    const move = Math.min(stepDist, d);
    const rawX = p.x + dirX * move;
    const rawZ = p.z + dirZ * move;
    const res = resolveHorizontalCollision(
      rawX,
      p.y,
      rawZ,
      0.44,
      map.boxes,
      brokenIds,
      1.88,
      holesByBox
    );
    const ny = groundHeightAt(res.x, res.z, p.y, map.boxes, map.ramps, brokenIds);
    ctx.now += 50;
    ctx.sim.handleClientMessage(
      ctx.playerId,
      {
        type: 'state',
        x: res.x,
        y: ny,
        z: res.z,
        yaw: Math.atan2(-dirX, -dirZ),
        pitch: 0,
        vx: dirX * BASE_MOVE_SPEED,
        vz: dirZ * BASE_MOVE_SPEED,
        weapon: 'pulse',
      },
      ctx.now
    );
  }
  const finalP = getPlayer(ctx.sim, ctx.playerId, ctx.now);
  return Math.hypot(tx - finalP.x, tz - finalP.z) <= reachDist + 0.35 && Math.abs(ty - finalP.y) <= 0.9;
}

function walkDirectWaypoints(
  ctx: AuditSimContext,
  waypoints: Array<[number, number, number]>
): void {
  const map = ctx.sim.getMap();
  for (const [tx, ty, tz] of waypoints) {
    const p0 = getPlayer(ctx.sim, ctx.playerId, ctx.now);
    const dist = Math.hypot(tx - p0.x, tz - p0.z);
    const steps = Math.max(1, Math.ceil(dist / 0.85));
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      const nx = p0.x + (tx - p0.x) * f;
      const nz = p0.z + (tz - p0.z) * f;
      const ny = Number.isFinite(ty) ? p0.y + (ty - p0.y) * f : groundHeightAt(nx, nz, p0.y, map.boxes, map.ramps);
      ctx.now += 200;
      ctx.sim.handleClientMessage(
        ctx.playerId,
        {
          type: 'state',
          x: nx,
          y: ny,
          z: nz,
          yaw: 0,
          pitch: 0,
          vx: 0,
          vz: 0,
          weapon: 'pulse',
        },
        ctx.now
      );
    }
  }
}

/**
 * Walks around exterior perimeter (outside buildingBounds) to reach a rappel anchor base cleanly.
 */
function walkExteriorToPoint(ctx: AuditSimContext, tx: number, tz: number): boolean {
  const map = ctx.sim.getMap();
  const bb = map.buildingBounds;
  const ringPad = 4.2;
  const waypoints: Array<[number, number]> = [];
  if (bb) {
    const p0 = getPlayer(ctx.sim, ctx.playerId, ctx.now);
    const ringMinX = Math.max(-ARENA_HALF_SIZE + 2, bb.minX - ringPad);
    const ringMaxX = Math.min(ARENA_HALF_SIZE - 2, bb.maxX + ringPad);
    const ringMinZ = Math.max(-ARENA_HALF_SIZE + 2, bb.minZ - ringPad);
    const ringMaxZ = Math.min(ARENA_HALF_SIZE - 2, bb.maxZ + ringPad);
    // Walk around perimeter corners if target is on another side of building
    const corners: Array<[number, number]> = [
      [ringMinX, ringMinZ],
      [ringMaxX, ringMinZ],
      [ringMaxX, ringMaxZ],
      [ringMinX, ringMaxZ],
    ];
    // Find nearest corner to start and nearest corner to target, then step around ring
    const nearestIdx = (x: number, z: number) => {
      let best = 0;
      let bd = Infinity;
      for (let i = 0; i < corners.length; i++) {
        const d = Math.hypot(corners[i][0] - x, corners[i][1] - z);
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
      return best;
    };
    const sIdx = nearestIdx(p0.x, p0.z);
    const tIdx = nearestIdx(tx, tz);
    if (Math.hypot(tx - p0.x, tz - p0.z) > 10) {
      let cur = sIdx;
      waypoints.push(corners[cur]);
      for (let step = 0; step < 4 && cur !== tIdx; step++) {
        cur = (cur + 1) % 4;
        waypoints.push(corners[cur]);
      }
    }
  }
  waypoints.push([tx, tz]);

  const stepDist = BASE_MOVE_SPEED * 0.05;
  for (const [wx, wz] of waypoints) {
    for (let i = 0; i < 650; i++) {
      const snap = ctx.sim.buildSnapshot(ctx.now);
      const p = snap.players.find((pl) => pl.id === ctx.playerId)!;
      const dx = wx - p.x;
      const dz = wz - p.z;
      const d = Math.hypot(dx, dz);
      if (d <= 0.35) break;
      const move = Math.min(stepDist, d);
      const { brokenIds, holesByBox } = buildDestructibleLookups(snap.destructibles);
      const res = resolveHorizontalCollision(
        p.x + (dx / d) * move,
        p.y,
        p.z + (dz / d) * move,
        0.42,
        map.boxes,
        brokenIds,
        1.88,
        holesByBox
      );
      const ny = groundHeightAt(res.x, res.z, p.y, map.boxes, map.ramps, brokenIds);
      ctx.now += 50;
      ctx.sim.handleClientMessage(
        ctx.playerId,
        {
          type: 'state',
          x: res.x,
          y: ny,
          z: res.z,
          yaw: Math.atan2(-dx, -dz),
          pitch: 0,
          vx: (dx / d) * BASE_MOVE_SPEED,
          vz: (dz / d) * BASE_MOVE_SPEED,
          weapon: 'pulse',
        },
        ctx.now
      );
    }
  }
  const pf = getPlayer(ctx.sim, ctx.playerId, ctx.now);
  return Math.hypot(tx - pf.x, tz - pf.z) <= 1.2;
}

function runMovementStressAudit(map: MapDefinition): MovementAuditResult {
  const audit: MovementAuditResult = {
    mapId: map.id,
    nanCount: 0,
    oobClipCount: 0,
    snapBackCount: 0,
    maneuverFailures: 0,
    rampsPassed: 0,
    rampsTotal: map.ramps.length,
    vaultPassed: false,
    hatchPassed: false,
    breachHolePassed: false,
    ventsPassed: 0,
    ventsTotal: map.droneVents?.length ?? 0,
    rappelPassed: false,
    continuityPassed: true,
    defects: [],
  };

  const standH = getHitboxHeightForStance(false, false);

  const checkTraversalContinuity = (
    label: string,
    cand: NonNullable<ReturnType<typeof detectTraversalCandidate>>,
    brokenIds: ReadonlySet<string>
  ): void => {
    const dur = Math.max(50, cand.durationMs);
    const times: number[] = [];
    for (let ms = 0; ms < dur; ms += 50) times.push(ms);
    times.push(dur);

    let prev: ReturnType<typeof sampleTraversalPose> | null = null;
    let maxDy = 0;
    let maxDxz = 0;
    let maxDPitch = 0;
    let maxDRoll = 0;
    let maxDDip = 0;
    let endPose: ReturnType<typeof sampleTraversalPose> | null = null;

    for (let i = 0; i < times.length; i++) {
      const t = times[i] / dur;
      const pose = sampleTraversalPose(cand, t);
      if (
        !Number.isFinite(pose.x) ||
        !Number.isFinite(pose.y) ||
        !Number.isFinite(pose.z) ||
        !Number.isFinite(pose.camPitchOffset) ||
        !Number.isFinite(pose.camRollOffset) ||
        !Number.isFinite(pose.camDipY) ||
        !Number.isFinite(pose.weaponTuck)
      ) {
        audit.continuityPassed = false;
        audit.defects.push(`continuity: ${label} non-finite pose at t=${t.toFixed(2)}`);
        return;
      }
      if (prev) {
        const dy = Math.abs(pose.y - prev.y);
        const dxz = Math.hypot(pose.x - prev.x, pose.z - prev.z);
        const dPitch = Math.abs(pose.camPitchOffset - prev.camPitchOffset);
        const dRoll = Math.abs(pose.camRollOffset - prev.camRollOffset);
        const dDip = Math.abs(pose.camDipY - prev.camDipY);
        if (dy > maxDy) maxDy = dy;
        if (dxz > maxDxz) maxDxz = dxz;
        if (dPitch > maxDPitch) maxDPitch = dPitch;
        if (dRoll > maxDRoll) maxDRoll = dRoll;
        if (dDip > maxDDip) maxDDip = dDip;
      }
      prev = pose;
      if (i === times.length - 1) endPose = pose;
    }

    const issues: string[] = [];
    if (maxDy > 0.55) issues.push(`maxDy=${maxDy.toFixed(2)}>0.55`);
    if (maxDxz > 0.65) issues.push(`maxDxz=${maxDxz.toFixed(2)}>0.65`);
    if (maxDPitch > 0.15) issues.push(`maxDPitch=${maxDPitch.toFixed(3)}>0.15`);
    if (maxDRoll > 0.15) issues.push(`maxDRoll=${maxDRoll.toFixed(3)}>0.15`);
    if (maxDDip > 0.12) issues.push(`maxDDip=${maxDDip.toFixed(3)}>0.12`);
    if (endPose) {
      if (Math.abs(endPose.camPitchOffset) > 0.02) {
        issues.push(`endPitch=${endPose.camPitchOffset.toFixed(3)}`);
      }
      if (Math.abs(endPose.camRollOffset) > 0.02) {
        issues.push(`endRoll=${endPose.camRollOffset.toFixed(3)}`);
      }
      if (Math.abs(endPose.weaponTuck) > 0.05) {
        issues.push(`endTuck=${endPose.weaponTuck.toFixed(3)}`);
      }
    }
    const landingClip = findClippingBox(
      cand.endX,
      cand.endY,
      cand.endZ,
      standH,
      map.boxes,
      brokenIds,
      new Map()
    );
    if (landingClip) {
      issues.push(`landingClip=${landingClip.id}`);
    }
    if (issues.length > 0) {
      audit.continuityPassed = false;
      audit.defects.push(`continuity: ${label} ${issues.join(' ')}`);
    }
  };

  const checkRappelTransitionContinuity = (
    label: string,
    tr: Parameters<typeof sampleRappelTransition>[0],
    maxDxzLimit: number,
    checkLandingClip: boolean,
    brokenIds: ReadonlySet<string>
  ): void => {
    const dur = Math.max(50, tr.durationMs);
    const times: number[] = [];
    for (let ms = 0; ms < dur; ms += 50) times.push(ms);
    times.push(dur);

    let prev: ReturnType<typeof sampleRappelTransition> | null = null;
    let maxDy = 0;
    let maxDxz = 0;

    for (let i = 0; i < times.length; i++) {
      const pose = sampleRappelTransition(tr, tr.startedAt + times[i]);
      if (
        !Number.isFinite(pose.x) ||
        !Number.isFinite(pose.y) ||
        !Number.isFinite(pose.z) ||
        !Number.isFinite(pose.yaw) ||
        !Number.isFinite(pose.camPitchOffset) ||
        !Number.isFinite(pose.camRollOffset) ||
        !Number.isFinite(pose.camDip) ||
        !Number.isFinite(pose.weaponTuck)
      ) {
        audit.continuityPassed = false;
        audit.defects.push(`continuity: ${label} non-finite pose at ${times[i]}ms`);
        return;
      }
      if (prev) {
        const dy = Math.abs(pose.y - prev.y);
        const dxz = Math.hypot(pose.x - prev.x, pose.z - prev.z);
        if (dy > maxDy) maxDy = dy;
        if (dxz > maxDxz) maxDxz = dxz;
      }
      prev = pose;
    }

    const issues: string[] = [];
    if (maxDy > 0.55) issues.push(`maxDy=${maxDy.toFixed(2)}>0.55`);
    if (maxDxz > maxDxzLimit) issues.push(`maxDxz=${maxDxz.toFixed(2)}>${maxDxzLimit}`);
    if (checkLandingClip) {
      const landingClip = findClippingBox(
        tr.endX,
        tr.endY,
        tr.endZ,
        standH,
        map.boxes,
        brokenIds,
        new Map()
      );
      if (landingClip) {
        issues.push(`landingClip=${landingClip.id}`);
      }
    }
    if (issues.length > 0) {
      audit.continuityPassed = false;
      audit.defects.push(`continuity: ${label} ${issues.join(' ')}`);
    }
  };

  // 1. Stair / Ramp Traversal (every ramp in map.ramps)
  for (const ramp of map.ramps) {
    const ctx = createCleanAuditSim(map.id);
    const cx = (ramp.minX + ramp.maxX) / 2;
    const cz = (ramp.minZ + ramp.maxZ) / 2;
    const lowX = ramp.axis === 'x' ? (ramp.highEnd === 'max' ? ramp.minX + 0.15 : ramp.maxX - 0.15) : cx;
    const lowZ = ramp.axis === 'z' ? (ramp.highEnd === 'max' ? ramp.minZ + 0.15 : ramp.maxZ - 0.15) : cz;
    const highX = ramp.axis === 'x' ? (ramp.highEnd === 'max' ? ramp.maxX - 0.15 : ramp.minX + 0.15) : cx;
    const highZ = ramp.axis === 'z' ? (ramp.highEnd === 'max' ? ramp.maxZ - 0.15 : ramp.minZ + 0.15) : cz;

    const reached = navigatePlayerLegally(ctx, lowX, ramp.lowY, lowZ, 1200, 0.75);
    if (!reached) {
      audit.maneuverFailures += 1;
      audit.defects.push(`ramp ${ramp.id}: could not legally reach ramp base`);
      continue;
    }

    const snapBefore = ctx.sim.buildSnapshot(ctx.now);
    const { brokenIds } = buildDestructibleLookups(snapBefore.destructibles);
    const pStart = snapBefore.players.find((p) => p.id === ctx.playerId)!;
    const stepDist = BASE_MOVE_SPEED * 0.05;
    let maxYSeen = pStart.y;
    let minYReturn = Infinity;
    let rampOk = true;

    // Walk up ramp
    const upDist = Math.hypot(highX - pStart.x, highZ - pStart.z);
    const upSteps = Math.max(2, Math.ceil(upDist / stepDist));
    let curY = pStart.y;
    for (let i = 1; i <= upSteps; i++) {
      const f = i / upSteps;
      const rx = pStart.x + (highX - pStart.x) * f;
      const rz = pStart.z + (highZ - pStart.z) * f;
      const ry = groundHeightAt(rx, rz, curY, map.boxes, map.ramps, brokenIds);
      const srv = sendMeasuredState(ctx, { x: rx, y: ry, z: rz }, audit, `ramp-up:${ramp.id}`);
      curY = srv.y;
      if (srv.y > maxYSeen) maxYSeen = srv.y;
    }

    // Walk back down ramp
    const pTop = getPlayer(ctx.sim, ctx.playerId, ctx.now);
    const dnDist = Math.hypot(lowX - pTop.x, lowZ - pTop.z);
    const dnSteps = Math.max(2, Math.ceil(dnDist / stepDist));
    curY = pTop.y;
    for (let i = 1; i <= dnSteps; i++) {
      const f = i / dnSteps;
      const rx = pTop.x + (lowX - pTop.x) * f;
      const rz = pTop.z + (lowZ - pTop.z) * f;
      const ry = groundHeightAt(rx, rz, curY, map.boxes, map.ramps, brokenIds);
      const srv = sendMeasuredState(ctx, { x: rx, y: ry, z: rz }, audit, `ramp-dn:${ramp.id}`);
      curY = srv.y;
      if (srv.y < minYReturn) minYReturn = srv.y;
    }

    if (maxYSeen < ramp.highY - 0.35 || minYReturn > ramp.lowY + 0.35) {
      rampOk = false;
      audit.maneuverFailures += 1;
      audit.defects.push(
        `ramp ${ramp.id}: Y progression failed (maxY=${maxYSeen.toFixed(2)} vs ${ramp.highY}, minReturn=${minYReturn.toFixed(2)} vs ${ramp.lowY})`
      );
    }
    if (rampOk) audit.rampsPassed += 1;
  }

  // 2. Cover & Window Vault
  {
    const ctx = createCleanAuditSim(map.id);
    let coverVaultOk = false;
    let windowVaultOk = false;
    let testedVaultCont = false;
    let testedMantleCont = false;

    // Try finding a reachable cover/ledge with valid detectTraversalCandidate
    const coverCandidates = map.boxes.filter(
      (b) => (b.kind === 'cover' || b.kind === 'platform') && b.minY === 0 && b.maxY >= 0.7 && b.maxY <= 2.1
    );
    for (const box of coverCandidates) {
      const cx = (box.minX + box.maxX) / 2;
      const cz = (box.minZ + box.maxZ) / 2;
      const approaches: Array<[number, number, number]> = [
        [cx, box.maxZ + 0.75, 0], // facing -Z
        [cx, box.minZ - 0.75, Math.PI], // facing +Z
        [box.maxX + 0.75, cz, Math.PI / 2], // facing -X
        [box.minX - 0.75, cz, -Math.PI / 2], // facing +X
      ];
      for (const [ax, az, yaw] of approaches) {
        const cand = detectTraversalCandidate(ax, 0, az, yaw, map.boxes, new Set(), map.ramps, true);
        if (!cand || cand.boxId !== box.id) continue;
        if (!navigatePlayerLegally(ctx, ax, 0, az, 900, 0.5)) continue;
        const p0 = getPlayer(ctx.sim, ctx.playerId, ctx.now);
        const liveCand = detectTraversalCandidate(p0.x, p0.y, p0.z, yaw, map.boxes, new Set(), map.ramps, true);
        if (!liveCand) continue;
        checkTraversalContinuity(`${liveCand.action}:${box.id}`, liveCand, new Set());
        if (liveCand.action === 'vault') testedVaultCont = true;
        if (liveCand.action === 'mantle') testedMantleCont = true;
        const steps = Math.max(4, Math.ceil(liveCand.durationMs / 50));
        for (let s = 1; s <= steps; s++) {
          const pose = sampleTraversalPose(liveCand, s / steps);
          sendMeasuredState(
            ctx,
            { x: pose.x, y: pose.y, z: pose.z, yaw },
            audit,
            `vault:${box.id}`,
            true,
            s === steps
          );
        }
        coverVaultOk = true;
        break;
      }
      if (coverVaultOk) break;
    }

    // Continuity probe for any missing vault or tall mantle candidate on the map
    if (!testedVaultCont || !testedMantleCont) {
      const emptyBroken = new Set<string>();
      const emptyHoles = new Map<string, readonly WallHole[]>();
      for (const box of map.boxes) {
        if (box.kind === 'light_prop' || box.kind === 'glass' || box.kind === 'barricade') continue;
        const h = box.maxY - box.minY;
        if (h < 0.45 || h > 2.4) continue;
        const cx = (box.minX + box.maxX) / 2;
        const cz = (box.minZ + box.maxZ) / 2;
        const approaches: Array<[number, number, number]> = [
          [cx, box.maxZ + 0.75, 0],
          [cx, box.minZ - 0.75, Math.PI],
          [box.maxX + 0.75, cz, Math.PI / 2],
          [box.minX - 0.75, cz, -Math.PI / 2],
        ];
        for (const [ax, az, yaw] of approaches) {
          if (!isInBounds(ax, box.minY, az)) continue;
          const floorY = groundHeightAt(ax, az, box.minY, map.boxes, map.ramps, emptyBroken);
          if (Math.abs(floorY - box.minY) > 0.35) continue;
          if (findClippingBox(ax, floorY, az, standH, map.boxes, emptyBroken, emptyHoles)) continue;
          const cand = detectTraversalCandidate(ax, floorY, az, yaw, map.boxes, emptyBroken, map.ramps, true);
          if (!cand || cand.boxId !== box.id) continue;
          if (!testedVaultCont && cand.action === 'vault') {
            checkTraversalContinuity(`vault:${box.id}`, cand, emptyBroken);
            testedVaultCont = true;
          } else if (!testedMantleCont && cand.action === 'mantle') {
            checkTraversalContinuity(`mantle:${box.id}`, cand, emptyBroken);
            testedMantleCont = true;
          }
          if (testedVaultCont && testedMantleCont) break;
        }
        if (testedVaultCont && testedMantleCont) break;
      }
    }

    // Try finding a 1F glass window, break it, then vault through
    const glassBoxes = map.boxes.filter(
      (b) => b.kind === 'glass' && b.minY <= 1.4 && b.maxY <= 3.2
    );
    if (glassBoxes.length === 0) {
      windowVaultOk = true; // no 1F vaultable glass on map
    } else {
      const ctxW = createCleanAuditSim(map.id);
      for (const win of glassBoxes) {
        const cx = (win.minX + win.maxX) / 2;
        const cz = (win.minZ + win.maxZ) / 2;
        const spanX = win.maxX - win.minX;
        const spanZ = win.maxZ - win.minZ;
        const approaches: Array<[number, number, number]> =
          spanX >= spanZ
            ? [
                [cx, win.maxZ + 0.85, 0],
                [cx, win.minZ - 0.85, Math.PI],
              ]
            : [
                [win.maxX + 0.85, cz, Math.PI / 2],
                [win.minX - 0.85, cz, -Math.PI / 2],
              ];
        const brokenTest = new Set<string>([win.id]);
        for (const [ax, az, yaw] of approaches) {
          const cand = detectTraversalCandidate(ax, 0, az, yaw, map.boxes, brokenTest, map.ramps, true);
          if (!cand || cand.action !== 'window_vault' || cand.boxId !== win.id) continue;
          // Break window first before approaching
          ctxW.sim.triggerExplosion(cx, (win.minY + win.maxY) / 2, cz, 2.0, null, 'impact', ctxW.now + 10);
          ctxW.now += 50;
          if (!navigatePlayerLegally(ctxW, ax, 0, az, 1000, 0.55)) continue;
          const p0 = getPlayer(ctxW.sim, ctxW.playerId, ctxW.now);
          const brokenNow = buildDestructibleLookups(ctxW.sim.buildSnapshot(ctxW.now).destructibles).brokenIds;
          const liveCand = detectTraversalCandidate(p0.x, p0.y, p0.z, yaw, map.boxes, brokenNow, map.ramps, true);
          if (!liveCand) continue;
          checkTraversalContinuity(`window_vault:${win.id}`, liveCand, brokenNow);
          const steps = Math.max(4, Math.ceil(liveCand.durationMs / 50));
          for (let s = 1; s <= steps; s++) {
            const pose = sampleTraversalPose(liveCand, s / steps);
            sendMeasuredState(
              ctxW,
              { x: pose.x, y: pose.y, z: pose.z, yaw },
              audit,
              `win-vault:${win.id}`,
              true,
              s === steps
            );
          }
          windowVaultOk = true;
          break;
        }
        if (windowVaultOk) break;
      }
    }

    audit.vaultPassed = coverVaultOk && windowVaultOk;
    if (!audit.vaultPassed) {
      audit.maneuverFailures += 1;
      audit.defects.push(`vault: coverOk=${coverVaultOk}, windowOk=${windowVaultOk}`);
    }
  }

  // 3. Hatch Drop
  {
    const hatch = map.boxes.find((b) => b.kind === 'hatch');
    if (!hatch) {
      audit.hatchPassed = true;
    } else {
      const ctx = createCleanAuditSim(map.id);
      const hx = (hatch.minX + hatch.maxX) / 2;
      const hz = (hatch.minZ + hatch.maxZ) / 2;
      // Break hatch while player is still safely at spawn
      ctx.sim.triggerExplosion(hx, hatch.maxY + 0.1, hz, 3.0, null, 'breach', ctx.now + 20);
      ctx.now += 60;
      const snapAfterBreak = ctx.sim.buildSnapshot(ctx.now);
      const isBroken = snapAfterBreak.destructibles.find((d) => d.id === hatch.id)?.broken === true;
      const reachedNear = navigatePlayerLegally(ctx, hx, hatch.maxY, hz, 1200, 1.35);
      if (!isBroken || !reachedNear) {
        audit.maneuverFailures += 1;
        audit.defects.push(`hatch ${hatch.id}: broken=${isBroken}, reached2F=${reachedNear}`);
      } else {
        // Walk directly over hatch center and drop smoothly to lower floor
        const pEdge = getPlayer(ctx.sim, ctx.playerId, ctx.now);
        const stepDist = BASE_MOVE_SPEED * 0.05;
        const d = Math.hypot(hx - pEdge.x, hz - pEdge.z);
        const hSteps = Math.max(1, Math.ceil(d / stepDist));
        let curY = pEdge.y;
        const brokenSet = buildDestructibleLookups(ctx.sim.buildSnapshot(ctx.now).destructibles).brokenIds;
        for (let i = 1; i <= hSteps; i++) {
          const f = i / hSteps;
          const rx = pEdge.x + (hx - pEdge.x) * f;
          const rz = pEdge.z + (hz - pEdge.z) * f;
          const targetFloor = groundHeightAt(rx, rz, curY, map.boxes, map.ramps, brokenSet);
          curY = Math.max(targetFloor, curY - 0.35);
          const srv = sendMeasuredState(ctx, { x: rx, y: curY, z: rz }, audit, `hatch-step:${hatch.id}`);
          curY = srv.y;
        }
        const targetLowerY = groundHeightAt(hx, hz, curY, map.boxes, map.ramps, brokenSet);
        for (let i = 0; i < 20 && curY > targetLowerY + 0.05; i++) {
          curY = Math.max(targetLowerY, curY - 0.45);
          const srv = sendMeasuredState(ctx, { x: hx, y: curY, z: hz }, audit, `hatch-drop:${hatch.id}`);
          curY = srv.y;
        }
        const pBottom = getPlayer(ctx.sim, ctx.playerId, ctx.now);
        if (pBottom.y < hatch.maxY - 1.5 && !pBottom.eliminated) {
          audit.hatchPassed = true;
        } else {
          audit.maneuverFailures += 1;
          audit.defects.push(
            `hatch ${hatch.id}: drop did not reach lower floor (y=${pBottom.y.toFixed(2)} vs hatchTop=${hatch.maxY})`
          );
        }
      }
    }
  }

  // 4. Breach-Hole Crouch / Walk
  {
    const softWall =
      map.boxes.find((b) => b.kind === 'soft_wall' && b.minY === 0) ??
      map.boxes.find((b) => b.kind === 'soft_wall');
    if (!softWall) {
      audit.breachHolePassed = true;
    } else {
      const cx = (softWall.minX + softWall.maxX) / 2;
      const cz = (softWall.minZ + softWall.maxZ) / 2;
      const spanX = softWall.maxX - softWall.minX;
      const spanZ = softWall.maxZ - softWall.minZ;

      // Pure collision verification for both breach (standing) and impact (crouching)
      const uvImpact = worldPointToSurfaceUV(softWall, cx, softWall.minY + 0.95, cz);
      const impactHoles = addHoleToSurface([], uvImpact.u, uvImpact.v, 'impact', 'g-imp');
      const canCrouchImpact = canPassThroughHoles(softWall, cx, softWall.minY, cz, 1.15, impactHoles);
      const resImpact = resolveHorizontalCollision(
        cx,
        softWall.minY,
        cz,
        0.42,
        [softWall],
        new Set(),
        1.15,
        new Map([[softWall.id, impactHoles]])
      );

      const uvBreach = worldPointToSurfaceUV(softWall, cx, softWall.minY + 1.1, cz);
      const breachHoles = addHoleToSurface([], uvBreach.u, uvBreach.v, 'breach', 'g-brc');
      const canStandBreach = canPassThroughHoles(softWall, cx, softWall.minY, cz, 1.75, breachHoles);
      const resBreach = resolveHorizontalCollision(
        cx,
        softWall.minY,
        cz,
        0.42,
        [softWall],
        new Set(),
        1.75,
        new Map([[softWall.id, breachHoles]])
      );

      // Live server verification: trigger breach explosion on soft wall (player safely at spawn), then walk cleanly through
      const ctx = createCleanAuditSim(map.id);
      ctx.sim.triggerExplosion(cx, softWall.minY + 1.0, cz, 3.0, null, 'breach', ctx.now + 20);
      ctx.now += 60;
      const sideA: [number, number] =
        spanX >= spanZ ? [cx, softWall.minZ - 0.9] : [softWall.minX - 0.9, cz];
      const sideB: [number, number] =
        spanX >= spanZ ? [cx, softWall.maxZ + 0.9] : [softWall.maxX + 0.9, cz];

      let livePassOk = false;
      const startSide = navigatePlayerLegally(ctx, sideA[0], softWall.minY, sideA[1], 1000, 0.65)
        ? sideA
        : navigatePlayerLegally(ctx, sideB[0], softWall.minY, sideB[1], 1000, 0.65)
          ? sideB
          : null;
      if (startSide) {
        const endSide = startSide === sideA ? sideB : sideA;
        const p0 = getPlayer(ctx.sim, ctx.playerId, ctx.now);
        const stepDist = BASE_MOVE_SPEED * 0.05;
        const dist = Math.hypot(endSide[0] - p0.x, endSide[1] - p0.z);
        const steps = Math.max(2, Math.ceil(dist / stepDist));
        for (let i = 1; i <= steps; i++) {
          const f = i / steps;
          const rx = p0.x + (endSide[0] - p0.x) * f;
          const rz = p0.z + (endSide[1] - p0.z) * f;
          sendMeasuredState(ctx, { x: rx, y: softWall.minY, z: rz }, audit, `breach-walk:${softWall.id}`);
        }
        const pEnd = getPlayer(ctx.sim, ctx.playerId, ctx.now);
        livePassOk = Math.hypot(pEnd.x - endSide[0], pEnd.z - endSide[1]) < 0.45;
      }

      const collisionOk =
        canCrouchImpact &&
        canStandBreach &&
        Math.hypot(resImpact.x - cx, resImpact.z - cz) < 0.01 &&
        Math.hypot(resBreach.x - cx, resBreach.z - cz) < 0.01;

      audit.breachHolePassed = collisionOk && livePassOk;
      if (!audit.breachHolePassed) {
        audit.maneuverFailures += 1;
        audit.defects.push(
          `breach-hole ${softWall.id}: collisionOk=${collisionOk}, livePassOk=${livePassOk}`
        );
      }
    }
  }

  // 5. Drone Vent Traversal (every vent in map.droneVents)
  for (const vent of map.droneVents ?? []) {
    const cx = (vent.minX + vent.maxX) / 2;
    const cz = (vent.minZ + vent.maxZ) / 2;
    const spanX = vent.maxX - vent.minX;
    const spanZ = vent.maxZ - vent.minZ;
    // Drive along the passage axis: vents are narrower in width or depth; test the axis that enters from outside
    const driveAlongX = spanX >= spanZ;
    const startX = driveAlongX ? vent.minX - 0.55 : cx;
    const startZ = driveAlongX ? cz : vent.minZ - 0.55;
    const targetX = driveAlongX ? vent.maxX + 0.55 : cx;
    const targetZ = driveAlongX ? cz : vent.maxZ + 0.55;
    const dx = targetX - startX;
    const dz = targetZ - startZ;
    const yaw = Math.atan2(-dx, -dz);

    const drone: DroneState = {
      id: `audit-drone-${vent.id}`,
      ownerId: 'audit',
      team: 'cobalt',
      x: startX,
      y: vent.y,
      z: startZ,
      yaw,
      pitch: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      hp: DRONE_MAX_HP,
      maxHp: DRONE_MAX_HP,
      destroyed: false,
      activePilotId: 'audit',
      lastJumpAt: 0,
      jumpCooldownMs: DRONE_JUMP_COOLDOWN_MS,
      jammedUntil: 0,
    };

    let sawInsideVent = false;
    let ventNan = false;
    let now = 10_000;
    for (let i = 0; i < 45; i++) {
      now += 50;
      stepDronePhysics(
        drone,
        { moveFwd: 1, moveRight: 0, yaw, pitch: 0, jump: false },
        0.05,
        map.boxes,
        map.ramps,
        new Set(),
        map.droneVents,
        now
      );
      if (!isFinitePos(drone.x, drone.y, drone.z)) {
        ventNan = true;
        audit.nanCount += 1;
        break;
      }
      if (isDroneInsideVent(drone.x, drone.y, drone.z, map.droneVents)) {
        sawInsideVent = true;
      }
    }
    const crossed = driveAlongX ? drone.x > vent.maxX - 0.1 : drone.z > vent.maxZ - 0.1;
    if (!ventNan && sawInsideVent && crossed) {
      audit.ventsPassed += 1;
    } else {
      audit.maneuverFailures += 1;
      audit.defects.push(
        `drone-vent ${vent.id}: inside=${sawInsideVent}, crossed=${crossed}, pos=(${drone.x.toFixed(2)},${drone.z.toFixed(2)})`
      );
    }
  }

  // 6. Exterior Rappel Suite
  {
    if (map.rappels.length === 0) {
      audit.rappelPassed = true;
    } else {
      let attachOk = false;
      let planarOk = true;
      let invertOk = false;
      let cornerWrapOk = false;
      let crestOverOk = false;
      let windowHotBreachOk = false;
      let zeroBoostOk = false;

      // 6a. Attach, Planar Walk/Sprint/ADS, [C] Invert, Zero-Boost Detach on primary anchor
      const primaryAnchor = map.rappels[0];
      const basis = getRappelWallBasis(primaryAnchor);
      const cand = findRappelCandidate(
        primaryAnchor.x,
        primaryAnchor.bottomY,
        primaryAnchor.z,
        basis.wallFacingYaw,
        map.rappels,
        map.buildingBounds
      );

      const ctx = createCleanAuditSim(map.id);
      const reachedAnchor = walkExteriorToPoint(ctx, primaryAnchor.x, primaryAnchor.z);
      if (cand && reachedAnchor) {
        const pAtt = sendMeasuredState(
          ctx,
          {
            x: primaryAnchor.x,
            y: primaryAnchor.bottomY + 0.2,
            z: primaryAnchor.z,
            yaw: basis.wallFacingYaw,
            rappelling: true,
            rappelAnchorId: primaryAnchor.id,
          },
          audit,
          `rappel-attach:${primaryAnchor.id}`,
          false,
          false
        );
        attachOk = pAtt.rappelling && pAtt.rappelAnchorId === primaryAnchor.id;

        if (attachOk) {
          // Planar Walk -> Sprint -> ADS -> Release (no snap-to-center)
          let rx = pAtt.x;
          let ry = pAtt.y;
          let rz = pAtt.z;

          const phases: Array<{
            name: string;
            fwd: number;
            right: number;
            sprinting: boolean;
            ads: boolean;
            steps: number;
          }> = [
            { name: 'walk', fwd: 1, right: 1, sprinting: false, ads: false, steps: 8 },
            { name: 'sprint', fwd: 1, right: 1, sprinting: true, ads: false, steps: 6 },
            { name: 'ads', fwd: 0, right: -1, sprinting: false, ads: true, steps: 6 },
          ];
          for (const ph of phases) {
            for (let s = 0; s < ph.steps; s++) {
              const step = stepRappelPlanarMovement({
                px: rx,
                py: ry,
                pz: rz,
                anchor: primaryAnchor,
                buildingBounds: map.buildingBounds,
                moveFwd: ph.fwd,
                moveRight: ph.right,
                sprinting: ph.sprinting,
                ads: ph.ads,
                inverted: false,
                dt: 0.05,
              });
              rx = step.x;
              ry = step.y;
              rz = step.z;
              const srv = sendMeasuredState(
                ctx,
                {
                  x: rx,
                  y: ry,
                  z: rz,
                  yaw: basis.wallFacingYaw,
                  rappelling: true,
                  rappelAnchorId: primaryAnchor.id,
                },
                audit,
                `rappel-${ph.name}:${primaryAnchor.id}`,
                true,
                false
              );
              rx = srv.x;
              ry = srv.y;
              rz = srv.z;
            }
          }

          // Input release: no snap-to-center
          const holdStep = stepRappelPlanarMovement({
            px: rx,
            py: ry,
            pz: rz,
            anchor: primaryAnchor,
            buildingBounds: map.buildingBounds,
            moveFwd: 0,
            moveRight: 0,
            sprinting: false,
            ads: false,
            inverted: false,
            dt: 0.25,
          });
          if (Math.hypot(holdStep.x - rx, holdStep.z - rz) > 0.001) {
            planarOk = false;
            audit.defects.push(`rappel-hold:${primaryAnchor.id} drifted on zero input`);
          }

          // [C] Invert
          const invMap = mapRappelInputs(1, 1, 10, -6, true);
          ctx.now += 50;
          ctx.sim.handleClientMessage(
            ctx.playerId,
            { type: 'rappel_action', action: 'toggle_invert' },
            ctx.now
          );
          const pInv = sendMeasuredState(
            ctx,
            {
              x: rx,
              y: ry,
              z: rz,
              yaw: basis.wallFacingYaw,
              rappelling: true,
              rappelAnchorId: primaryAnchor.id,
              rappelInverted: true,
            },
            audit,
            `rappel-invert:${primaryAnchor.id}`,
            true,
            false
          );
          invertOk =
            invMap.strafeInput === -1 &&
            invMap.lookDx === -10 &&
            invMap.lookDy === 6 &&
            pInv.rappelInverted === true;

          // Zero-Boost Detach (client helper + server anti-exploit)
          const cancelRes = resolveRappelAttachCancel(1000, 4.2);
          const beforeY = pInv.y;
          ctx.now += 50;
          ctx.sim.handleClientMessage(
            ctx.playerId,
            {
              type: 'state',
              x: pInv.x,
              y: beforeY + 1.0,
              z: pInv.z,
              yaw: basis.wallFacingYaw,
              pitch: 0,
              vx: 0,
              vz: 0,
              weapon: 'pulse',
              rappelling: false,
              rappelAnchorId: null,
            },
            ctx.now
          );
          const afterDetach = getPlayer(ctx.sim, ctx.playerId, ctx.now);
          zeroBoostOk =
            cancelRes.verticalBoost === 0 &&
            cancelRes.clampedVy <= 0 &&
            !afterDetach.rappelling &&
            afterDetach.y <= beforeY + 0.001;
        }
      }

      // 6-cont. [C] Invert blend continuity (strictly monotonic 0 -> 1, max per-50ms step <= 0.25)
      {
        const invDur = Math.max(50, RAPPEL_INVERT_TRANSITION_MS);
        const invTimes: number[] = [];
        for (let ms = 0; ms < invDur; ms += 50) invTimes.push(ms);
        invTimes.push(invDur);
        let prevBlend = -1;
        let maxBlendStep = 0;
        let invContOk = true;
        for (let i = 0; i < invTimes.length; i++) {
          const b = smoothstep01(invTimes[i] / RAPPEL_INVERT_TRANSITION_MS);
          if (!Number.isFinite(b)) {
            invContOk = false;
            audit.defects.push(`continuity: rappel-invert non-finite at ${invTimes[i]}ms`);
            break;
          }
          if (i === 0 && Math.abs(b) > 1e-6) {
            invContOk = false;
            audit.defects.push(`continuity: rappel-invert start=${b.toFixed(3)}!==0`);
            break;
          }
          if (i === invTimes.length - 1 && Math.abs(b - 1) > 1e-6) {
            invContOk = false;
            audit.defects.push(`continuity: rappel-invert end=${b.toFixed(3)}!==1`);
            break;
          }
          if (i > 0) {
            const step = b - prevBlend;
            if (step <= 0) {
              invContOk = false;
              audit.defects.push(
                `continuity: rappel-invert non-monotonic at ${invTimes[i]}ms (step=${step.toFixed(4)})`
              );
              break;
            }
            if (step > maxBlendStep) maxBlendStep = step;
          }
          prevBlend = b;
        }
        if (invContOk && maxBlendStep > 0.25) {
          invContOk = false;
          audit.defects.push(`continuity: rappel-invert maxStep=${maxBlendStep.toFixed(3)}>0.25`);
        }
        if (!invContOk) audit.continuityPassed = false;
      }

      // 6b. 90° Corner Wrap (find an anchor + corner direction with a valid perpendicular target)
      let wrapAnchor: RappelAnchor | null = null;
      let wrapTarget: ReturnType<typeof findCornerWrapTarget> = null;
      let wrapCornerX = 0;
      let wrapCornerZ = 0;
      for (const a of map.rappels) {
        const b = getRappelWallBasis(a);
        const span = getRappelFacadeSpan(a, map.buildingBounds);
        for (const dir of [1, -1] as const) {
          const edgeLat = dir > 0 ? span.maxOffset : span.minOffset;
          const ex = a.x + b.rightX * edgeLat;
          const ez = a.z + b.rightZ * edgeLat;
          const w = findCornerWrapTarget(ex, ez, a, dir, map.rappels, map.buildingBounds);
          if (w) {
            wrapAnchor = a;
            wrapTarget = w;
            wrapCornerX = ex;
            wrapCornerZ = ez;
            break;
          }
        }
        if (wrapTarget) break;
      }
      if (!wrapAnchor || !wrapTarget) {
        cornerWrapOk = true; // no wrap-eligible corner on map
      } else {
        const wb = getRappelWallBasis(wrapAnchor);
        const wrapTr = {
          kind: 'corner_wrap' as const,
          startedAt: 1000,
          durationMs: RAPPEL_CORNER_WRAP_MS,
          startX: wrapCornerX,
          startY: 2.0,
          startZ: wrapCornerZ,
          ctrlX: wrapTarget.cornerX,
          ctrlY: 2.0,
          ctrlZ: wrapTarget.cornerZ,
          endX: wrapTarget.endX,
          endY: 2.0,
          endZ: wrapTarget.endZ,
          startYaw: wb.wallFacingYaw,
          endYaw: wrapTarget.endYaw,
          anchorId: wrapAnchor.id,
          targetAnchorId: wrapTarget.targetAnchor.id,
          rollDir: 1 as const,
        };
        checkRappelTransitionContinuity('rappel-wrap', wrapTr, 0.65, false, new Set());
        const midWrap = sampleRappelTransition(wrapTr, 1500);
        const ctxW = createCleanAuditSim(map.id);
        if (walkExteriorToPoint(ctxW, wrapCornerX, wrapCornerZ)) {
          // Attach at corner and climb to y=2.0
          let cy = wrapAnchor.bottomY;
          for (let i = 0; i < 16; i++) {
            cy = Math.min(2.0, cy + RAPPEL_WALK_SPEED * 0.05);
            sendMeasuredState(
              ctxW,
              {
                x: wrapCornerX,
                y: cy,
                z: wrapCornerZ,
                yaw: wb.wallFacingYaw,
                rappelling: true,
                rappelAnchorId: wrapAnchor.id,
              },
              audit,
              `rappel-wrap-prep:${wrapAnchor.id}`,
              false,
              false
            );
          }
          ctxW.now += 50;
          ctxW.sim.handleClientMessage(
            ctxW.playerId,
            {
              type: 'rappel_action',
              action: 'corner_wrap',
              targetAnchorId: wrapTarget.targetAnchor.id,
            },
            ctxW.now
          );
          const pWrapped = getPlayer(ctxW.sim, ctxW.playerId, ctxW.now);
          cornerWrapOk =
            isFinitePos(midWrap.x, midWrap.y, midWrap.z) &&
            pWrapped.rappelling &&
            pWrapped.rappelAnchorId === wrapTarget.targetAnchor.id;
        }
      }

      // 6c. Rooftop Crest-Over
      {
        const ctxC = createCleanAuditSim(map.id);
        const a = primaryAnchor;
        const b = getRappelWallBasis(a);
        const crestTr = {
          kind: 'crest_over' as const,
          startedAt: 2000,
          durationMs: RAPPEL_CREST_OVER_MS,
          startX: a.x,
          startY: a.topY,
          startZ: a.z,
          ctrlX: (a.x + a.topX) * 0.5,
          ctrlY: a.topY + 0.52,
          ctrlZ: (a.z + a.topZ) * 0.5,
          endX: a.topX,
          endY: a.topY,
          endZ: a.topZ,
          startYaw: b.wallFacingYaw,
          endYaw: b.wallFacingYaw,
          anchorId: a.id,
        };
        const midCrest = sampleRappelTransition(crestTr, 2350);
        checkRappelTransitionContinuity('rappel-crest', crestTr, 0.65, true, new Set());
        if (walkExteriorToPoint(ctxC, a.x, a.z)) {
          let cy = a.bottomY;
          const climbSteps = Math.ceil((a.topY - a.bottomY) / (RAPPEL_WALK_SPEED * 0.05)) + 2;
          for (let i = 0; i < climbSteps; i++) {
            cy = Math.min(a.topY, cy + RAPPEL_WALK_SPEED * 0.05);
            sendMeasuredState(
              ctxC,
              {
                x: a.x,
                y: cy,
                z: a.z,
                yaw: b.wallFacingYaw,
                rappelling: true,
                rappelAnchorId: a.id,
              },
              audit,
              `rappel-climb:${a.id}`,
              false,
              false
            );
          }
          // Step through crest-over arc and detach onto rooftop
          const arcSteps = Math.ceil(RAPPEL_CREST_OVER_MS / 50);
          for (let s = 1; s <= arcSteps; s++) {
            const pose = sampleRappelTransition(crestTr, 2000 + (s / arcSteps) * RAPPEL_CREST_OVER_MS);
            sendMeasuredState(
              ctxC,
              {
                x: pose.x,
                y: pose.y,
                z: pose.z,
                yaw: b.wallFacingYaw,
                rappelling: s < arcSteps,
                rappelAnchorId: s < arcSteps ? a.id : null,
              },
              audit,
              `rappel-crest:${a.id}`,
              false,
              s === arcSteps
            );
          }
          const pRoof = getPlayer(ctxC.sim, ctxC.playerId, ctxC.now);
          crestOverOk =
            midCrest.y > a.topY &&
            !pRoof.rappelling &&
            Math.abs(pRoof.y - a.topY) < 0.45 &&
            isFinitePos(pRoof.x, pRoof.y, pRoof.z);
        }
      }

      // 6d. Window Hot-Breach (find any anchor + aligned exterior window on this map)
      let winAnchor: RappelAnchor | null = null;
      let winMatch: ReturnType<typeof findAlignedRappelWindow> = null;
      let winAlignX = 0;
      let winAlignY = 0;
      let winAlignZ = 0;
      for (const a of map.rappels) {
        const b = getRappelWallBasis(a);
        const span = getRappelFacadeSpan(a, map.buildingBounds);
        for (const box of map.boxes) {
          if (box.kind !== 'glass' && box.kind !== 'barricade') continue;
          const bx = (box.minX + box.maxX) / 2;
          const bz = (box.minZ + box.maxZ) / 2;
          const lat = (bx - a.x) * b.rightX + (bz - a.z) * b.rightZ;
          if (lat < span.minOffset - 0.5 || lat > span.maxOffset + 0.5) continue;
          const clampedLat = Math.max(span.minOffset, Math.min(span.maxOffset, lat));
          const ax = a.x + b.rightX * clampedLat;
          const az = a.z + b.rightZ * clampedLat;
          const ay = Math.max(a.bottomY + 0.2, Math.min(a.topY - 0.2, box.minY - 0.2));
          const aligned = findAlignedRappelWindow(ax, ay, az, a, map.boxes, new Set(), map.ramps);
          if (aligned) {
            winAnchor = a;
            winMatch = aligned;
            winAlignX = ax;
            winAlignY = ay;
            winAlignZ = az;
            break;
          }
        }
        if (winMatch) break;
      }

      if (!winAnchor || !winMatch) {
        windowHotBreachOk = false;
        audit.defects.push(`rappel-win: no aligned exterior rappel window found on ${map.id}`);
      } else {
        const wb = getRappelWallBasis(winAnchor);
        const entryTr = {
          kind: 'window_entry' as const,
          startedAt: 5000,
          durationMs: RAPPEL_WINDOW_ENTRY_MS,
          startX: winAlignX,
          startY: winAlignY,
          startZ: winAlignZ,
          ctrlX: winAlignX + wb.nx * 0.85,
          ctrlY: winAlignY + 0.14,
          ctrlZ: winAlignZ + wb.nz * 0.85,
          endX: winMatch.landX,
          endY: winMatch.landY,
          endZ: winMatch.landZ,
          startYaw: wb.wallFacingYaw,
          endYaw: wb.wallFacingYaw,
          anchorId: winAnchor.id,
          windowId: winMatch.box.id,
          impactFired: false,
        };
        checkRappelTransitionContinuity(
          'rappel-win',
          { ...entryTr, impactFired: false },
          0.85,
          true,
          new Set([winMatch.box.id])
        );
        const smash = sampleRappelTransition(entryTr, 5450);
        const ctxH = createCleanAuditSim(map.id);
        if (walkExteriorToPoint(ctxH, winAlignX, winAlignZ)) {
          let cy = winAnchor.bottomY;
          const steps = Math.max(4, Math.ceil(Math.abs(winAlignY - cy) / (RAPPEL_WALK_SPEED * 0.05)) + 2);
          for (let i = 0; i < steps; i++) {
            cy = Math.min(winAlignY, cy + RAPPEL_WALK_SPEED * 0.05);
            sendMeasuredState(
              ctxH,
              {
                x: winAlignX,
                y: cy,
                z: winAlignZ,
                yaw: wb.wallFacingYaw,
                rappelling: true,
                rappelAnchorId: winAnchor.id,
              },
              audit,
              `rappel-win-prep:${winAnchor.id}`,
              false,
              false
            );
          }
          ctxH.now += 50;
          ctxH.sim.handleClientMessage(
            ctxH.playerId,
            { type: 'rappel_action', action: 'window_entry', windowId: winMatch.box.id },
            ctxH.now
          );
          const snapAfter = ctxH.sim.buildSnapshot(ctxH.now + 20);
          const pIn = snapAfter.players.find((p) => p.id === ctxH.playerId)!;
          const broken = snapAfter.destructibles.find((d) => d.id === winMatch!.box.id)?.broken === true;
          windowHotBreachOk =
            smash.shouldTriggerImpact &&
            !pIn.rappelling &&
            !pIn.eliminated &&
            broken &&
            isFinitePos(pIn.x, pIn.y, pIn.z);
        }
      }

      audit.rappelPassed =
        attachOk &&
        planarOk &&
        invertOk &&
        cornerWrapOk &&
        crestOverOk &&
        windowHotBreachOk &&
        zeroBoostOk;
      if (!audit.rappelPassed) {
        audit.maneuverFailures += 1;
        audit.defects.push(
          `rappel: attach=${attachOk} planar=${planarOk} invert=${invertOk} wrap=${cornerWrapOk} crest=${crestOverOk} win=${windowHotBreachOk} zeroBoost=${zeroBoostOk}`
        );
      }
    }
  }

  if (!audit.continuityPassed) {
    audit.maneuverFailures += 1;
  }

  return audit;
}

// ---------------------------------------------------------------------------
// PART C — Mechanics Edge-Case Audit (7 Checks)
// ---------------------------------------------------------------------------

function runMechanicsAudit(): MechanicsCheckResult[] {
  const results: MechanicsCheckResult[] = [];

  // Check 1: 1P/3P Lean Parity <= 2 cm
  {
    let maxCm = 0;
    let failReason = '';
    const stances: Array<{ label: string; crouching: boolean; prone: boolean }> = [
      { label: 'stand', crouching: false, prone: false },
      { label: 'crouch', crouching: true, prone: false },
      { label: 'prone', crouching: false, prone: true },
    ];
    const leans = [-1, 0, 1];
    const wallConfigs: Array<{ label: string; boxes: ArenaBox[] }> = [
      { label: 'open', boxes: [] },
      {
        label: 'wall',
        boxes: [
          {
            id: 'parity-wall',
            minX: 0.35,
            maxX: 1.35,
            minY: 0,
            maxY: 3,
            minZ: -5,
            maxZ: 5,
            kind: 'wall',
          },
        ],
      },
    ];

    for (const st of stances) {
      for (const lean of leans) {
        for (const wc of wallConfigs) {
          const eyeH = getEyeHeightForStance(st.crouching, st.prone);
          const camLean = computeLeanCameraOffset(0, 0, 0, 0, lean, eyeH, wc.boxes);
          const camEye = { x: camLean.x, y: eyeH + camLean.y, z: camLean.z };
          const authHead = computeAuthoritativeHeadPos(
            0,
            0,
            0,
            0,
            lean,
            st.crouching,
            st.prone,
            wc.boxes
          );
          const camDeltaCm =
            Math.hypot(camEye.x - authHead.x, camEye.y - authHead.y, camEye.z - authHead.z) * 100;
          if (camDeltaCm > maxCm) maxCm = camDeltaCm;
          if (camDeltaCm > 2.0 && !failReason) {
            failReason = `${st.label}/${lean}/${wc.label} 1P-vs-server=${camDeltaCm.toFixed(2)}cm`;
          }

          const pose = computeCombatantPose({
            stridePhase: 0,
            horizontalSpeed: 0,
            verticalVelocity: 0,
            spawnElapsedSec: 1,
            koElapsedSec: 0,
            isDead: false,
            lean,
            crouching: st.crouching,
            prone: st.prone,
            crouchBlend: st.crouching ? 1 : 0,
            proneBlend: st.prone ? 1 : 0,
            leanClampFactor: authHead.clampedLeanRatio,
          });
          const rigEye = computeRigHeadEyeWorldPos(pose, 0, 0, 0, 0);
          const rigDeltaCm =
            (st.prone
              ? Math.hypot(rigEye.x - authHead.x, rigEye.y - authHead.y)
              : Math.hypot(rigEye.x - authHead.x, rigEye.y - authHead.y, rigEye.z - authHead.z)) *
            100;
          if (rigDeltaCm > maxCm) maxCm = rigDeltaCm;
          if (rigDeltaCm > 2.0 && !failReason) {
            failReason = `${st.label}/${lean}/${wc.label} 3P-vs-server=${rigDeltaCm.toFixed(2)}cm`;
          }
        }
      }
    }
    results.push({
      name: '1P/3P Lean Parity <= 2 cm',
      pass: !failReason && maxCm <= 2.0,
      detail: failReason || `max delta ${maxCm.toFixed(2)} cm across 18 stance/lean/wall cases`,
    });
  }

  // Check 2: Recoil / ADS / +1 Chamber Reload
  {
    const stdRec = sampleWeaponRecoil('pulse', 1, { sight: 'holo', barrel: 'standard', grip: 'none' });
    const brakeVertRec = sampleWeaponRecoil('pulse', 1, {
      sight: 'holo',
      barrel: 'muzzle_brake',
      grip: 'vertical',
    });
    const compRec = sampleWeaponRecoil('pulse', 1, {
      sight: 'holo',
      barrel: 'compensator',
      grip: 'none',
    });
    const baseAds = computeEffectiveAdsMs('pulse', { sight: 'holo', barrel: 'standard', grip: 'none' });
    const angledAds = computeEffectiveAdsMs('pulse', { sight: 'holo', barrel: 'standard', grip: 'angled' });
    const optic2xAds = computeEffectiveAdsMs('pulse', { sight: 'optic_2x', barrel: 'standard', grip: 'none' });

    const ammoOk =
      getTacticalMaxAmmo('pulse', true) === 31 &&
      getTacticalMaxAmmo('rail', true) === 11 &&
      getTacticalMaxAmmo('sidearm', true) === 16 &&
      getTacticalMaxAmmo('scatter', true) === 8;
    const reloadDurOk =
      computeReloadDurationMs('pulse', 10) < computeReloadDurationMs('pulse', 0) &&
      computeReloadDurationMs('sidearm', 5) < computeReloadDurationMs('sidearm', 0);

    // Live ArenaSimulation tactical (+1 = 31) vs empty (30) reload
    const simReload = new ArenaSimulation(
      { broadcast: () => {}, sendToPlayer: () => {} },
      'tactical',
      'annex'
    );
    const rPid = simReload.joinPlayer(null, 'Reloader', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
    let rNow = Date.now() + 500;
    simReload.step(rNow);
    const me0 = getPlayer(simReload, rPid, rNow);
    // Fire 1 shot -> 30 remaining -> tactical reload -> 31
    rNow += 250;
    simReload.handleClientMessage(
      rPid,
      { type: 'shoot', origin: [me0.x, me0.y + 1.62, me0.z], dir: [-1, 0.2, 0], weapon: 'pulse' },
      rNow
    );
    const after1 = getPlayer(simReload, rPid, rNow + 10).energy;
    rNow += 50;
    simReload.handleClientMessage(rPid, { type: 'reload' }, rNow);
    rNow += TACTICAL_WEAPON_PROFILES.pulse.tacticalReloadMs + 100;
    simReload.step(rNow);
    const afterTacReload = getPlayer(simReload, rPid, rNow).energy;

    // Fire all 31 remaining shots -> 0 remaining (auto-triggers empty reload) -> 30
    for (let i = 0; i < 35; i++) {
      if (getPlayer(simReload, rPid, rNow).energy <= 0) break;
      rNow += 260;
      simReload.handleClientMessage(
        rPid,
        { type: 'shoot', origin: [me0.x, me0.y + 1.62, me0.z], dir: [-1, 0.2, 0], weapon: 'pulse' },
        rNow
      );
    }
    const atEmpty = getPlayer(simReload, rPid, rNow + 10).energy;
    rNow += TACTICAL_WEAPON_PROFILES.pulse.emptyReloadMs + 150;
    simReload.step(rNow);
    const afterEmptyReload = getPlayer(simReload, rPid, rNow).energy;

    const pass =
      brakeVertRec.pitchRad < stdRec.pitchRad &&
      Math.abs(compRec.yawRad) < Math.abs(stdRec.yawRad) &&
      angledAds < baseAds &&
      optic2xAds > baseAds &&
      ammoOk &&
      reloadDurOk &&
      after1 === 30 &&
      afterTacReload === 31 &&
      atEmpty === 0 &&
      afterEmptyReload === 30;

    results.push({
      name: 'Recoil / ADS / +1 Chamber Reload',
      pass,
      detail: pass
        ? `ADS angled=${angledAds}ms < base=${baseAds}ms < 2x=${optic2xAds}ms; tacReload=${afterTacReload}, emptyReload=${afterEmptyReload}`
        : `ammoOk=${ammoOk} reloadDurOk=${reloadDurOk} after1=${after1} tac=${afterTacReload} empty=${atEmpty}->${afterEmptyReload}`,
    });
  }

  // Check 3: Soft-Wall Penetration & Shaped Holes
  {
    const annex = getMapDefinition('annex');
    const softWall = annex.boxes.find((b) => b.kind === 'soft_wall')!;
    const cx = (softWall.minX + softWall.maxX) / 2;
    const cy = softWall.minY + 1.4;
    const cz = (softWall.minZ + softWall.maxZ) / 2;
    const spanX = softWall.maxX - softWall.minX;
    const spanZ = softWall.maxZ - softWall.minZ;
    const ox = spanX >= spanZ ? cx : cx - 2.0;
    const oz = spanX >= spanZ ? cz - 2.0 : cz;
    const dx = spanX >= spanZ ? 0 : 1;
    const dz = spanX >= spanZ ? 1 : 0;

    const dState: DestructibleState = {
      id: softWall.id,
      kind: 'soft_wall',
      hp: 160,
      maxHp: 160,
      broken: false,
      reinforced: false,
      holes: [],
    };
    const ray = raycastWithDestruction(
      ox,
      cy,
      oz,
      dx,
      0,
      dz,
      10,
      [softWall],
      new Set(),
      new Map([[softWall.id, dState]])
    );

    const bSpec = createHoleSpec('bullet');
    const mSpec = createHoleSpec('melee');
    const sSpec = createHoleSpec('shotgun');
    const iSpec = createHoleSpec('impact');
    const brSpec = createHoleSpec('breach');
    const hbSpec = createHoleSpec('hard_breach');

    const uv = worldPointToSurfaceUV(softWall, cx, softWall.minY + 1.1, cz);
    const breachHoles = addHoleToSurface([], uv.u, uv.v, 'breach', 'c3-br');
    const hardHoles = addHoleToSurface([], uv.u, uv.v, 'hard_breach', 'c3-hb');

    const pass =
      SOFT_PENETRATION_DAMAGE_MULT === 0.65 &&
      ray.hits.length === 1 &&
      ray.hits[0].isPenetrable &&
      ray.stopDist === 10 &&
      bSpec.radiusU < mSpec.radiusU &&
      mSpec.radiusU < sSpec.radiusU &&
      sSpec.radiusU < iSpec.radiusU &&
      brSpec.radiusV >= 1.1 &&
      hbSpec.radiusV >= 1.1 &&
      canPassThroughHoles(softWall, cx, softWall.minY, cz, 1.75, breachHoles) &&
      canPassThroughHoles(softWall, cx, softWall.minY, cz, 1.75, hardHoles);

    results.push({
      name: 'Soft-Wall Penetration & Shaped Holes',
      pass,
      detail: pass
        ? `0.65x soft pen, monotonic radii (${bSpec.radiusU}<${mSpec.radiusU}<${sSpec.radiusU}<${iSpec.radiusU}), breach/hard_breach standing pass-through OK`
        : `penMult=${SOFT_PENETRATION_DAMAGE_MULT}, hits=${ray.hits.length}, stopDist=${ray.stopDist}`,
    });
  }

  // Check 4: Reinforcement vs Hard-Breach Counters
  {
    const messages: ServerMessage[] = [];
    const sim = new ArenaSimulation(
      { broadcast: (m) => messages.push(m), sendToPlayer: () => {} },
      'tactical',
      'annex'
    );
    const defId = sim.joinPlayer(null, 'VoltDef', 'crimson', 'tactical', 'volt', { mapId: 'annex' });
    for (let i = 0; i < 5; i++) sim.joinPlayer(null, `CA${i}`, 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
    for (let i = 0; i < 4; i++) sim.joinPlayer(null, `CD${i}`, 'crimson', 'tactical', 'plate', { mapId: 'annex' });
    const map = sim.getMap();
    const softWall = map.boxes.find((b) => b.id === 'anx-soft-int2') ?? map.boxes.find((b) => b.kind === 'soft_wall')!;
    const wallW = softWall.maxX - softWall.minX;
    const wallD = softWall.maxZ - softWall.minZ;
    const wcx = (softWall.minX + softWall.maxX) / 2;
    const wcz = (softWall.minZ + softWall.maxZ) / 2;
    const standX = wallW > wallD ? wcx : softWall.maxX + 0.65;
    const standZ = wallW > wallD ? softWall.minZ - 0.65 : wcz;

    const ctx: AuditSimContext = { sim, playerId: defId, now: Date.now() + 500, messages };
    sim.step(ctx.now);
    walkDirectWaypoints(ctx, [
      [4, 0, -14],
      [standX, 0, standZ],
    ]);

    // Reinforce soft wall
    sim.handleClientMessage(defId, { type: 'interact', active: true }, ctx.now + 20);
    sim.step(ctx.now + 40);
    sim.step(ctx.now + 40 + TACTICAL_REINFORCE_MS + 100);
    sim.handleClientMessage(defId, { type: 'interact', active: false }, ctx.now + 40 + TACTICAL_REINFORCE_MS + 120);
    ctx.now += TACTICAL_REINFORCE_MS + 200;

    const snapReinf = sim.buildSnapshot(ctx.now);
    const reinforcedOk = snapReinf.destructibles.find((d) => d.id === softWall.id)?.reinforced === true;

    // Place shock_clamp onto reinforced wall -> verify isBoxElectrified
    const defP = snapReinf.players.find((p) => p.id === defId)!;
    const dirX = wcx - defP.x;
    const dirZ = wcz - defP.z;
    const dirLen = Math.hypot(dirX, dirZ) || 1;
    sim.handleClientMessage(
      defId,
      { type: 'gadget', origin: [defP.x, defP.y + 1.1, defP.z], dir: [dirX / dirLen, 0, dirZ / dirLen] },
      ctx.now + 40
    );
    ctx.now += 80;
    const snapElec = sim.buildSnapshot(ctx.now);
    const electrifiedOk = isBoxElectrified(softWall.id, snapElec.gadgets, ctx.now);

    // Standard breach blocked
    sim.triggerExplosion(wcx, softWall.minY + 0.5, wcz, 3.2, null, 'breach', ctx.now + 100);
    const blockedSoft = sim.buildSnapshot(ctx.now + 120).destructibles.find((d) => d.id === softWall.id)?.broken === false;

    // Thermic hard breach destroys reinforced wall
    sim.triggerExplosion(wcx, softWall.minY + 0.5, wcz, 3.2, null, 'thermic', ctx.now + 200);
    const brokeThermic = sim.buildSnapshot(ctx.now + 220).destructibles.find((d) => d.id === softWall.id)?.broken === true;

    const pass = reinforcedOk && electrifiedOk && blockedSoft && brokeThermic;
    results.push({
      name: 'Reinforcement vs Hard-Breach Counters',
      pass,
      detail: pass
        ? 'reinforced wall electrified by shock_clamp, blocked soft breach, broken by thermic'
        : `reinforced=${reinforcedOk} electrified=${electrifiedOk} blockedSoft=${blockedSoft} brokeThermic=${brokeThermic}`,
    });
  }

  // Check 5: DBNO / Revive / 1-Tap Headshot
  {
    const messages: ServerMessage[] = [];
    const sim = new ArenaSimulation(
      { broadcast: (m) => messages.push(m), sendToPlayer: () => {} },
      'tactical',
      'annex'
    );
    const t0 = Date.now();
    const attId = sim.joinPlayer(null, 'Shooter', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
    const defId = sim.joinPlayer(null, 'TargetDef', 'crimson', 'tactical', 'plate', { mapId: 'annex' });
    const medicId = sim.joinPlayer(null, 'MedicDef', 'crimson', 'tactical', 'mender', { mapId: 'annex' });
    for (let i = 0; i < 4; i++) sim.joinPlayer(null, `FillC${i}`, 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
    for (let i = 0; i < 3; i++) sim.joinPlayer(null, `FillR${i}`, 'crimson', 'tactical', 'rampart', { mapId: 'annex' });

    sim.handleClientMessage(attId, { type: 'select_spawn', spawnId: 'anx-c-balc' }, t0 + 10);
    sim.handleClientMessage(defId, { type: 'select_spawn', spawnId: 'anx-r-courtyard' }, t0 + 10);
    sim.handleClientMessage(medicId, { type: 'select_spawn', spawnId: 'anx-r-courtyard' }, t0 + 10);

    let now = t0 + TACTICAL_PREP_MS + 250;
    sim.step(now);

    const walkStraight = (pid: string, tx: number, tz: number) => {
      const map = sim.getMap();
      for (let i = 0; i < 120; i++) {
        const p = sim.buildSnapshot(now).players.find((pl) => pl.id === pid)!;
        const dx = tx - p.x;
        const dz = tz - p.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.35) break;
        const step = Math.min(d, 0.9);
        const nx = p.x + (dx / d) * step;
        const nz = p.z + (dz / d) * step;
        now += 160;
        sim.handleClientMessage(
          pid,
          {
            type: 'state',
            x: nx,
            y: groundHeightAt(nx, nz, p.y, map.boxes, map.ramps),
            z: nz,
            yaw: 0,
            pitch: 0,
            vx: 0,
            vz: 0,
            weapon: 'pulse',
          },
          now
        );
      }
    };

    walkStraight(defId, 34, 31);
    walkStraight(medicId, 35.2, 31);
    walkStraight(attId, 34, 34);

    const snap0 = sim.buildSnapshot(now + 10);
    const attPos = snap0.players.find((p) => p.id === attId)!;
    const defPos = snap0.players.find((p) => p.id === defId)!;
    const dx = defPos.x - attPos.x;
    const dz = defPos.z - attPos.z;
    const dyBody = defPos.y + 0.9 - (attPos.y + 1.62);
    const bLen = Math.hypot(dx, dyBody, dz) || 1;

    for (let i = 0; i < 24; i++) {
      now += 220;
      sim.handleClientMessage(
        attId,
        {
          type: 'shoot',
          origin: [attPos.x, attPos.y + 1.62, attPos.z],
          dir: [dx / bLen, dyBody / bLen, dz / bLen],
          weapon: 'pulse',
          ads: true,
        },
        now
      );
      if (sim.buildSnapshot(now).players.find((p) => p.id === defId)!.downed) break;
    }
    const dbnoOk =
      sim.buildSnapshot(now + 10).players.find((p) => p.id === defId)!.downed === true &&
      sim.buildSnapshot(now + 10).players.find((p) => p.id === defId)!.eliminated === false;

    // Teammate revive
    sim.handleClientMessage(medicId, { type: 'interact', active: true }, now + 40);
    sim.step(now + 50);
    sim.step(now + 50 + TACTICAL_REVIVE_MS + 100);
    sim.handleClientMessage(medicId, { type: 'interact', active: false }, now + 50 + TACTICAL_REVIVE_MS + 110);
    now += TACTICAL_REVIVE_MS + 200;
    const afterRev = sim.buildSnapshot(now).players.find((p) => p.id === defId)!;
    const reviveOk = !afterRev.downed && afterRev.hp >= 25;

    // 1-tap headshot -> instant elimination bypassing DBNO
    now += 3500;
    sim.step(now);
    const defStand = sim.buildSnapshot(now).players.find((p) => p.id === defId)!;
    sim.handleClientMessage(
      defId,
      {
        type: 'state',
        x: defStand.x,
        y: defStand.y,
        z: defStand.z,
        yaw: Math.PI,
        pitch: 0,
        vx: 0,
        vz: 0,
        weapon: 'pulse',
        crouching: false,
        prone: false,
      },
      now + 20
    );
    const attHs = sim.buildSnapshot(now + 20).players.find((p) => p.id === attId)!;
    const hx = defStand.x - attHs.x;
    const hy = defStand.y + 1.62 - (attHs.y + 1.62);
    const hz = defStand.z - attHs.z;
    const hLen = Math.hypot(hx, hy, hz) || 1;
    sim.handleClientMessage(
      attId,
      {
        type: 'shoot',
        origin: [attHs.x, attHs.y + 1.62, attHs.z],
        dir: [hx / hLen, hy / hLen, hz / hLen],
        weapon: 'pulse',
        ads: true,
      },
      now + 40
    );
    const hsAfter = sim.buildSnapshot(now + 60).players.find((p) => p.id === defId)!;
    const hsOk =
      hsAfter.eliminated &&
      messages.some((m) => m.type === 'elimination' && m.event.victimId === defId && m.event.headshot === true);

    const pass = dbnoOk && reviveOk && hsOk;
    results.push({
      name: 'DBNO / Revive / 1-Tap Headshot',
      pass,
      detail: pass
        ? 'body lethal -> DBNO -> teammate revive -> 1-tap headshot instant kill'
        : `dbnoOk=${dbnoOk} reviveOk=${reviveOk} hsOk=${hsOk}`,
    });
  }

  // Check 6: Camera / Drone LOS & Gadget Counters
  {
    const wall: ArenaBox = {
      id: 'los-wall',
      minX: -2,
      maxX: 2,
      minY: 0,
      maxY: 3,
      minZ: -4.25,
      maxZ: -3.75,
      kind: 'soft_wall',
    };
    const dummyBase: PlayerState = {
      id: 'e1',
      name: 'Enemy',
      team: 'crimson',
      isBot: true,
      archetype: 'striker',
      operatorId: 'plate',
      x: 0,
      y: 0,
      z: -2.5,
      yaw: 0,
      pitch: 0,
      vx: 0,
      vz: 0,
      crouching: false,
      prone: false,
      lean: 0,
      rappelling: false,
      rappelAnchorId: null,
      selectedSpawnId: null,
      hp: 100,
      maxHp: 100,
      shield: 0,
      maxShield: 0,
      weapon: 'pulse',
      energy: 30,
      reloadingUntil: 0,
      invulnUntil: 0,
      deadUntil: 0,
      eliminated: false,
      kills: 0,
      deaths: 0,
      score: 0,
      overchargeUntil: 0,
      windupUntil: 0,
      gadgetCharges: 2,
      maxGadgetCharges: 2,
      gadgetCooldownUntil: 0,
      breachCharges: 2,
      maxBreachCharges: 2,
      breachCooldownUntil: 0,
      shieldActiveUntil: 0,
      shieldDurability: 0,
      cloakUntil: 0,
      revealedUntil: 0,
      jammedUntil: 0,
      slowedUntil: 0,
      vestArmor: false,
      resilienceUntil: 0,
      reinforcements: 2,
      downed: false,
      downedUntil: 0,
    };
    const visible = findVisibleCameraTargets(
      0,
      2.0,
      0,
      0,
      -0.25,
      'cobalt',
      [dummyBase, { ...dummyBase, id: 'e2', z: -6.5 }],
      [wall],
      new Set(),
      1000
    );
    const camLosOk = visible.length === 1 && visible[0].id === 'e1';

    const intactMap = new Map<string, DestructibleState>([
      [wall.id, { id: wall.id, kind: 'soft_wall', hp: 160, maxHp: 160, broken: false, holes: [] }],
    ]);
    const blockedGadgetLos = hasGadgetLineOfSight(0, 1.2, -2.5, 0, 1.2, -5.5, [wall], new Set(), intactMap);
    const uv = worldPointToSurfaceUV(wall, 0, 1.2, -4.0);
    intactMap.get(wall.id)!.holes = addHoleToSurface([], uv.u, uv.v, 'shotgun', 'g-hole');
    const openGadgetLos = hasGadgetLineOfSight(0, 1.2, -2.5, 0, 1.2, -5.5, [wall], new Set(), intactMap);
    const gadgetLosOk = !blockedGadgetLos && openGadgetLos;

    // Live simulation: disruptor_node jams drone, interceptor_pylon intercepts projectile, emp_orb disables electronics
    const messages: ServerMessage[] = [];
    const sim = new ArenaSimulation(
      { broadcast: (m) => messages.push(m), sendToPlayer: () => {} },
      'tactical',
      'annex'
    );
    const staticId = sim.joinPlayer(null, 'StaticDef', 'crimson', 'tactical', 'static', { mapId: 'annex' });
    const siphonId = sim.joinPlayer(null, 'SiphonDef', 'crimson', 'tactical', 'siphon', { mapId: 'annex' });
    const veilId = sim.joinPlayer(null, 'VeilAtk', 'cobalt', 'tactical', 'veil', { mapId: 'annex' });
    const quellId = sim.joinPlayer(null, 'QuellAtk', 'cobalt', 'tactical', 'quell', { mapId: 'annex' });
    for (let i = 0; i < 3; i++) sim.joinPlayer(null, `FillA${i}`, 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
    for (let i = 0; i < 3; i++) sim.joinPlayer(null, `FillD${i}`, 'crimson', 'tactical', 'plate', { mapId: 'annex' });

    let now = Date.now() + 500;
    sim.step(now);
    now += TACTICAL_PREP_MS + 200;
    sim.step(now);

    const ctxS: AuditSimContext = { sim, playerId: staticId, now, messages };
    walkDirectWaypoints(ctxS, [
      [4, 0, -14],
      [0, 0, -14],
      [0, 0, 0],
    ]);
    const pStatic = getPlayer(sim, staticId, ctxS.now);
    sim.handleClientMessage(
      staticId,
      { type: 'gadget', origin: [pStatic.x, 1.4, pStatic.z], dir: [0, -0.6, 1] },
      ctxS.now + 40
    );
    ctxS.now += 80;

    const ctxV: AuditSimContext = { sim, playerId: veilId, now: ctxS.now, messages };
    walkDirectWaypoints(ctxV, [
      [-34, 0, 24],
      [0, 0, 24],
      [0, 0, 3],
    ]);
    // Deploy attacker spare drone near disruptor_node -> verify jammedUntil > now
    sim.handleClientMessage(veilId, { type: 'drone_deploy' }, ctxV.now + 40);
    ctxV.now += 120;
    sim.step(ctxV.now);
    const snapDrone = sim.buildSnapshot(ctxV.now);
    const droneJammedOk = snapDrone.tactical!.drones.some((d) => !d.destroyed && d.jammedUntil > ctxV.now);

    // Separate mini-sim for interceptor_pylon & emp_orb without disruptor_node locking attacker gadgets
    const pylonMsgs: ServerMessage[] = [];
    const simPylon = new ArenaSimulation(
      { broadcast: (m) => pylonMsgs.push(m), sendToPlayer: () => {} },
      'tactical',
      'annex'
    );
    const siph2 = simPylon.joinPlayer(null, 'Siph2', 'crimson', 'tactical', 'siphon', { mapId: 'annex' });
    const veil2 = simPylon.joinPlayer(null, 'Veil2', 'cobalt', 'tactical', 'veil', { mapId: 'annex' });
    const quel2 = simPylon.joinPlayer(null, 'Quel2', 'cobalt', 'tactical', 'quell', { mapId: 'annex' });
    for (let i = 0; i < 3; i++) simPylon.joinPlayer(null, `FA${i}`, 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
    for (let i = 0; i < 4; i++) simPylon.joinPlayer(null, `FD${i}`, 'crimson', 'tactical', 'plate', { mapId: 'annex' });
    let pNow = Date.now() + 500;
    simPylon.step(pNow);
    pNow += TACTICAL_PREP_MS + 200;
    simPylon.step(pNow);
    const ctxS2: AuditSimContext = { sim: simPylon, playerId: siph2, now: pNow, messages: pylonMsgs };
    walkDirectWaypoints(ctxS2, [
      [4, 0, -14],
      [0, 0, -14],
      [0, 0, 0],
    ]);
    const ps2 = getPlayer(simPylon, siph2, ctxS2.now);
    simPylon.handleClientMessage(siph2, { type: 'gadget', origin: [ps2.x, 1.4, ps2.z], dir: [0, -0.6, 1] }, ctxS2.now + 40);
    ctxS2.now += 80;
    const pylonBefore = simPylon.buildSnapshot(ctxS2.now).gadgets.find((g) => g.kind === 'interceptor_pylon');
    const chargesBefore = pylonBefore?.chargesLeft ?? 0;

    const ctxV2: AuditSimContext = { sim: simPylon, playerId: veil2, now: ctxS2.now, messages: pylonMsgs };
    walkDirectWaypoints(ctxV2, [
      [-34, 0, 24],
      [0, 0, 24],
      [0, 0, 3],
    ]);
    const pv2 = getPlayer(simPylon, veil2, ctxV2.now);
    // Fire 1 Veil canister -> Interceptor Pylon intercepts and decrements chargesLeft (2 -> 1)
    simPylon.handleClientMessage(veil2, { type: 'gadget', origin: [pv2.x, 1.4, pv2.z], dir: [0, -0.1, -1] }, ctxV2.now + 40);
    ctxV2.now += 100;
    simPylon.step(ctxV2.now);
    const pylonAfter = simPylon.buildSnapshot(ctxV2.now).gadgets.find((g) => g.kind === 'interceptor_pylon');
    const pylonInterceptOk = Boolean(pylonBefore && (!pylonAfter || pylonAfter.chargesLeft < chargesBefore));

    // Quell EMP orb disables Static's disruptor_node in the first sim (clear LOS, no pylon intercepting)
    const disruptorBefore = sim.buildSnapshot(ctxV.now).gadgets.find((g) => g.kind === 'disruptor_node');
    const ctxQ: AuditSimContext = { sim, playerId: quellId, now: ctxV.now, messages };
    walkDirectWaypoints(ctxQ, [
      [-34, 0, 24],
      [0, 0, 24],
      [0, 0, 8.2],
    ]);
    const pq = getPlayer(sim, quellId, ctxQ.now);
    sim.handleClientMessage(quellId, { type: 'gadget', origin: [pq.x, 1.4, pq.z], dir: [0, -0.15, -1] }, ctxQ.now + 40);
    ctxQ.now += 1100;
    sim.step(ctxQ.now);
    const empDisableOk =
      messages.some((m) => m.type === 'tactical_event' && m.kind === 'emp_disable') &&
      Boolean(disruptorBefore) &&
      !sim.buildSnapshot(ctxQ.now + 20).gadgets.some((g) => g.id === disruptorBefore?.id);

    void siphonId;
    void quel2;
    const pass = camLosOk && gadgetLosOk && droneJammedOk && pylonInterceptOk && empDisableOk;
    results.push({
      name: 'Camera / Drone LOS & Gadget Counters',
      pass,
      detail: pass
        ? 'cam LOS, gadget wall/hole LOS, disruptor drone jam, pylon intercept, and EMP disable all verified'
        : `camLos=${camLosOk} gadgetLos=${gadgetLosOk} droneJam=${droneJammedOk} pylon=${pylonInterceptOk} emp=${empDisableOk}`,
    });
  }

  // Check 7: Objective Win Checks & Classic Skirmish Guard
  {
    // 7a. Bomb Detonated
    let bombDetOk = false;
    {
      const ctx = createCleanAuditSim('annex');
      const snap0 = ctx.sim.buildSnapshot(ctx.now);
      const carrierId = snap0.tactical?.defuserCarrierId ?? ctx.playerId;
      ctx.playerId = carrierId;
      const siteA = snap0.tactical!.activeSites[0];
      if (navigatePlayerLegally(ctx, siteA.x, siteA.y, siteA.z, 1000, 1.2)) {
        ctx.sim.handleClientMessage(carrierId, { type: 'interact', active: true }, ctx.now + 20);
        ctx.sim.step(ctx.now + 50);
        ctx.now += TACTICAL_PLANT_MS + 150;
        ctx.sim.step(ctx.now);
        ctx.sim.handleClientMessage(carrierId, { type: 'interact', active: false }, ctx.now + 20);
        ctx.now += TACTICAL_DETONATE_MS + 250;
        ctx.sim.step(ctx.now);
        const snapEnd = ctx.sim.buildSnapshot(ctx.now);
        bombDetOk = snapEnd.tactical?.lastRoundOutcome?.reason === 'detonated';
      }
    }

    // 7b. Bomb Defused
    let bombDefOk = false;
    {
      const ctx = createCleanAuditSim('annex');
      const snap0 = ctx.sim.buildSnapshot(ctx.now);
      const carrierId = snap0.tactical?.defuserCarrierId ?? ctx.playerId;
      const defId = snap0.players.find((p) => p.team === 'crimson')!.id;
      const siteA = snap0.tactical!.activeSites[0];
      ctx.playerId = carrierId;
      if (navigatePlayerLegally(ctx, siteA.x, siteA.y, siteA.z, 1000, 1.2)) {
        ctx.sim.handleClientMessage(carrierId, { type: 'interact', active: true }, ctx.now + 20);
        ctx.sim.step(ctx.now + 50);
        ctx.now += TACTICAL_PLANT_MS + 150;
        ctx.sim.step(ctx.now);
        ctx.sim.handleClientMessage(carrierId, { type: 'interact', active: false }, ctx.now + 20);

        const plantPos = ctx.sim.buildSnapshot(ctx.now + 40).tactical?.plantPos;
        if (plantPos) {
          // Pick defender closest to plantPos and walk directly to the planted defuser
          const defs = ctx.sim
            .buildSnapshot(ctx.now + 40)
            .players.filter((p) => p.team === 'crimson' && !p.eliminated)
            .sort(
              (a, b) =>
                Math.hypot(a.x - plantPos[0], a.z - plantPos[2]) +
                Math.abs(a.y - plantPos[1]) * 4 -
                (Math.hypot(b.x - plantPos[0], b.z - plantPos[2]) + Math.abs(b.y - plantPos[1]) * 4)
            );
          const chosenDef = defs[0]?.id ?? defId;
          ctx.playerId = chosenDef;
          walkDirectWaypoints(ctx, [[plantPos[0], plantPos[1], plantPos[2]]]);
          ctx.sim.handleClientMessage(chosenDef, { type: 'interact', active: true }, ctx.now + 20);
          ctx.sim.step(ctx.now + 50);
          ctx.now += TACTICAL_DEFUSE_MS + 150;
          ctx.sim.step(ctx.now);
          const snapEnd = ctx.sim.buildSnapshot(ctx.now);
          bombDefOk = snapEnd.tactical?.lastRoundOutcome?.reason === 'defused';
        }
      }
    }

    // 7c. Secure Zone -> zone_secured
    let secureZoneOk = false;
    {
      const sim = new ArenaSimulation({ broadcast: () => {}, sendToPlayer: () => {} }, 'tactical', 'annex');
      sim.setCustomRules({
        ...getDefaultRulesForPlaylist('quick_match'),
        objectiveMode: 'secure_zone',
        prepSec: 15,
      });
      sim.initMatch('tactical', 'annex', false);
      const atkId = sim.joinPlayer(null, 'CapAtk', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
      for (let i = 0; i < 4; i++) sim.joinPlayer(null, `CA${i}`, 'cobalt', 'tactical', 'visor', { mapId: 'annex' });
      const defIds: string[] = [];
      for (let i = 0; i < 5; i++) {
        defIds.push(sim.joinPlayer(null, `CD${i}`, 'crimson', 'tactical', 'plate', { mapId: 'annex' }));
      }
      const ctx: AuditSimContext = { sim, playerId: atkId, now: Date.now() + 500, messages: [] };
      // Spawn defenders at East Courtyard so they do not passively contest Site A while idle
      for (const did of defIds) {
        sim.handleClientMessage(did, { type: 'select_spawn', spawnId: 'anx-r-courtyard' }, ctx.now + 10);
      }
      sim.step(ctx.now);
      ctx.now += 16_000;
      sim.step(ctx.now);
      const zone = sim.buildSnapshot(ctx.now).tactical?.secureZone;
      if (zone) {
        ctx.playerId = atkId;
        if (navigatePlayerLegally(ctx, zone.x, zone.y, zone.z, 1200, 1.5)) {
          for (let i = 0; i < Math.ceil((TACTICAL_SECURE_ZONE_SEC + 3) * 20); i++) {
            ctx.now += 50;
            sim.step(ctx.now);
            if (sim.buildSnapshot(ctx.now).tactical?.lastRoundOutcome?.reason === 'zone_secured') {
              secureZoneOk = true;
              break;
            }
          }
        }
      }
    }

    // 7d. VIP Extraction (hostage -> hostage_extracted)
    let hostageOk = false;
    {
      const sim = new ArenaSimulation({ broadcast: () => {}, sendToPlayer: () => {} }, 'tactical', 'annex');
      sim.setCustomRules({
        ...getDefaultRulesForPlaylist('quick_match'),
        objectiveMode: 'hostage',
        prepSec: 15,
      });
      sim.initMatch('tactical', 'annex', false);
      const atkId = sim.joinPlayer(null, 'VipAtk', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
      for (let i = 0; i < 4; i++) sim.joinPlayer(null, `HA${i}`, 'cobalt', 'tactical', 'visor', { mapId: 'annex' });
      for (let i = 0; i < 5; i++) sim.joinPlayer(null, `HD${i}`, 'crimson', 'tactical', 'plate', { mapId: 'annex' });
      const ctx: AuditSimContext = { sim, playerId: atkId, now: Date.now() + 500, messages: [] };
      sim.step(ctx.now);
      ctx.now += 16_000;
      sim.step(ctx.now);
      const h0 = sim.buildSnapshot(ctx.now).tactical?.hostage;
      if (h0 && navigatePlayerLegally(ctx, h0.x, h0.y, h0.z, 1000, 1.4)) {
        sim.handleClientMessage(atkId, { type: 'interact', active: true }, ctx.now + 20);
        sim.step(ctx.now + 50);
        ctx.now += TACTICAL_HOSTAGE_PICKUP_MS + 150;
        sim.step(ctx.now);
        sim.handleClientMessage(atkId, { type: 'interact', active: false }, ctx.now + 20);
        const hEscort = sim.buildSnapshot(ctx.now + 40).tactical?.hostage;
        if (hEscort?.status === 'escorted') {
          const [ex, ey, ez] = hEscort.extractPos;
          if (navigatePlayerLegally(ctx, ex, ey, ez, 1400, Math.max(1.2, hEscort.extractRadius - 0.5))) {
            ctx.now += 100;
            sim.step(ctx.now);
            hostageOk = sim.buildSnapshot(ctx.now).tactical?.lastRoundOutcome?.reason === 'hostage_extracted';
          }
        }
      }
    }

    // 7e. Classic Skirmish 8v8 Guard
    const classic = new ArenaSimulation({ broadcast: () => {}, sendToPlayer: () => {} }, 'classic', 'labyrinth');
    const cSnap = classic.buildSnapshot(Date.now());
    const classicOk = cSnap.mode === 'classic' && cSnap.players.length === 16 && cSnap.tactical === undefined;

    const pass = bombDetOk && bombDefOk && secureZoneOk && hostageOk && classicOk;
    results.push({
      name: 'Objective Win Checks & Classic Skirmish Guard',
      pass,
      detail: pass
        ? 'bomb detonated/defused, secure_zone, hostage_extracted, and Classic 8v8 (16 players, tactical=undefined) verified'
        : `det=${bombDetOk} def=${bombDefOk} zone=${secureZoneOk} hostage=${hostageOk} classic=${classicOk}`,
    });
  }

  return results;
}

// ---------------------------------------------------------------------------
// Reporting & Threshold Evaluation
// ---------------------------------------------------------------------------

function pct(n: number, d: number): string {
  return `${((n / Math.max(1, d)) * 100).toFixed(1)}%`;
}

function main(): void {
  const { rounds, maps } = parseArgs();
  const startedAt = Date.now();

  console.log(
    `\n=== PRISM ARENA: TACTICAL BREACH GAUNTLET (${rounds} rounds/map, ${maps.length} map${maps.length === 1 ? '' : 's'}) ===\n`
  );

  // Run Part A
  const telemetryList = maps.map((m) => simulateMapTelemetry(m, rounds));

  // Run Part B
  const movementList = maps.map((m) => runMovementStressAudit(m));

  // Run Part C
  const mechanicsList = runMechanicsAudit();

  // --- Print Part A Scorecard ---
  const scoreHeader = [
    'Map'.padEnd(11),
    'Rnds'.padStart(4),
    'ATK%'.padStart(6),
    'TmOut%'.padStart(6),
    'Plant%'.padStart(6),
    'DefAtt'.padStart(6),
    'Defus'.padStart(5),
    'Drone%'.padStart(6),
    'Reinf'.padStart(5),
    'Brch'.padStart(5),
    'AvgAct'.padStart(6),
    'Stuck%'.padStart(6),
    'FF/Sui'.padStart(6),
    'SimErr'.padStart(6),
  ].join(' | ');
  console.log('PART A — BOT TELEMETRY & BALANCE SCORECARD');
  console.log(scoreHeader);
  console.log('-'.repeat(scoreHeader.length));

  let totRounds = 0;
  let totAtk = 0;
  let totTmOut = 0;
  let totPlants = 0;
  let totDefAtt = 0;
  let totDefus = 0;
  let totDrone = 0;
  let totReinf = 0;
  let totBrch = 0;
  let totActSec = 0;
  let totNavTicks = 0;
  let totStuckTicks = 0;
  let totSelfBlast = 0;
  let totFfPen = 0;
  let totSimErr = 0;

  const failures: string[] = [];

  for (const s of telemetryList) {
    totRounds += s.rounds;
    totAtk += s.attackerWins;
    totTmOut += s.reasons.time_expired;
    totPlants += s.plants;
    totDefAtt += s.defuseAttempts;
    totDefus += s.defuses;
    totDrone += s.droneDiscoveries;
    totReinf += s.totalReinforcements;
    totBrch += s.wallsBreached;
    totActSec += s.totalActionSec;
    totNavTicks += s.navigatingTicks;
    totStuckTicks += s.stuckTicks;
    totSelfBlast += s.selfBlastSuicides;
    totFfPen += s.friendlyFirePenalties;
    const simErr = s.simNanCount + s.simOobCount + s.simClipCount;
    totSimErr += simErr;

    const atkRate = (s.attackerWins / Math.max(1, s.rounds)) * 100;
    const tmOutRate = (s.reasons.time_expired / Math.max(1, s.rounds)) * 100;
    const plantRate = (s.plants / Math.max(1, s.rounds)) * 100;
    const droneRate = (s.droneDiscoveries / Math.max(1, s.rounds)) * 100;
    const reinfAvg = s.totalReinforcements / Math.max(1, s.rounds);
    const brchAvg = s.wallsBreached / Math.max(1, s.rounds);
    const avgAct = s.totalActionSec / Math.max(1, s.rounds);
    const stuckRate = (s.stuckTicks / Math.max(1, s.navigatingTicks)) * 100;

    console.log(
      [
        s.mapId.padEnd(11),
        String(s.rounds).padStart(4),
        `${atkRate.toFixed(1)}%`.padStart(6),
        `${tmOutRate.toFixed(1)}%`.padStart(6),
        `${plantRate.toFixed(1)}%`.padStart(6),
        String(s.defuseAttempts).padStart(6),
        String(s.defuses).padStart(5),
        `${droneRate.toFixed(1)}%`.padStart(6),
        reinfAvg.toFixed(1).padStart(5),
        brchAvg.toFixed(1).padStart(5),
        `${avgAct.toFixed(1)}s`.padStart(6),
        `${stuckRate.toFixed(2)}%`.padStart(6),
        String(s.selfBlastSuicides).padStart(6),
        String(simErr).padStart(6),
      ].join(' | ')
    );

    // Strict per-map threshold checks
    if (stuckRate >= 3.0) {
      failures.push(`[${s.mapId}] Stuck Rate ${stuckRate.toFixed(2)}% >= 3.0% (${s.stuckTicks}/${s.navigatingTicks})`);
    }
    if (atkRate < 42.0 || atkRate > 58.0) {
      failures.push(`[${s.mapId}] ATK Win Rate ${atkRate.toFixed(1)}% outside 42.0%-58.0%`);
    }
    if (tmOutRate >= 12.0) {
      failures.push(`[${s.mapId}] Timeout Rate ${tmOutRate.toFixed(1)}% >= 12.0%`);
    }
    if (droneRate < 85.0) {
      failures.push(`[${s.mapId}] Drone Discovery ${droneRate.toFixed(1)}% < 85.0%`);
    }
    if (reinfAvg < 4.0) {
      failures.push(`[${s.mapId}] Reinforcements ${reinfAvg.toFixed(2)}/rnd < 4.0/rnd`);
    }
    if (brchAvg < 1.0) {
      failures.push(`[${s.mapId}] Breaches ${brchAvg.toFixed(2)}/rnd < 1.0/rnd`);
    }
    if (plantRate < 20.0) {
      failures.push(`[${s.mapId}] Active Bomb Plants ${plantRate.toFixed(1)}% < 20.0%`);
    }
    if (s.plants > 0 && s.defuseAttempts <= 0) {
      failures.push(`[${s.mapId}] Post-Plant Defuse Attempts 0 (with ${s.plants} plants)`);
    }
    if (s.selfBlastSuicides !== 0) {
      failures.push(`[${s.mapId}] Self-Blast/FF Suicides ${s.selfBlastSuicides} !== 0 (RFF penalties: ${s.friendlyFirePenalties})`);
    }
    if (avgAct < 35.0 || avgAct > 95.0) {
      failures.push(`[${s.mapId}] Action Pacing ${avgAct.toFixed(1)}s outside 35.0s-95.0s`);
    }
    if (simErr > 0) {
      failures.push(
        `[${s.mapId}] Sim Integrity Errors: NaN=${s.simNanCount} OOB=${s.simOobCount} Clip=${s.simClipCount}${s.clipSamples.length ? ` (${s.clipSamples[0]})` : ''}`
      );
    }
  }

  const overallAtk = (totAtk / Math.max(1, totRounds)) * 100;
  const overallStuck = (totStuckTicks / Math.max(1, totNavTicks)) * 100;
  console.log('-'.repeat(scoreHeader.length));
  console.log(
    [
      'OVERALL'.padEnd(11),
      String(totRounds).padStart(4),
      pct(totAtk, totRounds).padStart(6),
      pct(totTmOut, totRounds).padStart(6),
      pct(totPlants, totRounds).padStart(6),
      String(totDefAtt).padStart(6),
      String(totDefus).padStart(5),
      pct(totDrone, totRounds).padStart(6),
      (totReinf / Math.max(1, totRounds)).toFixed(1).padStart(5),
      (totBrch / Math.max(1, totRounds)).toFixed(1).padStart(5),
      `${(totActSec / Math.max(1, totRounds)).toFixed(1)}s`.padStart(6),
      `${overallStuck.toFixed(2)}%`.padStart(6),
      String(totSelfBlast).padStart(6),
      String(totSimErr).padStart(6),
    ].join(' | ')
  );
  if (totFfPen > 0) {
    console.log(`  (Friendly-fire RFF penalties logged across sim: ${totFfPen})`);
  }

  if (overallAtk < 45.0 || overallAtk > 55.0) {
    failures.push(`[OVERALL] ATK Win Rate ${overallAtk.toFixed(1)}% outside 45.0%-55.0%`);
  }
  if (totDefAtt <= 0) {
    failures.push(`[OVERALL] Post-Plant Defuse Attempts 0 (overall must be > 0)`);
  }

  // --- Print Part B Movement & Traversal Audit ---
  console.log('\nMOVEMENT & TRAVERSAL AUDIT');
  const movHeader = [
    'Map'.padEnd(11),
    'NaN'.padStart(4),
    'OOB/Clip'.padStart(8),
    'SnapBk'.padStart(6),
    'Fail'.padStart(4),
    'Ramps'.padStart(7),
    'Vault'.padStart(5),
    'Hatch'.padStart(5),
    'Breach'.padStart(6),
    'Vents'.padStart(7),
    'Rappel'.padStart(6),
    'Cont'.padStart(5),
  ].join(' | ');
  console.log(movHeader);
  console.log('-'.repeat(movHeader.length));

  for (const m of movementList) {
    console.log(
      [
        m.mapId.padEnd(11),
        String(m.nanCount).padStart(4),
        String(m.oobClipCount).padStart(8),
        String(m.snapBackCount).padStart(6),
        String(m.maneuverFailures).padStart(4),
        `${m.rampsPassed}/${m.rampsTotal}`.padStart(7),
        (m.vaultPassed ? 'PASS' : 'FAIL').padStart(5),
        (m.hatchPassed ? 'PASS' : 'FAIL').padStart(5),
        (m.breachHolePassed ? 'PASS' : 'FAIL').padStart(6),
        `${m.ventsPassed}/${m.ventsTotal}`.padStart(7),
        (m.rappelPassed ? 'PASS' : 'FAIL').padStart(6),
        (m.continuityPassed ? 'PASS' : 'FAIL').padStart(5),
      ].join(' | ')
    );
    if (
      m.nanCount > 0 ||
      m.oobClipCount > 0 ||
      m.snapBackCount > 0 ||
      m.maneuverFailures > 0 ||
      !m.continuityPassed
    ) {
      failures.push(
        `[${m.mapId}] Movement Audit: NaN=${m.nanCount} OOB/Clip=${m.oobClipCount} SnapBack=${m.snapBackCount} Failures=${m.maneuverFailures}`
      );
      for (const d of m.defects) {
        console.log(`    -> ${d}`);
      }
    }
  }

  // --- Print Part C Mechanics Audit ---
  console.log('\nMECHANICS AUDIT');
  const mechHeader = ['Check'.padEnd(44), 'Status'.padStart(6), 'Detail'].join(' | ');
  console.log(mechHeader);
  console.log('-'.repeat(Math.min(120, mechHeader.length + 40)));
  for (const c of mechanicsList) {
    console.log([c.name.padEnd(44), (c.pass ? 'PASS' : 'FAIL').padStart(6), c.detail].join(' | '));
    if (!c.pass) {
      failures.push(`[MECHANICS] ${c.name}: ${c.detail}`);
    }
  }

  // --- Print Top Defects Summary ---
  console.log('\nTOP DEFECTS SUMMARY');
  if (failures.length === 0) {
    console.log('  NONE — ALL GAUNTLET THRESHOLDS PASSED!');
  } else {
    for (const f of failures) {
      console.log(`  - ${f}`);
    }
  }

  // Print top stuck hotspots per map
  const allHotspots: StuckHotspot[] = [];
  for (const s of telemetryList) {
    for (const h of s.stuckHotspots.values()) {
      allHotspots.push(h);
    }
  }
  allHotspots.sort((a, b) => b.ticks - a.ticks);
  if (allHotspots.length > 0) {
    console.log('\nTOP BOT STUCK HOTSPOTS (1m grid buckets):');
    for (const h of allHotspots.slice(0, 12)) {
      console.log(
        `  (${h.mapId}, ${h.side}, x=${h.x}, y=${h.y}, z=${h.z}, ticks=${h.ticks}, bot=${h.botName})`
      );
    }
  }

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(2);
  console.log(
    `\nGauntlet completed in ${elapsedSec}s — Result: ${failures.length === 0 ? 'PASS (exit 0)' : `FAIL (${failures.length} threshold violation${failures.length === 1 ? '' : 's'}, exit 1)`}\n`
  );
  process.exit(failures.length === 0 ? 0 : 1);
}

main();
