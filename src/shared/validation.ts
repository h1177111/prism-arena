import {
  BARREL_SPECS,
  GRIP_SPECS,
  SIGHT_SPECS,
  type WeaponAttachments,
} from './gunplay.ts';
import { isValidMapId } from './maps.ts';
import { isValidOperatorId } from './operators.ts';
import { sanitizeCustomMatchRules, type CustomMatchRules } from './progression.ts';
import {
  WEAPONS,
  type ClientMessage,
  type GameMode,
  type SecondaryGadgetId,
  type TeamId,
  type WeaponId,
} from './types.ts';

export const MAX_CLIENT_MESSAGE_BYTES = 8192;

const VALID_WEAPONS = new Set<string>(Object.keys(WEAPONS));
const VALID_SECONDARY_GADGETS = new Set<string>([
  'breach_charge',
  'hard_breach_charge',
  'smoke_canister',
  'frag_grenade',
  'flash_grenade',
  'claymore',
  'impact_charge',
  'barbed_wire',
  'deploy_shield',
]);
const VALID_MODES = new Set<string>(['tactical', 'classic']);
const VALID_TEAMS = new Set<string>(['cobalt', 'crimson', 'auto']);
const VALID_ROOM_ACTIONS = new Set<string>([
  'kick',
  'swap_team',
  'start_match',
  'lock_room',
  'set_map',
  'set_mode',
  'set_rules',
]);

function parseOptionalCustomRules(raw: unknown): Partial<CustomMatchRules> | undefined {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  return sanitizeCustomMatchRules(raw as Partial<CustomMatchRules>);
}

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function isFiniteVec3(v: unknown): v is [number, number, number] {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    isFiniteNumber(v[0]) &&
    isFiniteNumber(v[1]) &&
    isFiniteNumber(v[2])
  );
}

export function isNonZeroVec3(v: unknown): v is [number, number, number] {
  if (!isFiniteVec3(v)) return false;
  return Math.hypot(v[0], v[1], v[2]) > 1e-6;
}

export function isValidWeaponId(v: unknown): v is WeaponId {
  return typeof v === 'string' && VALID_WEAPONS.has(v);
}

export function sanitizeString(v: unknown, maxLen: number): string {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, maxLen);
}

