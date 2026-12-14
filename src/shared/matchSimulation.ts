import {
  COBALT_SPAWNS,
  CRIMSON_SPAWNS,
  OBJECTIVE_SITES,
  PICKUP_PADS,
  PLAYER_CROUCH_EYE_HEIGHT,
  PLAYER_CROUCH_HEIGHT,
  PLAYER_EYE_HEIGHT,
  PLAYER_HEIGHT,
  clampToPrepStagingZone,
  computeDamageBreakdown,
  findObjectiveSiteAt,
  groundHeightAt,
  hasLineOfSight,
  rayIntersectsOrientedBarricade,
  rayIntersectsPlayerHitbox,
  rayIntersectsSphere,
  raycastArenaWalls,
  resolveHorizontalCollision,
  yawToForward,
} from './arena.ts';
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
  type EliminationEvent,
  type GameMode,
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
export const TACTICAL_PREP_MS = 15000;
export const TACTICAL_ACTION_MS = 120000;
export const TACTICAL_ROUND_END_MS = 5000;
export const TACTICAL_DETONATE_MS = 30000;
export const TACTICAL_PLANT_MS = 4000;
export const TACTICAL_DEFUSE_MS = 4500;

const RESPAWN_MS = 2600;
const SPAWN_INVULN_MS = 1600;
const PICKUP_RESPAWN_MS = 12000;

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
  goalZ: number;
  lastFireAt: number;
  pendingTargetId: string | null;
  nextGadgetAt: number;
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

export interface ArenaSimulationSink {
  sendToPlayer: (playerId: string, msg: ServerMessage) => void;
  broadcast: (msg: ServerMessage) => void;
}

export class ArenaSimulation {
  private sink: ArenaSimulationSink;
  private mode: GameMode = 'tactical';
  private players = new Map<string, InternalPlayer>();
  private pickups: PickupState[] = [];
  private gadgets: InternalGadget[] = [];
  private sonarPulses: SonarPingSnapshot[] = [];
  private interactHeld = new Map<string, boolean>();

  private teamScores: { cobalt: number; crimson: number } = { cobalt: 0, crimson: 0 };
  private roundScores: { cobalt: number; crimson: number } = { cobalt: 0, crimson: 0 };
  private phase: 'active' | 'ended' = 'active';
  private winner: TeamId | 'draw' | undefined = undefined;
  private matchId = 1;
  private matchEndsAt = Date.now() + MATCH_DURATION_SEC * 1000;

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

  constructor(sink: ArenaSimulationSink, initialMode: GameMode = 'tactical') {
    this.sink = sink;
    this.mode = initialMode;
    this.initMatch();
  }

  public getMode(): GameMode {
    return this.mode;
  }

