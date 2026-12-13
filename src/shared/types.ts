export type TeamId = 'cobalt' | 'crimson';
export type WeaponId = 'pulse' | 'scatter' | 'rail';
export type BotArchetype = 'striker' | 'marksman' | 'bastion';
export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';
export type PickupKind = 'shield' | 'overcharge';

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
    fireIntervalMs: 145,
    damage: 18,
    pellets: 1,
    spreadRad: 0.012,
    range: 75,
    maxEnergy: 24,
    energyCost: 1,
    reloadMs: 950,
  },
  scatter: {
    id: 'scatter',
    name: 'Scatter Prism',
    role: '5-Beam Spread',
    keyHint: '2',
    fireIntervalMs: 520,
    damage: 12,
    pellets: 5,
    spreadRad: 0.075,
    range: 34,
    maxEnergy: 10,
    energyCost: 1,
    reloadMs: 1100,
  },
  rail: {
    id: 'rail',
    name: 'Rail Lance',
    role: 'Precision High-Beam',
    keyHint: '3',
    fireIntervalMs: 850,
    damage: 56,
    pellets: 1,
    spreadRad: 0.001,
    range: 110,
    maxEnergy: 6,
    energyCost: 1,
    reloadMs: 1250,
  },
};

export interface PlayerState {
  id: string;
  name: string;
  team: TeamId;
  isBot: boolean;
  archetype: BotArchetype;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  vx: number;
  vz: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  weapon: WeaponId;
  energy: number;
  reloadingUntil: number;
  invulnUntil: number;
  deadUntil: number;
  kills: number;
  deaths: number;
  score: number;
  overchargeUntil: number;
  windupUntil: number;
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
  winner?: TeamId | 'draw';
}

export type ClientMessage =
  | {
      type: 'join';
      name: string;
      preferredTeam?: TeamId | 'auto';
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
      type: 'restart';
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
      type: 'hit';
      targetId: string;
      attackerId: string;
      damage: number;
      remainingHp: number;
      lethal: boolean;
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
    };