export function validateClientMessage(raw: unknown): ClientMessage | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const msg = raw as Record<string, unknown>;
  const type = msg.type;
  if (typeof type !== 'string') return null;

  switch (type) {
    case 'join': {
      const name = typeof msg.name === 'string' ? msg.name.slice(0, 32) : 'Striker';
      if (msg.preferredTeam !== undefined && (typeof msg.preferredTeam !== 'string' || !VALID_TEAMS.has(msg.preferredTeam))) {
        return null;
      }
      if (msg.mode !== undefined && (typeof msg.mode !== 'string' || !VALID_MODES.has(msg.mode))) {
        return null;
      }
      if (msg.operatorId !== undefined && !isValidOperatorId(msg.operatorId)) {
        return null;
      }
      if (msg.mapId !== undefined && !isValidMapId(msg.mapId)) {
        return null;
      }
      if (msg.useSiegeLobby !== undefined && typeof msg.useSiegeLobby !== 'boolean') {
        return null;
      }
      if (msg.createPrivate !== undefined && typeof msg.createPrivate !== 'boolean') {
        return null;
      }
      const roomCode =
        typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase().slice(0, 12) : undefined;
      const reconnectToken =
        typeof msg.reconnectToken === 'string' ? msg.reconnectToken.trim().slice(0, 64) : undefined;
      return {
        type: 'join',
        name,
        preferredTeam: msg.preferredTeam as TeamId | 'auto' | undefined,
        mode: msg.mode as GameMode | undefined,
        operatorId: msg.operatorId,
        mapId: msg.mapId,
        useSiegeLobby: msg.useSiegeLobby,
        roomCode: roomCode || undefined,
        reconnectToken: reconnectToken || undefined,
        createPrivate: msg.createPrivate,
        customRules: parseOptionalCustomRules(msg.customRules),
      };
    }

    case 'room_control': {
      if (typeof msg.action !== 'string' || !VALID_ROOM_ACTIONS.has(msg.action)) return null;
      if (msg.targetPlayerId !== undefined && typeof msg.targetPlayerId !== 'string') return null;
      if (msg.mapId !== undefined && !isValidMapId(msg.mapId)) return null;
      if (msg.mode !== undefined && (typeof msg.mode !== 'string' || !VALID_MODES.has(msg.mode))) return null;
      if (msg.locked !== undefined && typeof msg.locked !== 'boolean') return null;
      return {
        type: 'room_control',
        action: msg.action as
          | 'kick'
          | 'swap_team'
          | 'start_match'
          | 'lock_room'
          | 'set_map'
          | 'set_mode'
          | 'set_rules',
        targetPlayerId: msg.targetPlayerId?.slice(0, 48),
        mapId: msg.mapId,
        mode: msg.mode as GameMode | undefined,
        locked: msg.locked,
        customRules: parseOptionalCustomRules(msg.customRules),
      };
    }

    case 'ping_rtt': {
      if (!isFiniteNumber(msg.seq) || !isFiniteNumber(msg.clientTime)) return null;
      return { type: 'ping_rtt', seq: Math.floor(msg.seq), clientTime: msg.clientTime };
    }

    case 'vote_map': {
      if (!isValidMapId(msg.mapId)) return null;
      if (msg.lockNow !== undefined && typeof msg.lockNow !== 'boolean') return null;
      return { type: 'vote_map', mapId: msg.mapId, lockNow: msg.lockNow };
    }

    case 'ban_operator': {
      if (!isValidOperatorId(msg.operatorId)) return null;
      if (msg.lockNow !== undefined && typeof msg.lockNow !== 'boolean') return null;
      return { type: 'ban_operator', operatorId: msg.operatorId, lockNow: msg.lockNow };
    }

    case 'select_site': {
      if (typeof msg.pairId !== 'string' || msg.pairId.length === 0 || msg.pairId.length > 48) {
        return null;
      }
      return { type: 'select_site', pairId: msg.pairId };
    }

    case 'select_loadout': {
      if (msg.weapon !== undefined && !isValidWeaponId(msg.weapon)) return null;
      if (
        msg.secondaryGadget !== undefined &&
        (typeof msg.secondaryGadget !== 'string' || !VALID_SECONDARY_GADGETS.has(msg.secondaryGadget))
      ) {
        return null;
      }
      let attachments: Partial<WeaponAttachments> | undefined;
      if (msg.attachments !== undefined) {
        if (!msg.attachments || typeof msg.attachments !== 'object' || Array.isArray(msg.attachments)) {
          return null;
        }
        const a = msg.attachments as Record<string, unknown>;
        attachments = {};
        if (a.sight !== undefined) {
          if (typeof a.sight !== 'string' || !(a.sight in SIGHT_SPECS)) return null;
          attachments.sight = a.sight as WeaponAttachments['sight'];
        }
        if (a.barrel !== undefined) {
          if (typeof a.barrel !== 'string' || !(a.barrel in BARREL_SPECS)) return null;
          attachments.barrel = a.barrel as WeaponAttachments['barrel'];
        }
        if (a.grip !== undefined) {
          if (typeof a.grip !== 'string' || !(a.grip in GRIP_SPECS)) return null;
          attachments.grip = a.grip as WeaponAttachments['grip'];
        }
      }
      return {
        type: 'select_loadout',
        weapon: msg.weapon,
        secondaryGadget: msg.secondaryGadget as SecondaryGadgetId | undefined,
        attachments,
      };
    }

    case 'rappel_action': {
      if (
        msg.action !== 'toggle_invert' &&
        msg.action !== 'window_entry' &&
        msg.action !== 'corner_wrap'
      ) {
        return null;
      }
      return {
        type: 'rappel_action',
        action: msg.action,
        targetAnchorId:
          typeof msg.targetAnchorId === 'string' ? msg.targetAnchorId.slice(0, 48) : undefined,
        windowId: typeof msg.windowId === 'string' ? msg.windowId.slice(0, 48) : undefined,
      };
    }

    case 'drop_defuser': {
      return { type: 'drop_defuser' };
    }

    case 'rematch_vote': {
      if (typeof msg.vote !== 'boolean') return null;
      return { type: 'rematch_vote', vote: msg.vote };
    }

    case 'surrender_vote': {
      if (typeof msg.vote !== 'boolean') return null;
      return { type: 'surrender_vote', vote: msg.vote };
    }

    case 'select_spawn': {
      if (typeof msg.spawnId !== 'string' || msg.spawnId.length === 0 || msg.spawnId.length > 48) {
        return null;
      }
      return { type: 'select_spawn', spawnId: msg.spawnId };
    }

    case 'ready_deploy': {
      return { type: 'ready_deploy' };
    }

    case 'select_operator': {
      if (!isValidOperatorId(msg.operatorId)) return null;
      return { type: 'select_operator', operatorId: msg.operatorId };
    }

    case 'state': {
      if (
        !isFiniteNumber(msg.x) ||
        !isFiniteNumber(msg.y) ||
        !isFiniteNumber(msg.z) ||
        !isFiniteNumber(msg.yaw) ||
        !isFiniteNumber(msg.pitch) ||
        !isFiniteNumber(msg.vx) ||
        !isFiniteNumber(msg.vz) ||
        !isValidWeaponId(msg.weapon)
      ) {
        return null;
      }
      if (msg.crouching !== undefined && typeof msg.crouching !== 'boolean') return null;
      if (msg.prone !== undefined && typeof msg.prone !== 'boolean') return null;
      if (msg.lean !== undefined && !isFiniteNumber(msg.lean)) return null;
      if (msg.rappelling !== undefined && typeof msg.rappelling !== 'boolean') return null;
      if (
        msg.rappelAnchorId !== undefined &&
        msg.rappelAnchorId !== null &&
        typeof msg.rappelAnchorId !== 'string'
      ) {
        return null;
      }
      if (msg.rappelInverted !== undefined && typeof msg.rappelInverted !== 'boolean') return null;
      if (msg.sprinting !== undefined && typeof msg.sprinting !== 'boolean') return null;
      if (msg.slowWalk !== undefined && typeof msg.slowWalk !== 'boolean') return null;
      if (msg.stanching !== undefined && typeof msg.stanching !== 'boolean') return null;
      return {
        type: 'state',
        x: msg.x,
        y: msg.y,
        z: msg.z,
        yaw: msg.yaw,
        pitch: msg.pitch,
        vx: msg.vx,
        vz: msg.vz,
        weapon: msg.weapon,
        crouching: msg.crouching,
        prone: msg.prone,
        lean: msg.lean,
        rappelling: msg.rappelling,
        rappelAnchorId: typeof msg.rappelAnchorId === 'string' ? msg.rappelAnchorId.slice(0, 48) : null,
        rappelInverted: msg.rappelInverted,
        sprinting: msg.sprinting,
        slowWalk: msg.slowWalk,
        stanching: msg.stanching,
      };
    }

    case 'shoot': {
      if (!isFiniteVec3(msg.origin) || !isNonZeroVec3(msg.dir) || !isValidWeaponId(msg.weapon)) {
        return null;
      }
      if (msg.ads !== undefined && typeof msg.ads !== 'boolean') return null;
      if (msg.shotDelayMs !== undefined && !isFiniteNumber(msg.shotDelayMs)) return null;
      return {
        type: 'shoot',
        origin: [msg.origin[0], msg.origin[1], msg.origin[2]],
        dir: [msg.dir[0], msg.dir[1], msg.dir[2]],
        weapon: msg.weapon,
        ads: msg.ads,
        shotDelayMs: msg.shotDelayMs,
      };
    }

    case 'reload': {
      return { type: 'reload' };
    }

    case 'gadget': {
      if (!isFiniteVec3(msg.origin) || !isNonZeroVec3(msg.dir)) return null;
      return {
        type: 'gadget',
        origin: [msg.origin[0], msg.origin[1], msg.origin[2]],
        dir: [msg.dir[0], msg.dir[1], msg.dir[2]],
      };
    }

    case 'breach_charge': {
      if (!isFiniteVec3(msg.origin) || !isNonZeroVec3(msg.dir)) return null;
      return {
        type: 'breach_charge',
        origin: [msg.origin[0], msg.origin[1], msg.origin[2]],
        dir: [msg.dir[0], msg.dir[1], msg.dir[2]],
      };
    }

    case 'melee': {
      if (!isFiniteVec3(msg.origin) || !isNonZeroVec3(msg.dir)) return null;
      return {
        type: 'melee',
        origin: [msg.origin[0], msg.origin[1], msg.origin[2]],
        dir: [msg.dir[0], msg.dir[1], msg.dir[2]],
      };
    }

    case 'interact': {
      if (typeof msg.active !== 'boolean') return null;
      return { type: 'interact', active: msg.active };
    }

    case 'ping': {
      if (!isFiniteNumber(msg.x) || !isFiniteNumber(msg.y) || !isFiniteNumber(msg.z)) return null;
      if (msg.kind !== undefined && msg.kind !== 'yellow' && msg.kind !== 'red') return null;
      if (msg.label !== undefined && typeof msg.label !== 'string') return null;
      return {
        type: 'ping',
        x: msg.x,
        y: msg.y,
        z: msg.z,
        kind: msg.kind,
        label: msg.label?.slice(0, 28),
      };
    }

    case 'cam_scan': {
      if (!Array.isArray(msg.targetIds) || msg.targetIds.length > 16) return null;
      for (const tid of msg.targetIds) {
        if (typeof tid !== 'string' || tid.length === 0 || tid.length > 48) return null;
      }
      if (msg.camId !== undefined && typeof msg.camId !== 'string') return null;
      if (msg.camPos !== undefined && !isFiniteVec3(msg.camPos)) return null;
      if (msg.x !== undefined && !isFiniteNumber(msg.x)) return null;
      if (msg.y !== undefined && !isFiniteNumber(msg.y)) return null;
      if (msg.z !== undefined && !isFiniteNumber(msg.z)) return null;
      return {
        type: 'cam_scan',
        targetIds: msg.targetIds as string[],
        camId: msg.camId?.slice(0, 48),
        camPos: msg.camPos ? [msg.camPos[0], msg.camPos[1], msg.camPos[2]] : undefined,
        x: msg.x,
        y: msg.y,
        z: msg.z,
      };
    }

    case 'drone_deploy': {
      return { type: 'drone_deploy' };
    }

    case 'drone_input': {
      if (
        !isFiniteNumber(msg.moveFwd) ||
        !isFiniteNumber(msg.moveRight) ||
        !isFiniteNumber(msg.yaw) ||
        !isFiniteNumber(msg.pitch) ||
        typeof msg.active !== 'boolean'
      ) {
        return null;
      }
      if (msg.jump !== undefined && typeof msg.jump !== 'boolean') return null;
      if (msg.droneId !== undefined && (typeof msg.droneId !== 'string' || msg.droneId.length > 48)) {
        return null;
      }
      return {
        type: 'drone_input',
        droneId: msg.droneId,
        moveFwd: Math.max(-1, Math.min(1, msg.moveFwd)),
        moveRight: Math.max(-1, Math.min(1, msg.moveRight)),
        yaw: msg.yaw,
        pitch: msg.pitch,
        jump: msg.jump,
        active: msg.active,
      };
    }

    case 'place_camera': {
      if (!isFiniteVec3(msg.origin) || !isNonZeroVec3(msg.dir)) return null;
      return {
        type: 'place_camera',
        origin: [msg.origin[0], msg.origin[1], msg.origin[2]],
        dir: [msg.dir[0], msg.dir[1], msg.dir[2]],
      };
    }

    case 'pickup_gadget': {
      if (msg.gadgetId !== undefined && (typeof msg.gadgetId !== 'string' || msg.gadgetId.length > 48)) {
        return null;
      }
      return {
        type: 'pickup_gadget',
        gadgetId: msg.gadgetId,
      };
    }

    case 'chat': {
      if (msg.channel !== 'team' && msg.channel !== 'all') return null;
      if (typeof msg.text !== 'string') return null;
      const text = msg.text.trim().slice(0, 140);
      if (text.length === 0) return null;
      return {
        type: 'chat',
        channel: msg.channel,
        text,
      };
    }

    case 'report_player': {
      if (typeof msg.targetPlayerId !== 'string' || msg.targetPlayerId.length === 0 || msg.targetPlayerId.length > 48) {
        return null;
      }
      if (msg.reason !== 'toxic_chat' && msg.reason !== 'cheating' && msg.reason !== 'griefing') {
        return null;
      }
      return {
        type: 'report_player',
        targetPlayerId: msg.targetPlayerId,
        reason: msg.reason,
      };
    }

    case 'restart': {
      if (msg.mode !== undefined && (typeof msg.mode !== 'string' || !VALID_MODES.has(msg.mode))) {
        return null;
      }
      if (msg.mapId !== undefined && !isValidMapId(msg.mapId)) return null;
      if (msg.useSiegeLobby !== undefined && typeof msg.useSiegeLobby !== 'boolean') return null;
      return {
        type: 'restart',
        mode: msg.mode as GameMode | undefined,
        mapId: msg.mapId,
        useSiegeLobby: msg.useSiegeLobby,
        customRules: parseOptionalCustomRules(msg.customRules),
      };
    }

    default:
      return null;
  }
}
