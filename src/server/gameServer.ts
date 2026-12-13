import { WebSocket, WebSocketServer } from 'ws';
import type { IncomingMessage } from 'node:http';
import {
  COBALT_SPAWNS,
  CRIMSON_SPAWNS,
  PICKUP_PADS,
  PLAYER_EYE_HEIGHT,
  computeDamageBreakdown,
  groundHeightAt,
  hasLineOfSight,
  rayIntersectsPlayerHitbox,
  raycastArenaWalls,
  resolveHorizontalCollision,
  yawToForward,
} from '../shared/arena.ts';
import {
  WEAPONS,
  type BotArchetype,
  type ClientMessage,
  type EliminationEvent,
  type MatchSnapshot,
  type PickupState,
  type PlayerState,
  type ServerMessage,
  type TeamId,
  type WeaponId,
} from '../shared/types.ts';

const TARGET_TEAM_SIZE = 8; // 8v8 = 16 combatants total
const MATCH_DURATION_SEC = 240;
const TARGET_SCORE = 50;
const RESPAWN_MS = 2600;
const SPAWN_INVULN_MS = 1600;
const PICKUP_RESPAWN_MS = 12000;
const BOT_NAMES_COBALT = [
  'Kestrel-01',
  'Vortex-02',
  'Prism-03',
  'Aegis-04',
  'Cygnus-05',
  'Helios-06',
  'Spectre-07',
  'Nova-08',
];
const BOT_NAMES_CRIMSON = [
  'Pyre-01',
  'Talon-02',
  'Viper-03',
  'Cinder-04',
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
}

interface InternalPlayer extends PlayerState {
  lastFireAt: number;
  ws?: WebSocket;
  bot?: BotBrain;
  spawnIndex: number;
}

export class LaserGameServer {
  private wss: WebSocketServer;
  private players = new Map<string, InternalPlayer>();
  private pickups: PickupState[] = [];
  private teamScores: { cobalt: number; crimson: number } = { cobalt: 0, crimson: 0 };
  private phase: 'active' | 'ended' = 'active';
  private winner: TeamId | 'draw' | undefined = undefined;
  private matchId = 1;
  private matchEndsAt = Date.now() + MATCH_DURATION_SEC * 1000;
  private nextEntitySeq = 1;
  private tickInterval: ReturnType<typeof setInterval> | null = null;
  private lastTickAt = Date.now();
  private botAttackWindowResetAt = 0;
  private botAttacksInWindow = 0;

  constructor(wss: WebSocketServer) {
    this.wss = wss;
    this.initMatch();

    this.wss.on('connection', (ws: WebSocket, _req: IncomingMessage) => {
      this.handleConnection(ws);
    });

    this.tickInterval = setInterval(() => this.tick(), 50);
  }

  public dispose(): void {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
  }

  private initMatch(): void {
    this.teamScores = { cobalt: 0, crimson: 0 };
    this.phase = 'active';
    this.winner = undefined;
    this.matchEndsAt = Date.now() + MATCH_DURATION_SEC * 1000;

    this.pickups = PICKUP_PADS.map((p) => ({
      id: p.id,
      kind: p.kind,
      x: p.x,
      y: p.y,
      z: p.z,
      active: true,
      respawnAt: 0,
    }));

    // Reset existing human players cleanly at spawns
    let cIdx = 0;
    let rIdx = 0;
    for (const player of this.players.values()) {
      if (player.isBot) continue;
      const idx = player.team === 'cobalt' ? cIdx++ : rIdx++;
      this.respawnPlayer(player, idx);
      player.kills = 0;
      player.deaths = 0;
      player.score = 0;
    }

    // Remove old bots and refill to 8v8
    for (const [id, p] of this.players.entries()) {
      if (p.isBot) this.players.delete(id);
    }
    this.rebalanceBots();
  }

