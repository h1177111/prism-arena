import { ArenaSimulation } from '../shared/matchSimulation.ts';
import type { ClientMessage, ServerMessage } from '../shared/types.ts';

/**
 * In-browser 8v8 bot arena fallback used when no WebSocket server is reachable
 * (for example, inside a standalone offline Capacitor/Android APK build).
 */
export class LocalArenaSession {
  private sim: ArenaSimulation;
  private localPlayerId: string | null = null;
  private tickTimer: number | null = null;
  private onMessage: (msg: ServerMessage) => void;

  constructor(onMessage: (msg: ServerMessage) => void) {
    this.onMessage = onMessage;
    this.sim = new ArenaSimulation({
      sendToPlayer: (playerId, msg) => {
        if (!this.localPlayerId || playerId === this.localPlayerId) {
          this.onMessage(msg);
        }
      },
      broadcast: (msg) => {
        this.onMessage(msg);
      },
    });
    this.tickTimer = window.setInterval(() => this.sim.step(), 50);
  }

  public send(msg: ClientMessage): void {
    if (msg.type === 'join') {
      this.localPlayerId = this.sim.joinPlayer(
        this.localPlayerId,
        msg.name,
        msg.preferredTeam,
        msg.mode,
        msg.operatorId,
        {
          mapId: msg.mapId,
          useSiegeLobby: msg.useSiegeLobby,
          customRules: msg.customRules,
        }
      );
      return;
    }
    if (!this.localPlayerId) return;
    this.sim.handleClientMessage(this.localPlayerId, msg);
  }

  public dispose(): void {
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }
}
