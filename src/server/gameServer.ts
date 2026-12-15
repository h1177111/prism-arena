import { WebSocket, WebSocketServer } from 'ws';
import type { IncomingMessage } from 'node:http';
import { ArenaSimulation } from '../shared/matchSimulation.ts';
import type { ClientMessage, ServerMessage } from '../shared/types.ts';

export class LaserGameServer {
  private wss: WebSocketServer;
  private clients = new Map<string, WebSocket>();
  private pendingJoinWs: WebSocket | null = null;
  private sim: ArenaSimulation;
  private tickInterval: ReturnType<typeof setInterval> | null = null;

  constructor(wss: WebSocketServer) {
    this.wss = wss;
    this.sim = new ArenaSimulation({
      sendToPlayer: (playerId, msg) => {
        const ws = this.clients.get(playerId) ?? this.pendingJoinWs;
        if (ws) this.sendTo(ws, msg);
      },
      broadcast: (msg) => this.broadcast(msg),
    });

    this.wss.on('connection', (ws: WebSocket, _req: IncomingMessage) => {
      this.handleConnection(ws);
    });

    this.tickInterval = setInterval(() => this.sim.step(), 50);
  }

  public dispose(): void {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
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
        this.pendingJoinWs = ws;
        try {
          const id = this.sim.joinPlayer(
            joinedPlayerId,
            msg.name,
            msg.preferredTeam,
            msg.mode,
            msg.operatorId,
            { mapId: msg.mapId, useSiegeLobby: msg.useSiegeLobby }
          );
          joinedPlayerId = id;
          this.clients.set(id, ws);
        } finally {
          this.pendingJoinWs = null;
        }
        return;
      }

      if (!joinedPlayerId) return;
      this.sim.handleClientMessage(joinedPlayerId, msg);
    });

    ws.on('close', () => {
      if (joinedPlayerId) {
        this.clients.delete(joinedPlayerId);
        this.sim.removePlayer(joinedPlayerId);
      }
    });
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
