import type { OperatorId } from './operators.ts';

export type TeamId = 'cobalt' | 'crimson';
export type WeaponId = 'pulse' | 'scatter' | 'rail';
export type BotArchetype = 'striker' | 'marksman' | 'bastion';
export type GamePhase = 'title' | 'operators' | 'range' | 'lobby' | 'playing' | 'paused' | 'gameover';
export type PickupKind = 'shield' | 'overcharge';

export type GameMode = 'tactical' | 'classic';
export type TacticalSide = 'attackers' | 'defenders';
export type RoundPhase = 'prep' | 'action' | 'round_end';
export type RoundWinReason = 'elimination' | 'detonated' | 'defused' | 'time_expired';
export type LobbyStage = 'map_vote' | 'deploy_select' | 'live';

export type MapId = 'annex' | 'foundry' | 'estate' | 'labyrinth';

export type GadgetKind =
  | 'thermic_charge'
  | 'breach_charge'
  | 'vest_crate'
  | 'disruptor_node'
  | 'arc_coil'
  | 'interceptor_pylon'
  | 'smoke_cloud'
  | 'holo_barricade'
  | 'stasis_anchor';

export type TacticalEventKind =
  | 'round_start'
  | 'action_start'
  | 'planted'
  | 'defused'
  | 'detonated'
  | 'round_end'
  | 'gadget_deploy'
  | 'gadget_trigger'
  | 'sonar_ping'
  | 'heal'
  | 'vest_pickup'
  | 'shield_block'
  | 'glass_break'
  | 'wall_breach'
  | 'rappel';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  role: string;
  keyHint: string;
  fireIntervalMs: number;
  damage: number;
  pellets: number;
  spreadRad: number;
  range: number;
  maxEnergy: number;
  energyCost: number;
  reloadMs: number;
}

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  pulse: {
    id: 'pulse',
    name: 'Pulse Carbine',
    role: 'Rapid Auto',
    keyHint: '1',
    fireIntervalMs: 175,
    damage: 16,
    pellets: 1,
    spreadRad: 0.013,
    range: 72,
    maxEnergy: 24,
    energyCost: 1,
    reloadMs: 1050,
  },
  scatter: {
    id: 'scatter',
    name: 'Scatter Prism',
    role: '5-Beam Spread',
    keyHint: '2',
    fireIntervalMs: 600,
    damage: 11,
    pellets: 5,
    spreadRad: 0.075,
    range: 30,
    maxEnergy: 10,
    energyCost: 1,
    reloadMs: 1200,
  },
  rail: {
    id: 'rail',
    name: 'Rail Lance',
    role: 'Precision High-Beam',
    keyHint: '3',
    fireIntervalMs: 960,
    damage: 52,
    pellets: 1,
    spreadRad: 0.001,
    range: 105,
    maxEnergy: 6,
    energyCost: 1,
    reloadMs: 1350,
  },
};

export interface PlayerState {
  id: string;
  name: string;
  team: TeamId;
  isBot: boolean;
  archetype: BotArchetype;
  operatorId: OperatorId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  vx: number;
  vz: number;
  crouching: boolean;
  prone: boolean;
  lean: number;
  rappelling: boolean;
  rappelAnchorId: string | null;
  selectedSpawnId: string | null;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  weapon: WeaponId;
  energy: number;
  reloadingUntil: number;
  invulnUntil: number;
  deadUntil: number;
  eliminated: boolean;
  kills: number;
  deaths: number;
  score: number;
  overchargeUntil: number;
  windupUntil: number;
  gadgetCharges: number;
  maxGadgetCharges: number;
  gadgetCooldownUntil: number;
  breachCharges: number;
  maxBreachCharges: number;
  breachCooldownUntil: number;
  shieldActiveUntil: number;
  shieldDurability: number;
  cloakUntil: number;
  revealedUntil: number;
  jammedUntil: number;
  slowedUntil: number;
  vestArmor: boolean;
  resilienceUntil: number;
}

export interface PickupState {
  id: string;
  kind: PickupKind;
  x: number;
  y: number;
  z: number;
  active: boolean;
  respawnAt: number;
}

export interface DestructibleState {
  id: string;
  kind: 'glass' | 'soft_wall';
  hp: number;
  maxHp: number;
  broken: boolean;
}

export interface DeployedGadgetState {
  id: string;
  kind: GadgetKind;
  operatorId: OperatorId;
  ownerId: string;
  team: TeamId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  radius: number;
  hp: number;
  maxHp: number;
  chargesLeft: number;
  armAt: number;
  expiresAt: number;
}

export interface SonarPingSnapshot {
  id: string;
  team: TeamId;
  x: number;
  z: number;
  radius: number;
  expiresAt: number;
}

export interface TacticalChannelSnapshot {
  action: 'plant' | 'defuse';
  playerId: string;
  siteId: string;
  progress: number;
}

