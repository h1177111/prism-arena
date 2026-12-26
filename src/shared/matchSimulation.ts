import {
  PLAYER_EYE_HEIGHT,
  PRONE_SPEED_MULTIPLIER,
  clampToPrepStagingPosition,
  computeDamageBreakdown,
  computeLeaningHitboxCenter,
  computeSpawnOffsetForIndex,
  findObjectiveSiteAt,
  getEyeHeightForStance,
  getHitboxHeightForStance,
  getMapNavStep,
  getTeamSpawnPool,
  groundHeightAt,
  hasLineOfSight,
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
  DEFAULT_MAP_ID,
  MAP_LIST,
  getMapDefinition,
  isValidMapId,
  type MapDefinition,
} from './maps.ts';
import {
  ATTACKER_DEFAULT_POOL,
  DEFENDER_DEFAULT_POOL,
  OPERATORS,
  isValidOperatorId,
  type OperatorId,
} from './operators.ts';
import {
  WEAPONS,
  type BotArchetype,
  type ClientMessage,
  type DeployedGadgetState,
  type DestructibleState,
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
  type ServerMessage,
  type SonarPingSnapshot,
  type TacticalStateSnapshot,
  type TeamId,
  type WeaponId,
} from './types.ts';

export const TARGET_TEAM_SIZE = 8; // 8v8 = 16 combatants total
export const MATCH_DURATION_SEC = 240;
export const TARGET_SCORE = 50;

export const TACTICAL_TARGET_ROUNDS = 3;
export const TACTICAL_PREP_MS = 14000;
export const TACTICAL_ACTION_MS = 120000;
export const TACTICAL_ROUND_END_MS = 4500;
export const TACTICAL_DETONATE_MS = 30000;
export const TACTICAL_PLANT_MS = 4000;
export const TACTICAL_DEFUSE_MS = 4500;

export const MAP_VOTE_MS = 14000;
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

interface BotBrain {
  archetype: BotArchetype;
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
}

interface InternalPlayer extends PlayerState {
  lastFireAt: number;
  bot?: BotBrain;
  spawnIndex: number;
  pendingOperatorId?: OperatorId;
}

interface InternalGadget extends DeployedGadgetState {
  nextTriggerAt: number;
}

interface ActiveChannel {
  action: 'plant' | 'defuse';
  playerId: string;
  siteId: string;
  startedAt: number;
  anchorX: number;
  anchorZ: number;
}

interface BotVoteSchedule {
  botName: string;
  mapId: MapId;
  castAt: number;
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
  private sonarPulses: SonarPingSnapshot[] = [];
  private interactHeld = new Map<string, boolean>();

  private teamScores: { cobalt: number; crimson: number } = { cobalt: 0, crimson: 0 };
  private roundScores: { cobalt: number; crimson: number } = { cobalt: 0, crimson: 0 };
  private phase: 'active' | 'ended' = 'active';
  private winner: TeamId | 'draw' | undefined = undefined;
  private matchId = 1;
  private matchEndsAt = Date.now() + MATCH_DURATION_SEC * 1000;

  // Siege Lobby state (Map Vote -> Operator/Spawn Select -> Live)
  private siegeLobbyEnabled = false;
  private lobbyStage: LobbyStage = 'live';
  private lobbyStageEndsAt = 0;
  private humanVotes = new Map<string, MapId>();
  private botVotes = new Map<string, MapId>();
  private botVoteSchedule: BotVoteSchedule[] = [];

  // Tactical Breach state
  private roundNumber = 1;
  private attackingTeam: TeamId = 'cobalt';
  private defendingTeam: TeamId = 'crimson';
  private roundPhase: RoundPhase = 'prep';
  private phaseEndsAt = Date.now() + TACTICAL_PREP_MS;
  private plantedSiteId: string | null = null;
  private plantPos: [number, number, number] | null = null;
  private detonateAt = 0;
  private activeChannel: ActiveChannel | null = null;
  private lastRoundOutcome: RoundOutcomeSnapshot | null = null;

  private nextEntitySeq = 1;
  private lastTickAt = Date.now();
  private botAttackWindowResetAt = 0;
  private botAttacksInWindow = 0;
  private activeSmokes: InternalGadget[] = [];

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

  public initMatch(mode?: GameMode, mapId?: MapId, useSiegeLobby = false): void {
    if (mode) this.mode = mode;
    if (mapId && isValidMapId(mapId)) this.mapId = mapId;
    const now = Date.now();
    this.siegeLobbyEnabled = useSiegeLobby;
    this.teamScores = { cobalt: 0, crimson: 0 };
    this.roundScores = { cobalt: 0, crimson: 0 };
    this.phase = 'active';
    this.winner = undefined;
    this.matchEndsAt = now + MATCH_DURATION_SEC * 1000;

    this.roundNumber = 1;
    this.attackingTeam = 'cobalt';
    this.defendingTeam = 'crimson';
    this.lastRoundOutcome = null;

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
      player.selectedSpawnId = null;
      this.applyOperatorStats(player, player.pendingOperatorId ?? player.operatorId);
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
    this.activeChannel = null;
    this.interactHeld.clear();

    this.destructibles.clear();
    this.brokenIds.clear();
    for (const box of map.boxes) {
      if (box.kind === 'glass' || box.kind === 'soft_wall') {
        const maxHp = box.maxHp ?? (box.kind === 'glass' ? 30 : 140);
        this.destructibles.set(box.id, {
          id: box.id,
          kind: box.kind,
          hp: maxHp,
          maxHp,
          broken: false,
        });
      }
    }
  }

  private startMapVoteStage(now: number): void {
    this.lobbyStage = 'map_vote';
    this.lobbyStageEndsAt = now + MAP_VOTE_MS;
    this.humanVotes.clear();
    this.botVotes.clear();

    const bots = Array.from(this.players.values()).filter((p) => p.isBot);
    const mapIds = MAP_LIST.map((m) => m.id);
    this.botVoteSchedule = bots.slice(0, 8).map((b, idx) => ({
      botName: b.name,
      mapId: mapIds[(idx + Math.floor(Math.random() * mapIds.length)) % mapIds.length],
      castAt: now + 650 + idx * 450,
    }));
  }

  private startDeploySelectStage(now: number): void {
    this.lobbyStage = 'deploy_select';
    this.lobbyStageEndsAt = now + DEPLOY_SELECT_MS;
    for (const p of this.players.values()) {
      p.selectedSpawnId = null;
    }
  }

