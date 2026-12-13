import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud.tsx';
import { GameOverModal, PauseModal, ScoreboardOverlay } from './components/StatusModals.tsx';
import { TitleOverlay } from './components/TitleOverlay.tsx';
import { LaserArenaEngine, type EngineHudFrame } from './game/LaserArenaEngine.ts';
import { soundEngine } from './game/audio.ts';
import type {
  ClientMessage,
  EliminationEvent,
  GamePhase,
  MatchSnapshot,
  ServerMessage,
  TeamId,
  WeaponId,
} from './shared/types.ts';

const INITIAL_HUD: EngineHudFrame = {
  hp: 100,
  maxHp: 100,
  shield: 50,
  maxShield: 50,
  energy: 24,
  maxEnergy: 24,
  reloading: false,
  overcharged: false,
  weapon: 'pulse',
  hitmarkerAlpha: 0,
  hitmarkerLethal: false,
  damageFlashAlpha: 0,
  alive: true,
  respawnSec: 0,
  localX: -34,
  localZ: 0,
  localYaw: -Math.PI / 2,
  kills: 0,
  deaths: 0,
  score: 0,
  team: 'cobalt',
};

const INITIAL_PHASE: GamePhase =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('autostart') === '1'
    ? 'playing'
    : 'title';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<LaserArenaEngine | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const phaseRef = useRef<GamePhase>(INITIAL_PHASE);
  const joinedRef = useRef(INITIAL_PHASE === 'playing');

  const [phase, setPhaseState] = useState<GamePhase>(INITIAL_PHASE);
  const [callsign, setCallsign] = useState('Striker');
  const [preferredTeam, setPreferredTeam] = useState<TeamId | 'auto'>('auto');
  const [localPlayerId, setLocalPlayerId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<MatchSnapshot | null>(null);
  const [hud, setHud] = useState<EngineHudFrame>(INITIAL_HUD);
  const [killFeed, setKillFeed] = useState<EliminationEvent[]>([]);
  const [muted, setMuted] = useState(false);
  const [showScoreboard, setShowScoreboard] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  const callsignRef = useRef(callsign);
  callsignRef.current = callsign;
  const preferredTeamRef = useRef(preferredTeam);
  preferredTeamRef.current = preferredTeam;

  const setPhase = useCallback((next: GamePhase) => {
    phaseRef.current = next;
    setPhaseState(next);
    document.body.dataset.state = next;
    engineRef.current?.setPhase(next);
    if (next !== 'playing') {
      setShowScoreboard(false);
    }
  }, []);

  const sendWs = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const startGame = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    joinedRef.current = true;
    sendWs({
      type: 'join',
      name: callsignRef.current.trim() || 'Striker',
      preferredTeam: preferredTeamRef.current,
    });
    setPhase('playing');
  }, [sendWs, setPhase]);

  const handleRestartMatch = useCallback(() => {
    sendWs({ type: 'restart' });
    setPhase('playing');
  }, [sendWs, setPhase]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  }, []);

  // Initialize Three.js Engine once
  useEffect(() => {
    document.body.dataset.state = phaseRef.current;
    const container = mountRef.current;
    if (!container) return;

    const engine = new LaserArenaEngine(container, {
      onHudUpdate: (frame) => setHud(frame),
      onShootCommand: (origin, dir, weapon) => {
        sendWs({ type: 'shoot', origin, dir, weapon });
      },
      onStateSync: (state) => {
        sendWs({ type: 'state', ...state });
      },
      onReloadCommand: () => {
        sendWs({ type: 'reload' });
      },
      onContextLoss: (lost) => setContextLost(lost),
    });
    engine.setPhase(phaseRef.current);
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [sendWs]);

  // Connect WebSocket with auto-reconnect
  useEffect(() => {
    let closed = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (phaseRef.current === 'playing' || joinedRef.current) {
          joinedRef.current = true;
          ws.send(
            JSON.stringify({
              type: 'join',
              name: callsignRef.current.trim() || 'Striker',
              preferredTeam: preferredTeamRef.current,
            } satisfies ClientMessage)
          );
        }
      };

      ws.onmessage = (event) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'welcome') {
          setLocalPlayerId(msg.playerId);
          engineRef.current?.setLocalPlayerId(msg.playerId);
          setSnapshot(msg.snapshot);
          engineRef.current?.ingestSnapshot(msg.snapshot);
        } else if (msg.type === 'snapshot') {
          setSnapshot(msg.snapshot);
          engineRef.current?.ingestSnapshot(msg.snapshot);
          if (msg.snapshot.phase === 'ended' && phaseRef.current === 'playing') {
            setPhase('gameover');
          } else if (msg.snapshot.phase === 'active' && phaseRef.current === 'gameover') {
            setPhase('playing');
          }
        } else if (msg.type === 'beam') {
          engineRef.current?.spawnBeam(msg.beam);
        } else if (msg.type === 'hit') {
          engineRef.current?.handleHitEvent(msg.targetId, msg.attackerId, msg.lethal);
        } else if (msg.type === 'elimination') {
          engineRef.current?.handleEliminationEvent(msg.event);
          setKillFeed((prev) => [msg.event, ...prev].slice(0, 4));
        } else if (msg.type === 'pickup') {
          engineRef.current?.handlePickupEvent(msg.playerId, msg.kind);
        }
      };

      ws.onclose = () => {
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 1200);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimer !== null) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [setPhase]);

  // Global keyboard shortcuts for shell transitions
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (phaseRef.current === 'title') {
        if (!inInput && (e.code === 'Enter' || e.code === 'Space')) {
          e.preventDefault();
          startGame();
        }
        return;
      }

      if (e.code === 'KeyM' && !inInput) {
        handleToggleMute();
      } else if (e.code === 'KeyP' || e.code === 'Escape') {
        if (phaseRef.current === 'playing') {
          e.preventDefault();
          setPhase('paused');
        } else if (phaseRef.current === 'paused') {
          e.preventDefault();
          setPhase('playing');
        }
      } else if (e.code === 'Tab' && phaseRef.current === 'playing') {
        e.preventDefault();
        setShowScoreboard((s) => !s);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleToggleMute, setPhase, startGame]);

  const handleSelectWeapon = useCallback((weapon: WeaponId) => {
    engineRef.current?.selectWeapon(weapon);
  }, []);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#090d14]">
      {/* Dedicated isolated WebGL canvas mount */}
      <div ref={mountRef} data-testid="arena-viewport" className="fixed inset-0 w-full h-full" />

      {contextLost && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#090d14]/95 p-6 text-center">
          <div className="max-w-sm space-y-2">
            <h2 className="text-xl font-display font-bold text-amber-300">
              Graphics Context Suspended
            </h2>
            <p className="text-sm text-slate-300">
              Restoring 3D arena rendering. If it persists, reload the page.
            </p>
          </div>
        </div>
      )}

      {phase === 'title' && (
        <TitleOverlay
          callsign={callsign}
          onCallsignChange={setCallsign}
          preferredTeam={preferredTeam}
          onPreferredTeamChange={setPreferredTeam}
          onStart={startGame}
          activeCombatants={snapshot?.players.length ?? 16}
        />
      )}

      {phase === 'playing' && (
        <GameHud
          hud={hud}
          snapshot={snapshot}
          localPlayerId={localPlayerId}
          killFeed={killFeed}
          muted={muted}
          onToggleMute={handleToggleMute}
          onPause={() => setPhase('paused')}
          onToggleScoreboard={() => setShowScoreboard((s) => !s)}
          onSelectWeapon={handleSelectWeapon}
        />
      )}

      {phase === 'playing' && showScoreboard && snapshot && (
        <ScoreboardOverlay
          snapshot={snapshot}
          localPlayerId={localPlayerId}
          onClose={() => setShowScoreboard(false)}
        />
      )}

      {phase === 'paused' && (
        <PauseModal
          onResume={() => setPhase('playing')}
          onRestart={handleRestartMatch}
          onExitTitle={() => setPhase('title')}
        />
      )}

      {phase === 'gameover' && snapshot && (
        <GameOverModal
          snapshot={snapshot}
          localPlayerId={localPlayerId}
          onPlayAgain={handleRestartMatch}
          onExitTitle={() => setPhase('title')}
        />
      )}
    </main>
  );
}