  private rebalanceBots(): void {
    const humansCobalt = Array.from(this.players.values()).filter((p) => !p.isBot && p.team === 'cobalt').length;
    const humansCrimson = Array.from(this.players.values()).filter((p) => !p.isBot && p.team === 'crimson').length;

    const neededCobaltBots = Math.max(0, TARGET_TEAM_SIZE - humansCobalt);
    const neededCrimsonBots = Math.max(0, TARGET_TEAM_SIZE - humansCrimson);

    const adjustTeam = (team: TeamId, targetBots: number, names: string[]) => {
      const currentBots = Array.from(this.players.values()).filter((p) => p.isBot && p.team === team);
      if (currentBots.length > targetBots) {
        const toRemove = currentBots.length - targetBots;
        for (let i = 0; i < toRemove; i++) {
          this.players.delete(currentBots[i].id);
        }
      } else if (currentBots.length < targetBots) {
        const archetypes: BotArchetype[] = ['striker', 'bastion', 'striker', 'marksman', 'striker', 'bastion', 'marksman', 'striker'];
        for (let i = currentBots.length; i < targetBots; i++) {
          const id = `bot-${team}-${this.nextEntitySeq++}`;
          const archetype = archetypes[i % archetypes.length];
          const weapon: WeaponId =
            archetype === 'marksman' ? 'rail' : archetype === 'bastion' ? 'scatter' : 'pulse';
          const bot: InternalPlayer = {
            id,
            name: names[i % names.length],
            team,
            isBot: true,
            archetype,
            x: 0,
            y: 0,
            z: 0,
            yaw: 0,
            pitch: 0,
            vx: 0,
            vz: 0,
            hp: 100,
            maxHp: 100,
            shield: archetype === 'bastion' ? 75 : 50,
            maxShield: archetype === 'bastion' ? 75 : 50,
            weapon,
            energy: WEAPONS[weapon].maxEnergy,
            reloadingUntil: 0,
            invulnUntil: 0,
            deadUntil: 0,
            kills: 0,
            deaths: 0,
            score: 0,
            overchargeUntil: 0,
            windupUntil: 0,
            lastFireAt: 0,
            spawnIndex: i,
            bot: {
              archetype,
              strafeDir: i % 2 === 0 ? 1 : -1,
              nextDecisionAt: 0,
              goalX: 0,
              goalZ: 0,
              lastFireAt: 0,
              pendingTargetId: null,
            },
          };
          this.respawnPlayer(bot, i);
          this.players.set(id, bot);
        }
      }
    };

    adjustTeam('cobalt', neededCobaltBots, BOT_NAMES_COBALT);
    adjustTeam('crimson', neededCrimsonBots, BOT_NAMES_CRIMSON);
  }

  private respawnPlayer(player: InternalPlayer, overrideIdx?: number): void {
    const spawns = player.team === 'cobalt' ? COBALT_SPAWNS : CRIMSON_SPAWNS;
    const idx = overrideIdx !== undefined ? overrideIdx % spawns.length : Math.floor(Math.random() * spawns.length);
    const sp = spawns[idx];
    const now = Date.now();
    player.x = sp.x;
    player.y = sp.y;
    player.z = sp.z;
    player.yaw = sp.yaw;
    player.pitch = 0;
    player.vx = 0;
    player.vz = 0;
    player.hp = player.maxHp;
    player.shield = player.maxShield;
    player.energy = WEAPONS[player.weapon].maxEnergy;
    player.reloadingUntil = 0;
    player.invulnUntil = now + SPAWN_INVULN_MS;
    player.deadUntil = 0;
    player.windupUntil = 0;
  }