  private finalizeDeployAndGoLive(now: number): void {
    this.lobbyStage = 'live';
    if (this.mode === 'tactical') {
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
    options?: { mapId?: MapId; useSiegeLobby?: boolean }
  ): string {
    const now = Date.now();
    const otherHumanCount = Array.from(this.players.values()).filter(
      (p) => !p.isBot && p.id !== existingPlayerId
    ).length;

    const targetMap = options?.mapId && isValidMapId(options.mapId) ? options.mapId : this.mapId;
    const useLobby = Boolean(options?.useSiegeLobby);

    if (
      otherHumanCount === 0 &&
      (useLobby ||
        !existingPlayerId ||
        (mode && mode !== this.mode) ||
        (options?.mapId && targetMap !== this.mapId))
    ) {
      this.initMatch(mode ?? this.mode, targetMap, useLobby);
    }

    if (existingPlayerId && this.players.has(existingPlayerId)) {
      const existing = this.players.get(existingPlayerId)!;
      existing.name = this.sanitizeName(name);
      if (operatorId && isValidOperatorId(operatorId)) {
        this.applyOperatorStats(existing, operatorId);
      }
      if (preferredTeam === 'cobalt' || preferredTeam === 'crimson') {
        if (existing.team !== preferredTeam) {
          existing.team = preferredTeam;
          this.respawnPlayer(existing, undefined, now);
          this.rebalanceBots();
        }
      }
      this.sink.sendToPlayer(existingPlayerId, {
        type: 'welcome',
        playerId: existingPlayerId,
        snapshot: this.buildSnapshot(now),
      });
      return existingPlayerId;
    }

    const team = this.pickTeam(preferredTeam);
    const id = `player-${this.nextEntitySeq++}`;
    const chosenOp: OperatorId =
      operatorId && isValidOperatorId(operatorId)
        ? operatorId
        : team === this.attackingTeam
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
      lastFireAt: 0,
      spawnIndex: 0,
    };
    this.respawnPlayer(player, 0, now);
    this.players.set(id, player);
    this.rebalanceBots();

    this.sink.sendToPlayer(id, {
      type: 'welcome',
      playerId: id,
      snapshot: this.buildSnapshot(now),
    });
    return id;
  }

  public removePlayer(playerId: string): void {
    this.interactHeld.delete(playerId);
    this.humanVotes.delete(playerId);
    if (this.activeChannel?.playerId === playerId) {
      this.activeChannel = null;
    }
    if (this.players.delete(playerId)) {
      this.rebalanceBots();
    }
  }

  public handleClientMessage(playerId: string, msg: ClientMessage, now = Date.now()): void {
    const player = this.players.get(playerId);
    if (!player) return;

    if (msg.type === 'vote_map') {
      if (!isValidMapId(msg.mapId) || this.lobbyStage !== 'map_vote') return;
      this.humanVotes.set(playerId, msg.mapId);
      if (msg.lockNow) {
        const winner = this.computeWinningMap();
        this.mapId = winner;
        this.resetMapEntities(now);
        this.startDeploySelectStage(now);
        this.sink.broadcast({ type: 'snapshot', snapshot: this.buildSnapshot(now) });
      }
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
        this.sink.broadcast({ type: 'snapshot', snapshot: this.buildSnapshot(now) });
      }
      return;
    }

    if (msg.type === 'select_operator') {
      if (!isValidOperatorId(msg.operatorId)) return;
      if (this.lobbyStage === 'deploy_select' || this.mode === 'classic' || this.roundPhase === 'prep') {
        this.applyOperatorStats(player, msg.operatorId);
      } else {
        player.pendingOperatorId = msg.operatorId;
      }
      return;
    }