export interface RoundOutcomeSnapshot {
  roundNumber: number;
  winnerTeam: TeamId;
  winnerSide: TacticalSide;
  reason: RoundWinReason;
}

export interface TacticalStateSnapshot {
  roundNumber: number;
  targetRounds: number;
  roundScores: {
    cobalt: number;
    crimson: number;
  };
  attackingTeam: TeamId;
  defendingTeam: TeamId;
  roundPhase: RoundPhase;
  phaseTimeRemainingSec: number;
  plantedSiteId: string | null;
  plantPos: [number, number, number] | null;
  detonateRemainingSec: number;
  channelState: TacticalChannelSnapshot | null;
  lastRoundOutcome: RoundOutcomeSnapshot | null;
  sonarPulses: SonarPingSnapshot[];
}

export interface MapVoteTally {
  mapId: MapId;
  votes: number;
  voterNames: string[];
}

export interface LobbyStateSnapshot {
  stage: LobbyStage;
  stageTimeRemainingSec: number;
  winningMapId: MapId;
  votes: MapVoteTally[];
  humanVoteMapId: MapId | null;
}

export interface BeamEvent {
  id: string;
  shooterId: string;
  team: TeamId;
  weapon: WeaponId;
  from: [number, number, number];
  to: [number, number, number];
  hitPlayerId?: string;
  timestamp: number;
}

export interface ExplosionEvent {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  team: TeamId;
  kind: 'breach' | 'thermic' | 'charge';
  timestamp: number;
}

export interface EliminationEvent {
  id: string;
  killerId: string;
  killerName: string;
  killerTeam: TeamId;
  victimId: string;
  victimName: string;
  victimTeam: TeamId;
  weapon: WeaponId;
  timestamp: number;
}

export interface MatchSnapshot {
  mode: GameMode;
  mapId: MapId;
  phase: 'active' | 'ended';
  matchId: number;
  timeRemainingSec: number;
  targetScore: number;
  teamScores: {
    cobalt: number;
    crimson: number;
  };
  players: PlayerState[];
  pickups: PickupState[];
  gadgets: DeployedGadgetState[];
  destructibles: DestructibleState[];
  lobby: LobbyStateSnapshot;
  tactical?: TacticalStateSnapshot;
  winner?: TeamId | 'draw';
}

export type ClientMessage =
  | {
      type: 'join';
      name: string;
      preferredTeam?: TeamId | 'auto';
      mode?: GameMode;
      operatorId?: OperatorId;
      mapId?: MapId;
      useSiegeLobby?: boolean;
    }
  | {
      type: 'vote_map';
      mapId: MapId;
      lockNow?: boolean;
    }
  | {
      type: 'select_spawn';
      spawnId: string;
    }
  | {
      type: 'ready_deploy';
    }
  | {
      type: 'select_operator';
      operatorId: OperatorId;
    }
  | {
      type: 'state';
      x: number;
      y: number;
      z: number;
      yaw: number;
      pitch: number;
      vx: number;
      vz: number;
      weapon: WeaponId;
      crouching?: boolean;
      prone?: boolean;
      lean?: number;
      rappelling?: boolean;
      rappelAnchorId?: string | null;
    }
  | {
      type: 'shoot';
      origin: [number, number, number];
      dir: [number, number, number];
      weapon: WeaponId;
    }
  | {
      type: 'reload';
    }
  | {
      type: 'gadget';
      origin: [number, number, number];
      dir: [number, number, number];
    }
  | {
      type: 'breach_charge';
      origin: [number, number, number];
      dir: [number, number, number];
    }
  | {
      type: 'interact';
      active: boolean;
    }
  | {
      type: 'restart';
      mode?: GameMode;
      mapId?: MapId;
      useSiegeLobby?: boolean;
    };

export type ServerMessage =
  | {
      type: 'welcome';
      playerId: string;
      snapshot: MatchSnapshot;
    }
  | {
      type: 'snapshot';
      snapshot: MatchSnapshot;
    }
  | {
      type: 'beam';
      beam: BeamEvent;
    }
  | {
      type: 'explosion';
      explosion: ExplosionEvent;
    }
  | {
      type: 'hit';
      targetId: string;
      attackerId: string;
      damage: number;
      remainingHp: number;
      lethal: boolean;
      remainingShield?: number;
      shieldBroken?: boolean;
    }
  | {
      type: 'elimination';
      event: EliminationEvent;
    }
  | {
      type: 'pickup';
      pickupId: string;
      playerId: string;
      kind: PickupKind;
    }
  | {
      type: 'tactical_event';
      kind: TacticalEventKind;
      team?: TeamId;
      playerId?: string;
      x?: number;
      y?: number;
      z?: number;
      label?: string;
    };
