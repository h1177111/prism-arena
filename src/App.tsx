import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { TitleOverlay } from './components/TitleOverlay.tsx';
import {
  LaserArenaEngine,
  type EngineHudFrame,
  type RangeHudStats,
} from './game/LaserArenaEngine.ts';
import { soundEngine } from './game/audio.ts';
import type { LocalArenaSession } from './game/localArenaSession.ts';
import {
  detectTouchEnvironment,
  isOfflineModeForced,
  resolveWebSocketUrl,
} from './game/mobile.ts';
import { DEFAULT_MAP_ID, isValidMapId } from './shared/maps.ts';
import type { OperatorId } from './shared/operators.ts';
import { DEFAULT_ATTACHMENTS, type WeaponAttachments } from './shared/gunplay.ts';
import {
  loadSettings,
  saveSettings,
  type UserSettings,
} from './shared/settings.ts';
import type {
  ChatMessage,
  ClientMessage,
  EliminationEvent,
  GameMode,
  GamePhase,
  MapId,
  MatchSnapshot,
  ReportReason,
  SecondaryGadgetId,
  ServerMessage,
  TeamId,
  WeaponId,
} from './shared/types.ts';
import {
  loadFeaturedOperator,
  loadSavedLoadouts,
  saveFeaturedOperator,
  saveOperatorLoadout,
  type OperatorSavedLoadout,
} from './components/tacticalUiData.ts';
import { fetchCurrentUser, reportLocalMatch } from './game/accountApi.ts';
import type { CustomMatchRules, PlayerProfileDto } from './shared/progression.ts';