  public initMatch(mode?: GameMode): void {
    if (mode) this.mode = mode;
    const now = Date.now();
    this.teamScores = { cobalt: 0, crimson: 0 };
    this.roundScores = { cobalt: 0, crimson: 0 };
    this.phase = 'active';
    this.winner = undefined;
    this.matchEndsAt = now + MATCH_DURATION_SEC * 1000;

    this.roundNumber = 1;
    this.attackingTeam = 'cobalt';
    this.defendingTeam = 'crimson';
    this.lastRoundOutcome = null;

    this.pickups = PICKUP_PADS.map((p) => ({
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
      this.applyOperatorStats(player, player.pendingOperatorId ?? player.operatorId);
      player.pendingOperatorId = undefined;
      this.respawnPlayer(player, idx, now);
    }

    this.rebalanceBots();

    if (this.mode === 'tactical') {
      this.startTacticalRound(now);
    }
  }

  public joinPlayer(
    existingPlayerId: string | null,
    name: string,
    preferredTeam?: TeamId | 'auto',
    mode?: GameMode,
    operatorId?: OperatorId
  ): string {
    const now = Date.now();
    const otherHumanCount = Array.from(this.players.values()).filter(
      (p) => !p.isBot && p.id !== existingPlayerId
    ).length;

    if (otherHumanCount === 0 && !existingPlayerId) {
      this.initMatch(mode ?? this.mode);
    } else if (mode && mode !== this.mode && otherHumanCount === 0) {
      this.mode = mode;
      this.initMatch(mode);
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

    if (msg.type === 'select_operator') {
      if (!isValidOperatorId(msg.operatorId)) return;
      if (this.mode === 'classic' || this.roundPhase === 'prep') {
        this.applyOperatorStats(player, msg.operatorId);
      } else {
        player.pendingOperatorId = msg.operatorId;
      }
      return;
    }

    if (msg.type === 'state') {
      if (this.phase !== 'active' || player.eliminated || player.deadUntil > now) return;
      if (this.mode === 'tactical' && this.roundPhase === 'round_end') return;

      const resolved = resolveHorizontalCollision(msg.x, msg.y, msg.z);
      let nextX = resolved.x;
      const nextZ = resolved.z;
      if (this.mode === 'tactical' && this.roundPhase === 'prep') {
        nextX = clampToPrepStagingZone(nextX, player.team, this.attackingTeam);
      }

      const floorY = groundHeightAt(nextX, nextZ, msg.y);
      player.x = nextX;
      player.z = nextZ;
      player.y = Math.max(floorY, Math.min(8, msg.y));
      player.yaw = Number.isFinite(msg.yaw) ? msg.yaw : player.yaw;
      player.pitch = Number.isFinite(msg.pitch)
        ? Math.max(-1.45, Math.min(1.45, msg.pitch))
        : player.pitch;
      player.vx = Number.isFinite(msg.vx) ? msg.vx : 0;
      player.vz = Number.isFinite(msg.vz) ? msg.vz : 0;
      player.crouching = Boolean(msg.crouching);

      if (msg.weapon && WEAPONS[msg.weapon] && player.weapon !== msg.weapon) {
        player.weapon = msg.weapon;
        player.energy = Math.min(player.energy, WEAPONS[msg.weapon].maxEnergy);
        if (player.energy <= 0) player.energy = WEAPONS[msg.weapon].maxEnergy;
      }
    } else if (msg.type === 'shoot') {
      this.handleShoot(player, msg.origin, msg.dir, msg.weapon, now);
    } else if (msg.type === 'reload') {
      if (player.reloadingUntil <= now && !player.eliminated && player.deadUntil <= now) {
        const spec = WEAPONS[player.weapon];
        if (player.energy < spec.maxEnergy) {
          player.reloadingUntil = now + spec.reloadMs;
        }
      }
    } else if (msg.type === 'gadget') {
      this.handleGadget(player, msg.origin, msg.dir, now);
    } else if (msg.type === 'interact') {
      this.interactHeld.set(playerId, msg.active);
      if (msg.active) {
        this.tryVestCratePickup(player, now);
      } else if (this.activeChannel?.playerId === playerId) {
        this.activeChannel = null;
      }
    } else if (msg.type === 'restart') {
      this.matchId += 1;
      this.initMatch(msg.mode ?? this.mode);
      this.sink.broadcast({ type: 'snapshot', snapshot: this.buildSnapshot(now) });
    }
  }

  public step(now = Date.now()): void {
    const dt = Math.min(0.1, Math.max(0, (now - this.lastTickAt) / 1000));
    this.lastTickAt = now;

    if (now > this.botAttackWindowResetAt) {
      this.botAttackWindowResetAt = now + 260;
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
        this.startTacticalRound(now);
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

      // Check round-ending team eliminations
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
    this.activeChannel = null;
    this.gadgets = [];
    this.sonarPulses = [];
    this.interactHeld.clear();

    for (const pk of this.pickups) {
      pk.active = true;
      pk.respawnAt = 0;
    }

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
          player.bot.nextGadgetAt = now + (isAttacker ? TACTICAL_PREP_MS + 1800 : 1400) + botRank * 450;
          player.bot.channelingObjective = false;
          player.bot.nextDecisionAt = 0;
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
    // 1. Validate ongoing channel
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
        const site = findObjectiveSiteAt(actor!.x, actor!.y, actor!.z);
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

    // 2. Try starting a new channel from any player holding interact
    for (const player of this.players.values()) {
      if (player.eliminated || player.deadUntil > now) continue;
      const holding =
        (player.isBot && player.bot?.channelingObjective) ||
        this.interactHeld.get(player.id) === true;
      if (!holding) continue;

      if (!this.plantedSiteId && player.team === this.attackingTeam && player.jammedUntil <= now) {
        const site = findObjectiveSiteAt(player.x, player.y, player.z);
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

      if (g.kind === 'thermic_charge' && now >= g.armAt) {
        this.detonateThermicCharge(g, now);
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

  private detonateThermicCharge(charge: InternalGadget, now: number): void {
    const owner = this.players.get(charge.ownerId) ?? null;

    // Shatter nearby enemy barricades & deployables
    for (const g of this.gadgets) {
      if (g.id === charge.id || g.team === charge.team) continue;
      if (Math.hypot(g.x - charge.x, g.z - charge.z) <= charge.radius) {
        g.hp = 0;
      }
    }

    // Blast enemies & shatter frontal shields
    for (const target of this.players.values()) {
      if (target.team === charge.team || target.eliminated || target.deadUntil > now) continue;
      if (this.mode === 'tactical' && this.roundPhase !== 'action') continue;
      const d = Math.hypot(target.x - charge.x, target.y - charge.y, target.z - charge.z);
      if (d <= charge.radius) {
        const falloff = Math.max(0.35, 1 - d / (charge.radius * 1.15));
        const dmg = Math.round(78 * falloff);
        target.shieldDurability = 0;
        target.shieldActiveUntil = 0;
        this.applyDirectDamage(target, owner, dmg, 'rail', now);
      }
    }

    this.sink.broadcast({
      type: 'tactical_event',
      kind: 'gadget_trigger',
      team: charge.team,
      playerId: charge.ownerId,
      x: charge.x,
      y: charge.y,
      z: charge.z,
      label: 'Thermic Breach',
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
    // Attackers cannot throw offensive breaches/smoke across into defender zones during prep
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
      const rayMax = raycastArenaWalls(origin[0], actor.y + 0.9, origin[2], fx, 0, fz, dist);
      const safeDist = Math.max(0.75, Math.min(dist, rayMax - 0.5));
      const rawX = actor.x + fx * safeDist;
      const rawZ = actor.z + fz * safeDist;
      const resolved = resolveHorizontalCollision(rawX, actor.y, rawZ, 0.4);
      const y = groundHeightAt(resolved.x, resolved.z, actor.y);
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
          radius: 5.5,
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
        const wallDist = raycastArenaWalls(origin[0], origin[1], origin[2], dx, dy, dz, range);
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
                target.z + fz * 2.2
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
                target.z + fz * 2.0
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
          label: 'Prism Smoke Deployed',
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
              goalZ: 0,
              lastFireAt: 0,
              pendingTargetId: null,
              nextGadgetAt: Date.now() + 2500 + i * 600,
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
    const spawns = player.team === 'cobalt' ? COBALT_SPAWNS : CRIMSON_SPAWNS;
    const idx =
      overrideIdx !== undefined
        ? overrideIdx % spawns.length
        : Math.floor(Math.random() * spawns.length);
    const sp = spawns[idx];
    const spec = OPERATORS[player.operatorId];
    player.x = sp.x;
    player.y = sp.y;
    player.z = sp.z;
    player.yaw = sp.yaw;
    player.pitch = 0;
    player.vx = 0;
    player.vz = 0;
    player.crouching = false;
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
    player.shieldActiveUntil = 0;
    player.shieldDurability = 0;
    player.cloakUntil = 0;
    player.revealedUntil = 0;
    player.jammedUntil = 0;
    player.slowedUntil = 0;
    player.vestArmor = false;
    player.resilienceUntil = 0;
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

    const spec = WEAPONS[weaponId] || WEAPONS[shooter.weapon];
    shooter.weapon = spec.id;
    const overcharged = shooter.overchargeUntil > now;
    const minInterval = overcharged ? spec.fireIntervalMs * 0.72 : spec.fireIntervalMs;
    if (now - shooter.lastFireAt < minInterval * 0.85) return;

    if (shooter.energy < spec.energyCost) {
      shooter.reloadingUntil = now + spec.reloadMs;
      return;
    }

    // Firing breaks Wraith phase cloak
    if (shooter.cloakUntil > now) {
      shooter.cloakUntil = 0;
    }

    shooter.lastFireAt = now;
    shooter.energy = Math.max(0, shooter.energy - spec.energyCost);
    if (shooter.energy === 0) {
      shooter.reloadingUntil = now + spec.reloadMs;
    }

    const eyeH = shooter.crouching ? PLAYER_CROUCH_EYE_HEIGHT : PLAYER_EYE_HEIGHT;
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

      const wallDist = raycastArenaWalls(ox, oy, oz, dx, dy, dz, spec.range);
      let bestDist = wallDist;
      let hitTarget: InternalPlayer | null = null;
      let hitGadget: InternalGadget | null = null;

      // Check enemy destructible gadgets (Holo-Barricade & deployables)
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
        }
      }

      if (allowPvpDamage) {
        for (const candidate of this.players.values()) {
          if (candidate.id === shooter.id || candidate.team === shooter.team) continue;
          if (candidate.eliminated || candidate.deadUntil > now || candidate.invulnUntil > now) continue;

          const hitHeight = candidate.crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_HEIGHT;
          const t = rayIntersectsPlayerHitbox(
            ox,
            oy,
            oz,
            dx,
            dy,
            dz,
            candidate.x,
            candidate.y,
            candidate.z,
            bestDist,
            0.62,
            hitHeight
          );
          if (t !== null && t < bestDist) {
            bestDist = t;
            hitTarget = candidate;
            hitGadget = null;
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

    // Frontal hardlight shield / faceplate absorption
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

    // Cloak shimmer break when hit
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
    bz: number,
    now: number
  ): boolean {
    if (!hasLineOfSight(ax, ay, az, bx, by, bz)) return false;
    const vx = bx - ax;
    const vy = by - ay;
    const vz = bz - az;
    const dist = Math.hypot(vx, vy, vz);
    if (dist < 1e-4) return true;
    const inv = 1 / dist;
    const dx = vx * inv;
    const dy = vy * inv;
    const dz = vz * inv;

    for (const g of this.gadgets) {
      if (g.kind !== 'smoke_cloud' || g.expiresAt <= now) continue;
      const t = rayIntersectsSphere(ax, ay, az, dx, dy, dz, g.x, g.y + 1.4, g.z, g.radius * 0.82, dist);
      if (t !== null) return false;
    }
    return true;
  }

  private updateBot(botPlayer: InternalPlayer, brain: BotBrain, dt: number, now: number): void {
    // 1. Tactical Bot Gadget & Objective Logic
    if (this.mode === 'tactical') {
      const isAttacker = botPlayer.team === this.attackingTeam;

      // Deploy gadget when appropriate
      if (
        botPlayer.gadgetCharges > 0 &&
        now >= botPlayer.gadgetCooldownUntil &&
        now >= brain.nextGadgetAt &&
        botPlayer.jammedUntil <= now
      ) {
        const shouldDeploy =
          (this.roundPhase === 'prep' && !isAttacker) ||
          (this.roundPhase === 'action' && Math.random() < 0.32);
        if (shouldDeploy) {
          const fwd = yawToForward(botPlayer.yaw);
          this.handleGadget(
            botPlayer,
            [botPlayer.x, botPlayer.y + PLAYER_EYE_HEIGHT, botPlayer.z],
            [fwd.x, -0.05, fwd.z],
            now
          );
          brain.nextGadgetAt = now + 7500 + Math.random() * 4500;
        } else {
          brain.nextGadgetAt = now + 2200;
        }
      }

      // Check objective channeling for bots during Action phase
      if (this.roundPhase === 'action') {
        if (!this.plantedSiteId && isAttacker && !this.activeChannel && botPlayer.jammedUntil <= now) {
          const site = findObjectiveSiteAt(botPlayer.x, botPlayer.y, botPlayer.z);
          if (site) {
            const enemyNear = Array.from(this.players.values()).some(
              (o) =>
                o.team !== botPlayer.team &&
                !o.eliminated &&
                o.deadUntil <= now &&
                Math.hypot(o.x - botPlayer.x, o.z - botPlayer.z) < 9.5
            );
            if (!enemyNear) {
              brain.channelingObjective = true;
              botPlayer.crouching = true;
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
            botPlayer.vx = 0;
            botPlayer.vz = 0;
            return;
          }
        }

        if (brain.channelingObjective && this.activeChannel?.playerId === botPlayer.id) {
          botPlayer.crouching = true;
          botPlayer.vx = 0;
          botPlayer.vz = 0;
          return;
        }
        brain.channelingObjective = false;
        botPlayer.crouching = false;
      }
    }

    // 2. Target Scanning (respects cloak & smoke LOS)
    let closestEnemy: InternalPlayer | null = null;
    let closestDist = Infinity;
    let visibleEnemy: InternalPlayer | null = null;
    let visibleDist = Infinity;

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
        d < visibleDist &&
        this.hasLineOfSightWithSmoke(
          botPlayer.x,
          botPlayer.y + PLAYER_EYE_HEIGHT,
          botPlayer.z,
          other.x,
          other.y + (other.crouching ? PLAYER_CROUCH_EYE_HEIGHT : PLAYER_EYE_HEIGHT),
          other.z,
          now
        )
      ) {
        visibleDist = d;
        visibleEnemy = other;
      }
    }

    // 3. Decision / Goal Pathing
    if (now >= brain.nextDecisionAt) {
      brain.nextDecisionAt = now + 700 + Math.random() * 600;
      if (Math.random() < 0.35) brain.strafeDir *= -1;

      if (this.mode === 'tactical') {
        const isAttacker = botPlayer.team === this.attackingTeam;
        const primarySite = OBJECTIVE_SITES[botPlayer.spawnIndex % OBJECTIVE_SITES.length];
        if (this.roundPhase === 'prep') {
          if (isAttacker) {
            const stageX = this.attackingTeam === 'cobalt' ? -21 : 21;
            const lanes = [-24, -15, -7, 7, 15, 24, -19, 19];
            brain.goalX = stageX + (Math.random() - 0.5) * 4;
            brain.goalZ = lanes[botPlayer.spawnIndex % lanes.length];
          } else {
            brain.goalX = primarySite.x + (Math.random() - 0.5) * 9;
            brain.goalZ = primarySite.z + (Math.random() - 0.5) * 9;
          }
        } else if (this.plantedSiteId && this.plantPos) {
          brain.goalX = this.plantPos[0] + (isAttacker ? (Math.random() - 0.5) * 6 : 0);
          brain.goalZ = this.plantPos[2] + (isAttacker ? (Math.random() - 0.5) * 6 : 0);
        } else if (isAttacker) {
          brain.goalX = primarySite.x + (Math.random() - 0.5) * 4;
          brain.goalZ = primarySite.z + (Math.random() - 0.5) * 4;
        } else if (closestEnemy && closestDist < 16) {
          brain.goalX = closestEnemy.x;
          brain.goalZ = closestEnemy.z;
        } else {
          brain.goalX = primarySite.x + (Math.random() - 0.5) * 8;
          brain.goalZ = primarySite.z + (Math.random() - 0.5) * 8;
        }
      } else {
        if (brain.archetype === 'bastion') {
          if (botPlayer.shield < 20) {
            const shieldPad = this.pickups.find((p) => p.active && p.kind === 'shield');
            if (shieldPad) {
              brain.goalX = shieldPad.x;
              brain.goalZ = shieldPad.z;
            } else {
              brain.goalX = (Math.random() - 0.5) * 8;
              brain.goalZ = (Math.random() - 0.5) * 8;
            }
          } else {
            const angle = Math.random() * Math.PI * 2;
            brain.goalX = Math.cos(angle) * 6;
            brain.goalZ = Math.sin(angle) * 6;
          }
        } else if (brain.archetype === 'marksman') {
          const sideZ = botPlayer.z >= 0 ? 26 : -26;
          const sideX = botPlayer.team === 'cobalt' ? -5 - Math.random() * 12 : 5 + Math.random() * 12;
          brain.goalX = sideX;
          brain.goalZ = sideZ;
        } else {
          const overPad = this.pickups.find((p) => p.active && p.kind === 'overcharge');
          if (overPad && Math.hypot(overPad.x - botPlayer.x, overPad.z - botPlayer.z) < 12) {
            brain.goalX = overPad.x;
            brain.goalZ = overPad.z;
          } else if (closestEnemy) {
            brain.goalX = closestEnemy.x;
            brain.goalZ = closestEnemy.z;
          }
        }
      }
    }

    let moveX = 0;
    let moveZ = 0;
    const baseBotSpeed =
      brain.archetype === 'striker' ? 7.6 : brain.archetype === 'marksman' ? 6.0 : 5.5;
    const speed =
      baseBotSpeed *
      OPERATORS[botPlayer.operatorId].speedMultiplier *
      (botPlayer.slowedUntil > now ? 0.55 : 1);

    if (visibleEnemy && (this.mode === 'classic' || this.roundPhase === 'action')) {
      const toEnemyX = visibleEnemy.x - botPlayer.x;
      const toEnemyZ = visibleEnemy.z - botPlayer.z;
      const dist = Math.hypot(toEnemyX, toEnemyZ) || 1;
      botPlayer.yaw = Math.atan2(-toEnemyX, -toEnemyZ);

      const idealMin = brain.archetype === 'marksman' ? 18 : brain.archetype === 'bastion' ? 6 : 9;
      const idealMax = brain.archetype === 'marksman' ? 34 : brain.archetype === 'bastion' ? 14 : 18;

      const fwdX = toEnemyX / dist;
      const fwdZ = toEnemyZ / dist;
      const rightX = -fwdZ;
      const rightZ = fwdX;

      if (dist > idealMax) {
        moveX += fwdX;
        moveZ += fwdZ;
      } else if (dist < idealMin) {
        moveX -= fwdX * 0.7;
        moveZ -= fwdZ * 0.7;
      }
      moveX += rightX * brain.strafeDir * 0.8;
      moveZ += rightZ * brain.strafeDir * 0.8;
    } else {
      const toGoalX = brain.goalX - botPlayer.x;
      const toGoalZ = brain.goalZ - botPlayer.z;
      const dist = Math.hypot(toGoalX, toGoalZ);
      if (dist > 1.2) {
        moveX = toGoalX / dist;
        moveZ = toGoalZ / dist;
        botPlayer.yaw = Math.atan2(-moveX, -moveZ);
      }
    }

    const moveLen = Math.hypot(moveX, moveZ);
    if (moveLen > 0.01) {
      botPlayer.vx = (moveX / moveLen) * speed;
      botPlayer.vz = (moveZ / moveLen) * speed;
      const nextX = botPlayer.x + botPlayer.vx * dt;
      const nextZ = botPlayer.z + botPlayer.vz * dt;
      const resolved = resolveHorizontalCollision(nextX, botPlayer.y, nextZ);
      let clampedX = resolved.x;
      if (this.mode === 'tactical' && this.roundPhase === 'prep') {
        clampedX = clampToPrepStagingZone(clampedX, botPlayer.team, this.attackingTeam);
      }
      if (Math.hypot(clampedX - botPlayer.x, resolved.z - botPlayer.z) < speed * dt * 0.25) {
        brain.strafeDir *= -1;
        brain.goalX += (Math.random() - 0.5) * 14;
        brain.goalZ += (Math.random() - 0.5) * 14;
      }
      botPlayer.x = clampedX;
      botPlayer.z = resolved.z;
    } else {
      botPlayer.vx = 0;
      botPlayer.vz = 0;
    }
    botPlayer.y = groundHeightAt(botPlayer.x, botPlayer.z, botPlayer.y);

    const canFireInRound = this.mode === 'classic' || this.roundPhase === 'action';
    if (
      canFireInRound &&
      visibleEnemy &&
      visibleEnemy.invulnUntil <= now &&
      botPlayer.reloadingUntil <= now
    ) {
      const spec = WEAPONS[botPlayer.weapon];
      const botFireCadence = spec.fireIntervalMs * (brain.archetype === 'striker' ? 2.4 : 1.7);

      if (brain.archetype === 'marksman') {
        if (botPlayer.windupUntil === 0 && now - botPlayer.lastFireAt > botFireCadence) {
          if (this.botAttacksInWindow < 4) {
            botPlayer.windupUntil = now + 480;
            brain.pendingTargetId = visibleEnemy.id;
            this.botAttacksInWindow += 1;
          }
        } else if (botPlayer.windupUntil > 0 && now >= botPlayer.windupUntil) {
          botPlayer.windupUntil = 0;
          const target =
            (brain.pendingTargetId && this.players.get(brain.pendingTargetId)) || visibleEnemy;
          this.fireBotAt(botPlayer, target, now);
        }
      } else if (now - botPlayer.lastFireAt > botFireCadence && this.botAttacksInWindow < 4) {
        this.botAttacksInWindow += 1;
        this.fireBotAt(botPlayer, visibleEnemy, now);
      }
    } else {
      botPlayer.windupUntil = 0;
    }
  }

  private fireBotAt(botPlayer: InternalPlayer, target: InternalPlayer, now: number): void {
    const ox = botPlayer.x;
    const oy = botPlayer.y + PLAYER_EYE_HEIGHT;
    const oz = botPlayer.z;
    const aimH = target.crouching ? 0.85 : 1.15;
    const tx = target.x + (Math.random() - 0.5) * 0.85;
    const ty = target.y + aimH + (Math.random() - 0.5) * 0.45;
    const tz = target.z + (Math.random() - 0.5) * 0.85;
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
      phase: this.phase,
      matchId: this.matchId,
      timeRemainingSec,
      targetScore: this.mode === 'tactical' ? TACTICAL_TARGET_ROUNDS : TARGET_SCORE,
      teamScores: this.mode === 'tactical' ? { ...this.roundScores } : { ...this.teamScores },
      players,
      pickups: this.pickups.map((p) => ({ ...p })),
      gadgets,
      tactical,
      winner: this.winner,
    };
  }
}

function endPosSafe(pt: [number, number, number]): [number, number, number] {
  return [Number(pt[0].toFixed(2)), Number(pt[1].toFixed(2)), Number(pt[2].toFixed(2))];
}
