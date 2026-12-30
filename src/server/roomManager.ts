import { randomBytes } from 'node:crypto';
import { ArenaSimulation } from '../shared/matchSimulation.ts';
import type { ClientMessage, CustomMatchRules, GameMode, MapId, ServerMessage } from '../shared/types.ts';
import { validateClientMessage } from '../shared/validation.ts';
import type { DatabaseRepository } from './database.ts';

export interface ClientTransport {
  send: (msg: ServerMessage) => void;
  sendRaw?: (json: string) => void;
  close?: () => void;
}

export interface RoomSession {
  roomCode: string;
  playerId: string;
  reconnectToken: string;
  transport: ClientTransport;
  userId?: string | null;
}

interface ReconnectSlot {
  playerId: string;
  token: string;
  expiresAt: number;
  userId?: string | null;
}

interface ManagedRoom {
  code: string;
  isPrivate: boolean;
  locked: boolean;
  hostPlayerId: string | null;
  sim: ArenaSimulation;
  clients: Map<string, ClientTransport>;
  tokens: Map<string, string>; // playerId -> token
  userIds: Map<string, string>; // playerId -> authenticated userId
  reconnectSlots: Map<string, ReconnectSlot>; // token -> slot
  pendingJoinTransport: ClientTransport | null;
}

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PUBLIC_ROOM_CODE = 'PUBLIC';

