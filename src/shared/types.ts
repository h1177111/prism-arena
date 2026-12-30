import type { OperatorId } from './operators.ts';
import type { BarrelId, GripId, HitZone, SightId, WeaponAttachments } from './gunplay.ts';
import type { CameraState, DroneState, DroneVent, SurfaceMaterial } from './intel.ts';
import type {
  BotDifficulty,
  CustomMatchRules,
  PlaylistType,
  TacticalObjectiveMode,
} from './progression.ts';

export type { BarrelId, GripId, HitZone, SightId, WeaponAttachments } from './gunplay.ts';
export type { CameraState, DroneState, DroneVent, SurfaceMaterial } from './intel.ts';
export type {
  BotDifficulty,
  CustomMatchRules,
  PlaylistType,
  TacticalObjectiveMode,
} from './progression.ts';

export type TeamId = 'cobalt' | 'crimson';
export type WeaponId = 'pulse' | 'scatter' | 'rail' | 'sidearm';
export type BotArchetype = 'striker' | 'marksman' | 'bastion';
export type GamePhase = 'title' | 'operators' | 'range' | 'lobby' | 'playing' | 'paused' | 'gameover';
export type PickupKind = 'shield' | 'overcharge';

export type GameMode = 'tactical' | 'classic';
export type TacticalSide = 'attackers' | 'defenders';
export type RoundPhase = 'prep' | 'action' | 'round_end';
export type RoundWinReason =
  | 'elimination'
  | 'detonated'
  | 'defused'
  | 'time_expired'
  | 'zone_secured'
  | 'hostage_extracted'
  | 'surrender';
export type LobbyStage = 'map_vote' | 'operator_ban' | 'deploy_select' | 'live';
export type SecondaryGadgetId =
  | 'breach_charge'
  | 'hard_breach_charge'
  | 'smoke_canister'
  | 'frag_grenade'
  | 'flash_grenade'
  | 'claymore'
  | 'impact_charge'
  | 'barbed_wire'
  | 'deploy_shield';

export type MapId = 'annex' | 'foundry' | 'estate' | 'labyrinth' | 'harbor' | 'observatory';