  private handleConnection(ws: WebSocket): void {
    let joinedPlayerId: string | null = null;

    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(raw)) as ClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'join') {
        if (joinedPlayerId && this.players.has(joinedPlayerId)) {
          const existing = this.players.get(joinedPlayerId)!;
          existing.name = this.sanitizeName(msg.name);
          if (msg.preferredTeam === 'cobalt' || msg.preferredTeam === 'crimson') {
            if (existing.team !== msg.preferredTeam) {
              existing.team = msg.preferredTeam;
              this.respawnPlayer(existing);
              this.rebalanceBots();
            }
          }
          this.sendTo(ws, {
            type: 'welcome',
            playerId: joinedPlayerId,
            snapshot: this.buildSnapshot(),
          });
          return;
        }

        const team = this.pickTeam(msg.preferredTeam);
        const id = `player-${this.nextEntitySeq++}`;
        joinedPlayerId = id;

        const player: InternalPlayer = {
          id,
          name: this.sanitizeName(msg.name),
          team,
          isBot: false,
          archetype: 'striker',
          x: 0,
          y: 0,
          z: 0,
          yaw: 0,
          pitch: 0,
          vx: 0,
          vz: 0,
          hp: 100,
          maxHp: 100,
          shield: 50,
          maxShield: 50,
          weapon: 'pulse',
          energy: WEAPONS.pulse.maxEnergy,
          reloadingUntil: 0,
          invulnUntil: 0,
          deadUntil: 0,
          kills: 0,
          deaths: 0,
          score: 0,
          overchargeUntil: 0,
          windupUntil: 0,
          lastFireAt: 0,
          spawnIndex: 0,
          ws,
        };
        this.respawnPlayer(player, 0);
        this.players.set(id, player);
        this.rebalanceBots();

        this.sendTo(ws, {
          type: 'welcome',
          playerId: id,
          snapshot: this.buildSnapshot(),
        });
        return;
      }

      if (!joinedPlayerId) return;
      const player = this.players.get(joinedPlayerId);
      if (!player) return;

      if (msg.type === 'state') {
        if (this.phase !== 'active' || player.deadUntil > Date.now()) return;
        // Clamp & resolve against arena walls to keep server authoritative on bounds
        const clamped = resolveHorizontalCollision(msg.x, msg.y, msg.z);
        const floorY = groundHeightAt(clamped.x, clamped.z, msg.y);
        player.x = clamped.x;
        player.z = clamped.z;
        player.y = Math.max(floorY, Math.min(8, msg.y));
        player.yaw = Number.isFinite(msg.yaw) ? msg.yaw : player.yaw;
        player.pitch = Number.isFinite(msg.pitch) ? Math.max(-1.45, Math.min(1.45, msg.pitch)) : player.pitch;
        player.vx = Number.isFinite(msg.vx) ? msg.vx : 0;
        player.vz = Number.isFinite(msg.vz) ? msg.vz : 0;
        if (msg.weapon && WEAPONS[msg.weapon] && player.weapon !== msg.weapon) {
          player.weapon = msg.weapon;
          player.energy = Math.min(player.energy, WEAPONS[msg.weapon].maxEnergy);
          if (player.energy <= 0) player.energy = WEAPONS[msg.weapon].maxEnergy;
        }
      } else if (msg.type === 'shoot') {
        this.handleShoot(player, msg.origin, msg.dir, msg.weapon);
      } else if (msg.type === 'reload') {
        const now = Date.now();
        if (player.reloadingUntil <= now && player.deadUntil <= now) {
          const spec = WEAPONS[player.weapon];
          if (player.energy < spec.maxEnergy) {
            player.reloadingUntil = now + spec.reloadMs;
          }
        }
      } else if (msg.type === 'restart') {
        this.matchId += 1;
        this.initMatch();
        this.broadcast({ type: 'snapshot', snapshot: this.buildSnapshot() });
      }
    });

    ws.on('close', () => {
      if (joinedPlayerId) {
        this.players.delete(joinedPlayerId);
        this.rebalanceBots();
      }
    });
  }

  private sanitizeName(raw: string): string {
    const cleaned = (raw || 'Striker').replace(/[^\w\s-]/g, '').trim().slice(0, 16);
    return cleaned || 'Striker';
  }

  private pickTeam(preferred?: TeamId | 'auto'): TeamId {
    if (preferred === 'cobalt' || preferred === 'crimson') return preferred;
    const humansCobalt = Array.from(this.players.values()).filter((p) => !p.isBot && p.team === 'cobalt').length;
    const humansCrimson = Array.from(this.players.values()).filter((p) => !p.isBot && p.team === 'crimson').length;
    return humansCobalt <= humansCrimson ? 'cobalt' : 'crimson';
  }

  private handleShoot(
    shooter: InternalPlayer,
    origin: [number, number, number],
    dir: [number, number, number],
    weaponId: WeaponId
  ): void {
    if (this.phase !== 'active') return;
    const now = Date.now();
    if (shooter.deadUntil > now || shooter.reloadingUntil > now) return;

    const spec = WEAPONS[weaponId] || WEAPONS[shooter.weapon];
    shooter.weapon = spec.id;
    const overcharged = shooter.overchargeUntil > now;
    const minInterval = overcharged ? spec.fireIntervalMs * 0.72 : spec.fireIntervalMs;
    if (now - shooter.lastFireAt < minInterval * 0.85) return;

    if (shooter.energy < spec.energyCost) {
      shooter.reloadingUntil = now + spec.reloadMs;
      return;
    }

    shooter.lastFireAt = now;
    shooter.energy = Math.max(0, shooter.energy - spec.energyCost);
    if (shooter.energy === 0) {
      shooter.reloadingUntil = now + spec.reloadMs;
    }

    // Validate origin is near shooter's authoritative eye position
    const authOx = shooter.x;
    const authOy = shooter.y + PLAYER_EYE_HEIGHT;
    const authOz = shooter.z;
    const ox = Math.hypot(origin[0] - authOx, origin[2] - authOz) < 2.5 ? origin[0] : authOx;
    const oy = Math.abs(origin[1] - authOy) < 1.5 ? origin[1] : authOy;
    const oz = Math.hypot(origin[0] - authOx, origin[2] - authOz) < 2.5 ? origin[2] : authOz;

    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const baseDx = dir[0] / len;
    const baseDy = dir[1] / len;
    const baseDz = dir[2] / len;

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

      for (const candidate of this.players.values()) {
        if (candidate.id === shooter.id || candidate.team === shooter.team) continue;
        if (candidate.deadUntil > now || candidate.invulnUntil > now) continue;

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
          bestDist
        );
        if (t !== null && t < bestDist) {
          bestDist = t;
          hitTarget = candidate;
        }
      }

      const endPoint: [number, number, number] = [
        ox + dx * bestDist,
        oy + dy * bestDist,
        oz + dz * bestDist,
      ];

      this.broadcast({
        type: 'beam',
        beam: {
          id: `beam-${this.nextEntitySeq++}`,
          shooterId: shooter.id,
          team: shooter.team,
          weapon: spec.id,
          from: [ox, oy - 0.14, oz],
          to: endPoint,
          hitPlayerId: hitTarget?.id,
          timestamp: now,
        },
      });

      if (hitTarget) {
        const dmgResult = computeDamageBreakdown(hitTarget.shield, hitTarget.hp, spec.damage);
        hitTarget.shield = dmgResult.shield;
        hitTarget.hp = dmgResult.hp;

        this.broadcast({
          type: 'hit',
          targetId: hitTarget.id,
          attackerId: shooter.id,
          damage: spec.damage,
          remainingHp: hitTarget.hp,
          lethal: dmgResult.lethal,
        });

        if (dmgResult.lethal) {
          hitTarget.deadUntil = now + RESPAWN_MS;
          hitTarget.deaths += 1;
          hitTarget.windupUntil = 0;
          shooter.kills += 1;
          shooter.score += 100;
          this.teamScores[shooter.team] += 1;

          const elimEvent: EliminationEvent = {
            id: `elim-${this.nextEntitySeq++}`,
            killerId: shooter.id,
            killerName: shooter.name,
            killerTeam: shooter.team,
            victimId: hitTarget.id,
            victimName: hitTarget.name,
            victimTeam: hitTarget.team,
            weapon: spec.id,
            timestamp: now,
          };
          this.broadcast({ type: 'elimination', event: elimEvent });

          if (this.teamScores[shooter.team] >= TARGET_SCORE) {
            this.phase = 'ended';
            this.winner = shooter.team;
          }
        } else {
          shooter.score += 15;
        }
      }
    }
  }

  private tick(): void {
    const now = Date.now();
    const dt = Math.min(0.1, (now - this.lastTickAt) / 1000);
    this.lastTickAt = now;

    if (now > this.botAttackWindowResetAt) {
      this.botAttackWindowResetAt = now + 260;
      this.botAttacksInWindow = 0;
    }

    if (this.phase === 'active') {
      if (now >= this.matchEndsAt) {
        this.phase = 'ended';
        if (this.teamScores.cobalt > this.teamScores.crimson) this.winner = 'cobalt';
        else if (this.teamScores.crimson > this.teamScores.cobalt) this.winner = 'crimson';
        else this.winner = 'draw';
      }

      // Respawn pickups
      for (const pickup of this.pickups) {
        if (!pickup.active && now >= pickup.respawnAt) {
          pickup.active = true;
        }
      }

      // Update players (respawns, reloads, pickups, bots)
      for (const player of this.players.values()) {
        if (player.deadUntil > 0 && now >= player.deadUntil) {
          this.respawnPlayer(player);
          continue;
        }
        if (player.deadUntil > now) continue;

        if (player.reloadingUntil > 0 && now >= player.reloadingUntil) {
          player.reloadingUntil = 0;
          player.energy = WEAPONS[player.weapon].maxEnergy;
        }

        // Check pickup collection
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
            this.broadcast({
              type: 'pickup',
              pickupId: pickup.id,
              playerId: player.id,
              kind: pickup.kind,
            });
          }
        }

        if (player.isBot && player.bot) {
          this.updateBot(player, player.bot, dt, now);
        }
      }
    }

    this.broadcast({
      type: 'snapshot',
      snapshot: this.buildSnapshot(),
    });
  }

  private updateBot(botPlayer: InternalPlayer, brain: BotBrain, dt: number, now: number): void {
    // Find nearest visible or closest enemy
    let closestEnemy: InternalPlayer | null = null;
    let closestDist = Infinity;
    let visibleEnemy: InternalPlayer | null = null;
    let visibleDist = Infinity;

    for (const other of this.players.values()) {
      if (other.team === botPlayer.team || other.deadUntil > now) continue;
      const d = Math.hypot(other.x - botPlayer.x, other.z - botPlayer.z);
      if (d < closestDist) {
        closestDist = d;
        closestEnemy = other;
      }
      if (
        d < visibleDist &&
        hasLineOfSight(
          botPlayer.x,
          botPlayer.y + PLAYER_EYE_HEIGHT,
          botPlayer.z,
          other.x,
          other.y + PLAYER_EYE_HEIGHT,
          other.z
        )
      ) {
        visibleDist = d;
        visibleEnemy = other;
      }
    }

    // Archetype-specific goal selection
    if (now >= brain.nextDecisionAt) {
      brain.nextDecisionAt = now + 700 + Math.random() * 600;
      if (Math.random() < 0.35) brain.strafeDir *= -1;

      if (brain.archetype === 'bastion') {
        // Guard center dais or grab shield if low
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
        // Hold elevated catwalk / flank lane
        const sideZ = botPlayer.z >= 0 ? 26 : -26;
        const sideX = botPlayer.team === 'cobalt' ? -5 - Math.random() * 12 : 5 + Math.random() * 12;
        brain.goalX = sideX;
        brain.goalZ = sideZ;
      } else {
        // Striker pursues nearest enemy or overcharge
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

    // Movement vector
    let moveX = 0;
    let moveZ = 0;
    const speed =
      brain.archetype === 'striker' ? 7.6 : brain.archetype === 'marksman' ? 6.0 : 5.5;

    if (visibleEnemy) {
      const toEnemyX = visibleEnemy.x - botPlayer.x;
      const toEnemyZ = visibleEnemy.z - botPlayer.z;
      const dist = Math.hypot(toEnemyX, toEnemyZ) || 1;
      const desiredYaw = Math.atan2(-toEnemyX, -toEnemyZ);
      botPlayer.yaw = desiredYaw;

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
      // If stuck on a wall while patrolling, flip strafe
      if (Math.hypot(resolved.x - botPlayer.x, resolved.z - botPlayer.z) < speed * dt * 0.25) {
        brain.strafeDir *= -1;
        brain.goalX += (Math.random() - 0.5) * 14;
        brain.goalZ += (Math.random() - 0.5) * 14;
      }
      botPlayer.x = resolved.x;
      botPlayer.z = resolved.z;
    } else {
      botPlayer.vx = 0;
      botPlayer.vz = 0;
    }
    botPlayer.y = groundHeightAt(botPlayer.x, botPlayer.z, botPlayer.y);

    // Attack logic with crowd token pool + windup telegraph for marksman
    if (visibleEnemy && visibleEnemy.invulnUntil <= now && botPlayer.reloadingUntil <= now) {
      const spec = WEAPONS[botPlayer.weapon];
      const botFireCadence = spec.fireIntervalMs * (brain.archetype === 'striker' ? 2.4 : 1.7);

      if (brain.archetype === 'marksman') {
        // Marksman shows visible windup laser charge before firing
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
          this.fireBotAt(botPlayer, target);
        }
      } else if (now - botPlayer.lastFireAt > botFireCadence && this.botAttacksInWindow < 4) {
        this.botAttacksInWindow += 1;
        this.fireBotAt(botPlayer, visibleEnemy);
      }
    } else {
      botPlayer.windupUntil = 0;
    }
  }

  private fireBotAt(botPlayer: InternalPlayer, target: InternalPlayer): void {
    const ox = botPlayer.x;
    const oy = botPlayer.y + PLAYER_EYE_HEIGHT;
    const oz = botPlayer.z;
    const tx = target.x + (Math.random() - 0.5) * 0.85;
    const ty = target.y + 1.15 + (Math.random() - 0.5) * 0.45;
    const tz = target.z + (Math.random() - 0.5) * 0.85;
    const dx = tx - ox;
    const dy = ty - oy;
    const dz = tz - oz;
    const len = Math.hypot(dx, dy, dz) || 1;
    this.handleShoot(botPlayer, [ox, oy, oz], [dx / len, dy / len, dz / len], botPlayer.weapon);
  }

  private buildSnapshot(): MatchSnapshot {
    const now = Date.now();
    const timeRemainingSec =
      this.phase === 'active'
        ? Math.max(0, Math.ceil((this.matchEndsAt - now) / 1000))
        : 0;

    const players: PlayerState[] = [];
    for (const p of this.players.values()) {
      players.push({
        id: p.id,
        name: p.name,
        team: p.team,
        isBot: p.isBot,
        archetype: p.archetype,
        x: Number(p.x.toFixed(2)),
        y: Number(p.y.toFixed(2)),
        z: Number(p.z.toFixed(2)),
        yaw: Number(p.yaw.toFixed(3)),
        pitch: Number(p.pitch.toFixed(3)),
        vx: Number(p.vx.toFixed(2)),
        vz: Number(p.vz.toFixed(2)),
        hp: p.hp,
        maxHp: p.maxHp,
        shield: p.shield,
        maxShield: p.maxShield,
        weapon: p.weapon,
        energy: p.energy,
        reloadingUntil: p.reloadingUntil,
        invulnUntil: p.invulnUntil,
        deadUntil: p.deadUntil,
        kills: p.kills,
        deaths: p.deaths,
        score: p.score,
        overchargeUntil: p.overchargeUntil,
        windupUntil: p.windupUntil,
      });
    }

    return {
      phase: this.phase,
      matchId: this.matchId,
      timeRemainingSec,
      targetScore: TARGET_SCORE,
      teamScores: { ...this.teamScores },
      players,
      pickups: this.pickups.map((p) => ({ ...p })),
      winner: this.winner,
    };
  }

  private sendTo(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private broadcast(msg: ServerMessage): void {
    const serialized = JSON.stringify(msg);
    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  }
}

// Keep yawToForward referenced cleanly in shared module tree
void yawToForward;
