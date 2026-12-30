import { WebSocket, WebSocketServer } from 'ws';
import type { IncomingMessage } from 'node:http';
import type { ServerMessage } from '../shared/types.ts';
import { MAX_CLIENT_MESSAGE_BYTES, validateClientMessage } from '../shared/validation.ts';
import { SESSION_COOKIE_NAME, parseCookies, verifySignedSessionCookie } from './auth.ts';
import type { DatabaseRepository } from './database.ts';
import { RoomManager, type ClientTransport, type RoomSession } from './roomManager.ts';

const RATE_LIMIT_PER_SEC = 75;
const RATE_LIMIT_BURST = 140;

export class LaserGameServer {
  private wss: WebSocketServer;
  private rooms: RoomManager;
  private db?: DatabaseRepository;
  private tickInterval: ReturnType<typeof setInterval> | null = null;

  constructor(wss: WebSocketServer, db?: DatabaseRepository) {
    this.wss = wss;
    this.db = db;
    this.rooms = new RoomManager({ db });

    this.wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
      this.handleConnection(ws, req);
    });

    this.tickInterval = setInterval(() => this.rooms.step(), 50);
  }

  public dispose(): void {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
  }

  private handleConnection(ws: WebSocket, req: IncomingMessage): void {
    let session: RoomSession | null = null;
    let tokens = RATE_LIMIT_BURST;
    let lastTokenRefillAt = Date.now();

    let authenticatedUserId: string | null = null;
    if (this.db && req?.headers?.cookie) {
      const cookies = parseCookies(req.headers.cookie);
      const rawToken = verifySignedSessionCookie(cookies[SESSION_COOKIE_NAME]);
      if (rawToken) {
        const user = this.db.findUserBySessionToken(rawToken);
        authenticatedUserId = user?.id ?? null;
      }
    }

    const transport: ClientTransport = {
      send: (msg: ServerMessage) => this.sendTo(ws, msg),
      sendRaw: (json: string) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(json);
        }
      },
      close: () => {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close(4000, 'Removed from room');
        }
      },
    };

    ws.on('message', (raw) => {
      const now = Date.now();
      const elapsedSec = Math.max(0, (now - lastTokenRefillAt) / 1000);
      lastTokenRefillAt = now;
      tokens = Math.min(RATE_LIMIT_BURST, tokens + elapsedSec * RATE_LIMIT_PER_SEC);
      if (tokens < 1) {
        return;
      }
      tokens -= 1;

      const rawText = typeof raw === 'string' ? raw : Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw);
      if (Buffer.byteLength(rawText, 'utf8') > MAX_CLIENT_MESSAGE_BYTES) {
        this.sendTo(ws, {
          type: 'room_error',
          code: 'INVALID_MESSAGE',
          message: 'Message exceeds maximum payload size.',
        });
        return;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return;
      }

      const msg = validateClientMessage(parsed);
      if (!msg) return;

      if (msg.type === 'ping_rtt') {
        this.sendTo(ws, {
          type: 'pong_rtt',
          seq: msg.seq,
          clientTime: msg.clientTime,
          serverTime: now,
        });
        return;
      }

      if (msg.type === 'join') {
        if (session) {
          this.rooms.handleDisconnect(session, now);
          session = null;
        }
        session = this.rooms.handleJoin(transport, msg, now, authenticatedUserId);
        return;
      }

      if (!session) return;
      this.rooms.handleMessage(session, msg, now);
    });

    ws.on('close', () => {
      if (session) {
        this.rooms.handleDisconnect(session);
        session = null;
      }
    });
  }

  private sendTo(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }
}
