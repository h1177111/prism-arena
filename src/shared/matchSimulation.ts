import {
  BASE_MOVE_SPEED,
  CROUCH_SPEED_MULTIPLIER,
  GRAVITY,
  HEAD_HITBOX_HALF_EXTENT,
  PLAYER_EYE_HEIGHT,
  PRONE_SPEED_MULTIPLIER,
  RAPPEL_CLIMB_SPEED,
  SPRINT_MULTIPLIER,
  clampToPrepStagingPosition,
  computeAuthoritativeHeadPos,
  computeDamageBreakdown,
  computeLeanCameraOffset,
  computeLeaningHitboxCenter,
  computeSpawnOffsetForIndex,
  findObjectiveSiteAt,
  findOpenSteeringDirection,
  getEyeHeightForStance,
  getHitboxHeightForStance,
  getMapNavStep,
  getTeamSpawnPool,
  groundHeightAt,
  hasLineOfSight,
  hasLineOfSightWithHoles,
  rayIntersectsBox,
  rayIntersectsOrientedBarricade,
  rayIntersectsPlayerHitbox,
  rayIntersectsSphere,
  raycastArenaWalls,
  raycastArenaWallsWithHit,
  resolveHorizontalCollision,
  yawToForward,
} from './arena.ts';
import {
  SOFT_PENETRATION_DAMAGE_MULT,
  addHoleToSurface,
  computeOpenAreaRatio,
  isSoftDestructibleKind,
  raycastWithDestruction,
  worldPointToSurfaceUV,
} from './destruction.ts';
import {
  evaluateGadgetPlacement,
  hasGadgetLineOfSight,
  isDefenderPickupableGadget,
} from './gadgets.ts';
import {
  BARREL_SPECS,
  DEFAULT_ATTACHMENTS,
  TACTICAL_WEAPON_PROFILES,
  classifyHitZone,
  computeRangeFalloff,
  computeReloadDurationMs,
  getMovementNoiseRadius,
  getTacticalMaxAmmo,
  sanitizeAttachments,
  type HitZone,
  type WeaponAttachments,
} from './gunplay.ts';
import {
  DRONE_JUMP_COOLDOWN_MS,
  DRONE_MAX_HP,
  FIXED_CAM_MAX_HP,
  PLACEABLE_CAM_MAX_HP,
  stepDronePhysics,
  type CameraState,
  type DroneControlInput,
  type DroneState,
} from './intel.ts';
import { LagCompensationHistory, MAX_LAG_COMP_MS } from './lagCompensation.ts';
import { getMapSecurityCameras } from './siegeCameras.ts';
import { validateClientMessage } from './validation.ts';
import {
  DEFAULT_MAP_ID,
  MAP_LIST,
  getMapDefinition,
  isValidMapId,
  type MapDefinition,
  type NavNode,
  type ObjectiveSite,
  type ObjectiveSitePair,
} from './maps.ts';
import {
  ATTACKER_DEFAULT_POOL,
  DEFENDER_DEFAULT_POOL,
  OPERATORS,
  getOperatorPrimaryOptions,
  getSecondaryGadgetOptions,
  isOperatorAllowedForSide,
  isValidOperatorId,
  resolveOperatorForSide,
  type OperatorId,
} from './operators.ts';
import {
  RAPPEL_SPRINT_SPEED,
  getRappelFacadeSpan,
  getRappelWallBasis,
} from './rappel.ts';
import {
  getDefaultRulesForPlaylist,
  sanitizeCustomMatchRules,
  type CustomMatchRules,
  type MatchCompletionSummary,
} from './progression.ts';
import {
  WEAPONS,
  type BotArchetype,
  type ClientMessage,
  type DeployedGadgetState,
  type DestructibleState,
  type GadgetKind,
  type EliminationEvent,
  type GameMode,
  type LobbyStage,
  type MapId,
  type MapVoteTally,
  type MatchSnapshot,
  type PickupState,
  type PlayerState,
  type RoundOutcomeSnapshot,
  type RoundPhase,
  type RoundWinReason,
  type SecondaryGadgetId,
  type ServerMessage,
  type SiteVoteTally,
  type SonarPingSnapshot,
  type TacticalPingSnapshot,
  type TacticalSide,
  type TacticalStateSnapshot,
  type TeamId,
  type WallHole,
  type WeaponId,
} from './types.ts';

const round1 = (v: number): number => Math.round(v * 10) / 10;
const round2 = (v: number): number => Math.round(v * 100) / 100;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;

const ELECTRONIC_GADGET_KINDS = new Set<GadgetKind>([
  'shock_clamp',
  'disruptor_node',
  'arc_coil',
  'interceptor_pylon',
  'trip_mine',
  'cryo_valve',
]);

const interiorNavNodesCache = new WeakMap<MapDefinition, readonly NavNode[]>();

export const TARGET_TEAM_SIZE = 8; // Classic Skirmish 8v8 = 16 combatants
export const TACTICAL_TEAM_SIZE = 5; // Tactical Breach 5v5 = 10 combatants
export const MATCH_DURATION_SEC = 240;
export const TARGET_SCORE = 50;

export const TACTICAL_TARGET_ROUNDS = 4;
export const TACTICAL_OVERTIME_TARGET_ROUNDS = 5;
export const TACTICAL_SIDE_SWAP_ROUND = 3;
export const TACTICAL_PREP_MS = 45000;
export const TACTICAL_ACTION_MS = 180000;
export const TACTICAL_ROUND_END_MS = 4500;
export const TACTICAL_DETONATE_MS = 45000;
export const TACTICAL_PLANT_MS = 7000;
export const TACTICAL_DEFUSE_MS = 7000;
export const TACTICAL_REINFORCE_MS = 4500;
export const TACTICAL_REINFORCEMENT_POOL = 10;
export const TACTICAL_BARRICADE_MS = 1000;
export const TACTICAL_REVIVE_MS = 4000;
export const TACTICAL_SELF_REVIVE_MS = 5000;
export const TACTICAL_HOSTAGE_PICKUP_MS = 2500;
export const TACTICAL_SECURE_ZONE_SEC = 12;
export const TACTICAL_DBNO_BLEED_MS = 30000;
export const TACTICAL_PING_MS = 6000;
export const MELEE_COOLDOWN_MS = 650;
export const MELEE_RANGE = 2.35;
export const MELEE_DAMAGE = 85;

export const MAP_VOTE_MS = 14000;
export const OPERATOR_BAN_MS = 14000;
export const DEPLOY_SELECT_MS = 15000;

const RESPAWN_MS = 3000;
const SPAWN_INVULN_MS = 1600;
const PICKUP_RESPAWN_MS = 14000;

const BOT_NAMES_COBALT = [
  'Kestrel-01',
  'Vortex-02',
  'Prism-03',
  'Ward-04',
  'Cygnus-05',
  'Helios-06',
  'Spectre-07',
  'Nova-08',
];

const BOT_NAMES_CRIMSON = [
  'Pyre-01',
  'Talon-02',
  'Viper-03',
  'Ember-04',
  'Rift-05',
  'Onyx-06',
  'Vector-07',
  'Apex-08',
];

type BotTacticalRole = 'entry' | 'flanker' | 'support' | 'anchor' | 'roamer';

interface BotBrain {
  archetype: BotArchetype;
  role: BotTacticalRole;
  strafeDir: number;
  nextDecisionAt: number;
  goalX: number;
  goalY: number;
  goalZ: number;
  waypointX: number;
  waypointY: number;
  waypointZ: number;
  repathAt: number;
  nextScanAt: number;
  cachedClosestId: string | null;
  cachedVisibleId: string | null;
  lastCheckX: number;
  lastCheckZ: number;
  stuckTicks: number;
  lastProgressAt: number;
  lastProgressX: number;
  lastProgressZ: number;
  consecutiveStucks: number;
  escapeUntil: number;
  escapeDirX: number;
  escapeDirZ: number;
  nextStanceCheckAt: number;
  lastFireAt: number;
  pendingTargetId: string | null;
  spottedTargetId: string | null;
  aimReadyAt: number;
  nextGadgetAt: number;
  nextBreachAt: number;
  channelingObjective: boolean;
  // Combat memory, cover-seeking & angle-holding
  lastKnownEnemyX: number;
  lastKnownEnemyY: number;
  lastKnownEnemyZ: number;
  lastSeenAt: number;
  alertUntil: number;
  threatId: string | null;
  retreatUntil: number;
  coverDirX: number;
  coverDirZ: number;
  holdYaw: number;
  burstRemaining: number;
  burstPauseUntil: number;
}

function assignBotRole(isAttacker: boolean, rank: number, archetype: BotArchetype): BotTacticalRole {
  if (isAttacker) {
    if (archetype === 'bastion') return 'support';
    if (rank % 3 === 1) return 'flanker';
    if (rank % 3 === 2) return 'support';
    return 'entry';
  }
  if (archetype === 'striker' && rank % 2 === 1) return 'roamer';
  return rank % 3 === 2 ? 'roamer' : 'anchor';
}

function turnTowardYaw(current: number, target: number, maxStep: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (Math.abs(diff) <= maxStep) return target;
  return current + Math.sign(diff) * maxStep;
}

interface InternalPlayer extends PlayerState {
  lastFireAt: number;
  lastMeleeAt: number;
  lastStateAt: number;
  lastCamScanAt: number;
  airborneSince: number;
  jumpOriginY: number;
  weaponEnergy: Record<WeaponId, number>;
  reloadTargetAmmo: number;
  disconnected: boolean;
  secondaryGadget: SecondaryGadgetId;
  selectedWeapon?: WeaponId;
  plants: number;
  defuses: number;
  outsideSince: number;
  lastRunoutBroadcastAt: number;
  outsideDetected: boolean;
  attachments: WeaponAttachments;
  reverseFriendlyFire: boolean;
  friendlyDamageDealt: number;
  rappelInverted: boolean;
  sprinting: boolean;
  sprintEndedAt: number;
  stanching: boolean;
  droneCharges: number;
  placeableCameras: number;
  flashedUntil: number;
  lastChatAt: number;
  downedById: string | null;
  downedByName: string;
  bot?: BotBrain;
  spawnIndex: number;
  pendingOperatorId?: OperatorId;
}

function makeFullWeaponEnergy(tactical = false): Record<WeaponId, number> {
  if (tactical) {
    return {
      pulse: getTacticalMaxAmmo('pulse', true),
      scatter: getTacticalMaxAmmo('scatter', true),
      rail: getTacticalMaxAmmo('rail', true),
      sidearm: getTacticalMaxAmmo('sidearm', true),
    };
  }
  return {
    pulse: WEAPONS.pulse.maxEnergy,
    scatter: WEAPONS.scatter.maxEnergy,
    rail: WEAPONS.rail.maxEnergy,
    sidearm: WEAPONS.sidearm.maxEnergy,
  };
}

interface InternalGadget extends DeployedGadgetState {
  nextTriggerAt: number;
}

interface ActiveChannel {
  action: 'plant' | 'defuse' | 'reinforce' | 'barricade' | 'revive' | 'self_revive' | 'hostage_pickup';
  playerId: string;
  siteId: string;
  targetId?: string;
  startedAt: number;
  anchorX: number;
  anchorZ: number;
  reservedReinforcement?: boolean;
}

interface BotVoteSchedule {
  botName: string;
  mapId: MapId;
  castAt: number;
}

interface TeamBlackboard {
  executeSiteIdx: number;
  calloutX: number;
  calloutY: number;
  calloutZ: number;
  calloutAt: number;
  calloutTargetId: string | null;
}

export interface ArenaSimulationSink {
  sendToPlayer: (playerId: string, msg: ServerMessage) => void;
  broadcast: (msg: ServerMessage) => void;
}

export class ArenaSimulation {
  private sink: ArenaSimulationSink;
  private mode: GameMode = 'tactical';
  private mapId: MapId = DEFAULT_MAP_ID;
  private players = new Map<string, InternalPlayer>();
  private pickups: PickupState[] = [];
  private gadgets: InternalGadget[] = [];
  private destructibles = new Map<string, DestructibleState>();
  private brokenIds = new Set<string>();
  private reinforcedIds = new Set<string>();
  private destructibleHolesCache = new Map<string, readonly WallHole[]>();
  private destructiblesSnapshotCache: DestructibleState[] | null = null;
  private lobbyStaticCache: {
    votes: MapVoteTally[];
    humanVoteMapId: MapId | null;
    bannedOperators: OperatorId[];
    banVotes: { attacker: Record<string, number>; defender: Record<string, number> };
    humanBanVote: OperatorId | null;
    siteVotes: SiteVoteTally[];
    selectedSitePairId: string;
    winningMapId: MapId;
  } | null = null;
  private tickHasHumanAttacker = false;
  private tickHasHumanDefender = false;
  private stateVersion = 0;
  private cachedTickNow = -1;
  private cachedTickVersion = -1;
  private cachedBaseSnapshot: MatchSnapshot | null = null;
  private cachedTeamLosVisible: Record<TeamId, Set<string>> | null = null;
  private drones: DroneState[] = [];
  private droneInputs = new Map<string, DroneControlInput>();
  private cameras: CameraState[] = [];
  private identifiedByTeam: Record<TeamId, Set<string>> = {
    cobalt: new Set(),
    crimson: new Set(),
  };
  private playerReports: Array<{
    reporterId: string;
    targetPlayerId: string;
    reason: string;
    timestamp: number;
  }> = [];
  private sonarPulses: SonarPingSnapshot[] = [];
  private interactHeld = new Map<string, boolean>();

  private teamScores: { cobalt: number; crimson: number } = { cobalt: 0, crimson: 0 };
  private roundScores: { cobalt: number; crimson: number } = { cobalt: 0, crimson: 0 };
  private phase: 'active' | 'ended' = 'active';
  private winner: TeamId | 'draw' | undefined = undefined;
  private matchId = 1;
  private matchEndsAt = Date.now() + MATCH_DURATION_SEC * 1000;

  // Siege Lobby state (Map Vote -> Operator Ban -> Site/Spawn/Loadout Select -> Live)
  private siegeLobbyEnabled = false;
  private lobbyStage: LobbyStage = 'live';
  private lobbyStageEndsAt = 0;
  private humanVotes = new Map<string, MapId>();
  private botVotes = new Map<string, MapId>();
  private botVoteSchedule: BotVoteSchedule[] = [];
  private bannedOperators = new Set<OperatorId>();
  private humanBanVotes = new Map<string, OperatorId>();
  private botBanVotes = new Map<string, OperatorId>();
  private siteVotes = new Map<string, string>();

  // Tactical Breach state
  private roundNumber = 1;
  private winTargetRounds = TACTICAL_TARGET_ROUNDS;
  private overtime = false;
  private attackingTeam: TeamId = 'cobalt';
  private defendingTeam: TeamId = 'crimson';
  private roundPhase: RoundPhase = 'prep';
  private phaseEndsAt = Date.now() + TACTICAL_PREP_MS;
  private activeSitePairId = '';
  private lockedSitePairIds = new Set<string>();
  private objectivesDiscovered = false;
  private defuserCarrierId: string | null = null;
  private droppedDefuserPos: [number, number, number] | null = null;
  private droppedDefuserIgnoreId: string | null = null;
  private droppedDefuserIgnoreUntil = 0;
  private plantedSiteId: string | null = null;
  private plantPos: [number, number, number] | null = null;
  private detonateAt = 0;
  private activeChannel: ActiveChannel | null = null;
  private botReinforceChannels = new Map<
    string,
    { targetId: string; startedAt: number; anchorX: number; anchorZ: number; reserved: boolean }
  >();
  private roundSiteSeed = Math.floor(Math.random() * 16);
  private defenderReinforcementPool = TACTICAL_REINFORCEMENT_POOL;
  private lastRoundOutcome: RoundOutcomeSnapshot | null = null;
  private roundHistory: RoundOutcomeSnapshot[] = [];
  private rematchVoters = new Set<string>();
  private surrenderVoters = new Map<TeamId, Set<string>>();
  private rules: CustomMatchRules = getDefaultRulesForPlaylist('unranked');
  private onMatchComplete?: (summary: MatchCompletionSummary) => void;
  private reportedMatchId = 0;
  private headshotsByPlayer = new Map<string, number>();
  private wallsBreachedByPlayer = new Map<string, number>();
  private secureProgress = 0;
  private secureContested = false;
  private secureSecuringTeam: TeamId | null = null;
  private hostageState: {
    x: number;
    y: number;
    z: number;
    carrierId: string | null;
    status: 'waiting' | 'escorted' | 'extracted';
    extractPos: [number, number, number];
    extractRadius: number;
  } | null = null;
  private tacticalPings: TacticalPingSnapshot[] = [];

  private nextEntitySeq = 1;
  private lastTickAt = Date.now();
  private lagHistory = new LagCompensationHistory();
  private roomMeta: {
    roomCode?: string;
    isPrivate?: boolean;
    hostPlayerId?: string | null;
    roomLocked?: boolean;
  } = {};
  private botAttackWindowResetAt = 0;
  private botAttacksInWindow = 0;
  private activeSmokes: InternalGadget[] = [];
  private teamBlackboards: Record<TeamId, TeamBlackboard> = {
    cobalt: { executeSiteIdx: 0, calloutX: 0, calloutY: 0, calloutZ: 0, calloutAt: 0, calloutTargetId: null },
    crimson: { executeSiteIdx: 0, calloutX: 0, calloutY: 0, calloutZ: 0, calloutAt: 0, calloutTargetId: null },
  };

  constructor(
    sink: ArenaSimulationSink,
    initialMode: GameMode = 'tactical',
    initialMapId: MapId = DEFAULT_MAP_ID
  ) {
    this.sink = sink;
    this.mode = initialMode;
    this.mapId = isValidMapId(initialMapId) ? initialMapId : DEFAULT_MAP_ID;
    this.initMatch(this.mode, this.mapId, false);
  }

  public getMode(): GameMode {
    return this.mode;
  }

  public getMap(): MapDefinition {
    return getMapDefinition(this.mapId);
  }

  public setRoomMeta(meta: {
    roomCode?: string;
    isPrivate?: boolean;
    hostPlayerId?: string | null;
    roomLocked?: boolean;
  }): void {
    this.stateVersion++;
    this.roomMeta = { ...meta };
  }

  public setPlayerDisconnected(playerId: string, disconnected: boolean): void {
    this.stateVersion++;
    const p = this.players.get(playerId);
    if (!p) return;
    p.disconnected = disconnected;
    if (disconnected) {
      this.interactHeld.delete(playerId);
      if (this.activeChannel?.playerId === playerId) {
        this.cancelActiveChannel();
      }
    }
  }

  public swapPlayerTeam(playerId: string, now = Date.now()): void {
    this.stateVersion++;
    const p = this.players.get(playerId);
    if (!p) return;
    p.team = p.team === 'cobalt' ? 'crimson' : 'cobalt';
    p.selectedSpawnId = null;
    this.respawnPlayer(p, undefined, now);
    this.rebalanceBots();
  }

  public forceStartFromLobby(now = Date.now()): void {
    this.stateVersion++;
    this.lobbyStaticCache = null;
    if (this.lobbyStage === 'map_vote') {
      this.mapId = this.computeWinningMap();
      this.resetMapEntities(now);
      this.finalizeDeployAndGoLive(now);
    } else if (this.lobbyStage === 'operator_ban') {
      this.finalizeOperatorBans(now);
      this.finalizeDeployAndGoLive(now);
    } else if (this.lobbyStage === 'deploy_select') {
      this.finalizeDeployAndGoLive(now);
    }
  }

  private getActiveSitePair(): ObjectiveSitePair {
    const map = this.getMap();
    return map.sitePairs.find((p) => p.id === this.activeSitePairId) ?? map.sitePairs[0];
  }

  private getActiveObjectiveSites(): ObjectiveSite[] {
    const map = this.getMap();
    if (this.mode === 'tactical' && map.sitePairs.length > 0) {
      return this.getActiveSitePair().sites;
    }
    return map.objectiveSites;
  }

  private isOutsideBuilding(map: MapDefinition, x: number, z: number): boolean {
    if (!map.buildingBounds) return false;
    const b = map.buildingBounds;
    return x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ;
  }

  private pickUnbannedOperator(preferred: OperatorId, isAttacker: boolean): OperatorId {
    if (this.mode === 'tactical') {
      return resolveOperatorForSide(preferred, isAttacker, this.bannedOperators);
    }
    if (!this.bannedOperators.has(preferred)) return preferred;
    const pool = isAttacker ? ATTACKER_DEFAULT_POOL : DEFENDER_DEFAULT_POOL;
    return pool.find((id) => !this.bannedOperators.has(id)) ?? preferred;
  }

  private dropDefuserForPlayer(player: InternalPlayer, now: number): void {
    if (this.mode !== 'tactical' || this.plantedSiteId) return;
    if (this.defuserCarrierId !== player.id) return;
    this.defuserCarrierId = null;
    this.droppedDefuserPos = [
      round2(player.x),
      round2(player.y),
      round2(player.z),
    ];
    this.droppedDefuserIgnoreId = player.id;
    this.droppedDefuserIgnoreUntil = now + 1800;
    if (this.activeChannel?.playerId === player.id && this.activeChannel.action === 'plant') {
      this.activeChannel = null;
    }
    this.sink.broadcast({
      type: 'tactical_event',
      kind: 'defuser_dropped',
      team: this.attackingTeam,
      playerId: player.id,
      x: this.droppedDefuserPos[0],
      y: this.droppedDefuserPos[1] + 0.3,
      z: this.droppedDefuserPos[2],
      label: 'Defuser Dropped',
    });
    void now;
  }

  private assignDefuserCarrier(): void {
    this.droppedDefuserPos = null;
    if (this.mode !== 'tactical') {
      this.defuserCarrierId = null;
      return;
    }
    const attackers = Array.from(this.players.values()).filter(
      (p) => p.team === this.attackingTeam && !p.eliminated
    );
    const humanAttacker = attackers.find((p) => !p.isBot && !p.disconnected);
    this.defuserCarrierId = (humanAttacker ?? attackers[0])?.id ?? null;
  }

  public setCustomRules(raw?: Partial<CustomMatchRules> | null): void {
    this.stateVersion++;
    this.rules = sanitizeCustomMatchRules(raw);
    if (!this.rules.mapPool.includes(this.mapId)) {
      this.mapId = this.rules.mapPool[0] ?? DEFAULT_MAP_ID;
    }
  }

  public getCustomRules(): CustomMatchRules {
    return { ...this.rules, mapPool: [...this.rules.mapPool] };
  }

  public setOnMatchComplete(cb: ((summary: MatchCompletionSummary) => void) | undefined): void {
    this.onMatchComplete = cb;
  }

  private getEffectivePrepMs(): number {
    return this.mode === 'tactical' ? this.rules.prepSec * 1000 : TACTICAL_PREP_MS;
  }

  private getEffectiveActionMs(): number {
    return this.mode === 'tactical' ? this.rules.actionSec * 1000 : TACTICAL_ACTION_MS;
  }

  private getEffectivePlantMs(): number {
    return this.mode === 'tactical' ? this.rules.plantSec * 1000 : TACTICAL_PLANT_MS;
  }

  private emitMatchCompleteIfNeeded(): void {
    if (this.phase !== 'ended' || this.reportedMatchId === this.matchId) return;
    this.reportedMatchId = this.matchId;
    if (!this.onMatchComplete) return;
    const summary: MatchCompletionSummary = {
      matchId: this.matchId,
      mode: this.mode,
      playlist: this.mode === 'classic' ? 'classic' : this.rules.playlist,
      objectiveMode: this.rules.objectiveMode,
      mapId: this.mapId,
      players: Array.from(this.players.values()).map((p) => {
        const won = this.winner === p.team;
        const draw = this.winner === 'draw';
        const roundsWon =
          this.mode === 'tactical'
            ? p.team === 'cobalt'
              ? this.roundScores.cobalt
              : this.roundScores.crimson
            : p.team === 'cobalt'
              ? this.teamScores.cobalt
              : this.teamScores.crimson;
        const roundsLost =
          this.mode === 'tactical'
            ? p.team === 'cobalt'
              ? this.roundScores.crimson
              : this.roundScores.cobalt
            : p.team === 'cobalt'
              ? this.teamScores.crimson
              : this.teamScores.cobalt;
        return {
          playerId: p.id,
          name: p.name,
          isBot: p.isBot,
          team: p.team,
          operatorId: p.operatorId,
          won,
          draw,
          roundsWon,
          roundsLost,
          kills: p.kills,
          deaths: p.deaths,
          headshots: this.headshotsByPlayer.get(p.id) ?? 0,
          plants: p.plants,
          defuses: p.defuses,
          wallsBreached: this.wallsBreachedByPlayer.get(p.id) ?? 0,
        };
      }),
    };
    this.onMatchComplete(summary);
  }

  public initMatch(mode?: GameMode, mapId?: MapId, useSiegeLobby = false): void {
    this.stateVersion++;
    this.lobbyStaticCache = null;
    if (mode) this.mode = mode;
    if (mapId && isValidMapId(mapId)) this.mapId = mapId;
    else if (this.mode === 'tactical' && !this.rules.mapPool.includes(this.mapId)) {
      this.mapId = this.rules.mapPool[0] ?? DEFAULT_MAP_ID;
    }
    const now = Date.now();
    this.siegeLobbyEnabled = useSiegeLobby;
    this.teamScores = { cobalt: 0, crimson: 0 };
    this.roundScores = { cobalt: 0, crimson: 0 };
    this.phase = 'active';
    this.winner = undefined;
    this.matchEndsAt = now + MATCH_DURATION_SEC * 1000;

    this.roundNumber = 1;
    this.winTargetRounds = this.mode === 'tactical' ? this.rules.roundsToWin : TACTICAL_TARGET_ROUNDS;
    this.overtime = false;
    this.attackingTeam = 'cobalt';
    this.defendingTeam = 'crimson';
    this.lastRoundOutcome = null;
    this.roundHistory = [];
    this.rematchVoters.clear();
    this.surrenderVoters.clear();
    this.headshotsByPlayer.clear();
    this.wallsBreachedByPlayer.clear();
    this.secureProgress = 0;
    this.secureContested = false;
    this.secureSecuringTeam = null;
    this.hostageState = null;
    this.bannedOperators.clear();
    this.humanBanVotes.clear();
    this.botBanVotes.clear();
    this.siteVotes.clear();
    this.lockedSitePairIds.clear();
    this.activeSitePairId = this.getMap().sitePairs[0]?.id ?? '';
    this.objectivesDiscovered = false;
    this.defuserCarrierId = null;
    this.droppedDefuserPos = null;

    this.resetMapEntities(now);

    for (const [id, p] of this.players.entries()) {
      if (p.isBot) this.players.delete(id);
    }

    let cIdx = 0;
    let rIdx = 0;
    for (const player of this.players.values()) {
      const idx = player.team === 'cobalt' ? cIdx++ : rIdx++;
      player.kills = 0;
      player.deaths = 0;
      player.score = 0;
      player.plants = 0;
      player.defuses = 0;
      player.selectedSpawnId = null;
      player.selectedWeapon = undefined;
      const rawOp = player.pendingOperatorId ?? player.operatorId;
      const resolvedOp =
        this.mode === 'tactical'
          ? resolveOperatorForSide(rawOp, player.team === this.attackingTeam, this.bannedOperators)
          : rawOp;
      this.applyOperatorStats(player, resolvedOp);
      player.pendingOperatorId = undefined;
      this.respawnPlayer(player, idx, now);
    }

    this.rebalanceBots();

    if (useSiegeLobby) {
      this.startMapVoteStage(now);
    } else {
      this.lobbyStage = 'live';
      if (this.mode === 'tactical') {
        this.startTacticalRound(now);
      }
    }
  }

  private syncDefenderReinforcements(): void {
    for (const p of this.players.values()) {
      p.reinforcements =
        this.mode === 'tactical' && p.team === this.defendingTeam
          ? this.defenderReinforcementPool
          : 0;
    }
  }

  private cancelActiveChannel(): void {
    if (!this.activeChannel) return;
    if (this.activeChannel.reservedReinforcement) {
      this.defenderReinforcementPool = Math.min(
        TACTICAL_REINFORCEMENT_POOL,
        this.defenderReinforcementPool + 1
      );
      this.syncDefenderReinforcements();
    }
    const actor = this.players.get(this.activeChannel.playerId);
    if (actor?.bot) actor.bot.channelingObjective = false;
    this.activeChannel = null;
  }

  private cancelBotReinforceChannel(playerId: string): void {
    const ch = this.botReinforceChannels.get(playerId);
    if (!ch) return;
    if (ch.reserved) {
      this.defenderReinforcementPool = Math.min(
        TACTICAL_REINFORCEMENT_POOL,
        this.defenderReinforcementPool + 1
      );
      this.syncDefenderReinforcements();
    }
    const actor = this.players.get(playerId);
    if (actor?.bot) actor.bot.channelingObjective = false;
    this.botReinforceChannels.delete(playerId);
  }

  private isWallClaimedForReinforce(wallId: string): boolean {
    if (this.activeChannel?.action === 'reinforce' && this.activeChannel.targetId === wallId) {
      return true;
    }
    for (const ch of this.botReinforceChannels.values()) {
      if (ch.targetId === wallId) return true;
    }
    return false;
  }

  private getDestructibleHolesMap(): ReadonlyMap<string, readonly WallHole[]> {
    return this.destructibleHolesCache;
  }

  private getInteriorNavNodes(map: MapDefinition): readonly NavNode[] {
    let cached = interiorNavNodesCache.get(map);
    if (!cached) {
      const filtered = map.navNodes.filter((n) => !this.isOutsideBuilding(map, n.x, n.z));
      cached = filtered.length > 0 ? filtered : map.navNodes;
      interiorNavNodesCache.set(map, cached);
    }
    return cached;
  }

  private updateTickHumanFlags(): void {
    let hasAtk = false;
    let hasDef = false;
    for (const p of this.players.values()) {
      if (p.isBot) continue;
      if (p.team === this.attackingTeam) hasAtk = true;
      else if (p.team === this.defendingTeam) hasDef = true;
      if (hasAtk && hasDef) break;
    }
    this.tickHasHumanAttacker = hasAtk;
    this.tickHasHumanDefender = hasDef;
  }

  private resetMapEntities(_now: number): void {
    const map = this.getMap();
    this.pickups = map.pickups.map((p) => ({
      id: p.id,
      kind: p.kind,
      x: p.x,
      y: p.y,
      z: p.z,
      active: true,
      respawnAt: 0,
    }));

    this.gadgets = [];
    this.sonarPulses = [];
    this.tacticalPings = [];
    this.activeChannel = null;
    this.botReinforceChannels.clear();
    this.defenderReinforcementPool = TACTICAL_REINFORCEMENT_POOL;
    this.interactHeld.clear();
    this.lagHistory.clear();

    this.destructibles.clear();
    this.brokenIds.clear();
    this.reinforcedIds.clear();
    this.destructibleHolesCache.clear();
    this.destructiblesSnapshotCache = null;
    this.lobbyStaticCache = null;
    this.drones = [];
    this.droneInputs.clear();
    this.identifiedByTeam.cobalt.clear();
    this.identifiedByTeam.crimson.clear();
    this.cameras = getMapSecurityCameras(this.mapId).map((c) => ({
      id: c.id,
      kind: 'fixed',
      team: this.defendingTeam,
      label: c.label,
      floor: c.floor,
      x: c.x,
      y: c.y,
      z: c.z,
      yaw: c.baseYaw,
      pitch: c.basePitch,
      hp: FIXED_CAM_MAX_HP,
      maxHp: FIXED_CAM_MAX_HP,
      destroyed: false,
      activeViewerIds: [],
    }));
    for (const box of map.boxes) {
      if (
        box.kind === 'glass' ||
        box.kind === 'soft_wall' ||
        box.kind === 'soft_floor' ||
        box.kind === 'hatch' ||
        box.kind === 'barricade' ||
        box.kind === 'light_prop'
      ) {
        const maxHp =
          box.maxHp ??
          (box.kind === 'glass'
            ? 30
            : box.kind === 'light_prop'
              ? 15
              : box.kind === 'hatch' || box.kind === 'barricade'
                ? 90
                : box.kind === 'soft_floor'
                  ? 220
                  : 140);
        this.destructibles.set(box.id, {
          id: box.id,
          kind: box.kind,
          hp: maxHp,
          maxHp,
          broken: false,
          reinforced: false,
          holes: [],
          meleeHits: 0,
        });
      }
    }
    this.syncDefenderReinforcements();
  }

  private startMapVoteStage(now: number): void {
    this.lobbyStaticCache = null;
    this.lobbyStage = 'map_vote';
    this.lobbyStageEndsAt = now + MAP_VOTE_MS;
    this.humanVotes.clear();
    this.botVotes.clear();

    const bots = Array.from(this.players.values()).filter((p) => p.isBot);
    const mapIds =
      this.mode === 'tactical' && this.rules.mapPool.length > 0
        ? this.rules.mapPool
        : MAP_LIST.map((m) => m.id);
    this.botVoteSchedule = bots.slice(0, 8).map((b, idx) => ({
      botName: b.name,
      mapId: mapIds[(idx + Math.floor(Math.random() * mapIds.length)) % mapIds.length],
      castAt: now + 650 + idx * 450,
    }));
  }

  private startOperatorBanStage(now: number): void {
    this.lobbyStaticCache = null;
    this.lobbyStage = 'operator_ban';
    this.lobbyStageEndsAt = now + OPERATOR_BAN_MS;
    this.humanBanVotes.clear();
    this.botBanVotes.clear();
    for (const p of this.players.values()) {
      if (!p.isBot) continue;
      const targetPool = p.team === this.attackingTeam ? DEFENDER_DEFAULT_POOL : ATTACKER_DEFAULT_POOL;
      this.botBanVotes.set(p.id, targetPool[p.spawnIndex % targetPool.length]);
    }
  }

  private finalizeOperatorBans(now: number): void {
    this.lobbyStaticCache = null;
    const atkCounts = new Map<OperatorId, number>();
    const defCounts = new Map<OperatorId, number>();
    const addVote = (voterId: string, opId: OperatorId, weight: number) => {
      const voter = this.players.get(voterId);
      const role = OPERATORS[opId].role;
      if (role === 'attacker') {
        atkCounts.set(opId, (atkCounts.get(opId) ?? 0) + weight);
      } else if (role === 'defender') {
        defCounts.set(opId, (defCounts.get(opId) ?? 0) + weight);
      } else if (voter && voter.team === this.defendingTeam) {
        // Defenders banning a Flex unit counts toward the Attacker-pool ban
        atkCounts.set(opId, (atkCounts.get(opId) ?? 0) + weight);
      } else {
        defCounts.set(opId, (defCounts.get(opId) ?? 0) + weight);
      }
    };
    for (const [voterId, opId] of this.botBanVotes.entries()) addVote(voterId, opId, 1);
    for (const [voterId, opId] of this.humanBanVotes.entries()) addVote(voterId, opId, 2.5);

    const pickTop = (counts: Map<OperatorId, number>): OperatorId | null => {
      let best: OperatorId | null = null;
      let bestV = 0;
      for (const [op, v] of counts.entries()) {
        if (v > bestV) {
          bestV = v;
          best = op;
        }
      }
      return best;
    };

    const bannedAtk = pickTop(atkCounts);
    const bannedDef = pickTop(defCounts);
    this.bannedOperators.clear();
    if (bannedAtk) this.bannedOperators.add(bannedAtk);
    if (bannedDef) this.bannedOperators.add(bannedDef);

    for (const p of this.players.values()) {
      if (this.bannedOperators.has(p.operatorId)) {
        const replacement = this.pickUnbannedOperator(p.operatorId, p.team === this.attackingTeam);
        this.applyOperatorStats(p, replacement);
      }
    }

    if (this.bannedOperators.size > 0) {
      const names = Array.from(this.bannedOperators)
        .map((id) => OPERATORS[id].codename)
        .join(' & ');
      this.sink.broadcast({
        type: 'tactical_event',
        kind: 'operator_banned',
        label: `Operators Banned: ${names}`,
      });
    }
    void now;
  }

  private startDeploySelectStage(now: number): void {
    this.lobbyStaticCache = null;
    this.lobbyStage = 'deploy_select';
    this.lobbyStageEndsAt = now + DEPLOY_SELECT_MS;
    this.siteVotes.clear();
    const map = this.getMap();
    const availablePairs = map.sitePairs.filter((sp) => !this.lockedSitePairIds.has(sp.id));
    if (availablePairs.length === 0) {
      this.lockedSitePairIds.clear();
    }
    const unlocked = map.sitePairs.filter((sp) => !this.lockedSitePairIds.has(sp.id));
    this.activeSitePairId = unlocked[0]?.id ?? map.sitePairs[0]?.id ?? '';
    for (const p of this.players.values()) {
      p.selectedSpawnId = null;
      if (this.mode === 'tactical') {
        const isAttacker = p.team === this.attackingTeam;
        const resolvedOp = resolveOperatorForSide(p.operatorId, isAttacker, this.bannedOperators);
        if (resolvedOp !== p.operatorId) {
          this.applyOperatorStats(p, resolvedOp);
        }
        const allowedSec = getSecondaryGadgetOptions(isAttacker);
        if (!allowedSec.includes(p.secondaryGadget)) {
          p.secondaryGadget = allowedSec[0];
        }
      }
      if (p.isBot && p.team === this.defendingTeam && unlocked.length > 0) {
        this.siteVotes.set(p.id, unlocked[p.spawnIndex % unlocked.length].id);
      }
    }
  }

  private resolveWinningSitePair(): string {
    const map = this.getMap();
    const unlocked = map.sitePairs.filter((sp) => !this.lockedSitePairIds.has(sp.id));
    const pool = unlocked.length > 0 ? unlocked : map.sitePairs;
    if (pool.length === 0) return '';
    const counts = new Map<string, number>();
    for (const sp of pool) counts.set(sp.id, 0);
    for (const [voterId, pairId] of this.siteVotes.entries()) {
      if (!counts.has(pairId)) continue;
      const voter = this.players.get(voterId);
      counts.set(pairId, (counts.get(pairId) ?? 0) + (voter && !voter.isBot ? 2.5 : 1));
    }
    let bestId = pool[0].id;
    let bestVotes = -1;
    for (const [id, v] of counts.entries()) {
      if (v > bestVotes) {
        bestVotes = v;
        bestId = id;
      }
    }
    return bestId;
  }

  private finalizeDeployAndGoLive(now: number): void {
    this.lobbyStaticCache = null;
    this.lobbyStage = 'live';
    if (this.mode === 'tactical') {
      this.activeSitePairId = this.resolveWinningSitePair();
      this.startTacticalRound(now);
    } else {
      this.matchEndsAt = now + MATCH_DURATION_SEC * 1000;
      this.resetMapEntities(now);
      let cIdx = 0;
      let rIdx = 0;
      for (const p of this.players.values()) {
        const idx = p.team === 'cobalt' ? cIdx++ : rIdx++;
        this.respawnPlayer(p, idx, now);
      }
    }
  }

  private computeWinningMap(): MapId {
    const counts = new Map<MapId, number>();
    for (const m of MAP_LIST) counts.set(m.id, 0);
    for (const mId of this.botVotes.values()) {
      counts.set(mId, (counts.get(mId) ?? 0) + 1);
    }
    for (const mId of this.humanVotes.values()) {
      // Human votes weigh slightly more so ties break in the player's favor
      counts.set(mId, (counts.get(mId) ?? 0) + 1.5);
    }
    let bestId: MapId = this.mapId;
    let bestScore = -1;
    for (const [id, score] of counts.entries()) {
      if (score > bestScore) {
        bestScore = score;
        bestId = id;
      }
    }
    return bestId;
  }

  public joinPlayer(
    existingPlayerId: string | null,
    name: string,
    preferredTeam?: TeamId | 'auto',
    mode?: GameMode,
    operatorId?: OperatorId,
    options?: { mapId?: MapId; useSiegeLobby?: boolean; customRules?: Partial<CustomMatchRules> }
  ): string {
    this.stateVersion++;
    const now = Date.now();
    const otherHumanCount = Array.from(this.players.values()).filter(
      (p) => !p.isBot && p.id !== existingPlayerId
    ).length;

    if (options?.customRules && otherHumanCount === 0) {
      this.setCustomRules(options.customRules);
    }

    const targetMap = options?.mapId && isValidMapId(options.mapId) ? options.mapId : this.mapId;
    const useLobby = Boolean(options?.useSiegeLobby);

    if (
      otherHumanCount === 0 &&
      (useLobby ||
        !existingPlayerId ||
        Boolean(options?.customRules) ||
        (mode && mode !== this.mode) ||
        (options?.mapId && targetMap !== this.mapId))
    ) {
      this.initMatch(mode ?? this.mode, targetMap, useLobby);
    }

    if (existingPlayerId && this.players.has(existingPlayerId)) {
      const existing = this.players.get(existingPlayerId)!;
      existing.name = this.sanitizeName(name);
      if (preferredTeam === 'cobalt' || preferredTeam === 'crimson') {
        if (existing.team !== preferredTeam) {
          existing.team = preferredTeam;
          this.respawnPlayer(existing, undefined, now);
          this.rebalanceBots();
        }
      }
      if (operatorId && isValidOperatorId(operatorId)) {
        const resolved =
          this.mode === 'tactical'
            ? resolveOperatorForSide(operatorId, existing.team === this.attackingTeam, this.bannedOperators)
            : operatorId;
        this.applyOperatorStats(existing, resolved);
      } else if (this.mode === 'tactical') {
        const resolved = resolveOperatorForSide(
          existing.operatorId,
          existing.team === this.attackingTeam,
          this.bannedOperators
        );
        if (resolved !== existing.operatorId) {
          this.applyOperatorStats(existing, resolved);
        }
      }
      this.sink.sendToPlayer(existingPlayerId, {
        type: 'welcome',
        playerId: existingPlayerId,
        snapshot: this.buildSnapshotForPlayer(existingPlayerId, now),
      });
      return existingPlayerId;
    }

    const team = this.pickTeam(preferredTeam);
    const id = `player-${this.nextEntitySeq++}`;
    const isAttacker = team === this.attackingTeam;
    const chosenOp: OperatorId =
      this.mode === 'tactical'
        ? resolveOperatorForSide(
            operatorId && isValidOperatorId(operatorId) ? operatorId : undefined,
            isAttacker,
            this.bannedOperators
          )
        : operatorId && isValidOperatorId(operatorId)
          ? operatorId
          : isAttacker
            ? 'cinder'
            : 'plate';
    const opSpec = OPERATORS[chosenOp];

    const player: InternalPlayer = {
      id,
      name: this.sanitizeName(name),
      team,
      isBot: false,
      archetype: opSpec.archetype,
      operatorId: chosenOp,
      x: 0,
      y: 0,
      z: 0,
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
      hp: opSpec.maxHp,
      maxHp: opSpec.maxHp,
      shield: opSpec.baseShield,
      maxShield: opSpec.baseShield,
      weapon: opSpec.defaultWeapon,
      energy: WEAPONS[opSpec.defaultWeapon].maxEnergy,
      reloadingUntil: 0,
      invulnUntil: 0,
      deadUntil: 0,
      eliminated: false,
      kills: 0,
      deaths: 0,
      score: 0,
      overchargeUntil: 0,
      windupUntil: 0,
      gadgetCharges: opSpec.maxCharges,
      maxGadgetCharges: opSpec.maxCharges,
      gadgetCooldownUntil: 0,
      breachCharges: this.mode === 'tactical' ? 2 : 1,
      maxBreachCharges: this.mode === 'tactical' ? 2 : 1,
      breachCooldownUntil: 0,
      shieldActiveUntil: 0,
      shieldDurability: 0,
      cloakUntil: 0,
      revealedUntil: 0,
      jammedUntil: 0,
      slowedUntil: 0,
      vestArmor: false,
      resilienceUntil: 0,
      reinforcements: this.mode === 'tactical' && team === this.defendingTeam ? this.defenderReinforcementPool : 0,
      downed: false,
      downedUntil: 0,
      downedById: null,
      downedByName: '',
      lastFireAt: 0,
      lastMeleeAt: 0,
      lastStateAt: now,
      lastCamScanAt: 0,
      airborneSince: 0,
      jumpOriginY: 0,
      weaponEnergy: makeFullWeaponEnergy(this.mode === 'tactical'),
      reloadTargetAmmo: 0,
      disconnected: false,
      secondaryGadget: team === this.attackingTeam ? 'breach_charge' : 'impact_charge',
      plants: 0,
      defuses: 0,
      outsideSince: 0,
      lastRunoutBroadcastAt: 0,
      outsideDetected: false,
      attachments: { ...DEFAULT_ATTACHMENTS },
      reverseFriendlyFire: false,
      friendlyDamageDealt: 0,
      rappelInverted: false,
      sprinting: false,
      sprintEndedAt: 0,
      stanching: false,
      droneCharges: this.mode === 'tactical' && team === this.attackingTeam ? 2 : 0,
      placeableCameras: this.mode === 'tactical' && team === this.defendingTeam ? 1 : 0,
      flashedUntil: 0,
      lastChatAt: 0,
      spawnIndex: 0,
    };
    this.respawnPlayer(player, 0, now);
    this.players.set(id, player);
    this.rebalanceBots();
    const currentCarrier = this.defuserCarrierId ? this.players.get(this.defuserCarrierId) : undefined;
    if (
      this.mode === 'tactical' &&
      !this.plantedSiteId &&
      !this.droppedDefuserPos &&
      team === this.attackingTeam &&
      (!currentCarrier || currentCarrier.isBot)
    ) {
      this.defuserCarrierId = id;
    }
    if (
      this.mode === 'tactical' &&
      team === this.attackingTeam &&
      player.droneCharges > 0 &&
      !this.drones.some((d) => d.ownerId === id && !d.destroyed)
    ) {
      this.spawnDroneForPlayer(player, now);
    }

    this.sink.sendToPlayer(id, {
      type: 'welcome',
      playerId: id,
      snapshot: this.buildSnapshotForPlayer(id, now),
    });
    return id;
  }

  public removePlayer(playerId: string): void {
    this.stateVersion++;
    this.lobbyStaticCache = null;
    const departing = this.players.get(playerId);
    if (departing) {
      this.dropDefuserForPlayer(departing, Date.now());
    }
    this.interactHeld.delete(playerId);
    this.humanVotes.delete(playerId);
    this.humanBanVotes.delete(playerId);
    this.siteVotes.delete(playerId);
    this.rematchVoters.delete(playerId);
    this.lagHistory.delete(playerId);
    if (this.activeChannel?.playerId === playerId) {
      this.cancelActiveChannel();
    }
    if (this.players.delete(playerId)) {
      this.rebalanceBots();
    }
  }

  public handleClientMessage(playerId: string, rawMsg: ClientMessage, now = Date.now()): void {
    this.stateVersion++;
    const player = this.players.get(playerId);
    if (!player) return;
    const msg = validateClientMessage(rawMsg);
    if (!msg) return;

    if (msg.type === 'vote_map') {
      if (!isValidMapId(msg.mapId) || this.lobbyStage !== 'map_vote') return;
      if (this.mode === 'tactical' && !this.rules.mapPool.includes(msg.mapId)) return;
      this.humanVotes.set(playerId, msg.mapId);
      this.lobbyStaticCache = null;
      if (msg.lockNow) {
        const winner = this.computeWinningMap();
        this.mapId = winner;
        this.activeSitePairId = this.getMap().sitePairs[0]?.id ?? '';
        this.resetMapEntities(now);
        if (this.mode === 'tactical' && this.rules.bansEnabled) {
          this.startOperatorBanStage(now);
        } else {
          this.startDeploySelectStage(now);
        }
        this.broadcastOrSendSnapshots(now);
      }
      return;
    }

    if (msg.type === 'ban_operator') {
      if (this.lobbyStage !== 'operator_ban' || !isValidOperatorId(msg.operatorId)) return;
      this.humanBanVotes.set(playerId, msg.operatorId);
      this.lobbyStaticCache = null;
      if (msg.lockNow) {
        this.finalizeOperatorBans(now);
        this.startDeploySelectStage(now);
        this.broadcastOrSendSnapshots(now);
      }
      return;
    }

    if (msg.type === 'select_site') {
      if (this.mode !== 'tactical' || player.team !== this.defendingTeam) return;
      if (this.lobbyStage !== 'deploy_select') return;
      const map = this.getMap();
      const pair = map.sitePairs.find((sp) => sp.id === msg.pairId);
      if (!pair || this.lockedSitePairIds.has(pair.id)) return;
      this.siteVotes.set(playerId, pair.id);
      this.activeSitePairId = this.resolveWinningSitePair();
      this.lobbyStaticCache = null;
      return;
    }

    if (msg.type === 'select_loadout') {
      const canEdit =
        this.lobbyStage === 'deploy_select' ||
        this.mode === 'classic' ||
        (this.roundPhase === 'prep' &&
          (player.team === this.attackingTeam ? this.phaseEndsAt - now > 2000 : true));
      if (!canEdit) return;
      if (msg.weapon && WEAPONS[msg.weapon]) {
        const allowed = getOperatorPrimaryOptions(player.operatorId);
        if (allowed.includes(msg.weapon) || msg.weapon === 'sidearm' || this.mode === 'classic') {
          player.selectedWeapon = msg.weapon;
          player.weapon = msg.weapon;
          player.energy = this.getMaxAmmoForWeapon(msg.weapon, true);
          player.weaponEnergy[msg.weapon] = player.energy;
        }
      }
      if (msg.attachments) {
        player.attachments = sanitizeAttachments({
          ...player.attachments,
          ...msg.attachments,
        });
      }
      if (msg.secondaryGadget) {
        const allowedSec = getSecondaryGadgetOptions(player.team === this.attackingTeam);
        if (allowedSec.includes(msg.secondaryGadget)) {
          player.secondaryGadget = msg.secondaryGadget;
        }
      }
      return;
    }

    if (msg.type === 'drop_defuser') {
      if (this.lobbyStage !== 'live' || this.mode !== 'tactical' || this.roundPhase === 'round_end') return;
      if (player.eliminated || player.downed || player.deadUntil > now) return;
      this.dropDefuserForPlayer(player, now);
      return;
    }

    if (msg.type === 'rematch_vote') {
      if (this.phase !== 'ended') return;
      if (msg.vote) this.rematchVoters.add(playerId);
      else this.rematchVoters.delete(playerId);
      const connectedHumans = Array.from(this.players.values()).filter((p) => !p.isBot && !p.disconnected);
      if (connectedHumans.length > 0 && connectedHumans.every((h) => this.rematchVoters.has(h.id))) {
        this.matchId += 1;
        this.initMatch(this.mode, this.mapId, this.siegeLobbyEnabled);
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'rematch_start',
          label: 'Rematch Accepted',
        });
        this.broadcastOrSendSnapshots(now);
      }
      return;
    }

    if (msg.type === 'surrender_vote') {
      if (this.mode !== 'tactical' || this.phase === 'ended' || this.lobbyStage !== 'live') return;
      let voters = this.surrenderVoters.get(player.team);
      if (!voters) {
        voters = new Set<string>();
        this.surrenderVoters.set(player.team, voters);
      }
      if (msg.vote) voters.add(playerId);
      else voters.delete(playerId);

      const teamHumans = Array.from(this.players.values()).filter(
        (p) => p.team === player.team && !p.isBot && !p.disconnected
      );
      if (teamHumans.length > 0 && teamHumans.every((h) => voters!.has(h.id))) {
        const oppTeam: TeamId = player.team === 'cobalt' ? 'crimson' : 'cobalt';
        this.roundScores[oppTeam] = Math.max(this.roundScores[oppTeam], this.winTargetRounds);
        this.teamScores[oppTeam] = this.roundScores[oppTeam];
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'surrender',
          team: player.team,
          label: `${player.team === 'cobalt' ? 'Blue' : 'Yellow'} Team Surrendered`,
        });
        this.lastRoundOutcome = {
          roundNumber: this.roundNumber,
          winnerTeam: oppTeam,
          winnerSide: oppTeam === this.attackingTeam ? 'attackers' : 'defenders',
          reason: 'surrender',
        };
        this.roundHistory.push({ ...this.lastRoundOutcome });
        this.phase = 'ended';
        this.winner = oppTeam;
        this.roundPhase = 'round_end';
        this.phaseEndsAt = now;
        this.emitMatchCompleteIfNeeded();
      }
      this.broadcastOrSendSnapshots(now);
      return;
    }

    if (msg.type === 'select_spawn') {
      const map = this.getMap();
      const pool = getTeamSpawnPool(map, this.mode, player.team, this.attackingTeam);
      if (pool.some((s) => s.id === msg.spawnId)) {
        player.selectedSpawnId = msg.spawnId;
        if (this.lobbyStage === 'deploy_select' || (this.mode === 'tactical' && this.roundPhase === 'prep')) {
          this.respawnPlayer(player, player.spawnIndex, now);
        }
      }
      return;
    }

    if (msg.type === 'ready_deploy') {
      if (this.lobbyStage === 'deploy_select') {
        this.finalizeDeployAndGoLive(now);
        this.broadcastOrSendSnapshots(now);
      }
      return;
    }

    if (msg.type === 'select_operator') {
      if (!isValidOperatorId(msg.operatorId)) return;
      if (this.mode === 'tactical') {
        if (this.bannedOperators.has(msg.operatorId)) return;
        if (!isOperatorAllowedForSide(msg.operatorId, player.team === this.attackingTeam)) return;
      }
      const prepRepickAllowed =
        this.roundPhase === 'prep' &&
        (player.team !== this.attackingTeam || this.phaseEndsAt - now > 2000);
      if (this.lobbyStage === 'deploy_select' || this.mode === 'classic' || prepRepickAllowed) {
        this.applyOperatorStats(player, msg.operatorId);
      } else {
        player.pendingOperatorId = msg.operatorId;
      }
      return;
    }

    if (msg.type === 'rappel_action') {
      if (this.mode !== 'tactical' || this.lobbyStage !== 'live' || player.eliminated || player.downed) return;
      this.handleRappelAction(player, msg.action, msg.targetAnchorId, msg.windowId, now);
      return;
    }

    if (msg.type === 'drone_deploy') {
      if (this.mode !== 'tactical' || this.lobbyStage !== 'live' || player.eliminated || player.downed) return;
      if (player.team !== this.attackingTeam || player.droneCharges <= 0) return;
      this.spawnDroneForPlayer(player, now);
      return;
    }

    if (msg.type === 'drone_input') {
      if (this.mode !== 'tactical' || this.lobbyStage !== 'live') return;
      const targetDrone =
        (msg.droneId
          ? this.drones.find((d) => d.id === msg.droneId && !d.destroyed && d.team === player.team)
          : undefined) ??
        this.drones.find((d) => d.ownerId === player.id && !d.destroyed) ??
        this.drones.find((d) => d.team === player.team && !d.destroyed);
      if (!targetDrone) return;
      if (!msg.active) {
        if (targetDrone.activePilotId === player.id) {
          targetDrone.activePilotId = null;
          this.droneInputs.delete(targetDrone.id);
        }
        return;
      }
      // Only the drone's owner (when alive) can drive it; dead teammates may spectate/ping/scan it
      if (!player.eliminated && player.deadUntil <= now && targetDrone.ownerId === player.id) {
        targetDrone.activePilotId = player.id;
        this.droneInputs.set(targetDrone.id, {
          moveFwd: msg.moveFwd,
          moveRight: msg.moveRight,
          yaw: msg.yaw,
          pitch: msg.pitch,
          jump: msg.jump,
        });
      }
      return;
    }

    if (msg.type === 'place_camera') {
      if (this.mode !== 'tactical' || this.lobbyStage !== 'live' || player.eliminated || player.downed) return;
      if (player.team !== this.defendingTeam || player.placeableCameras <= 0) return;
      this.handlePlaceCamera(player, msg.origin, msg.dir, now);
      return;
    }

    if (msg.type === 'pickup_gadget') {
      if (this.mode !== 'tactical' || this.lobbyStage !== 'live' || player.eliminated || player.downed) return;
      this.handlePickupGadget(player, msg.gadgetId, now);
      return;
    }

    if (msg.type === 'chat') {
      if (now - player.lastChatAt < 750) return;
      player.lastChatAt = now;
      const chatMsg = {
        id: `chat-${this.nextEntitySeq++}`,
        senderId: player.id,
        senderName: player.name,
        team: player.team,
        channel: msg.channel,
        text: msg.text,
        timestamp: now,
      };
      if (msg.channel === 'team') {
        for (const p of this.players.values()) {
          if (!p.isBot && p.team === player.team) {
            this.sink.sendToPlayer(p.id, { type: 'chat', message: chatMsg });
          }
        }
      } else {
        this.sink.broadcast({ type: 'chat', message: chatMsg });
      }
      return;
    }

    if (msg.type === 'report_player') {
      if (msg.targetPlayerId === player.id) return;
      if (!this.players.has(msg.targetPlayerId)) return;
      this.playerReports.push({
        reporterId: player.id,
        targetPlayerId: msg.targetPlayerId,
        reason: msg.reason,
        timestamp: now,
      });
      if (this.playerReports.length > 200) this.playerReports.shift();
      this.sink.sendToPlayer(player.id, {
        type: 'report_ack',
        targetPlayerId: msg.targetPlayerId,
        reason: msg.reason,
      });
      return;
    }

    if (msg.type === 'state') {
      if (this.lobbyStage !== 'live' || this.phase !== 'active' || player.eliminated || player.deadUntil > now) {
        return;
      }
      if (this.mode === 'tactical' && this.roundPhase === 'round_end') return;

      const map = this.getMap();
      const dt = Math.max(0.02, Math.min(0.35, (now - player.lastStateAt) / 1000));
      player.lastStateAt = now;

      const wasRappelling = player.rappelling;
      const prevAnchor =
        wasRappelling && player.rappelAnchorId
          ? map.rappels.find((r) => r.id === player.rappelAnchorId) ?? null
          : null;

      let anchor =
        msg.rappelling && msg.rappelAnchorId && !player.downed
          ? map.rappels.find((r) => r.id === msg.rappelAnchorId) ?? null
          : null;

      // Enforce rappel attach proximity (cannot attach to a distant rappel anchor across the map)
      if (anchor && (!wasRappelling || player.rappelAnchorId !== anchor.id)) {
        const basis = getRappelWallBasis(anchor);
        const span = getRappelFacadeSpan(anchor, map.buildingBounds);
        const relX = player.x - anchor.x;
        const relZ = player.z - anchor.z;
        const lat = Math.max(span.minOffset, Math.min(span.maxOffset, relX * basis.rightX + relZ * basis.rightZ));
        const wallX = anchor.x + basis.rightX * lat;
        const wallZ = anchor.z + basis.rightZ * lat;
        const dWall = Math.hypot(player.x - wallX, player.z - wallZ);
        const dTop = Math.hypot(
          player.x - (anchor.topX + basis.rightX * lat),
          player.z - (anchor.topZ + basis.rightZ * lat)
        );
        const inHorizRange = Math.min(dWall, dTop) <= 2.85;
        const inVertRange = player.y >= anchor.bottomY - 0.6 && player.y <= anchor.topY + 1.1;
        if (!inHorizRange || !inVertRange) {
          anchor = null;
        }
      }

      const wantProne = Boolean(msg.prone) && !Boolean(anchor);
      const wantCrouch = Boolean(msg.crouching) && !Boolean(anchor) && !wantProne;

      const opMult = OPERATORS[player.operatorId]?.speedMultiplier ?? 1;
      const maxSpeed =
        (player.downed
          ? 0.9
          : wantProne
            ? BASE_MOVE_SPEED * PRONE_SPEED_MULTIPLIER * opMult
            : wantCrouch
              ? BASE_MOVE_SPEED * CROUCH_SPEED_MULTIPLIER * opMult
              : BASE_MOVE_SPEED * SPRINT_MULTIPLIER * opMult) *
        (player.slowedUntil > now ? 0.72 : 1);

      if (anchor) {
        player.rappelling = true;
        player.rappelAnchorId = anchor.id;
        player.rappelInverted = Boolean(msg.rappelInverted);
        const basis = getRappelWallBasis(anchor);
        const span = getRappelFacadeSpan(anchor, map.buildingBounds);
        const maxVertStep = RAPPEL_SPRINT_SPEED * 1.25 * dt + 0.35;
        const clampedDeltaY = Math.max(-maxVertStep, Math.min(maxVertStep, msg.y - player.y));
        const clampedY = Math.max(anchor.bottomY, Math.min(anchor.topY + 0.48, player.y + clampedDeltaY));

        const curLat = (player.x - anchor.x) * basis.rightX + (player.z - anchor.z) * basis.rightZ;
        const reqLat = (msg.x - anchor.x) * basis.rightX + (msg.z - anchor.z) * basis.rightZ;
        const maxHoriz = RAPPEL_SPRINT_SPEED * 1.28 * dt + 0.45;
        const nextLat = Math.max(
          span.minOffset - 0.6,
          Math.min(span.maxOffset + 0.6, curLat + Math.max(-maxHoriz, Math.min(maxHoriz, reqLat - curLat)))
        );
        let crestFrac = 0;
        if (clampedY >= anchor.topY - 0.35) {
          const topDx = anchor.topX - anchor.x;
          const topDz = anchor.topZ - anchor.z;
          const topLenSq = topDx * topDx + topDz * topDz;
          if (topLenSq > 1e-6) {
            const reqProj = ((msg.x - anchor.x) * topDx + (msg.z - anchor.z) * topDz) / topLenSq;
            crestFrac = Math.max(0, Math.min(1, reqProj));
          }
        }
        const baseX = anchor.x + (anchor.topX - anchor.x) * crestFrac;
        const baseZ = anchor.z + (anchor.topZ - anchor.z) * crestFrac;
        player.x = baseX + basis.rightX * nextLat;
        player.z = baseZ + basis.rightZ * nextLat;
        player.y = clampedY;
        player.airborneSince = 0;
        player.jumpOriginY = clampedY;
      } else {
        player.rappelling = false;
        player.rappelAnchorId = null;
        player.rappelInverted = false;

        // Enforce horizontal movement speed cap (prevents teleporting and speed hacks)
        // Allow full walk speed horizontally while rising during a vault/mantle from crouch to prevent snap-backs
        const vaultHorizSpeed =
          !wasRappelling && msg.y > player.y + 0.12 && !player.downed && !wantProne
            ? Math.max(maxSpeed, BASE_MOVE_SPEED * opMult)
            : maxSpeed;
        const dxReq = msg.x - player.x;
        const dzReq = msg.z - player.z;
        const distReq = Math.hypot(dxReq, dzReq);
        const maxStep = vaultHorizSpeed * 1.32 * dt + 0.42;
        const stepScale = distReq > maxStep && distReq > 1e-6 ? maxStep / distReq : 1;
        const targetX = player.x + dxReq * stepScale;
        const targetZ = player.z + dzReq * stepScale;

        const maxUpStep = 11.5 * dt + 0.45;
        const maxAirRise = 2.45;
        const candY =
          wasRappelling && prevAnchor
            ? player.y
            : Math.max(
                player.y,
                Math.min(msg.y, player.y + maxUpStep, player.jumpOriginY + maxAirRise)
              );
        const stanceH = getHitboxHeightForStance(wantCrouch, wantProne);
        const resolved = resolveHorizontalCollision(
          targetX,
          candY,
          targetZ,
          undefined,
          map.boxes,
          this.brokenIds,
          stanceH,
          this.mode === 'tactical' ? this.getDestructibleHolesMap() : undefined
        );
        let nextX = resolved.x;
        let nextZ = resolved.z;
        if (this.mode === 'tactical' && this.roundPhase === 'prep') {
          const staged = clampToPrepStagingPosition(
            nextX,
            nextZ,
            player.team,
            this.attackingTeam,
            map
          );
          nextX = staged.x;
          nextZ = staged.z;
          // Prevent defenders who are inside the building from exiting early during Prep
          if (
            player.team === this.defendingTeam &&
            map.buildingBounds &&
            !this.isOutsideBuilding(map, player.x, player.z)
          ) {
            const b = map.buildingBounds;
            nextX = Math.max(b.minX + 0.6, Math.min(b.maxX - 0.6, nextX));
            nextZ = Math.max(b.minZ + 0.6, Math.min(b.maxZ - 0.6, nextZ));
          }
        }

        const floorY = groundHeightAt(nextX, nextZ, player.y, map.boxes, map.ramps, this.brokenIds);
        if (player.y <= floorY + 0.12) {
          player.airborneSince = 0;
          player.jumpOriginY = floorY;
        }

        // Enforce vertical fly-hack & rappel-cancel anti-exploit caps
        let nextY = msg.y;
        if (nextY > player.y + maxUpStep) {
          nextY = player.y + maxUpStep;
        }
        // Rappel-cancel anti-exploit: detaching from rappel NEVER grants an upward boost
        if (wasRappelling && prevAnchor) {
          nextY = Math.min(nextY, player.y);
        }
        // Cap peak jump/mantle height above jump origin
        if (nextY > player.jumpOriginY + maxAirRise && nextY > floorY + 0.2) {
          nextY = Math.max(floorY, player.jumpOriginY + maxAirRise);
        }
        if (nextY > floorY + 0.15) {
          if (player.airborneSince === 0) {
            player.airborneSince = now;
          } else if (now - player.airborneSince > 1700) {
            nextY = Math.max(floorY, player.y - GRAVITY * dt * 0.5);
          }
        } else {
          player.airborneSince = 0;
          player.jumpOriginY = floorY;
        }

        player.x = nextX;
        player.z = nextZ;
        player.y = Math.max(floorY, Math.min(8.5, nextY));
      }

      player.yaw = Number.isFinite(msg.yaw) ? msg.yaw : player.yaw;
      player.pitch = Number.isFinite(msg.pitch)
        ? Math.max(-1.45, Math.min(1.45, msg.pitch))
        : player.pitch;
      const reqSpeed = Math.hypot(msg.vx, msg.vz);
      const maxVel = maxSpeed * 1.35;
      if (reqSpeed > maxVel && reqSpeed > 1e-6) {
        const vScale = maxVel / reqSpeed;
        player.vx = msg.vx * vScale;
        player.vz = msg.vz * vScale;
      } else {
        player.vx = Number.isFinite(msg.vx) ? msg.vx : 0;
        player.vz = Number.isFinite(msg.vz) ? msg.vz : 0;
      }
      player.crouching = player.downed ? false : wantCrouch;
      player.prone = player.downed ? true : wantProne;
      const nowSprinting = Boolean(msg.sprinting) && !player.crouching && !player.prone && !player.downed;
      if (player.sprinting && !nowSprinting) {
        player.sprintEndedAt = now;
      }
      player.sprinting = nowSprinting;
      player.stanching = player.downed && Boolean(msg.stanching);

      // Louder prone-crawl & movement acoustic awareness for nearby enemy bots in Tactical Action phase
      if (this.mode === 'tactical' && this.roundPhase === 'action' && !player.downed) {
        const movingNow = Math.hypot(player.vx, player.vz) > 0.25;
        if (movingNow) {
          const op = OPERATORS[player.operatorId];
          const noiseRadius = getMovementNoiseRadius({
            speedRating: op?.speedRating ?? 2,
            sprinting: player.sprinting,
            crouching: player.crouching,
            prone: player.prone,
            slowWalk: Boolean(msg.slowWalk),
            moving: true,
          });
          if (noiseRadius >= 8.0 && player.cloakUntil <= now) {
            for (const listener of this.players.values()) {
              if (!listener.isBot || !listener.bot || listener.team === player.team) continue;
              if (listener.eliminated || listener.deadUntil > now) continue;
              if (
                Math.hypot(player.x - listener.x, player.z - listener.z) <= noiseRadius &&
                Math.abs(player.y - listener.y) <= 2.6 &&
                !listener.bot.cachedVisibleId
              ) {
                listener.bot.lastKnownEnemyX = player.x;
                listener.bot.lastKnownEnemyY = player.y;
                listener.bot.lastKnownEnemyZ = player.z;
                listener.bot.alertUntil = Math.max(listener.bot.alertUntil, now + 1800);
              }
            }
          }
        }
      }

      player.lean =
        !player.rappelling && !player.downed && Number.isFinite(msg.lean)
          ? Math.max(-1, Math.min(1, Number(msg.lean)))
          : 0;
      if (player.downed) {
        player.rappelling = false;
        player.rappelAnchorId = null;
        player.rappelInverted = false;
      }

      if (msg.weapon && WEAPONS[msg.weapon] && player.weapon !== msg.weapon) {
        player.weaponEnergy[player.weapon] = player.energy;
        player.weapon = msg.weapon;
        player.energy = Math.min(player.weaponEnergy[msg.weapon], this.getMaxAmmoForWeapon(msg.weapon, true));
        player.reloadingUntil = 0;
        player.reloadTargetAmmo = 0;
      }

      this.lagHistory.record(player.id, {
        time: now,
        x: player.x,
        y: player.y,
        z: player.z,
        yaw: player.yaw,
        lean: player.lean,
        crouching: player.crouching,
        prone: player.prone,
      });
    } else if (msg.type === 'shoot') {
      if (this.lobbyStage !== 'live' || player.downed) return;
      this.handleShoot(player, msg.origin, msg.dir, msg.weapon, now, Boolean(msg.ads), msg.shotDelayMs);
    } else if (msg.type === 'reload') {
      if (this.lobbyStage !== 'live' || player.downed) return;
      if (player.reloadingUntil <= now && !player.eliminated && player.deadUntil <= now) {
        this.startPlayerReload(player, now);
      }
    } else if (msg.type === 'gadget') {
      if (this.lobbyStage !== 'live' || player.downed) return;
      this.handleGadget(player, msg.origin, msg.dir, now);
    } else if (msg.type === 'breach_charge') {
      if (this.lobbyStage !== 'live' || player.downed) return;
      this.handleBreachCharge(player, msg.origin, msg.dir, now);
    } else if (msg.type === 'melee') {
      if (this.lobbyStage !== 'live' || player.downed) return;
      this.handleMelee(player, msg.origin, msg.dir, now);
    } else if (msg.type === 'ping') {
      if (this.lobbyStage !== 'live') return;
      // Dead/eliminated teammates in Tactical Breach can still ping from cameras/drones!
      this.handlePing(player, msg.x, msg.y, msg.z, msg.kind ?? 'yellow', msg.label, now);
    } else if (msg.type === 'cam_scan') {
      if (this.lobbyStage !== 'live') return;
      // Dead/eliminated teammates in Tactical Breach can still scan on live team cameras/drones!
      this.handleCamScan(player, msg.targetIds, now, msg.camId, msg.camPos);
    } else if (msg.type === 'interact') {
      this.interactHeld.set(playerId, msg.active);
      if (msg.active) {
        this.tryVestCratePickup(player, now);
      } else if (this.activeChannel?.playerId === playerId) {
        this.cancelActiveChannel();
      }
    } else if (msg.type === 'restart') {
      this.matchId += 1;
      const nextMode = msg.mode ?? this.mode;
      if (msg.customRules) this.setCustomRules(msg.customRules);
      const nextMap = msg.mapId ?? this.mapId;
      const lobby = msg.useSiegeLobby ?? this.siegeLobbyEnabled;
      this.initMatch(nextMode, nextMap, lobby);
      this.sink.broadcast({ type: 'snapshot', snapshot: this.buildSnapshot(now) });
    }
  }

  private broadcastOrSendSnapshots(now: number): void {
    if (this.mode === 'tactical') {
      let hasRecipient = false;
      for (const p of this.players.values()) {
        if (!p.isBot && !p.disconnected) {
          hasRecipient = true;
          break;
        }
      }
      if (!hasRecipient) return;
      const base = this.getOrBuildTickBaseSnapshot(now);
      for (const p of this.players.values()) {
        if (!p.isBot && !p.disconnected) {
          this.sink.sendToPlayer(p.id, {
            type: 'snapshot',
            snapshot: this.filterSnapshotForPlayer(base, p.id, now),
          });
        }
      }
    } else {
      this.sink.broadcast({
        type: 'snapshot',
        snapshot: this.buildSnapshot(now),
      });
    }
  }

  public step(now = Date.now()): void {
    this.stateVersion++;
    const dt = Math.min(0.1, Math.max(0, (now - this.lastTickAt) / 1000));
    this.lastTickAt = now;
    this.updateTickHumanFlags();

    this.activeSmokes.length = 0;
    for (const g of this.gadgets) {
      if (g.kind === 'smoke_cloud' && g.expiresAt > now) {
        this.activeSmokes.push(g);
      }
    }

    if (this.lobbyStage === 'map_vote') {
      for (const item of this.botVoteSchedule) {
        if (now >= item.castAt && !this.botVotes.has(item.botName)) {
          this.botVotes.set(item.botName, item.mapId);
          this.lobbyStaticCache = null;
        }
      }
      if (now >= this.lobbyStageEndsAt) {
        this.mapId = this.computeWinningMap();
        this.activeSitePairId = this.getMap().sitePairs[0]?.id ?? '';
        this.resetMapEntities(now);
        if (this.mode === 'tactical' && this.rules.bansEnabled) {
          this.startOperatorBanStage(now);
        } else {
          this.startDeploySelectStage(now);
        }
      }
      this.broadcastOrSendSnapshots(now);
      return;
    }

    if (this.lobbyStage === 'operator_ban') {
      if (now >= this.lobbyStageEndsAt) {
        this.finalizeOperatorBans(now);
        this.startDeploySelectStage(now);
      }
      this.broadcastOrSendSnapshots(now);
      return;
    }

    if (this.lobbyStage === 'deploy_select') {
      if (now >= this.lobbyStageEndsAt) {
        this.finalizeDeployAndGoLive(now);
      }
      this.broadcastOrSendSnapshots(now);
      return;
    }

    if (now > this.botAttackWindowResetAt) {
      this.botAttackWindowResetAt = now + 420;
      this.botAttacksInWindow = 0;
    }

    if (this.phase === 'active') {
      if (this.mode === 'classic') {
        this.stepClassic(dt, now);
      } else {
        this.stepTactical(dt, now);
      }
      for (const p of this.players.values()) {
        if (!p.eliminated && p.deadUntil <= now) {
          this.lagHistory.record(p.id, {
            time: now,
            x: p.x,
            y: p.y,
            z: p.z,
            yaw: p.yaw,
            lean: p.lean,
            crouching: p.crouching,
            prone: p.prone,
          });
        }
      }
    }

    this.broadcastOrSendSnapshots(now);
  }

  private stepClassic(dt: number, now: number): void {
    if (now >= this.matchEndsAt) {
      this.phase = 'ended';
      if (this.teamScores.cobalt > this.teamScores.crimson) this.winner = 'cobalt';
      else if (this.teamScores.crimson > this.teamScores.cobalt) this.winner = 'crimson';
      else this.winner = 'draw';
      return;
    }

    this.updatePickups(now);
    this.stepGadgets(now);

    for (const player of this.players.values()) {
      if (player.deadUntil > 0 && now >= player.deadUntil) {
        this.respawnPlayer(player, undefined, now);
        continue;
      }
      if (player.deadUntil > now) continue;

      if (player.reloadingUntil > 0 && now >= player.reloadingUntil) {
        this.completePlayerReload(player);
      }

      this.checkPlayerPickups(player, now);
      if (player.isBot && player.bot) {
        this.updateBot(player, player.bot, dt, now);
      }
    }
  }

  private stepTactical(dt: number, now: number): void {
    this.stepDronesAndIntel(dt, now);

    if (this.roundPhase === 'prep') {
      if (now >= this.phaseEndsAt) {
        this.roundPhase = 'action';
        this.phaseEndsAt = now + this.getEffectiveActionMs();
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'action_start',
          label: `Round ${this.roundNumber} Live`,
        });
      }
    } else if (this.roundPhase === 'round_end') {
      if (now >= this.phaseEndsAt) {
        const shouldSwapSides =
          this.roundNumber === TACTICAL_SIDE_SWAP_ROUND || this.overtime;
        this.roundNumber += 1;
        if (shouldSwapSides) {
          const prevAtt = this.attackingTeam;
          this.attackingTeam = this.defendingTeam;
          this.defendingTeam = prevAtt;
          this.lockedSitePairIds.clear();
          this.sink.broadcast({
            type: 'tactical_event',
            kind: 'side_swap',
            label: this.overtime ? 'Overtime · Sides Swapped' : 'Halftime · Sides Swapped',
          });
        }
        if (this.siegeLobbyEnabled) {
          this.resetMapEntities(now);
          this.startDeploySelectStage(now);
        } else {
          this.startTacticalRound(now);
        }
      }
      return;
    }

    this.updatePickups(now);
    this.stepGadgets(now);
    const map = this.getMap();
    const activeSites = this.getActiveObjectiveSites();

    // Resolve completed channels before bot combat ticks on the same frame
    if (this.activeChannel && now - this.activeChannel.startedAt >= this.getChannelDurationMs(this.activeChannel.action)) {
      this.stepObjectiveChanneling(now);
      if ((this.roundPhase as RoundPhase) === 'round_end' || (this.phase as 'active' | 'ended') === 'ended') {
        return;
      }
    }

    for (const player of this.players.values()) {
      if (player.eliminated || player.deadUntil > now) continue;

      if (player.reloadingUntil > 0 && now >= player.reloadingUntil) {
        this.completePlayerReload(player);
      }

      if (player.shieldActiveUntil > 0 && (now >= player.shieldActiveUntil || player.shieldDurability <= 0)) {
        player.shieldActiveUntil = 0;
        player.shieldDurability = 0;
      }

      this.checkPlayerPickups(player, now);
      this.tryVestCratePickup(player, now);

      // Defuser pickup for living, non-downed attackers
      if (
        this.droppedDefuserPos &&
        !this.plantedSiteId &&
        player.team === this.attackingTeam &&
        !player.downed &&
        !(this.droppedDefuserIgnoreId === player.id && now < this.droppedDefuserIgnoreUntil)
      ) {
        const dDef = Math.hypot(
          player.x - this.droppedDefuserPos[0],
          player.z - this.droppedDefuserPos[2]
        );
        const yDiff = Math.abs(player.y - this.droppedDefuserPos[1]);
        const pickupRange = this.interactHeld.get(player.id) ? 2.2 : 1.65;
        if (dDef <= pickupRange && yDiff <= 1.6) {
          this.defuserCarrierId = player.id;
          this.droppedDefuserPos = null;
          this.sink.broadcast({
            type: 'tactical_event',
            kind: 'defuser_picked_up',
            team: this.attackingTeam,
            playerId: player.id,
            x: player.x,
            y: player.y + 0.5,
            z: player.z,
            label: `${player.name} Recovered Defuser`,
          });
        }
      }

      // Hidden bomb site discovery for attackers
      if (!this.objectivesDiscovered && player.team === this.attackingTeam && !player.downed) {
        const eyeY = player.y + getEyeHeightForStance(player.crouching, player.prone);
        for (const site of activeSites) {
          const distSite = Math.hypot(player.x - site.x, player.z - site.z);
          if (
            Math.abs(player.y - site.y) <= 2.2 &&
            (distSite <= site.radius ||
              (distSite <= 13.0 &&
                hasLineOfSight(player.x, eyeY, player.z, site.x, site.y + 1.4, site.z, map.boxes, this.brokenIds)))
          ) {
            this.objectivesDiscovered = true;
            player.score += 50;
            this.sink.broadcast({
              type: 'tactical_event',
              kind: 'sites_discovered',
              team: this.attackingTeam,
              playerId: player.id,
              x: site.x,
              y: site.y + 0.9,
              z: site.z,
              label: 'Bomb Sites Located',
            });
            break;
          }
        }
      }

      // Defender early outside runout detection during Action phase
      if (this.roundPhase === 'action' && player.team === this.defendingTeam && map.buildingBounds) {
        if (this.isOutsideBuilding(map, player.x, player.z)) {
          if (player.outsideSince === 0) {
            player.outsideSince = now;
          } else if (now - player.outsideSince >= 1000) {
            player.outsideDetected = true;
            player.revealedUntil = Math.max(player.revealedUntil, now + 1500);
            if (now - player.lastRunoutBroadcastAt >= 3000) {
              player.lastRunoutBroadcastAt = now;
              this.sink.broadcast({
                type: 'tactical_event',
                kind: 'defender_runout',
                team: this.defendingTeam,
                playerId: player.id,
                x: player.x,
                y: player.y + 1.4,
                z: player.z,
                label: 'Defender Detected Outside',
              });
            }
          }
        } else {
          player.outsideSince = 0;
          player.outsideDetected = false;
        }
      } else {
        player.outsideSince = 0;
        player.outsideDetected = false;
      }

      if (player.isBot && player.bot) {
        this.updateBot(player, player.bot, dt, now);
      }
    }

    // Prune expired tactical pings
    if (this.tacticalPings.length > 0) {
      this.tacticalPings = this.tacticalPings.filter((p) => p.expiresAt > now);
    }

    if (this.roundPhase === 'prep') {
      this.stepObjectiveChanneling(now);
    }

    if (this.roundPhase === 'action') {
      this.stepDownedPlayers(now);
      this.stepObjectiveChanneling(now);

      if (this.plantedSiteId && now >= this.detonateAt) {
        if (this.plantPos) {
          this.triggerExplosion(this.plantPos[0], this.plantPos[1], this.plantPos[2], 7.5, null, 'charge', now);
          this.sink.broadcast({
            type: 'tactical_event',
            kind: 'detonated',
            team: this.attackingTeam,
            x: this.plantPos[0],
            y: this.plantPos[1],
            z: this.plantPos[2],
            label: 'Prism Breach Detonated',
          });
        }
        this.resolveRoundWin(this.attackingTeam, 'detonated', now);
        return;
      }

      // Secondary Tactical Objectives: Secure Zone & VIP/Hostage Extraction
      if (this.rules.objectiveMode === 'secure_zone' && activeSites[0]) {
        const zone = activeSites[0];
        let atkIn = 0;
        let defIn = 0;
        for (const p of this.players.values()) {
          if (p.eliminated || p.deadUntil > now || p.downed) continue;
          if (
            Math.abs(p.y - zone.y) < 2.2 &&
            Math.hypot(p.x - zone.x, p.z - zone.z) <= zone.radius
          ) {
            if (p.team === this.attackingTeam) atkIn += 1;
            else defIn += 1;
          }
        }
        const wasContested = this.secureContested;
        this.secureContested = atkIn > 0 && defIn > 0;
        if (this.secureContested) {
          this.secureSecuringTeam = null;
          if (!wasContested) {
            this.sink.broadcast({
              type: 'tactical_event',
              kind: 'zone_contested',
              label: 'Zone Contested',
            });
          }
        } else if (atkIn > 0) {
          this.secureSecuringTeam = this.attackingTeam;
          this.secureProgress = Math.min(100, this.secureProgress + (dt / TACTICAL_SECURE_ZONE_SEC) * 100);
          if (this.secureProgress >= 100) {
            this.sink.broadcast({
              type: 'tactical_event',
              kind: 'zone_secured',
              team: this.attackingTeam,
              x: zone.x,
              y: zone.y,
              z: zone.z,
              label: 'Zone Secured',
            });
            this.resolveRoundWin(this.attackingTeam, 'zone_secured', now);
            return;
          }
        } else {
          this.secureSecuringTeam = null;
        }
      } else if (this.rules.objectiveMode === 'hostage' && this.hostageState) {
        if (this.hostageState.status === 'escorted' && this.hostageState.carrierId) {
          const carrier = this.players.get(this.hostageState.carrierId);
          if (!carrier || carrier.eliminated || carrier.downed || carrier.deadUntil > now) {
            this.hostageState.carrierId = null;
            this.hostageState.status = 'waiting';
            this.sink.broadcast({
              type: 'tactical_event',
              kind: 'hostage_dropped',
              x: this.hostageState.x,
              y: this.hostageState.y,
              z: this.hostageState.z,
              label: 'VIP Dropped',
            });
          } else {
            this.hostageState.x = carrier.x;
            this.hostageState.y = carrier.y;
            this.hostageState.z = carrier.z;
            const [ex, ey, ez] = this.hostageState.extractPos;
            if (
              Math.abs(carrier.y - ey) < 2.2 &&
              Math.hypot(carrier.x - ex, carrier.z - ez) <= this.hostageState.extractRadius
            ) {
              this.hostageState.status = 'extracted';
              carrier.plants += 1;
              carrier.score += 200;
              this.sink.broadcast({
                type: 'tactical_event',
                kind: 'hostage_extracted',
                team: this.attackingTeam,
                playerId: carrier.id,
                x: ex,
                y: ey,
                z: ez,
                label: 'VIP Extracted',
              });
              this.resolveRoundWin(this.attackingTeam, 'hostage_extracted', now);
              return;
            }
          }
        }
      }

      const timerPausedByObjective =
        this.plantedSiteId !== null ||
        (this.rules.objectiveMode === 'secure_zone' && (this.secureContested || this.secureSecuringTeam !== null)) ||
        (this.rules.objectiveMode === 'hostage' && this.hostageState?.status === 'escorted');

      if (!timerPausedByObjective && now >= this.phaseEndsAt) {
        this.resolveRoundWin(this.defendingTeam, 'time_expired', now);
        return;
      }

      let standingAttackers = 0;
      let standingDefenders = 0;
      for (const p of this.players.values()) {
        if (p.eliminated || p.deadUntil > now || p.downed) continue;
        if (p.team === this.attackingTeam) standingAttackers += 1;
        else standingDefenders += 1;
      }

      if (standingDefenders === 0) {
        this.eliminateDownedTeam(this.defendingTeam, now);
        this.resolveRoundWin(this.attackingTeam, 'elimination', now);
      } else if (standingAttackers === 0 && !this.plantedSiteId) {
        this.eliminateDownedTeam(this.attackingTeam, now);
        this.resolveRoundWin(this.defendingTeam, 'elimination', now);
      }
    }
  }

  private hasStandingTeammate(target: InternalPlayer, now: number): boolean {
    for (const other of this.players.values()) {
      if (other.id === target.id || other.team !== target.team) continue;
      if (!other.eliminated && other.deadUntil <= now && !other.downed) {
        return true;
      }
    }
    return false;
  }

  private eliminateDownedTeam(team: TeamId, now: number): void {
    const opponentTeam: TeamId = team === 'cobalt' ? 'crimson' : 'cobalt';
    for (const p of this.players.values()) {
      if (p.team === team && p.downed && !p.eliminated) {
        const killerId = p.downedById && p.downedById !== p.id ? p.downedById : 'round_wipe';
        const killerName = p.downedByName || 'Round Wipe';
        p.downed = false;
        p.downedUntil = 0;
        p.downedById = null;
        p.downedByName = '';
        p.hp = 0;
        p.deaths += 1;
        p.eliminated = true;
        p.deadUntil = now + 999999999;
        this.sink.broadcast({
          type: 'elimination',
          event: {
            id: `elim-${this.nextEntitySeq++}`,
            killerId,
            killerName,
            killerTeam: opponentTeam,
            victimId: p.id,
            victimName: p.name,
            victimTeam: p.team,
            weapon: 'pulse',
            timestamp: now,
          },
        });
      }
    }
  }

  private getMaxAmmoForWeapon(weaponId: WeaponId, hasChambered = true): number {
    if (this.mode === 'tactical') {
      return getTacticalMaxAmmo(weaponId, hasChambered);
    }
    return WEAPONS[weaponId].maxEnergy;
  }

  private startPlayerReload(player: InternalPlayer, now: number): void {
    const spec = WEAPONS[player.weapon];
    const maxCap = this.getMaxAmmoForWeapon(player.weapon, true);
    if (player.energy >= maxCap) return;
    if (this.mode === 'tactical') {
      const hasChambered = player.energy > 0;
      const reloadMs = computeReloadDurationMs(player.weapon, player.energy);
      player.reloadingUntil = now + reloadMs;
      player.reloadTargetAmmo = getTacticalMaxAmmo(player.weapon, hasChambered);
    } else {
      player.reloadingUntil = now + spec.reloadMs;
      player.reloadTargetAmmo = spec.maxEnergy;
    }
  }

  private completePlayerReload(player: InternalPlayer): void {
    player.reloadingUntil = 0;
    const targetAmmo =
      player.reloadTargetAmmo > 0
        ? player.reloadTargetAmmo
        : this.getMaxAmmoForWeapon(player.weapon, false);
    player.energy = targetAmmo;
    player.weaponEnergy[player.weapon] = targetAmmo;
    player.reloadTargetAmmo = 0;
  }

  private handleRappelAction(
    player: InternalPlayer,
    action: 'toggle_invert' | 'window_entry' | 'corner_wrap',
    targetAnchorId: string | undefined,
    windowId: string | undefined,
    now: number
  ): void {
    if (!player.rappelling || !player.rappelAnchorId) return;
    const map = this.getMap();
    const curAnchor = map.rappels.find((r) => r.id === player.rappelAnchorId);
    if (!curAnchor) return;

    if (action === 'toggle_invert') {
      player.rappelInverted = !player.rappelInverted;
      this.sink.broadcast({
        type: 'tactical_event',
        kind: 'rappel',
        team: player.team,
        playerId: player.id,
        x: player.x,
        y: player.y + 1.1,
        z: player.z,
        label: player.rappelInverted ? 'Inverted Rappel' : 'Upright Rappel',
      });
      return;
    }

    if (action === 'corner_wrap') {
      // Allow wrapping 90° onto an adjacent exterior facade anchor around a building corner
      let nextAnchor = targetAnchorId
        ? map.rappels.find((r) => r.id === targetAnchorId) ?? null
        : null;
      if (!nextAnchor || nextAnchor.id === curAnchor.id) {
        let bestD = 26;
        for (const cand of map.rappels) {
          if (cand.id === curAnchor.id) continue;
          const d = Math.hypot(cand.x - player.x, cand.z - player.z);
          if (d < bestD) {
            bestD = d;
            nextAnchor = cand;
          }
        }
      }
      if (!nextAnchor) return;
      const dist = Math.hypot(nextAnchor.x - player.x, nextAnchor.z - player.z);
      if (dist > 26) return;
      const nextBasis = getRappelWallBasis(nextAnchor);
      const nextSpan = getRappelFacadeSpan(nextAnchor, map.buildingBounds);
      const projLat =
        (player.x - nextAnchor.x) * nextBasis.rightX +
        (player.z - nextAnchor.z) * nextBasis.rightZ;
      const clampedLat = Math.max(nextSpan.minOffset, Math.min(nextSpan.maxOffset, projLat));
      player.rappelAnchorId = nextAnchor.id;
      player.x = nextAnchor.x + nextBasis.rightX * clampedLat;
      player.z = nextAnchor.z + nextBasis.rightZ * clampedLat;
      player.y = Math.max(nextAnchor.bottomY, Math.min(nextAnchor.topY, player.y));
      this.sink.broadcast({
        type: 'tactical_event',
        kind: 'rappel',
        team: player.team,
        playerId: player.id,
        x: player.x,
        y: player.y + 1.1,
        z: player.z,
        label: 'Rappel Corner Wrap',
      });
      return;
    }

    if (action === 'window_entry') {
      // Find nearby exterior glass/barricade window within 3.8m and swing feet-first inside
      let targetBox = windowId
        ? map.boxes.find((b) => b.id === windowId && (b.kind === 'glass' || b.kind === 'barricade')) ?? null
        : null;
      if (!targetBox) {
        let bestD = 3.8;
        for (const b of map.boxes) {
          if (b.kind !== 'glass' && b.kind !== 'barricade') continue;
          const cx = (b.minX + b.maxX) / 2;
          const cy = (b.minY + b.maxY) / 2;
          const cz = (b.minZ + b.maxZ) / 2;
          const d = Math.hypot(cx - player.x, cy - (player.y + 0.9), cz - player.z);
          if (d < bestD) {
            bestD = d;
            targetBox = b;
          }
        }
      }
      if (!targetBox) return;
      const bx = (targetBox.minX + targetBox.maxX) / 2;
      const by = (targetBox.minY + targetBox.maxY) / 2;
      const bz = (targetBox.minZ + targetBox.maxZ) / 2;
      const dist = Math.hypot(bx - player.x, bz - player.z);
      if (dist > 4.2) return;

      // Hot-breach: if the swinging player planted a breach/thermic charge on this window, detonate it right as they swing in!
      const plantedCharge = this.gadgets.find(
        (g) =>
          g.ownerId === player.id &&
          (g.kind === 'breach_charge' || g.kind === 'thermic_charge') &&
          g.hp > 0 &&
          Math.hypot(g.x - bx, g.y - by, g.z - bz) <= 3.6
      );
      if (plantedCharge) {
        plantedCharge.expiresAt = now;
        const prevInvuln = player.invulnUntil;
        player.invulnUntil = Math.max(player.invulnUntil, now + 500);
        this.triggerExplosion(
          plantedCharge.x,
          plantedCharge.y,
          plantedCharge.z,
          plantedCharge.radius,
          player,
          plantedCharge.kind === 'thermic_charge' ? 'thermic' : 'breach',
          now
        );
        player.invulnUntil = prevInvuln;
      }

      // Smash intact window/barricade on hot-entry!
      const st = this.destructibles.get(targetBox.id);
      if (st && !st.broken) {
        this.damageDestructible(targetBox.id, 999, player);
      }
      // Swing inside toward building center (0, 0)
      const inDx = -Math.sign(bx) || 0;
      const inDz = -Math.sign(bz) || 0;
      const w = targetBox.maxX - targetBox.minX;
      const d = targetBox.maxZ - targetBox.minZ;
      const landX = w >= d ? bx : bx + inDx * 1.45;
      const landZ = w >= d ? bz + inDz * 1.45 : bz;
      const landY = groundHeightAt(landX, landZ, Math.max(player.y, targetBox.minY + 0.2), map.boxes, map.ramps, this.brokenIds);
      player.rappelling = false;
      player.rappelAnchorId = null;
      player.rappelInverted = false;
      player.x = landX;
      player.z = landZ;
      player.y = landY;
      player.airborneSince = 0;
      player.jumpOriginY = landY;
      this.sink.broadcast({
        type: 'tactical_event',
        kind: 'rappel_window_entry',
        team: player.team,
        playerId: player.id,
        x: landX,
        y: landY + 1.0,
        z: landZ,
        label: 'Window Hot-Entry',
      });
      void now;
    }
  }

  private stepDownedPlayers(now: number): void {
    const dtMs = this.lastTickAt > 0 ? Math.min(250, Math.max(0, now - this.lastTickAt)) : 50;
    for (const p of this.players.values()) {
      if (!p.downed || p.eliminated || p.deadUntil > now) continue;
      // Holding stanch-bleed halves bleed-out rate (30s -> 60s)
      if (p.stanching && dtMs > 0) {
        p.downedUntil += dtMs * 0.5;
      }
      if (now >= p.downedUntil) {
        const killerId = p.downedById && p.downedById !== p.id ? p.downedById : 'bleedout';
        const killerName = p.downedByName || 'Bled Out';
        p.downed = false;
        p.downedUntil = 0;
        p.downedById = null;
        p.downedByName = '';
        p.hp = 0;
        p.deaths += 1;
        p.eliminated = true;
        p.deadUntil = now + 999999999;
        this.sink.broadcast({
          type: 'elimination',
          event: {
            id: `elim-${this.nextEntitySeq++}`,
            killerId,
            killerName,
            killerTeam: p.team === 'cobalt' ? 'crimson' : 'cobalt',
            victimId: p.id,
            victimName: p.name,
            victimTeam: p.team,
            weapon: 'pulse',
            timestamp: now,
          },
        });
      }
    }
  }

  private startTacticalRound(now: number): void {
    this.roundPhase = 'prep';
    const prepMs = this.getEffectivePrepMs();
    this.phaseEndsAt = now + prepMs;
    this.secureProgress = 0;
    this.secureContested = false;
    this.secureSecuringTeam = null;
    this.surrenderVoters.clear();
    if (this.rules.objectiveMode === 'hostage') {
      const map = this.getMap();
      const sites = this.getActiveObjectiveSites();
      const vipSite = sites[0] ?? map.objectiveSites[0];
      const extSpawn = map.cobaltSpawns[0] ?? { x: -30, y: 0, z: 0 };
      this.hostageState = {
        x: vipSite.x,
        y: vipSite.y,
        z: vipSite.z,
        carrierId: null,
        status: 'waiting',
        extractPos: [extSpawn.x, extSpawn.y, extSpawn.z],
        extractRadius: 4.5,
      };
    } else {
      this.hostageState = null;
    }
    this.plantedSiteId = null;
    this.plantPos = null;
    this.detonateAt = 0;
    this.objectivesDiscovered = false;
    this.droppedDefuserPos = null;
    if (!this.activeSitePairId) {
      this.activeSitePairId = this.getMap().sitePairs[0]?.id ?? '';
    }
    this.resetMapEntities(now);

    const activeSites = this.getActiveObjectiveSites();
    const siteCount = Math.max(1, activeSites.length);
    const chosenExecuteIdx = (this.roundSiteSeed + this.roundNumber - 1) % siteCount;
    this.teamBlackboards.cobalt = {
      executeSiteIdx: chosenExecuteIdx,
      calloutX: 0,
      calloutY: 0,
      calloutZ: 0,
      calloutAt: 0,
      calloutTargetId: null,
    };
    this.teamBlackboards.crimson = {
      executeSiteIdx: chosenExecuteIdx,
      calloutX: 0,
      calloutY: 0,
      calloutZ: 0,
      calloutAt: 0,
      calloutTargetId: null,
    };

    let cIdx = 0;
    let rIdx = 0;
    let cBotIdx = 0;
    let rBotIdx = 0;
    for (const player of this.players.values()) {
      const idx = player.team === 'cobalt' ? cIdx++ : rIdx++;
      if (player.isBot) {
        const isAttacker = player.team === this.attackingTeam;
        const pool = isAttacker ? ATTACKER_DEFAULT_POOL : DEFENDER_DEFAULT_POOL;
        const botRank = player.team === 'cobalt' ? cBotIdx++ : rBotIdx++;
        const nextOp = this.pickUnbannedOperator(pool[botRank % pool.length], isAttacker);
        this.applyOperatorStats(player, nextOp);
        player.secondaryGadget = isAttacker
          ? botRank % 2 === 1
            ? 'hard_breach_charge'
            : 'breach_charge'
          : 'impact_charge';
        if (player.bot) {
          player.bot.archetype = player.archetype;
          player.bot.role = assignBotRole(isAttacker, botRank, player.archetype);
          player.bot.nextGadgetAt = now + (isAttacker ? prepMs + 1800 : 1200) + botRank * 450;
          player.bot.nextBreachAt = now + prepMs + 2200 + botRank * 650;
          player.bot.channelingObjective = false;
          player.bot.nextDecisionAt = 0;
          player.bot.repathAt = 0;
          player.bot.nextScanAt = 0;
          player.bot.cachedClosestId = null;
          player.bot.cachedVisibleId = null;
          player.bot.stuckTicks = 0;
          player.bot.lastProgressAt = now;
          player.bot.lastProgressX = player.x;
          player.bot.lastProgressZ = player.z;
          player.bot.consecutiveStucks = 0;
          player.bot.escapeUntil = 0;
          player.bot.spottedTargetId = null;
          player.bot.lastSeenAt = 0;
          player.bot.alertUntil = 0;
          player.bot.threatId = null;
          player.bot.retreatUntil = 0;
          player.bot.burstRemaining = 0;
          player.bot.burstPauseUntil = 0;
        }
      } else if (player.pendingOperatorId) {
        this.applyOperatorStats(
          player,
          this.pickUnbannedOperator(player.pendingOperatorId, player.team === this.attackingTeam)
        );
        player.pendingOperatorId = undefined;
      } else {
        this.applyOperatorStats(
          player,
          this.pickUnbannedOperator(player.operatorId, player.team === this.attackingTeam)
        );
      }

      this.respawnPlayer(player, idx, now);
    }

    this.assignDefuserCarrier();

    // Spawn 1 initial live Recon Drone for each human attacker at Prep start (bots deploy theirs on Prep tick)
    for (const player of this.players.values()) {
      if (!player.isBot && player.team === this.attackingTeam && player.droneCharges > 0) {
        this.spawnDroneForPlayer(player, now);
      }
    }

    this.sink.broadcast({
      type: 'tactical_event',
      kind: 'round_start',
      team: this.attackingTeam,
      label: `Round ${this.roundNumber} · Prep`,
    });
  }

  private resolveRoundWin(winnerTeam: TeamId, reason: RoundWinReason, now: number): void {
    if (this.roundPhase === 'round_end' || this.phase === 'ended') return;

    this.roundScores[winnerTeam] += 1;
    this.teamScores[winnerTeam] += 1;
    this.activeChannel = null;
    this.botReinforceChannels.clear();

    const winnerSide: TacticalSide = winnerTeam === this.attackingTeam ? 'attackers' : 'defenders';
    if (winnerSide === 'defenders' && this.activeSitePairId) {
      this.lockedSitePairIds.add(this.activeSitePairId);
      this.lobbyStaticCache = null;
    }

    let enteredOvertimeNow = false;
    if (
      this.rules.overtimeEnabled &&
      !this.overtime &&
      this.roundScores.cobalt === this.rules.roundsToWin - 1 &&
      this.roundScores.crimson === this.rules.roundsToWin - 1
    ) {
      this.overtime = true;
      this.winTargetRounds = this.rules.roundsToWin + 1;
      enteredOvertimeNow = true;
      this.sink.broadcast({
        type: 'tactical_event',
        kind: 'overtime',
        label: `Overtime · First to ${this.winTargetRounds}`,
      });
    }

    const matchFinished = this.roundScores[winnerTeam] >= this.winTargetRounds;
    const isSideSwapNext =
      !matchFinished && (this.roundNumber === TACTICAL_SIDE_SWAP_ROUND || this.overtime);
    const isMatchPoint =
      !matchFinished &&
      (this.roundScores.cobalt === this.winTargetRounds - 1 ||
        this.roundScores.crimson === this.winTargetRounds - 1);

    const topWinnerPlayer = Array.from(this.players.values())
      .filter((p) => p.team === winnerTeam)
      .sort((a, b) => b.score - a.score)[0];

    const outcome: RoundOutcomeSnapshot = {
      roundNumber: this.roundNumber,
      winnerTeam,
      winnerSide,
      reason,
      isSideSwapNext,
      isOvertimeNext: enteredOvertimeNow,
      isMatchPoint,
      roundMvpName: topWinnerPlayer?.name,
    };
    this.lastRoundOutcome = outcome;
    this.roundHistory.push({ ...outcome });

    this.sink.broadcast({
      type: 'tactical_event',
      kind: 'round_end',
      team: winnerTeam,
      label:
        reason === 'detonated'
          ? 'Defuser Detonated'
          : reason === 'defused'
            ? 'Defuser Disabled'
            : reason === 'zone_secured'
              ? 'Zone Secured'
              : reason === 'hostage_extracted'
                ? 'VIP Extracted'
                : reason === 'surrender'
                  ? 'Team Surrendered'
                  : reason === 'time_expired'
                    ? 'Time Expired'
                    : 'Squad Eliminated',
    });

    if (matchFinished) {
      this.phase = 'ended';
      this.winner = winnerTeam;
      this.roundPhase = 'round_end';
      this.phaseEndsAt = now;
      this.emitMatchCompleteIfNeeded();
    } else {
      this.roundPhase = 'round_end';
      this.phaseEndsAt = now + TACTICAL_ROUND_END_MS;
    }
  }

  private getChannelDurationMs(action: ActiveChannel['action']): number {
    switch (action) {
      case 'plant':
        return this.getEffectivePlantMs();
      case 'defuse':
        return this.getEffectivePlantMs();
      case 'reinforce':
        return TACTICAL_REINFORCE_MS;
      case 'barricade':
        return TACTICAL_BARRICADE_MS;
      case 'revive':
        return TACTICAL_REVIVE_MS;
      case 'self_revive':
        return TACTICAL_SELF_REVIVE_MS;
      case 'hostage_pickup':
        return TACTICAL_HOSTAGE_PICKUP_MS;
    }
  }

  private findNearbySoftWallForReinforce(
    px: number,
    py: number,
    pz: number,
    excludeClaimed = false
  ): string | null {
    const map = this.getMap();
    let bestId: string | null = null;
    let bestDist = 2.4;
    for (const box of map.boxes) {
      if (box.kind !== 'soft_wall' && box.kind !== 'hatch') continue;
      const st = this.destructibles.get(box.id);
      if (!st || st.broken || st.reinforced) continue;
      if (excludeClaimed && this.isWallClaimedForReinforce(box.id)) continue;
      if (box.kind === 'hatch') {
        if (Math.abs(py - box.maxY) > 0.75) continue;
      } else if (py + 1.6 < box.minY || py > box.maxY + 0.5) {
        continue;
      }
      const cx = Math.max(box.minX, Math.min(px, box.maxX));
      const cz = Math.max(box.minZ, Math.min(pz, box.maxZ));
      const d = Math.hypot(px - cx, pz - cz);
      if (d < bestDist) {
        bestDist = d;
        bestId = box.id;
      }
    }
    return bestId;
  }

  private findNearbyBrokenWindowForBarricade(px: number, py: number, pz: number): string | null {
    const map = this.getMap();
    let bestId: string | null = null;
    let bestDist = 2.35;
    for (const box of map.boxes) {
      if (box.kind !== 'glass' && box.kind !== 'barricade') continue;
      const st = this.destructibles.get(box.id);
      if (!st || !st.broken) continue;
      if (py + 1.8 < box.minY - 1.2 || py > box.maxY + 0.5) continue;
      const cx = Math.max(box.minX, Math.min(px, box.maxX));
      const cz = Math.max(box.minZ, Math.min(pz, box.maxZ));
      const d = Math.hypot(px - cx, pz - cz);
      if (d < bestDist) {
        bestDist = d;
        bestId = box.id;
      }
    }
    return bestId;
  }

  private findNearbyDownedAlly(actor: InternalPlayer, now: number): InternalPlayer | null {
    let best: InternalPlayer | null = null;
    let bestDist = 2.6;
    for (const other of this.players.values()) {
      if (other.id === actor.id || other.team !== actor.team) continue;
      if (!other.downed || other.eliminated || other.deadUntil > now) continue;
      const d = Math.hypot(other.x - actor.x, other.z - actor.z);
      if (d < bestDist && Math.abs(other.y - actor.y) <= 1.4) {
        bestDist = d;
        best = other;
      }
    }
    return best;
  }

  private stepBotReinforceChannels(now: number): void {
    if (this.botReinforceChannels.size === 0) return;
    const map = this.getMap();
    for (const [playerId, ch] of Array.from(this.botReinforceChannels.entries())) {
      const actor = this.players.get(playerId);
      const st = this.destructibles.get(ch.targetId);
      const movedDist = actor ? Math.hypot(actor.x - ch.anchorX, actor.z - ch.anchorZ) : 99;
      const valid =
        this.roundPhase === 'prep' &&
        Boolean(actor) &&
        !actor!.eliminated &&
        !actor!.downed &&
        actor!.deadUntil <= now &&
        actor!.team === this.defendingTeam &&
        movedDist <= 0.72 &&
        Boolean(st) &&
        !st!.broken &&
        !st!.reinforced;

      if (!valid) {
        this.cancelBotReinforceChannel(playerId);
        continue;
      }

      if (now - ch.startedAt >= TACTICAL_REINFORCE_MS) {
        st!.reinforced = true;
        st!.holes = [];
        st!.hp = st!.maxHp * 4;
        this.reinforcedIds.add(ch.targetId);
        this.destructibleHolesCache.delete(ch.targetId);
        this.destructiblesSnapshotCache = null;
        this.syncDefenderReinforcements();
        actor!.score += 40;
        const box = map.boxes.find((b) => b.id === ch.targetId);
        const isHatch = st!.kind === 'hatch';
        this.sink.broadcast({
          type: 'tactical_event',
          kind: isHatch ? 'hatch_reinforce' : 'wall_reinforce',
          team: actor!.team,
          playerId: actor!.id,
          x: box ? (box.minX + box.maxX) / 2 : actor!.x,
          y: box ? (box.minY + box.maxY) / 2 : actor!.y + 1.2,
          z: box ? (box.minZ + box.maxZ) / 2 : actor!.z,
          label: isHatch ? 'Hatch Reinforced' : 'Wall Reinforced',
        });
        if (actor!.bot) {
          actor!.bot.channelingObjective = false;
          actor!.bot.nextDecisionAt = 0;
        }
        this.botReinforceChannels.delete(playerId);
      }
    }
  }

  private stepObjectiveChanneling(now: number): void {
    this.stepBotReinforceChannels(now);
    const map = this.getMap();
    const isAction = this.roundPhase === 'action';

    if (this.activeChannel) {
      const ch = this.activeChannel;
      const actor = this.players.get(ch.playerId);
      const stillHolding =
        actor &&
        ((actor.isBot && actor.bot?.channelingObjective) ||
          this.interactHeld.get(actor.id) === true);

      const movedDist = actor ? Math.hypot(actor.x - ch.anchorX, actor.z - ch.anchorZ) : 99;
      let valid =
        Boolean(actor) &&
        !actor!.eliminated &&
        !actor!.downed &&
        actor!.deadUntil <= now &&
        Boolean(stillHolding) &&
        movedDist <= 0.72;

      if (valid && ch.action === 'plant') {
        const site = findObjectiveSiteAt(actor!.x, actor!.y, actor!.z, this.getActiveObjectiveSites());
        if (
          !isAction ||
          this.plantedSiteId !== null ||
          actor!.team !== this.attackingTeam ||
          this.defuserCarrierId !== actor!.id ||
          actor!.jammedUntil > now ||
          !site ||
          site.id !== ch.siteId
        ) {
          valid = false;
        }
      } else if (valid && ch.action === 'defuse') {
        if (
          !isAction ||
          !this.plantedSiteId ||
          !this.plantPos ||
          actor!.team !== this.defendingTeam ||
          Math.hypot(actor!.x - this.plantPos[0], actor!.z - this.plantPos[2]) > 3.8
        ) {
          valid = false;
        }
      } else if (valid && ch.action === 'reinforce') {
        const st = ch.targetId ? this.destructibles.get(ch.targetId) : undefined;
        if (
          actor!.team !== this.defendingTeam ||
          (!ch.reservedReinforcement && this.defenderReinforcementPool <= 0) ||
          !st ||
          st.broken ||
          st.reinforced
        ) {
          valid = false;
        }
      } else if (valid && ch.action === 'barricade') {
        const st = ch.targetId ? this.destructibles.get(ch.targetId) : undefined;
        if (actor!.team !== this.defendingTeam || !st || !st.broken) {
          valid = false;
        }
      } else if (valid && ch.action === 'revive') {
        const downedAlly = ch.targetId ? this.players.get(ch.targetId) : undefined;
        if (
          !downedAlly ||
          !downedAlly.downed ||
          downedAlly.eliminated ||
          downedAlly.deadUntil > now ||
          Math.hypot(downedAlly.x - actor!.x, downedAlly.z - actor!.z) > 2.8
        ) {
          valid = false;
        }
      }

      // Allow higher-priority player revive/plant/defuse to preempt a bot's reinforce/barricade channel
      if (valid && actor?.isBot && (ch.action === 'reinforce' || ch.action === 'barricade') && isAction) {
        for (const p of this.players.values()) {
          if (p.eliminated || p.deadUntil > now || p.downed) continue;
          if (this.interactHeld.get(p.id) !== true) continue;
          if (this.findNearbyDownedAlly(p, now)) {
            valid = false;
            break;
          }
          if (
            !this.plantedSiteId &&
            p.team === this.attackingTeam &&
            this.defuserCarrierId === p.id &&
            p.jammedUntil <= now &&
            findObjectiveSiteAt(p.x, p.y, p.z, this.getActiveObjectiveSites())
          ) {
            valid = false;
            break;
          }
          if (
            this.plantedSiteId &&
            this.plantPos &&
            p.team === this.defendingTeam &&
            Math.hypot(p.x - this.plantPos[0], p.z - this.plantPos[2]) <= 3.8
          ) {
            valid = false;
            break;
          }
        }
      }

      if (!valid) {
        this.cancelActiveChannel();
      } else {
        const duration = this.getChannelDurationMs(ch.action);
        if (now - ch.startedAt >= duration) {
          if (ch.action === 'plant') {
            this.plantedSiteId = ch.siteId;
            this.plantPos = [actor!.x, actor!.y, actor!.z];
            this.detonateAt = now + TACTICAL_DETONATE_MS;
            this.defuserCarrierId = null;
            this.droppedDefuserPos = null;
            this.objectivesDiscovered = true;
            actor!.plants += 1;
            actor!.score += 150;
            if (actor!.bot) actor!.bot.channelingObjective = false;
            this.activeChannel = null;
            this.sink.broadcast({
              type: 'tactical_event',
              kind: 'planted',
              team: this.attackingTeam,
              playerId: actor!.id,
              x: this.plantPos[0],
              y: this.plantPos[1],
              z: this.plantPos[2],
              label: ch.siteId,
            });
          } else if (ch.action === 'defuse') {
            actor!.defuses += 1;
            actor!.score += 200;
            if (actor!.bot) actor!.bot.channelingObjective = false;
            this.activeChannel = null;
            this.sink.broadcast({
              type: 'tactical_event',
              kind: 'defused',
              team: this.defendingTeam,
              playerId: actor!.id,
              x: this.plantPos?.[0] ?? actor!.x,
              y: this.plantPos?.[1] ?? actor!.y,
              z: this.plantPos?.[2] ?? actor!.z,
              label: this.plantedSiteId ?? undefined,
            });
            this.resolveRoundWin(this.defendingTeam, 'defused', now);
          } else if (ch.action === 'reinforce' && ch.targetId) {
            const st = this.destructibles.get(ch.targetId);
            if (st && !st.broken && !st.reinforced) {
              st.reinforced = true;
              st.holes = [];
              st.hp = st.maxHp * 4;
              this.reinforcedIds.add(ch.targetId);
              this.destructibleHolesCache.delete(ch.targetId);
              this.destructiblesSnapshotCache = null;
              if (!ch.reservedReinforcement && this.defenderReinforcementPool > 0) {
                this.defenderReinforcementPool -= 1;
              }
              this.syncDefenderReinforcements();
              actor!.score += 40;
              const box = map.boxes.find((b) => b.id === ch.targetId);
              const isHatch = st.kind === 'hatch';
              this.sink.broadcast({
                type: 'tactical_event',
                kind: isHatch ? 'hatch_reinforce' : 'wall_reinforce',
                team: actor!.team,
                playerId: actor!.id,
                x: box ? (box.minX + box.maxX) / 2 : actor!.x,
                y: box ? (box.minY + box.maxY) / 2 : actor!.y + 1.2,
                z: box ? (box.minZ + box.maxZ) / 2 : actor!.z,
                label: isHatch ? 'Hatch Reinforced' : 'Wall Reinforced',
              });
            }
            if (actor!.bot) actor!.bot.channelingObjective = false;
            this.activeChannel = null;
          } else if (ch.action === 'barricade' && ch.targetId) {
            const st = this.destructibles.get(ch.targetId);
            if (st && st.broken) {
              st.broken = false;
              st.hp = st.maxHp;
              st.holes = [];
              st.meleeHits = 0;
              this.brokenIds.delete(ch.targetId);
              this.destructibleHolesCache.delete(ch.targetId);
              this.destructiblesSnapshotCache = null;
              actor!.score += 25;
              const box = map.boxes.find((b) => b.id === ch.targetId);
              this.sink.broadcast({
                type: 'tactical_event',
                kind: 'barricade_deploy',
                team: actor!.team,
                playerId: actor!.id,
                x: box ? (box.minX + box.maxX) / 2 : actor!.x,
                y: box ? (box.minY + box.maxY) / 2 : actor!.y + 1.2,
                z: box ? (box.minZ + box.maxZ) / 2 : actor!.z,
                label: st.kind === 'barricade' ? 'Doorway Barricaded' : 'Window Barricaded',
              });
            }
            if (actor!.bot) actor!.bot.channelingObjective = false;
            this.activeChannel = null;
          } else if (ch.action === 'revive' && ch.targetId) {
            const ally = this.players.get(ch.targetId);
            if (ally && ally.downed && !ally.eliminated) {
              ally.downed = false;
              ally.downedUntil = 0;
              ally.downedById = null;
              ally.downedByName = '';
              ally.stanching = false;
              ally.hp = Math.min(ally.maxHp, 25);
              ally.prone = false;
              ally.crouching = true;
              actor!.score += 75;
              this.sink.broadcast({
                type: 'tactical_event',
                kind: 'revive',
                team: actor!.team,
                playerId: actor!.id,
                x: ally.x,
                y: ally.y + 1.0,
                z: ally.z,
                label: `Revived ${ally.name}`,
              });
            }
            if (actor!.bot) actor!.bot.channelingObjective = false;
            this.activeChannel = null;
          } else if (ch.action === 'self_revive') {
            if (actor && actor.downed && !actor.eliminated && actor.vestArmor) {
              actor.downed = false;
              actor.downedUntil = 0;
              actor.downedById = null;
              actor.downedByName = '';
              actor.stanching = false;
              actor.vestArmor = false;
              actor.hp = Math.min(actor.maxHp, 25);
              actor.prone = false;
              actor.crouching = true;
              this.sink.broadcast({
                type: 'tactical_event',
                kind: 'self_revive',
                team: actor.team,
                playerId: actor.id,
                x: actor.x,
                y: actor.y + 1.0,
                z: actor.z,
                label: `${actor.name} Self-Revived`,
              });
            }
            this.activeChannel = null;
          } else if (ch.action === 'hostage_pickup') {
            if (this.hostageState && this.hostageState.status === 'waiting' && actor) {
              this.hostageState.carrierId = actor.id;
              this.hostageState.status = 'escorted';
              actor.score += 75;
              this.sink.broadcast({
                type: 'tactical_event',
                kind: 'hostage_picked_up',
                team: actor.team,
                playerId: actor.id,
                x: this.hostageState.x,
                y: this.hostageState.y,
                z: this.hostageState.z,
                label: `${actor.name} Escorting VIP`,
              });
            }
            if (actor?.bot) actor.bot.channelingObjective = false;
            this.activeChannel = null;
          }
        }
        return;
      }
    }

    for (const player of this.players.values()) {
      if (player.eliminated || player.deadUntil > now) continue;
      // Conditional DBNO Self-Revive for operators wearing Ballistic Vest armor!
      if (player.downed) {
        if (isAction && player.vestArmor && this.interactHeld.get(player.id) === true) {
          this.activeChannel = {
            action: 'self_revive',
            playerId: player.id,
            siteId: 'SELF',
            targetId: player.id,
            startedAt: now,
            anchorX: player.x,
            anchorZ: player.z,
          };
          break;
        }
        continue;
      }
      const holding =
        (player.isBot && player.bot?.channelingObjective) ||
        this.interactHeld.get(player.id) === true;
      if (!holding) continue;

      // Priority 1: Revive downed teammate
      if (isAction) {
        const downedAlly = this.findNearbyDownedAlly(player, now);
        if (downedAlly) {
          this.activeChannel = {
            action: 'revive',
            playerId: player.id,
            siteId: downedAlly.name,
            targetId: downedAlly.id,
            startedAt: now,
            anchorX: player.x,
            anchorZ: player.z,
          };
          break;
        }
      }

      // Priority 2: Bomb Plant/Defuse OR VIP Hostage Pickup
      if (
        isAction &&
        this.rules.objectiveMode === 'hostage' &&
        this.hostageState &&
        this.hostageState.status === 'waiting' &&
        player.team === this.attackingTeam &&
        Math.hypot(player.x - this.hostageState.x, player.z - this.hostageState.z) <= 2.6 &&
        Math.abs(player.y - this.hostageState.y) <= 1.8
      ) {
        this.activeChannel = {
          action: 'hostage_pickup',
          playerId: player.id,
          siteId: 'VIP',
          startedAt: now,
          anchorX: player.x,
          anchorZ: player.z,
        };
        break;
      } else if (
        isAction &&
        this.rules.objectiveMode === 'bomb' &&
        !this.plantedSiteId &&
        player.team === this.attackingTeam &&
        this.defuserCarrierId === player.id &&
        player.jammedUntil <= now
      ) {
        const site = findObjectiveSiteAt(player.x, player.y, player.z, this.getActiveObjectiveSites());
        if (site) {
          this.activeChannel = {
            action: 'plant',
            playerId: player.id,
            siteId: site.id,
            startedAt: now,
            anchorX: player.x,
            anchorZ: player.z,
          };
          break;
        }
      } else if (
        isAction &&
        this.plantedSiteId &&
        this.plantPos &&
        player.team === this.defendingTeam &&
        Math.hypot(player.x - this.plantPos[0], player.z - this.plantPos[2]) <= 3.8 &&
        Math.abs(player.y - this.plantPos[1]) <= 1.8
      ) {
        this.activeChannel = {
          action: 'defuse',
          playerId: player.id,
          siteId: this.plantedSiteId,
          startedAt: now,
          anchorX: player.x,
          anchorZ: player.z,
        };
        break;
      }

      // Priority 3/4: Defender Steel Wall/Hatch Reinforcement or Broken Door/Window Re-Barricade (pick closest!)
      if (player.team === this.defendingTeam) {
        const wallId =
          this.defenderReinforcementPool > 0
            ? this.findNearbySoftWallForReinforce(player.x, player.y, player.z)
            : null;
        const winId = this.findNearbyBrokenWindowForBarricade(player.x, player.y, player.z);
        let chooseBarricade = Boolean(winId) && !wallId;
        if (wallId && winId) {
          const wallBox = map.boxes.find((b) => b.id === wallId);
          const winBox = map.boxes.find((b) => b.id === winId);
          if (wallBox && winBox) {
            const wallD = Math.hypot(
              player.x - Math.max(wallBox.minX, Math.min(player.x, wallBox.maxX)),
              player.z - Math.max(wallBox.minZ, Math.min(player.z, wallBox.maxZ))
            );
            const winD = Math.hypot(
              player.x - Math.max(winBox.minX, Math.min(player.x, winBox.maxX)),
              player.z - Math.max(winBox.minZ, Math.min(player.z, winBox.maxZ))
            );
            chooseBarricade = winD <= wallD;
          }
        }
        if (chooseBarricade && winId) {
          this.activeChannel = {
            action: 'barricade',
            playerId: player.id,
            siteId: 'BARRICADE',
            targetId: winId,
            startedAt: now,
            anchorX: player.x,
            anchorZ: player.z,
          };
          break;
        }
        if (wallId) {
          const st = this.destructibles.get(wallId);
          this.defenderReinforcementPool -= 1;
          this.syncDefenderReinforcements();
          this.activeChannel = {
            action: 'reinforce',
            playerId: player.id,
            siteId: st?.kind === 'hatch' ? 'STEEL HATCH' : 'STEEL WALL',
            targetId: wallId,
            startedAt: now,
            anchorX: player.x,
            anchorZ: player.z,
            reservedReinforcement: true,
          };
          break;
        }
      }
    }
  }

  private updatePickups(now: number): void {
    for (const pickup of this.pickups) {
      if (!pickup.active && now >= pickup.respawnAt) {
        pickup.active = true;
      }
    }
  }

  private checkPlayerPickups(player: InternalPlayer, now: number): void {
    for (const pickup of this.pickups) {
      if (!pickup.active) continue;
      const dist = Math.hypot(player.x - pickup.x, player.z - pickup.z);
      if (dist < 1.65 && Math.abs(player.y - pickup.y) < 1.4) {
        pickup.active = false;
        pickup.respawnAt = now + PICKUP_RESPAWN_MS;
        if (pickup.kind === 'shield') {
          player.shield = Math.min(player.maxShield, player.shield + 40);
          player.hp = Math.min(player.maxHp, player.hp + 20);
        } else {
          player.overchargeUntil = now + 9000;
          player.energy = WEAPONS[player.weapon].maxEnergy;
          player.reloadingUntil = 0;
        }
        this.sink.broadcast({
          type: 'pickup',
          pickupId: pickup.id,
          playerId: player.id,
          kind: pickup.kind,
        });
      }
    }
  }

  private tryVestCratePickup(player: InternalPlayer, now: number): boolean {
    if (player.vestArmor || player.eliminated || player.deadUntil > now) return false;
    for (const g of this.gadgets) {
      if (g.kind !== 'vest_crate' || g.team !== player.team || g.chargesLeft <= 0) continue;
      if (Math.hypot(player.x - g.x, player.z - g.z) <= g.radius + 0.5 && Math.abs(player.y - g.y) <= 1.6) {
        g.chargesLeft -= 1;
        player.vestArmor = true;
        if (this.mode === 'tactical') {
          player.maxHp += 20;
          player.hp = Math.min(player.maxHp, player.hp + 20);
        }
        player.maxShield += 35;
        player.shield = Math.min(player.maxShield, player.shield + 35);
        player.score += 20;
        if (g.chargesLeft <= 0) {
          g.expiresAt = now;
        }
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'vest_pickup',
          team: player.team,
          playerId: player.id,
          x: g.x,
          y: g.y,
          z: g.z,
          label: 'Ballistic Vest Equipped',
        });
        return true;
      }
    }
    return false;
  }

  private stepGadgets(now: number): void {
    if (this.sonarPulses.length > 0) {
      let anyExpired = false;
      for (let i = 0; i < this.sonarPulses.length; i++) {
        if (this.sonarPulses[i].expiresAt <= now) {
          anyExpired = true;
          break;
        }
      }
      if (anyExpired) {
        this.sonarPulses = this.sonarPulses.filter((p) => p.expiresAt > now);
      }
    }
    if (this.gadgets.length === 0) return;
    const map = this.getMap();

    // First pass: Electrified walls/clamps destroy nearby enemy breaching charges on contact!
    for (const clamp of this.gadgets) {
      if (clamp.kind !== 'shock_clamp' || clamp.hp <= 0 || clamp.expiresAt <= now) continue;
      for (const other of this.gadgets) {
        if (other.team === clamp.team || other.hp <= 0 || other.expiresAt <= now) continue;
        if (other.kind !== 'thermic_charge' && other.kind !== 'breach_charge') continue;
        if (Math.hypot(other.x - clamp.x, other.z - clamp.z) <= 2.4 && Math.abs(other.y - clamp.y) <= 2.2) {
          other.hp = 0;
          other.expiresAt = now;
          this.sink.broadcast({
            type: 'tactical_event',
            kind: 'electrified_destroy',
            team: clamp.team,
            x: other.x,
            y: other.y + 0.4,
            z: other.z,
            label: 'Breach Destroyed by Electricity',
          });
        }
      }
    }

    const remaining: InternalGadget[] = [];
    for (const g of this.gadgets) {
      if (g.expiresAt <= now || g.hp <= 0) continue;

      if ((g.kind === 'thermic_charge' || g.kind === 'breach_charge' || g.kind === 'frag_grenade' || g.kind === 'breach_mortar') && now >= g.armAt) {
        const owner = this.players.get(g.ownerId) ?? null;
        this.triggerExplosion(
          g.x,
          g.y,
          g.z,
          g.radius,
          owner,
          g.kind === 'thermic_charge' ? 'thermic' : 'breach',
          now,
          g.id,
          g.team
        );
        // Explosives also destroy nearby enemy barbed wire, deployable shields, and traps with LOS!
        for (const other of this.gadgets) {
          if (other.id === g.id || other.hp <= 0 || other.expiresAt <= now) continue;
          if (
            Math.hypot(other.x - g.x, other.z - g.z) <= g.radius &&
            Math.abs(other.y - g.y) <= 2.4 &&
            hasGadgetLineOfSight(g.x, g.y + 0.35, g.z, other.x, other.y + 0.35, other.z, map.boxes, this.brokenIds, this.destructibles)
          ) {
            other.hp = 0;
            other.expiresAt = now;
          }
        }
        continue;
      }

      if (g.kind === 'flash_grenade' && now >= g.armAt) {
        for (const p of this.players.values()) {
          if (p.eliminated || p.deadUntil > now) continue;
          const dist = Math.hypot(p.x - g.x, p.z - g.z);
          if (
            dist <= g.radius &&
            Math.abs(p.y - g.y) <= 2.8 &&
            hasGadgetLineOfSight(g.x, g.y + 0.35, g.z, p.x, p.y + 1.35, p.z, map.boxes, this.brokenIds, this.destructibles)
          ) {
            p.flashedUntil = Math.max(p.flashedUntil, now + 2600);
          }
        }
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'flash_blind',
          team: g.team,
          x: g.x,
          y: g.y + 0.4,
          z: g.z,
          label: 'Flash Detonated',
        });
        continue;
      }

      if (g.kind === 'emp_orb' && now >= g.armAt) {
        let disabledCount = 0;
        for (const other of this.gadgets) {
          if (other.team === g.team || other.hp <= 0 || other.expiresAt <= now) continue;
          if (!ELECTRONIC_GADGET_KINDS.has(other.kind)) continue;
          if (
            Math.hypot(other.x - g.x, other.z - g.z) <= g.radius &&
            Math.abs(other.y - g.y) <= 2.8 &&
            hasGadgetLineOfSight(g.x, g.y + 0.4, g.z, other.x, other.y + 0.35, other.z, map.boxes, this.brokenIds, this.destructibles)
          ) {
            other.hp = 0;
            other.expiresAt = now;
            disabledCount += 1;
          }
        }
        for (const cam of this.cameras) {
          if (cam.team === g.team || cam.destroyed) continue;
          if (
            Math.hypot(cam.x - g.x, cam.z - g.z) <= g.radius &&
            Math.abs(cam.y - g.y) <= 3.5 &&
            hasGadgetLineOfSight(g.x, g.y + 0.4, g.z, cam.x, cam.y, cam.z, map.boxes, this.brokenIds, this.destructibles)
          ) {
            cam.destroyed = true;
            cam.hp = 0;
            disabledCount += 1;
          }
        }
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'emp_disable',
          team: g.team,
          playerId: g.ownerId,
          x: g.x,
          y: g.y + 0.4,
          z: g.z,
          label: disabledCount > 0 ? `EMP Disabled ${disabledCount} Device(s)` : 'EMP Pulse',
        });
        continue;
      }

      if (g.kind === 'disruptor_node') {
        for (const p of this.players.values()) {
          if (p.team === g.team || p.eliminated || p.deadUntil > now) continue;
          const dist = Math.hypot(p.x - g.x, p.z - g.z);
          if (
            dist <= g.radius &&
            Math.abs(p.y - g.y) <= 2.4 &&
            (dist <= 1.25 ||
              hasGadgetLineOfSight(g.x, g.y + 0.35, g.z, p.x, p.y + 0.9, p.z, map.boxes, this.brokenIds, this.destructibles))
          ) {
            p.jammedUntil = Math.max(p.jammedUntil, now + 450);
          }
        }
      } else if (g.kind === 'shock_clamp' && now >= g.nextTriggerAt) {
        for (const p of this.players.values()) {
          if (p.team === g.team || p.eliminated || p.deadUntil > now) continue;
          if (
            Math.hypot(p.x - g.x, p.z - g.z) <= g.radius &&
            Math.abs(p.y - g.y) <= 1.8 &&
            hasGadgetLineOfSight(g.x, g.y + 0.4, g.z, p.x, p.y + 0.9, p.z, map.boxes, this.brokenIds, this.destructibles)
          ) {
            g.nextTriggerAt = now + 1200;
            const owner = this.players.get(g.ownerId) ?? null;
            this.applyDirectDamage(p, owner, 10, 'pulse', now);
            break;
          }
        }
      } else if (g.kind === 'barbed_wire') {
        for (const p of this.players.values()) {
          if (p.team === g.team || p.eliminated || p.deadUntil > now) continue;
          if (
            Math.hypot(p.x - g.x, p.z - g.z) <= g.radius &&
            Math.abs(p.y - g.y) <= 1.4 &&
            hasGadgetLineOfSight(g.x, g.y + 0.25, g.z, p.x, p.y + 0.6, p.z, map.boxes, this.brokenIds, this.destructibles)
          ) {
            p.slowedUntil = Math.max(p.slowedUntil, now + 450);
            if (now >= g.nextTriggerAt) {
              g.nextTriggerAt = now + 1200;
              this.sink.broadcast({
                type: 'tactical_event',
                kind: 'barbed_wire_rustle',
                team: g.team,
                playerId: p.id,
                x: g.x,
                y: g.y + 0.2,
                z: g.z,
                label: 'Barbed Wire Rustle',
              });
            }
          }
        }
      } else if (g.kind === 'claymore' && now >= g.armAt && g.chargesLeft > 0) {
        const fwd = yawToForward(g.yaw);
        for (const p of this.players.values()) {
          if (p.team === g.team || p.eliminated || p.deadUntil > now) continue;
          const dx = p.x - g.x;
          const dz = p.z - g.z;
          const dist = Math.hypot(dx, dz);
          if (dist <= g.radius && Math.abs(p.y - g.y) <= 1.6) {
            const dot = dist > 0.05 ? (dx * fwd.x + dz * fwd.z) / dist : 1;
            if (
              dot >= 0.35 &&
              hasGadgetLineOfSight(g.x, g.y + 0.35, g.z, p.x, p.y + 0.85, p.z, map.boxes, this.brokenIds, this.destructibles)
            ) {
              g.chargesLeft = 0;
              g.hp = 0;
              const owner = this.players.get(g.ownerId) ?? null;
              this.applyDirectDamage(p, owner, 95, 'pulse', now);
              this.sink.broadcast({
                type: 'tactical_event',
                kind: 'gadget_trigger',
                team: g.team,
                playerId: p.id,
                x: g.x,
                y: g.y + 0.35,
                z: g.z,
                label: 'Claymore Detonated',
              });
              break;
            }
          }
        }
        if (g.chargesLeft <= 0) continue;
      } else if (g.kind === 'trip_mine' && now >= g.armAt && g.chargesLeft > 0) {
        for (const p of this.players.values()) {
          if (p.team === g.team || p.eliminated || p.deadUntil > now) continue;
          if (
            Math.hypot(p.x - g.x, p.z - g.z) <= g.radius &&
            Math.abs(p.y - g.y) <= 1.8 &&
            hasGadgetLineOfSight(g.x, g.y + 0.35, g.z, p.x, p.y + 0.9, p.z, map.boxes, this.brokenIds, this.destructibles)
          ) {
            g.chargesLeft = 0;
            g.hp = 0;
            const owner = this.players.get(g.ownerId) ?? null;
            this.applyDirectDamage(p, owner, 50, 'pulse', now);
            this.sink.broadcast({
              type: 'tactical_event',
              kind: 'gadget_trigger',
              team: g.team,
              playerId: p.id,
              x: g.x,
              y: g.y + 0.4,
              z: g.z,
              label: 'Laser Trip-Mine Triggered',
            });
            break;
          }
        }
        if (g.chargesLeft <= 0) continue;
      } else if (g.kind === 'cryo_valve' && now >= g.nextTriggerAt) {
        for (const p of this.players.values()) {
          if (p.team === g.team || p.eliminated || p.deadUntil > now) continue;
          if (
            Math.hypot(p.x - g.x, p.z - g.z) <= g.radius &&
            Math.abs(p.y - g.y) <= 2.0 &&
            hasGadgetLineOfSight(g.x, g.y + 0.35, g.z, p.x, p.y + 0.9, p.z, map.boxes, this.brokenIds, this.destructibles)
          ) {
            p.slowedUntil = Math.max(p.slowedUntil, now + 1200);
          }
        }
      } else if (g.kind === 'arc_coil' && g.chargesLeft > 0 && now >= g.nextTriggerAt) {
        for (const p of this.players.values()) {
          if (p.team === g.team || p.eliminated || p.deadUntil > now) continue;
          if (
            Math.hypot(p.x - g.x, p.z - g.z) <= g.radius &&
            Math.abs(p.y - g.y) <= 1.8 &&
            hasGadgetLineOfSight(g.x, g.y + 0.35, g.z, p.x, p.y + 0.9, p.z, map.boxes, this.brokenIds, this.destructibles)
          ) {
            g.chargesLeft -= 1;
            g.nextTriggerAt = now + 1800;
            p.slowedUntil = Math.max(p.slowedUntil, now + 2200);
            const owner = this.players.get(g.ownerId) ?? null;
            this.applyDirectDamage(p, owner, 18, 'pulse', now);
            this.sink.broadcast({
              type: 'tactical_event',
              kind: 'gadget_trigger',
              team: g.team,
              playerId: p.id,
              x: g.x,
              y: g.y,
              z: g.z,
              label: 'Arc Coil Shock',
            });
            break;
          }
        }
        if (g.chargesLeft <= 0) continue;
      } else if (g.kind === 'stasis_anchor' && g.chargesLeft > 0 && now >= g.nextTriggerAt) {
        let triggered = false;
        for (const p of this.players.values()) {
          if (p.team === g.team || p.eliminated || p.deadUntil > now) continue;
          if (
            Math.hypot(p.x - g.x, p.z - g.z) <= g.radius &&
            Math.abs(p.y - g.y) <= 2.0 &&
            hasGadgetLineOfSight(g.x, g.y + 0.35, g.z, p.x, p.y + 0.9, p.z, map.boxes, this.brokenIds, this.destructibles)
          ) {
            p.slowedUntil = Math.max(p.slowedUntil, now + 3500);
            triggered = true;
          }
        }
        if (triggered) {
          g.chargesLeft -= 1;
          g.nextTriggerAt = now + 2400;
          this.sink.broadcast({
            type: 'tactical_event',
            kind: 'gadget_trigger',
            team: g.team,
            x: g.x,
            y: g.y,
            z: g.z,
            label: 'Stasis Anchor Snare',
          });
          if (g.chargesLeft <= 0) continue;
        }
      }

      remaining.push(g);
    }
    this.gadgets = remaining;
  }

  private punchHoleOnDestructible(
    box: import('./maps.ts').ArenaBox,
    hitX: number,
    hitY: number,
    hitZ: number,
    shape: import('./types.ts').HoleShape,
    actor: InternalPlayer | null
  ): boolean {
    const st = this.destructibles.get(box.id);
    if (!st || st.broken) return false;
    if (st.reinforced && shape !== 'hard_breach') {
      this.sink.broadcast({
        type: 'tactical_event',
        kind: 'wall_reinforced_block',
        team: actor?.team,
        playerId: actor?.id,
        x: hitX,
        y: hitY,
        z: hitZ,
        label: 'Reinforced Steel Blocked',
      });
      return false;
    }

    const { u, v } = worldPointToSurfaceUV(box, hitX, hitY, hitZ);
    st.holes = addHoleToSurface(st.holes, u, v, shape, `hole-${this.nextEntitySeq++}`);
    if (!st.broken && !st.reinforced && st.holes.length > 0) {
      this.destructibleHolesCache.set(box.id, st.holes);
    }
    this.destructiblesSnapshotCache = null;

    this.sink.broadcast({
      type: 'tactical_event',
      kind: 'wall_hole',
      team: actor?.team,
      playerId: actor?.id,
      x: round2(hitX),
      y: round2(hitY),
      z: round2(hitZ),
      label: shape === 'impact' ? 'Rotation Hole' : undefined,
    });

    if (st.kind === 'hatch') {
      const heavyHits = st.holes.filter((h) => h.shape !== 'bullet').length;
      if (shape === 'impact' || shape === 'breach' || shape === 'hard_breach' || heavyHits >= 2) {
        st.broken = true;
        st.reinforced = false;
        this.brokenIds.add(box.id);
        this.reinforcedIds.delete(box.id);
        this.destructibleHolesCache.delete(box.id);
        this.destructiblesSnapshotCache = null;
        if (actor) actor.score += 30;
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'hatch_break',
          team: actor?.team,
          playerId: actor?.id,
          x: (box.minX + box.maxX) / 2,
          y: (box.minY + box.maxY) / 2,
          z: (box.minZ + box.maxZ) / 2,
          label: 'Hatch Breached',
        });
        return true;
      }
      return false;
    }

    if (st.kind === 'soft_wall' || st.kind === 'barricade') {
      const ratio = computeOpenAreaRatio(box, st.holes);
      if (ratio >= 0.72) {
        st.broken = true;
        st.reinforced = false;
        this.brokenIds.add(box.id);
        this.reinforcedIds.delete(box.id);
        this.destructibleHolesCache.delete(box.id);
        this.destructiblesSnapshotCache = null;
        if (actor) actor.score += st.kind === 'soft_wall' ? 35 : 15;
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'wall_breach',
          team: actor?.team,
          playerId: actor?.id,
          x: (box.minX + box.maxX) / 2,
          y: (box.minY + box.maxY) / 2,
          z: (box.minZ + box.maxZ) / 2,
          label: st.kind === 'soft_wall' ? 'Wall Breached' : 'Barricade Broken',
        });
        return true;
      }
    }
    return false;
  }

  private damageDestructible(
    boxId: string,
    amount: number,
    actor: InternalPlayer | null,
    hardBreach = false
  ): boolean {
    const state = this.destructibles.get(boxId);
    if (!state || state.broken) return false;
    if (state.reinforced && !hardBreach) {
      return false;
    }
    state.hp = Math.max(0, state.hp - amount);
    this.destructiblesSnapshotCache = null;
    if (state.hp <= 0) {
      state.broken = true;
      state.reinforced = false;
      this.brokenIds.add(boxId);
      this.reinforcedIds.delete(boxId);
      this.destructibleHolesCache.delete(boxId);
      if (actor) actor.score += state.kind === 'soft_wall' ? 35 : state.kind === 'hatch' ? 30 : 10;
      const box = this.getMap().boxes.find((b) => b.id === boxId);
      if (box) {
        const eventKind =
          state.kind === 'glass'
            ? 'glass_break'
            : state.kind === 'hatch'
              ? 'hatch_break'
              : state.kind === 'light_prop'
                ? 'light_break'
                : 'wall_breach';
        this.sink.broadcast({
          type: 'tactical_event',
          kind: eventKind,
          team: actor?.team,
          playerId: actor?.id,
          x: (box.minX + box.maxX) / 2,
          y: (box.minY + box.maxY) / 2,
          z: (box.minZ + box.maxZ) / 2,
          label:
            state.kind === 'soft_wall'
              ? 'Wall Breached'
              : state.kind === 'hatch'
                ? 'Hatch Breached'
                : undefined,
        });
      }
      return true;
    }
    return false;
  }

  public triggerExplosion(
    x: number,
    y: number,
    z: number,
    radius: number,
    owner: InternalPlayer | null,
    kind: 'breach' | 'thermic' | 'charge' | 'impact',
    now = Date.now(),
    ignoreGadgetId?: string,
    teamOverride?: TeamId
  ): void {
    this.stateVersion++;
    const team = teamOverride ?? owner?.team ?? this.attackingTeam;
    const map = this.getMap();
    const isHardBreach = kind === 'thermic' || kind === 'charge';

    // Broadcast rich explosion visual/audio event
    this.sink.broadcast({
      type: 'explosion',
      explosion: {
        id: `exp-${this.nextEntitySeq++}`,
        x: round2(x),
        y: round2(y),
        z: round2(z),
        radius,
        team,
        kind,
        timestamp: now,
      },
    });

    // Shatter/carve destructibles inside blast sphere (reinforced walls & hatches require Thermic/Hard Breach!)
    for (const box of map.boxes) {
      if (
        box.kind !== 'glass' &&
        box.kind !== 'soft_wall' &&
        box.kind !== 'soft_floor' &&
        box.kind !== 'hatch' &&
        box.kind !== 'barricade' &&
        box.kind !== 'light_prop'
      ) {
        continue;
      }
      const state = this.destructibles.get(box.id);
      if (!state || state.broken) continue;

      const cx = Math.max(box.minX, Math.min(x, box.maxX));
      const cy = Math.max(box.minY, Math.min(y + 0.8, box.maxY));
      const cz = Math.max(box.minZ, Math.min(z, box.maxZ));
      const d = Math.hypot(cx - x, cy - (y + 0.8), cz - z);
      if (d <= radius) {
        if (state.reinforced && !isHardBreach) {
          this.sink.broadcast({
            type: 'tactical_event',
            kind: 'wall_reinforced_block',
            team,
            playerId: owner?.id,
            x: cx,
            y: cy,
            z: cz,
            label: 'Reinforced Steel Blocked Breach',
          });
        } else if (kind === 'impact' && box.kind === 'soft_wall') {
          this.punchHoleOnDestructible(box, cx, cy, cz, 'impact', owner);
        } else if (box.kind === 'soft_floor') {
          this.punchHoleOnDestructible(
            box,
            cx,
            box.maxY,
            cz,
            kind === 'impact' ? 'impact' : isHardBreach ? 'hard_breach' : 'breach',
            owner
          );
        } else {
          if (box.kind === 'soft_wall') {
            this.punchHoleOnDestructible(box, cx, cy, cz, isHardBreach ? 'hard_breach' : 'breach', owner);
          }
          this.damageDestructible(box.id, state.maxHp * 5, owner, isHardBreach);
        }
      }
    }

    // Shatter nearby enemy barricades & deployables
    for (const g of this.gadgets) {
      if (g.id === ignoreGadgetId || g.team === team) continue;
      if (Math.hypot(g.x - x, g.z - z) <= radius) {
        g.hp = 0;
      }
    }

    // Blast enemies & shatter frontal shields
    for (const target of this.players.values()) {
      if (target.team === team || target.eliminated || target.deadUntil > now) continue;
      if (this.mode === 'tactical' && this.roundPhase !== 'action' && kind !== 'charge') continue;
      const d = Math.hypot(target.x - x, target.y - y, target.z - z);
      if (d <= radius) {
        const falloff = Math.max(0.35, 1 - d / (radius * 1.15));
        const baseDmg = kind === 'thermic' ? 78 : kind === 'charge' ? 95 : 70;
        const dmg = Math.round(baseDmg * falloff);
        target.shieldDurability = 0;
        target.shieldActiveUntil = 0;
        this.applyDirectDamage(target, owner, dmg, 'rail', now);
      }
    }

    this.sink.broadcast({
      type: 'tactical_event',
      kind: 'gadget_trigger',
      team,
      playerId: owner?.id,
      x,
      y,
      z,
      label: kind === 'thermic' ? 'Thermic Breach' : kind === 'breach' ? 'Wall Breach' : 'Detonation',
    });
  }

  private handleBreachCharge(
    actor: InternalPlayer,
    origin: [number, number, number],
    dir: [number, number, number],
    now: number
  ): void {
    if (this.phase !== 'active' || actor.eliminated || actor.deadUntil > now) return;
    if (this.mode === 'tactical' && (this.roundPhase === 'round_end' || (this.roundPhase === 'prep' && actor.team === this.attackingTeam))) {
      return;
    }
    if (actor.breachCharges <= 0 || actor.breachCooldownUntil > now || actor.jammedUntil > now) return;

    const map = this.getMap();
    const safeOrigin = this.resolveSafeOrigin(actor, origin, map);
    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const dx = dir[0] / len;
    const dy = dir[1] / len;
    const dz = dir[2] / len;

    // Raycast forward up to 4.8m so breach charge sticks onto the wall face!
    const hit = raycastArenaWallsWithHit(
      safeOrigin[0],
      safeOrigin[1],
      safeOrigin[2],
      dx,
      dy,
      dz,
      4.8,
      map.boxes,
      this.brokenIds
    );
    const placeDist = Math.max(0.8, Math.min(4.2, hit.dist - 0.35));
    const px = safeOrigin[0] + dx * placeDist;
    const pz = safeOrigin[2] + dz * placeDist;
    const resolved = resolveHorizontalCollision(px, actor.y, pz, 0.35, map.boxes, this.brokenIds);
    const py = actor.rappelling
      ? Math.max(0.25, safeOrigin[1] + dy * placeDist)
      : Math.max(actor.y, groundHeightAt(resolved.x, resolved.z, actor.y, map.boxes, map.ramps));

    for (const g of this.gadgets) {
      if (g.kind !== 'interceptor_pylon' || g.team === actor.team || g.chargesLeft <= 0 || g.hp <= 0) {
        continue;
      }
      if (
        Math.hypot(g.x - resolved.x, g.z - resolved.z) <= g.radius &&
        Math.abs(g.y - py) <= 3.0 &&
        hasGadgetLineOfSight(g.x, g.y + 0.45, g.z, resolved.x, py + 0.35, resolved.z, map.boxes, this.brokenIds, this.destructibles)
      ) {
        actor.breachCharges -= 1;
        actor.breachCooldownUntil = now + 2200;
        g.chargesLeft -= 1;
        if (g.chargesLeft <= 0) g.expiresAt = now;
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_trigger',
          team: g.team,
          playerId: actor.id,
          x: g.x,
          y: g.y + 0.5,
          z: g.z,
          label: 'Intercepted by Pylon',
        });
        return;
      }
    }

    actor.breachCharges -= 1;
    actor.breachCooldownUntil = now + 2200;

    if (actor.secondaryGadget === 'impact_charge' && this.mode === 'tactical') {
      this.triggerExplosion(
        safeOrigin[0] + dx * Math.min(5.5, hit.dist),
        Math.max(0.2, safeOrigin[1] + dy * Math.min(5.5, hit.dist) - 0.6),
        safeOrigin[2] + dz * Math.min(5.5, hit.dist),
        2.4,
        actor,
        'impact',
        now
      );
      this.sink.broadcast({
        type: 'tactical_event',
        kind: 'impact_breach',
        team: actor.team,
        playerId: actor.id,
        x: resolved.x,
        y: py,
        z: resolved.z,
        label: 'Impact Rotation Opened',
      });
      return;
    }

    if (actor.secondaryGadget === 'hard_breach_charge' && this.mode === 'tactical') {
      this.gadgets.push({
        id: `gadget-${this.nextEntitySeq++}`,
        kind: 'thermic_charge',
        operatorId: actor.operatorId,
        ownerId: actor.id,
        team: actor.team,
        x: resolved.x,
        y: py,
        z: resolved.z,
        yaw: actor.yaw,
        radius: 3.4,
        hp: 30,
        maxHp: 30,
        chargesLeft: 1,
        armAt: now + 3200,
        expiresAt: now + 6500,
        nextTriggerAt: 0,
      });
      this.sink.broadcast({
        type: 'tactical_event',
        kind: 'gadget_deploy',
        team: actor.team,
        playerId: actor.id,
        x: resolved.x,
        y: py,
        z: resolved.z,
        label: 'Hard Breach Cutting Steel',
      });
      return;
    }

    if (actor.secondaryGadget === 'smoke_canister' && this.mode === 'tactical') {
      this.gadgets.push({
        id: `gadget-${this.nextEntitySeq++}`,
        kind: 'smoke_cloud',
        operatorId: actor.operatorId,
        ownerId: actor.id,
        team: actor.team,
        x: resolved.x,
        y: py,
        z: resolved.z,
        yaw: actor.yaw,
        radius: 5.0,
        hp: 999,
        maxHp: 999,
        chargesLeft: 1,
        armAt: now,
        expiresAt: now + 10000,
        nextTriggerAt: 0,
      });
      this.sink.broadcast({
        type: 'tactical_event',
        kind: 'gadget_deploy',
        team: actor.team,
        playerId: actor.id,
        x: resolved.x,
        y: py,
        z: resolved.z,
        label: 'Smoke Canister Deployed',
      });
      return;
    }

    if (actor.secondaryGadget === 'frag_grenade' && this.mode === 'tactical') {
      this.gadgets.push({
        id: `gadget-${this.nextEntitySeq++}`,
        kind: 'frag_grenade',
        operatorId: actor.operatorId,
        ownerId: actor.id,
        team: actor.team,
        x: resolved.x,
        y: py,
        z: resolved.z,
        yaw: actor.yaw,
        radius: 4.8,
        hp: 25,
        maxHp: 25,
        chargesLeft: 1,
        armAt: now + 1600,
        expiresAt: now + 4000,
        nextTriggerAt: 0,
      });
      this.sink.broadcast({
        type: 'tactical_event',
        kind: 'gadget_deploy',
        team: actor.team,
        playerId: actor.id,
        x: resolved.x,
        y: py,
        z: resolved.z,
        label: 'Frag Grenade Thrown',
      });
      return;
    }

    if (actor.secondaryGadget === 'flash_grenade' && this.mode === 'tactical') {
      this.gadgets.push({
        id: `gadget-${this.nextEntitySeq++}`,
        kind: 'flash_grenade',
        operatorId: actor.operatorId,
        ownerId: actor.id,
        team: actor.team,
        x: resolved.x,
        y: py,
        z: resolved.z,
        yaw: actor.yaw,
        radius: 10.0,
        hp: 25,
        maxHp: 25,
        chargesLeft: 1,
        armAt: now + 1200,
        expiresAt: now + 3500,
        nextTriggerAt: 0,
      });
      this.sink.broadcast({
        type: 'tactical_event',
        kind: 'gadget_deploy',
        team: actor.team,
        playerId: actor.id,
        x: resolved.x,
        y: py,
        z: resolved.z,
        label: 'Flash Grenade Thrown',
      });
      return;
    }

    if (actor.secondaryGadget === 'claymore' && this.mode === 'tactical') {
      this.gadgets.push({
        id: `gadget-${this.nextEntitySeq++}`,
        kind: 'claymore',
        operatorId: actor.operatorId,
        ownerId: actor.id,
        team: actor.team,
        x: resolved.x,
        y: py,
        z: resolved.z,
        yaw: actor.yaw,
        radius: 2.5,
        hp: 20,
        maxHp: 20,
        chargesLeft: 1,
        armAt: now + 800,
        expiresAt: now + 240000,
        nextTriggerAt: 0,
      });
      this.sink.broadcast({
        type: 'tactical_event',
        kind: 'gadget_deploy',
        team: actor.team,
        playerId: actor.id,
        x: resolved.x,
        y: py,
        z: resolved.z,
        label: 'Claymore Armed',
      });
      return;
    }

    if (actor.secondaryGadget === 'barbed_wire' && this.mode === 'tactical') {
      this.gadgets.push({
        id: `gadget-${this.nextEntitySeq++}`,
        kind: 'barbed_wire',
        operatorId: actor.operatorId,
        ownerId: actor.id,
        team: actor.team,
        x: resolved.x,
        y: py,
        z: resolved.z,
        yaw: actor.yaw,
        radius: 1.85,
        hp: 60,
        maxHp: 60,
        chargesLeft: 1,
        armAt: now,
        expiresAt: now + 240000,
        nextTriggerAt: 0,
      });
      this.sink.broadcast({
        type: 'tactical_event',
        kind: 'gadget_deploy',
        team: actor.team,
        playerId: actor.id,
        x: resolved.x,
        y: py,
        z: resolved.z,
        label: 'Barbed Wire Deployed',
      });
      return;
    }

    if (actor.secondaryGadget === 'deploy_shield' && this.mode === 'tactical') {
      this.gadgets.push({
        id: `gadget-${this.nextEntitySeq++}`,
        kind: 'deploy_shield',
        operatorId: actor.operatorId,
        ownerId: actor.id,
        team: actor.team,
        x: resolved.x,
        y: py,
        z: resolved.z,
        yaw: actor.yaw,
        radius: 1.6,
        hp: 160,
        maxHp: 160,
        chargesLeft: 1,
        armAt: now,
        expiresAt: now + 240000,
        nextTriggerAt: 0,
      });
      this.sink.broadcast({
        type: 'tactical_event',
        kind: 'gadget_deploy',
        team: actor.team,
        playerId: actor.id,
        x: resolved.x,
        y: py,
        z: resolved.z,
        label: 'Deployable Shield Set',
      });
      return;
    }

    this.gadgets.push({
      id: `gadget-${this.nextEntitySeq++}`,
      kind: 'breach_charge',
      operatorId: actor.operatorId,
      ownerId: actor.id,
      team: actor.team,
      x: resolved.x,
      y: py,
      z: resolved.z,
      yaw: actor.yaw,
      radius: 5.4,
      hp: 30,
      maxHp: 30,
      chargesLeft: 1,
      armAt: now + 1150,
      expiresAt: now + 4000,
      nextTriggerAt: 0,
    });
    this.sink.broadcast({
      type: 'tactical_event',
      kind: 'gadget_deploy',
      team: actor.team,
      playerId: actor.id,
      x: resolved.x,
      y: py,
      z: resolved.z,
      label: 'Breach Charge Planted',
    });
  }

  private handleGadget(
    actor: InternalPlayer,
    origin: [number, number, number],
    dir: [number, number, number],
    now: number
  ): void {
    if (this.phase !== 'active' || actor.eliminated || actor.deadUntil > now) return;
    if (this.mode === 'tactical' && this.roundPhase === 'round_end') return;
    if (actor.gadgetCharges <= 0 || actor.gadgetCooldownUntil > now) return;
    if (actor.jammedUntil > now) {
      this.sink.broadcast({
        type: 'tactical_event',
        kind: 'gadget_trigger',
        team: actor.team,
        playerId: actor.id,
        label: 'Gadget Jammed',
      });
      return;
    }

    const op = OPERATORS[actor.operatorId];
    if (
      this.mode === 'tactical' &&
      this.roundPhase === 'prep' &&
      actor.team === this.attackingTeam &&
      (actor.operatorId === 'cinder' ||
        actor.operatorId === 'torrent' ||
        actor.operatorId === 'veil' ||
        actor.operatorId === 'tether')
    ) {
      return;
    }

    const map = this.getMap();
    origin = this.resolveSafeOrigin(actor, origin, map);
    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const dx = dir[0] / len;
    const dy = dir[1] / len;
    const dz = dir[2] / len;

    const fwdHorizLen = Math.hypot(dx, dz) || 1;
    const fx = dx / fwdHorizLen;
    const fz = dz / fwdHorizLen;

    actor.gadgetCharges -= 1;
    actor.gadgetCooldownUntil = now + op.cooldownMs;

    const checkIntercepted = (tx: number, ty: number, tz: number): boolean => {
      for (const g of this.gadgets) {
        if (g.kind !== 'interceptor_pylon' || g.team === actor.team || g.chargesLeft <= 0 || g.hp <= 0) {
          continue;
        }
        if (
          Math.hypot(g.x - tx, g.z - tz) <= g.radius &&
          Math.abs(g.y - ty) <= 3.0 &&
          hasGadgetLineOfSight(g.x, g.y + 0.45, g.z, tx, ty + 0.35, tz, map.boxes, this.brokenIds, this.destructibles)
        ) {
          g.chargesLeft -= 1;
          if (g.chargesLeft <= 0) g.expiresAt = now;
          this.sink.broadcast({
            type: 'tactical_event',
            kind: 'gadget_trigger',
            team: g.team,
            playerId: actor.id,
            x: g.x,
            y: g.y + 0.5,
            z: g.z,
            label: 'Intercepted by Pylon',
          });
          return true;
        }
      }
      return false;
    };

    const placeForward = (dist: number): { x: number; y: number; z: number } => {
      const hit = raycastArenaWallsWithHit(
        origin[0],
        actor.y + 0.9,
        origin[2],
        fx,
        0,
        fz,
        dist,
        map.boxes,
        this.brokenIds
      );
      const safeDist = Math.max(0.75, Math.min(dist, hit.dist - 0.5));
      const rawX = actor.x + fx * safeDist;
      const rawZ = actor.z + fz * safeDist;
      const resolved = resolveHorizontalCollision(rawX, actor.y, rawZ, 0.4, map.boxes, this.brokenIds);
      const y = groundHeightAt(resolved.x, resolved.z, actor.y, map.boxes, map.ramps);
      return { x: resolved.x, y, z: resolved.z };
    };

    switch (actor.operatorId) {
      case 'cinder': {
        const pos = placeForward(3.4);
        if (checkIntercepted(pos.x, pos.y, pos.z)) return;
        this.gadgets.push({
          id: `gadget-${this.nextEntitySeq++}`,
          kind: 'thermic_charge',
          operatorId: 'cinder',
          ownerId: actor.id,
          team: actor.team,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          yaw: actor.yaw,
          radius: 5.8,
          hp: 35,
          maxHp: 35,
          chargesLeft: 1,
          armAt: now + 1800,
          expiresAt: now + 5000,
          nextTriggerAt: 0,
        });
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_deploy',
          team: actor.team,
          playerId: actor.id,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          label: 'Thermic Charge Set',
        });
        break;
      }

      case 'torrent': {
        const range = 14;
        const wallHit = raycastArenaWallsWithHit(
          origin[0],
          origin[1],
          origin[2],
          dx,
          dy,
          dz,
          range,
          map.boxes,
          this.brokenIds
        );
        let wallDist = wallHit.dist;
        // Hydro-Lance shatters soft walls and glass in its path!
        if (wallHit.hitBox && (wallHit.hitBox.kind === 'soft_wall' || wallHit.hitBox.kind === 'glass')) {
          this.damageDestructible(wallHit.hitBox.id, 999, actor);
          const nextHit = raycastArenaWallsWithHit(
            origin[0],
            origin[1],
            origin[2],
            dx,
            dy,
            dz,
            range,
            map.boxes,
            this.brokenIds
          );
          wallDist = nextHit.dist;
        }
        const endPos: [number, number, number] = [
          origin[0] + dx * wallDist,
          origin[1] + dy * wallDist,
          origin[2] + dz * wallDist,
        ];
        this.sink.broadcast({
          type: 'beam',
          beam: {
            id: `beam-${this.nextEntitySeq++}`,
            shooterId: actor.id,
            team: actor.team,
            weapon: 'rail',
            from: [origin[0], origin[1] - 0.12, origin[2]],
            to: endPos,
            timestamp: now,
          },
        });
        if (this.mode === 'classic' || this.roundPhase === 'action') {
          for (const target of this.players.values()) {
            if (target.team === actor.team || target.eliminated || target.deadUntil > now) continue;
            const t = rayIntersectsPlayerHitbox(
              origin[0],
              origin[1],
              origin[2],
              dx,
              dy,
              dz,
              target.x,
              target.y,
              target.z,
              wallDist,
              1.05
            );
            if (t !== null) {
              target.shieldDurability = Math.max(0, target.shieldDurability - 90);
              if (target.shieldDurability <= 0) target.shieldActiveUntil = 0;
              const pushed = resolveHorizontalCollision(
                target.x + fx * 2.2,
                target.y,
                target.z + fz * 2.2,
                undefined,
                map.boxes,
                this.brokenIds
              );
              target.x = pushed.x;
              target.z = pushed.z;
              target.slowedUntil = Math.max(target.slowedUntil, now + 1500);
              this.applyDirectDamage(target, actor, 44, 'scatter', now);
            }
          }
        }
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_trigger',
          team: actor.team,
          playerId: actor.id,
          x: endPos[0],
          y: endPos[1],
          z: endPos[2],
          label: 'Hydro-Lance Surge',
        });
        break;
      }

      case 'bulwark': {
        actor.shieldActiveUntil = now + 7000;
        actor.shieldDurability = 180;
        if (this.mode === 'classic' || this.roundPhase === 'action') {
          for (const target of this.players.values()) {
            if (target.team === actor.team || target.eliminated || target.deadUntil > now) continue;
            const d = Math.hypot(target.x - actor.x, target.z - actor.z);
            if (d <= 2.8) {
              const pushed = resolveHorizontalCollision(
                target.x + fx * 2.0,
                target.y,
                target.z + fz * 2.0,
                undefined,
                map.boxes,
                this.brokenIds
              );
              target.x = pushed.x;
              target.z = pushed.z;
              target.slowedUntil = Math.max(target.slowedUntil, now + 1400);
              this.applyDirectDamage(target, actor, 25, 'scatter', now);
            }
          }
        }
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_trigger',
          team: actor.team,
          playerId: actor.id,
          x: actor.x,
          y: actor.y + 1,
          z: actor.z,
          label: 'Aegis Shield Raised',
        });
        break;
      }

      case 'visor': {
        actor.shieldActiveUntil = now + 8000;
        actor.shieldDurability = 65;
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_trigger',
          team: actor.team,
          playerId: actor.id,
          x: actor.x,
          y: actor.y + 1.4,
          z: actor.z,
          label: 'Ballistic Faceplate Active',
        });
        break;
      }

      case 'plate': {
        const pos = placeForward(1.3);
        this.gadgets.push({
          id: `gadget-${this.nextEntitySeq++}`,
          kind: 'vest_crate',
          operatorId: 'plate',
          ownerId: actor.id,
          team: actor.team,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          yaw: actor.yaw,
          radius: 2.1,
          hp: 120,
          maxHp: 120,
          chargesLeft: 6,
          armAt: now,
          expiresAt: now + 240000,
          nextTriggerAt: 0,
        });
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_deploy',
          team: actor.team,
          playerId: actor.id,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          label: 'Tactical Vest Crate Deployed',
        });
        break;
      }

      case 'mender': {
        let healTarget: InternalPlayer = actor;
        let bestDist = 20;
        for (const ally of this.players.values()) {
          if (ally.id === actor.id || ally.team !== actor.team || ally.eliminated || ally.deadUntil > now) {
            continue;
          }
          const t = rayIntersectsPlayerHitbox(
            origin[0],
            origin[1],
            origin[2],
            dx,
            dy,
            dz,
            ally.x,
            ally.y,
            ally.z,
            bestDist,
            0.95
          );
          if (t !== null && t < bestDist) {
            bestDist = t;
            healTarget = ally;
          }
        }
        healTarget.hp = Math.min(healTarget.maxHp, healTarget.hp + 45);
        healTarget.shield = Math.min(healTarget.maxShield, healTarget.shield + 20);
        healTarget.resilienceUntil = now + 4000;
        if (healTarget.id !== actor.id) actor.score += 35;

        this.sink.broadcast({
          type: 'beam',
          beam: {
            id: `beam-${this.nextEntitySeq++}`,
            shooterId: actor.id,
            team: actor.team,
            weapon: 'pulse',
            from: [origin[0], origin[1] - 0.14, origin[2]],
            to: [healTarget.x, healTarget.y + 1.2, healTarget.z],
            timestamp: now,
          },
        });
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'heal',
          team: actor.team,
          playerId: healTarget.id,
          x: healTarget.x,
          y: healTarget.y + 1.2,
          z: healTarget.z,
          label: `${healTarget.name} Restored`,
        });
        break;
      }

      case 'static': {
        const pos = placeForward(1.4);
        this.gadgets.push({
          id: `gadget-${this.nextEntitySeq++}`,
          kind: 'disruptor_node',
          operatorId: 'static',
          ownerId: actor.id,
          team: actor.team,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          yaw: actor.yaw,
          radius: 7.5,
          hp: 60,
          maxHp: 60,
          chargesLeft: 1,
          armAt: now,
          expiresAt: now + 240000,
          nextTriggerAt: 0,
        });
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_deploy',
          team: actor.team,
          playerId: actor.id,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          label: 'Disruptor Node Active',
        });
        break;
      }

      case 'arc': {
        const pos = placeForward(1.6);
        this.gadgets.push({
          id: `gadget-${this.nextEntitySeq++}`,
          kind: 'arc_coil',
          operatorId: 'arc',
          ownerId: actor.id,
          team: actor.team,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          yaw: actor.yaw,
          radius: 3.2,
          hp: 45,
          maxHp: 45,
          chargesLeft: 3,
          armAt: now,
          expiresAt: now + 240000,
          nextTriggerAt: 0,
        });
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_deploy',
          team: actor.team,
          playerId: actor.id,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          label: 'Arc Coil Armed',
        });
        break;
      }

      case 'siphon': {
        const pos = placeForward(1.5);
        this.gadgets.push({
          id: `gadget-${this.nextEntitySeq++}`,
          kind: 'interceptor_pylon',
          operatorId: 'siphon',
          ownerId: actor.id,
          team: actor.team,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          yaw: actor.yaw,
          radius: 6.5,
          hp: 55,
          maxHp: 55,
          chargesLeft: 2,
          armAt: now,
          expiresAt: now + 240000,
          nextTriggerAt: 0,
        });
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_deploy',
          team: actor.team,
          playerId: actor.id,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          label: 'Interceptor Pylon Ready',
        });
        break;
      }

      case 'sonar': {
        const sweepRadius = 28;
        let revealedCount = 0;
        for (const enemy of this.players.values()) {
          if (enemy.team === actor.team || enemy.eliminated || enemy.deadUntil > now) continue;
          if (Math.hypot(enemy.x - actor.x, enemy.z - actor.z) <= sweepRadius) {
            enemy.revealedUntil = Math.max(enemy.revealedUntil, now + 5000);
            revealedCount += 1;
            this.shareTeamCallout(actor.team, enemy.x, enemy.y, enemy.z, enemy.id, now, 32);
          }
        }
        this.sonarPulses.push({
          id: `sonar-${this.nextEntitySeq++}`,
          team: actor.team,
          x: actor.x,
          z: actor.z,
          radius: sweepRadius,
          expiresAt: now + 2600,
        });
        if (revealedCount > 0) actor.score += revealedCount * 15;
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'sonar_ping',
          team: actor.team,
          playerId: actor.id,
          x: actor.x,
          y: actor.y + 0.5,
          z: actor.z,
          label: revealedCount > 0 ? `Sonar Tagged ${revealedCount}` : 'Sonar Sweep Clear',
        });
        break;
      }

      case 'veil': {
        const pos = placeForward(6.5);
        if (checkIntercepted(pos.x, pos.y, pos.z)) return;
        this.gadgets.push({
          id: `gadget-${this.nextEntitySeq++}`,
          kind: 'smoke_cloud',
          operatorId: 'veil',
          ownerId: actor.id,
          team: actor.team,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          yaw: actor.yaw,
          radius: 5.5,
          hp: 999,
          maxHp: 999,
          chargesLeft: 1,
          armAt: now,
          expiresAt: now + 10000,
          nextTriggerAt: 0,
        });
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_deploy',
          team: actor.team,
          playerId: actor.id,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          label: 'Prism Aerosol Deployed',
        });
        break;
      }

      case 'wraith': {
        actor.cloakUntil = now + 7500;
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_trigger',
          team: actor.team,
          playerId: actor.id,
          x: actor.x,
          y: actor.y + 1,
          z: actor.z,
          label: 'Phase Shroud Engaged',
        });
        break;
      }

      case 'rampart': {
        const pos = placeForward(2.2);
        this.gadgets.push({
          id: `gadget-${this.nextEntitySeq++}`,
          kind: 'holo_barricade',
          operatorId: 'rampart',
          ownerId: actor.id,
          team: actor.team,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          yaw: actor.yaw,
          radius: 1.5,
          hp: 140,
          maxHp: 140,
          chargesLeft: 1,
          armAt: now,
          expiresAt: now + 60000,
          nextTriggerAt: 0,
        });
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_deploy',
          team: actor.team,
          playerId: actor.id,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          label: 'Holo-Barricade Deployed',
        });
        break;
      }

      case 'tether': {
        const pos = placeForward(5.2);
        if (checkIntercepted(pos.x, pos.y, pos.z)) return;
        this.gadgets.push({
          id: `gadget-${this.nextEntitySeq++}`,
          kind: 'stasis_anchor',
          operatorId: 'tether',
          ownerId: actor.id,
          team: actor.team,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          yaw: actor.yaw,
          radius: 4.2,
          hp: 45,
          maxHp: 45,
          chargesLeft: 2,
          armAt: now,
          expiresAt: now + 35000,
          nextTriggerAt: 0,
        });
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_deploy',
          team: actor.team,
          playerId: actor.id,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          label: 'Stasis Anchor Armed',
        });
        break;
      }

      case 'quell': {
        const pos = placeForward(5.5);
        if (checkIntercepted(pos.x, pos.y, pos.z)) return;
        this.gadgets.push({
          id: `gadget-${this.nextEntitySeq++}`,
          kind: 'emp_orb',
          operatorId: 'quell',
          ownerId: actor.id,
          team: actor.team,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          yaw: actor.yaw,
          radius: 6.5,
          hp: 30,
          maxHp: 30,
          chargesLeft: 1,
          armAt: now + 900,
          expiresAt: now + 3000,
          nextTriggerAt: 0,
        });
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_deploy',
          team: actor.team,
          playerId: actor.id,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          label: 'EMP Orb Thrown',
        });
        break;
      }

      case 'glint': {
        const pos = placeForward(9.5);
        if (checkIntercepted(pos.x, pos.y, pos.z)) return;
        this.gadgets.push({
          id: `gadget-${this.nextEntitySeq++}`,
          kind: 'breach_mortar',
          operatorId: 'glint',
          ownerId: actor.id,
          team: actor.team,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          yaw: actor.yaw,
          radius: 4.5,
          hp: 30,
          maxHp: 30,
          chargesLeft: 1,
          armAt: now + 1100,
          expiresAt: now + 3500,
          nextTriggerAt: 0,
        });
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_deploy',
          team: actor.team,
          playerId: actor.id,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          label: 'Breach Mortar Fired',
        });
        break;
      }

      case 'volt': {
        const preview = evaluateGadgetPlacement(
          this.resolveSafeOrigin(actor, origin, map),
          [dx, dy, dz],
          'shock_clamp',
          map.boxes,
          this.brokenIds,
          this.destructibles,
          3.8
        );
        const pos = preview.valid ? { x: preview.x, y: preview.y, z: preview.z } : placeForward(2.0);
        this.gadgets.push({
          id: `gadget-${this.nextEntitySeq++}`,
          kind: 'shock_clamp',
          operatorId: 'volt',
          ownerId: actor.id,
          team: actor.team,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          yaw: actor.yaw,
          radius: 1.6,
          hp: 40,
          maxHp: 40,
          chargesLeft: 1,
          armAt: now,
          expiresAt: now + 240000,
          attachedBoxId: preview.attachedBoxId,
          nextTriggerAt: 0,
        });
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_deploy',
          team: actor.team,
          playerId: actor.id,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          label: 'Shock Clamp Electrified',
        });
        break;
      }

      case 'prism': {
        const prevCams = actor.placeableCameras;
        actor.placeableCameras += 1;
        this.handlePlaceCamera(actor, origin, dir, now);
        if (actor.placeableCameras > prevCams) {
          actor.placeableCameras = prevCams;
        }
        break;
      }

      case 'snare': {
        const pos = placeForward(2.4);
        this.gadgets.push({
          id: `gadget-${this.nextEntitySeq++}`,
          kind: 'trip_mine',
          operatorId: 'snare',
          ownerId: actor.id,
          team: actor.team,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          yaw: actor.yaw,
          radius: 2.2,
          hp: 30,
          maxHp: 30,
          chargesLeft: 1,
          armAt: now + 600,
          expiresAt: now + 240000,
          nextTriggerAt: 0,
        });
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_deploy',
          team: actor.team,
          playerId: actor.id,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          label: 'Laser Trip-Mine Armed',
        });
        break;
      }

      case 'aegis': {
        const pos = placeForward(3.4);
        this.gadgets.push({
          id: `gadget-${this.nextEntitySeq++}`,
          kind: 'cryo_valve',
          operatorId: 'aegis',
          ownerId: actor.id,
          team: actor.team,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          yaw: actor.yaw,
          radius: 4.2,
          hp: 55,
          maxHp: 55,
          chargesLeft: 1,
          armAt: now,
          expiresAt: now + 240000,
          nextTriggerAt: 0,
        });
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'gadget_deploy',
          team: actor.team,
          playerId: actor.id,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          label: 'Cryo-Mist Valve Deployed',
        });
        break;
      }
    }
  }

  private handlePickupGadget(player: InternalPlayer, gadgetId: string | undefined, now: number): void {
    let best: InternalGadget | null = null;
    let bestDist = 2.6;
    for (const g of this.gadgets) {
      if (g.ownerId !== player.id || g.hp <= 0 || g.expiresAt <= now) continue;
      if (!isDefenderPickupableGadget(g.kind)) continue;
      if (gadgetId && g.id !== gadgetId) continue;
      const d = Math.hypot(g.x - player.x, g.z - player.z);
      if (d <= bestDist && Math.abs(g.y - player.y) <= 1.8) {
        bestDist = d;
        best = g;
      }
    }
    if (!best) return;

    best.hp = 0;
    best.expiresAt = now;
    if (best.kind === 'barbed_wire' || best.kind === 'deploy_shield') {
      player.breachCharges = Math.min(player.maxBreachCharges, player.breachCharges + 1);
    } else {
      player.gadgetCharges = Math.min(player.maxGadgetCharges, player.gadgetCharges + 1);
    }
    this.sink.broadcast({
      type: 'tactical_event',
      kind: 'gadget_pickup',
      team: player.team,
      playerId: player.id,
      x: best.x,
      y: best.y + 0.3,
      z: best.z,
      label: 'Gadget Retrieved',
    });
  }

  private applyOperatorStats(player: InternalPlayer, opId: OperatorId): void {
    const spec = OPERATORS[opId];
    player.operatorId = spec.id;
    player.archetype = spec.archetype;
    player.maxHp = spec.maxHp;
    player.hp = spec.maxHp;
    player.maxShield = spec.baseShield;
    player.shield = spec.baseShield;
    const allowedWeapons = getOperatorPrimaryOptions(opId);
    const chosenWeapon =
      player.selectedWeapon && allowedWeapons.includes(player.selectedWeapon)
        ? player.selectedWeapon
        : spec.defaultWeapon;
    player.weapon = chosenWeapon;
    player.energy = this.getMaxAmmoForWeapon(chosenWeapon, true);
    player.weaponEnergy = makeFullWeaponEnergy(this.mode === 'tactical');
    player.reloadTargetAmmo = 0;
    player.maxGadgetCharges = spec.maxCharges;
    player.gadgetCharges = spec.maxCharges;
    player.gadgetCooldownUntil = 0;
  }

  private rebalanceBots(): void {
    const teamSize = this.mode === 'tactical' ? TACTICAL_TEAM_SIZE : TARGET_TEAM_SIZE;
    const humansCobalt = Array.from(this.players.values()).filter(
      (p) => !p.isBot && p.team === 'cobalt'
    ).length;
    const humansCrimson = Array.from(this.players.values()).filter(
      (p) => !p.isBot && p.team === 'crimson'
    ).length;

    const neededCobaltBots = Math.max(0, teamSize - humansCobalt);
    const neededCrimsonBots = Math.max(0, teamSize - humansCrimson);

    const adjustTeam = (team: TeamId, targetBots: number, humanCount: number, names: string[]) => {
      const currentBots = Array.from(this.players.values()).filter(
        (p) => p.isBot && p.team === team
      );
      if (currentBots.length > targetBots) {
        const toRemove = currentBots.length - targetBots;
        for (let i = 0; i < toRemove; i++) {
          this.players.delete(currentBots[i].id);
        }
      } else if (currentBots.length < targetBots) {
        const isAttacker = team === this.attackingTeam;
        const opPool = isAttacker ? ATTACKER_DEFAULT_POOL : DEFENDER_DEFAULT_POOL;
        for (let i = currentBots.length; i < targetBots; i++) {
          const spawnIdx = humanCount + i;
          const id = `bot-${team}-${this.nextEntitySeq++}`;
          const opId = opPool[i % opPool.length];
          const spec = OPERATORS[opId];
          const weapon = spec.defaultWeapon;
          const bot: InternalPlayer = {
            id,
            name: names[i % names.length],
            team,
            isBot: true,
            archetype: spec.archetype,
            operatorId: opId,
            x: 0,
            y: 0,
            z: 0,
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
            hp: spec.maxHp,
            maxHp: spec.maxHp,
            shield: spec.baseShield,
            maxShield: spec.baseShield,
            weapon,
            energy: WEAPONS[weapon].maxEnergy,
            reloadingUntil: 0,
            invulnUntil: 0,
            deadUntil: 0,
            eliminated: false,
            kills: 0,
            deaths: 0,
            score: 0,
            overchargeUntil: 0,
            windupUntil: 0,
            gadgetCharges: spec.maxCharges,
            maxGadgetCharges: spec.maxCharges,
            gadgetCooldownUntil: 0,
            breachCharges: this.mode === 'tactical' ? 2 : 1,
            maxBreachCharges: this.mode === 'tactical' ? 2 : 1,
            breachCooldownUntil: 0,
            shieldActiveUntil: 0,
            shieldDurability: 0,
            cloakUntil: 0,
            revealedUntil: 0,
            jammedUntil: 0,
            slowedUntil: 0,
            vestArmor: false,
            resilienceUntil: 0,
            reinforcements: this.mode === 'tactical' && team === this.defendingTeam ? this.defenderReinforcementPool : 0,
            downed: false,
            downedUntil: 0,
            downedById: null,
            downedByName: '',
            lastFireAt: 0,
            lastMeleeAt: 0,
            lastStateAt: Date.now(),
            lastCamScanAt: 0,
            airborneSince: 0,
            jumpOriginY: 0,
            weaponEnergy: makeFullWeaponEnergy(this.mode === 'tactical'),
            reloadTargetAmmo: 0,
            disconnected: false,
            secondaryGadget: isAttacker ? 'breach_charge' : 'impact_charge',
            plants: 0,
            defuses: 0,
            outsideSince: 0,
            lastRunoutBroadcastAt: 0,
            outsideDetected: false,
            attachments: { ...DEFAULT_ATTACHMENTS },
            reverseFriendlyFire: false,
            friendlyDamageDealt: 0,
            rappelInverted: false,
            sprinting: false,
            sprintEndedAt: 0,
            stanching: false,
            droneCharges: this.mode === 'tactical' && isAttacker ? 2 : 0,
            placeableCameras: this.mode === 'tactical' && !isAttacker ? 1 : 0,
            flashedUntil: 0,
            lastChatAt: 0,
            spawnIndex: spawnIdx,
            bot: {
              archetype: spec.archetype,
              role: assignBotRole(isAttacker, i, spec.archetype),
              strafeDir: i % 2 === 0 ? 1 : -1,
              nextDecisionAt: 0,
              goalX: 0,
              goalY: 0,
              goalZ: 0,
              waypointX: 0,
              waypointY: 0,
              waypointZ: 0,
              repathAt: 0,
              nextScanAt: 0,
              cachedClosestId: null,
              cachedVisibleId: null,
              lastCheckX: 0,
              lastCheckZ: 0,
              stuckTicks: 0,
              lastProgressAt: Date.now(),
              lastProgressX: 0,
              lastProgressZ: 0,
              consecutiveStucks: 0,
              escapeUntil: 0,
              escapeDirX: 0,
              escapeDirZ: 0,
              nextStanceCheckAt: 0,
              lastFireAt: 0,
              pendingTargetId: null,
              spottedTargetId: null,
              aimReadyAt: 0,
              nextGadgetAt: Date.now() + 2200 + i * 500,
              nextBreachAt: Date.now() + 3000 + i * 650,
              channelingObjective: false,
              lastKnownEnemyX: 0,
              lastKnownEnemyY: 0,
              lastKnownEnemyZ: 0,
              lastSeenAt: 0,
              alertUntil: 0,
              threatId: null,
              retreatUntil: 0,
              coverDirX: 0,
              coverDirZ: 0,
              holdYaw: 0,
              burstRemaining: 0,
              burstPauseUntil: 0,
            },
          };
          this.respawnPlayer(bot, spawnIdx);
          this.players.set(id, bot);
        }
      }
    };

    adjustTeam('cobalt', neededCobaltBots, humansCobalt, BOT_NAMES_COBALT);
    adjustTeam('crimson', neededCrimsonBots, humansCrimson, BOT_NAMES_CRIMSON);
  }

  private respawnPlayer(player: InternalPlayer, overrideIdx?: number, now = Date.now()): void {
    const map = this.getMap();
    const pairSpawns =
      this.mode === 'tactical' &&
      player.team === this.defendingTeam &&
      !player.selectedSpawnId &&
      map.sitePairs.length > 0
        ? this.getActiveSitePair().defenderSpawns
        : null;
    const spawns =
      pairSpawns && pairSpawns.length > 0
        ? pairSpawns
        : getTeamSpawnPool(map, this.mode, player.team, this.attackingTeam);
    const chosen = player.selectedSpawnId
      ? getTeamSpawnPool(map, this.mode, player.team, this.attackingTeam).find(
          (s) => s.id === player.selectedSpawnId
        )
      : undefined;

    let sp: { x: number; y: number; z: number; yaw: number };
    if (chosen) {
      sp = computeSpawnOffsetForIndex(chosen, player.isBot ? player.spawnIndex % 4 : 0, map.boxes);
    } else {
      const idx =
        overrideIdx !== undefined
          ? overrideIdx % spawns.length
          : Math.floor(Math.random() * spawns.length);
      const base = spawns[idx];
      const slot = Math.floor((overrideIdx ?? player.spawnIndex) / spawns.length);
      sp = computeSpawnOffsetForIndex(base, slot, map.boxes);
    }

    const spec = OPERATORS[player.operatorId];
    player.x = sp.x;
    player.y = sp.y;
    player.z = sp.z;
    player.yaw = sp.yaw;
    player.pitch = 0;
    player.vx = 0;
    player.vz = 0;
    player.crouching = false;
    player.prone = false;
    player.lean = 0;
    player.rappelling = false;
    player.rappelAnchorId = null;
    player.rappelInverted = false;
    player.sprinting = false;
    player.sprintEndedAt = 0;
    player.stanching = false;
    player.friendlyDamageDealt = 0;
    player.droneCharges = this.mode === 'tactical' && player.team === this.attackingTeam ? 2 : 0;
    player.placeableCameras = this.mode === 'tactical' && player.team === this.defendingTeam ? 1 : 0;
    player.flashedUntil = 0;
    player.maxHp = spec.maxHp;
    player.hp = spec.maxHp;
    player.maxShield = spec.baseShield;
    player.shield = spec.baseShield;
    player.energy = this.getMaxAmmoForWeapon(player.weapon, true);
    player.weaponEnergy = makeFullWeaponEnergy(this.mode === 'tactical');
    player.reloadTargetAmmo = 0;
    player.reloadingUntil = 0;
    player.invulnUntil = this.mode === 'classic' ? now + SPAWN_INVULN_MS : 0;
    player.deadUntil = 0;
    player.eliminated = false;
    player.windupUntil = 0;
    player.gadgetCharges = spec.maxCharges;
    player.maxGadgetCharges = spec.maxCharges;
    player.gadgetCooldownUntil = 0;
    player.breachCharges = this.mode === 'tactical' ? 2 : 1;
    player.maxBreachCharges = this.mode === 'tactical' ? 2 : 1;
    player.breachCooldownUntil = 0;
    player.shieldActiveUntil = 0;
    player.shieldDurability = 0;
    player.cloakUntil = 0;
    player.revealedUntil = 0;
    player.jammedUntil = 0;
    player.slowedUntil = 0;
    player.vestArmor = false;
    player.resilienceUntil = 0;
    player.reinforcements = this.mode === 'tactical' && player.team === this.defendingTeam ? this.defenderReinforcementPool : 0;
    player.downed = false;
    player.downedUntil = 0;
    player.downedById = null;
    player.downedByName = '';
    player.lastMeleeAt = 0;
    if (player.bot) {
      player.bot.lastProgressAt = now;
      player.bot.lastProgressX = player.x;
      player.bot.lastProgressZ = player.z;
      player.bot.consecutiveStucks = 0;
    }
    player.lastStateAt = now;
    player.airborneSince = 0;
    player.jumpOriginY = sp.y;
    player.outsideSince = 0;
    player.outsideDetected = false;
    if (player.bot) {
      player.bot.lastCheckX = sp.x;
      player.bot.lastCheckZ = sp.z;
      player.bot.stuckTicks = 0;
      player.bot.repathAt = 0;
      player.bot.nextScanAt = 0;
      player.bot.cachedClosestId = null;
      player.bot.cachedVisibleId = null;
      player.bot.escapeUntil = 0;
      player.bot.lastSeenAt = 0;
      player.bot.alertUntil = 0;
      player.bot.threatId = null;
      player.bot.retreatUntil = 0;
      player.bot.holdYaw = sp.yaw;
      player.bot.burstRemaining = 0;
      player.bot.burstPauseUntil = 0;
    }
  }

  private sanitizeName(raw: string): string {
    const cleaned = (raw || 'Striker').replace(/[^\w\s-]/g, '').trim().slice(0, 16);
    return cleaned || 'Striker';
  }

  private pickTeam(preferred?: TeamId | 'auto'): TeamId {
    if (preferred === 'cobalt' || preferred === 'crimson') return preferred;
    const humansCobalt = Array.from(this.players.values()).filter(
      (p) => !p.isBot && p.team === 'cobalt'
    ).length;
    const humansCrimson = Array.from(this.players.values()).filter(
      (p) => !p.isBot && p.team === 'crimson'
    ).length;
    if (
      humansCobalt === humansCrimson &&
      this.mode === 'tactical' &&
      this.siegeLobbyEnabled
    ) {
      // Siege-style 50/50 starting Attack vs Defense assignment when joining on Auto
      return Math.random() < 0.5 ? 'cobalt' : 'crimson';
    }
    return humansCobalt <= humansCrimson ? 'cobalt' : 'crimson';
  }

  private shareTeamCallout(
    team: TeamId,
    ex: number,
    ey: number,
    ez: number,
    targetId: string,
    now: number,
    shareRadius = 24
  ): void {
    const bb = this.teamBlackboards[team];
    bb.calloutX = ex;
    bb.calloutY = ey;
    bb.calloutZ = ez;
    bb.calloutAt = now;
    bb.calloutTargetId = targetId;

    for (const ally of this.players.values()) {
      if (!ally.isBot || !ally.bot || ally.team !== team) continue;
      if (ally.eliminated || ally.deadUntil > now) continue;
      if (ally.bot.cachedVisibleId) continue;
      const dist = Math.hypot(ally.x - ex, ally.z - ez);
      if (dist <= shareRadius && Math.abs(ally.y - ey) <= 5.0) {
        ally.bot.lastKnownEnemyX = ex + (Math.random() - 0.5) * 1.1;
        ally.bot.lastKnownEnemyY = ey;
        ally.bot.lastKnownEnemyZ = ez + (Math.random() - 0.5) * 1.1;
        ally.bot.alertUntil = Math.max(ally.bot.alertUntil, now + 3800);
        ally.bot.threatId = targetId;
        ally.bot.nextScanAt = Math.min(ally.bot.nextScanAt, now + 90);
      }
    }
  }

  private computeAuthoritativeEye(actor: InternalPlayer, map: MapDefinition): [number, number, number] {
    const eyeH = getEyeHeightForStance(actor.crouching, actor.prone);
    const leanOff = computeLeanCameraOffset(
      actor.x,
      actor.y,
      actor.z,
      actor.yaw,
      actor.lean,
      eyeH,
      map.boxes,
      this.brokenIds
    );
    return [actor.x + leanOff.x, actor.y + eyeH + leanOff.y, actor.z + leanOff.z];
  }

  private resolveSafeOrigin(
    actor: InternalPlayer,
    clientOrigin: [number, number, number],
    map: MapDefinition
  ): [number, number, number] {
    const auth = this.computeAuthoritativeEye(actor, map);
    const offset = Math.hypot(
      clientOrigin[0] - auth[0],
      clientOrigin[1] - auth[1],
      clientOrigin[2] - auth[2]
    );
    if (
      offset <= 0.35 &&
      hasLineOfSight(
        auth[0],
        auth[1],
        auth[2],
        clientOrigin[0],
        clientOrigin[1],
        clientOrigin[2],
        map.boxes,
        this.brokenIds
      )
    ) {
      return clientOrigin;
    }
    return auth;
  }

  private handleShoot(
    shooter: InternalPlayer,
    origin: [number, number, number],
    dir: [number, number, number],
    weaponId: WeaponId,
    now = Date.now(),
    ads = false,
    shotDelayMs = 0
  ): void {
    if (this.phase !== 'active') return;
    if (shooter.eliminated || shooter.deadUntil > now || shooter.reloadingUntil > now) return;
    if (this.mode === 'tactical' && this.roundPhase === 'round_end') return;

    const map = this.getMap();
    const spec = WEAPONS[weaponId] || WEAPONS[shooter.weapon];
    if (shooter.weapon !== spec.id) {
      shooter.weaponEnergy[shooter.weapon] = shooter.energy;
      shooter.weapon = spec.id;
      shooter.energy = Math.min(shooter.weaponEnergy[spec.id], this.getMaxAmmoForWeapon(spec.id, true));
    }

    // Tactical Breach: enforce sprint-to-fire delay for human players
    if (this.mode === 'tactical' && !shooter.isBot) {
      const s2f = TACTICAL_WEAPON_PROFILES[spec.id].sprintToFireMs;
      if (shooter.sprinting || (shooter.sprintEndedAt > 0 && now - shooter.sprintEndedAt < s2f)) {
        return;
      }
    }

    const overcharged = shooter.overchargeUntil > now;
    const minInterval = overcharged ? spec.fireIntervalMs * 0.72 : spec.fireIntervalMs;
    if (now - shooter.lastFireAt < minInterval * 0.94) return;

    if (shooter.energy < spec.energyCost) {
      this.startPlayerReload(shooter, now);
      return;
    }

    if (shooter.cloakUntil > now) {
      shooter.cloakUntil = 0;
    }

    shooter.lastFireAt = now;
    shooter.energy = Math.max(0, shooter.energy - spec.energyCost);
    shooter.weaponEnergy[spec.id] = shooter.energy;
    if (shooter.energy === 0) {
      this.startPlayerReload(shooter, now);
    }

    const [ox, oy, oz] = this.resolveSafeOrigin(shooter, origin, map);
    const lagCompMs =
      !shooter.isBot && Number.isFinite(shotDelayMs)
        ? Math.max(0, Math.min(MAX_LAG_COMP_MS, shotDelayMs))
        : 0;

    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const baseDx = dir[0] / len;
    const baseDy = dir[1] / len;
    const baseDz = dir[2] / len;

    const allowPvpDamage = this.mode === 'classic' || this.roundPhase === 'action';
    const barrelSpec =
      this.mode === 'tactical' ? BARREL_SPECS[shooter.attachments.barrel] : BARREL_SPECS.standard;

    // Acoustic gunfire awareness: nearby enemy bots hear shots (halved radius when suppressed!)
    if (allowPvpDamage) {
      const alertDist = 19 * barrelSpec.soundRadiusMult;
      for (const listener of this.players.values()) {
        if (!listener.isBot || !listener.bot || listener.team === shooter.team) continue;
        if (listener.eliminated || listener.deadUntil > now) continue;
        const heardDist = Math.hypot(shooter.x - listener.x, shooter.z - listener.z);
        if (heardDist <= alertDist && Math.abs(shooter.y - listener.y) <= 4.5 && !listener.bot.cachedVisibleId) {
          listener.bot.lastKnownEnemyX = shooter.x + (Math.random() - 0.5) * 1.4;
          listener.bot.lastKnownEnemyY = shooter.y;
          listener.bot.lastKnownEnemyZ = shooter.z + (Math.random() - 0.5) * 1.4;
          listener.bot.alertUntil = Math.max(listener.bot.alertUntil, now + 2600);
          listener.bot.threatId = shooter.id;
          listener.bot.nextScanAt = Math.min(listener.bot.nextScanAt, now + 80);
        }
      }
    }

    const effectiveSpread = spec.spreadRad * (ads ? 0.35 : 1.0);
    for (let p = 0; p < spec.pellets; p++) {
      const spreadX = (Math.random() - 0.5) * 2 * effectiveSpread;
      const spreadY = (Math.random() - 0.5) * 2 * effectiveSpread;
      const spreadZ = (Math.random() - 0.5) * 2 * effectiveSpread;
      const rLen = Math.hypot(baseDx + spreadX, baseDy + spreadY, baseDz + spreadZ) || 1;
      const dx = (baseDx + spreadX) / rLen;
      const dy = (baseDy + spreadY) / rLen;
      const dz = (baseDz + spreadZ) / rLen;

      const destRay =
        this.mode === 'tactical'
          ? raycastWithDestruction(
              ox,
              oy,
              oz,
              dx,
              dy,
              dz,
              spec.range,
              map.boxes,
              this.brokenIds,
              this.destructibles
            )
          : null;
      const wallHit = destRay
        ? { dist: destRay.stopDist, hitBox: destRay.hits[destRay.hits.length - 1]?.box ?? null }
        : raycastArenaWallsWithHit(
            ox,
            oy,
            oz,
            dx,
            dy,
            dz,
            spec.range,
            map.boxes,
            this.brokenIds
          );
      let bestDist = wallHit.dist;
      let hitTarget: InternalPlayer | null = null;
      let hitGadget: InternalGadget | null = null;
      let hitDrone: DroneState | null = null;
      let hitCamera: CameraState | null = null;
      let hitDestructibleBox =
        !destRay && wallHit.hitBox && (wallHit.hitBox.kind === 'glass' || wallHit.hitBox.kind === 'soft_wall')
          ? wallHit.hitBox
          : null;

      // Tactical Breach: drones (10 HP) and cameras (10/15 HP) are physical shootable world entities!
      if (this.mode === 'tactical') {
        for (const d of this.drones) {
          if (d.destroyed) continue;
          const t = rayIntersectsSphere(ox, oy, oz, dx, dy, dz, d.x, d.y + 0.14, d.z, 0.34, bestDist);
          if (t !== null && t < bestDist) {
            bestDist = t;
            hitDrone = d;
            hitCamera = null;
            hitGadget = null;
            hitDestructibleBox = null;
          }
        }
        for (const c of this.cameras) {
          if (c.destroyed) continue;
          const t = rayIntersectsSphere(ox, oy, oz, dx, dy, dz, c.x, c.y, c.z, 0.34, bestDist);
          if (t !== null && t < bestDist) {
            bestDist = t;
            hitCamera = c;
            hitDrone = null;
            hitGadget = null;
            hitDestructibleBox = null;
          }
        }
      }

      for (const g of this.gadgets) {
        if (g.team === shooter.team || g.hp <= 0 || g.expiresAt <= now) continue;
        if (g.kind === 'smoke_cloud' || g.kind === 'vest_crate') continue;
        const t =
          g.kind === 'holo_barricade' || g.kind === 'deploy_shield'
            ? rayIntersectsOrientedBarricade(ox, oy, oz, dx, dy, dz, g.x, g.y, g.z, g.yaw, bestDist)
            : rayIntersectsSphere(ox, oy, oz, dx, dy, dz, g.x, g.y + 0.35, g.z, 0.42, bestDist);
        if (t !== null && t < bestDist) {
          bestDist = t;
          hitGadget = g;
          hitDestructibleBox = null;
        }
      }

      let hitHeadshot = false;
      let hitZone: HitZone = 'body';
      let hitZoneMult = 1.0;

      if (allowPvpDamage) {
        const allowFriendlyFire = this.mode === 'tactical' && !shooter.isBot;
        for (const candidate of this.players.values()) {
          if (candidate.id === shooter.id) continue;
          if (candidate.team === shooter.team && !allowFriendlyFire) continue;
          if (candidate.eliminated || candidate.deadUntil > now || candidate.invulnUntil > now) continue;

          const hist = lagCompMs > 0 ? this.lagHistory.sampleAt(candidate.id, now - lagCompMs) : null;
          const cx = hist ? hist.x : candidate.x;
          const cy = hist ? hist.y : candidate.y;
          const cz = hist ? hist.z : candidate.z;
          const cYaw = hist ? hist.yaw : candidate.yaw;
          const cLean = hist ? hist.lean : candidate.lean;
          const cCrouch = hist ? hist.crouching : candidate.crouching;
          const cProne = hist ? hist.prone : candidate.prone;

          const hitHeight = getHitboxHeightForStance(cCrouch, cProne);
          const hitCenter = computeLeaningHitboxCenter(cx, cz, cYaw, cLean);

          // In Tactical Breach, test the dedicated server-authoritative head hitbox (<= 2 cm parity with 1P eye)
          let headT: number | null = null;
          if (this.mode === 'tactical' && !candidate.downed) {
            const headPos = computeAuthoritativeHeadPos(
              cx,
              cy,
              cz,
              cYaw,
              cLean,
              cCrouch,
              cProne,
              map.boxes,
              this.brokenIds
            );
            headT = rayIntersectsBox(
              ox,
              oy,
              oz,
              dx,
              dy,
              dz,
              {
                minX: headPos.x - HEAD_HITBOX_HALF_EXTENT,
                maxX: headPos.x + HEAD_HITBOX_HALF_EXTENT,
                minY: headPos.y - HEAD_HITBOX_HALF_EXTENT,
                maxY: headPos.y + HEAD_HITBOX_HALF_EXTENT,
                minZ: headPos.z - HEAD_HITBOX_HALF_EXTENT,
                maxZ: headPos.z + HEAD_HITBOX_HALF_EXTENT,
              },
              bestDist
            );
          }

          const bodyT = rayIntersectsPlayerHitbox(
            ox,
            oy,
            oz,
            dx,
            dy,
            dz,
            hitCenter.x,
            cy,
            hitCenter.z,
            bestDist,
            0.62,
            hitHeight
          );

          if (headT !== null && (bodyT === null || headT <= bodyT + 0.08) && headT < bestDist) {
            bestDist = headT;
            hitTarget = candidate;
            hitGadget = null;
            hitDestructibleBox = null;
            hitZone = 'head';
            hitZoneMult = 1.0;
            hitHeadshot = true;
          } else if (bodyT !== null && bodyT < bestDist) {
            bestDist = bodyT;
            hitTarget = candidate;
            hitGadget = null;
            hitDestructibleBox = null;
            const hitY = oy + dy * bodyT;
            if (this.mode === 'tactical') {
              const zoneRes = classifyHitZone(hitY, cy, hitHeight, candidate.downed);
              hitZone = zoneRes.zone;
              hitZoneMult = zoneRes.multiplier;
              hitHeadshot = zoneRes.headshot;
            } else {
              hitZone = 'body';
              hitZoneMult = 1.0;
              hitHeadshot = !candidate.downed && hitY >= cy + hitHeight * 0.76;
            }
          }
        }
      }

      const endPoint: [number, number, number] = [
        ox + dx * bestDist,
        oy + dy * bestDist,
        oz + dz * bestDist,
      ];

      this.sink.broadcast({
        type: 'beam',
        beam: {
          id: `beam-${this.nextEntitySeq++}`,
          shooterId: shooter.id,
          team: shooter.team,
          weapon: spec.id,
          from: [ox, oy - 0.14, oz],
          to: endPosSafe(endPoint),
          hitPlayerId: hitTarget?.id,
          timestamp: now,
        },
      });

      // Tactical Breach: process soft-surface bullet penetration, see-through holes, glass, lights & steel blocks!
      let penetrationDamageMult = 1.0;
      let penetratedSoftLayers = 0;
      if (destRay) {
        for (const h of destRay.hits) {
          if (h.dist > bestDist + 0.02) break;
          if (h.reinforced) {
            this.sink.broadcast({
              type: 'tactical_event',
              kind: 'wall_reinforced_block',
              team: shooter.team,
              playerId: shooter.id,
              x: h.hitX,
              y: h.hitY,
              z: h.hitZ,
            });
            break;
          }
          if (h.box.kind === 'light_prop') {
            this.damageDestructible(h.box.id, 999, shooter);
          } else if (h.box.kind === 'glass') {
            this.damageDestructible(h.box.id, spec.damage * 2.5, shooter);
            penetrationDamageMult *= 0.95;
          } else if (isSoftDestructibleKind(h.box.kind)) {
            const holeShape = spec.id === 'scatter' ? 'shotgun' : 'bullet';
            this.punchHoleOnDestructible(h.box, h.hitX, h.hitY, h.hitZ, holeShape, shooter);
            if (h.box.kind === 'barricade') {
              this.damageDestructible(h.box.id, Math.max(18, spec.damage * 0.85), shooter);
            }
            if (h.dist < bestDist) {
              penetrationDamageMult *= SOFT_PENETRATION_DAMAGE_MULT;
              penetratedSoftLayers += 1;
            }
          }
        }
      }

      if (hitDrone) {
        hitDrone.hp = Math.max(0, hitDrone.hp - Math.max(10, Math.round(spec.damage)));
        if (hitDrone.hp <= 0) {
          hitDrone.destroyed = true;
          hitDrone.activePilotId = null;
          this.droneInputs.delete(hitDrone.id);
          if (hitDrone.team !== shooter.team) shooter.score += 10;
          this.sink.broadcast({
            type: 'tactical_event',
            kind: 'drone_destroyed',
            team: shooter.team,
            playerId: shooter.id,
            x: hitDrone.x,
            y: hitDrone.y + 0.2,
            z: hitDrone.z,
            label: 'Drone Destroyed',
          });
        }
      } else if (hitCamera) {
        hitCamera.hp = Math.max(0, hitCamera.hp - Math.max(10, Math.round(spec.damage)));
        if (hitCamera.hp <= 0) {
          hitCamera.destroyed = true;
          hitCamera.activeViewerIds = [];
          if (hitCamera.team !== shooter.team) shooter.score += 10;
          this.sink.broadcast({
            type: 'tactical_event',
            kind: 'camera_destroyed',
            team: shooter.team,
            playerId: shooter.id,
            x: hitCamera.x,
            y: hitCamera.y,
            z: hitCamera.z,
            label: 'Camera Destroyed',
          });
        }
      } else if (hitGadget) {
        hitGadget.hp = Math.max(0, hitGadget.hp - Math.round(spec.damage * penetrationDamageMult));
        if (hitGadget.hp <= 0) {
          hitGadget.expiresAt = now;
          shooter.score += 25;
          this.sink.broadcast({
            type: 'tactical_event',
            kind: 'gadget_trigger',
            team: shooter.team,
            playerId: shooter.id,
            x: hitGadget.x,
            y: hitGadget.y + 0.5,
            z: hitGadget.z,
            label: 'Gadget Destroyed',
          });
        }
      } else if (hitDestructibleBox) {
        const structDmg =
          hitDestructibleBox.kind === 'glass'
            ? spec.damage * 2.5
            : spec.id === 'rail'
              ? 48
              : Math.round(spec.damage * 0.45);
        this.damageDestructible(hitDestructibleBox.id, structDmg, shooter);
      } else if (hitTarget) {
        const rangeMult = this.mode === 'tactical' ? computeRangeFalloff(spec.id, bestDist) : 1.0;
        const barrelMult = this.mode === 'tactical' ? barrelSpec.damageMult : 1.0;
        const effDamage = Math.max(
          1,
          Math.round(spec.damage * penetrationDamageMult * rangeMult * barrelMult * hitZoneMult)
        );
        // Friendly Fire & Reverse Friendly Fire (RFF) in Tactical Breach Action Phase (when enabled by rules)
        if (this.mode === 'tactical' && hitTarget.team === shooter.team) {
          if (!this.rules.friendlyFire) continue;
          if (shooter.reverseFriendlyFire) {
            // Reflect damage back onto the offender!
            this.applyDirectDamage(shooter, shooter, effDamage, spec.id, now, {
              hitZone,
              friendlyFire: true,
            });
            this.sink.broadcast({
              type: 'tactical_event',
              kind: 'friendly_fire_penalty',
              team: shooter.team,
              playerId: shooter.id,
              label: `RFF Reflected on ${shooter.name}`,
            });
          } else {
            shooter.friendlyDamageDealt += effDamage;
            const preElim = hitTarget.eliminated;
            this.applyDirectDamage(hitTarget, shooter, effDamage, spec.id, now, {
              hitZone,
              friendlyFire: true,
            });
            if ((!preElim && hitTarget.eliminated) || shooter.friendlyDamageDealt >= 50) {
              shooter.reverseFriendlyFire = true;
              shooter.score = Math.max(0, shooter.score - 100);
              this.sink.broadcast({
                type: 'tactical_event',
                kind: 'friendly_fire_penalty',
                team: shooter.team,
                playerId: shooter.id,
                label: `Reverse Friendly Fire Active: ${shooter.name}`,
              });
            }
          }
        } else {
          // Headshots remain lethal through 1 soft layer; attenuated through 2+ layers
          const keepOneTapHeadshot = hitHeadshot && penetratedSoftLayers <= 1;
          this.applyWeaponHit(
            hitTarget,
            shooter,
            effDamage,
            spec.id,
            ox,
            oz,
            now,
            keepOneTapHeadshot,
            hitZone
          );
        }
      }
    }
  }

  private handleMelee(
    actor: InternalPlayer,
    origin: [number, number, number],
    dir: [number, number, number],
    now: number
  ): void {
    if (this.phase !== 'active' || actor.eliminated || actor.deadUntil > now || actor.downed) return;
    if (now - actor.lastMeleeAt < MELEE_COOLDOWN_MS) return;
    actor.lastMeleeAt = now;

    const map = this.getMap();
    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const dx = dir[0] / len;
    const dy = dir[1] / len;
    const dz = dir[2] / len;
    const [ox, oy, oz] = this.resolveSafeOrigin(actor, origin, map);

    // 1. Check destructible barricades / glass within melee reach (1-hit smash!)
    const wallHit = raycastArenaWallsWithHit(ox, oy, oz, dx, dy, dz, MELEE_RANGE, map.boxes, this.brokenIds);
    let bestDist = wallHit.dist;
    let hitEnemy: InternalPlayer | null = null;

    const allowPvp = this.mode === 'classic' || this.roundPhase === 'action';
    if (allowPvp) {
      for (const candidate of this.players.values()) {
        if (candidate.id === actor.id || candidate.team === actor.team) continue;
        if (candidate.eliminated || candidate.deadUntil > now || candidate.invulnUntil > now) continue;
        const hitHeight = getHitboxHeightForStance(candidate.crouching, candidate.prone);
        const hitCenter = computeLeaningHitboxCenter(candidate.x, candidate.z, candidate.yaw, candidate.lean);
        const t = rayIntersectsPlayerHitbox(
          ox,
          oy,
          oz,
          dx,
          dy,
          dz,
          hitCenter.x,
          candidate.y,
          hitCenter.z,
          bestDist,
          0.72,
          hitHeight
        );
        if (t !== null && t < bestDist) {
          bestDist = t;
          hitEnemy = candidate;
        }
      }
    }

    this.sink.broadcast({
      type: 'tactical_event',
      kind: 'melee',
      team: actor.team,
      playerId: actor.id,
      x: ox + dx * Math.min(1.2, bestDist),
      y: oy + dy * Math.min(1.2, bestDist),
      z: oz + dz * Math.min(1.2, bestDist),
    });

    if (hitEnemy) {
      this.applyDirectDamage(hitEnemy, actor, MELEE_DAMAGE, actor.weapon, now, { instantFinish: true });
    } else if (wallHit.hitBox?.kind === 'glass' || wallHit.hitBox?.kind === 'light_prop') {
      this.damageDestructible(wallHit.hitBox.id, 999, actor);
    } else if (wallHit.hitBox?.kind === 'barricade') {
      const hitX = ox + dx * wallHit.dist;
      const hitY = oy + dy * wallHit.dist;
      const hitZ = oz + dz * wallHit.dist;
      const st = this.destructibles.get(wallHit.hitBox.id);
      if (st && !st.broken) {
        st.meleeHits = (st.meleeHits ?? 0) + 1;
        this.destructiblesSnapshotCache = null;
        this.punchHoleOnDestructible(wallHit.hitBox, hitX, hitY, hitZ, 'melee', actor);
        if (st.meleeHits >= 3) {
          this.damageDestructible(wallHit.hitBox.id, st.maxHp * 2, actor);
        }
      }
    } else if (wallHit.hitBox?.kind === 'soft_wall' || wallHit.hitBox?.kind === 'hatch') {
      const hitX = ox + dx * wallHit.dist;
      const hitY = oy + dy * wallHit.dist;
      const hitZ = oz + dz * wallHit.dist;
      this.punchHoleOnDestructible(wallHit.hitBox, hitX, hitY, hitZ, 'melee', actor);
    }
  }

  private handlePing(
    actor: InternalPlayer,
    x: number,
    y: number,
    z: number,
    kind: 'yellow' | 'red',
    label: string | undefined,
    now: number
  ): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    // Limit to 1 active yellow ping per player so players can cleanly reposition their ping
    if (kind === 'yellow') {
      this.tacticalPings = this.tacticalPings.filter(
        (p) => !(p.playerId === actor.id && p.kind === 'yellow')
      );
    }
    const ping: TacticalPingSnapshot = {
      id: `ping-${this.nextEntitySeq++}`,
      team: actor.team,
      playerId: actor.id,
      kind,
      x: round2(x),
      y: round2(y),
      z: round2(z),
      label: label?.slice(0, 28) ?? (kind === 'red' ? 'HOSTILE SPOTTED' : 'PING'),
      expiresAt: now + TACTICAL_PING_MS,
    };
    this.tacticalPings.push(ping);
    if (this.tacticalPings.length > 12) {
      this.tacticalPings.shift();
    }
    this.sink.broadcast({
      type: 'tactical_event',
      kind: 'ping',
      team: actor.team,
      playerId: actor.id,
      x: ping.x,
      y: ping.y,
      z: ping.z,
      label: ping.label,
    });
  }

  private spawnDroneForPlayer(player: InternalPlayer, now: number): DroneState | null {
    if (player.droneCharges <= 0) return null;
    player.droneCharges -= 1;
    const map = this.getMap();
    const fwd = yawToForward(player.yaw);
    const sx = player.x + fwd.x * 1.1;
    const sz = player.z + fwd.z * 1.1;
    const sy = groundHeightAt(sx, sz, player.y + 0.35, map.boxes, map.ramps, this.brokenIds);
    const drone: DroneState = {
      id: `drone-${this.nextEntitySeq++}`,
      ownerId: player.id,
      team: player.team,
      x: sx,
      y: sy,
      z: sz,
      yaw: player.yaw,
      pitch: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      hp: DRONE_MAX_HP,
      maxHp: DRONE_MAX_HP,
      destroyed: false,
      activePilotId: null,
      lastJumpAt: now - DRONE_JUMP_COOLDOWN_MS,
      jumpCooldownMs: DRONE_JUMP_COOLDOWN_MS,
      jammedUntil: 0,
    };
    this.drones.push(drone);
    return drone;
  }

  private handlePlaceCamera(
    player: InternalPlayer,
    origin: [number, number, number],
    dir: [number, number, number],
    _now: number
  ): void {
    if (player.placeableCameras <= 0) return;
    const map = this.getMap();
    const [ox, oy, oz] = this.resolveSafeOrigin(player, origin, map);
    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const dx = dir[0] / len;
    const dy = dir[1] / len;
    const dz = dir[2] / len;
    const hit = raycastArenaWallsWithHit(ox, oy, oz, dx, dy, dz, 4.4, map.boxes, this.brokenIds);
    let placeDist = hit.hitBox && hit.dist < 4.35 ? hit.dist : -1;
    if (placeDist < 0 && dy < -0.15) {
      const floorT = -oy / dy;
      if (floorT > 0.1 && floorT <= 4.35) {
        placeDist = floorT;
      }
    }
    if (placeDist < 0) return;

    const px = ox + dx * Math.max(0.25, placeDist - 0.14);
    const py = Math.max(0.14, oy + dy * Math.max(0.25, placeDist - 0.14));
    const pz = oz + dz * Math.max(0.25, placeDist - 0.14);
    player.placeableCameras -= 1;

    const cam: CameraState = {
      id: `pcam-${this.nextEntitySeq++}`,
      kind: 'placeable',
      ownerId: player.id,
      team: player.team,
      label: `TACTICAL CAM · ${player.name.toUpperCase()}`,
      floor: py >= 2.2 ? '2F' : '1F',
      x: px,
      y: py,
      z: pz,
      yaw: Math.atan2(dx, dz),
      pitch: -0.18,
      hp: PLACEABLE_CAM_MAX_HP,
      maxHp: PLACEABLE_CAM_MAX_HP,
      destroyed: false,
      activeViewerIds: [],
    };
    this.cameras.push(cam);
    this.sink.broadcast({
      type: 'tactical_event',
      kind: 'camera_placed',
      team: player.team,
      playerId: player.id,
      x: px,
      y: py,
      z: pz,
      label: 'Tactical Camera Deployed',
    });
  }

  private getReinforcedIds(): ReadonlySet<string> {
    return this.reinforcedIds;
  }

  private stepDronesAndIntel(dt: number, now: number): void {
    const map = this.getMap();
    const activeSites = this.getActiveObjectiveSites();
    const reinforcedIds = this.getReinforcedIds();

    // Phase 8 Tactical Bot Prep-Phase Droning: when attackers are bot-led, deploy up to 2 drones 1.5s into Prep
    const hasHumanAttacker = this.tickHasHumanAttacker;
    if (
      this.mode === 'tactical' &&
      this.roundPhase === 'prep' &&
      !hasHumanAttacker &&
      this.phaseEndsAt - now < TACTICAL_PREP_MS - 1500
    ) {
      const existingBotDrones = this.drones.filter(
        (d) => d.team === this.attackingTeam && this.players.get(d.ownerId)?.isBot
      ).length;
      if (existingBotDrones < 2) {
        let needed = 2 - existingBotDrones;
        for (const p of this.players.values()) {
          if (needed <= 0) break;
          if (!p.isBot || p.team !== this.attackingTeam || p.droneCharges <= 0) continue;
          if (this.drones.some((d) => d.ownerId === p.id)) continue;
          this.spawnDroneForPlayer(p, now);
          needed -= 1;
        }
      }
    }

    for (const d of this.drones) {
      if (d.destroyed) continue;

      // Disruptor Nodes jam approaching enemy drones
      for (const g of this.gadgets) {
        if (g.kind !== 'disruptor_node' || g.team === d.team || g.hp <= 0 || g.expiresAt <= now) continue;
        if (Math.hypot(d.x - g.x, d.z - g.z) <= g.radius && Math.abs(d.y - g.y) <= 2.4) {
          d.jammedUntil = Math.max(d.jammedUntil, now + 500);
        }
      }

      let input = this.droneInputs.get(d.id) ?? null;

      // Phase 8 Tactical Bot Prep-Phase Droning: attacker bots drive their drones toward active sites to gather intel!
      if (this.mode === 'tactical' && this.roundPhase === 'prep' && !input) {
        const owner = this.players.get(d.ownerId);
        if (owner && owner.isBot && owner.team === this.attackingTeam && activeSites.length > 0) {
          const targetSite = activeSites[owner.spawnIndex % activeSites.length];
          const hop = getMapNavStep(
            map,
            d.x,
            d.y,
            d.z,
            targetSite.x,
            targetSite.y,
            targetSite.z,
            this.brokenIds,
            reinforcedIds
          );
          const dx = hop.x - d.x;
          const dz = hop.z - d.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 1.2) {
            input = {
              moveFwd: 1,
              moveRight: 0,
              yaw: Math.atan2(-dx, -dz),
              pitch: 0,
              jump: false,
            };
            d.activePilotId = owner.id;
          }
        }
      }

      stepDronePhysics(d, input, dt, map.boxes, map.ramps, this.brokenIds, map.droneVents, now);
      // Clear single-shot jump flag once processed
      if (input?.jump) {
        input.jump = false;
      }

      if (d.jammedUntil > now) continue;

      // Passive drone LOS discovers bomb sites!
      if (!this.objectivesDiscovered && d.team === this.attackingTeam) {
        for (const site of activeSites) {
          const dist = Math.hypot(d.x - site.x, d.z - site.z);
          if (
            dist <= site.radius + 8 &&
            Math.abs(d.y - site.y) <= 2.5 &&
            (dist <= site.radius ||
              hasLineOfSightWithHoles(
                d.x,
                d.y + 0.2,
                d.z,
                site.x,
                site.y + 1.1,
                site.z,
                map.boxes,
                this.brokenIds,
                this.destructibles
              ))
          ) {
            this.objectivesDiscovered = true;
            this.sink.broadcast({
              type: 'tactical_event',
              kind: 'sites_discovered',
              team: this.attackingTeam,
              x: site.x,
              y: site.y + 1.0,
              z: site.z,
              label: `Bomb Sites Discovered (${this.getActiveSitePair().label})`,
            });
            break;
          }
        }
      }

      // Passive drone LOS identifies enemy operators for the attacker team!
      for (const target of this.players.values()) {
        if (target.team === d.team || target.eliminated || target.deadUntil > now) continue;
        if (this.identifiedByTeam[d.team].has(target.id)) continue;
        const dist = Math.hypot(target.x - d.x, target.z - d.z);
        if (
          dist <= 18 &&
          Math.abs(target.y - d.y) <= 2.4 &&
          hasLineOfSightWithHoles(
            d.x,
            d.y + 0.2,
            d.z,
            target.x,
            target.y + 1.1,
            target.z,
            map.boxes,
            this.brokenIds,
            this.destructibles
          )
        ) {
          this.identifiedByTeam[d.team].add(target.id);
          this.sink.broadcast({
            type: 'tactical_event',
            kind: 'opponent_identified',
            team: d.team,
            playerId: d.ownerId,
            label: `Identified ${OPERATORS[target.operatorId].codename}`,
          });
        }
      }
    }
  }

  private handleCamScan(
    actor: InternalPlayer,
    targetIds: string[],
    now: number,
    camId?: string,
    camPos?: [number, number, number]
  ): void {
    if (!Array.isArray(targetIds) || targetIds.length === 0) return;
    if (now - actor.lastCamScanAt < 2000) return;

    const map = this.getMap();
    let scanOrigin: [number, number, number] = this.computeAuthoritativeEye(actor, map);

    if (camId) {
      const liveCam = this.cameras.find((c) => c.id === camId);
      if (liveCam) {
        if (liveCam.destroyed) return;
        scanOrigin = [liveCam.x, liveCam.y, liveCam.z];
      } else {
        const liveDrone = this.drones.find((d) => d.id === camId);
        if (liveDrone) {
          if (liveDrone.destroyed || liveDrone.jammedUntil > now) return;
          scanOrigin = [liveDrone.x, liveDrone.y + 0.2, liveDrone.z];
        } else {
          const camSpec = getMapSecurityCameras(this.mapId).find((c) => c.id === camId);
          if (camSpec) {
            scanOrigin = [camSpec.x, camSpec.y, camSpec.z];
          }
        }
      }
    } else if (camPos && actor.team === this.attackingTeam) {
      scanOrigin = [
        Math.max(-41, Math.min(41, camPos[0])),
        Math.max(0.15, Math.min(8.0, camPos[1])),
        Math.max(-41, Math.min(41, camPos[2])),
      ];
    }

    let scannedCount = 0;
    for (const tid of targetIds.slice(0, 6)) {
      const target = this.players.get(tid);
      if (!target || target.team === actor.team || target.eliminated || target.deadUntil > now) continue;
      if (target.cloakUntil > now) continue;
      const targetEyeY = target.y + getEyeHeightForStance(target.crouching, target.prone) * 0.72;
      const dist = Math.hypot(
        target.x - scanOrigin[0],
        targetEyeY - scanOrigin[1],
        target.z - scanOrigin[2]
      );
      if (dist > 38) continue;
      if (
        !hasLineOfSightWithHoles(
          scanOrigin[0],
          scanOrigin[1],
          scanOrigin[2],
          target.x,
          targetEyeY,
          target.z,
          map.boxes,
          this.brokenIds,
          this.destructibles
        )
      ) {
        continue;
      }
      target.revealedUntil = Math.max(target.revealedUntil, now + 4500);
      const opName = OPERATORS[target.operatorId]?.codename ?? target.name;
      if (!this.identifiedByTeam[actor.team].has(target.id)) {
        this.identifiedByTeam[actor.team].add(target.id);
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'opponent_identified',
          team: actor.team,
          playerId: actor.id,
          label: `Identified ${opName}`,
        });
      }
      this.handlePing(actor, target.x, target.y + 1.55, target.z, 'red', `SCAN · ${opName}`, now);
      this.shareTeamCallout(actor.team, target.x, target.y, target.z, target.id, now, 30);
      scannedCount += 1;
    }
    if (scannedCount > 0) {
      actor.lastCamScanAt = now;
      actor.score += scannedCount * 20;
      this.sink.broadcast({
        type: 'tactical_event',
        kind: 'cam_scan',
        team: actor.team,
        playerId: actor.id,
        label: `Hostile Scanned (${scannedCount})`,
      });
    }
  }

  private applyWeaponHit(
    target: InternalPlayer,
    shooter: InternalPlayer,
    rawDamage: number,
    weaponId: WeaponId,
    shooterOx: number,
    shooterOz: number,
    now: number,
    headshot = false,
    hitZone: HitZone = 'body'
  ): void {
    let remainingDmg = rawDamage;

    if (target.shieldActiveUntil > now && target.shieldDurability > 0) {
      const fwd = yawToForward(target.yaw);
      const toShooterX = shooterOx - target.x;
      const toShooterZ = shooterOz - target.z;
      const dist = Math.hypot(toShooterX, toShooterZ) || 1;
      const dot = (fwd.x * toShooterX + fwd.z * toShooterZ) / dist;
      if (dot > 0.35) {
        const absorbed = Math.min(target.shieldDurability, remainingDmg);
        target.shieldDurability -= absorbed;
        remainingDmg -= absorbed;
        if (target.shieldDurability <= 0) {
          target.shieldActiveUntil = 0;
        }
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'shield_block',
          team: target.team,
          playerId: target.id,
          x: target.x,
          y: target.y + 1.2,
          z: target.z,
        });
        if (remainingDmg <= 0) {
          this.sink.broadcast({
            type: 'hit',
            targetId: target.id,
            attackerId: shooter.id,
            damage: 0,
            remainingHp: target.hp,
            lethal: false,
            remainingShield: target.shield,
            shieldBroken: false,
          });
          return;
        }
      }
    }

    if (target.cloakUntil > now) {
      target.cloakUntil = 0;
    }

    // R6 Siege 1-tap headshots for precision human aim in Tactical Breach (applied only if not blocked by frontal shield);
    // bots receive a fair 1.45x headshot bonus without frustrating AI instant 1-taps.
    const isLethalOneTap = headshot && this.mode === 'tactical' && !shooter.isBot;
    const finalDmg = isLethalOneTap
      ? Math.max(260, Math.round(remainingDmg * 4.5))
      : headshot
        ? Math.round(remainingDmg * 1.45)
        : remainingDmg;

    this.applyDirectDamage(target, shooter, finalDmg, weaponId, now, {
      headshot: isLethalOneTap,
      hitZone,
    });
  }

  private applyDirectDamage(
    target: InternalPlayer,
    attacker: InternalPlayer | null,
    rawDamage: number,
    weaponId: WeaponId,
    now: number,
    options?: { headshot?: boolean; instantFinish?: boolean; hitZone?: HitZone; friendlyFire?: boolean }
  ): void {
    if (target.eliminated || target.deadUntil > now) return;

    const isHeadshot = Boolean(options?.headshot);
    const isInstantFinish = Boolean(options?.instantFinish);

    let dmg = rawDamage;
    if (target.vestArmor && !isHeadshot) dmg *= 0.85;
    if (target.resilienceUntil > now && !isHeadshot) dmg *= 0.75;
    dmg = Math.max(1, Math.round(dmg));

    const preShield = target.shield;
    const dmgResult = computeDamageBreakdown(target.shield, target.hp, dmg);
    target.shield = dmgResult.shield;
    target.hp = dmgResult.hp;

    // Taking damage interrupts active plant/defuse/reinforce/revive channel with 0% progress saved
    if (this.activeChannel && this.activeChannel.playerId === target.id) {
      this.cancelActiveChannel();
    }
    if (this.botReinforceChannels.has(target.id)) {
      this.cancelBotReinforceChannel(target.id);
    }

    // R6 Siege DBNO: non-headshot lethal hits in Tactical Breach put the victim into Down-But-Not-Out
    // when at least one other teammate is still standing!
    const shouldEnterDbno =
      dmgResult.lethal &&
      this.mode === 'tactical' &&
      !isHeadshot &&
      !isInstantFinish &&
      !target.downed &&
      this.hasStandingTeammate(target, now);

    if (shouldEnterDbno) {
      target.downed = true;
      target.downedUntil = now + TACTICAL_DBNO_BLEED_MS;
      target.downedById = attacker && attacker.id !== target.id ? attacker.id : null;
      target.downedByName = attacker && attacker.id !== target.id ? attacker.name : 'Bled Out';
      target.hp = 20;
      target.shield = 0;
      target.prone = true;
      target.crouching = false;
      target.lean = 0;
      target.rappelling = false;
      target.rappelAnchorId = null;
      target.rappelInverted = false;
      target.stanching = false;
      if (this.activeChannel?.playerId === target.id) {
        this.activeChannel = null;
      }

      this.sink.broadcast({
        type: 'hit',
        targetId: target.id,
        attackerId: attacker?.id ?? target.id,
        damage: dmg,
        remainingHp: target.hp,
        lethal: false,
        remainingShield: 0,
        shieldBroken: preShield > 0,
        downed: true,
        hitZone: options?.hitZone,
        friendlyFire: options?.friendlyFire,
      });

      this.sink.broadcast({
        type: 'tactical_event',
        kind: 'downed',
        team: target.team,
        playerId: target.id,
        x: target.x,
        y: target.y + 0.5,
        z: target.z,
        label: `${target.name} Injured`,
      });
      if (attacker && attacker.id !== target.id) {
        attacker.score += 50;
      }
      return;
    }

    this.sink.broadcast({
      type: 'hit',
      targetId: target.id,
      attackerId: attacker?.id ?? target.id,
      damage: dmg,
      remainingHp: target.hp,
      lethal: dmgResult.lethal,
      remainingShield: target.shield,
      shieldBroken: preShield > 0 && target.shield === 0,
      headshot: isHeadshot,
      hitZone: options?.hitZone,
      friendlyFire: options?.friendlyFire,
    });

    if (dmgResult.lethal) {
      target.downed = false;
      target.downedUntil = 0;
      target.downedById = null;
      target.downedByName = '';
      target.deaths += 1;
      target.windupUntil = 0;
      target.rappelling = false;
      target.rappelAnchorId = null;
      if (this.activeChannel?.playerId === target.id) {
        this.activeChannel = null;
      }

      if (this.mode === 'tactical') {
        target.eliminated = true;
        target.deadUntil = now + 999999999;
        this.dropDefuserForPlayer(target, now);
      } else {
        target.deadUntil = now + RESPAWN_MS;
      }

      if (attacker && attacker.id !== target.id) {
        attacker.kills += 1;
        if (isHeadshot) {
          this.headshotsByPlayer.set(
            attacker.id,
            (this.headshotsByPlayer.get(attacker.id) ?? 0) + 1
          );
        }
        attacker.score += isHeadshot ? 125 : 100;
        if (this.mode === 'classic') {
          this.teamScores[attacker.team] += 1;
        }
      }

      const elimEvent: EliminationEvent = {
        id: `elim-${this.nextEntitySeq++}`,
        killerId: attacker?.id ?? 'hazard',
        killerName: attacker?.name ?? 'Hazard',
        killerTeam: attacker?.team ?? (target.team === 'cobalt' ? 'crimson' : 'cobalt'),
        victimId: target.id,
        victimName: target.name,
        victimTeam: target.team,
        weapon: weaponId,
        headshot: isHeadshot,
        timestamp: now,
      };
      this.sink.broadcast({ type: 'elimination', event: elimEvent });

      if (this.mode === 'classic' && attacker && this.teamScores[attacker.team] >= TARGET_SCORE) {
        this.phase = 'ended';
        this.winner = attacker.team;
        this.emitMatchCompleteIfNeeded();
      }
    } else if (attacker && attacker.id !== target.id) {
      attacker.score += 15;

      // Squad radio callout: alert nearby teammates of the attacker's position so they can trade/refrag!
      this.shareTeamCallout(target.team, attacker.x, attacker.y, attacker.z, attacker.id, now, 22);

      // Instant tactical hit reaction for bots: spin toward threat, remember position, seek cover if cracked!
      if (target.isBot && target.bot) {
        const brain = target.bot;
        const map = this.getMap();
        const toAttX = attacker.x - target.x;
        const toAttZ = attacker.z - target.z;
        const attDist = Math.hypot(toAttX, toAttZ) || 1;
        const jitter = Math.min(1.2, attDist * 0.035);
        brain.lastKnownEnemyX = attacker.x + (Math.random() - 0.5) * jitter;
        brain.lastKnownEnemyY = attacker.y;
        brain.lastKnownEnemyZ = attacker.z + (Math.random() - 0.5) * jitter;
        brain.lastSeenAt = now;
        brain.alertUntil = now + 4800;
        brain.threatId = attacker.id;
        brain.nextScanAt = now; // scan immediately on next tick
        brain.aimReadyAt = Math.min(brain.aimReadyAt || now + 260, now + 260);
        brain.channelingObjective = false;

        // Immediately turn part-way toward incoming fire so bots never ignore getting shot in the back
        const threatYaw = Math.atan2(-toAttX, -toAttZ);
        target.yaw = turnTowardYaw(target.yaw, threatYaw, 1.35);

        const shieldCracked = preShield > 0 && target.shield === 0;
        const lowHealth = target.hp < target.maxHp * 0.52;
        if ((shieldCracked || lowHealth) && now >= brain.retreatUntil) {
          // Pick lateral cover direction that has solid wall clearance or breaks LOS quickly
          const perpX = -toAttZ / attDist;
          const perpZ = toAttX / attDist;
          const clearRight = raycastArenaWalls(
            target.x,
            target.y + 0.9,
            target.z,
            perpX,
            0,
            perpZ,
            4.0,
            map.boxes,
            this.brokenIds
          );
          const clearLeft = raycastArenaWalls(
            target.x,
            target.y + 0.9,
            target.z,
            -perpX,
            0,
            -perpZ,
            4.0,
            map.boxes,
            this.brokenIds
          );
          const side = clearRight >= clearLeft ? 1 : -1;
          brain.coverDirX = perpX * side * 0.85 - (toAttX / attDist) * 0.35;
          brain.coverDirZ = perpZ * side * 0.85 - (toAttZ / attDist) * 0.35;
          brain.retreatUntil = now + (lowHealth ? 1250 : 850);
          brain.strafeDir = side;
        }
      }
    }
  }

  private hasLineOfSightWithSmoke(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number
  ): boolean {
    const map = this.getMap();
    if (!hasLineOfSight(ax, ay, az, bx, by, bz, map.boxes, this.brokenIds)) return false;
    if (this.activeSmokes.length === 0) return true;

    const vx = bx - ax;
    const vy = by - ay;
    const vz = bz - az;
    const dist = Math.hypot(vx, vy, vz);
    if (dist < 1e-4) return true;
    const inv = 1 / dist;
    const dx = vx * inv;
    const dy = vy * inv;
    const dz = vz * inv;

    for (const g of this.activeSmokes) {
      const t = rayIntersectsSphere(ax, ay, az, dx, dy, dz, g.x, g.y + 1.4, g.z, g.radius * 0.82, dist);
      if (t !== null) return false;
    }
    return true;
  }

  private tryUseBotGadget(
    botPlayer: InternalPlayer,
    brain: BotBrain,
    visibleEnemy: InternalPlayer | null,
    closestDist: number,
    isAttacker: boolean,
    now: number
  ): void {
    if (
      botPlayer.gadgetCharges <= 0 ||
      now < botPlayer.gadgetCooldownUntil ||
      now < brain.nextGadgetAt ||
      botPlayer.jammedUntil > now
    ) {
      return;
    }

    const map = this.getMap();
    const eyeY = botPlayer.y + getEyeHeightForStance(botPlayer.crouching, botPlayer.prone);
    const origin: [number, number, number] = [botPlayer.x, eyeY, botPlayer.z];
    const fwd = yawToForward(botPlayer.yaw);
    const op = botPlayer.operatorId;
    const isPrep = this.mode === 'tactical' && this.roundPhase === 'prep';
    const isAction = this.mode === 'classic' || this.roundPhase === 'action';

    // 1. Mender: proactively heal damaged teammates (or self) when hurt
    if (op === 'mender') {
      let hurtAlly: InternalPlayer | null = null;
      let lowestRatio = 0.84;
      for (const ally of this.players.values()) {
        if (ally.team !== botPlayer.team || ally.eliminated || ally.deadUntil > now) continue;
        const ratio = ally.hp / Math.max(1, ally.maxHp);
        if (ratio >= lowestRatio) continue;
        if (ally.id === botPlayer.id) {
          if (ratio < 0.72) {
            lowestRatio = ratio;
            hurtAlly = ally;
          }
          continue;
        }
        const d = Math.hypot(ally.x - botPlayer.x, ally.z - botPlayer.z);
        if (
          d < 19 &&
          hasLineOfSight(
            botPlayer.x,
            eyeY,
            botPlayer.z,
            ally.x,
            ally.y + 1.1,
            ally.z,
            map.boxes,
            this.brokenIds
          )
        ) {
          lowestRatio = ratio;
          hurtAlly = ally;
        }
      }
      if (hurtAlly) {
        let dir: [number, number, number] = [fwd.x, -0.05, fwd.z];
        if (hurtAlly.id !== botPlayer.id) {
          const dx = hurtAlly.x - botPlayer.x;
          const dy = hurtAlly.y + 1.0 - eyeY;
          const dz = hurtAlly.z - botPlayer.z;
          const len = Math.hypot(dx, dy, dz) || 1;
          dir = [dx / len, dy / len, dz / len];
          botPlayer.yaw = Math.atan2(-dx, -dz);
        }
        this.handleGadget(botPlayer, origin, dir, now);
        brain.nextGadgetAt = now + 4400;
      } else {
        brain.nextGadgetAt = now + 1400;
      }
      return;
    }

    // 2. Plate: drop vest crate early in prep right where defending teammates can grab armor!
    if (op === 'plate') {
      const distGoal = Math.hypot(brain.goalX - botPlayer.x, brain.goalZ - botPlayer.z);
      if (isPrep || distGoal < 11) {
        this.handleGadget(botPlayer, origin, [fwd.x, -0.1, fwd.z], now);
        brain.nextGadgetAt = now + 15000;
      } else {
        brain.nextGadgetAt = now + 1500;
      }
      return;
    }

    // 3. Defender fortification gadgets (Rampart, Static, Arc, Siphon, Volt, Prism, Snare, Aegis): deploy smartly around site/chokes
    if (
      op === 'rampart' ||
      op === 'static' ||
      op === 'arc' ||
      op === 'siphon' ||
      op === 'volt' ||
      op === 'prism' ||
      op === 'snare' ||
      op === 'aegis'
    ) {
      const activeSites = this.mode === 'tactical' ? this.getActiveObjectiveSites() : map.objectiveSites;
      const nearSite = activeSites.some(
        (s) => Math.hypot(botPlayer.x - s.x, botPlayer.z - s.z) < s.radius + 10.0 && Math.abs(botPlayer.y - s.y) < 1.8
      );
      const crowdedWithFriendly = this.gadgets.some(
        (g) =>
          g.team === botPlayer.team &&
          g.expiresAt > now &&
          Math.hypot(g.x - botPlayer.x, g.z - botPlayer.z) < 2.8 &&
          Math.abs(g.y - botPlayer.y) < 1.5
      );
      if (op === 'prism' && this.mode === 'tactical' && botPlayer.placeableCameras > 0 && (isPrep || !visibleEnemy) && nearSite) {
        const dirYaw = brain.holdYaw || botPlayer.yaw;
        const f = yawToForward(dirYaw);
        this.handlePlaceCamera(botPlayer, origin, [f.x, 0.32, f.z], now);
        brain.nextGadgetAt = now + 8000;
        return;
      }
      if (!crowdedWithFriendly && ((isPrep && !isAttacker && nearSite) || (isAction && !visibleEnemy && nearSite))) {
        const dirYaw = brain.holdYaw || botPlayer.yaw;
        const f = yawToForward(dirYaw);
        this.handleGadget(botPlayer, origin, [f.x, -0.06, f.z], now);
        brain.nextGadgetAt = now + 6800 + Math.random() * 2400;
      } else {
        brain.nextGadgetAt = now + 1400;
      }
      return;
    }

    // Defender secondary utility during Prep (barbed wire / deployable shield)
    if (
      this.mode === 'tactical' &&
      isPrep &&
      !isAttacker &&
      botPlayer.breachCharges > 0 &&
      now >= botPlayer.breachCooldownUntil &&
      (botPlayer.secondaryGadget === 'barbed_wire' || botPlayer.secondaryGadget === 'deploy_shield')
    ) {
      const activeSites = this.getActiveObjectiveSites();
      const nearSite = activeSites.some(
        (s) => Math.hypot(botPlayer.x - s.x, botPlayer.z - s.z) < s.radius + 7.0 && Math.abs(botPlayer.y - s.y) < 1.8
      );
      if (nearSite) {
        const f = yawToForward(brain.holdYaw || botPlayer.yaw);
        this.handleBreachCharge(botPlayer, origin, [f.x, -0.1, f.z], now);
        brain.nextGadgetAt = now + 5000;
        return;
      }
    }

    if (!isAction) {
      brain.nextGadgetAt = now + 1200;
      return;
    }

    // 4. Bulwark / Visor: raise frontal ballistic shield when leading a push, engaging, or covering a plant/defuse
    if (op === 'bulwark' || op === 'visor') {
      const coveringChannel =
        this.activeChannel !== null &&
        this.players.get(this.activeChannel.playerId)?.team === botPlayer.team &&
        Math.hypot(botPlayer.x - this.activeChannel.anchorX, botPlayer.z - this.activeChannel.anchorZ) < 8.5;
      if (
        botPlayer.shieldActiveUntil <= now &&
        ((visibleEnemy && closestDist < 22) || now < brain.retreatUntil || coveringChannel)
      ) {
        this.handleGadget(botPlayer, origin, [fwd.x, 0, fwd.z], now);
        brain.nextGadgetAt = now + 8500;
      } else {
        brain.nextGadgetAt = now + 1000;
      }
      return;
    }

    // 5. Sonar: sweep proactively when approaching site or teammates report nearby enemies out of sight
    if (op === 'sonar') {
      const bb = this.teamBlackboards[botPlayer.team];
      const recentCallout = now - bb.calloutAt < 5000;
      if (!visibleEnemy && (closestDist < 26 || recentCallout)) {
        this.handleGadget(botPlayer, origin, [fwd.x, 0, fwd.z], now);
        brain.nextGadgetAt = now + 9500;
      } else {
        brain.nextGadgetAt = now + 1800;
      }
      return;
    }

    // 6. Veil: drop smoke to cover a teammate planting/defusing, pushing site, or retreating under fire
    if (op === 'veil') {
      const teamChanneling =
        this.activeChannel !== null &&
        this.players.get(this.activeChannel.playerId)?.team === botPlayer.team &&
        Math.hypot(botPlayer.x - this.activeChannel.anchorX, botPlayer.z - this.activeChannel.anchorZ) < 11.5;
      const nearPlant =
        this.plantPos !== null && Math.hypot(botPlayer.x - this.plantPos[0], botPlayer.z - this.plantPos[2]) < 8.5;
      const onSite = findObjectiveSiteAt(botPlayer.x, botPlayer.y, botPlayer.z, map.objectiveSites) !== null;
      if (teamChanneling || now < brain.retreatUntil || nearPlant || (isAttacker && onSite && !this.plantedSiteId)) {
        let smokeDir: [number, number, number] = [fwd.x, -0.05, fwd.z];
        if (teamChanneling && this.activeChannel) {
          const dx = this.activeChannel.anchorX - botPlayer.x;
          const dz = this.activeChannel.anchorZ - botPlayer.z;
          const len = Math.hypot(dx, dz) || 1;
          smokeDir = [dx / len, -0.05, dz / len];
        }
        this.handleGadget(botPlayer, origin, smokeDir, now);
        brain.nextGadgetAt = now + 9500;
      } else {
        brain.nextGadgetAt = now + 1800;
      }
      return;
    }

    // 7. Wraith: cloak when flanking at mid-range before contact
    if (op === 'wraith') {
      if (botPlayer.cloakUntil <= now && !visibleEnemy && closestDist > 6.5 && closestDist < 25) {
        this.handleGadget(botPlayer, origin, [fwd.x, 0, fwd.z], now);
        brain.nextGadgetAt = now + 10500;
      } else {
        brain.nextGadgetAt = now + 1800;
      }
      return;
    }

    // 8. Cinder / Torrent / Tether / Quell / Glint: EMP electronics, breach soft/reinforced walls, or flush enemies
    if (op === 'quell' && this.mode === 'tactical') {
      const nearbyEnemyElectronic = this.gadgets.find(
        (g) =>
          g.team !== botPlayer.team &&
          g.hp > 0 &&
          g.expiresAt > now &&
          Math.hypot(g.x - botPlayer.x, g.z - botPlayer.z) < 9.5 &&
          Math.abs(g.y - botPlayer.y) < 2.2
      );
      if (nearbyEnemyElectronic) {
        const dx = nearbyEnemyElectronic.x - botPlayer.x;
        const dz = nearbyEnemyElectronic.z - botPlayer.z;
        const len = Math.hypot(dx, dz) || 1;
        this.handleGadget(botPlayer, origin, [dx / len, -0.05, dz / len], now);
        brain.nextGadgetAt = now + 8500;
        return;
      }
    }
    if (op === 'cinder' || op === 'torrent' || op === 'tether' || op === 'glint') {
      if (op === 'cinder' || op === 'torrent' || op === 'glint') {
        const wallCheck = raycastArenaWallsWithHit(
          botPlayer.x,
          eyeY - 0.35,
          botPlayer.z,
          fwd.x,
          0,
          fwd.z,
          op === 'torrent' || op === 'glint' ? 8.5 : 4.2,
          map.boxes,
          this.brokenIds
        );
        if (wallCheck.hitBox?.kind === 'soft_wall' || wallCheck.hitBox?.kind === 'barricade') {
          this.handleGadget(botPlayer, origin, [fwd.x, -0.05, fwd.z], now);
          brain.nextGadgetAt = now + 8000;
          if (op === 'cinder') {
            brain.escapeDirX = -fwd.x;
            brain.escapeDirZ = -fwd.z;
            brain.escapeUntil = now + 1250;
          }
          return;
        }
      }
      if (op === 'tether' && this.plantPos && Math.hypot(botPlayer.x - this.plantPos[0], botPlayer.z - this.plantPos[2]) < 7.5) {
        this.handleGadget(botPlayer, origin, [fwd.x, -0.08, fwd.z], now);
        brain.nextGadgetAt = now + 9000;
        return;
      }
      if (visibleEnemy) {
        const d = Math.hypot(visibleEnemy.x - botPlayer.x, visibleEnemy.z - botPlayer.z);
        if (d > 4.2 && d < 20) {
          const dx = visibleEnemy.x - botPlayer.x;
          const dy = visibleEnemy.y + 0.9 - eyeY;
          const dz = visibleEnemy.z - botPlayer.z;
          const len = Math.hypot(dx, dy, dz) || 1;
          this.handleGadget(botPlayer, origin, [dx / len, dy / len, dz / len], now);
          brain.nextGadgetAt = now + 8500 + Math.random() * 2500;
          return;
        }
      }
      brain.nextGadgetAt = now + 1600;
    }
  }

  private computeAnchorHoldYaw(x: number, y: number, z: number, map: MapDefinition): number {
    // Point toward the nearest reachable nav waypoint 4-15m away (doorways / approaches)
    let bestYaw = Math.atan2(-x, -z);
    let bestScore = Infinity;
    for (const node of map.navNodes) {
      if (Math.abs(node.y - y) > 1.4) continue;
      const d = Math.hypot(node.x - x, node.z - z);
      if (d < 3.5 || d > 18) continue;
      if (hasLineOfSight(x, y + 1.15, z, node.x, node.y + 1.15, node.z, map.boxes, this.brokenIds)) {
        if (d < bestScore) {
          bestScore = d;
          bestYaw = Math.atan2(-(node.x - x), -(node.z - z));
        }
      }
    }
    return bestYaw;
  }

  private updateBot(botPlayer: InternalPlayer, brain: BotBrain, dt: number, now: number): void {
    // Downed bots crawl prone in place and wait for teammate revive
    if (botPlayer.downed) {
      botPlayer.prone = true;
      botPlayer.crouching = false;
      botPlayer.lean = 0;
      botPlayer.vx = 0;
      botPlayer.vz = 0;
      brain.channelingObjective = false;
      return;
    }

    const map = this.getMap();
    const isAttacker = this.mode === 'tactical' ? botPlayer.team === this.attackingTeam : false;
    const isPrep = this.mode === 'tactical' && this.roundPhase === 'prep';
    const isAction = this.mode === 'classic' || this.roundPhase === 'action';

    // Defender Prep Phase: up to 3 defender bots concurrently reinforce distinct soft walls & hatches!
    // Leave at least 2 charges in the pool if a human defender is on the team.
    const hasHumanDefender = this.tickHasHumanDefender;
    const botMinPoolReserve = Math.max(hasHumanDefender ? 2 : 0, 4);
    const prepElapsedMs = isPrep ? Math.max(0, this.getEffectivePrepMs() - (this.phaseEndsAt - now)) : 0;
    const botCanReinforceNow = !hasHumanDefender || prepElapsedMs >= 20000;
    if (isPrep && !isAttacker) {
      if (
        this.botReinforceChannels.has(botPlayer.id) ||
        (this.activeChannel?.playerId === botPlayer.id && this.activeChannel.action === 'reinforce')
      ) {
        brain.channelingObjective = true;
        botPlayer.vx = 0;
        botPlayer.vz = 0;
        return;
      }
      if (
        botCanReinforceNow &&
        this.defenderReinforcementPool > botMinPoolReserve &&
        this.botReinforceChannels.size < 3
      ) {
        const nearWallId = this.findNearbySoftWallForReinforce(
          botPlayer.x,
          botPlayer.y,
          botPlayer.z,
          true
        );
        if (nearWallId) {
          this.defenderReinforcementPool = Math.max(0, this.defenderReinforcementPool - 1);
          this.syncDefenderReinforcements();
          this.botReinforceChannels.set(botPlayer.id, {
            targetId: nearWallId,
            startedAt: now,
            anchorX: botPlayer.x,
            anchorZ: botPlayer.z,
            reserved: true,
          });
          brain.channelingObjective = true;
          botPlayer.vx = 0;
          botPlayer.vz = 0;
          return;
        }
      }
    }

    // Staggered target scanning (every ~125ms per bot; immediate when alerted by damage/gunfire)
    let closestEnemy: InternalPlayer | null = null;
    let closestDist = Infinity;
    let visibleEnemy: InternalPlayer | null = null;

    if (now >= brain.nextScanAt) {
      brain.nextScanAt = now + 120 + (botPlayer.spawnIndex % 4) * 20;
      let visibleScore = Infinity;
      const botEyeY = botPlayer.y + getEyeHeightForStance(botPlayer.crouching, botPlayer.prone);

      for (const other of this.players.values()) {
        if (other.team === botPlayer.team || other.eliminated || other.deadUntil > now) continue;
        const d = Math.hypot(other.x - botPlayer.x, other.z - botPlayer.z);
        const cloaked = other.cloakUntil > now && other.revealedUntil <= now && d > 5.0;
        if (!cloaked && d < closestDist) {
          closestDist = d;
          closestEnemy = other;
        }
        if (
          !cloaked &&
          d < 58 &&
          this.hasLineOfSightWithSmoke(
            botPlayer.x,
            botEyeY,
            botPlayer.z,
            other.x,
            other.y + getEyeHeightForStance(other.crouching, other.prone),
            other.z
          )
        ) {
          // Prioritize standing enemies over downed enemies, plus the enemy who just damaged us
          const threatBonus = brain.threatId === other.id ? -6 : 0;
          const downedPenalty = other.downed ? 22 : 0;
          const score = d + threatBonus + downedPenalty;
          if (score < visibleScore) {
            visibleScore = score;
            visibleEnemy = other;
          }
        }
      }
      brain.cachedClosestId = closestEnemy?.id ?? null;
      brain.cachedVisibleId = visibleEnemy?.id ?? null;
    } else {
      if (brain.cachedClosestId) {
        const c = this.players.get(brain.cachedClosestId);
        if (c && !c.eliminated && c.deadUntil <= now) {
          closestEnemy = c;
          closestDist = Math.hypot(c.x - botPlayer.x, c.z - botPlayer.z);
        } else {
          brain.cachedClosestId = null;
        }
      }
      if (brain.cachedVisibleId) {
        const v = this.players.get(brain.cachedVisibleId);
        if (
          v &&
          !v.eliminated &&
          v.deadUntil <= now &&
          !(v.cloakUntil > now && v.revealedUntil <= now && Math.hypot(v.x - botPlayer.x, v.z - botPlayer.z) > 5.0)
        ) {
          visibleEnemy = v;
        } else {
          brain.cachedVisibleId = null;
        }
      }
    }

    // Update combat memory & share tactical callout whenever an enemy is visibly spotted
    if (visibleEnemy) {
      const freshContact = brain.spottedTargetId !== visibleEnemy.id;
      brain.lastKnownEnemyX = visibleEnemy.x;
      brain.lastKnownEnemyY = visibleEnemy.y;
      brain.lastKnownEnemyZ = visibleEnemy.z;
      brain.lastSeenAt = now;
      brain.alertUntil = now + 4600;
      brain.threatId = visibleEnemy.id;
      if (freshContact) {
        brain.spottedTargetId = visibleEnemy.id;
        const alreadyAlert = now < brain.alertUntil && brain.threatId === visibleEnemy.id;
        // Deliberate human-like reaction window so peeking players can react and lean into cover
        const reactionMult =
          this.rules.botDifficulty === 'recruit'
            ? 1.55
            : this.rules.botDifficulty === 'veteran'
              ? 0.68
              : 1.0;
        const distGoalNow = Math.hypot(brain.goalX - botPlayer.x, brain.goalZ - botPlayer.z);
        const wasHoldingAnchor =
          this.mode === 'tactical' &&
          !isAttacker &&
          ((brain.role === 'anchor' &&
            !this.plantedSiteId &&
            distGoalNow < 2.2 &&
            Math.abs(brain.goalY - botPlayer.y) < 1.2 &&
            now >= brain.retreatUntil) ||
            botPlayer.crouching);
        const preAimMult = wasHoldingAnchor ? 0.78 : 1.0;
        brain.aimReadyAt =
          now + Math.round(((alreadyAlert ? 240 : 380) + Math.random() * 160) * reactionMult * preAimMult);
        this.shareTeamCallout(botPlayer.team, visibleEnemy.x, visibleEnemy.y, visibleEnemy.z, visibleEnemy.id, now, 22);
      }
    } else {
      brain.spottedTargetId = null;
    }

    // Proactive tactical reload out of sight so bots enter fights with full energy
    const weaponSpec = WEAPONS[botPlayer.weapon];
    if (
      !visibleEnemy &&
      botPlayer.reloadingUntil <= now &&
      botPlayer.energy < weaponSpec.maxEnergy * 0.42
    ) {
      botPlayer.reloadingUntil = now + weaponSpec.reloadMs;
    }
    // If reloading while visible to an enemy, sidestep into cover!
    if (visibleEnemy && botPlayer.reloadingUntil > now && now >= brain.retreatUntil) {
      const toEx = visibleEnemy.x - botPlayer.x;
      const toEz = visibleEnemy.z - botPlayer.z;
      const d = Math.hypot(toEx, toEz) || 1;
      brain.coverDirX = (-toEz / d) * brain.strafeDir * 0.8 - (toEx / d) * 0.45;
      brain.coverDirZ = (toEx / d) * brain.strafeDir * 0.8 - (toEz / d) * 0.45;
      brain.retreatUntil = Math.min(botPlayer.reloadingUntil, now + 950);
    }

    // Context-aware operator gadget deployment
    this.tryUseBotGadget(botPlayer, brain, visibleEnemy, closestDist, isAttacker, now);

    const remainingActionMs =
      this.mode === 'tactical' && this.roundPhase === 'action' ? Math.max(0, this.phaseEndsAt - now) : 180000;
    const actionElapsedMs =
      this.mode === 'tactical' && this.roundPhase === 'action'
        ? Math.max(0, this.getEffectiveActionMs() - remainingActionMs)
        : 0;
    const isUrgentAttackPush =
      this.mode === 'tactical' &&
      this.roundPhase === 'action' &&
      isAttacker &&
      !this.plantedSiteId &&
      (actionElapsedMs >= 50000 || remainingActionMs < 95000);

    // Identify closest alive non-downed defender bot to plantPos as dedicated post-plant retaker
    // Strongly prefer same-floor defenders so a 2F defender doesn't block a 1F defender from retaking
    let designatedDefuserId: string | null = null;
    if (this.mode === 'tactical' && this.plantedSiteId && this.plantPos && !isAttacker) {
      let bestDefDist = Infinity;
      for (const ally of this.players.values()) {
        if (!ally.isBot || ally.team !== botPlayer.team || ally.eliminated || ally.downed || ally.deadUntil > now) continue;
        const d =
          Math.hypot(ally.x - this.plantPos[0], ally.z - this.plantPos[2]) +
          Math.abs(ally.y - this.plantPos[1]) * 4.5;
        if (d < bestDefDist) {
          bestDefDist = d;
          designatedDefuserId = ally.id;
        }
      }
    }
    const isDesignatedDefuser = designatedDefuserId === botPlayer.id;
    const isAttackerAntiDefuseCollapse =
      this.mode === 'tactical' &&
      isAttacker &&
      Boolean(this.plantedSiteId && this.plantPos) &&
      this.activeChannel?.action === 'defuse';
    const isAllyPlantingNearby =
      this.mode === 'tactical' &&
      isAttacker &&
      this.activeChannel?.action === 'plant' &&
      this.activeChannel.playerId !== botPlayer.id &&
      Math.hypot(botPlayer.x - this.activeChannel.anchorX, botPlayer.z - this.activeChannel.anchorZ) < 20;
    if (
      (isDesignatedDefuser || isAttackerAntiDefuseCollapse) &&
      this.plantPos &&
      Math.hypot(brain.goalX - this.plantPos[0], brain.goalZ - this.plantPos[2]) > 0.5
    ) {
      brain.nextDecisionAt = Math.min(brain.nextDecisionAt, now);
      brain.repathAt = 0;
    } else if (isAllyPlantingNearby && this.activeChannel) {
      if (Math.hypot(brain.goalX - this.activeChannel.anchorX, brain.goalZ - this.activeChannel.anchorZ) > 6.5) {
        brain.nextDecisionAt = Math.min(brain.nextDecisionAt, now);
      }
    }

    // Check if a standing teammate is nearby covering the defuser carrier
    let hasCoveringAlly = false;
    if (this.mode === 'tactical' && isAttacker && this.defuserCarrierId === botPlayer.id && !this.plantedSiteId) {
      for (const ally of this.players.values()) {
        if (ally.id === botPlayer.id || ally.team !== botPlayer.team || ally.eliminated || ally.downed || ally.deadUntil > now) continue;
        if (
          Math.abs(ally.y - botPlayer.y) < 1.8 &&
          Math.hypot(ally.x - botPlayer.x, ally.z - botPlayer.z) < 9.5
        ) {
          hasCoveringAlly = true;
          break;
        }
      }
    }

    // Tactical Objective Channeling (Revive / Plant / Defuse) — abort cleanly if spotted closely!
    if (this.mode === 'tactical' && this.roundPhase === 'action') {
      const closeVisibleThreat =
        visibleEnemy !== null &&
        !visibleEnemy.downed &&
        Math.hypot(visibleEnemy.x - botPlayer.x, visibleEnemy.z - botPlayer.z) < 9.0;
      const plantThreatRadius = hasCoveringAlly ? 4.5 : 6.8;
      const plantVisibleThreat =
        visibleEnemy !== null &&
        !visibleEnemy.downed &&
        Math.hypot(visibleEnemy.x - botPlayer.x, visibleEnemy.z - botPlayer.z) < plantThreatRadius;
      const defuserAbortThreat =
        visibleEnemy !== null &&
        !visibleEnemy.downed &&
        Math.hypot(visibleEnemy.x - botPlayer.x, visibleEnemy.z - botPlayer.z) < 4.0;

      if (!closeVisibleThreat && !this.activeChannel) {
        const downedAlly = this.findNearbyDownedAlly(botPlayer, now);
        if (downedAlly) {
          brain.channelingObjective = true;
          botPlayer.vx = 0;
          botPlayer.vz = 0;
          return;
        }
      }

      if (brain.channelingObjective && this.activeChannel?.playerId === botPlayer.id) {
        const abortThreat =
          this.activeChannel.action === 'defuse'
            ? defuserAbortThreat
            : this.activeChannel.action === 'plant'
              ? plantVisibleThreat
              : closeVisibleThreat;
        if (abortThreat) {
          brain.channelingObjective = false;
        } else {
          botPlayer.crouching = true;
          botPlayer.prone = false;
          botPlayer.vx = 0;
          botPlayer.vz = 0;
          return;
        }
      }

      if (
        !this.plantedSiteId &&
        isAttacker &&
        this.defuserCarrierId === botPlayer.id &&
        !this.activeChannel &&
        botPlayer.jammedUntil <= now &&
        !plantVisibleThreat
      ) {
        const site = findObjectiveSiteAt(botPlayer.x, botPlayer.y, botPlayer.z, this.getActiveObjectiveSites());
        if (site) {
          const dangerRadius = hasCoveringAlly ? 4.5 : 6.8;
          let immediateDanger = false;
          for (const o of this.players.values()) {
            if (o.team === botPlayer.team || o.eliminated || o.downed || o.deadUntil > now) continue;
            const d = Math.hypot(o.x - botPlayer.x, o.z - botPlayer.z);
            if (
              d < dangerRadius &&
              Math.abs(o.y - botPlayer.y) < 1.8 &&
              this.hasLineOfSightWithSmoke(botPlayer.x, botPlayer.y + 1.2, botPlayer.z, o.x, o.y + 1.2, o.z)
            ) {
              immediateDanger = true;
              break;
            }
          }
          if (!immediateDanger) {
            brain.channelingObjective = true;
            botPlayer.crouching = true;
            botPlayer.prone = false;
            botPlayer.vx = 0;
            botPlayer.vz = 0;
            return;
          }
        }
      } else if (this.plantedSiteId && this.plantPos && !isAttacker && !this.activeChannel) {
        // Any alive defender bot who reaches the planted defuser can stick the defuse immediately
        const distToPlant = Math.hypot(botPlayer.x - this.plantPos[0], botPlayer.z - this.plantPos[2]);
        if (distToPlant <= 3.6 && Math.abs(botPlayer.y - this.plantPos[1]) <= 1.8) {
          let closeAttackerLos = false;
          for (const o of this.players.values()) {
            if (o.team === botPlayer.team || o.eliminated || o.downed || o.deadUntil > now) continue;
            const d = Math.hypot(o.x - botPlayer.x, o.z - botPlayer.z);
            if (
              d < 3.8 &&
              Math.abs(o.y - botPlayer.y) < 1.8 &&
              this.hasLineOfSightWithSmoke(botPlayer.x, botPlayer.y + 1.2, botPlayer.z, o.x, o.y + 1.2, o.z)
            ) {
              closeAttackerLos = true;
              break;
            }
          }
          if (!closeAttackerLos) {
            brain.channelingObjective = true;
            botPlayer.crouching = true;
            botPlayer.prone = false;
            botPlayer.vx = 0;
            botPlayer.vz = 0;
            return;
          }
        }
      }
      brain.channelingObjective = false;
    }

    // Strategic Goal Selection (role-driven squad coordination)
    if (now >= brain.nextDecisionAt) {
      brain.nextDecisionAt = now + 1100 + Math.random() * 800;
      if (Math.random() < 0.35) brain.strafeDir *= -1;

      if (this.mode === 'tactical') {
        const activeSites = this.getActiveObjectiveSites();
        const siteCount = Math.max(1, activeSites.length);
        const bb = this.teamBlackboards[botPlayer.team];
        // Attacking squad executes together on executeSiteIdx while non-carrier flankers pinch the off-site; defenders split sites
        const primarySiteIdx = isAttacker
          ? brain.role === 'flanker' && this.defuserCarrierId !== botPlayer.id
            ? (bb.executeSiteIdx + 1) % siteCount
            : bb.executeSiteIdx % siteCount
          : botPlayer.spawnIndex % siteCount;
        const primarySite = activeSites[primarySiteIdx] ?? map.objectiveSites[0];
        const angleSlot = ((botPlayer.spawnIndex * 2.15) % (Math.PI * 2));
        const anchorDist = Math.min(3.6, primarySite.radius * 0.62);

        // Team utility cooperation: unarmored allies detour to grab Plate's ballistic vest crate!
        const friendlyVestCrate = !botPlayer.vestArmor
          ? this.gadgets.find(
              (g) =>
                g.kind === 'vest_crate' &&
                g.team === botPlayer.team &&
                g.chargesLeft > 0 &&
                g.expiresAt > now &&
                Math.hypot(g.x - botPlayer.x, g.z - botPlayer.z) < 15 &&
                Math.abs(g.y - botPlayer.y) < 1.8
            )
          : undefined;

        // Mender actively rotates to wounded allies during lulls
        let woundedAlly: InternalPlayer | null = null;
        if (botPlayer.operatorId === 'mender' && botPlayer.gadgetCharges > 0 && !visibleEnemy) {
          let bestRatio = 0.78;
          for (const ally of this.players.values()) {
            if (ally.id === botPlayer.id || ally.team !== botPlayer.team || ally.eliminated || ally.deadUntil > now) continue;
            const r = ally.hp / Math.max(1, ally.maxHp);
            const d = Math.hypot(ally.x - botPlayer.x, ally.z - botPlayer.z);
            if (r < bestRatio && d < 18 && Math.abs(ally.y - botPlayer.y) < 1.8) {
              bestRatio = r;
              woundedAlly = ally;
            }
          }
        }

        // Route to revive nearby downed teammate up to 8m away when no close visible threat (< 9m)
        let downedAllyToRevive: InternalPlayer | null = null;
        const closeVisibleThreatNow =
          visibleEnemy !== null &&
          !visibleEnemy.downed &&
          Math.hypot(visibleEnemy.x - botPlayer.x, visibleEnemy.z - botPlayer.z) < 9.0;
        if (isAction && !closeVisibleThreatNow) {
          let bestDownedDist = 8.0;
          for (const ally of this.players.values()) {
            if (ally.id === botPlayer.id || ally.team !== botPlayer.team) continue;
            if (!ally.downed || ally.eliminated || ally.deadUntil > now) continue;
            if (Math.abs(ally.y - botPlayer.y) > 1.6) continue;
            const d = Math.hypot(ally.x - botPlayer.x, ally.z - botPlayer.z);
            if (d < bestDownedDist) {
              bestDownedDist = d;
              downedAllyToRevive = ally;
            }
          }
        }

        // Cover a teammate who is currently planting or defusing!
        const allyChannel =
          this.activeChannel &&
          this.activeChannel.playerId !== botPlayer.id &&
          this.players.get(this.activeChannel.playerId)?.team === botPlayer.team
            ? this.activeChannel
            : null;

        if (downedAllyToRevive) {
          brain.goalX = downedAllyToRevive.x;
          brain.goalY = downedAllyToRevive.y;
          brain.goalZ = downedAllyToRevive.z;
        } else if (friendlyVestCrate && (isPrep || !visibleEnemy)) {
          brain.goalX = friendlyVestCrate.x;
          brain.goalY = friendlyVestCrate.y;
          brain.goalZ = friendlyVestCrate.z;
        } else if (woundedAlly) {
          brain.goalX = woundedAlly.x;
          brain.goalY = woundedAlly.y;
          brain.goalZ = woundedAlly.z;
        } else if (
          allyChannel &&
          (brain.role !== 'flanker' ||
            Math.hypot(botPlayer.x - allyChannel.anchorX, botPlayer.z - allyChannel.anchorZ) < 14)
        ) {
          const channelActor = this.players.get(allyChannel.playerId);
          const channelY = channelActor ? channelActor.y : botPlayer.y;
          const guardX = allyChannel.anchorX + Math.cos(angleSlot) * 3.8;
          const guardZ = allyChannel.anchorZ + Math.sin(angleSlot) * 3.8;
          const res = resolveHorizontalCollision(guardX, channelY, guardZ, undefined, map.boxes, this.brokenIds);
          brain.goalX = res.x;
          brain.goalY = channelY;
          brain.goalZ = res.z;
          brain.holdYaw = Math.atan2(-(res.x - allyChannel.anchorX), -(res.z - allyChannel.anchorZ));
        } else if (isPrep) {
          if (isAttacker) {
            if (map.id !== 'labyrinth') {
              const extSp = map.cobaltSpawns[botPlayer.spawnIndex % map.cobaltSpawns.length];
              brain.goalX = extSp.x;
              brain.goalY = extSp.y;
              brain.goalZ = extSp.z;
            } else {
              const stageX = this.attackingTeam === 'cobalt' ? -map.prepBarrierAbsX - 4 : map.prepBarrierAbsX + 4;
              const lanes = [-16, -9, -3, 3, 9, 16, -12, 12];
              brain.goalX = stageX;
              brain.goalY = 0;
              brain.goalZ = lanes[botPlayer.spawnIndex % lanes.length];
            }
          } else {
            // Defenders during Prep: fan out across unclaimed soft walls/hatches within 24m on their floor!
            let targetReinf: { x: number; y: number; z: number } | null = null;
            if (botCanReinforceNow && this.defenderReinforcementPool > botMinPoolReserve) {
              let bestScore = Infinity;
              for (const box of map.boxes) {
                if (box.kind !== 'soft_wall' && box.kind !== 'hatch') continue;
                const st = this.destructibles.get(box.id);
                if (!st || st.broken || st.reinforced) continue;
                if (this.isWallClaimedForReinforce(box.id)) continue;
                const bx = (box.minX + box.maxX) / 2;
                const bz = (box.minZ + box.maxZ) / 2;
                const by = box.kind === 'hatch' ? box.maxY : box.minY;
                if (Math.abs(by - botPlayer.y) > 1.2) continue;
                const dBot = Math.hypot(bx - botPlayer.x, bz - botPlayer.z);
                if (dBot > 24) continue;
                const dSite = Math.hypot(bx - primarySite.x, bz - primarySite.z);
                // Slight spread per bot index so defenders fan out to distinct walls
                const spreadBias = ((botPlayer.spawnIndex * 7 + box.id.length) % 5) * 0.9;
                const score = dBot * 0.65 + dSite * 0.35 + spreadBias;
                if (score < bestScore) {
                  bestScore = score;
                  targetReinf = { x: bx, y: by, z: bz };
                }
              }
            }
            if (targetReinf) {
              const res = resolveHorizontalCollision(targetReinf.x, targetReinf.y, targetReinf.z, undefined, map.boxes, this.brokenIds);
              brain.goalX = res.x;
              brain.goalY = targetReinf.y;
              brain.goalZ = res.z;
              brain.nextDecisionAt = now + 550;
            } else {
              // Defenders move to distinct cover anchors inside their assigned site and compute doorway hold angle
              const rawX = primarySite.x + Math.cos(angleSlot) * anchorDist;
              const rawZ = primarySite.z + Math.sin(angleSlot) * anchorDist;
              const res = resolveHorizontalCollision(rawX, primarySite.y, rawZ, undefined, map.boxes, this.brokenIds);
              brain.goalX = res.x;
              brain.goalY = primarySite.y;
              brain.goalZ = res.z;
              brain.holdYaw = this.computeAnchorHoldYaw(res.x, primarySite.y, res.z, map);
            }
          }
        } else if (this.plantedSiteId && this.plantPos) {
          // Bomb is live! Designated defender sprints directly to plant; teammates escort & engage attackers
          if (!isAttacker) {
            const someoneElseDefusing =
              this.activeChannel?.action === 'defuse' && this.activeChannel.playerId !== botPlayer.id;
            if (isDesignatedDefuser && !someoneElseDefusing) {
              brain.goalX = this.plantPos[0];
              brain.goalY = this.plantPos[1];
              brain.goalZ = this.plantPos[2];
            } else {
              const escortX = this.plantPos[0] + Math.cos(angleSlot) * 3.8;
              const escortZ = this.plantPos[2] + Math.sin(angleSlot) * 3.8;
              const res = resolveHorizontalCollision(escortX, this.plantPos[1], escortZ, undefined, map.boxes, this.brokenIds);
              brain.goalX = res.x;
              brain.goalY = this.plantPos[1];
              brain.goalZ = res.z;
            }
          } else if (this.activeChannel?.action === 'defuse') {
            brain.goalX = this.plantPos[0];
            brain.goalY = this.plantPos[1];
            brain.goalZ = this.plantPos[2];
          } else {
            // Post-plant attackers hold tight 4.5-7.5m crossfire angles with verified LOS on the planted defuser
            const radii = [5.6, 4.6, 6.8, 7.4];
            let chosenGuard: { x: number; z: number } | null = null;
            for (const rad of radii) {
              for (let k = 0; k < 6; k++) {
                const ang = angleSlot + k * (Math.PI / 3);
                const candX = this.plantPos[0] + Math.cos(ang) * rad;
                const candZ = this.plantPos[2] + Math.sin(ang) * rad;
                const res = resolveHorizontalCollision(candX, this.plantPos[1], candZ, undefined, map.boxes, this.brokenIds);
                const dPlant = Math.hypot(res.x - this.plantPos[0], res.z - this.plantPos[2]);
                if (dPlant < 4.2 || dPlant > 7.8) continue;
                if (
                  hasLineOfSight(
                    res.x,
                    this.plantPos[1] + 1.15,
                    res.z,
                    this.plantPos[0],
                    this.plantPos[1] + 0.85,
                    this.plantPos[2],
                    map.boxes,
                    this.brokenIds
                  )
                ) {
                  chosenGuard = res;
                  break;
                }
              }
              if (chosenGuard) break;
            }
            if (!chosenGuard) {
              const guardX = this.plantPos[0] + Math.cos(angleSlot) * 5.2;
              const guardZ = this.plantPos[2] + Math.sin(angleSlot) * 5.2;
              chosenGuard = resolveHorizontalCollision(guardX, this.plantPos[1], guardZ, undefined, map.boxes, this.brokenIds);
            }
            brain.goalX = chosenGuard.x;
            brain.goalY = this.plantPos[1];
            brain.goalZ = chosenGuard.z;
            brain.holdYaw = Math.atan2(-(this.plantPos[0] - chosenGuard.x), -(this.plantPos[2] - chosenGuard.z));
          }
        } else if (isAttacker) {
          // If defuser is dropped on the ground, prioritize recovering it!
          if (this.droppedDefuserPos && !this.plantedSiteId) {
            brain.goalX = this.droppedDefuserPos[0];
            brain.goalY = this.droppedDefuserPos[1];
            brain.goalZ = this.droppedDefuserPos[2];
          } else {
          // Buddy stack: support bots pair up behind Bulwark shield vanguard or human attacker on the push!
          let buddyLeader: InternalPlayer | null = null;
          if (brain.role === 'support') {
            for (const ally of this.players.values()) {
              if (ally.id === botPlayer.id || ally.team !== botPlayer.team || ally.eliminated || ally.deadUntil > now) continue;
              if (!ally.isBot || ally.operatorId === 'bulwark') {
                const d = Math.hypot(ally.x - botPlayer.x, ally.z - botPlayer.z);
                if (d > 3.5 && d < 18 && Math.abs(ally.y - botPlayer.y) < 1.8) {
                  buddyLeader = ally;
                  break;
                }
              }
            }
          }
          const carrierPlayer = this.defuserCarrierId ? this.players.get(this.defuserCarrierId) : undefined;
          const carrierOnSite =
            Boolean(carrierPlayer && !carrierPlayer.eliminated && !carrierPlayer.downed && carrierPlayer.deadUntil <= now) &&
            findObjectiveSiteAt(carrierPlayer!.x, carrierPlayer!.y, carrierPlayer!.z, activeSites) !== null;
          const shouldCoverCarrierOnSite =
            carrierOnSite &&
            carrierPlayer!.id !== botPlayer.id &&
            Math.abs(carrierPlayer!.y - botPlayer.y) < 1.8 &&
            Math.hypot(carrierPlayer!.x - botPlayer.x, carrierPlayer!.z - botPlayer.z) < 14;
          const hasRecentAlert =
            !isUrgentAttackPush &&
            !shouldCoverCarrierOnSite &&
            now < brain.alertUntil &&
            Math.hypot(brain.lastKnownEnemyX - botPlayer.x, brain.lastKnownEnemyZ - botPlayer.z) < 15;
          if (shouldCoverCarrierOnSite && carrierPlayer) {
            const coverX = carrierPlayer.x + Math.cos(angleSlot) * 3.8;
            const coverZ = carrierPlayer.z + Math.sin(angleSlot) * 3.8;
            const res = resolveHorizontalCollision(coverX, carrierPlayer.y, coverZ, undefined, map.boxes, this.brokenIds);
            brain.goalX = res.x;
            brain.goalY = carrierPlayer.y;
            brain.goalZ = res.z;
          } else if (hasRecentAlert && (brain.role === 'entry' || brain.role === 'flanker') && this.defuserCarrierId !== botPlayer.id) {
            brain.goalX = brain.lastKnownEnemyX;
            brain.goalY = brain.lastKnownEnemyY;
            brain.goalZ = brain.lastKnownEnemyZ;
          } else if (!isUrgentAttackPush && buddyLeader && this.defuserCarrierId !== botPlayer.id) {
            const trailX = buddyLeader.x + Math.cos(angleSlot) * 2.4;
            const trailZ = buddyLeader.z + Math.sin(angleSlot) * 2.4;
            const res = resolveHorizontalCollision(trailX, buddyLeader.y, trailZ, undefined, map.boxes, this.brokenIds);
            brain.goalX = res.x;
            brain.goalY = buddyLeader.y;
            brain.goalZ = res.z;
          } else {
            const executeSite = isUrgentAttackPush
              ? activeSites[bb.executeSiteIdx % siteCount] ?? primarySite
              : primarySite;
            // Defuser carrier entry-order discipline: during first 8s of Action while outside & > 9m from site,
            // trail ~2.5m behind the closest advancing non-carrier teammate instead of walking first into crossfire
            let carrierTrailLeader: InternalPlayer | null = null;
            if (
              this.defuserCarrierId === botPlayer.id &&
              actionElapsedMs < 8000 &&
              this.isOutsideBuilding(map, botPlayer.x, botPlayer.z)
            ) {
              const carrierSiteDist =
                Math.hypot(executeSite.x - botPlayer.x, executeSite.z - botPlayer.z) +
                Math.abs(executeSite.y - botPlayer.y) * 2.0;
              if (carrierSiteDist > 9.0) {
                let bestAllySiteDist = carrierSiteDist - 0.5;
                for (const ally of this.players.values()) {
                  if (ally.id === botPlayer.id || ally.team !== botPlayer.team || ally.eliminated || ally.downed || ally.deadUntil > now) continue;
                  const allySiteDist =
                    Math.hypot(executeSite.x - ally.x, executeSite.z - ally.z) +
                    Math.abs(executeSite.y - ally.y) * 2.0;
                  if (allySiteDist < bestAllySiteDist) {
                    bestAllySiteDist = allySiteDist;
                    carrierTrailLeader = ally;
                  }
                }
              }
            }
            if (carrierTrailLeader) {
              const awayX = carrierTrailLeader.x - executeSite.x;
              const awayZ = carrierTrailLeader.z - executeSite.z;
              const awayLen = Math.hypot(awayX, awayZ) || 1;
              const trailX = carrierTrailLeader.x + (awayX / awayLen) * 2.5;
              const trailZ = carrierTrailLeader.z + (awayZ / awayLen) * 2.5;
              const res = resolveHorizontalCollision(trailX, carrierTrailLeader.y, trailZ, undefined, map.boxes, this.brokenIds);
              brain.goalX = res.x;
              brain.goalY = carrierTrailLeader.y;
              brain.goalZ = res.z;
            } else {
              const spread = this.defuserCarrierId === botPlayer.id ? 0.5 : isUrgentAttackPush ? 1.4 : brain.role === 'support' ? 1.8 : 2.8;
              const gx = executeSite.x + Math.cos(angleSlot) * spread;
              const gz = executeSite.z + Math.sin(angleSlot) * spread;
              const res = resolveHorizontalCollision(gx, executeSite.y, gz, undefined, map.boxes, this.brokenIds);
              brain.goalX = res.x;
              brain.goalY = executeSite.y;
              brain.goalZ = res.z;
            }
          }
          }
        } else {
          // Defenders: Roamers flank interior squad callouts; Anchors hold strong crossfire angles around Site A/B
          const hasAlert =
            now < brain.alertUntil &&
            !this.isOutsideBuilding(map, brain.lastKnownEnemyX, brain.lastKnownEnemyZ);
          if (brain.role === 'roamer') {
            if (hasAlert) {
              brain.goalX = brain.lastKnownEnemyX;
              brain.goalY = brain.lastKnownEnemyY;
              brain.goalZ = brain.lastKnownEnemyZ;
            } else if (
              closestEnemy &&
              closestDist < 22 &&
              !this.isOutsideBuilding(map, closestEnemy.x, closestEnemy.z)
            ) {
              brain.goalX = closestEnemy.x;
              brain.goalY = closestEnemy.y;
              brain.goalZ = closestEnemy.z;
            } else if (map.navNodes.length > 0) {
              const pool = this.getInteriorNavNodes(map);
              const patrolNode = pool[(botPlayer.spawnIndex * 3 + Math.floor(now / 6500)) % pool.length];
              brain.goalX = patrolNode.x;
              brain.goalY = patrolNode.y;
              brain.goalZ = patrolNode.z;
            }
          } else {
            // Anchor stays disciplined on site holding doorway angles
            const rawX = primarySite.x + Math.cos(angleSlot) * anchorDist;
            const rawZ = primarySite.z + Math.sin(angleSlot) * anchorDist;
            const res = resolveHorizontalCollision(rawX, primarySite.y, rawZ, undefined, map.boxes, this.brokenIds);
            brain.goalX = res.x;
            brain.goalY = primarySite.y;
            brain.goalZ = res.z;
            brain.holdYaw = this.computeAnchorHoldYaw(res.x, primarySite.y, res.z, map);
          }
        }
      } else {
        // Classic Skirmish mode: seek shield pads when cracked, otherwise contest objectives & fight
        const site = map.objectiveSites[botPlayer.spawnIndex % map.objectiveSites.length];
        const shieldPad =
          botPlayer.shield < 15
            ? this.pickups.find(
                (p) => p.active && p.kind === 'shield' && Math.hypot(p.x - botPlayer.x, p.z - botPlayer.z) < 22
              )
            : undefined;
        if (shieldPad) {
          brain.goalX = shieldPad.x;
          brain.goalY = shieldPad.y;
          brain.goalZ = shieldPad.z;
        } else if (now < brain.alertUntil && brain.archetype !== 'marksman') {
          brain.goalX = brain.lastKnownEnemyX;
          brain.goalY = brain.lastKnownEnemyY;
          brain.goalZ = brain.lastKnownEnemyZ;
        } else if (closestEnemy && closestDist < 26) {
          brain.goalX = closestEnemy.x;
          brain.goalY = closestEnemy.y;
          brain.goalZ = closestEnemy.z;
        } else {
          const angleSlot = ((botPlayer.spawnIndex * 2.15) % (Math.PI * 2));
          brain.goalX = site.x + Math.cos(angleSlot) * 4.5;
          brain.goalY = site.y;
          brain.goalZ = site.z + Math.sin(angleSlot) * 4.5;
        }
      }
      brain.repathAt = 0;
    }

    const distGoal = Math.hypot(brain.goalX - botPlayer.x, brain.goalZ - botPlayer.z);
    const isAnchorHolding =
      this.mode === 'tactical' &&
      !isAttacker &&
      brain.role === 'anchor' &&
      !this.plantedSiteId &&
      distGoal < 2.2 &&
      Math.abs(brain.goalY - botPlayer.y) < 1.2 &&
      !visibleEnemy &&
      now >= brain.retreatUntil;

    const isPostPlantGuarding =
      this.mode === 'tactical' &&
      isAttacker &&
      Boolean(this.plantedSiteId && this.plantPos) &&
      !isAttackerAntiDefuseCollapse &&
      distGoal < 2.2 &&
      Math.abs(brain.goalY - botPlayer.y) < 1.2 &&
      !visibleEnemy &&
      now >= brain.retreatUntil;

    const isWatchingMemory =
      !visibleEnemy &&
      isAction &&
      now < brain.alertUntil &&
      now - brain.lastSeenAt < 3400 &&
      (brain.archetype === 'marksman' || isAnchorHolding);

    // Tactical Stance Decisions (Crouch / Prone / Q-E Peek Lean)
    if (now >= brain.nextStanceCheckAt) {
      brain.nextStanceCheckAt = now + 550 + Math.random() * 400;
      const lowHealth = botPlayer.hp < botPlayer.maxHp * 0.42;
      if (now < brain.retreatUntil || now < brain.escapeUntil) {
        botPlayer.crouching = false;
        botPlayer.prone = false;
        botPlayer.lean = 0;
      } else if (visibleEnemy) {
        const distEnemy = Math.hypot(visibleEnemy.x - botPlayer.x, visibleEnemy.z - botPlayer.z);
        if (lowHealth && brain.archetype !== 'striker' && distEnemy > 11) {
          botPlayer.prone = true;
          botPlayer.crouching = false;
        } else if (distEnemy > 10 && (brain.archetype === 'marksman' || brain.role === 'anchor')) {
          botPlayer.crouching = true;
          botPlayer.prone = false;
        } else {
          botPlayer.crouching = false;
          botPlayer.prone = false;
        }
        botPlayer.lean = brain.strafeDir * 0.72;
      } else if (isAnchorHolding || isPostPlantGuarding || isWatchingMemory) {
        botPlayer.crouching = true;
        botPlayer.prone = false;
        botPlayer.lean = brain.strafeDir * 0.65;
      } else {
        botPlayer.crouching = false;
        botPlayer.prone = false;
        botPlayer.lean = 0;
      }
    }

    let moveX = 0;
    let moveZ = 0;
    let desiredYaw = botPlayer.yaw;
    let turnRate = 5.8;

    // Deliberate, methodical Siege bot clearing speeds (post-plant retake, Prep reinforcement & late-round push urgency)
    const isRetakingDefender = this.mode === 'tactical' && !isAttacker && Boolean(this.plantedSiteId);
    const isDesignatedRetaker = isRetakingDefender && isDesignatedDefuser;
    const isPrepReinforcing =
      isPrep && !isAttacker && this.defenderReinforcementPool > botMinPoolReserve;
    const urgencyMult = isDesignatedRetaker
      ? 1.28
      : isRetakingDefender || isAttackerAntiDefuseCollapse
        ? 1.22
        : isPrepReinforcing
          ? 1.22
          : isUrgentAttackPush
            ? 1.15
            : 1.0;
    const baseBotSpeed =
      (brain.archetype === 'striker' ? 3.6 : brain.archetype === 'marksman' ? 3.05 : 2.85) *
      urgencyMult;
    const stanceMult = botPlayer.prone ? PRONE_SPEED_MULTIPLIER : botPlayer.crouching ? 0.62 : 1;
    const speed =
      baseBotSpeed *
      OPERATORS[botPlayer.operatorId].speedMultiplier *
      stanceMult *
      (botPlayer.slowedUntil > now ? 0.55 : 1);

    const isDefuserCarrier =
      this.mode === 'tactical' &&
      !this.plantedSiteId &&
      isAttacker &&
      this.defuserCarrierId === botPlayer.id;
    const visibleEnemyDist = visibleEnemy
      ? Math.hypot(visibleEnemy.x - botPlayer.x, visibleEnemy.z - botPlayer.z)
      : Infinity;
    const carrierPushToSite =
      isDefuserCarrier &&
      (distGoal < 12.5 || actionElapsedMs >= 8000 || !this.isOutsideBuilding(map, botPlayer.x, botPlayer.z)) &&
      (visibleEnemyDist > (hasCoveringAlly ? 4.8 : 6.8) || Boolean(visibleEnemy?.downed));
    const retakerSprintToPlant =
      isDesignatedDefuser &&
      Boolean(this.plantPos) &&
      (visibleEnemyDist > 4.5 || Boolean(visibleEnemy?.downed));
    const urgentRetakeWindow =
      isDesignatedDefuser && Boolean(this.plantedSiteId) && this.detonateAt - now < 15000;

    if (now < brain.escapeUntil) {
      moveX = brain.escapeDirX;
      moveZ = brain.escapeDirZ;
      desiredYaw = Math.atan2(-moveX, -moveZ);
      botPlayer.prone = false;
    } else if (now < brain.retreatUntil && !urgentRetakeWindow) {
      // Tactical cover retreat: move rapidly into chosen cover vector while keeping eyes on threat
      moveX = brain.coverDirX;
      moveZ = brain.coverDirZ;
      const threatX = visibleEnemy ? visibleEnemy.x : brain.lastKnownEnemyX;
      const threatZ = visibleEnemy ? visibleEnemy.z : brain.lastKnownEnemyZ;
      desiredYaw = Math.atan2(-(threatX - botPlayer.x), -(threatZ - botPlayer.z));
      turnRate = 9.0;
    } else if (visibleEnemy && isAction && !carrierPushToSite && !retakerSprintToPlant) {
      const toEnemyX = visibleEnemy.x - botPlayer.x;
      const toEnemyZ = visibleEnemy.z - botPlayer.z;
      const dist = Math.hypot(toEnemyX, toEnemyZ) || 1;
      desiredYaw = Math.atan2(-toEnemyX, -toEnemyZ);
      turnRate = 9.2;

      const idealMin = brain.archetype === 'marksman' ? 14 : brain.archetype === 'bastion' ? 5.5 : 7.5;
      const idealMax = brain.archetype === 'marksman' ? 24 : brain.archetype === 'bastion' ? 11.5 : 14.5;

      const fwdX = toEnemyX / dist;
      const fwdZ = toEnemyZ / dist;
      const rightX = -fwdZ;
      const rightZ = fwdX;

      if ((isRetakingDefender || isAttackerAntiDefuseCollapse) && this.plantPos) {
        // Post-plant retaking defenders & anti-defuse collapsing attackers never backpedal away from plantPos
        const toPlantX = this.plantPos[0] - botPlayer.x;
        const toPlantZ = this.plantPos[2] - botPlayer.z;
        const plantDist = Math.hypot(toPlantX, toPlantZ) || 1;
        if (dist < 4.5 && !visibleEnemy.downed && !isAttackerAntiDefuseCollapse) {
          moveX -= fwdX * 0.45;
          moveZ -= fwdZ * 0.45;
        } else {
          moveX += (toPlantX / plantDist) * 0.92;
          moveZ += (toPlantZ / plantDist) * 0.92;
        }
      } else if (
        isUrgentAttackPush &&
        (dist > 7.5 || (this.isOutsideBuilding(map, botPlayer.x, botPlayer.z) && dist > 5.5))
      ) {
        // Late-round attacker execute: push decisively toward execute site instead of stalling in exterior cover
        const toGoalX = brain.goalX - botPlayer.x;
        const toGoalZ = brain.goalZ - botPlayer.z;
        const gDist = Math.hypot(toGoalX, toGoalZ) || 1;
        moveX += (toGoalX / gDist) * 0.9;
        moveZ += (toGoalZ / gDist) * 0.9;
      } else if (dist > idealMax && !isAnchorHolding) {
        moveX += fwdX * 0.85;
        moveZ += fwdZ * 0.85;
      } else if (dist < idealMin) {
        moveX -= fwdX * 0.65;
        moveZ -= fwdZ * 0.65;
      }

      // Smart strafe: check lateral clearance before stepping into walls
      const strafeX = rightX * brain.strafeDir;
      const strafeZ = rightZ * brain.strafeDir;
      const sideClear = raycastArenaWalls(
        botPlayer.x,
        botPlayer.y + 0.9,
        botPlayer.z,
        strafeX,
        0,
        strafeZ,
        2.1,
        map.boxes,
        this.brokenIds
      );
      if (sideClear < 1.25) {
        brain.strafeDir *= -1;
      } else {
        moveX += strafeX * 0.7;
        moveZ += strafeZ * 0.7;
      }
    } else if (isWatchingMemory) {
      // Hold the corner aimed directly at where the enemy just ducked behind cover
      desiredYaw = Math.atan2(-(brain.lastKnownEnemyX - botPlayer.x), -(brain.lastKnownEnemyZ - botPlayer.z));
      turnRate = 7.5;
    } else if (isAnchorHolding || isPostPlantGuarding) {
      // Disciplined anchor or post-plant guard: stay posted in cover watching entry lane / planted defuser
      if (now < brain.alertUntil) {
        desiredYaw = Math.atan2(-(brain.lastKnownEnemyX - botPlayer.x), -(brain.lastKnownEnemyZ - botPlayer.z));
      } else {
        desiredYaw = brain.holdYaw;
      }
      turnRate = 6.2;
    } else {
      const canHardBreach =
        (botPlayer.operatorId === 'cinder' && botPlayer.gadgetCharges > 0) ||
        (botPlayer.secondaryGadget === 'hard_breach_charge' && botPlayer.breachCharges > 0);
      const distWp = Math.hypot(botPlayer.x - brain.waypointX, botPlayer.z - brain.waypointZ);
      if (now >= brain.repathAt || distWp < 1.2) {
        brain.repathAt = now + 260;
        const nextHop = getMapNavStep(
          map,
          botPlayer.x,
          botPlayer.y,
          botPlayer.z,
          brain.goalX,
          brain.goalY,
          brain.goalZ,
          this.brokenIds,
          this.mode === 'tactical' && !canHardBreach ? this.getReinforcedIds() : undefined
        );
        brain.waypointX = nextHop.x;
        brain.waypointY = nextHop.y;
        brain.waypointZ = nextHop.z;
      }

      const toGoalX = brain.waypointX - botPlayer.x;
      const toGoalZ = brain.waypointZ - botPlayer.z;
      const dist = Math.hypot(toGoalX, toGoalZ);
      if (dist > 0.65) {
        moveX = toGoalX / dist;
        moveZ = toGoalZ / dist;

        // If alerted to a nearby enemy while advancing, keep crosshair pre-aimed at threat!
        if (
          isAction &&
          now < brain.alertUntil &&
          Math.hypot(brain.lastKnownEnemyX - botPlayer.x, brain.lastKnownEnemyZ - botPlayer.z) < 16
        ) {
          desiredYaw = Math.atan2(-(brain.lastKnownEnemyX - botPlayer.x), -(brain.lastKnownEnemyZ - botPlayer.z));
          turnRate = 7.0;
        } else {
          desiredYaw = Math.atan2(-moveX, -moveZ);
        }

        // Check if destructible glass/soft wall or solid corner sits right in front of the bot (or toward goal)
        const frontHit = raycastArenaWallsWithHit(
          botPlayer.x,
          botPlayer.y + 0.85,
          botPlayer.z,
          moveX,
          0,
          moveZ,
          3.8,
          map.boxes,
          this.brokenIds
        );

        let breachHit = frontHit;
        let breachDirX = moveX;
        let breachDirZ = moveZ;
        const gDx = brain.goalX - botPlayer.x;
        const gDz = brain.goalZ - botPlayer.z;
        const gLen = Math.hypot(gDx, gDz);
        const gDirX = gLen > 0.5 ? gDx / gLen : moveX;
        const gDirZ = gLen > 0.5 ? gDz / gLen : moveZ;
        if (
          isAction &&
          isAttacker &&
          frontHit.hitBox?.kind !== 'soft_wall' &&
          frontHit.hitBox?.kind !== 'barricade' &&
          frontHit.hitBox?.kind !== 'glass' &&
          gLen > 0.5
        ) {
          const goalHit = raycastArenaWallsWithHit(
            botPlayer.x,
            botPlayer.y + 0.85,
            botPlayer.z,
            gDirX,
            0,
            gDirZ,
            3.8,
            map.boxes,
            this.brokenIds
          );
          if (goalHit.hitBox?.kind === 'soft_wall' || goalHit.hitBox?.kind === 'barricade') {
            breachHit = goalHit;
            breachDirX = gDirX;
            breachDirZ = gDirZ;
          }
        }

        const isBreachGadgetOp =
          botPlayer.operatorId === 'cinder' ||
          botPlayer.operatorId === 'torrent' ||
          botPlayer.operatorId === 'glint';

        // Proactive Soft/Reinforced Breaching: if an attacker with breach utility is within 3.8m of an intact soft_wall
        // along moveDir/goalDir or closer to the active objective site than the bot, breach it immediately!
        if (
          isAction &&
          isAttacker &&
          breachHit.hitBox?.kind !== 'soft_wall' &&
          breachHit.hitBox?.kind !== 'barricade' &&
          breachHit.hitBox?.kind !== 'glass' &&
          ((botPlayer.breachCharges > 0 && now >= brain.nextBreachAt) ||
            (isBreachGadgetOp && botPlayer.gadgetCharges > 0 && now >= botPlayer.gadgetCooldownUntil))
        ) {
          const activeSites = this.getActiveObjectiveSites();
          const bb = this.teamBlackboards[botPlayer.team];
          const targetSite = activeSites[bb.executeSiteIdx % Math.max(1, activeSites.length)] ?? activeSites[0];
          const botSiteDist = targetSite
            ? Math.hypot(botPlayer.x - targetSite.x, botPlayer.z - targetSite.z)
            : Infinity;
          let bestWallDist = 3.85;
          for (const box of map.boxes) {
            if (box.kind !== 'soft_wall') continue;
            if (this.brokenIds.has(box.id)) continue;
            if (botPlayer.y < box.minY - 0.8 || botPlayer.y > box.maxY - 0.5) continue;
            const st = this.destructibles.get(box.id);
            if (st?.broken) continue;
            if (st?.reinforced && !canHardBreach) continue;
            const clampX = Math.max(box.minX, Math.min(box.maxX, botPlayer.x));
            const clampZ = Math.max(box.minZ, Math.min(box.maxZ, botPlayer.z));
            const dEdge = Math.hypot(clampX - botPlayer.x, clampZ - botPlayer.z);
            if (dEdge > bestWallDist) continue;
            const bx = (box.minX + box.maxX) / 2;
            const bz = (box.minZ + box.maxZ) / 2;
            const wDx = bx - botPlayer.x;
            const wDz = bz - botPlayer.z;
            const wLen = Math.hypot(wDx, wDz) || 1;
            const wDirX = wDx / wLen;
            const wDirZ = wDz / wLen;
            const alongMoveOrGoal =
              wDirX * moveX + wDirZ * moveZ > 0.15 || wDirX * gDirX + wDirZ * gDirZ > 0.15;
            const closerToSite =
              targetSite !== undefined &&
              Math.hypot(bx - targetSite.x, bz - targetSite.z) < botSiteDist + 1.2;
            if (!alongMoveOrGoal && !closerToSite) continue;
            const wallRay = raycastArenaWallsWithHit(
              botPlayer.x,
              botPlayer.y + 0.85,
              botPlayer.z,
              wDirX,
              0,
              wDirZ,
              4.2,
              map.boxes,
              this.brokenIds
            );
            if (wallRay.hitBox?.id === box.id) {
              bestWallDist = dEdge;
              breachHit = wallRay;
              breachDirX = wDirX;
              breachDirZ = wDirZ;
            }
          }
        }

        if (
          isAction &&
          breachHit.hitBox?.kind === 'barricade' &&
          breachHit.dist <= MELEE_RANGE + 0.35 &&
          now - botPlayer.lastMeleeAt >= MELEE_COOLDOWN_MS
        ) {
          desiredYaw = Math.atan2(-breachDirX, -breachDirZ);
          this.handleMelee(
            botPlayer,
            [botPlayer.x, botPlayer.y + PLAYER_EYE_HEIGHT, botPlayer.z],
            [breachDirX, 0, breachDirZ],
            now
          );
        } else if (isAction && (breachHit.hitBox?.kind === 'glass' || breachHit.hitBox?.kind === 'barricade') && botPlayer.reloadingUntil <= now) {
          desiredYaw = Math.atan2(-breachDirX, -breachDirZ);
          this.handleShoot(
            botPlayer,
            [botPlayer.x, botPlayer.y + PLAYER_EYE_HEIGHT, botPlayer.z],
            [breachDirX, 0, breachDirZ],
            botPlayer.weapon,
            now
          );
        } else if (
          isAction &&
          breachHit.hitBox?.kind === 'soft_wall' &&
          isBreachGadgetOp &&
          botPlayer.gadgetCharges > 0 &&
          now >= botPlayer.gadgetCooldownUntil &&
          (this.destructibles.get(breachHit.hitBox.id)?.reinforced || botPlayer.operatorId !== 'cinder' || botPlayer.breachCharges <= 0)
        ) {
          desiredYaw = Math.atan2(-breachDirX, -breachDirZ);
          this.handleGadget(
            botPlayer,
            [botPlayer.x, botPlayer.y + PLAYER_EYE_HEIGHT, botPlayer.z],
            [breachDirX, 0, breachDirZ],
            now
          );
          brain.escapeDirX = -breachDirX;
          brain.escapeDirZ = -breachDirZ;
          brain.escapeUntil = now + 1100;
        } else if (
          isAction &&
          breachHit.hitBox?.kind === 'soft_wall' &&
          botPlayer.breachCharges > 0 &&
          now >= brain.nextBreachAt &&
          (!this.destructibles.get(breachHit.hitBox.id)?.reinforced ||
            botPlayer.secondaryGadget === 'hard_breach_charge')
        ) {
          brain.nextBreachAt = now + 5500;
          desiredYaw = Math.atan2(-breachDirX, -breachDirZ);
          this.handleBreachCharge(
            botPlayer,
            [botPlayer.x, botPlayer.y + PLAYER_EYE_HEIGHT, botPlayer.z],
            [breachDirX, 0, breachDirZ],
            now
          );
          // Step back safely from our own breach charge blast!
          brain.escapeDirX = -breachDirX;
          brain.escapeDirZ = -breachDirZ;
          brain.escapeUntil = now + 1100;
        } else if (isAction && breachHit.hitBox?.kind === 'soft_wall' && botPlayer.reloadingUntil <= now) {
          desiredYaw = Math.atan2(-breachDirX, -breachDirZ);
          this.handleShoot(
            botPlayer,
            [botPlayer.x, botPlayer.y + PLAYER_EYE_HEIGHT, botPlayer.z],
            [breachDirX, 0, breachDirZ],
            botPlayer.weapon,
            now
          );
        } else if (frontHit.dist < 1.35 && frontHit.hitBox && frontHit.hitBox.kind !== 'glass' && frontHit.hitBox.kind !== 'soft_wall') {
          // Proactive local obstacle avoidance around door jambs, desks, and pillars
          const openDir = findOpenSteeringDirection(
            botPlayer.x,
            botPlayer.y,
            botPlayer.z,
            moveX,
            moveZ,
            map.boxes,
            this.brokenIds,
            3.2
          );
          moveX = moveX * 0.25 + openDir.x * 0.75;
          moveZ = moveZ * 0.25 + openDir.z * 0.75;
        }
      }
    }

    // Soft teammate separation so squads spread cleanly instead of stacking on each other
    if (moveLenCheck(moveX, moveZ)) {
      let sepX = 0;
      let sepZ = 0;
      for (const ally of this.players.values()) {
        if (ally.id === botPlayer.id || ally.team !== botPlayer.team || ally.eliminated || ally.deadUntil > now) {
          continue;
        }
        if (Math.abs(ally.y - botPlayer.y) > 1.2) continue;
        const dx = botPlayer.x - ally.x;
        const dz = botPlayer.z - ally.z;
        const dSq = dx * dx + dz * dz;
        if (dSq > 1e-4 && dSq < 1.85 * 1.85) {
          const d = Math.sqrt(dSq);
          const push = (1.85 - d) / 1.85;
          sepX += (dx / d) * push;
          sepZ += (dz / d) * push;
        }
      }
      moveX += sepX * 0.65;
      moveZ += sepZ * 0.65;
    }

    // Smooth yaw tracking
    botPlayer.yaw = turnTowardYaw(botPlayer.yaw, desiredYaw, turnRate * Math.max(dt, 0.016));

    const moveLen = Math.hypot(moveX, moveZ);
    if (moveLen > 0.01) {
      botPlayer.vx = (moveX / moveLen) * speed;
      botPlayer.vz = (moveZ / moveLen) * speed;
      const nextX = botPlayer.x + botPlayer.vx * dt;
      const nextZ = botPlayer.z + botPlayer.vz * dt;
      const stanceH = getHitboxHeightForStance(botPlayer.crouching, botPlayer.prone);
      const resolved = resolveHorizontalCollision(
        nextX,
        botPlayer.y,
        nextZ,
        undefined,
        map.boxes,
        this.brokenIds,
        stanceH,
        this.mode === 'tactical' ? this.getDestructibleHolesMap() : undefined
      );
      let clampedX = resolved.x;
      let clampedZ = resolved.z;
      if (isPrep) {
        const staged = clampToPrepStagingPosition(
          clampedX,
          clampedZ,
          botPlayer.team,
          this.attackingTeam,
          map
        );
        clampedX = staged.x;
        clampedZ = staged.z;
      }
      const actualMoved = Math.hypot(clampedX - botPlayer.x, clampedZ - botPlayer.z);
      if (actualMoved < speed * dt * 0.24) {
        brain.stuckTicks += 1;
        brain.strafeDir *= -1;
        if (brain.stuckTicks >= 3) {
          brain.stuckTicks = 0;
          brain.repathAt = 0;
          const openDir = findOpenSteeringDirection(
            botPlayer.x,
            botPlayer.y,
            botPlayer.z,
            moveX / moveLen,
            moveZ / moveLen,
            map.boxes,
            this.brokenIds,
            3.8
          );
          brain.escapeDirX = openDir.x;
          brain.escapeDirZ = openDir.z;
          brain.escapeUntil = now + 750;
          botPlayer.crouching = false;
          botPlayer.prone = false;
        }
      } else {
        brain.stuckTicks = 0;
      }
      botPlayer.x = clampedX;
      botPlayer.z = clampedZ;

      // 0.6s net progress stuck-detector: break out of corner/door-jamb oscillation cleanly
      if (now - brain.lastProgressAt >= 600) {
        const netProgress = Math.hypot(botPlayer.x - brain.lastProgressX, botPlayer.z - brain.lastProgressZ);
        brain.lastProgressAt = now;
        brain.lastProgressX = botPlayer.x;
        brain.lastProgressZ = botPlayer.z;
        if (netProgress < 0.25 && !isAnchorHolding) {
          brain.consecutiveStucks += 1;
          brain.strafeDir *= -1;
          const normX = moveX / moveLen;
          const normZ = moveZ / moveLen;
          const perpX = -normZ * brain.strafeDir;
          const perpZ = normX * brain.strafeDir;
          const openDir = findOpenSteeringDirection(
            botPlayer.x,
            botPlayer.y,
            botPlayer.z,
            perpX,
            perpZ,
            map.boxes,
            this.brokenIds,
            4.0
          );
          brain.escapeDirX = openDir.x;
          brain.escapeDirZ = openDir.z;
          brain.escapeUntil = now + 750;
          botPlayer.crouching = false;
          botPlayer.prone = false;
          if (brain.consecutiveStucks >= 2 && map.navNodes.length > 0) {
            // Pick an alternate adjacent navNode on the same floor to escape repeated snag
            let nearestNode = map.navNodes[0];
            let nearestDist = Infinity;
            for (const n of map.navNodes) {
              if (Math.abs(n.y - botPlayer.y) > 1.5) continue;
              const nd = Math.hypot(n.x - botPlayer.x, n.z - botPlayer.z);
              if (nd < nearestDist) {
                nearestDist = nd;
                nearestNode = n;
              }
            }
            if (nearestNode && nearestNode.neighbors.length > 0) {
              const altId =
                nearestNode.neighbors[
                  (botPlayer.spawnIndex + brain.consecutiveStucks) % nearestNode.neighbors.length
                ];
              const altNode = map.navNodes.find((n) => n.id === altId);
              if (altNode) {
                brain.waypointX = altNode.x;
                brain.waypointY = altNode.y;
                brain.waypointZ = altNode.z;
                brain.repathAt = now + 900;
              }
            }
          }
        } else {
          brain.consecutiveStucks = 0;
        }
      }
    } else {
      botPlayer.vx = 0;
      botPlayer.vz = 0;
    }
    botPlayer.y = groundHeightAt(botPlayer.x, botPlayer.z, botPlayer.y, map.boxes, map.ramps, this.brokenIds);

    // Firing logic: deliberate Siege bursts, fair crowd token cap, and proactive enemy gadget clearing!
    if (
      isAction &&
      visibleEnemy &&
      now >= brain.aimReadyAt &&
      now >= brain.burstPauseUntil &&
      visibleEnemy.invulnUntil <= now &&
      botPlayer.reloadingUntil <= now
    ) {
      const botFireCadence =
        weaponSpec.fireIntervalMs *
        (brain.archetype === 'striker' ? 1.95 : brain.archetype === 'marksman' ? 1.85 : 1.9);

      if (brain.archetype === 'marksman') {
        if (botPlayer.windupUntil === 0 && now - botPlayer.lastFireAt > botFireCadence) {
          if (this.botAttacksInWindow < 3) {
            botPlayer.windupUntil = now + 520;
            brain.pendingTargetId = visibleEnemy.id;
            this.botAttacksInWindow += 1;
          }
        } else if (botPlayer.windupUntil > 0 && now >= botPlayer.windupUntil) {
          botPlayer.windupUntil = 0;
          const target =
            (brain.pendingTargetId && this.players.get(brain.pendingTargetId)) || visibleEnemy;
          this.fireBotAt(botPlayer, target, now);
        }
      } else if (now - botPlayer.lastFireAt > botFireCadence && this.botAttacksInWindow < 3) {
        this.botAttacksInWindow += 1;
        this.fireBotAt(botPlayer, visibleEnemy, now);
        if (botPlayer.weapon === 'pulse') {
          brain.burstRemaining = brain.burstRemaining > 0 ? brain.burstRemaining - 1 : 2 + (botPlayer.spawnIndex % 2);
          if (brain.burstRemaining <= 0) {
            brain.burstPauseUntil = now + 380 + Math.random() * 220;
          }
        }
      }
    } else if (
      isAction &&
      !visibleEnemy &&
      botPlayer.reloadingUntil <= now &&
      now - botPlayer.lastFireAt > weaponSpec.fireIntervalMs * 2.4 &&
      this.botAttacksInWindow < 3
    ) {
      // Tactical utility clearing: shoot enemy jammers, coils, pylons, or barricades blocking the team!
      botPlayer.windupUntil = 0;
      const eyeY = botPlayer.y + getEyeHeightForStance(botPlayer.crouching, botPlayer.prone);
      for (const g of this.gadgets) {
        if (g.team === botPlayer.team || g.hp <= 0 || g.expiresAt <= now) continue;
        if (g.kind === 'smoke_cloud' || g.kind === 'vest_crate') continue;
        const d = Math.hypot(g.x - botPlayer.x, g.z - botPlayer.z);
        if (
          d < 13 &&
          Math.abs(g.y - botPlayer.y) < 2.2 &&
          hasLineOfSight(botPlayer.x, eyeY, botPlayer.z, g.x, g.y + 0.45, g.z, map.boxes, this.brokenIds)
        ) {
          const dx = g.x - botPlayer.x;
          const dy = g.y + 0.4 - eyeY;
          const dz = g.z - botPlayer.z;
          const len = Math.hypot(dx, dy, dz) || 1;
          botPlayer.yaw = Math.atan2(-dx, -dz);
          this.botAttacksInWindow += 1;
          this.handleShoot(botPlayer, [botPlayer.x, eyeY, botPlayer.z], [dx / len, dy / len, dz / len], botPlayer.weapon, now, true);
          break;
        }
      }
    } else {
      botPlayer.windupUntil = 0;
    }
  }

  private fireBotAt(botPlayer: InternalPlayer, target: InternalPlayer, now: number): void {
    const ox = botPlayer.x;
    const oy = botPlayer.y + getEyeHeightForStance(botPlayer.crouching, botPlayer.prone);
    const oz = botPlayer.z;
    const aimH = target.prone ? 0.36 : target.crouching ? 0.86 : 1.24;

    const toTx = target.x - ox;
    const toTz = target.z - oz;
    const rawDist = Math.hypot(toTx, toTz);

    // Friendly-fire line-of-fire check: never fire through a standing teammate on the same floor
    if (rawDist > 0.2) {
      const dirX = toTx / rawDist;
      const dirZ = toTz / rawDist;
      const ffSafetyRadius = botPlayer.weapon === 'scatter' ? 1.65 : 1.15;
      for (const ally of this.players.values()) {
        if (ally.id === botPlayer.id || ally.team !== botPlayer.team) continue;
        if (ally.eliminated || ally.downed || ally.deadUntil > now) continue;
        if (Math.abs(ally.y - botPlayer.y) > 1.35) continue;
        const ax = ally.x - ox;
        const az = ally.z - oz;
        const along = ax * dirX + az * dirZ;
        if (along > 0.2 && along < rawDist - 0.15) {
          const perp = Math.abs(ax * -dirZ + az * dirX);
          if (perp < ffSafetyRadius) {
            if (botPlayer.bot) {
              botPlayer.bot.strafeDir *= -1;
            }
            return;
          }
        }
      }
    }
    // Fair tactical dispersion: deadly if you stand in the open, survivable when peeking/leaning!
    const leadSec = Math.min(0.11, rawDist * 0.003);
    const stanceAccuracy = botPlayer.crouching || botPlayer.prone ? 0.78 : 1.0;
    const roleAccuracy = botPlayer.archetype === 'marksman' ? 0.76 : botPlayer.archetype === 'bastion' ? 0.96 : 0.88;
    const angularSpread = 0.036 * stanceAccuracy * roleAccuracy;
    const lateralErr = Math.max(0.18, rawDist * angularSpread);
    const vertErr = Math.max(0.12, rawDist * angularSpread * 0.58);

    const tx = target.x + target.vx * leadSec + (Math.random() - 0.5) * lateralErr * 2;
    const ty = target.y + aimH + (Math.random() - 0.5) * vertErr * 2;
    const tz = target.z + target.vz * leadSec + (Math.random() - 0.5) * lateralErr * 2;
    const dx = tx - ox;
    const dy = ty - oy;
    const dz = tz - oz;
    const len = Math.hypot(dx, dy, dz) || 1;
    this.handleShoot(botPlayer, [ox, oy, oz], [dx / len, dy / len, dz / len], botPlayer.weapon, now, false);
  }

  private getDestructiblesSnapshot(): DestructibleState[] {
    if (!this.destructiblesSnapshotCache) {
      const out: DestructibleState[] = [];
      for (const d of this.destructibles.values()) {
        const item: DestructibleState = {
          id: d.id,
          kind: d.kind,
          hp: d.hp,
          maxHp: d.maxHp,
          broken: d.broken,
          reinforced: Boolean(d.reinforced),
        };
        if (d.holes && d.holes.length > 0) {
          item.holes = d.holes.map((h) => ({ ...h }));
        }
        if (d.meleeHits && d.meleeHits > 0) {
          item.meleeHits = d.meleeHits;
        }
        out.push(item);
      }
      this.destructiblesSnapshotCache = out;
    }
    return this.destructiblesSnapshotCache;
  }

  private getLobbyStaticSnapshot() {
    if (!this.lobbyStaticCache) {
      const votes: MapVoteTally[] = MAP_LIST.map((m) => {
        const voters: string[] = [];
        for (const [bName, mId] of this.botVotes.entries()) {
          if (mId === m.id) voters.push(bName);
        }
        for (const [hId, mId] of this.humanVotes.entries()) {
          if (mId === m.id) {
            const hp = this.players.get(hId);
            voters.unshift(hp ? hp.name : 'You');
          }
        }
        return {
          mapId: m.id,
          votes: voters.length,
          voterNames: voters,
        };
      });

      const firstHumanVote = this.humanVotes.values().next().value ?? null;
      const firstHumanBan = this.humanBanVotes.values().next().value ?? null;

      const banVotes: { attacker: Record<string, number>; defender: Record<string, number> } = {
        attacker: {},
        defender: {},
      };
      const addBanTally = (opId: OperatorId) => {
        const bucket = OPERATORS[opId].role === 'attacker' ? banVotes.attacker : banVotes.defender;
        bucket[opId] = (bucket[opId] ?? 0) + 1;
      };
      for (const opId of this.botBanVotes.values()) addBanTally(opId);
      for (const opId of this.humanBanVotes.values()) addBanTally(opId);

      const map = this.getMap();
      const siteVotes: SiteVoteTally[] = map.sitePairs.map((pair) => {
        let count = 0;
        for (const pairId of this.siteVotes.values()) {
          if (pairId === pair.id) count += 1;
        }
        return {
          pairId: pair.id,
          label: pair.label,
          floorLabel: pair.floorLabel,
          votes: count,
          locked: this.lockedSitePairIds.has(pair.id),
        };
      });

      this.lobbyStaticCache = {
        votes,
        humanVoteMapId: firstHumanVote,
        bannedOperators: Array.from(this.bannedOperators),
        banVotes,
        humanBanVote: firstHumanBan,
        siteVotes,
        selectedSitePairId: this.activeSitePairId,
        winningMapId: this.lobbyStage === 'map_vote' ? this.computeWinningMap() : this.mapId,
      };
    }
    return this.lobbyStaticCache;
  }

  public buildSnapshot(now = Date.now()): MatchSnapshot {
    const isTactical = this.mode === 'tactical';
    const timeRemainingSec =
      this.phase === 'active'
        ? Math.max(0, Math.ceil(((isTactical ? this.phaseEndsAt : this.matchEndsAt) - now) / 1000))
        : 0;

    const players: PlayerState[] = [];
    let connectedHumans = 0;
    let connectedHumansCobalt = 0;
    let connectedHumansCrimson = 0;
    const defenderRunoutIds: string[] = [];

    for (const p of this.players.values()) {
      if (!p.isBot && !p.disconnected) {
        connectedHumans += 1;
        if (p.team === 'cobalt') connectedHumansCobalt += 1;
        else connectedHumansCrimson += 1;
      }
      if (isTactical && p.outsideDetected && !p.eliminated && p.deadUntil <= now) {
        defenderRunoutIds.push(p.id);
      }

      const ps: PlayerState = {
        id: p.id,
        name: p.name,
        team: p.team,
        isBot: p.isBot,
        archetype: p.archetype,
        operatorId: p.operatorId,
        x: round2(p.x),
        y: round2(p.y),
        z: round2(p.z),
        yaw: round3(p.yaw),
        pitch: round3(p.pitch),
        vx: round2(p.vx),
        vz: round2(p.vz),
        crouching: p.crouching,
        prone: p.prone,
        lean: round3(p.lean),
        rappelling: p.rappelling,
        rappelAnchorId: p.rappelAnchorId,
        selectedSpawnId: p.selectedSpawnId,
        hp: p.hp,
        maxHp: p.maxHp,
        shield: p.shield,
        maxShield: p.maxShield,
        weapon: p.weapon,
        energy: p.energy,
        reloadingUntil: p.reloadingUntil,
        invulnUntil: p.invulnUntil,
        deadUntil: p.deadUntil,
        eliminated: p.eliminated,
        kills: p.kills,
        deaths: p.deaths,
        score: p.score,
        overchargeUntil: p.overchargeUntil,
        windupUntil: p.windupUntil,
        gadgetCharges: p.gadgetCharges,
        maxGadgetCharges: p.maxGadgetCharges,
        gadgetCooldownUntil: p.gadgetCooldownUntil,
        breachCharges: p.breachCharges,
        maxBreachCharges: p.maxBreachCharges,
        breachCooldownUntil: p.breachCooldownUntil,
        shieldActiveUntil: p.shieldActiveUntil,
        shieldDurability: p.shieldDurability,
        cloakUntil: p.cloakUntil,
        revealedUntil: p.revealedUntil,
        jammedUntil: p.jammedUntil,
        slowedUntil: p.slowedUntil,
        vestArmor: p.vestArmor,
        resilienceUntil: p.resilienceUntil,
        reinforcements: p.reinforcements,
        downed: p.downed,
        downedUntil: p.downedUntil,
        secondaryGadget: p.secondaryGadget,
      };
      if (p.rappelInverted) ps.rappelInverted = true;
      if (p.disconnected) ps.disconnected = true;
      if (p.plants > 0) ps.plants = p.plants;
      if (p.defuses > 0) ps.defuses = p.defuses;
      if (p.outsideDetected) ps.outsideDetected = true;
      if (p.reverseFriendlyFire) ps.reverseFriendlyFire = true;
      if (p.stanching) ps.stanching = true;
      if (p.flashedUntil > now) ps.flashedUntil = p.flashedUntil;
      if (isTactical) {
        ps.attachments = p.attachments;
        if (p.energy > TACTICAL_WEAPON_PROFILES[p.weapon].magSize) {
          ps.chambered = true;
        }
        ps.droneCharges = p.droneCharges;
        ps.placeableCameras = p.placeableCameras;
      }
      players.push(ps);
    }

    const gadgets: DeployedGadgetState[] = [];
    for (let i = 0; i < this.gadgets.length; i++) {
      const g = this.gadgets[i];
      if (g.expiresAt <= now || g.hp <= 0) continue;
      const item: DeployedGadgetState = {
        id: g.id,
        kind: g.kind,
        operatorId: g.operatorId,
        ownerId: g.ownerId,
        team: g.team,
        x: round2(g.x),
        y: round2(g.y),
        z: round2(g.z),
        yaw: round3(g.yaw),
        radius: g.radius,
        hp: g.hp,
        maxHp: g.maxHp,
        chargesLeft: g.chargesLeft,
        armAt: g.armAt,
        expiresAt: g.expiresAt,
      };
      if (g.attachedBoxId !== undefined) item.attachedBoxId = g.attachedBoxId;
      gadgets.push(item);
    }

    const lobbyStatic = this.getLobbyStaticSnapshot();

    let tactical: TacticalStateSnapshot | undefined;
    if (isTactical) {
      let channelState: TacticalStateSnapshot['channelState'] = null;
      if (this.activeChannel) {
        const chDur = this.getChannelDurationMs(this.activeChannel.action);
        channelState = {
          action: this.activeChannel.action,
          playerId: this.activeChannel.playerId,
          siteId: this.activeChannel.siteId,
          progress: Math.max(0, Math.min(1, (now - this.activeChannel.startedAt) / chDur)),
        };
      }

      const activeSites = this.getActiveObjectiveSites();
      let secureZone: TacticalStateSnapshot['secureZone'] = null;
      if (this.rules.objectiveMode === 'secure_zone' && activeSites[0]) {
        const z = activeSites[0];
        secureZone = {
          siteId: z.id,
          x: z.x,
          y: z.y,
          z: z.z,
          radius: z.radius,
          progress: round1(this.secureProgress),
          contested: this.secureContested,
          securingTeam: this.secureSecuringTeam,
        };
      }

      let surrenderVotes: TacticalStateSnapshot['surrenderVotes'] = null;
      if (this.surrenderVoters.size > 0) {
        for (const [team, voters] of this.surrenderVoters.entries()) {
          if (voters.size > 0) {
            const teamHumans = team === 'cobalt' ? connectedHumansCobalt : connectedHumansCrimson;
            surrenderVotes = {
              team,
              yes: voters.size,
              needed: Math.max(1, teamHumans),
              voterIds: Array.from(voters),
            };
            break;
          }
        }
      }

      tactical = {
        roundNumber: this.roundNumber,
        targetRounds: TACTICAL_TARGET_ROUNDS,
        winTargetRounds: this.winTargetRounds,
        overtime: this.overtime,
        roundScores: { ...this.roundScores },
        attackingTeam: this.attackingTeam,
        defendingTeam: this.defendingTeam,
        roundPhase: this.roundPhase,
        phaseTimeRemainingSec: Math.max(0, Math.ceil((this.phaseEndsAt - now) / 1000)),
        activeSitePairId: this.activeSitePairId,
        activeSites: activeSites.map((s) => ({ ...s })),
        objectivesDiscovered: this.objectivesDiscovered,
        defuserCarrierId: this.defuserCarrierId,
        droppedDefuserPos: this.droppedDefuserPos ? [...this.droppedDefuserPos] : null,
        repickLocked: this.roundPhase === 'prep' && this.phaseEndsAt - now <= 2000,
        plantedSiteId: this.plantedSiteId,
        plantPos: this.plantPos ? [...this.plantPos] : null,
        detonateRemainingSec:
          this.plantedSiteId && this.detonateAt > now
            ? Math.max(0, Math.ceil((this.detonateAt - now) / 1000))
            : 0,
        channelState,
        lastRoundOutcome: this.lastRoundOutcome ? { ...this.lastRoundOutcome } : null,
        roundHistory: this.roundHistory.map((r) => ({ ...r })),
        rematchVotes: {
          yes: this.rematchVoters.size,
          needed: Math.max(1, connectedHumans),
          voterIds: Array.from(this.rematchVoters),
        },
        defenderRunoutIds,
        defenderReinforcementPool: this.defenderReinforcementPool,
        drones: this.drones.map((d) => ({ ...d })),
        cameras: this.cameras.map((c) => ({ ...c, activeViewerIds: [...c.activeViewerIds] })),
        identifiedEnemyIds: Array.from(this.identifiedByTeam[this.attackingTeam]),
        sonarPulses: this.sonarPulses.length > 0 ? this.sonarPulses.filter((s) => s.expiresAt > now) : [],
        pings: this.tacticalPings.length > 0 ? this.tacticalPings.filter((p) => p.expiresAt > now) : [],
        objectiveMode: this.rules.objectiveMode,
        playlist: this.rules.playlist,
        secureZone,
        hostage: this.hostageState ? { ...this.hostageState } : null,
        surrenderVotes,
      };
    }

    return {
      mode: this.mode,
      mapId: this.mapId,
      phase: this.phase,
      matchId: this.matchId,
      timeRemainingSec,
      targetScore: isTactical ? this.winTargetRounds : TARGET_SCORE,
      teamScores: isTactical ? { ...this.roundScores } : { ...this.teamScores },
      players,
      pickups: this.pickups.map((p) => ({ ...p })),
      gadgets,
      destructibles: this.getDestructiblesSnapshot(),
      lobby: {
        stage: this.lobbyStage,
        stageTimeRemainingSec:
          this.lobbyStage === 'live'
            ? 0
            : Math.max(0, Math.ceil((this.lobbyStageEndsAt - now) / 1000)),
        winningMapId: lobbyStatic.winningMapId,
        votes: lobbyStatic.votes,
        humanVoteMapId: lobbyStatic.humanVoteMapId,
        bannedOperators: lobbyStatic.bannedOperators,
        banVotes: lobbyStatic.banVotes,
        humanBanVote: lobbyStatic.humanBanVote,
        siteVotes: lobbyStatic.siteVotes,
        selectedSitePairId: lobbyStatic.selectedSitePairId,
      },
      tactical,
      winner: this.winner,
      roomCode: this.roomMeta.roomCode,
      isPrivate: this.roomMeta.isPrivate,
      hostPlayerId: this.roomMeta.hostPlayerId,
      roomLocked: this.roomMeta.roomLocked,
      rules: isTactical ? this.getCustomRules() : undefined,
    };
  }

  private getOrBuildTickBaseSnapshot(now: number): MatchSnapshot {
    if (
      this.cachedBaseSnapshot &&
      this.cachedTickNow === now &&
      this.cachedTickVersion === this.stateVersion
    ) {
      return this.cachedBaseSnapshot;
    }
    const base = this.buildSnapshot(now);
    this.cachedTickNow = now;
    this.cachedTickVersion = this.stateVersion;
    this.cachedBaseSnapshot = base;
    this.cachedTeamLosVisible = null;
    return base;
  }

  private getTeamLosVisibleEnemyIds(team: TeamId, now: number): Set<string> {
    if (
      this.cachedTeamLosVisible &&
      this.cachedTickNow === now &&
      this.cachedTickVersion === this.stateVersion
    ) {
      return this.cachedTeamLosVisible[team];
    }

    const livingCobalt: InternalPlayer[] = [];
    const livingCrimson: InternalPlayer[] = [];
    for (const p of this.players.values()) {
      if (p.eliminated || p.deadUntil > now) continue;
      if (p.team === 'cobalt') livingCobalt.push(p);
      else livingCrimson.push(p);
    }

    const computeVisibleFor = (allies: InternalPlayer[], enemies: InternalPlayer[]): Set<string> => {
      const visible = new Set<string>();
      for (let e = 0; e < enemies.length; e++) {
        const enemy = enemies[e];
        const targetEyeY = enemy.y + getEyeHeightForStance(enemy.crouching, enemy.prone) * 0.72;
        for (let a = 0; a < allies.length; a++) {
          const ally = allies[a];
          const allyEyeY = ally.y + getEyeHeightForStance(ally.crouching, ally.prone);
          if (this.hasLineOfSightWithSmoke(ally.x, allyEyeY, ally.z, enemy.x, targetEyeY, enemy.z)) {
            visible.add(enemy.id);
            break;
          }
        }
      }
      return visible;
    };

    const byTeam: Record<TeamId, Set<string>> = {
      cobalt: computeVisibleFor(livingCobalt, livingCrimson),
      crimson: computeVisibleFor(livingCrimson, livingCobalt),
    };
    if (this.cachedTickNow === now && this.cachedTickVersion === this.stateVersion) {
      this.cachedTeamLosVisible = byTeam;
    }
    return byTeam[team];
  }

  private filterSnapshotForPlayer(
    full: MatchSnapshot,
    viewerId: string,
    now: number
  ): MatchSnapshot {
    if (this.mode !== 'tactical' || this.phase === 'ended' || this.roundPhase === 'round_end') {
      return full;
    }
    const viewer = this.players.get(viewerId);
    if (!viewer || viewer.eliminated || viewer.deadUntil > now) {
      return full;
    }

    const map = this.getMap();
    const teamLosVisible = this.getTeamLosVisibleEnemyIds(viewer.team, now);
    const viewerEyeY = viewer.y + getEyeHeightForStance(viewer.crouching, viewer.prone);

    const filteredPlayers: PlayerState[] = full.players.map((p) => {
      if (p.team === viewer.team || p.eliminated || p.deadUntil > now) {
        return p;
      }
      const rawEnemy = this.players.get(p.id);
      const distViewer = Math.hypot(p.x - viewer.x, p.z - viewer.z);
      const isCloakedFar = p.cloakUntil > now && p.revealedUntil <= now && distViewer > 5.0;

      const entitled =
        p.revealedUntil > now ||
        (rawEnemy ? now - rawEnemy.lastFireAt <= 650 : false) ||
        (distViewer <= 9.0 && !isCloakedFar) ||
        (!isCloakedFar && teamLosVisible.has(p.id));

      if (!entitled) {
        return {
          ...p,
          hidden: true,
          x: 0,
          y: -999,
          z: 0,
          vx: 0,
          vz: 0,
          yaw: 0,
          pitch: 0,
          lean: 0,
          crouching: false,
          prone: false,
          rappelling: false,
          rappelAnchorId: null,
          hp: p.maxHp,
          shield: p.maxShield,
          energy: 0,
          gadgetCharges: 0,
          breachCharges: 0,
          reinforcements: 0,
          selectedSpawnId: null,
        };
      }

      return {
        ...p,
        hidden: false,
        selectedSpawnId: null,
        gadgetCharges: 0,
        breachCharges: 0,
        reinforcements: 0,
      };
    });

    const filteredGadgets = full.gadgets.filter((g) => {
      if (g.team === viewer.team || g.kind === 'smoke_cloud' || g.kind === 'holo_barricade') {
        return true;
      }
      const d = Math.hypot(g.x - viewer.x, g.z - viewer.z);
      if (d <= 6.0) return true;
      if (d <= 16.0) {
        return hasLineOfSight(
          viewer.x,
          viewerEyeY,
          viewer.z,
          g.x,
          g.y + 0.35,
          g.z,
          map.boxes,
          this.brokenIds
        );
      }
      return false;
    });

    const hideSitesFromAttacker =
      viewer.team === this.attackingTeam &&
      !this.objectivesDiscovered &&
      !viewer.eliminated;

    const filteredTactical = full.tactical
      ? {
          ...full.tactical,
          activeSites: hideSitesFromAttacker ? [] : full.tactical.activeSites,
          identifiedEnemyIds: Array.from(this.identifiedByTeam[viewer.team]),
          pings: full.tactical.pings.length > 0 ? full.tactical.pings.filter((pg) => pg.team === viewer.team) : [],
          sonarPulses: full.tactical.sonarPulses.length > 0 ? full.tactical.sonarPulses.filter((sp) => sp.team === viewer.team) : [],
        }
      : undefined;

    return {
      ...full,
      players: filteredPlayers,
      gadgets: filteredGadgets,
      tactical: filteredTactical,
    };
  }

  public buildSnapshotForPlayer(viewerId: string, now = Date.now()): MatchSnapshot {
    const base = this.getOrBuildTickBaseSnapshot(now);
    return this.filterSnapshotForPlayer(base, viewerId, now);
  }
}

function moveLenCheck(x: number, z: number): boolean {
  return x * x + z * z > 0.001;
}

function endPosSafe(pt: [number, number, number]): [number, number, number] {
  return [round2(pt[0]), round2(pt[1]), round2(pt[2])];
}