const GameHud = lazy(() =>
  import('./components/GameHud.tsx').then((m) => ({ default: m.GameHud }))
);
const OperatorsRangeView = lazy(() =>
  import('./components/OperatorsRangeView.tsx').then((m) => ({ default: m.OperatorsRangeView }))
);
const SiegeLobbyModal = lazy(() =>
  import('./components/SiegeLobbyModal.tsx').then((m) => ({ default: m.SiegeLobbyModal }))
);
const GameOverModal = lazy(() =>
  import('./components/StatusModals.tsx').then((m) => ({ default: m.GameOverModal }))
);
const PauseModal = lazy(() =>
  import('./components/StatusModals.tsx').then((m) => ({ default: m.PauseModal }))
);
const ScoreboardOverlay = lazy(() =>
  import('./components/StatusModals.tsx').then((m) => ({ default: m.ScoreboardOverlay }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsTutorialModals.tsx').then((m) => ({ default: m.SettingsModal }))
);
const TutorialModal = lazy(() =>
  import('./components/SettingsTutorialModals.tsx').then((m) => ({ default: m.TutorialModal }))
);
const PoseDebugViewerModal = lazy(() =>
  import('./components/PoseDebugViewerModal.tsx').then((m) => ({ default: m.PoseDebugViewerModal }))
);
const CareerHubModal = lazy(() =>
  import('./components/CareerHubModal.tsx').then((m) => ({ default: m.CareerHubModal }))
);

function q2(v: number): number {
  return Math.round(v * 100);
}

function areHudFramesVisuallyEqual(
  a: EngineHudFrame,
  b: EngineHudFrame,
  isTactical: boolean
): boolean {
  if (a === b) return true;
  if (
    a.mapId !== b.mapId ||
    q2(a.hp) !== q2(b.hp) ||
    a.maxHp !== b.maxHp ||
    q2(a.shield) !== q2(b.shield) ||
    a.maxShield !== b.maxShield ||
    q2(a.energy) !== q2(b.energy) ||
    a.maxEnergy !== b.maxEnergy ||
    a.reloading !== b.reloading ||
    a.overcharged !== b.overcharged ||
    a.weapon !== b.weapon ||
    q2(a.hitmarkerAlpha) !== q2(b.hitmarkerAlpha) ||
    a.hitmarkerLethal !== b.hitmarkerLethal ||
    a.hitmarkerSeq !== b.hitmarkerSeq ||
    a.hitmarkerKind !== b.hitmarkerKind ||
    q2(a.hitmarkerIntensity) !== q2(b.hitmarkerIntensity) ||
    a.hitmarkerStreak !== b.hitmarkerStreak ||
    q2(a.hitPulseAlpha) !== q2(b.hitPulseAlpha) ||
    q2(a.shakeX) !== q2(b.shakeX) ||
    q2(a.shakeY) !== q2(b.shakeY) ||
    q2(a.shakeRot) !== q2(b.shakeRot) ||
    q2(a.damageFlashAlpha) !== q2(b.damageFlashAlpha) ||
    a.damagePulseSeq !== b.damagePulseSeq ||
    q2(a.damageArcAlpha) !== q2(b.damageArcAlpha) ||
    q2(a.damageArcAngleDeg) !== q2(b.damageArcAngleDeg) ||
    a.spectatingName !== b.spectatingName ||
    a.spectatingOperatorId !== b.spectatingOperatorId ||
    q2(a.spectatingHp) !== q2(b.spectatingHp) ||
    a.spectatingMaxHp !== b.spectatingMaxHp ||
    a.spectatingWeapon !== b.spectatingWeapon ||
    a.alive !== b.alive ||
    a.eliminated !== b.eliminated ||
    a.respawnSec !== b.respawnSec ||
    a.kills !== b.kills ||
    a.deaths !== b.deaths ||
    a.score !== b.score ||
    a.team !== b.team ||
    a.operatorId !== b.operatorId ||
    a.gadgetCharges !== b.gadgetCharges ||
    a.maxGadgetCharges !== b.maxGadgetCharges ||
    a.gadgetCooldownSec !== b.gadgetCooldownSec ||
    a.breachCharges !== b.breachCharges ||
    a.maxBreachCharges !== b.maxBreachCharges ||
    a.breachCooldownSec !== b.breachCooldownSec ||
    a.crouching !== b.crouching ||
    a.prone !== b.prone ||
    q2(a.lean) !== q2(b.lean) ||
    a.leanTarget !== b.leanTarget ||
    a.rappelling !== b.rappelling ||
    a.rappelInverted !== b.rappelInverted ||
    a.rappelPrompt !== b.rappelPrompt ||
    q2(a.rappelChannelProgress) !== q2(b.rappelChannelProgress) ||
    q2(a.rappelGadgetProgress) !== q2(b.rappelGadgetProgress) ||
    a.rappelWallSprinting !== b.rappelWallSprinting ||
    a.reverseFriendlyFire !== b.reverseFriendlyFire ||
    a.sidearmAvailable !== b.sidearmAvailable ||
    a.stanching !== b.stanching ||
    a.shieldActive !== b.shieldActive ||
    q2(a.shieldDurability) !== q2(b.shieldDurability) ||
    a.cloaked !== b.cloaked ||
    a.jammed !== b.jammed ||
    a.slowed !== b.slowed ||
    a.revealed !== b.revealed ||
    a.vestArmor !== b.vestArmor ||
    a.nearPrompt !== b.nearPrompt ||
    q2(a.adsBlend) !== q2(b.adsBlend) ||
    a.isAds !== b.isAds ||
    a.floorLabel !== b.floorLabel ||
    a.roomCallout !== b.roomCallout ||
    a.compassCardinal !== b.compassCardinal ||
    a.compassDeg !== b.compassDeg ||
    a.traversalPrompt !== b.traversalPrompt ||
    a.reinforcements !== b.reinforcements ||
    a.downed !== b.downed ||
    a.downedRemainingSec !== b.downedRemainingSec ||
    a.obsCamMode !== b.obsCamMode ||
    a.obsCamLabel !== b.obsCamLabel ||
    a.obsCamIndex !== b.obsCamIndex ||
    a.obsCamCount !== b.obsCamCount ||
    a.obsScanCooldownSec !== b.obsScanCooldownSec ||
    a.obsCamKind !== b.obsCamKind ||
    a.obsCamDestroyed !== b.obsCamDestroyed ||
    q2(a.droneJumpCooldownFrac) !== q2(b.droneJumpCooldownFrac) ||
    a.droneJammed !== b.droneJammed ||
    a.droneCharges !== b.droneCharges ||
    a.placeableCameras !== b.placeableCameras ||
    q2(a.flashedAlpha) !== q2(b.flashedAlpha) ||
    a.carryingDefuser !== b.carryingDefuser
  ) {
    return false;
  }
  if (!isTactical) {
    if (
      Math.round(a.localX * 10) !== Math.round(b.localX * 10) ||
      Math.round(a.localZ * 10) !== Math.round(b.localZ * 10) ||
      q2(a.localYaw) !== q2(b.localYaw)
    ) {
      return false;
    }
  }
  const ar = a.replayOverlay;
  const br = b.replayOverlay;
  if (ar !== br) {
    if (
      !ar ||
      !br ||
      ar.kind !== br.kind ||
      ar.remainingSec !== br.remainingSec ||
      ar.killerName !== br.killerName ||
      ar.victimName !== br.victimName ||
      ar.weapon !== br.weapon
    ) {
      return false;
    }
  }
  return true;
}

const INITIAL_HUD: EngineHudFrame = {
  mapId: DEFAULT_MAP_ID,
  hp: 100,
  maxHp: 100,
  shield: 75,
  maxShield: 75,
  energy: 26,
  maxEnergy: 26,
  reloading: false,
  overcharged: false,
  weapon: 'pulse',
  hitmarkerAlpha: 0,
  hitmarkerLethal: false,
  hitmarkerSeq: 0,
  hitmarkerKind: 'hull',
  hitmarkerIntensity: 0.6,
  hitmarkerStreak: 0,
  hitPulseAlpha: 0,
  shakeX: 0,
  shakeY: 0,
  shakeRot: 0,
  damageFlashAlpha: 0,
  damagePulseSeq: 0,
  damageArcAlpha: 0,
  damageArcAngleDeg: 0,
  spectatingName: null,
  spectatingOperatorId: null,
  spectatingHp: 0,
  spectatingMaxHp: 100,
  spectatingWeapon: null,
  replayOverlay: null,
  alive: true,
  eliminated: false,
  respawnSec: 0,
  localX: -34,
  localZ: 0,
  localYaw: -Math.PI / 2,
  kills: 0,
  deaths: 0,
  score: 0,
  team: 'cobalt',
  operatorId: 'cinder',
  gadgetCharges: 2,
  maxGadgetCharges: 2,
  gadgetCooldownSec: 0,
  breachCharges: 2,
  maxBreachCharges: 2,
  breachCooldownSec: 0,
  crouching: false,
  prone: false,
  lean: 0,
  leanTarget: 0,
  rappelling: false,
  rappelInverted: false,
  rappelPrompt: null,
  rappelChannelProgress: 0,
  rappelGadgetProgress: 0,
  rappelWallSprinting: false,
  reverseFriendlyFire: false,
  attachments: DEFAULT_ATTACHMENTS,
  sidearmAvailable: false,
  stanching: false,
  shieldActive: false,
  shieldDurability: 0,
  cloaked: false,
  jammed: false,
  slowed: false,
  revealed: false,
  vestArmor: false,
  nearPrompt: null,
  adsBlend: 0,
  isAds: false,
  floorLabel: 'EXT',
  roomCallout: 'WEST COURTYARD',
  compassCardinal: 'E',
  compassDeg: 90,
  traversalPrompt: null,
  reinforcements: 0,
  downed: false,
  downedRemainingSec: 0,
  obsCamMode: 'none',
  obsCamLabel: null,
  obsCamIndex: 0,
  obsCamCount: 4,
  obsScanCooldownSec: 0,
  obsCamKind: 'none',
  obsCamDestroyed: false,
  droneJumpCooldownFrac: 1,
  droneJammed: false,
  droneCharges: 0,
  placeableCameras: 0,
  flashedAlpha: 0,
  carryingDefuser: false,
};

const INITIAL_RANGE_STATS: RangeHudStats = {
  operatorId: 'cinder',
  distanceM: 10,
  liveDistanceM: 10,
  targetMode: 'bullseye',
  shotsFired: 0,
  hits: 0,
  bullseyeHits: 0,
  totalDamage: 0,
  lastHitDamage: 0,
  dummyHp: 100,
  dummyMaxHp: 100,
  dummyShield: 50,
  dummyMaxShield: 50,
  hitPoints: [],
};

const AUTOSTART =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('autostart') === '1';

const INITIAL_QUERY_MAP: MapId | undefined = (() => {
  if (typeof window === 'undefined') return undefined;
  const raw = new URLSearchParams(window.location.search).get('map');
  return raw && isValidMapId(raw) ? raw : undefined;
})();

const INITIAL_QUERY_MODE: GameMode = (() => {
  if (typeof window === 'undefined') return 'tactical';
  const raw = new URLSearchParams(window.location.search).get('mode');
  return raw === 'classic' ? 'classic' : 'tactical';
})();

const PREVIEW_MAP_MODE =
  typeof window !== 'undefined' &&
  Boolean(new URLSearchParams(window.location.search).get('previewMap'));

const PERF_PROBE_MODE =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('perfProbe') === '1';

const PERF_SEQUENCE_MODE =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('perfSequence') === '1';

const INITIAL_PHASE: GamePhase = AUTOSTART ? 'playing' : 'title';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<LaserArenaEngine | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const localSessionRef = useRef<LocalArenaSession | null>(null);
  const pendingJoinRef = useRef<ClientMessage | null>(null);
  const phaseRef = useRef<GamePhase>(INITIAL_PHASE);
  const joinedRef = useRef(INITIAL_PHASE === 'playing');

  const [phase, setPhaseState] = useState<GamePhase>(INITIAL_PHASE);
  const [callsign, setCallsign] = useState('Striker');
  const [preferredTeam, setPreferredTeam] = useState<TeamId | 'auto'>('auto');
  const [gameMode, setGameMode] = useState<GameMode>(INITIAL_QUERY_MODE);
  const [featuredOperatorId, setFeaturedOperatorId] = useState<OperatorId>(() => loadFeaturedOperator());
  const [operatorId, setOperatorId] = useState<OperatorId>(() => loadFeaturedOperator());
  const [savedLoadouts, setSavedLoadouts] = useState<Partial<Record<OperatorId, OperatorSavedLoadout>>>(() =>
    loadSavedLoadouts()
  );
  const [localPlayerId, setLocalPlayerId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<MatchSnapshot | null>(null);
  const [hud, setHud] = useState<EngineHudFrame>(INITIAL_HUD);
  const [rangeStats, setRangeStats] = useState<RangeHudStats>(INITIAL_RANGE_STATS);
  const [killFeed, setKillFeed] = useState<EliminationEvent[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [mutedChatIds, setMutedChatIds] = useState<Set<string>>(() => new Set());
  const [mutedVoiceIds, setMutedVoiceIds] = useState<Set<string>>(() => new Set());
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [settings, setSettings] = useState<UserSettings>(() => loadSettings());
  const [showSettings, setShowSettings] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [careerTab, setCareerTab] = useState<'overview' | 'operators' | 'history' | 'leaderboard' | null>(null);
  const [accountProfile, setAccountProfile] = useState<PlayerProfileDto | null>(null);
  const [progressionUpdate, setProgressionUpdate] = useState<{
    xpGained: number;
    mmrDelta: number;
    newLevel: number;
    newMmr: number;
    rankLabel: string;
  } | null>(null);
  const activeCustomRulesRef = useRef<Partial<CustomMatchRules> | undefined>(undefined);
  const reportedLocalMatchIdRef = useRef<number>(0);
  const [showPoseDebug, setShowPoseDebug] = useState(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('dev') === '1'
  );
  const [tacticalBanner, setTacticalBanner] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [touchEnabled, setTouchEnabled] = useState(() => detectTouchEnvironment());
  const [showScoreboard, setShowScoreboard] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [perfProbeJson, setPerfProbeJson] = useState<string | null>(null);
  const roomCodeRef = useRef<string | undefined>(undefined);
  const reconnectTokenRef = useRef<string | undefined>(undefined);
  const rttSeqRef = useRef(1);

  const callsignRef = useRef(callsign);
  callsignRef.current = callsign;
  const preferredTeamRef = useRef(preferredTeam);
  preferredTeamRef.current = preferredTeam;
  const gameModeRef = useRef(gameMode);
  gameModeRef.current = gameMode;
  const operatorIdRef = useRef(operatorId);
  operatorIdRef.current = operatorId;
  const featuredOperatorIdRef = useRef(featuredOperatorId);
  featuredOperatorIdRef.current = featuredOperatorId;
  const savedLoadoutsRef = useRef(savedLoadouts);
  savedLoadoutsRef.current = savedLoadouts;
  const modalOpenRef = useRef(false);
  modalOpenRef.current = showSettings || showTutorial || showPoseDebug || careerTab !== null;
  const bannerTimerRef = useRef<number | null>(null);
  const lastReactSnapshotAtRef = useRef<number>(0);
  const lastSnapshotKeyRef = useRef<string>('');

  const setPhase = useCallback((next: GamePhase) => {
    phaseRef.current = next;
    setPhaseState(next);
    document.body.dataset.state = next;
    if (next === 'lobby' || next === 'playing') {
      void import('./components/GameHud.tsx');
    }
    if (next === 'title') {
      engineRef.current?.setShowcaseOperator(featuredOperatorIdRef.current, 'cobalt');
      engineRef.current?.setShowcaseLayout('center');
    } else if (next === 'operators') {
      engineRef.current?.setShowcaseOperator(operatorIdRef.current, 'cobalt');
      engineRef.current?.setShowcaseLayout('right');
    }
    engineRef.current?.setPhase(next);
    if (next !== 'playing') {
      setShowScoreboard(false);
    }
  }, []);

  const showBanner = useCallback((label: string) => {
    setTacticalBanner(label);
    if (bannerTimerRef.current !== null) clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => {
      setTacticalBanner(null);
    }, 3200);
  }, []);

  const syncPhaseFromSnapshot = useCallback(
    (snap: MatchSnapshot) => {
      if (
        phaseRef.current === 'title' ||
        phaseRef.current === 'paused' ||
        phaseRef.current === 'operators' ||
        phaseRef.current === 'range'
      ) {
        return;
      }
      if (snap.lobby && snap.lobby.stage !== 'live') {
        if (phaseRef.current !== 'lobby') {
          setPhase('lobby');
        }
        return;
      }
      if (snap.phase === 'ended' && phaseRef.current !== 'gameover') {
        setPhase('gameover');
      } else if (snap.phase === 'active' && (phaseRef.current === 'lobby' || phaseRef.current === 'gameover')) {
        setPhase('playing');
      }
    },
    [setPhase]
  );

  const handleServerMessage = useCallback(
    (msg: ServerMessage) => {
      if (msg.type === 'welcome') {
        setRoomError(null);
        if (msg.roomCode) {
          roomCodeRef.current = msg.roomCode;
          try {
            sessionStorage.setItem('prism_room_code', msg.roomCode);
          } catch {}
        }
        if (msg.reconnectToken) {
          reconnectTokenRef.current = msg.reconnectToken;
          try {
            sessionStorage.setItem('prism_reconnect_token', msg.reconnectToken);
          } catch {}
        }
        setLocalPlayerId(msg.playerId);
        engineRef.current?.setLocalPlayerId(msg.playerId);
        lastReactSnapshotAtRef.current = performance.now();
        setSnapshot(msg.snapshot);
        engineRef.current?.ingestSnapshot(msg.snapshot);
        syncPhaseFromSnapshot(msg.snapshot);
      } else if (msg.type === 'room_error') {
        setRoomError(msg.message);
        showBanner(msg.message);
        if (msg.code === 'KICKED' || msg.code === 'ROOM_NOT_FOUND' || msg.code === 'ROOM_LOCKED') {
          setPhase('title');
        }
      } else if (msg.type === 'pong_rtt') {
        const rtt = Math.max(0, Date.now() - msg.clientTime);
        engineRef.current?.setEstimatedLagMs(Math.round(rtt * 0.5));
      } else if (msg.type === 'snapshot') {
        engineRef.current?.ingestSnapshot(msg.snapshot);
        syncPhaseFromSnapshot(msg.snapshot);
        const s = msg.snapshot;
        const nowPerf = performance.now();
        const key = `${s.phase}|${s.mapId}|${s.matchId}|${s.lobby?.stage ?? ''}|${s.tactical?.roundPhase ?? ''}|${s.tactical?.plantedSiteId ?? ''}|${s.tactical?.channelState?.action ?? ''}|${s.teamScores.cobalt}:${s.teamScores.crimson}|${s.players.length}`;
        const minInterval =
          phaseRef.current === 'playing'
            ? s.mode === 'tactical'
              ? 250
              : 100
            : 180;
        if (key !== lastSnapshotKeyRef.current || nowPerf - lastReactSnapshotAtRef.current >= minInterval) {
          lastSnapshotKeyRef.current = key;
          lastReactSnapshotAtRef.current = nowPerf;
          setSnapshot(s);
        }
      } else if (msg.type === 'beam') {
        engineRef.current?.spawnBeam(msg.beam);
      } else if (msg.type === 'explosion') {
        engineRef.current?.handleExplosionEvent(msg.explosion);
      } else if (msg.type === 'hit') {
        engineRef.current?.handleHitEvent(
          msg.targetId,
          msg.attackerId,
          msg.lethal,
          msg.damage,
          msg.remainingShield,
          msg.shieldBroken,
          msg.headshot
        );
      } else if (msg.type === 'elimination') {
        engineRef.current?.handleEliminationEvent(msg.event);
        setKillFeed((prev) => [msg.event, ...prev].slice(0, 4));
      } else if (msg.type === 'pickup') {
        engineRef.current?.handlePickupEvent(msg.playerId, msg.kind);
      } else if (msg.type === 'tactical_event') {
        engineRef.current?.handleTacticalEvent(msg);
        if (msg.label) {
          showBanner(msg.label);
        }
      } else if (msg.type === 'chat') {
        setChatMessages((prev) => [...prev, msg.message].slice(-24));
      } else if (msg.type === 'report_ack') {
        showBanner(`Report submitted (${msg.reason.replace('_', ' ')})`);
      } else if (msg.type === 'progression_update') {
        setProgressionUpdate({
          xpGained: msg.xpGained,
          mmrDelta: msg.mmrDelta,
          newLevel: msg.newLevel,
          newMmr: msg.newMmr,
          rankLabel: msg.rankLabel,
        });
        fetchCurrentUser().then((res) => {
          if (res.authenticated && res.profile) setAccountProfile(res.profile);
        });
      }
    },
    [showBanner, syncPhaseFromSnapshot]
  );

  const sendMessage = useCallback((msg: ClientMessage) => {
    const localSession = localSessionRef.current;
    if (localSession) {
      localSession.send(msg);
      return;
    }
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
      return;
    }
    if (msg.type === 'join') {
      pendingJoinRef.current = msg;
    }
  }, []);

  const startGame = useCallback(
    (roomOpts?: {
      createPrivate?: boolean;
      roomCode?: string;
      customRules?: Partial<CustomMatchRules>;
    }) => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      void import('./components/GameHud.tsx');
      setRoomError(null);
      setProgressionUpdate(null);
      activeCustomRulesRef.current = roomOpts?.customRules;
      joinedRef.current = true;
      const useSiegeLobby = !AUTOSTART;
      setPhase(useSiegeLobby ? 'lobby' : 'playing');
      sendMessage({
        type: 'join',
        name: callsignRef.current.trim() || 'Striker',
        preferredTeam: preferredTeamRef.current,
        mode: gameModeRef.current,
        mapId: INITIAL_QUERY_MAP,
        operatorId: operatorIdRef.current,
        useSiegeLobby,
        createPrivate: roomOpts?.createPrivate,
        roomCode: roomOpts?.roomCode,
        customRules: roomOpts?.customRules,
      });
    },
    [sendMessage, setPhase]
  );

  // Lightweight QA hook for headless/browser map-switch profiling (zero UI chrome)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const qa = {
      loadMap(mapId: MapId, mode?: GameMode) {
        if (!isValidMapId(mapId)) return false;
        const nextMode: GameMode = mode ?? gameModeRef.current;
        if (nextMode !== gameModeRef.current) {
          gameModeRef.current = nextMode;
          setGameMode(nextMode);
        }
        joinedRef.current = true;
        setPhase('playing');
        sendMessage({
          type: 'join',
          name: callsignRef.current.trim() || 'Striker',
          preferredTeam: preferredTeamRef.current,
          mode: nextMode,
          mapId,
          operatorId: operatorIdRef.current,
          useSiegeLobby: false,
        });
        return true;
      },
      getPhase() {
        return phaseRef.current;
      },
    };
    (window as unknown as { __PRISM_QA__?: typeof qa }).__PRISM_QA__ = qa;
    let cancelled = false;
    let seqTimer: number | null = null;
    if (PERF_PROBE_MODE && PERF_SEQUENCE_MODE) {
      const steps: Array<{ label: string; mapId: MapId; mode: GameMode }> = [
        { label: 'annex_1', mapId: 'annex', mode: 'tactical' },
        { label: 'harbor', mapId: 'harbor', mode: 'tactical' },
        { label: 'observatory', mapId: 'observatory', mode: 'tactical' },
        { label: 'annex_2', mapId: 'annex', mode: 'tactical' },
        { label: 'labyrinth_tactical', mapId: 'labyrinth', mode: 'tactical' },
        { label: 'classic_8v8', mapId: 'labyrinth', mode: 'classic' },
      ];
      const results: Record<string, unknown> = {};
      const runStep = (idx: number) => {
        if (cancelled) return;
        const perf = (window as unknown as {
          __PRISM_PERF__?: { sample: () => Record<string, unknown>; resetSamples: () => void };
        }).__PRISM_PERF__;
        if (!perf) {
          seqTimer = window.setTimeout(() => runStep(idx), 400);
          return;
        }
        if (idx >= steps.length) {
          const a1 = results.annex_1 as { geometries?: number; textures?: number } | undefined;
          const a2 = results.annex_2 as { geometries?: number; textures?: number } | undefined;
          const g1 = a1?.geometries ?? 0;
          const g2 = a2?.geometries ?? 0;
          const t1 = a1?.textures ?? 0;
          const t2 = a2?.textures ?? 0;
          setPerfProbeJson(
            JSON.stringify({
              done: true,
              checkpoints: results,
              leakDelta: {
                geometriesDelta: g2 - g1,
                geometriesPct: g1 > 0 ? Number((((g2 - g1) / g1) * 100).toFixed(2)) : 0,
                texturesDelta: t2 - t1,
                texturesPct: t1 > 0 ? Number((((t2 - t1) / t1) * 100).toFixed(2)) : 0,
              },
            })
          );
          return;
        }
        const st = steps[idx];
        qa.loadMap(st.mapId, st.mode);
        setPerfProbeJson(JSON.stringify({ done: false, currentStep: st.label, completed: Object.keys(results) }));
        seqTimer = window.setTimeout(() => {
          if (cancelled) return;
          perf.resetSamples();
          seqTimer = window.setTimeout(() => {
            if (cancelled) return;
            results[st.label] = perf.sample();
            runStep(idx + 1);
          }, 1800);
        }, 1600);
      };
      seqTimer = window.setTimeout(() => runStep(0), 1200);
    } else if (PERF_PROBE_MODE) {
      seqTimer = window.setInterval(() => {
        const perf = (window as unknown as { __PRISM_PERF__?: { sample: () => unknown } }).__PRISM_PERF__;
        if (perf) setPerfProbeJson(JSON.stringify({ done: true, sample: perf.sample() }));
      }, 1000);
    }
    return () => {
      cancelled = true;
      if (seqTimer !== null) {
        clearTimeout(seqTimer);
        clearInterval(seqTimer);
      }
      delete (window as unknown as { __PRISM_QA__?: typeof qa }).__PRISM_QA__;
    };
  }, [sendMessage, setPhase]);

  // Load persisted server account profile on mount (graceful Guest fallback when unauthenticated/offline)
  useEffect(() => {
    fetchCurrentUser().then((res) => {
      if (res.authenticated && res.profile) {
        setAccountProfile(res.profile);
        setCallsign(res.profile.displayName);
      }
    });
  }, []);

  // When running in local/offline bot session while authenticated, report match completion to server DB
  useEffect(() => {
    if (
      phase !== 'gameover' ||
      !snapshot ||
      !localPlayerId ||
      !accountProfile ||
      !localSessionRef.current ||
      reportedLocalMatchIdRef.current === snapshot.matchId
    ) {
      return;
    }
    const me = snapshot.players.find((p) => p.id === localPlayerId);
    if (!me) return;
    reportedLocalMatchIdRef.current = snapshot.matchId;
    const myTeam = me.team;
    const roundsWon = myTeam === 'cobalt' ? snapshot.teamScores.cobalt : snapshot.teamScores.crimson;
    const roundsLost = myTeam === 'cobalt' ? snapshot.teamScores.crimson : snapshot.teamScores.cobalt;
    reportLocalMatch({
      matchId: snapshot.matchId,
      playlist: snapshot.mode === 'classic' ? 'classic' : (snapshot.rules?.playlist ?? 'versus_bots'),
      objectiveMode: snapshot.rules?.objectiveMode ?? 'bomb',
      mapId: snapshot.mapId,
      operatorId: me.operatorId,
      won: snapshot.winner === myTeam,
      draw: snapshot.winner === 'draw',
      roundsWon,
      roundsLost,
      kills: me.kills,
      deaths: me.deaths,
      headshots: 0,
      plants: me.plants ?? 0,
      defuses: me.defuses ?? 0,
    }).then((res) => {
      if (res.profile) setAccountProfile(res.profile);
      if (res.outcome) setProgressionUpdate(res.outcome);
    });
  }, [phase, snapshot, localPlayerId, accountProfile]);

  const handleHostControl = useCallback(
    (action: 'lock_room' | 'start_match', locked?: boolean) => {
      sendMessage({ type: 'room_control', action, locked });
    },
    [sendMessage]
  );

  const handleRestartMatch = useCallback(() => {
    setProgressionUpdate(null);
    const useSiegeLobby = !AUTOSTART;
    setPhase(useSiegeLobby ? 'lobby' : 'playing');
    sendMessage({
      type: 'restart',
      mode: gameModeRef.current,
      useSiegeLobby,
      customRules: activeCustomRulesRef.current,
    });
  }, [sendMessage, setPhase]);

  const handleVoteSurrender = useCallback(() => {
    sendMessage({ type: 'surrender_vote', vote: true });
    setPhase('playing');
  }, [sendMessage, setPhase]);

  const handleVoteMap = useCallback(
    (mapId: MapId, lockNow = false) => {
      sendMessage({ type: 'vote_map', mapId, lockNow });
    },
    [sendMessage]
  );

  const handleBanOperator = useCallback(
    (id: OperatorId, lockNow = false) => {
      sendMessage({ type: 'ban_operator', operatorId: id, lockNow });
    },
    [sendMessage]
  );

  const handleSelectSite = useCallback(
    (pairId: string) => {
      sendMessage({ type: 'select_site', pairId });
    },
    [sendMessage]
  );

  const handleUpdateSettings = useCallback((next: UserSettings) => {
    setSettings(next);
    saveSettings(next);
    engineRef.current?.applySettings(next);
  }, []);

  const handleSendChat = useCallback(
    (channel: 'team' | 'all', text: string) => {
      sendMessage({ type: 'chat', channel, text });
    },
    [sendMessage]
  );

  const handleReportPlayer = useCallback(
    (targetPlayerId: string, reason: ReportReason) => {
      sendMessage({ type: 'report_player', targetPlayerId, reason });
    },
    [sendMessage]
  );

  const handleToggleMuteChat = useCallback((pid: string) => {
    setMutedChatIds((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });
  }, []);

  const handleToggleMuteVoice = useCallback((pid: string) => {
    setMutedVoiceIds((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });
  }, []);

  const handleSelectLoadout = useCallback(
    (
      weapon?: WeaponId,
      secondaryGadget?: SecondaryGadgetId,
      attachments?: Partial<WeaponAttachments>
    ) => {
      sendMessage({ type: 'select_loadout', weapon, secondaryGadget, attachments });
    },
    [sendMessage]
  );

  const handleVoteRematch = useCallback(() => {
    sendMessage({ type: 'rematch_vote', vote: true });
  }, [sendMessage]);

  const handleSelectLobbyOperator = useCallback(
    (id: OperatorId) => {
      setOperatorId(id);
      sendMessage({ type: 'select_operator', operatorId: id });
    },
    [sendMessage]
  );

  const handleSelectSpawn = useCallback(
    (spawnId: string) => {
      sendMessage({ type: 'select_spawn', spawnId });
    },
    [sendMessage]
  );

  const handleReadyDeploy = useCallback(() => {
    sendMessage({ type: 'ready_deploy' });
    setPhase('playing');
  }, [sendMessage, setPhase]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  }, []);

  const handleToggleTouch = useCallback(() => {
    setTouchEnabled((prev) => !prev);
  }, []);

  const handleToggleVoiceMute = useCallback(() => {
    setVoiceMuted((v) => !v);
  }, []);

  const handlePause = useCallback(() => {
    setPhase('paused');
  }, [setPhase]);

  const handleToggleScoreboard = useCallback(() => {
    setShowScoreboard((s) => !s);
  }, []);

  // Initialize Three.js Engine once
  useEffect(() => {
    document.body.dataset.state = phaseRef.current;
    const container = mountRef.current;
    if (!container) return;

    const engine = new LaserArenaEngine(container, {
      onHudUpdate: (frame) => {
        setHud((prev) =>
          areHudFramesVisuallyEqual(prev, frame, gameModeRef.current === 'tactical') ? prev : frame
        );
      },
      onRangeUpdate: (stats) => setRangeStats(stats),
      onShootCommand: (origin, dir, weapon, ads, shotDelayMs) => {
        sendMessage({ type: 'shoot', origin, dir, weapon, ads, shotDelayMs });
      },
      onStateSync: (state) => {
        sendMessage({ type: 'state', ...state });
      },
      onRappelActionCommand: (action, targetAnchorId, windowId) => {
        sendMessage({ type: 'rappel_action', action, targetAnchorId, windowId });
      },
      onReloadCommand: () => {
        sendMessage({ type: 'reload' });
      },
      onGadgetCommand: (origin, dir) => {
        sendMessage({ type: 'gadget', origin, dir });
      },
      onBreachChargeCommand: (origin, dir) => {
        sendMessage({ type: 'breach_charge', origin, dir });
      },
      onInteractChange: (active) => {
        sendMessage({ type: 'interact', active });
      },
      onMeleeCommand: (origin, dir) => {
        sendMessage({ type: 'melee', origin, dir });
      },
      onPingCommand: (x, y, z, kind, label) => {
        sendMessage({ type: 'ping', x, y, z, kind, label });
      },
      onCamScanCommand: (targetIds, camId, camPos) => {
        sendMessage({ type: 'cam_scan', targetIds, camId, camPos });
      },
      onDroneDeployCommand: () => {
        sendMessage({ type: 'drone_deploy' });
      },
      onDroneInputCommand: (input) => {
        sendMessage({ type: 'drone_input', ...input });
      },
      onPlaceCameraCommand: (origin, dir) => {
        sendMessage({ type: 'place_camera', origin, dir });
      },
      onPickupGadgetCommand: (gadgetId) => {
        sendMessage({ type: 'pickup_gadget', gadgetId });
      },
      onDropDefuserCommand: () => {
        sendMessage({ type: 'drop_defuser' });
      },
      onContextLoss: (lost) => setContextLost(lost),
    });
    engine.setShowcaseOperator(featuredOperatorIdRef.current, 'cobalt');
    engine.setShowcaseLayout('center');
    engine.setPhase(phaseRef.current);
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [sendMessage]);

  // Connect WebSocket with automatic standalone offline 8v8 bot arena fallback
  useEffect(() => {
    let closed = false;
    let localFallbackStarting = false;
    let reconnectTimer: number | null = null;
    let fallbackTimer: number | null = null;

    const startLocalFallback = () => {
      if (closed || localSessionRef.current || localFallbackStarting) return;
      localFallbackStarting = true;
      import('./game/localArenaSession.ts')
        .then(({ LocalArenaSession }) => {
          localFallbackStarting = false;
          if (closed || localSessionRef.current) return;
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) return;
          const session = new LocalArenaSession(handleServerMessage);
          localSessionRef.current = session;
          const pendingJoin = pendingJoinRef.current;
          if (pendingJoin) {
            pendingJoinRef.current = null;
            joinedRef.current = true;
            session.send(pendingJoin);
          } else if (
            phaseRef.current === 'playing' ||
            phaseRef.current === 'lobby' ||
            joinedRef.current
          ) {
            joinedRef.current = true;
            session.send({
              type: 'join',
              name: callsignRef.current.trim() || 'Striker',
              preferredTeam: preferredTeamRef.current,
              mode: gameModeRef.current,
              mapId: INITIAL_QUERY_MAP,
              operatorId: operatorIdRef.current,
              useSiegeLobby: phaseRef.current === 'lobby',
            });
          }
        })
        .catch(() => {
          localFallbackStarting = false;
        });
    };

    const stopLocalFallback = () => {
      localFallbackStarting = false;
      if (localSessionRef.current) {
        localSessionRef.current.dispose();
        localSessionRef.current = null;
      }
    };

    const wsUrl = resolveWebSocketUrl(import.meta.env.VITE_WS_URL, window.location);
    if (isOfflineModeForced() || !wsUrl) {
      startLocalFallback();
      return () => {
        closed = true;
        stopLocalFallback();
      };
    }

    const connect = () => {
      if (closed) return;
      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        startLocalFallback();
        return;
      }
      wsRef.current = ws;

      if (fallbackTimer !== null) clearTimeout(fallbackTimer);
      fallbackTimer = window.setTimeout(() => {
        if (!closed && ws.readyState !== WebSocket.OPEN) {
          startLocalFallback();
        }
      }, 1500);

      ws.onopen = () => {
        if (fallbackTimer !== null) {
          clearTimeout(fallbackTimer);
          fallbackTimer = null;
        }
        stopLocalFallback();
        const pendingJoin = pendingJoinRef.current;
        if (pendingJoin) {
          pendingJoinRef.current = null;
          joinedRef.current = true;
          ws.send(JSON.stringify(pendingJoin));
        } else if (phaseRef.current === 'playing' || phaseRef.current === 'lobby' || joinedRef.current) {
          joinedRef.current = true;
          ws.send(
            JSON.stringify({
              type: 'join',
              name: callsignRef.current.trim() || 'Striker',
              preferredTeam: preferredTeamRef.current,
              mode: gameModeRef.current,
              mapId: INITIAL_QUERY_MAP,
              operatorId: operatorIdRef.current,
              useSiegeLobby: phaseRef.current === 'lobby',
              roomCode: roomCodeRef.current,
              reconnectToken: reconnectTokenRef.current,
            } satisfies ClientMessage)
          );
        }
        ws.send(
          JSON.stringify({
            type: 'ping_rtt',
            seq: rttSeqRef.current++,
            clientTime: Date.now(),
          } satisfies ClientMessage)
        );
      };

      ws.onmessage = (event) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }
        handleServerMessage(msg);
      };

      ws.onerror = () => {
        if (!closed && !localSessionRef.current) {
          startLocalFallback();
        }
      };

      ws.onclose = () => {
        if (!closed) {
          if (!localSessionRef.current) {
            startLocalFallback();
          }
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimer !== null) clearTimeout(reconnectTimer);
      if (fallbackTimer !== null) clearTimeout(fallbackTimer);
      wsRef.current?.close();
      wsRef.current = null;
      stopLocalFallback();
    };
  }, [handleServerMessage]);

  // Global keyboard shortcuts for shell transitions
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (e.code === 'F8') {
        e.preventDefault();
        setShowPoseDebug((v) => !v);
        return;
      }

      if (phaseRef.current === 'title') {
        if (!inInput && !modalOpenRef.current && (e.code === 'Enter' || e.code === 'Space')) {
          e.preventDefault();
          startGame();
        }
        return;
      }

      if (phaseRef.current === 'operators') {
        if (e.code === 'Escape') {
          e.preventDefault();
          setPhase('title');
        }
        return;
      }

      if (phaseRef.current === 'range') {
        if (e.code === 'KeyM' && !inInput) {
          handleToggleMute();
        } else if (e.code === 'Tab') {
          e.preventDefault();
          setPhase('operators');
        } else if (e.code === 'Escape') {
          if (document.pointerLockElement) {
            document.exitPointerLock?.();
            return;
          }
          e.preventDefault();
          setPhase('title');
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

  const handleTriggerGadget = useCallback(() => {
    engineRef.current?.triggerGadget();
  }, []);

  const handleTriggerBreachCharge = useCallback(() => {
    engineRef.current?.triggerBreachCharge();
  }, []);

  const handleToggleCrouch = useCallback(() => {
    engineRef.current?.toggleCrouch();
  }, []);

  const handleToggleProne = useCallback(() => {
    engineRef.current?.toggleProne();
  }, []);

  const handleSelectTopTab = useCallback(
    (tab: 'combat' | 'operators') => {
      if (tab === 'operators') {
        engineRef.current?.setRangeOperator(operatorIdRef.current);
        setPhase('operators');
      } else {
        setPhase('title');
      }
    },
    [setPhase]
  );

  const handleSelectRangeOperator = useCallback((id: OperatorId) => {
    setOperatorId(id);
    engineRef.current?.setRangeOperator(id);
    engineRef.current?.setShowcaseOperator(id, 'cobalt');
  }, []);

  const handleSetFeaturedOperator = useCallback((id: OperatorId) => {
    setFeaturedOperatorId(id);
    saveFeaturedOperator(id);
    if (phaseRef.current === 'title') {
      engineRef.current?.setShowcaseOperator(id, 'cobalt');
    }
  }, []);

  const handleSaveOperatorLoadout = useCallback(
    (opId: OperatorId, loadout: OperatorSavedLoadout) => {
      const next = saveOperatorLoadout(opId, loadout);
      setSavedLoadouts(next);
      if (opId === operatorIdRef.current) {
        engineRef.current?.setRangeLoadout(loadout.weapon, loadout.attachments);
      }
    },
    []
  );

  const handleShowcaseChange = useCallback(
    (opId: OperatorId, team: TeamId, layout: 'center' | 'right' | 'backdrop') => {
      engineRef.current?.setShowcaseOperator(opId, team);
      engineRef.current?.setShowcaseLayout(layout);
    },
    []
  );

  const handleEnterRange = useCallback(() => {
    const opId = operatorIdRef.current;
    engineRef.current?.setRangeOperator(opId);
    const saved = savedLoadoutsRef.current[opId];
    if (saved) {
      engineRef.current?.setRangeLoadout(saved.weapon, saved.attachments);
    }
    setPhase('range');
  }, [setPhase]);

  const handleSetRangeDistance = useCallback((m: 5 | 10 | 20 | 30) => {
    engineRef.current?.setRangeDistance(m);
  }, []);

  const handleSetRangeTargetMode = useCallback((mode: 'bullseye' | 'dummy') => {
    engineRef.current?.setRangeTargetMode(mode);
  }, []);

  const handleClearRangeHits = useCallback(() => {
    engineRef.current?.clearRangeHits();
  }, []);

  const handleLeanChange = useCallback((dir: -1 | 0 | 1) => {
    engineRef.current?.setTouchLean(dir);
  }, []);

  const handleInteractChange = useCallback((active: boolean) => {
    engineRef.current?.setInteractHeld(active);
  }, []);

  const handleTouchMove = useCallback((right: number, forward: number, sprinting: boolean) => {
    engineRef.current?.setTouchMove(right, forward, sprinting);
  }, []);

  const handleTouchLook = useCallback((dx: number, dy: number) => {
    engineRef.current?.addLookDelta(dx, dy);
  }, []);

  const handleTouchFireChange = useCallback((firing: boolean) => {
    engineRef.current?.setTouchFiring(firing);
  }, []);

  const handleTouchJumpStart = useCallback(() => {
    engineRef.current?.triggerJump();
  }, []);

  const handleTouchJumpEnd = useCallback(() => {
    engineRef.current?.releaseJump();
  }, []);

  const handleTouchReload = useCallback(() => {
    engineRef.current?.triggerReload();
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

      {phase === 'title' && !PREVIEW_MAP_MODE && (
        <TitleOverlay
          callsign={callsign}
          onCallsignChange={setCallsign}
          preferredTeam={preferredTeam}
          onPreferredTeamChange={setPreferredTeam}
          gameMode={gameMode}
          onGameModeChange={setGameMode}
          featuredOperatorId={featuredOperatorId}
          onChangeFeaturedOperator={handleSetFeaturedOperator}
          profile={accountProfile}
          onSelectTab={handleSelectTopTab}
          onOpenCareer={(t) => setCareerTab(t ?? 'overview')}
          onOpenRange={handleEnterRange}
          onOpenSettings={() => setShowSettings(true)}
          onOpenTutorial={() => setShowTutorial(true)}
          onStart={startGame}
          activeCombatants={snapshot?.players.length ?? 16}
          touchEnabled={touchEnabled}
          roomError={roomError}
        />
      )}

      <Suspense fallback={null}>
        {(phase === 'operators' || phase === 'range') && (
          <OperatorsRangeView
            inRange={phase === 'range'}
            operatorId={operatorId}
            featuredOperatorId={featuredOperatorId}
            savedLoadout={savedLoadouts[operatorId]}
            activeCombatants={snapshot?.players.length ?? 16}
            hud={hud}
            rangeStats={rangeStats}
            muted={muted}
            touchEnabled={touchEnabled}
            onSelectTab={handleSelectTopTab}
            onSelectOperator={handleSelectRangeOperator}
            onSetFeaturedOperator={handleSetFeaturedOperator}
            onSaveLoadout={handleSaveOperatorLoadout}
            onShowcaseChange={handleShowcaseChange}
            onOpenSettings={() => setShowSettings(true)}
            onOpenTutorial={() => setShowTutorial(true)}
            onEnterRange={handleEnterRange}
            onExitRangeToOperators={() => setPhase('operators')}
            onExitToCombat={() => setPhase('title')}
            onSetDistance={handleSetRangeDistance}
            onSetTargetMode={handleSetRangeTargetMode}
            onClearHits={handleClearRangeHits}
            onToggleMute={handleToggleMute}
            onToggleTouch={handleToggleTouch}
            onSelectWeapon={handleSelectWeapon}
            onTriggerGadget={handleTriggerGadget}
            onTriggerBreachCharge={handleTriggerBreachCharge}
            onToggleCrouch={handleToggleCrouch}
            onToggleProne={handleToggleProne}
            onLeanChange={handleLeanChange}
            onTouchMove={handleTouchMove}
            onTouchLook={handleTouchLook}
            onTouchFireChange={handleTouchFireChange}
            onTouchJumpStart={handleTouchJumpStart}
            onTouchJumpEnd={handleTouchJumpEnd}
            onTouchReload={handleTouchReload}
          />
        )}

        {phase === 'lobby' && snapshot && (
          <SiegeLobbyModal
            snapshot={snapshot}
            localPlayerId={localPlayerId}
            selectedOperatorId={operatorId}
            onVoteMap={handleVoteMap}
            onBanOperator={handleBanOperator}
            onSelectOperator={handleSelectLobbyOperator}
            onSelectSite={handleSelectSite}
            onSelectLoadout={handleSelectLoadout}
            onSelectSpawn={handleSelectSpawn}
            onReadyDeploy={handleReadyDeploy}
            onBackToTitle={() => setPhase('title')}
            onOpenSettings={() => setShowSettings(true)}
            onHostControl={handleHostControl}
            onShowcaseChange={handleShowcaseChange}
          />
        )}

        {phase === 'playing' && (
          <GameHud
            hud={hud}
            snapshot={snapshot}
            localPlayerId={localPlayerId}
            killFeed={killFeed}
            tacticalBanner={tacticalBanner}
            chatMessages={chatMessages}
            mutedChatIds={mutedChatIds}
            voiceMuted={voiceMuted}
            colorBlindMode={settings.colorBlindMode}
            onToggleVoiceMute={handleToggleVoiceMute}
            onSendChat={handleSendChat}
            muted={muted}
            touchEnabled={touchEnabled}
            onToggleMute={handleToggleMute}
            onToggleTouch={handleToggleTouch}
            onPause={handlePause}
            onToggleScoreboard={handleToggleScoreboard}
            onSelectWeapon={handleSelectWeapon}
            onTriggerGadget={handleTriggerGadget}
            onTriggerBreachCharge={handleTriggerBreachCharge}
            onToggleCrouch={handleToggleCrouch}
            onToggleProne={handleToggleProne}
            onLeanChange={handleLeanChange}
            onInteractChange={handleInteractChange}
            onTouchMove={handleTouchMove}
            onTouchLook={handleTouchLook}
            onTouchFireChange={handleTouchFireChange}
            onTouchJumpStart={handleTouchJumpStart}
            onTouchJumpEnd={handleTouchJumpEnd}
            onTouchReload={handleTouchReload}
          />
        )}

        {phase === 'playing' && showScoreboard && snapshot && (
          <ScoreboardOverlay
            snapshot={snapshot}
            localPlayerId={localPlayerId}
            mutedChatIds={mutedChatIds}
            mutedVoiceIds={mutedVoiceIds}
            onToggleMuteChat={handleToggleMuteChat}
            onToggleMuteVoice={handleToggleMuteVoice}
            onReportPlayer={handleReportPlayer}
            onClose={() => setShowScoreboard(false)}
          />
        )}

        {phase === 'paused' && (
          <PauseModal
            onResume={() => setPhase('playing')}
            onRestart={handleRestartMatch}
            onOpenSettings={() => setShowSettings(true)}
            onVoteSurrender={handleVoteSurrender}
            canSurrender={snapshot?.mode === 'tactical'}
            onExitTitle={() => setPhase('title')}
          />
        )}

        {careerTab !== null && (
          <CareerHubModal
            profile={accountProfile}
            initialTab={careerTab}
            onProfileChange={(next) => {
              setAccountProfile(next);
              if (next) setCallsign(next.displayName);
            }}
            onClose={() => setCareerTab(null)}
          />
        )}

        {showSettings && (
          <SettingsModal
            settings={settings}
            onChange={handleUpdateSettings}
            onOpenPoseDebug={() => {
              setShowSettings(false);
              setShowPoseDebug(true);
            }}
            onClose={() => setShowSettings(false)}
          />
        )}

        {showPoseDebug && (
          <PoseDebugViewerModal
            initialOperatorId={operatorId}
            onClose={() => setShowPoseDebug(false)}
          />
        )}

        {showTutorial && (
          <TutorialModal
            onClose={() => setShowTutorial(false)}
            onOpenRange={handleEnterRange}
          />
        )}

        {phase === 'gameover' && snapshot && (
          <GameOverModal
            snapshot={snapshot}
            localPlayerId={localPlayerId}
            progressionUpdate={progressionUpdate}
            onPlayAgain={handleRestartMatch}
            onVoteRematch={handleVoteRematch}
            onExitTitle={() => setPhase('title')}
          />
        )}
      </Suspense>
      {PERF_PROBE_MODE && perfProbeJson && (
        <pre
          data-testid="perf-probe"
          className="fixed bottom-1 left-1 z-[9999] max-w-[95vw] overflow-auto bg-black/80 px-2 py-1 text-[10px] text-emerald-300 pointer-events-none"
        >
          {perfProbeJson}
        </pre>
      )}
    </main>
  );
}