export type GadgetKind =
  | 'thermic_charge'
  | 'breach_charge'
  | 'vest_crate'
  | 'disruptor_node'
  | 'arc_coil'
  | 'interceptor_pylon'
  | 'smoke_cloud'
  | 'holo_barricade'
  | 'stasis_anchor'
  | 'shock_clamp'
  | 'trip_mine'
  | 'cryo_valve'
  | 'barbed_wire'
  | 'deploy_shield'
  | 'claymore'
  | 'frag_grenade'
  | 'flash_grenade'
  | 'emp_orb'
  | 'breach_mortar';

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
  | 'rappel'
  | 'wall_reinforce'
  | 'wall_reinforced_block'
  | 'barricade_deploy'
  | 'melee'
  | 'downed'
  | 'revive'
  | 'ping'
  | 'cam_scan'
  | 'operator_banned'
  | 'sites_discovered'
  | 'defuser_dropped'
  | 'defuser_picked_up'
  | 'defender_runout'
  | 'side_swap'
  | 'overtime'
  | 'rematch_start'
  | 'wall_hole'
  | 'hatch_break'
  | 'hatch_reinforce'
  | 'light_break'
  | 'impact_breach'
  | 'friendly_fire_penalty'
  | 'rappel_window_entry'
  | 'self_revive'
  | 'drone_destroyed'
  | 'camera_destroyed'
  | 'camera_placed'
  | 'opponent_identified'
  | 'barbed_wire_rustle'
  | 'gadget_pickup'
  | 'emp_disable'
  | 'electrified_destroy'
  | 'flash_blind'
  | 'zone_secured'
  | 'zone_contested'
  | 'hostage_picked_up'
  | 'hostage_dropped'
  | 'hostage_extracted'
  | 'surrender';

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
    role: 'Tactical Carbine',
    keyHint: '1',
    fireIntervalMs: 205,
    damage: 14,
    pellets: 1,
    spreadRad: 0.018,
    range: 72,
    maxEnergy: 26,
    energyCost: 1,
    reloadMs: 1250,
  },
  scatter: {
    id: 'scatter',
    name: 'Scatter Prism',
    role: '5-Pellet Breacher',
    keyHint: '2',
    fireIntervalMs: 720,
    damage: 9,
    pellets: 5,
    spreadRad: 0.072,
    range: 28,
    maxEnergy: 8,
    energyCost: 1,
    reloadMs: 1400,
  },
  rail: {
    id: 'rail',
    name: 'Rail Lance',
    role: 'Precision DMR',
    keyHint: '3',
    fireIntervalMs: 1120,
    damage: 44,
    pellets: 1,
    spreadRad: 0.0025,
    range: 105,
    maxEnergy: 6,
    energyCost: 1,
    reloadMs: 1500,
  },
  sidearm: {
    id: 'sidearm',
    name: 'Flux-9 Sidearm',
    role: 'Tactical Sidearm',
    keyHint: '4',
    fireIntervalMs: 175,
    damage: 24,
    pellets: 1,
    spreadRad: 0.014,
    range: 46,
    maxEnergy: 15,
    energyCost: 1,
    reloadMs: 1700,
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
  rappelInverted?: boolean;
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
  reinforcements: number;
  downed: boolean;
  downedUntil: number;
  hidden?: boolean;
  disconnected?: boolean;
  secondaryGadget?: SecondaryGadgetId;
  plants?: number;
  defuses?: number;
  outsideDetected?: boolean;
  attachments?: WeaponAttachments;
  reverseFriendlyFire?: boolean;
  stanching?: boolean;
  chambered?: boolean;
  droneCharges?: number;
  placeableCameras?: number;
  flashedUntil?: number;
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

export type HoleShape = 'bullet' | 'melee' | 'shotgun' | 'impact' | 'breach' | 'hard_breach';

export interface WallHole {
  id: string;
  u: number;
  v: number;
  radiusU: number;
  radiusV: number;
  shape: HoleShape;
}

export interface DestructibleState {
  id: string;
  kind: 'glass' | 'soft_wall' | 'soft_floor' | 'hatch' | 'barricade' | 'light_prop';
  hp: number;
  maxHp: number;
  broken: boolean;
  reinforced?: boolean;
  holes?: WallHole[];
  meleeHits?: number;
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
  attachedBoxId?: string;
}

export interface SonarPingSnapshot {
  id: string;
  team: TeamId;
  x: number;
  z: number;
  radius: number;
  expiresAt: number;
}

export interface TacticalPingSnapshot {
  id: string;
  team: TeamId;
  playerId: string;
  kind: 'yellow' | 'red';
  x: number;
  y: number;
  z: number;
  label?: string;
  expiresAt: number;
}

export interface TacticalChannelSnapshot {
  action: 'plant' | 'defuse' | 'reinforce' | 'barricade' | 'revive' | 'self_revive' | 'hostage_pickup';
  playerId: string;
  siteId: string;
  progress: number;
}

export interface RoundOutcomeSnapshot {
  roundNumber: number;
  winnerTeam: TeamId;
  winnerSide: TacticalSide;
  reason: RoundWinReason;
  isSideSwapNext?: boolean;
  isOvertimeNext?: boolean;
  isMatchPoint?: boolean;
  roundMvpName?: string;
}

export interface TacticalSiteSnapshot {
  id: string;
  code: 'A' | 'B';
  label: string;
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface TacticalStateSnapshot {
  roundNumber: number;
  targetRounds: number;
  winTargetRounds: number;
  overtime: boolean;
  roundScores: {
    cobalt: number;
    crimson: number;
  };
  attackingTeam: TeamId;
  defendingTeam: TeamId;
  roundPhase: RoundPhase;
  phaseTimeRemainingSec: number;
  activeSitePairId: string;
  activeSites: TacticalSiteSnapshot[];
  objectivesDiscovered: boolean;
  defuserCarrierId: string | null;
  droppedDefuserPos: [number, number, number] | null;
  repickLocked: boolean;
  plantedSiteId: string | null;
  plantPos: [number, number, number] | null;
  detonateRemainingSec: number;
  channelState: TacticalChannelSnapshot | null;
  lastRoundOutcome: RoundOutcomeSnapshot | null;
  roundHistory: RoundOutcomeSnapshot[];
  rematchVotes: {
    yes: number;
    needed: number;
    voterIds: string[];
  };
  defenderRunoutIds: string[];
  defenderReinforcementPool: number;
  drones: DroneState[];
  cameras: CameraState[];
  identifiedEnemyIds: string[];
  sonarPulses: SonarPingSnapshot[];
  pings: TacticalPingSnapshot[];
  objectiveMode?: TacticalObjectiveMode;
  playlist?: PlaylistType;
  secureZone?: {
    siteId: string;
    x: number;
    y: number;
    z: number;
    radius: number;
    progress: number;
    contested: boolean;
    securingTeam: TeamId | null;
  } | null;
  hostage?: {
    x: number;
    y: number;
    z: number;
    carrierId: string | null;
    status: 'waiting' | 'escorted' | 'extracted';
    extractPos: [number, number, number];
    extractRadius: number;
  } | null;
  surrenderVotes?: {
    team: TeamId;
    yes: number;
    needed: number;
    voterIds: string[];
  } | null;
}

export interface MapVoteTally {
  mapId: MapId;
  votes: number;
  voterNames: string[];
}

export interface SiteVoteTally {
  pairId: string;
  label: string;
  floorLabel: string;
  votes: number;
  locked: boolean;
}

export interface LobbyStateSnapshot {
  stage: LobbyStage;
  stageTimeRemainingSec: number;
  winningMapId: MapId;
  votes: MapVoteTally[];
  humanVoteMapId: MapId | null;
  bannedOperators: OperatorId[];
  banVotes: {
    attacker: Record<string, number>;
    defender: Record<string, number>;
  };
  humanBanVote: OperatorId | null;
  siteVotes: SiteVoteTally[];
  selectedSitePairId: string;
}

export type ReportReason = 'toxic_chat' | 'cheating' | 'griefing';

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  team: TeamId;
  channel: 'team' | 'all';
  text: string;
  timestamp: number;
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
  kind: 'breach' | 'thermic' | 'charge' | 'impact';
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
  headshot?: boolean;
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
  roomCode?: string;
  isPrivate?: boolean;
  hostPlayerId?: string | null;
  roomLocked?: boolean;
  rules?: CustomMatchRules;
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
      roomCode?: string;
      reconnectToken?: string;
      createPrivate?: boolean;
      customRules?: Partial<CustomMatchRules>;
    }
  | {
      type: 'room_control';
      action: 'kick' | 'swap_team' | 'start_match' | 'lock_room' | 'set_map' | 'set_mode' | 'set_rules';
      targetPlayerId?: string;
      mapId?: MapId;
      mode?: GameMode;
      locked?: boolean;
      customRules?: Partial<CustomMatchRules>;
    }
  | {
      type: 'ping_rtt';
      seq: number;
      clientTime: number;
    }
  | {
      type: 'vote_map';
      mapId: MapId;
      lockNow?: boolean;
    }
  | {
      type: 'ban_operator';
      operatorId: OperatorId;
      lockNow?: boolean;
    }
  | {
      type: 'select_site';
      pairId: string;
    }
  | {
      type: 'select_loadout';
      weapon?: WeaponId;
      secondaryGadget?: SecondaryGadgetId;
      attachments?: Partial<WeaponAttachments>;
    }
  | {
      type: 'rappel_action';
      action: 'toggle_invert' | 'window_entry' | 'corner_wrap';
      targetAnchorId?: string;
      windowId?: string;
    }
  | {
      type: 'drop_defuser';
    }
  | {
      type: 'rematch_vote';
      vote: boolean;
    }
  | {
      type: 'surrender_vote';
      vote: boolean;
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
      rappelInverted?: boolean;
      sprinting?: boolean;
      slowWalk?: boolean;
      stanching?: boolean;
    }
  | {
      type: 'shoot';
      origin: [number, number, number];
      dir: [number, number, number];
      weapon: WeaponId;
      ads?: boolean;
      shotDelayMs?: number;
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
      type: 'melee';
      origin: [number, number, number];
      dir: [number, number, number];
    }
  | {
      type: 'ping';
      x: number;
      y: number;
      z: number;
      kind?: 'yellow' | 'red';
      label?: string;
    }
  | {
      type: 'cam_scan';
      targetIds: string[];
      camId?: string;
      camPos?: [number, number, number];
      x?: number;
      y?: number;
      z?: number;
    }
  | {
      type: 'drone_deploy';
    }
  | {
      type: 'drone_input';
      droneId?: string;
      moveFwd: number;
      moveRight: number;
      yaw: number;
      pitch: number;
      jump?: boolean;
      active: boolean;
    }
  | {
      type: 'place_camera';
      origin: [number, number, number];
      dir: [number, number, number];
    }
  | {
      type: 'pickup_gadget';
      gadgetId?: string;
    }
  | {
      type: 'chat';
      channel: 'team' | 'all';
      text: string;
    }
  | {
      type: 'report_player';
      targetPlayerId: string;
      reason: ReportReason;
    }
  | {
      type: 'restart';
      mode?: GameMode;
      mapId?: MapId;
      useSiegeLobby?: boolean;
      customRules?: Partial<CustomMatchRules>;
    };

export type ServerMessage =
  | {
      type: 'welcome';
      playerId: string;
      snapshot: MatchSnapshot;
      roomCode?: string;
      reconnectToken?: string;
      isHost?: boolean;
    }
  | {
      type: 'room_error';
      code:
        | 'ROOM_NOT_FOUND'
        | 'ROOM_LOCKED'
        | 'ROOM_FULL'
        | 'NOT_HOST'
        | 'INVALID_MESSAGE'
        | 'KICKED';
      message: string;
    }
  | {
      type: 'pong_rtt';
      seq: number;
      clientTime: number;
      serverTime: number;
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
      headshot?: boolean;
      downed?: boolean;
      hitZone?: HitZone;
      friendlyFire?: boolean;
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
    }
  | {
      type: 'chat';
      message: ChatMessage;
    }
  | {
      type: 'report_ack';
      targetPlayerId: string;
      reason: ReportReason;
    }
  | {
      type: 'progression_update';
      xpGained: number;
      mmrDelta: number;
      newLevel: number;
      newMmr: number;
      rankLabel: string;
    };