    if (msg.type === 'state') {
      if (this.lobbyStage !== 'live' || this.phase !== 'active' || player.eliminated || player.deadUntil > now) {
        return;
      }
      if (this.mode === 'tactical' && this.roundPhase === 'round_end') return;

      const map = this.getMap();
      const anchor =
        msg.rappelling && msg.rappelAnchorId
          ? map.rappels.find((r) => r.id === msg.rappelAnchorId) ?? null
          : null;

      const wantProne = Boolean(msg.prone) && !Boolean(anchor);
      const wantCrouch = Boolean(msg.crouching) && !Boolean(anchor) && !wantProne;

      if (anchor) {
        player.rappelling = true;
        player.rappelAnchorId = anchor.id;
        const clampedY = Math.max(anchor.bottomY, Math.min(anchor.topY + 0.25, msg.y));
        const frac = Math.max(0, Math.min(1, (clampedY - anchor.bottomY) / Math.max(0.1, anchor.topY - anchor.bottomY)));
        // Hug wall line cleanly up to top edge
        player.x = anchor.x + (anchor.topX - anchor.x) * Math.max(0, (frac - 0.85) / 0.15);
        player.z = anchor.z + (anchor.topZ - anchor.z) * Math.max(0, (frac - 0.85) / 0.15);
        player.y = clampedY;
      } else {
        player.rappelling = false;
        player.rappelAnchorId = null;
        const stanceH = getHitboxHeightForStance(wantCrouch, wantProne);
        const resolved = resolveHorizontalCollision(
          msg.x,
          msg.y,
          msg.z,
          undefined,
          map.boxes,
          this.brokenIds,
          stanceH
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
        }

        const floorY = groundHeightAt(nextX, nextZ, msg.y, map.boxes, map.ramps);
        player.x = nextX;
        player.z = nextZ;
        player.y = Math.max(floorY, Math.min(9.5, msg.y));
      }

      player.yaw = Number.isFinite(msg.yaw) ? msg.yaw : player.yaw;
      player.pitch = Number.isFinite(msg.pitch)
        ? Math.max(-1.45, Math.min(1.45, msg.pitch))
        : player.pitch;
      player.vx = Number.isFinite(msg.vx) ? msg.vx : 0;
      player.vz = Number.isFinite(msg.vz) ? msg.vz : 0;
      player.crouching = wantCrouch;
      player.prone = wantProne;
      player.lean =
        !player.rappelling && Number.isFinite(msg.lean)
          ? Math.max(-1, Math.min(1, Number(msg.lean)))
          : 0;

      if (msg.weapon && WEAPONS[msg.weapon] && player.weapon !== msg.weapon) {
        player.weapon = msg.weapon;
        player.energy = Math.min(player.energy, WEAPONS[msg.weapon].maxEnergy);
        if (player.energy <= 0) player.energy = WEAPONS[msg.weapon].maxEnergy;
      }
    } else if (msg.type === 'shoot') {
      if (this.lobbyStage !== 'live') return;
      this.handleShoot(player, msg.origin, msg.dir, msg.weapon, now);
    } else if (msg.type === 'reload') {
      if (this.lobbyStage !== 'live') return;
      if (player.reloadingUntil <= now && !player.eliminated && player.deadUntil <= now) {
        const spec = WEAPONS[player.weapon];
        if (player.energy < spec.maxEnergy) {
          player.reloadingUntil = now + spec.reloadMs;
        }
      }
    } else if (msg.type === 'gadget') {
      if (this.lobbyStage !== 'live') return;
      this.handleGadget(player, msg.origin, msg.dir, now);
    } else if (msg.type === 'breach_charge') {
      if (this.lobbyStage !== 'live') return;
      this.handleBreachCharge(player, msg.origin, msg.dir, now);
    } else if (msg.type === 'interact') {
      this.interactHeld.set(playerId, msg.active);
      if (msg.active) {
        this.tryVestCratePickup(player, now);
      } else if (this.activeChannel?.playerId === playerId) {
        this.activeChannel = null;
      }
    } else if (msg.type === 'restart') {
      this.matchId += 1;
      const nextMode = msg.mode ?? this.mode;
      const nextMap = msg.mapId ?? this.mapId;
      const lobby = msg.useSiegeLobby ?? this.siegeLobbyEnabled;
      this.initMatch(nextMode, nextMap, lobby);
      this.sink.broadcast({ type: 'snapshot', snapshot: this.buildSnapshot(now) });
    }
  }

  public step(now = Date.now()): void {
    const dt = Math.min(0.1, Math.max(0, (now - this.lastTickAt) / 1000));
    this.lastTickAt = now;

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
        }
      }
      if (now >= this.lobbyStageEndsAt) {
        this.mapId = this.computeWinningMap();
        this.resetMapEntities(now);
        this.startDeploySelectStage(now);
      }
      this.sink.broadcast({ type: 'snapshot', snapshot: this.buildSnapshot(now) });
      return;
    }

    if (this.lobbyStage === 'deploy_select') {
      if (now >= this.lobbyStageEndsAt) {
        this.finalizeDeployAndGoLive(now);
      }
      this.sink.broadcast({ type: 'snapshot', snapshot: this.buildSnapshot(now) });
      return;
    }

    if (now > this.botAttackWindowResetAt) {
      this.botAttackWindowResetAt = now + 320;
      this.botAttacksInWindow = 0;
    }

    if (this.phase === 'active') {
      if (this.mode === 'classic') {
        this.stepClassic(dt, now);
      } else {
        this.stepTactical(dt, now);
      }
    }

    this.sink.broadcast({
      type: 'snapshot',
      snapshot: this.buildSnapshot(now),
    });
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
        player.reloadingUntil = 0;
        player.energy = WEAPONS[player.weapon].maxEnergy;
      }

      this.checkPlayerPickups(player, now);
      if (player.isBot && player.bot) {
        this.updateBot(player, player.bot, dt, now);
      }
    }
  }

  private stepTactical(dt: number, now: number): void {
    if (this.roundPhase === 'prep') {
      if (now >= this.phaseEndsAt) {
        this.roundPhase = 'action';
        this.phaseEndsAt = now + TACTICAL_ACTION_MS;
        this.sink.broadcast({
          type: 'tactical_event',
          kind: 'action_start',
          label: `Round ${this.roundNumber} Live`,
        });
      }
    } else if (this.roundPhase === 'round_end') {
      if (now >= this.phaseEndsAt) {
        this.roundNumber += 1;
        const prevAtt = this.attackingTeam;
        this.attackingTeam = this.defendingTeam;
        this.defendingTeam = prevAtt;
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

    for (const player of this.players.values()) {
      if (player.eliminated || player.deadUntil > now) continue;

      if (player.reloadingUntil > 0 && now >= player.reloadingUntil) {
        player.reloadingUntil = 0;
        player.energy = WEAPONS[player.weapon].maxEnergy;
      }

      if (player.shieldActiveUntil > 0 && (now >= player.shieldActiveUntil || player.shieldDurability <= 0)) {
        player.shieldActiveUntil = 0;
        player.shieldDurability = 0;
      }

      this.checkPlayerPickups(player, now);
      this.tryVestCratePickup(player, now);

      if (player.isBot && player.bot) {
        this.updateBot(player, player.bot, dt, now);
      }
    }

    if (this.roundPhase === 'action') {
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

      if (!this.plantedSiteId && now >= this.phaseEndsAt) {
        this.resolveRoundWin(this.defendingTeam, 'time_expired', now);
        return;
      }

      let aliveAttackers = 0;
      let aliveDefenders = 0;
      for (const p of this.players.values()) {
        if (p.eliminated || p.deadUntil > now) continue;
        if (p.team === this.attackingTeam) aliveAttackers += 1;
        else aliveDefenders += 1;
      }

      if (aliveDefenders === 0) {
        this.resolveRoundWin(this.attackingTeam, 'elimination', now);
      } else if (aliveAttackers === 0 && !this.plantedSiteId) {
        this.resolveRoundWin(this.defendingTeam, 'elimination', now);
      }
    }
  }

  private startTacticalRound(now: number): void {
    this.roundPhase = 'prep';
    this.phaseEndsAt = now + TACTICAL_PREP_MS;
    this.plantedSiteId = null;
    this.plantPos = null;
    this.detonateAt = 0;
    this.resetMapEntities(now);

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
        const nextOp = pool[botRank % pool.length];
        this.applyOperatorStats(player, nextOp);
        if (player.bot) {
          player.bot.archetype = player.archetype;
          player.bot.nextGadgetAt = now + (isAttacker ? TACTICAL_PREP_MS + 2000 : 1400) + botRank * 500;
          player.bot.nextBreachAt = now + TACTICAL_PREP_MS + 2500 + botRank * 700;
          player.bot.channelingObjective = false;
          player.bot.nextDecisionAt = 0;
          player.bot.repathAt = 0;
          player.bot.nextScanAt = 0;
          player.bot.cachedClosestId = null;
          player.bot.cachedVisibleId = null;
          player.bot.stuckTicks = 0;
          player.bot.escapeUntil = 0;
          player.bot.spottedTargetId = null;
        }
      } else if (player.pendingOperatorId) {
        this.applyOperatorStats(player, player.pendingOperatorId);
        player.pendingOperatorId = undefined;
      } else {
        this.applyOperatorStats(player, player.operatorId);
      }

      this.respawnPlayer(player, idx, now);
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
    this.lastRoundOutcome = {
      roundNumber: this.roundNumber,
      winnerTeam,
      winnerSide: winnerTeam === this.attackingTeam ? 'attackers' : 'defenders',
      reason,
    };

    this.sink.broadcast({
      type: 'tactical_event',
      kind: 'round_end',
      team: winnerTeam,
      label:
        reason === 'detonated'
          ? 'Breach Charge Detonated'
          : reason === 'defused'
            ? 'Breach Charge Defused'
            : reason === 'time_expired'
              ? 'Time Expired'
              : 'Squad Eliminated',
    });

    if (this.roundScores[winnerTeam] >= TACTICAL_TARGET_ROUNDS) {
      this.phase = 'ended';
      this.winner = winnerTeam;
      this.roundPhase = 'round_end';
      this.phaseEndsAt = now;
    } else {
      this.roundPhase = 'round_end';
      this.phaseEndsAt = now + TACTICAL_ROUND_END_MS;
    }
  }

  private stepObjectiveChanneling(now: number): void {
    const map = this.getMap();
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
        actor!.deadUntil <= now &&
        Boolean(stillHolding) &&
        movedDist <= 0.65;

      if (valid && ch.action === 'plant') {
        const site = findObjectiveSiteAt(actor!.x, actor!.y, actor!.z, map.objectiveSites);
        if (
          this.plantedSiteId !== null ||
          actor!.team !== this.attackingTeam ||
          actor!.jammedUntil > now ||
          !site ||
          site.id !== ch.siteId
        ) {
          valid = false;
        }
      } else if (valid && ch.action === 'defuse') {
        if (
          !this.plantedSiteId ||
          !this.plantPos ||
          actor!.team !== this.defendingTeam ||
          Math.hypot(actor!.x - this.plantPos[0], actor!.z - this.plantPos[2]) > 3.8
        ) {
          valid = false;
        }
      }

      if (!valid) {
        if (actor?.bot) actor.bot.channelingObjective = false;
        this.activeChannel = null;
      } else {
        const duration = ch.action === 'plant' ? TACTICAL_PLANT_MS : TACTICAL_DEFUSE_MS;
        if (now - ch.startedAt >= duration) {
          if (ch.action === 'plant') {
            this.plantedSiteId = ch.siteId;
            this.plantPos = [actor!.x, actor!.y, actor!.z];
            this.detonateAt = now + TACTICAL_DETONATE_MS;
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
          } else {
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
          }
        }
        return;
      }
    }

    for (const player of this.players.values()) {
      if (player.eliminated || player.deadUntil > now) continue;
      const holding =
        (player.isBot && player.bot?.channelingObjective) ||
        this.interactHeld.get(player.id) === true;
      if (!holding) continue;

      if (!this.plantedSiteId && player.team === this.attackingTeam && player.jammedUntil <= now) {
        const site = findObjectiveSiteAt(player.x, player.y, player.z, map.objectiveSites);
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
    this.sonarPulses = this.sonarPulses.filter((p) => p.expiresAt > now);

    const remaining: InternalGadget[] = [];
    for (const g of this.gadgets) {
      if (g.expiresAt <= now || g.hp <= 0) continue;

      if ((g.kind === 'thermic_charge' || g.kind === 'breach_charge') && now >= g.armAt) {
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
        continue;
      }

      if (g.kind === 'disruptor_node') {
        for (const p of this.players.values()) {
          if (p.team === g.team || p.eliminated || p.deadUntil > now) continue;
          if (Math.hypot(p.x - g.x, p.z - g.z) <= g.radius && Math.abs(p.y - g.y) <= 2.4) {
            p.jammedUntil = Math.max(p.jammedUntil, now + 450);
          }
        }
      } else if (g.kind === 'arc_coil' && g.chargesLeft > 0 && now >= g.nextTriggerAt) {
        for (const p of this.players.values()) {
          if (p.team === g.team || p.eliminated || p.deadUntil > now) continue;
          if (Math.hypot(p.x - g.x, p.z - g.z) <= g.radius && Math.abs(p.y - g.y) <= 1.8) {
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
          if (Math.hypot(p.x - g.x, p.z - g.z) <= g.radius && Math.abs(p.y - g.y) <= 2.0) {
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

  private damageDestructible(boxId: string, amount: number, actor: InternalPlayer | null): boolean {
    const state = this.destructibles.get(boxId);
    if (!state || state.broken) return false;
    state.hp = Math.max(0, state.hp - amount);
    if (state.hp <= 0) {
      state.broken = true;
      this.brokenIds.add(boxId);
      if (actor) actor.score += state.kind === 'soft_wall' ? 35 : 10;
      const box = this.getMap().boxes.find((b) => b.id === boxId);
      if (box) {
        this.sink.broadcast({
          type: 'tactical_event',
          kind: state.kind === 'glass' ? 'glass_break' : 'wall_breach',
          team: actor?.team,
          playerId: actor?.id,
          x: (box.minX + box.maxX) / 2,
          y: (box.minY + box.maxY) / 2,
          z: (box.minZ + box.maxZ) / 2,
          label: state.kind === 'soft_wall' ? 'Wall Breached' : undefined,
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
    kind: 'breach' | 'thermic' | 'charge',
    now = Date.now(),
    ignoreGadgetId?: string,
    teamOverride?: TeamId
  ): void {
    const team = teamOverride ?? owner?.team ?? this.attackingTeam;
    const map = this.getMap();

    // Broadcast rich explosion visual/audio event
    this.sink.broadcast({
      type: 'explosion',
      explosion: {
        id: `exp-${this.nextEntitySeq++}`,
        x: Number(x.toFixed(2)),
        y: Number(y.toFixed(2)),
        z: Number(z.toFixed(2)),
        radius,
        team,
        kind,
        timestamp: now,
      },
    });

    // Shatter destructible soft walls & glass inside blast sphere
    for (const box of map.boxes) {
      if (box.kind !== 'glass' && box.kind !== 'soft_wall') continue;
      const state = this.destructibles.get(box.id);
      if (!state || state.broken) continue;

      const cx = Math.max(box.minX, Math.min(x, box.maxX));
      const cy = Math.max(box.minY, Math.min(y + 0.8, box.maxY));
      const cz = Math.max(box.minZ, Math.min(z, box.maxZ));
      const d = Math.hypot(cx - x, cy - (y + 0.8), cz - z);
      if (d <= radius) {
        this.damageDestructible(box.id, state.maxHp, owner);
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
    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const dx = dir[0] / len;
    const dy = dir[1] / len;
    const dz = dir[2] / len;

    // Raycast forward up to 4.8m so breach charge sticks onto the wall face!
    const hit = raycastArenaWallsWithHit(
      origin[0],
      origin[1],
      origin[2],
      dx,
      dy,
      dz,
      4.8,
      map.boxes,
      this.brokenIds
    );
    const placeDist = Math.max(0.8, Math.min(4.2, hit.dist - 0.35));
    const px = origin[0] + dx * placeDist;
    const pz = origin[2] + dz * placeDist;
    const resolved = resolveHorizontalCollision(px, actor.y, pz, 0.35, map.boxes, this.brokenIds);
    const py = Math.max(actor.y, groundHeightAt(resolved.x, resolved.z, actor.y, map.boxes, map.ramps));

    for (const g of this.gadgets) {
      if (g.kind !== 'interceptor_pylon' || g.team === actor.team || g.chargesLeft <= 0 || g.hp <= 0) {
        continue;
      }
      if (Math.hypot(g.x - resolved.x, g.z - resolved.z) <= g.radius && Math.abs(g.y - py) <= 3.0) {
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
        if (Math.hypot(g.x - tx, g.z - tz) <= g.radius && Math.abs(g.y - ty) <= 3.0) {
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
          expiresAt: now + 90000,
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
          expiresAt: now + 50000,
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
          expiresAt: now + 70000,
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
          expiresAt: now + 75000,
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
    }
  }

  private applyOperatorStats(player: InternalPlayer, opId: OperatorId): void {
    const spec = OPERATORS[opId];
    player.operatorId = spec.id;
    player.archetype = spec.archetype;
    player.maxHp = spec.maxHp;
    player.hp = spec.maxHp;
    player.maxShield = spec.baseShield;
    player.shield = spec.baseShield;
    player.weapon = spec.defaultWeapon;
    player.energy = WEAPONS[spec.defaultWeapon].maxEnergy;
    player.maxGadgetCharges = spec.maxCharges;
    player.gadgetCharges = spec.maxCharges;
    player.gadgetCooldownUntil = 0;
  }

  private rebalanceBots(): void {
    const humansCobalt = Array.from(this.players.values()).filter(
      (p) => !p.isBot && p.team === 'cobalt'
    ).length;
    const humansCrimson = Array.from(this.players.values()).filter(
      (p) => !p.isBot && p.team === 'crimson'
    ).length;

    const neededCobaltBots = Math.max(0, TARGET_TEAM_SIZE - humansCobalt);
    const neededCrimsonBots = Math.max(0, TARGET_TEAM_SIZE - humansCrimson);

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
            lastFireAt: 0,
            spawnIndex: spawnIdx,
            bot: {
              archetype: spec.archetype,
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
              escapeUntil: 0,
              escapeDirX: 0,
              escapeDirZ: 0,
              nextStanceCheckAt: 0,
              lastFireAt: 0,
              pendingTargetId: null,
              spottedTargetId: null,
              aimReadyAt: 0,
              nextGadgetAt: Date.now() + 2600 + i * 600,
              nextBreachAt: Date.now() + 3400 + i * 700,
              channelingObjective: false,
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
    const spawns = getTeamSpawnPool(map, this.mode, player.team, this.attackingTeam);
    const chosen = player.selectedSpawnId
      ? spawns.find((s) => s.id === player.selectedSpawnId)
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
    player.maxHp = spec.maxHp;
    player.hp = spec.maxHp;
    player.maxShield = spec.baseShield;
    player.shield = spec.baseShield;
    player.energy = WEAPONS[player.weapon].maxEnergy;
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
    if (player.bot) {
      player.bot.lastCheckX = sp.x;
      player.bot.lastCheckZ = sp.z;
      player.bot.stuckTicks = 0;
      player.bot.repathAt = 0;
      player.bot.nextScanAt = 0;
      player.bot.cachedClosestId = null;
      player.bot.cachedVisibleId = null;
      player.bot.escapeUntil = 0;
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
    return humansCobalt <= humansCrimson ? 'cobalt' : 'crimson';
  }

  private handleShoot(
    shooter: InternalPlayer,
    origin: [number, number, number],
    dir: [number, number, number],
    weaponId: WeaponId,
    now = Date.now()
  ): void {
    if (this.phase !== 'active') return;
    if (shooter.eliminated || shooter.deadUntil > now || shooter.reloadingUntil > now) return;
    if (this.mode === 'tactical' && this.roundPhase === 'round_end') return;

    const map = this.getMap();
    const spec = WEAPONS[weaponId] || WEAPONS[shooter.weapon];
    shooter.weapon = spec.id;
    const overcharged = shooter.overchargeUntil > now;
    const minInterval = overcharged ? spec.fireIntervalMs * 0.72 : spec.fireIntervalMs;
    if (now - shooter.lastFireAt < minInterval * 0.85) return;

    if (shooter.energy < spec.energyCost) {
      shooter.reloadingUntil = now + spec.reloadMs;
      return;
    }

    if (shooter.cloakUntil > now) {
      shooter.cloakUntil = 0;
    }

    shooter.lastFireAt = now;
    shooter.energy = Math.max(0, shooter.energy - spec.energyCost);
    if (shooter.energy === 0) {
      shooter.reloadingUntil = now + spec.reloadMs;
    }

    const eyeH = getEyeHeightForStance(shooter.crouching, shooter.prone);
    const authOx = shooter.x;
    const authOy = shooter.y + eyeH;
    const authOz = shooter.z;
    const ox = Math.hypot(origin[0] - authOx, origin[2] - authOz) < 2.5 ? origin[0] : authOx;
    const oy = Math.abs(origin[1] - authOy) < 1.5 ? origin[1] : authOy;
    const oz = Math.hypot(origin[0] - authOx, origin[2] - authOz) < 2.5 ? origin[2] : authOz;

    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const baseDx = dir[0] / len;
    const baseDy = dir[1] / len;
    const baseDz = dir[2] / len;

    const allowPvpDamage = this.mode === 'classic' || this.roundPhase === 'action';

    for (let p = 0; p < spec.pellets; p++) {
      const spreadX = (Math.random() - 0.5) * 2 * spec.spreadRad;
      const spreadY = (Math.random() - 0.5) * 2 * spec.spreadRad;
      const spreadZ = (Math.random() - 0.5) * 2 * spec.spreadRad;
      const rLen = Math.hypot(baseDx + spreadX, baseDy + spreadY, baseDz + spreadZ) || 1;
      const dx = (baseDx + spreadX) / rLen;
      const dy = (baseDy + spreadY) / rLen;
      const dz = (baseDz + spreadZ) / rLen;

      const wallHit = raycastArenaWallsWithHit(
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
      let hitDestructibleBox = wallHit.hitBox && (wallHit.hitBox.kind === 'glass' || wallHit.hitBox.kind === 'soft_wall')
        ? wallHit.hitBox
        : null;

      for (const g of this.gadgets) {
        if (g.team === shooter.team || g.hp <= 0 || g.expiresAt <= now) continue;
        if (g.kind === 'smoke_cloud' || g.kind === 'vest_crate') continue;
        const t =
          g.kind === 'holo_barricade'
            ? rayIntersectsOrientedBarricade(ox, oy, oz, dx, dy, dz, g.x, g.y, g.z, g.yaw, bestDist)
            : rayIntersectsSphere(ox, oy, oz, dx, dy, dz, g.x, g.y + 0.35, g.z, 0.42, bestDist);
        if (t !== null && t < bestDist) {
          bestDist = t;
          hitGadget = g;
          hitDestructibleBox = null;
        }
      }

      if (allowPvpDamage) {
        for (const candidate of this.players.values()) {
          if (candidate.id === shooter.id || candidate.team === shooter.team) continue;
          if (candidate.eliminated || candidate.deadUntil > now || candidate.invulnUntil > now) continue;

          const hitHeight = getHitboxHeightForStance(candidate.crouching, candidate.prone);
          const hitCenter = computeLeaningHitboxCenter(
            candidate.x,
            candidate.z,
            candidate.yaw,
            candidate.lean
          );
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
            0.62,
            hitHeight
          );
          if (t !== null && t < bestDist) {
            bestDist = t;
            hitTarget = candidate;
            hitGadget = null;
            hitDestructibleBox = null;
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

      if (hitGadget) {
        hitGadget.hp = Math.max(0, hitGadget.hp - spec.damage);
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
        this.applyWeaponHit(hitTarget, shooter, spec.damage, spec.id, ox, oz, now);
      }
    }
  }

  private applyWeaponHit(
    target: InternalPlayer,
    shooter: InternalPlayer,
    rawDamage: number,
    weaponId: WeaponId,
    shooterOx: number,
    shooterOz: number,
    now: number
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

    this.applyDirectDamage(target, shooter, remainingDmg, weaponId, now);
  }

  private applyDirectDamage(
    target: InternalPlayer,
    attacker: InternalPlayer | null,
    rawDamage: number,
    weaponId: WeaponId,
    now: number
  ): void {
    if (target.eliminated || target.deadUntil > now) return;

    let dmg = rawDamage;
    if (target.vestArmor) dmg *= 0.85;
    if (target.resilienceUntil > now) dmg *= 0.75;
    dmg = Math.max(1, Math.round(dmg));

    const preShield = target.shield;
    const dmgResult = computeDamageBreakdown(target.shield, target.hp, dmg);
    target.shield = dmgResult.shield;
    target.hp = dmgResult.hp;

    this.sink.broadcast({
      type: 'hit',
      targetId: target.id,
      attackerId: attacker?.id ?? target.id,
      damage: dmg,
      remainingHp: target.hp,
      lethal: dmgResult.lethal,
      remainingShield: target.shield,
      shieldBroken: preShield > 0 && target.shield === 0,
    });

    if (dmgResult.lethal) {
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
      } else {
        target.deadUntil = now + RESPAWN_MS;
      }

      if (attacker && attacker.id !== target.id) {
        attacker.kills += 1;
        attacker.score += 100;
        if (this.mode === 'classic') {
          this.teamScores[attacker.team] += 1;
        }
      }

      const elimEvent: EliminationEvent = {
        id: `elim-${this.nextEntitySeq++}`,
        killerId: attacker?.id ?? target.id,
        killerName: attacker?.name ?? 'Hazard',
        killerTeam: attacker?.team ?? (target.team === 'cobalt' ? 'crimson' : 'cobalt'),
        victimId: target.id,
        victimName: target.name,
        victimTeam: target.team,
        weapon: weaponId,
        timestamp: now,
      };
      this.sink.broadcast({ type: 'elimination', event: elimEvent });

      if (this.mode === 'classic' && attacker && this.teamScores[attacker.team] >= TARGET_SCORE) {
        this.phase = 'ended';
        this.winner = attacker.team;
      }
    } else if (attacker && attacker.id !== target.id) {
      attacker.score += 15;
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

  private updateBot(botPlayer: InternalPlayer, brain: BotBrain, dt: number, now: number): void {
    const map = this.getMap();

    if (this.mode === 'tactical') {
      const isAttacker = botPlayer.team === this.attackingTeam;

      if (
        botPlayer.gadgetCharges > 0 &&
        now >= botPlayer.gadgetCooldownUntil &&
        now >= brain.nextGadgetAt &&
        botPlayer.jammedUntil <= now
      ) {
        const shouldDeploy =
          (this.roundPhase === 'prep' && !isAttacker) ||
          (this.roundPhase === 'action' && Math.random() < 0.28);
        if (shouldDeploy) {
          const fwd = yawToForward(botPlayer.yaw);
          this.handleGadget(
            botPlayer,
            [botPlayer.x, botPlayer.y + PLAYER_EYE_HEIGHT, botPlayer.z],
            [fwd.x, -0.05, fwd.z],
            now
          );
          brain.nextGadgetAt = now + 8500 + Math.random() * 5000;
        } else {
          brain.nextGadgetAt = now + 2600;
        }
      }

      if (this.roundPhase === 'action') {
        if (!this.plantedSiteId && isAttacker && !this.activeChannel && botPlayer.jammedUntil <= now) {
          const site = findObjectiveSiteAt(botPlayer.x, botPlayer.y, botPlayer.z, map.objectiveSites);
          if (site) {
            let enemyNear = false;
            for (const o of this.players.values()) {
              if (
                o.team !== botPlayer.team &&
                !o.eliminated &&
                o.deadUntil <= now &&
                Math.hypot(o.x - botPlayer.x, o.z - botPlayer.z) < 8.5
              ) {
                enemyNear = true;
                break;
              }
            }
            if (!enemyNear) {
              brain.channelingObjective = true;
              botPlayer.crouching = true;
              botPlayer.prone = false;
              botPlayer.vx = 0;
              botPlayer.vz = 0;
              return;
            }
          }
        } else if (this.plantedSiteId && this.plantPos && !isAttacker) {
          const distToPlant = Math.hypot(botPlayer.x - this.plantPos[0], botPlayer.z - this.plantPos[2]);
          if (distToPlant <= 3.2 && !this.activeChannel) {
            brain.channelingObjective = true;
            botPlayer.crouching = true;
            botPlayer.prone = false;
            botPlayer.vx = 0;
            botPlayer.vz = 0;
            return;
          }
        }

        if (brain.channelingObjective && this.activeChannel?.playerId === botPlayer.id) {
          botPlayer.crouching = true;
          botPlayer.prone = false;
          botPlayer.vx = 0;
          botPlayer.vz = 0;
          return;
        }
        brain.channelingObjective = false;
      }
    }

    // Staggered target scanning (every ~150ms per bot to avoid O(N^2) raycast spikes)
    let closestEnemy: InternalPlayer | null = null;
    let closestDist = Infinity;
    let visibleEnemy: InternalPlayer | null = null;

    if (now >= brain.nextScanAt) {
      brain.nextScanAt = now + 140 + (botPlayer.spawnIndex % 4) * 25;
      let visibleDist = Infinity;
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
          d < visibleDist &&
          this.hasLineOfSightWithSmoke(
            botPlayer.x,
            botEyeY,
            botPlayer.z,
            other.x,
            other.y + getEyeHeightForStance(other.crouching, other.prone),
            other.z
          )
        ) {
          visibleDist = d;
          visibleEnemy = other;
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

    // Deliberate target reaction delay so peeking corners feels tactical
    if (visibleEnemy) {
      if (brain.spottedTargetId !== visibleEnemy.id) {
        brain.spottedTargetId = visibleEnemy.id;
        brain.aimReadyAt = now + 380 + Math.random() * 220;
      }
    } else {
      brain.spottedTargetId = null;
    }

    // Goal Selection
    if (now >= brain.nextDecisionAt) {
      brain.nextDecisionAt = now + 900 + Math.random() * 700;
      if (Math.random() < 0.35) brain.strafeDir *= -1;

      if (this.mode === 'tactical') {
        const isAttacker = botPlayer.team === this.attackingTeam;
        const primarySite = map.objectiveSites[botPlayer.spawnIndex % map.objectiveSites.length];
        if (this.roundPhase === 'prep') {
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
            brain.goalX = primarySite.x + (Math.random() - 0.5) * 6;
            brain.goalY = primarySite.y;
            brain.goalZ = primarySite.z + (Math.random() - 0.5) * 6;
          }
        } else if (this.plantedSiteId && this.plantPos) {
          brain.goalX = this.plantPos[0] + (isAttacker ? (Math.random() - 0.5) * 4.5 : 0);
          brain.goalY = this.plantPos[1];
          brain.goalZ = this.plantPos[2] + (isAttacker ? (Math.random() - 0.5) * 4.5 : 0);
        } else if (isAttacker) {
          brain.goalX = primarySite.x + (Math.random() - 0.5) * 3.5;
          brain.goalY = primarySite.y;
          brain.goalZ = primarySite.z + (Math.random() - 0.5) * 3.5;
        } else if (closestEnemy && closestDist < 14) {
          brain.goalX = closestEnemy.x;
          brain.goalY = closestEnemy.y;
          brain.goalZ = closestEnemy.z;
        } else {
          brain.goalX = primarySite.x + (Math.random() - 0.5) * 6;
          brain.goalY = primarySite.y;
          brain.goalZ = primarySite.z + (Math.random() - 0.5) * 6;
        }
      } else {
        const site = map.objectiveSites[botPlayer.spawnIndex % map.objectiveSites.length];
        if (brain.archetype === 'bastion') {
          const shieldPad = this.pickups.find((p) => p.active && p.kind === 'shield');
          if (botPlayer.shield < 20 && shieldPad) {
            brain.goalX = shieldPad.x;
            brain.goalY = shieldPad.y;
            brain.goalZ = shieldPad.z;
          } else {
            brain.goalX = site.x + (Math.random() - 0.5) * 5.5;
            brain.goalY = site.y;
            brain.goalZ = site.z + (Math.random() - 0.5) * 5.5;
          }
        } else if (closestEnemy) {
          brain.goalX = closestEnemy.x;
          brain.goalY = closestEnemy.y;
          brain.goalZ = closestEnemy.z;
        } else {
          brain.goalX = site.x;
          brain.goalY = site.y;
          brain.goalZ = site.z;
        }
      }
      brain.repathAt = 0; // trigger immediate waypoint refresh for new goal
    }

    // Tactical Stance Decisions (Crouch / Prone / Peek Lean)
    if (now >= brain.nextStanceCheckAt) {
      brain.nextStanceCheckAt = now + 650 + Math.random() * 450;
      const distGoal = Math.hypot(brain.goalX - botPlayer.x, brain.goalZ - botPlayer.z);
      const isHolding = !visibleEnemy && distGoal < 4.5;
      const lowHealth = botPlayer.hp < botPlayer.maxHp * 0.42;
      if (visibleEnemy) {
        const distEnemy = Math.hypot(visibleEnemy.x - botPlayer.x, visibleEnemy.z - botPlayer.z);
        if (lowHealth && brain.archetype !== 'striker' && distEnemy > 11) {
          botPlayer.prone = true;
          botPlayer.crouching = false;
        } else if (brain.archetype === 'marksman' && distEnemy > 14) {
          botPlayer.crouching = true;
          botPlayer.prone = false;
        } else {
          botPlayer.crouching = false;
          botPlayer.prone = false;
        }
        botPlayer.lean = brain.strafeDir * 0.72;
      } else if (isHolding && this.mode === 'tactical') {
        botPlayer.crouching = botPlayer.spawnIndex % 3 !== 0;
        botPlayer.prone = botPlayer.spawnIndex % 3 === 0 && lowHealth;
        botPlayer.lean = 0;
      } else {
        botPlayer.crouching = false;
        botPlayer.prone = false;
        botPlayer.lean = 0;
      }
    }

    let moveX = 0;
    let moveZ = 0;
    // Slower, deliberate Siege bot speeds
    const baseBotSpeed =
      brain.archetype === 'striker' ? 4.4 : brain.archetype === 'marksman' ? 3.8 : 3.5;
    const stanceMult = botPlayer.prone ? PRONE_SPEED_MULTIPLIER : botPlayer.crouching ? 0.65 : 1;
    const speed =
      baseBotSpeed *
      OPERATORS[botPlayer.operatorId].speedMultiplier *
      stanceMult *
      (botPlayer.slowedUntil > now ? 0.55 : 1);

    if (now < brain.escapeUntil) {
      moveX = brain.escapeDirX;
      moveZ = brain.escapeDirZ;
      botPlayer.prone = false;
    } else if (visibleEnemy && (this.mode === 'classic' || this.roundPhase === 'action')) {
      const toEnemyX = visibleEnemy.x - botPlayer.x;
      const toEnemyZ = visibleEnemy.z - botPlayer.z;
      const dist = Math.hypot(toEnemyX, toEnemyZ) || 1;
      botPlayer.yaw = Math.atan2(-toEnemyX, -toEnemyZ);

      const idealMin = brain.archetype === 'marksman' ? 14 : brain.archetype === 'bastion' ? 5 : 7;
      const idealMax = brain.archetype === 'marksman' ? 24 : brain.archetype === 'bastion' ? 11 : 14;

      const fwdX = toEnemyX / dist;
      const fwdZ = toEnemyZ / dist;
      const rightX = -fwdZ;
      const rightZ = fwdX;

      if (dist > idealMax) {
        moveX += fwdX;
        moveZ += fwdZ;
      } else if (dist < idealMin) {
        moveX -= fwdX * 0.6;
        moveZ -= fwdZ * 0.6;
      }

      // Check lateral wall clearance before strafing into walls
      const strafeX = rightX * brain.strafeDir;
      const strafeZ = rightZ * brain.strafeDir;
      const sideClear = raycastArenaWalls(
        botPlayer.x,
        botPlayer.y + 1.1,
        botPlayer.z,
        strafeX,
        0,
        strafeZ,
        2.0,
        map.boxes,
        this.brokenIds
      );
      if (sideClear < 1.2) {
        brain.strafeDir *= -1;
      } else {
        moveX += strafeX * 0.65;
        moveZ += strafeZ * 0.65;
      }
    } else {
      const distWp = Math.hypot(botPlayer.x - brain.waypointX, botPlayer.z - brain.waypointZ);
      if (now >= brain.repathAt || distWp < 1.15) {
        brain.repathAt = now + 260;
        const nextHop = getMapNavStep(
          map,
          botPlayer.x,
          botPlayer.y,
          botPlayer.z,
          brain.goalX,
          brain.goalY,
          brain.goalZ,
          this.brokenIds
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
        botPlayer.yaw = Math.atan2(-moveX, -moveZ);
      }

      // Check if a destructible glass pane or soft wall sits right in front of the bot!
      if (
        (this.mode === 'classic' || this.roundPhase === 'action') &&
        moveLenCheck(moveX, moveZ)
      ) {
        const fwd = yawToForward(botPlayer.yaw);
        const frontHit = raycastArenaWallsWithHit(
          botPlayer.x,
          botPlayer.y + 1.2,
          botPlayer.z,
          fwd.x,
          0,
          fwd.z,
          3.2,
          map.boxes,
          this.brokenIds
        );
        if (frontHit.hitBox?.kind === 'glass' && botPlayer.reloadingUntil <= now) {
          this.handleShoot(
            botPlayer,
            [botPlayer.x, botPlayer.y + PLAYER_EYE_HEIGHT, botPlayer.z],
            [fwd.x, 0, fwd.z],
            botPlayer.weapon,
            now
          );
        } else if (
          frontHit.hitBox?.kind === 'soft_wall' &&
          botPlayer.breachCharges > 0 &&
          now >= brain.nextBreachAt
        ) {
          brain.nextBreachAt = now + 9000;
          this.handleBreachCharge(
            botPlayer,
            [botPlayer.x, botPlayer.y + PLAYER_EYE_HEIGHT, botPlayer.z],
            [fwd.x, 0, fwd.z],
            now
          );
        } else if (frontHit.hitBox?.kind === 'soft_wall' && botPlayer.reloadingUntil <= now) {
          // Shoot through soft wall if out of breach charges
          this.handleShoot(
            botPlayer,
            [botPlayer.x, botPlayer.y + PLAYER_EYE_HEIGHT, botPlayer.z],
            [fwd.x, 0, fwd.z],
            botPlayer.weapon,
            now
          );
        }
      }
    }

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
        stanceH
      );
      let clampedX = resolved.x;
      let clampedZ = resolved.z;
      if (this.mode === 'tactical' && this.roundPhase === 'prep') {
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
      if (actualMoved < speed * dt * 0.22) {
        brain.stuckTicks += 1;
        brain.strafeDir *= -1;
        if (brain.stuckTicks >= 4) {
          brain.stuckTicks = 0;
          brain.repathAt = 0;
          const nX = moveX / moveLen;
          const nZ = moveZ / moveLen;
          const sideSign = brain.strafeDir >= 0 ? 1 : -1;
          brain.escapeDirX = -nZ * sideSign;
          brain.escapeDirZ = nX * sideSign;
          brain.escapeUntil = now + 480;
          botPlayer.crouching = false;
          botPlayer.prone = false;
        }
      } else {
        brain.stuckTicks = 0;
      }
      botPlayer.x = clampedX;
      botPlayer.z = clampedZ;
    } else {
      botPlayer.vx = 0;
      botPlayer.vz = 0;
    }
    botPlayer.y = groundHeightAt(botPlayer.x, botPlayer.z, botPlayer.y, map.boxes, map.ramps);

    const canFireInRound = this.mode === 'classic' || this.roundPhase === 'action';
    if (
      canFireInRound &&
      visibleEnemy &&
      now >= brain.aimReadyAt &&
      visibleEnemy.invulnUntil <= now &&
      botPlayer.reloadingUntil <= now
    ) {
      const spec = WEAPONS[botPlayer.weapon];
      const botFireCadence = spec.fireIntervalMs * (brain.archetype === 'striker' ? 2.9 : 2.1);

      if (brain.archetype === 'marksman') {
        if (botPlayer.windupUntil === 0 && now - botPlayer.lastFireAt > botFireCadence) {
          if (this.botAttacksInWindow < 3) {
            botPlayer.windupUntil = now + 540;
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
      }
    } else {
      botPlayer.windupUntil = 0;
    }
  }

  private fireBotAt(botPlayer: InternalPlayer, target: InternalPlayer, now: number): void {
    const ox = botPlayer.x;
    const oy = botPlayer.y + getEyeHeightForStance(botPlayer.crouching, botPlayer.prone);
    const oz = botPlayer.z;
    const aimH = target.prone ? 0.34 : target.crouching ? 0.82 : 1.15;
    const tx = target.x + (Math.random() - 0.5) * 0.95;
    const ty = target.y + aimH + (Math.random() - 0.5) * 0.45;
    const tz = target.z + (Math.random() - 0.5) * 0.95;
    const dx = tx - ox;
    const dy = ty - oy;
    const dz = tz - oz;
    const len = Math.hypot(dx, dy, dz) || 1;
    this.handleShoot(botPlayer, [ox, oy, oz], [dx / len, dy / len, dz / len], botPlayer.weapon, now);
  }

  public buildSnapshot(now = Date.now()): MatchSnapshot {
    const timeRemainingSec =
      this.mode === 'classic'
        ? this.phase === 'active'
          ? Math.max(0, Math.ceil((this.matchEndsAt - now) / 1000))
          : 0
        : this.phase === 'active'
          ? Math.max(0, Math.ceil((this.phaseEndsAt - now) / 1000))
          : 0;

    const players: PlayerState[] = [];
    for (const p of this.players.values()) {
      players.push({
        id: p.id,
        name: p.name,
        team: p.team,
        isBot: p.isBot,
        archetype: p.archetype,
        operatorId: p.operatorId,
        x: Number(p.x.toFixed(2)),
        y: Number(p.y.toFixed(2)),
        z: Number(p.z.toFixed(2)),
        yaw: Number(p.yaw.toFixed(3)),
        pitch: Number(p.pitch.toFixed(3)),
        vx: Number(p.vx.toFixed(2)),
        vz: Number(p.vz.toFixed(2)),
        crouching: p.crouching,
        prone: p.prone,
        lean: Number(p.lean.toFixed(3)),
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
      });
    }

    const gadgets: DeployedGadgetState[] = this.gadgets
      .filter((g) => g.expiresAt > now && g.hp > 0)
      .map((g) => ({
        id: g.id,
        kind: g.kind,
        operatorId: g.operatorId,
        ownerId: g.ownerId,
        team: g.team,
        x: Number(g.x.toFixed(2)),
        y: Number(g.y.toFixed(2)),
        z: Number(g.z.toFixed(2)),
        yaw: Number(g.yaw.toFixed(3)),
        radius: g.radius,
        hp: g.hp,
        maxHp: g.maxHp,
        chargesLeft: g.chargesLeft,
        armAt: g.armAt,
        expiresAt: g.expiresAt,
      }));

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

    let tactical: TacticalStateSnapshot | undefined;
    if (this.mode === 'tactical') {
      let channelState: TacticalStateSnapshot['channelState'] = null;
      if (this.activeChannel) {
        const chDur = this.activeChannel.action === 'plant' ? TACTICAL_PLANT_MS : TACTICAL_DEFUSE_MS;
        channelState = {
          action: this.activeChannel.action,
          playerId: this.activeChannel.playerId,
          siteId: this.activeChannel.siteId,
          progress: Math.max(0, Math.min(1, (now - this.activeChannel.startedAt) / chDur)),
        };
      }
      tactical = {
        roundNumber: this.roundNumber,
        targetRounds: TACTICAL_TARGET_ROUNDS,
        roundScores: { ...this.roundScores },
        attackingTeam: this.attackingTeam,
        defendingTeam: this.defendingTeam,
        roundPhase: this.roundPhase,
        phaseTimeRemainingSec: Math.max(0, Math.ceil((this.phaseEndsAt - now) / 1000)),
        plantedSiteId: this.plantedSiteId,
        plantPos: this.plantPos ? [...this.plantPos] : null,
        detonateRemainingSec:
          this.plantedSiteId && this.detonateAt > now
            ? Math.max(0, Math.ceil((this.detonateAt - now) / 1000))
            : 0,
        channelState,
        lastRoundOutcome: this.lastRoundOutcome ? { ...this.lastRoundOutcome } : null,
        sonarPulses: this.sonarPulses.filter((s) => s.expiresAt > now),
      };
    }

    return {
      mode: this.mode,
      mapId: this.mapId,
      phase: this.phase,
      matchId: this.matchId,
      timeRemainingSec,
      targetScore: this.mode === 'tactical' ? TACTICAL_TARGET_ROUNDS : TARGET_SCORE,
      teamScores: this.mode === 'tactical' ? { ...this.roundScores } : { ...this.teamScores },
      players,
      pickups: this.pickups.map((p) => ({ ...p })),
      gadgets,
      destructibles: Array.from(this.destructibles.values()).map((d) => ({ ...d })),
      lobby: {
        stage: this.lobbyStage,
        stageTimeRemainingSec:
          this.lobbyStage === 'live'
            ? 0
            : Math.max(0, Math.ceil((this.lobbyStageEndsAt - now) / 1000)),
        winningMapId: this.lobbyStage === 'map_vote' ? this.computeWinningMap() : this.mapId,
        votes,
        humanVoteMapId: firstHumanVote,
      },
      tactical,
      winner: this.winner,
    };
  }
}

function moveLenCheck(x: number, z: number): boolean {
  return x * x + z * z > 0.001;
}

function endPosSafe(pt: [number, number, number]): [number, number, number] {
  return [Number(pt[0].toFixed(2)), Number(pt[1].toFixed(2)), Number(pt[2].toFixed(2))];
}