function generateRoomCode(existing: ReadonlyMap<string, ManagedRoom>): string {
  for (let attempt = 0; attempt < 32; attempt++) {
    let code = '';
    const bytes = randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
    }
    if (!existing.has(code) && code !== PUBLIC_ROOM_CODE) {
      return code;
    }
  }
  return `RM${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

function generateReconnectToken(): string {
  return randomBytes(12).toString('hex');
}

export class RoomManager {
  private rooms = new Map<string, ManagedRoom>();
  private reconnectGraceMs: number;
  private db?: DatabaseRepository;

  constructor(options?: { reconnectGraceMs?: number; db?: DatabaseRepository }) {
    this.reconnectGraceMs = options?.reconnectGraceMs ?? 60_000;
    this.db = options?.db;
  }

  private createRoom(
    code: string,
    isPrivate: boolean,
    mode: GameMode = 'tactical',
    mapId?: MapId,
    customRules?: Partial<CustomMatchRules>
  ): ManagedRoom {
    let roomRef: ManagedRoom | null = null;
    const sim = new ArenaSimulation(
      {
        sendToPlayer: (playerId, msg) => {
          if (!roomRef) return;
          if (msg.type === 'welcome' && roomRef.pendingJoinTransport) {
            return;
          }
          const transport = roomRef.clients.get(playerId) ?? roomRef.pendingJoinTransport;
          if (!transport) return;
          if (msg.type === 'welcome') {
            const token = roomRef.tokens.get(playerId);
            transport.send({
              ...msg,
              roomCode: roomRef.code,
              reconnectToken: token,
              isHost: roomRef.hostPlayerId === playerId,
            });
            return;
          }
          transport.send(msg);
        },
        broadcast: (msg) => {
          if (!roomRef) return;
          if (roomRef.clients.size > 1) {
            let raw: string | null = null;
            for (const transport of roomRef.clients.values()) {
              if (transport.sendRaw) {
                if (raw === null) raw = JSON.stringify(msg);
                transport.sendRaw(raw);
              } else {
                transport.send(msg);
              }
            }
            return;
          }
          for (const transport of roomRef.clients.values()) {
            transport.send(msg);
          }
        },
      },
      mode,
      mapId
    );
    if (customRules) {
      sim.setCustomRules(customRules);
    }
    sim.setOnMatchComplete((summary) => {
      if (!this.db || !roomRef) return;
      for (const p of summary.players) {
        if (p.isBot) continue;
        const uid = roomRef.userIds.get(p.playerId);
        if (!uid) continue;
        const outcome = this.db.recordMatchResult({
          userId: uid,
          matchId: summary.matchId,
          playlist: summary.playlist,
          objectiveMode: summary.objectiveMode,
          mapId: summary.mapId,
          operatorId: p.operatorId,
          won: p.won,
          draw: p.draw,
          roundsWon: p.roundsWon,
          roundsLost: p.roundsLost,
          kills: p.kills,
          deaths: p.deaths,
          headshots: p.headshots,
          plants: p.plants,
          defuses: p.defuses,
          wallsBreached: p.wallsBreached,
        });
        const transport = roomRef.clients.get(p.playerId);
        if (outcome && transport) {
          transport.send({
            type: 'progression_update',
            xpGained: outcome.xpGained,
            mmrDelta: outcome.mmrDelta,
            newLevel: outcome.newLevel,
            newMmr: outcome.newMmr,
            rankLabel: outcome.rankLabel,
          });
        }
      }
    });
    roomRef = {
      code,
      isPrivate,
      locked: false,
      hostPlayerId: null,
      sim,
      clients: new Map(),
      tokens: new Map(),
      userIds: new Map(),
      reconnectSlots: new Map(),
      pendingJoinTransport: null,
    };
    this.syncRoomMeta(roomRef);
    this.rooms.set(code, roomRef);
    return roomRef;
  }

  private getOrCreatePublicRoom(
    mode: GameMode = 'tactical',
    mapId?: MapId,
    customRules?: Partial<CustomMatchRules>
  ): ManagedRoom {
    return (
      this.rooms.get(PUBLIC_ROOM_CODE) ??
      this.createRoom(PUBLIC_ROOM_CODE, false, mode, mapId, customRules)
    );
  }

  private syncRoomMeta(room: ManagedRoom): void {
    room.sim.setRoomMeta({
      roomCode: room.code,
      isPrivate: room.isPrivate,
      hostPlayerId: room.hostPlayerId,
      roomLocked: room.locked,
    });
  }

  public handleJoin(
    transport: ClientTransport,
    rawMsg: Extract<ClientMessage, { type: 'join' }>,
    now = Date.now(),
    authenticatedUserId: string | null = null
  ): RoomSession | null {
    const validated = validateClientMessage(rawMsg);
    if (!validated || validated.type !== 'join') {
      transport.send({
        type: 'room_error',
        code: 'INVALID_MESSAGE',
        message: 'Malformed join request.',
      });
      return null;
    }

    let room: ManagedRoom;
    if (validated.createPrivate) {
      const code = generateRoomCode(this.rooms);
      room = this.createRoom(
        code,
        true,
        validated.mode ?? 'tactical',
        validated.mapId,
        validated.customRules
      );
    } else if (validated.roomCode) {
      const found = this.rooms.get(validated.roomCode.toUpperCase());
      if (!found) {
        transport.send({
          type: 'room_error',
          code: 'ROOM_NOT_FOUND',
          message: `Room "${validated.roomCode}" was not found.`,
        });
        return null;
      }
      room = found;
    } else {
      room = this.getOrCreatePublicRoom(
        validated.mode ?? 'tactical',
        validated.mapId,
        validated.customRules
      );
    }

    // Check reconnect token first (allowed even if room is locked!)
    if (validated.reconnectToken) {
      const slot = room.reconnectSlots.get(validated.reconnectToken);
      if (slot && slot.expiresAt > now) {
        room.reconnectSlots.delete(validated.reconnectToken);
        room.clients.set(slot.playerId, transport);
        room.sim.setPlayerDisconnected(slot.playerId, false);
        this.syncRoomMeta(room);
        transport.send({
          type: 'welcome',
          playerId: slot.playerId,
          snapshot: room.sim.buildSnapshotForPlayer(slot.playerId, now),
          roomCode: room.code,
          reconnectToken: slot.token,
          isHost: room.hostPlayerId === slot.playerId,
        });
        return {
          roomCode: room.code,
          playerId: slot.playerId,
          reconnectToken: slot.token,
          transport,
        };
      }
    }

    if (room.locked) {
      transport.send({
        type: 'room_error',
        code: 'ROOM_LOCKED',
        message: 'This room is locked by the host.',
      });
      return null;
    }

    const token = generateReconnectToken();
    room.pendingJoinTransport = transport;
    let playerId: string;
    try {
      playerId = room.sim.joinPlayer(
        null,
        validated.name,
        validated.preferredTeam,
        validated.mode,
        validated.operatorId,
        {
          mapId: validated.mapId,
          useSiegeLobby: validated.useSiegeLobby,
          customRules: validated.customRules,
        }
      );
      if (!room.hostPlayerId) {
        room.hostPlayerId = playerId;
        this.syncRoomMeta(room);
      }
      room.clients.set(playerId, transport);
      room.tokens.set(playerId, token);
      if (authenticatedUserId) {
        room.userIds.set(playerId, authenticatedUserId);
      }
      // Re-send welcome with final roomCode, token, and host status
      transport.send({
        type: 'welcome',
        playerId,
        snapshot: room.sim.buildSnapshotForPlayer(playerId, now),
        roomCode: room.code,
        reconnectToken: token,
        isHost: room.hostPlayerId === playerId,
      });
    } finally {
      room.pendingJoinTransport = null;
    }

    return {
      roomCode: room.code,
      playerId,
      reconnectToken: token,
      transport,
      userId: authenticatedUserId,
    };
  }

  public handleMessage(session: RoomSession, rawMsg: unknown, now = Date.now()): void {
    const msg = validateClientMessage(rawMsg);
    if (!msg) {
      session.transport.send({
        type: 'room_error',
        code: 'INVALID_MESSAGE',
        message: 'Invalid message payload.',
      });
      return;
    }

    if (msg.type === 'ping_rtt') {
      session.transport.send({
        type: 'pong_rtt',
        seq: msg.seq,
        clientTime: msg.clientTime,
        serverTime: now,
      });
      return;
    }

    const room = this.rooms.get(session.roomCode);
    if (!room) return;

    if (msg.type === 'room_control') {
      if (room.hostPlayerId !== session.playerId) {
        session.transport.send({
          type: 'room_error',
          code: 'NOT_HOST',
          message: 'Only the room host can perform that action.',
        });
        return;
      }
      this.applyHostControl(room, msg, now);
      return;
    }

    if (msg.type === 'report_player' && this.db) {
      this.db.recordModerationLog({
        userId: session.userId ?? null,
        targetId: msg.targetPlayerId,
        kind: 'player_report',
        reason: msg.reason,
        nowMs: now,
      });
    }

    room.sim.handleClientMessage(session.playerId, msg, now);
  }

  private applyHostControl(
    room: ManagedRoom,
    msg: Extract<ClientMessage, { type: 'room_control' }>,
    now: number
  ): void {
    switch (msg.action) {
      case 'lock_room': {
        room.locked = Boolean(msg.locked);
        this.syncRoomMeta(room);
        this.broadcastRoomSnapshots(room, now);
        break;
      }
      case 'kick': {
        if (!msg.targetPlayerId || msg.targetPlayerId === room.hostPlayerId) return;
        const targetTransport = room.clients.get(msg.targetPlayerId);
        if (targetTransport) {
          targetTransport.send({
            type: 'room_error',
            code: 'KICKED',
            message: 'You were removed from the room by the host.',
          });
          targetTransport.close?.();
        }
        room.clients.delete(msg.targetPlayerId);
        const token = room.tokens.get(msg.targetPlayerId);
        if (token) room.reconnectSlots.delete(token);
        room.tokens.delete(msg.targetPlayerId);
        room.sim.removePlayer(msg.targetPlayerId);
        this.broadcastRoomSnapshots(room, now);
        break;
      }
      case 'swap_team': {
        if (!msg.targetPlayerId) return;
        room.sim.swapPlayerTeam(msg.targetPlayerId, now);
        this.broadcastRoomSnapshots(room, now);
        break;
      }
      case 'set_map': {
        if (!msg.mapId) return;
        room.sim.initMatch(room.sim.getMode(), msg.mapId, true);
        this.broadcastRoomSnapshots(room, now);
        break;
      }
      case 'set_mode': {
        if (!msg.mode) return;
        room.sim.initMatch(msg.mode, room.sim.getMap().id, true);
        this.broadcastRoomSnapshots(room, now);
        break;
      }
      case 'set_rules': {
        if (!msg.customRules) return;
        room.sim.setCustomRules(msg.customRules);
        room.sim.initMatch(room.sim.getMode(), room.sim.getMap().id, true);
        this.broadcastRoomSnapshots(room, now);
        break;
      }
      case 'start_match': {
        room.sim.forceStartFromLobby(now);
        this.broadcastRoomSnapshots(room, now);
        break;
      }
    }
  }

  public handleDisconnect(session: RoomSession, now = Date.now()): void {
    const room = this.rooms.get(session.roomCode);
    if (!room) return;
    if (room.clients.get(session.playerId) !== session.transport) return;

    room.clients.delete(session.playerId);
    const token = room.tokens.get(session.playerId) ?? session.reconnectToken;
    room.sim.setPlayerDisconnected(session.playerId, true);
    room.reconnectSlots.set(token, {
      playerId: session.playerId,
      token,
      expiresAt: now + this.reconnectGraceMs,
      userId: session.userId ?? room.userIds.get(session.playerId) ?? null,
    });
  }

  private broadcastRoomSnapshots(room: ManagedRoom, now: number): void {
    for (const [playerId, transport] of room.clients.entries()) {
      transport.send({
        type: 'snapshot',
        snapshot: room.sim.buildSnapshotForPlayer(playerId, now),
      });
    }
  }

  public step(now = Date.now()): void {
    for (const [code, room] of this.rooms.entries()) {
      // Expire reconnect slots
      for (const [token, slot] of room.reconnectSlots.entries()) {
        if (now >= slot.expiresAt) {
          room.reconnectSlots.delete(token);
          room.tokens.delete(slot.playerId);
          const snap = room.sim.buildSnapshot(now);
          if (
            this.db &&
            slot.userId &&
            snap.mode === 'tactical' &&
            snap.phase === 'active' &&
            snap.rules?.playlist === 'ranked'
          ) {
            this.db.recordAbandonPenalty(slot.userId, 'ranked_disconnect_timeout', now);
          }
          room.userIds.delete(slot.playerId);
          room.sim.removePlayer(slot.playerId);
          if (room.hostPlayerId === slot.playerId) {
            room.hostPlayerId = room.clients.keys().next().value ?? null;
            this.syncRoomMeta(room);
          }
        }
      }

      // Clean up empty private rooms once all reconnect grace periods end
      if (room.isPrivate && room.clients.size === 0 && room.reconnectSlots.size === 0) {
        this.rooms.delete(code);
        continue;
      }

      if (room.clients.size > 0) {
        room.sim.step(now);
      }
    }
  }

  public getRoomCount(): number {
    return this.rooms.size;
  }
}
