import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ADS_SPEED_MULTIPLIER,
  BASE_MOVE_SPEED,
  CROUCH_SPEED_MULTIPLIER,
  GRAVITY,
  JUMP_VELOCITY,
  LEAN_MAX_ROLL_RAD,
  PLAYER_EYE_HEIGHT,
  PRONE_SPEED_MULTIPLIER,
  RAPPEL_CLIMB_SPEED,
  SLOW_WALK_MULTIPLIER,
  SPRINT_MULTIPLIER,
  clampToPrepStagingPosition,
  computeAuthoritativeHeadPos,
  computeDamageBreakdown,
  computeLeanCameraOffset,
  findNearbyRappelAnchor,
  findObjectiveSiteAt,
  getEyeHeightForStance,
  getHitboxHeightForStance,
  groundHeightAt,
  hasLineOfSight,
  rayIntersectsPlayerHitbox,
  raycastArenaWallsWithHit,
  resolveHorizontalCollision,
} from '../shared/arena.ts';
import {
  DEFAULT_ATTACHMENTS,
  SIGHT_SPECS,
  TACTICAL_WEAPON_PROFILES,
  computeEffectiveAdsMs,
  computeLeanSpamPenaltyMs,
  getSpeedTierMoveSpeed,
  sampleWeaponRecoil,
  type WeaponAttachments,
} from '../shared/gunplay.ts';
import { isDefenderPickupableGadget } from '../shared/gadgets.ts';
import { computeAudioOcclusion, resolveSurfaceMaterial } from '../shared/intel.ts';
import {
  ReplayRecorder,
  computeDamageArcAngleDeg,
  sampleClipPose,
  type KillcamClip,
} from '../shared/replay.ts';
import { DEFAULT_SETTINGS, type UserSettings } from '../shared/settings.ts';
import { DEFAULT_MAP_ID, getMapDefinition, isValidMapId } from '../shared/maps.ts';
import { OPERATORS, type OperatorId } from '../shared/operators.ts';
import { findVisibleCameraTargets, getMapSecurityCameras } from '../shared/siegeCameras.ts';
import {
  RAPPEL_ATTACH_CHANNEL_MS,
  RAPPEL_CORNER_WRAP_MS,
  RAPPEL_CREST_OVER_MS,
  RAPPEL_GADGET_DEPLOY_MS,
  RAPPEL_INVERT_TRANSITION_MS,
  RAPPEL_WINDOW_ENTRY_MS,
  clampRappelLook,
  computeCornerWrapDurationMs,
  findAlignedRappelWindow,
  findCornerWrapTarget,
  findRappelCandidate,
  getRappelFacadeSpan,
  getRappelWallBasis,
  mapRappelInputs,
  resolveRappelAttachCancel,
  sampleRappelTransition,
  smoothstep01,
  stepRappelPlanarMovement,
  type ActiveRappelTransition,
  type AlignedRappelWindow,
  type RappelCandidate,
} from '../shared/rappel.ts';
import {
  CLASSIC_JUMP_VELOCITY,
  TACTICAL_JUMP_VELOCITY,
  detectTraversalCandidate,
  sampleTraversalPose,
  type ActiveTraversal,
  type TraversalCandidate,
} from '../shared/traversal.ts';
import {
  WEAPONS,
  type BeamEvent,
  type EliminationEvent,
  type ExplosionEvent,
  type GamePhase,
  type LobbyStage,
  type MapId,
  type MatchSnapshot,
  type PickupKind,
  type PlayerState,
  type TacticalEventKind,
  type TeamId,
  type WallHole,
  type WeaponId,
} from '../shared/types.ts';
import { computeSpatialAudio, soundEngine, type WorldSoundOrigin } from './audio.ts';
import {
  computeCombatantPose,
  computeViewmodelTransform,
  type CombatantActionPose,
} from './animations.ts';
import {
  MAP_THEMES,
  RANGE_ATMOSPHERE,
  formatCompassHeading,
  resolveRoomCallout,
} from './siegeAtmosphere.ts';
import {
  computeHitFeedback,
  sampleCameraShake,
  type HitmarkerKind,
} from './hitFeedback.ts';
import { detectTouchEnvironment, triggerHaptic } from './mobile.ts';
import {
  TEAM_COLORS,
  applyCombatantHitFlash,
  buildArenaScene,
  buildBlasterViewModel,
  buildCameraVisual,
  buildCombatantRig,
  buildDroneVisual,
  buildFiringRangeScene,
  buildGadgetVisual,
  buildLobbyBriefingScene,
  buildPickupRig,
  buildRappelRopeVisual,
  buildTacticalWorldVisuals,
  disposeObject3D,
  setDetailedModelsEnabled,
  updateCombatantRigLod,
  type BlasterViewModel,
  type CombatantRig,
  type FiringRangeScene,
  type LobbyBriefingScene,
  type RangeHitDot,
  type RappelRopeVisual,
  type TacticalWorldVisuals,
} from './models.ts';

// Module-scope scratch math helpers (zero GC inside frame loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _color = new THREE.Color();

interface PooledBeam {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  expiresAt: number;
  duration: number;
  baseRadius: number;
  length: number;
}

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  rot: number;
  spin: number;
  r: number;
  g: number;
  b: number;
}

interface RemoteVisual {
  id: string;
  team: TeamId;
  archetype: PlayerState['archetype'];
  operatorId: OperatorId;
  rig: CombatantRig;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  currX: number;
  currY: number;
  currZ: number;
  currYaw: number;
  prevY: number;
  stridePhase: number;
  lastStepIndex: number;
  smoothSpeed: number;
  smoothStrafe: number;
  smoothCrouch: number;
  smoothProne: number;
  smoothLean: number;
  recoilKick: number;
  hitFlinch: number;
  muzzleFlashAlpha: number;
  hitFlashUntil: number;
  hitFlashDurationMs: number;
  hitFlashLethal: boolean;
  wasHitFlashing: boolean;
  spawnStartAt: number;
  koStartAt: number;
  wasDead: boolean;
  rappelRope: RappelRopeVisual;
  rappelInvertBlend: number;
}

interface ShockwaveFx {
  active: boolean;
  sphere: THREE.Mesh;
  ring: THREE.Mesh;
  sphereMat: THREE.MeshBasicMaterial;
  ringMat: THREE.MeshBasicMaterial;
  startedAt: number;
  durationMs: number;
  maxRadius: number;
}

export interface RangeHudStats {
  operatorId: OperatorId;
  distanceM: 5 | 10 | 20 | 30;
  liveDistanceM: number;
  targetMode: 'bullseye' | 'dummy';
  shotsFired: number;
  hits: number;
  bullseyeHits: number;
  totalDamage: number;
  lastHitDamage: number;
  dummyHp: number;
  dummyMaxHp: number;
  dummyShield: number;
  dummyMaxShield: number;
  hitPoints: RangeHitDot[];
}

export interface EngineHudFrame {
  mapId: MapId;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  energy: number;
  maxEnergy: number;
  reloading: boolean;
  overcharged: boolean;
  weapon: WeaponId;
  hitmarkerAlpha: number;
  hitmarkerLethal: boolean;
  hitmarkerSeq: number;
  hitmarkerKind: HitmarkerKind;
  hitmarkerIntensity: number;
  hitmarkerStreak: number;
  hitPulseAlpha: number;
  shakeX: number;
  shakeY: number;
  shakeRot: number;
  damageFlashAlpha: number;
  damagePulseSeq: number;
  damageArcAlpha: number;
  damageArcAngleDeg: number;
  spectatingName: string | null;
  spectatingOperatorId: OperatorId | null;
  spectatingHp: number;
  spectatingMaxHp: number;
  spectatingWeapon: WeaponId | null;
  replayOverlay: {
    kind: 'killcam' | 'round_replay';
    killerName: string;
    victimName: string;
    weapon: WeaponId;
    headshot?: boolean;
    remainingSec: number;
  } | null;
  alive: boolean;
  eliminated: boolean;
  respawnSec: number;
  localX: number;
  localZ: number;
  localYaw: number;
  kills: number;
  deaths: number;
  score: number;
  team: TeamId;
  operatorId: OperatorId;
  gadgetCharges: number;
  maxGadgetCharges: number;
  gadgetCooldownSec: number;
  breachCharges: number;
  maxBreachCharges: number;
  breachCooldownSec: number;
  crouching: boolean;
  prone: boolean;
  lean: number;
  leanTarget: -1 | 0 | 1;
  rappelling: boolean;
  rappelInverted: boolean;
  rappelPrompt: string | null;
  rappelChannelProgress: number;
  rappelGadgetProgress: number;
  rappelWallSprinting: boolean;
  reverseFriendlyFire: boolean;
  attachments: WeaponAttachments;
  sidearmAvailable: boolean;
  stanching: boolean;
  shieldActive: boolean;
  shieldDurability: number;
  cloaked: boolean;
  jammed: boolean;
  slowed: boolean;
  revealed: boolean;
  vestArmor: boolean;
  nearPrompt: string | null;
  adsBlend: number;
  isAds: boolean;
  floorLabel: 'EXT' | '1F' | '2F';
  roomCallout: string;
  compassCardinal: string;
  compassDeg: number;
  traversalPrompt: string | null;
  reinforcements: number;
  downed: boolean;
  downedRemainingSec: number;
  obsCamMode: 'none' | 'drone' | 'cctv';
  obsCamLabel: string | null;
  obsCamIndex: number;
  obsCamCount: number;
  obsScanCooldownSec: number;
  obsCamKind: 'none' | 'drone' | 'fixed_cam' | 'placeable_cam';
  obsCamDestroyed: boolean;
  droneJumpCooldownFrac: number;
  droneJammed: boolean;
  droneCharges: number;
  placeableCameras: number;
  flashedAlpha: number;
  carryingDefuser: boolean;
}

export interface EngineCallbacks {
  onHudUpdate: (frame: EngineHudFrame) => void;
  onRangeUpdate?: (stats: RangeHudStats) => void;
  onShootCommand: (
    origin: [number, number, number],
    dir: [number, number, number],
    weapon: WeaponId,
    ads?: boolean,
    shotDelayMs?: number
  ) => void;
  onStateSync: (state: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    vx: number;
    vz: number;
    weapon: WeaponId;
    crouching: boolean;
    prone: boolean;
    lean: number;
    rappelling: boolean;
    rappelAnchorId: string | null;
    rappelInverted?: boolean;
    sprinting?: boolean;
    slowWalk?: boolean;
    stanching?: boolean;
  }) => void;
  onRappelActionCommand?: (
    action: 'toggle_invert' | 'window_entry' | 'corner_wrap',
    targetAnchorId?: string,
    windowId?: string
  ) => void;
  onReloadCommand: () => void;
  onGadgetCommand: (origin: [number, number, number], dir: [number, number, number]) => void;
  onBreachChargeCommand: (origin: [number, number, number], dir: [number, number, number]) => void;
  onInteractChange: (active: boolean) => void;
  onMeleeCommand?: (origin: [number, number, number], dir: [number, number, number]) => void;
  onPingCommand?: (x: number, y: number, z: number, kind?: 'yellow' | 'red', label?: string) => void;
  onCamScanCommand?: (targetIds: string[], camId?: string, camPos?: [number, number, number]) => void;
  onDroneDeployCommand?: () => void;
  onDroneInputCommand?: (input: {
    droneId?: string;
    moveFwd: number;
    moveRight: number;
    yaw: number;
    pitch: number;
    jump?: boolean;
    active: boolean;
  }) => void;
  onPlaceCameraCommand?: (origin: [number, number, number], dir: [number, number, number]) => void;
  onPickupGadgetCommand?: (gadgetId?: string) => void;
  onDropDefuserCommand?: () => void;
  onContextLoss?: (lost: boolean) => void;
}

const MAX_BEAMS = 40;
const MAX_PARTICLES = 220;
const MAX_SHOCKWAVES = 8;

export class LaserArenaEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private centerLight: THREE.PointLight;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private isSoftwareGl: boolean;
  private frameId = 0;
  private disposed = false;

  private currentMapId: MapId = DEFAULT_MAP_ID;
  private previewMapId: MapId | null = null;
  private brokenIds = new Set<string>();
  private reinforcedIds = new Set<string>();
  private destructibleHoles = new Map<string, readonly WallHole[]>();
  private destructibleHoleSig = new Map<string, string>();
  private destructibleMap = new Map<string, NonNullable<MatchSnapshot['destructibles']>[number]>();
  private activePingIds = new Set<string>();
  private activeDroneIds = new Set<string>();
  private activeCamIds = new Set<string>();
  private activeGadgetIds = new Set<string>();
  private activeRemoteIds = new Set<string>();
  private beamGeo: THREE.CylinderGeometry;
  private swSphereGeo: THREE.SphereGeometry;
  private swRingGeo: THREE.RingGeometry;
  private channelHolsterBlend = 0;
  private arenaBuild: ReturnType<typeof buildArenaScene>;
  private tacticalWorld: TacticalWorldVisuals;
  private firingRange: FiringRangeScene;
  private lobbyBriefing: LobbyBriefingScene;
  private localRappelRope: RappelRopeVisual;
  private showcaseOperatorId: OperatorId = 'cinder';
  private showcaseTeam: TeamId = 'cobalt';
  private showcaseLayout: 'center' | 'right' | 'backdrop' = 'center';
  private menuPointerX = 0;
  private menuPointerY = 0;
  private menuCamPos = new THREE.Vector3(0, 1.36, 2.72);
  private menuCamLook = new THREE.Vector3(0, 1.24, 0);
  private rangeAttachments: WeaponAttachments = { ...DEFAULT_ATTACHMENTS };
  private blaster: BlasterViewModel | null = null;
  private blasterTeam: TeamId = 'cobalt';
  private remoteVisuals = new Map<string, RemoteVisual>();
  private snapshotPlayerMap = new Map<string, PlayerState>();
  private pickupMeshes = new Map<string, THREE.Group>();
  private gadgetMeshes = new Map<string, { group: THREE.Group; kind: string; team: TeamId; spawnAt: number }>();
  private pingMeshes = new Map<string, { group: THREE.Group; mat: THREE.MeshBasicMaterial; kind: 'yellow' | 'red' }>();
  private droneMeshes = new Map<string, { group: THREE.Group; lensMat: THREE.MeshStandardMaterial }>();
  private cameraMeshes = new Map<string, { group: THREE.Group; ledMat: THREE.MeshStandardMaterial }>();
  private pendingDroneJump = false;
  private lastDroneSyncAt = 0;
  private activeTraversal: ActiveTraversal | null = null;
  private traversalCandidate: TraversalCandidate | null = null;
  private traversalCamPitch = 0;
  private traversalCamRoll = 0;
  private traversalCamDip = 0;
  private traversalWeaponTuck = 0;
  private meleeAnim = 0;
  private lastMeleeAt = 0;
  private obsCamMode: 'none' | 'drone' | 'cctv' = 'none';
  private obsCamIndex = 0;
  private obsCamYawOffset = 0;
  private obsCamPitchOffset = 0;
  private droneX = 0;
  private droneY = 0;
  private droneZ = 0;
  private droneYaw = 0;
  private dronePitch = 0;
  private droneInitialized = false;
  private lastCamScanAt = 0;
  private beamPool: PooledBeam[] = [];
  private shockwaves: ShockwaveFx[] = [];
  private particleMesh: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private particleCursor = 0;

  // Lightweight read-only performance ring buffer (queried only via window.__PRISM_PERF__)
  private perfFrameDeltas = new Float32Array(120);
  private perfFrameCursor = 0;
  private perfFrameCount = 0;
  private perfLastRenderAt = 0;
  private perfLastCalls = 0;
  private perfLastTriangles = 0;
  private perfLastLines = 0;
  private perfLastPoints = 0;
  private perfLastFrame = 0;

  // Simulation state
  private phase: GamePhase = 'title';
  private localPlayerId: string | null = null;
  private latestSnapshot: MatchSnapshot | null = null;

  // Local player physics
  private px = -34;
  private py = 0;
  private pz = 0;
  private vy = 0;
  private vx = 0;
  private vz = 0;
  private yaw = -Math.PI / 2;
  private pitch = 0;
  private crouching = false;
  private prone = false;
  private targetLean: -1 | 0 | 1 = 0;
  private leanAmount = 0;
  private rappelling = false;
  private rappelAnchorId: string | null = null;
  private rappelInverted = false;
  private rappelInvertBlend = 0;
  private leanSwitchTimes: number[] = [];
  private burstShotCount = 0;
  private lastBurstShotAt = 0;
  private wasSprintingLocal = false;
  private sprintEndedAtLocal = 0;
  private lastProneCrawlAudioAt = 0;
  private lastHeartbeatAt = 0;
  private smoothEyeHeight = PLAYER_EYE_HEIGHT;
  private grounded = true;
  private coyoteUntil = 0;
  private jumpBufferUntil = 0;
  private localWalkDist = 0;
  private lastFootstepDist = 0;
  private wasLocalDead = false;
  private lastLocalMatchId = 0;
  private lastRoundNumber = 0;
  private lastRoundPhase = '';
  private lastLobbyStage: LobbyStage = 'live';
  private lastOperatorId: OperatorId = 'cinder';
  private interactDown = false;

  // Interactive Firing Range state
  private rangeOperatorId: OperatorId = 'cinder';
  private rangeDistanceM: 5 | 10 | 20 | 30 = 10;
  private rangeLiveDistM = 10;
  private rangeTargetMode: 'bullseye' | 'dummy' = 'bullseye';
  private rangeDots: RangeHitDot[] = [];
  private rangeShotsFired = 0;
  private rangeHits = 0;
  private rangeBullseyeHits = 0;
  private rangeTotalDamage = 0;
  private rangeLastDamage = 0;
  private rangeDummyHp = 100;
  private rangeDummyMaxHp = 100;
  private rangeDummyShield = 50;
  private rangeDummyMaxShield = 50;
  private rangeDummyHitFlashUntil = 0;
  private rangeDummyHitFlashMs = 120;
  private rangeDummyHitLethal = false;
  private rangeDummyResetAt = 0;
  private rangeDummySpawnAt = 0;
  private rangeDummyFlinch = 0;
  private rangeDummyShieldUntil = 0;
  private rangeEnergy = WEAPONS.pulse.maxEnergy;
  private rangeReloadStartAt = 0;
  private rangeReloadUntil = 0;
  private lastRangePushAt = 0;

  // Weapon & feedback
  private currentWeapon: WeaponId = 'pulse';
  private localLastFireAt = 0;
  private lastLaserSoundAt = 0;
  private weaponRecoil = 0;
  private recoilPitchOffset = 0;
  private recoilYawOffset = 0;
  private weaponSwapProgress = 1;
  private reloadAnim = 0;
  private blasterMuzzleFlash = 0;
  private sprintBlend = 0;
  private adsBlend = 0;
  private rappelBlend = 0;
  private rappelCandidate: RappelCandidate | null = null;
  private rappelAttachElapsedMs = 0;
  private rappelAttachAnchorId: string | null = null;
  private rappelLatchPlayed = false;
  private rappelCancelRecoveryUntil = 0;
  private activeRappelTransition: ActiveRappelTransition | null = null;
  private rappelInvertStartAt = 0;
  private rappelInvertFrom = 0;
  private rappelInvertTo = 0;
  private rappelWallSprintRoll = 0;
  private rappelWallStepDist = 0;
  private rappelWallSprinting = false;
  private rappelGadgetDeployStartAt = 0;
  private rappelGadgetDeployUntil = 0;
  private rappelAlignedWindow: AlignedRappelWindow | null = null;
  private rappelCamPitch = 0;
  private rappelCamRoll = 0;
  private rappelCamDip = 0;
  private rappelWeaponTuck = 0;
  private gadgetKick = 0;
  private moveSpeedBlend = 0;
  private lookSwayX = 0;
  private lookSwayY = 0;
  private landingDip = 0;
  private strafeRoll = 0;
  private hitstopUntil = 0;
  private trauma = 0;
  private shakePhase = 0;
  private hitFovKick = 0;
  private hudShakeX = 0;
  private hudShakeY = 0;
  private hudShakeRot = 0;
  private hitmarkerAlpha = 0;
  private hitmarkerLethal = false;
  private hitmarkerSeq = 0;
  private hitmarkerKind: HitmarkerKind = 'hull';
  private hitmarkerIntensity = 0.6;
  private hitmarkerStreak = 0;
  private lastHitAt = 0;
  private hitPulseAlpha = 0;
  private damageFlashAlpha = 0;
  private damagePulseSeq = 0;
  private damageArcAlpha = 0;
  private damageArcAngleDeg = 0;
  private userSettings: UserSettings = DEFAULT_SETTINGS;
  private replayRecorder = new ReplayRecorder();
  private activeReplay: KillcamClip | null = null;
  private lastRoundElim: EliminationEvent | null = null;
  private spectateIndex = 0;

  // Timing
  private lastFrameMs = performance.now();
  private lastSyncAt = 0;
  private lastHudPushAt = 0;

  // Inputs
  private keys = new Set<string>();
  private mouseDown = false;
  private adsHeld = false;
  private isDraggingLook = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerLockIgnoreUntil = 0;
  private pointerLockWarmupMoves = 0;
  private touchMoveRight = 0;
  private touchMoveForward = 0;
  private touchSprint = false;
  private touchFiring = false;
  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const searchParams =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const forceHighDetail = searchParams?.get('hq') === '1';
    const requestedPreviewMap = searchParams?.get('previewMap');
    if (isValidMapId(requestedPreviewMap)) {
      this.previewMapId = requestedPreviewMap;
      this.currentMapId = requestedPreviewMap;
    }

    // Keep the cheap procedural path on software GL unless ?hq=1 is explicitly requested.
    setDetailedModelsEnabled(!this.isSoftwareGl || forceHighDetail);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl || forceHighDetail,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    const maxDpr = detectTouchEnvironment() ? 1.0 : 1.25;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, maxDpr));
    const enableShadows = !this.isSoftwareGl || Boolean(this.previewMapId);
    this.renderer.shadowMap.enabled = enableShadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Bake static architecture/facade/prop shadows on demand (0ms per-frame shadow pass overhead!)
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = enableShadows;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.tabIndex = 0;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c1320);
    this.scene.fog = new THREE.FogExp2(0x0c1320, 0.0068);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.52;
    roomEnv.dispose();
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(this.previewMapId ? 58 : 76, width / height, 0.1, 160);
    this.scene.add(this.camera);

    // Three-point + per-map Siege atmosphere lighting rig
    this.hemiLight = new THREE.HemisphereLight(0xc7e0ff, 0x1e293b, 1.26);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffe7c7, 1.62);
    this.keyLight.position.set(24, 38, 18);
    if (enableShadows) {
      this.keyLight.castShadow = true;
      this.keyLight.shadow.mapSize.set(1024, 1024);
      this.keyLight.shadow.camera.left = -45;
      this.keyLight.shadow.camera.right = 45;
      this.keyLight.shadow.camera.top = 45;
      this.keyLight.shadow.camera.bottom = -45;
      this.keyLight.shadow.camera.near = 5;
      this.keyLight.shadow.camera.far = 95;
      this.keyLight.shadow.bias = -0.0005;
      this.keyLight.shadow.normalBias = 0.025;
    }
    this.scene.add(this.keyLight);

    // Central unshadowed interior fill PointLight
    this.centerLight = new THREE.PointLight(0xf8fafc, 36, 40, 1.35);
    this.centerLight.position.set(0, 6.2, 0);
    this.scene.add(this.centerLight);

    this.applyMapAtmosphere(this.currentMapId, false);

    // Build Arena for default map + dedicated Firing Range Bay
    const maxAniso = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    const initialMap = getMapDefinition(this.currentMapId);
    this.arenaBuild = buildArenaScene(this.scene, maxAniso, initialMap, () => {
      this.markShadowsDirty();
      if (this.previewMapId && typeof window !== 'undefined') {
        (window as unknown as { __PRISM_PREVIEW_READY?: boolean }).__PRISM_PREVIEW_READY = true;
      }
    });
    if (this.previewMapId) {
      this.arenaBuild.trussInst.visible = false;
    }
    this.tacticalWorld = buildTacticalWorldVisuals(this.scene, initialMap);
    if (this.previewMapId) {
      this.tacticalWorld.root.visible = false;
    }
    if (typeof window !== 'undefined') {
      const self = this;
      (window as unknown as { __PRISM_PERF__?: unknown }).__PRISM_PERF__ = {
        sample() {
          const count = self.perfFrameCount;
          let p50Ms = 0;
          let p95Ms = 0;
          let avgMs = 0;
          if (count > 0) {
            const arr = Array.from(self.perfFrameDeltas.subarray(0, count)).sort((a, b) => a - b);
            for (let i = 0; i < count; i++) avgMs += arr[i];
            avgMs /= count;
            p50Ms = arr[Math.floor((count - 1) * 0.5)] ?? 0;
            p95Ms = arr[Math.min(count - 1, Math.floor(count * 0.95))] ?? 0;
          }
          const mem = self.renderer.info.memory;
          return {
            calls: self.perfLastCalls,
            triangles: self.perfLastTriangles,
            lines: self.perfLastLines,
            points: self.perfLastPoints,
            frame: self.perfLastFrame,
            geometries: mem.geometries,
            textures: mem.textures,
            programs: self.renderer.info.programs?.length ?? 0,
            frameMs: Number(avgMs.toFixed(2)),
            p50Ms: Number(p50Ms.toFixed(2)),
            p95Ms: Number(p95Ms.toFixed(2)),
            fps: avgMs > 0 ? Number((1000 / avgMs).toFixed(1)) : 0,
            mapId: self.currentMapId,
            phase: self.phase,
            pixelRatio: self.renderer.getPixelRatio(),
            shadowsEnabled: self.renderer.shadowMap.enabled,
            remoteCount: self.remoteVisuals.size,
            samples: count,
          };
        },
        resetSamples() {
          self.perfFrameCursor = 0;
          self.perfFrameCount = 0;
          self.perfLastRenderAt = 0;
        },
      };
    }
    this.firingRange = buildFiringRangeScene(this.scene, maxAniso);
    this.lobbyBriefing = buildLobbyBriefingScene(this.scene, maxAniso);
    this.lobbyBriefing.setOperator(this.showcaseOperatorId, this.showcaseTeam);
    this.localRappelRope = buildRappelRopeVisual();
    this.scene.add(this.localRappelRope.group);

    // Build FPS Blaster Viewmodel
    this.attachBlaster('cobalt');

    // Initialize Pooled Laser Beams
    this.beamGeo = new THREE.CylinderGeometry(0.035, 0.035, 1, 6, 1, true);
    this.beamGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < MAX_BEAMS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.beamGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.beamPool.push({ mesh, mat, expiresAt: 0, duration: 0.16, baseRadius: 1, length: 1 });
    }

    // Initialize Pooled 3D Explosion Shockwaves
    this.swSphereGeo = new THREE.SphereGeometry(1, 16, 12);
    this.swRingGeo = new THREE.RingGeometry(0.68, 1, 28);
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const sphereMat = new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sphere = new THREE.Mesh(this.swSphereGeo, sphereMat);
      sphere.visible = false;
      this.scene.add(sphere);

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(this.swRingGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.visible = false;
      this.scene.add(ring);

      this.shockwaves.push({
        active: false,
        sphere,
        ring,
        sphereMat,
        ringMat,
        startedAt: 0,
        durationMs: 420,
        maxRadius: 6,
      });
    }

    // Initialize Zero-GC Instanced Particle Ring Buffer
    const pGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);

    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    const white = new THREE.Color(0xffffff);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.4,
        rot: 0,
        spin: 0,
        r: 1,
        g: 1,
        b: 1,
      });
      this.particleMesh.setMatrixAt(i, zeroMat);
      this.particleMesh.setColorAt(i, white);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Listeners
    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    this.lastFrameMs = performance.now();
    this.scheduleNextTick();
  }

  private attachBlaster(team: TeamId): void {
    if (this.blaster) {
      this.camera.remove(this.blaster.root);
      disposeObject3D(this.blaster.root);
    }
    this.blasterTeam = team;
    this.blaster = buildBlasterViewModel(team);
    this.blaster.setWeapon(this.currentWeapon);
    this.camera.add(this.blaster.root);
  }

  private startRangeReload(): void {
    const now = performance.now();
    if (now < this.rangeReloadUntil) return;
    const spec = WEAPONS[this.currentWeapon];
    this.rangeReloadStartAt = now;
    this.rangeReloadUntil = now + spec.reloadMs;
    this.reloadAnim = 1;
    soundEngine.playReload(this.currentWeapon);
    this.pushHudFrame();
  }

  private bindEvents(): void {
    const canvas = this.renderer.domElement;
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    canvas.addEventListener('contextmenu', this.onContextMenu);
    canvas.addEventListener('mousedown', this.onCanvasMouseDown);
    window.addEventListener('mouseup', this.onWindowMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  private unbindEvents(): void {
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('webglcontextlost', this.onContextLost);
    canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    canvas.removeEventListener('contextmenu', this.onContextMenu);
    canvas.removeEventListener('mousedown', this.onCanvasMouseDown);
    window.removeEventListener('mouseup', this.onWindowMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
  }

  private onContextMenu = (e: MouseEvent): void => {
    if (this.phase === 'playing' || this.phase === 'range') {
      e.preventDefault();
    }
  };

  private onPointerLockChange = (): void => {
    // Suppress Chromium's synthetic movementX/Y jump on pointer-lock transitions
    this.pointerLockIgnoreUntil = performance.now() + 140;
    this.pointerLockWarmupMoves = 2;
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onContextLoss?.(true);
  };

  private onContextRestored = (): void => {
    this.callbacks.onContextLoss?.(false);
  };

  private onCanvasMouseDown = (e: MouseEvent): void => {
    if (this.phase !== 'playing' && this.phase !== 'range') return;
    if (detectTouchEnvironment()) return;
    if (e.button === 1) {
      e.preventDefault();
      this.triggerPing();
      return;
    }
    if (e.button === 2) {
      e.preventDefault();
      if (this.obsCamMode !== 'none') return;
      if (!this.adsHeld) {
        this.adsHeld = true;
        soundEngine.playAds(true);
        this.pushHudFrame();
      }
      return;
    }
    if (e.button === 0) {
      if (this.obsCamMode !== 'none') {
        this.triggerObsScan();
        return;
      }
      this.mouseDown = true;
      this.isDraggingLook = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.renderer.domElement.focus();
      if (document.pointerLockElement !== this.renderer.domElement) {
        try {
          this.pointerLockWarmupMoves = 2;
          this.pointerLockIgnoreUntil = performance.now() + 140;
          const maybePromise = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
          if (maybePromise && typeof maybePromise.catch === 'function') {
            maybePromise.catch(() => {});
          }
        } catch {
          // PointerLock optional; fallback drag-look works cleanly
        }
      }
      this.tryFireWeapon();
    }
  };

  private onWindowMouseUp = (e: MouseEvent): void => {
    if (e.button === 2) {
      if (this.adsHeld) {
        this.adsHeld = false;
        soundEngine.playAds(false);
        this.pushHudFrame();
      }
      return;
    }
    if (e.button === 0) {
      this.mouseDown = false;
      this.isDraggingLook = false;
    }
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.phase === 'title' || this.phase === 'operators' || this.phase === 'lobby') {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      this.menuPointerX = (e.clientX / w) * 2 - 1;
      this.menuPointerY = -((e.clientY / h) * 2 - 1);
      return;
    }
    if (this.phase !== 'playing' && this.phase !== 'range') return;
    const locked = document.pointerLockElement === this.renderer.domElement;
    if (!locked && !this.isDraggingLook) return;

    const rawDx = locked ? e.movementX : e.clientX - this.lastPointerX;
    const rawDy = locked ? e.movementY : e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    if (locked && (this.pointerLockWarmupMoves > 0 || performance.now() < this.pointerLockIgnoreUntil)) {
      if (this.pointerLockWarmupMoves > 0) this.pointerLockWarmupMoves -= 1;
      return;
    }
    if (locked && (Math.abs(rawDx) > 105 || Math.abs(rawDy) > 105)) return;
    const dx = Math.max(-140, Math.min(140, rawDx));
    const dy = Math.max(-140, Math.min(140, rawDy));

    if (this.obsCamMode === 'drone') {
      const sens = 0.0028 * this.userSettings.droneSensitivity;
      this.droneYaw -= dx * sens;
      this.dronePitch = Math.max(-0.55, Math.min(0.65, this.dronePitch - dy * sens));
      return;
    }
    if (this.obsCamMode === 'cctv') {
      const sens = 0.0024 * this.userSettings.droneSensitivity;
      this.obsCamYawOffset = Math.max(-1.25, Math.min(1.25, this.obsCamYawOffset - dx * sens));
      this.obsCamPitchOffset = Math.max(-0.48, Math.min(0.45, this.obsCamPitchOffset - dy * sens));
      return;
    }

    // Dampen look sensitivity cleanly when Aiming Down Sights + apply saved Hip/ADS settings
    const adsSensScale =
      1 - this.adsBlend * (1 - this.userSettings.adsSensitivity * (this.currentWeapon === 'rail' ? 0.72 : 0.85));
    const sensitivity = 0.0024 * this.userSettings.hipSensitivity * adsSensScale;

    if (this.rappelling && !this.activeRappelTransition && this.rappelAnchorId) {
      const mappedLook = mapRappelInputs(0, 0, dx, dy, this.rappelInvertBlend > 0.5);
      const mapDef = getMapDefinition(this.currentMapId);
      const anchor = mapDef.rappels.find((r) => r.id === this.rappelAnchorId);
      const rawYaw = this.yaw - mappedLook.lookDx * sensitivity;
      const rawPitch = this.pitch - mappedLook.lookDy * sensitivity;
      if (anchor) {
        const clamped = clampRappelLook(rawYaw, rawPitch, anchor);
        this.yaw = clamped.yaw;
        this.pitch = clamped.pitch;
      } else {
        this.yaw = rawYaw;
        this.pitch = Math.max(-1.3, Math.min(1.3, rawPitch));
      }
      const swayScale = this.adsBlend > 0.5 ? 0 : adsSensScale;
      this.lookSwayX = Math.max(-0.035, Math.min(0.035, this.lookSwayX - mappedLook.lookDx * 0.0002 * swayScale));
      this.lookSwayY = Math.max(-0.025, Math.min(0.025, this.lookSwayY + mappedLook.lookDy * 0.00018 * swayScale));
      return;
    }

    this.yaw -= dx * sensitivity;
    this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch - dy * sensitivity));
    this.lookSwayX = Math.max(-0.045, Math.min(0.045, this.lookSwayX - dx * 0.00028 * adsSensScale));
    this.lookSwayY = Math.max(-0.035, Math.min(0.035, this.lookSwayY + dy * 0.00024 * adsSensScale));
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.phase !== 'playing' && this.phase !== 'range') return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    this.keys.add(e.code);

    if (e.code === 'Space' && this.activeReplay?.kind === 'killcam' && !e.repeat) {
      this.activeReplay = null;
      return;
    }
    if (
      (e.code === 'KeyQ' || e.code === 'ArrowLeft' || e.code === 'KeyE' || e.code === 'ArrowRight') &&
      !e.repeat &&
      this.obsCamMode === 'none'
    ) {
      const meSpec = this.localPlayerId ? this.snapshotPlayerMap.get(this.localPlayerId) : undefined;
      if (meSpec?.eliminated && this.latestSnapshot?.mode === 'tactical') {
        const delta = e.code === 'KeyQ' || e.code === 'ArrowLeft' ? -1 : 1;
        this.spectateIndex = (this.spectateIndex + delta + 16) % 16;
        this.pushHudFrame();
        return;
      }
    }
    if ((e.code === 'Digit5' || e.code === 'KeyT') && !e.repeat) {
      e.preventDefault();
      this.toggleObsCamera();
      return;
    }
    if (e.code === 'Digit6' && !e.repeat && this.phase === 'playing') {
      e.preventDefault();
      const me6 = this.localPlayerId ? this.snapshotPlayerMap.get(this.localPlayerId) : undefined;
      const tac6 = this.latestSnapshot?.tactical;
      if (me6 && tac6 && !me6.eliminated && !me6.downed) {
        if (me6.team === tac6.attackingTeam) {
          this.callbacks.onDroneDeployCommand?.();
        } else {
          _euler.set(this.pitch, this.yaw, 0, 'YXZ');
          _v1.set(0, 0, -1).applyEuler(_euler).normalize();
          const eyeH = getEyeHeightForStance(this.crouching, this.prone);
          this.callbacks.onPlaceCameraCommand?.(this.getPeekedEyeOrigin(eyeH), [_v1.x, _v1.y, _v1.z]);
        }
      }
      return;
    }

    if (this.obsCamMode !== 'none') {
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        if (this.obsCamMode === 'drone') {
          this.pendingDroneJump = true;
          soundEngine.playDroneJump();
        } else {
          this.triggerObsScan();
        }
      } else if (e.code === 'KeyF' && !e.repeat) {
        e.preventDefault();
        this.triggerObsScan();
      } else if (this.obsCamMode === 'cctv' && (e.code === 'KeyA' || e.code === 'KeyQ' || e.code === 'ArrowLeft') && !e.repeat) {
        this.cycleObsCamera(-1);
      } else if (this.obsCamMode === 'cctv' && (e.code === 'KeyD' || e.code === 'KeyE' || e.code === 'ArrowRight') && !e.repeat) {
        this.cycleObsCamera(1);
      } else if (e.code === 'KeyB' && !e.repeat) {
        this.triggerPing();
      }
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      this.jumpBufferUntil = performance.now() + 140;
    } else if (e.code === 'Digit1') {
      this.selectWeapon('pulse');
    } else if (e.code === 'Digit2') {
      this.selectWeapon('scatter');
    } else if (e.code === 'Digit3') {
      this.selectWeapon('rail');
    } else if (e.code === 'Digit4') {
      if (this.latestSnapshot?.mode === 'tactical' || this.phase === 'range') {
        this.selectWeapon('sidearm');
      }
    } else if (e.code === 'KeyR') {
      if (this.phase === 'playing') {
        const meNow = this.localPlayerId ? this.snapshotPlayerMap.get(this.localPlayerId) : undefined;
        soundEngine.playReload(this.currentWeapon, (meNow?.energy ?? 0) === 0);
        this.callbacks.onReloadCommand();
      } else {
        this.startRangeReload();
      }
    } else if (e.code === 'KeyQ' && !e.repeat) {
      this.toggleLean(-1);
    } else if (e.code === 'KeyE' && !e.repeat) {
      this.toggleLean(1);
    } else if ((e.code === 'KeyC' || e.code === 'ControlLeft') && !e.repeat) {
      if (this.rappelling && !this.activeRappelTransition) {
        const nextInv = !this.rappelInverted;
        this.rappelInverted = nextInv;
        this.rappelInvertStartAt = performance.now();
        this.rappelInvertFrom = this.rappelInvertBlend;
        this.rappelInvertTo = nextInv ? 1 : 0;
        soundEngine.playRappelInvert();
        this.callbacks.onRappelActionCommand?.('toggle_invert');
      } else if (!this.rappelling) {
        this.toggleCrouch();
      }
    } else if (e.code === 'KeyZ' && !e.repeat) {
      this.toggleProne();
    } else if (e.code === 'KeyX' && !e.repeat) {
      this.triggerGadget();
    } else if (e.code === 'KeyG' && !e.repeat) {
      this.triggerBreachCharge();
    } else if (e.code === 'KeyV' && !e.repeat) {
      this.triggerMelee();
    } else if (e.code === 'KeyB' && !e.repeat) {
      this.triggerPing();
    } else if (e.code === 'KeyU' && !e.repeat) {
      this.callbacks.onDropDefuserCommand?.();
    } else if (e.code === 'KeyF' && !e.repeat) {
      this.setInteractHeld(true);
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'Space' && this.vy > 0 && !this.activeTraversal) {
      // Variable jump cut
      this.vy *= 0.48;
    } else if (e.code === 'KeyF') {
      this.setInteractHeld(false);
    }
  };

  public triggerMelee(): void {
    if (this.phase !== 'playing' || this.obsCamMode !== 'none' || this.activeTraversal) return;
    const now = performance.now();
    if (now - this.lastMeleeAt < 620) return;
    const me = this.localPlayerId ? this.snapshotPlayerMap.get(this.localPlayerId) : undefined;
    if (me && (me.eliminated || me.downed || me.deadUntil > Date.now())) return;

    this.lastMeleeAt = now;
    this.meleeAnim = 1;
    this.trauma = Math.min(1, this.trauma + 0.16);
    soundEngine.playMelee();

    this.camera.getWorldPosition(_v1);
    this.camera.getWorldDirection(_v2);
    this.callbacks.onMeleeCommand?.([_v1.x, _v1.y, _v1.z], [_v2.x, _v2.y, _v2.z]);
  }

  public triggerPing(): void {
    if (this.phase !== 'playing') return;
    const mapDef = getMapDefinition(this.currentMapId);
    this.camera.getWorldPosition(_v1);
    this.camera.getWorldDirection(_v2);
    const hit = raycastArenaWallsWithHit(
      _v1.x,
      _v1.y,
      _v1.z,
      _v2.x,
      _v2.y,
      _v2.z,
      62,
      mapDef.boxes,
      this.brokenIds
    );
    const dist = Math.max(1.2, Math.min(58, hit.dist - 0.18));
    const px = _v1.x + _v2.x * dist;
    const py = Math.max(0.2, _v1.y + _v2.y * dist);
    const pz = _v1.z + _v2.z * dist;
    soundEngine.playPing(false);
    this.callbacks.onPingCommand?.(px, py, pz, 'yellow');
  }

  public toggleObsCamera(): void {
    if (this.phase !== 'playing' || !this.latestSnapshot) return;
    if (this.obsCamMode !== 'none') {
      if (this.obsCamMode === 'drone') {
        this.callbacks.onDroneInputCommand?.({
          moveFwd: 0,
          moveRight: 0,
          yaw: this.droneYaw,
          pitch: this.dronePitch,
          active: false,
        });
      }
      this.obsCamMode = 'none';
      this.camera.fov = 74;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(this.px, this.py + this.smoothEyeHeight, this.pz);
      _euler.set(this.pitch, this.yaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(_euler);
      if (this.blaster) {
        this.blaster.root.visible = true;
      }
      soundEngine.playAds(false);
      this.pushHudFrame();
      return;
    }
    const me = this.localPlayerId ? this.snapshotPlayerMap.get(this.localPlayerId) : undefined;
    if (!me || me.downed) return;
    if (this.latestSnapshot.mode !== 'tactical' && (me.eliminated || me.deadUntil > Date.now())) return;
    if (this.activeTraversal || this.rappelling) return;

    this.adsHeld = false;
    this.mouseDown = false;
    const isDefender =
      this.latestSnapshot.mode === 'tactical' &&
      this.latestSnapshot.tactical &&
      me.team === this.latestSnapshot.tactical.defendingTeam;

    if (isDefender) {
      this.obsCamMode = 'cctv';
      this.obsCamYawOffset = 0;
      this.obsCamPitchOffset = 0;
    } else {
      this.obsCamMode = 'drone';
      if (!this.droneInitialized) {
        this.droneX = this.px - Math.sin(this.yaw) * 1.1;
        this.droneZ = this.pz - Math.cos(this.yaw) * 1.1;
        this.droneY = this.py;
        this.droneYaw = this.yaw;
        this.dronePitch = 0;
        this.droneInitialized = true;
      }
    }
    soundEngine.playPing(false);
    this.pushHudFrame();
  }

  public cycleObsCamera(delta: number): void {
    if (this.obsCamMode !== 'cctv') return;
    const cams = getMapSecurityCameras(this.currentMapId);
    if (cams.length === 0) return;
    this.obsCamIndex = (this.obsCamIndex + delta + cams.length) % cams.length;
    this.obsCamYawOffset = 0;
    this.obsCamPitchOffset = 0;
    soundEngine.playPing(false);
    this.pushHudFrame();
  }

  public triggerObsScan(): void {
    if (this.obsCamMode === 'none' || !this.latestSnapshot) return;
    const now = performance.now();
    if (now - this.lastCamScanAt < 2500) return;
    const me = this.localPlayerId ? this.snapshotPlayerMap.get(this.localPlayerId) : undefined;
    if (!me) return;

    this.lastCamScanAt = now;
    const mapDef = getMapDefinition(this.currentMapId);
    let cx = this.droneX;
    let cy = this.droneY + 0.34;
    let cz = this.droneZ;
    let cyaw = this.droneYaw;
    let cpitch = this.dronePitch;

    if (this.obsCamMode === 'cctv') {
      const cams = getMapSecurityCameras(this.currentMapId);
      const spec = cams[this.obsCamIndex % cams.length];
      if (!spec) return;
      cx = spec.x;
      cy = spec.y;
      cz = spec.z;
      cyaw = spec.baseYaw + this.obsCamYawOffset;
      cpitch = spec.basePitch + this.obsCamPitchOffset;
    }

    const spotted = findVisibleCameraTargets(
      cx,
      cy,
      cz,
      cyaw,
      cpitch,
      me.team,
      this.latestSnapshot.players,
      mapDef.boxes,
      this.brokenIds,
      Date.now()
    );
    soundEngine.playPing(spotted.length > 0);
    if (spotted.length > 0) {
      const cams = getMapSecurityCameras(this.currentMapId);
      const camId = this.obsCamMode === 'cctv' ? cams[this.obsCamIndex % cams.length]?.id : undefined;
      const camPos: [number, number, number] | undefined =
        this.obsCamMode === 'drone' ? [cx, cy, cz] : undefined;
      this.callbacks.onCamScanCommand?.(
        spotted.map((p) => p.id),
        camId,
        camPos
      );
    }
    this.pushHudFrame();
  }

  private onWindowBlur = (): void => {
    this.clearInputs();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearInputs();
    }
  };

  public clearInputs(): void {
    this.keys.clear();
    this.mouseDown = false;
    this.adsHeld = false;
    this.isDraggingLook = false;
    this.touchMoveRight = 0;
    this.touchMoveForward = 0;
    this.touchSprint = false;
    this.touchFiring = false;
    this.targetLean = 0;
    if (this.interactDown) {
      this.interactDown = false;
      this.callbacks.onInteractChange(false);
    }
  }

  public setTouchMove(right: number, forward: number, sprinting = false): void {
    this.touchMoveRight = Math.max(-1, Math.min(1, right));
    this.touchMoveForward = Math.max(-1, Math.min(1, forward));
    this.touchSprint = sprinting;
  }

  public addLookDelta(dx: number, dy: number): void {
    if (this.phase !== 'playing' && this.phase !== 'range') return;
    const sensitivity = 0.0042;
    this.yaw -= dx * sensitivity;
    this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch - dy * sensitivity));
    this.lookSwayX = Math.max(-0.045, Math.min(0.045, this.lookSwayX - dx * 0.00038));
    this.lookSwayY = Math.max(-0.035, Math.min(0.035, this.lookSwayY + dy * 0.00032));
  }

  public setTouchFiring(firing: boolean): void {
    this.touchFiring = firing;
    if (firing && (this.phase === 'playing' || this.phase === 'range')) {
      this.tryFireWeapon();
    }
  }

  public triggerJump(): void {
    if (this.phase !== 'playing' && this.phase !== 'range') return;
    if (this.prone) {
      this.prone = false;
      this.pushHudFrame();
      return;
    }
    this.crouching = false;
    this.jumpBufferUntil = performance.now() + 120;
  }

  public releaseJump(): void {
    if (this.vy > 0) {
      this.vy *= 0.48;
    }
  }

  public triggerReload(): void {
    if (this.phase !== 'playing' && this.phase !== 'range') return;
    if (this.phase === 'playing') {
      soundEngine.playReload(this.currentWeapon);
      this.callbacks.onReloadCommand();
    } else {
      this.startRangeReload();
    }
  }

  public toggleCrouch(): void {
    if (this.phase !== 'playing' && this.phase !== 'range') return;
    if (this.prone) {
      this.prone = false;
      this.crouching = true;
    } else {
      this.crouching = !this.crouching;
    }
    soundEngine.playStanceShift(false);
    this.pushHudFrame();
  }

  public toggleProne(): void {
    if ((this.phase !== 'playing' && this.phase !== 'range') || this.rappelling) return;
    this.prone = !this.prone;
    if (this.prone) {
      this.crouching = false;
    }
    soundEngine.playStanceShift(this.prone);
    this.pushHudFrame();
  }

  public toggleLean(dir: -1 | 1): void {
    if ((this.phase !== 'playing' && this.phase !== 'range') || this.rappelling) return;
    const prev = this.targetLean;
    this.targetLean = this.targetLean === dir ? 0 : dir;
    if (this.targetLean !== prev) {
      const now = performance.now();
      if (prev !== 0 && this.targetLean !== 0 && prev !== this.targetLean) {
        this.leanSwitchTimes.push(now);
        if (this.leanSwitchTimes.length > 8) this.leanSwitchTimes.shift();
      }
      soundEngine.playLean();
    }
    this.pushHudFrame();
  }

  public setTouchLean(dir: -1 | 0 | 1): void {
    if ((this.phase !== 'playing' && this.phase !== 'range') || this.rappelling) {
      this.targetLean = 0;
      return;
    }
    const prev = this.targetLean;
    this.targetLean = dir === 0 ? 0 : this.targetLean === dir ? 0 : dir;
    if (this.targetLean !== prev) {
      soundEngine.playLean();
    }
    this.pushHudFrame();
  }

  private getPeekedEyeOrigin(eyeH: number): [number, number, number] {
    const boxes = this.phase === 'range' ? [] : getMapDefinition(this.currentMapId).boxes;
    const leanOff = computeLeanCameraOffset(
      this.px,
      this.py,
      this.pz,
      this.yaw,
      this.leanAmount,
      eyeH,
      boxes,
      this.brokenIds
    );
    return [this.px + leanOff.x, this.py + eyeH + leanOff.y, this.pz + leanOff.z];
  }

  public triggerGadget(): void {
    if (this.phase === 'range') {
      this.gadgetKick = 1;
      _euler.set(this.pitch, this.yaw, 0, 'YXZ');
      _v1.set(0, 0, -1).applyEuler(_euler).normalize();
      const spec = OPERATORS[this.rangeOperatorId];
      const ox = Math.max(-5, Math.min(5, this.px + _v1.x * 4.2));
      const oz = Math.max(-34, Math.min(-2, this.pz + _v1.z * 4.2));
      const color = Number.parseInt(spec.accentHex.replace('#', ''), 16) || 0x22d3ee;
      this.emitParticles(ox, 0.7, oz, 22, color);
      if (this.rangeOperatorId === 'bulwark' || this.rangeOperatorId === 'visor') {
        const nowPerf = performance.now();
        this.rangeDummyShieldUntil = this.rangeDummyShieldUntil > nowPerf ? 0 : nowPerf + 6500;
      }
      soundEngine.playTacticalCue('gadget_deploy', 0.9);
      return;
    }
    if (this.phase !== 'playing' || !this.localPlayerId) return;
    const me = this.snapshotPlayerMap.get(this.localPlayerId);
    const nowEpoch = Date.now();
    if (me && (me.eliminated || me.deadUntil > nowEpoch)) return;
    this.gadgetKick = 1;
    _euler.set(this.pitch, this.yaw, 0, 'YXZ');
    _v1.set(0, 0, -1).applyEuler(_euler).normalize();
    const eyeH = getEyeHeightForStance(this.crouching, this.prone);
    this.callbacks.onGadgetCommand(this.getPeekedEyeOrigin(eyeH), [_v1.x, _v1.y, _v1.z]);
  }

  public triggerBreachCharge(): void {
    if (this.phase === 'range') {
      this.gadgetKick = 1;
      const carriageZ = this.firingRange.carriageGroup.position.z;
      this.handleExplosionEvent({
        id: `range-exp-${Date.now()}`,
        x: 0,
        y: 0.4,
        z: carriageZ,
        radius: 4.5,
        kind: 'thermic',
        team: 'cobalt',
        timestamp: Date.now(),
      });
      return;
    }
    if (this.phase !== 'playing' || !this.localPlayerId) return;
    const me = this.snapshotPlayerMap.get(this.localPlayerId);
    const nowEpoch = Date.now();
    if (me && (me.eliminated || me.deadUntil > nowEpoch)) return;
    // While rappelling: holster weapon and channel 1.2s breach charge plant onto exterior window/wall
    if (this.rappelling && !this.activeRappelTransition) {
      if ((me?.breachCharges ?? 0) <= 0 || (me?.breachCooldownUntil ?? 0) > nowEpoch) return;
      if (this.rappelGadgetDeployUntil > performance.now()) return;
      const nowPerf = performance.now();
      this.rappelGadgetDeployStartAt = nowPerf;
      this.rappelGadgetDeployUntil = nowPerf + RAPPEL_GADGET_DEPLOY_MS;
      this.adsHeld = false;
      soundEngine.playRappelLatch();
      return;
    }
    this.gadgetKick = 1;
    _euler.set(this.pitch, this.yaw, 0, 'YXZ');
    _v1.set(0, 0, -1).applyEuler(_euler).normalize();
    const eyeH = getEyeHeightForStance(this.crouching, this.prone);
    this.callbacks.onBreachChargeCommand(this.getPeekedEyeOrigin(eyeH), [_v1.x, _v1.y, _v1.z]);
  }

  public tryToggleRappel(): boolean {
    if (this.phase !== 'playing' || !this.localPlayerId) return false;
    const me = this.latestSnapshot?.players.find((p) => p.id === this.localPlayerId);
    const nowEpoch = Date.now();
    if (!me || me.eliminated || me.deadUntil > nowEpoch) return false;

    const mapDef = getMapDefinition(this.currentMapId);
    if (this.rappelling) {
      const anchor = mapDef.rappels.find((r) => r.id === this.rappelAnchorId);
      if (anchor && this.py >= anchor.topY - 0.85) {
        this.px = anchor.topX;
        this.py = anchor.topY;
        this.pz = anchor.topZ;
      }
      this.rappelling = false;
      this.rappelAnchorId = null;
      this.vy = 0;
      soundEngine.playRappel(false);
      return true;
    }

    // Prioritize vest crate / plant / defuse over rappel if standing right on one
    const prompt = this.computeNearPrompt(me, nowEpoch);
    if (prompt && !prompt.includes('Rappel')) return false;

    const anchor = findNearbyRappelAnchor(this.px, this.py, this.pz, mapDef.rappels);
    if (!anchor) return false;

    this.rappelling = true;
    this.rappelAnchorId = anchor.id;
    this.crouching = false;
    this.prone = false;
    this.vy = 0;
    this.px = anchor.x;
    this.pz = anchor.z;
    this.py = Math.max(anchor.bottomY, Math.min(anchor.topY, this.py));
    soundEngine.playRappel(true);
    return true;
  }

  public applySettings(next: UserSettings): void {
    this.userSettings = next;
    this.camera.fov = next.fov;
    this.camera.updateProjectionMatrix();
  }

  public setInteractHeld(active: boolean): void {
    if (this.phase !== 'playing' && active) return;
    if (active && this.tryToggleRappel()) return;
    if (active && this.latestSnapshot?.mode === 'tactical' && this.localPlayerId) {
      const me = this.snapshotPlayerMap.get(this.localPlayerId);
      if (me && !me.eliminated && !me.downed) {
        const ownPickup = this.latestSnapshot.gadgets.find(
          (g) =>
            g.ownerId === me.id &&
            isDefenderPickupableGadget(g.kind) &&
            Math.hypot(g.x - this.px, g.z - this.pz) <= 2.4 &&
            Math.abs(g.y - this.py) <= 1.8
        );
        if (ownPickup) {
          this.callbacks.onPickupGadgetCommand?.(ownPickup.id);
          return;
        }
      }
    }
    if (this.interactDown === active) return;
    this.interactDown = active;
    this.callbacks.onInteractChange(active);
  }

  public selectWeapon(weapon: WeaponId): void {
    if (this.currentWeapon !== weapon) {
      this.weaponSwapProgress = 0;
      this.rangeReloadUntil = 0;
      this.rangeReloadStartAt = 0;
      this.reloadAnim = 0;
      this.localLastFireAt = 0;
      this.rangeEnergy = WEAPONS[weapon].maxEnergy;
      if (this.phase === 'range' || this.phase === 'playing') {
        soundEngine.playWeaponSwap(weapon);
      }
    }
    this.currentWeapon = weapon;
    this.weaponRecoil = 0.035;
    this.blaster?.setWeapon(weapon);
    if (this.phase === 'range' || this.phase === 'playing') {
      this.pushHudFrame();
    }
  }

  private markShadowsDirty(): void {
    if (this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  private makeWorldSound(x: number, y: number, z: number, maxDistance: number): WorldSoundOrigin {
    const boxes = this.phase === 'range' ? [] : getMapDefinition(this.currentMapId).boxes;
    if (boxes.length === 0) {
      return { x, y, z, occluded: false, maxDistance };
    }
    const occ = computeAudioOcclusion(
      this.camera.position.x,
      this.camera.position.y,
      this.camera.position.z,
      x,
      y,
      z,
      boxes,
      this.brokenIds,
      this.destructibleMap
    );
    return {
      x,
      y,
      z,
      occluded: occ.occluded,
      attenuationDb: occ.attenuationDb,
      lowpassHz: occ.lowpassHz,
      maxDistance,
    };
  }

  public setShowcaseOperator(operatorId: OperatorId, team: TeamId = 'cobalt'): void {
    this.showcaseOperatorId = operatorId;
    this.showcaseTeam = team;
    this.lobbyBriefing.setOperator(operatorId, team);
  }

  public setShowcaseLayout(layout: 'center' | 'right' | 'backdrop'): void {
    this.showcaseLayout = layout;
    this.lobbyBriefing.setOperatorVisible(layout !== 'backdrop');
  }

  public setRangeLoadout(weapon: WeaponId, attachments: WeaponAttachments): void {
    this.rangeAttachments = { ...attachments };
    this.selectWeapon(weapon);
  }

  public setPhase(phase: GamePhase): void {
    const prev = this.phase;
    this.phase = phase;
    soundEngine.setAmbienceActive(phase === 'playing' || phase === 'range');
    const isBriefingScene =
      !this.previewMapId && (phase === 'title' || phase === 'operators' || phase === 'lobby');
    const isRangeScene = !this.previewMapId && phase === 'range';

    this.lobbyBriefing.root.visible = isBriefingScene;
    this.arenaBuild.root.visible = !isBriefingScene && !isRangeScene;
    this.tacticalWorld.root.visible =
      !this.previewMapId &&
      !isBriefingScene &&
      !isRangeScene &&
      this.latestSnapshot?.mode === 'tactical';
    this.firingRange.root.visible = isRangeScene;

    if (isBriefingScene) {
      this.scene.background = new THREE.Color(0x070c16);
      this.scene.fog = new THREE.FogExp2(0x070c16, 0.055);
      this.hemiLight.intensity = 0.72;
      this.keyLight.intensity = 0.48;
      this.centerLight.intensity = 0;
      this.camera.fov = 46;
      this.camera.updateProjectionMatrix();
      this.lobbyBriefing.setOperator(this.showcaseOperatorId, this.showcaseTeam);
      this.lobbyBriefing.setOperatorVisible(this.showcaseLayout !== 'backdrop');
    } else {
      this.camera.fov = this.previewMapId ? 58 : this.userSettings.fov;
      this.camera.updateProjectionMatrix();
      this.applyMapAtmosphere(this.currentMapId, isRangeScene);
    }
    this.markShadowsDirty();

    for (const vis of this.remoteVisuals.values()) {
      vis.rig.root.visible = !isBriefingScene && !isRangeScene && !vis.wasDead;
      if (isBriefingScene || isRangeScene) {
        vis.rappelRope.setVisible(false);
      }
    }
    if (isBriefingScene || isRangeScene) {
      this.localRappelRope.setVisible(false);
    }
    for (const pk of this.pickupMeshes.values()) {
      pk.visible = !isBriefingScene && !isRangeScene;
    }
    for (const g of this.gadgetMeshes.values()) {
      g.group.visible = !isBriefingScene && !isRangeScene;
    }

    const wasRangeScene = prev === 'range';
    if (isRangeScene !== wasRangeScene) {
      for (const b of this.beamPool) {
        b.mesh.visible = false;
        b.expiresAt = 0;
      }
      for (const sw of this.shockwaves) {
        sw.active = false;
        sw.sphere.visible = false;
        sw.ring.visible = false;
      }
    }

    if (phase !== 'playing' && phase !== 'range') {
      this.clearInputs();
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
    } else {
      this.clearInputs();
      this.renderer.domElement.focus();
      if (this.blaster) this.blaster.root.visible = true;
    }

    if (phase === 'range' && prev !== 'range') {
      const spec = OPERATORS[this.rangeOperatorId];
      if (!this.currentWeapon) {
        this.currentWeapon = spec.defaultWeapon;
      }
      this.rangeEnergy = WEAPONS[this.currentWeapon].maxEnergy;
      this.rangeReloadUntil = 0;
      this.rangeReloadStartAt = 0;
      this.reloadAnim = 0;
      if (this.blasterTeam !== 'cobalt') {
        this.attachBlaster('cobalt');
      } else {
        this.blaster?.setWeapon(this.currentWeapon);
      }
      this.px = 0;
      this.py = 0;
      this.pz = 1.4;
      this.vx = 0;
      this.vz = 0;
      this.vy = 0;
      this.yaw = 0;
      this.pitch = 0.01;
      this.crouching = false;
      this.prone = false;
      this.targetLean = 0;
      this.leanAmount = 0;
      this.rappelling = false;
      this.rappelAnchorId = null;
      this.firingRange.setTargetMode(this.rangeTargetMode);
      this.pushRangeStats();
      this.pushHudFrame();
    }

    if (this.blaster && (phase === 'title' || phase === 'lobby' || phase === 'operators')) {
      this.blaster.root.visible = false;
    }
  }

  public setRangeOperator(operatorId: OperatorId): void {
    this.rangeOperatorId = operatorId;
    const spec = OPERATORS[operatorId];
    this.rangeReloadUntil = 0;
    this.rangeReloadStartAt = 0;
    this.reloadAnim = 0;
    this.rangeEnergy = WEAPONS[spec.defaultWeapon].maxEnergy;
    this.selectWeapon(spec.defaultWeapon);
    this.rangeDummyMaxHp = spec.maxHp;
    this.rangeDummyMaxShield = spec.baseShield;
    this.rangeDummyHp = spec.maxHp;
    this.rangeDummyShield = spec.baseShield;
    this.rangeDummyShieldUntil = 0;
    this.firingRange.setDummyOperator(operatorId);
    this.pushRangeStats();
    this.pushHudFrame();
  }

  public setRangeDistance(m: 5 | 10 | 20 | 30): void {
    this.rangeDistanceM = m;
    this.firingRange.updateConsole({
      distanceM: this.rangeDistanceM,
      liveDistanceM: this.rangeLiveDistM,
      targetMode: this.rangeTargetMode,
      dots: this.rangeDots,
    });
    this.pushRangeStats();
  }

  public setRangeTargetMode(mode: 'bullseye' | 'dummy'): void {
    this.rangeTargetMode = mode;
    this.firingRange.setTargetMode(mode);
    if (mode === 'dummy') {
      this.rangeDummyHp = this.rangeDummyMaxHp;
      this.rangeDummyShield = this.rangeDummyMaxShield;
      this.rangeDummyResetAt = 0;
    }
    this.firingRange.updateConsole({
      distanceM: this.rangeDistanceM,
      liveDistanceM: this.rangeLiveDistM,
      targetMode: this.rangeTargetMode,
      dots: this.rangeDots,
    });
    this.pushRangeStats();
  }

  public clearRangeHits(): void {
    this.rangeDots = [];
    this.rangeShotsFired = 0;
    this.rangeHits = 0;
    this.rangeBullseyeHits = 0;
    this.rangeTotalDamage = 0;
    this.rangeLastDamage = 0;
    this.rangeDummyHp = this.rangeDummyMaxHp;
    this.rangeDummyShield = this.rangeDummyMaxShield;
    this.rangeDummyResetAt = 0;
    this.firingRange.setHitDots([]);
    this.firingRange.updateConsole({
      distanceM: this.rangeDistanceM,
      liveDistanceM: this.rangeLiveDistM,
      targetMode: this.rangeTargetMode,
      dots: this.rangeDots,
    });
    this.pushRangeStats();
  }

  private pushRangeStats(): void {
    this.callbacks.onRangeUpdate?.({
      operatorId: this.rangeOperatorId,
      distanceM: this.rangeDistanceM,
      liveDistanceM: Number(this.rangeLiveDistM.toFixed(1)),
      targetMode: this.rangeTargetMode,
      shotsFired: this.rangeShotsFired,
      hits: this.rangeHits,
      bullseyeHits: this.rangeBullseyeHits,
      totalDamage: this.rangeTotalDamage,
      lastHitDamage: this.rangeLastDamage,
      dummyHp: this.rangeDummyHp,
      dummyMaxHp: this.rangeDummyMaxHp,
      dummyShield: this.rangeDummyShield,
      dummyMaxShield: this.rangeDummyMaxShield,
      hitPoints: [...this.rangeDots],
    });
  }

  private estimatedLagMs = 0;
  private lastDefuserBeepAt = 0;

  public setEstimatedLagMs(ms: number): void {
    this.estimatedLagMs = Math.max(0, Math.min(250, ms));
  }

  public setLocalPlayerId(id: string): void {
    this.localPlayerId = id;
  }

  public ingestSnapshot(snapshot: MatchSnapshot): void {
    if (this.previewMapId) return;
    const prevMatchId = this.lastLocalMatchId;
    this.latestSnapshot = snapshot;
    this.snapshotPlayerMap.clear();
    for (const p of snapshot.players) {
      this.snapshotPlayerMap.set(p.id, p);
    }
    this.destructibleMap.clear();
    for (const d of snapshot.destructibles ?? []) {
      this.destructibleMap.set(d.id, d);
    }

    // Hot-swap 3D map geometry & tactical sites whenever mapId changes
    const isRangeScene = this.phase === 'range';
    const isBriefingScene =
      !this.previewMapId &&
      (this.phase === 'title' || this.phase === 'operators' || this.phase === 'lobby');
    if (!this.previewMapId && snapshot.mapId && snapshot.mapId !== this.currentMapId) {
      this.currentMapId = snapshot.mapId;
      this.brokenIds.clear();
      this.reinforcedIds.clear();
      this.destructibleHoles.clear();
      this.destructibleHoleSig.clear();
      this.rappelling = false;
      this.rappelAnchorId = null;

      for (const pkMesh of this.pickupMeshes.values()) {
        this.scene.remove(pkMesh);
        disposeObject3D(pkMesh);
      }
      this.pickupMeshes.clear();

      for (const d of this.droneMeshes.values()) {
        this.scene.remove(d.group);
        disposeObject3D(d.group);
      }
      this.droneMeshes.clear();

      for (const c of this.cameraMeshes.values()) {
        this.scene.remove(c.group);
        disposeObject3D(c.group);
      }
      this.cameraMeshes.clear();

      for (const p of this.pingMeshes.values()) {
        this.scene.remove(p.group);
        disposeObject3D(p.group);
      }
      this.pingMeshes.clear();

      for (const g of this.gadgetMeshes.values()) {
        this.scene.remove(g.group);
        disposeObject3D(g.group);
      }
      this.gadgetMeshes.clear();

      this.tacticalWorld.dispose();
      this.arenaBuild.dispose();
      this.renderer.renderLists.dispose();
      const mapDef = getMapDefinition(this.currentMapId);
      const maxAniso = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
      this.arenaBuild = buildArenaScene(this.scene, maxAniso, mapDef, () => {
        this.markShadowsDirty();
      });
      this.tacticalWorld = buildTacticalWorldVisuals(this.scene, mapDef);
      this.arenaBuild.root.visible = !isBriefingScene && !isRangeScene;
      this.tacticalWorld.root.visible =
        !isBriefingScene && !isRangeScene && snapshot.mode === 'tactical';
      if (!isBriefingScene) {
        this.applyMapAtmosphere(this.currentMapId, isRangeScene);
      }
      this.markShadowsDirty();
    }

    const roundNumber = snapshot.tactical?.roundNumber ?? 0;
    const roundPhase = snapshot.tactical?.roundPhase ?? '';
    const isNewRoundStart =
      snapshot.mode === 'tactical' &&
      (roundNumber !== this.lastRoundNumber ||
        (roundPhase === 'prep' && this.lastRoundPhase !== 'prep'));
    this.lastRoundNumber = roundNumber;
    this.lastRoundPhase = roundPhase;

    // Sync local player on spawn, respawn, round reset, or new match
    if (this.localPlayerId) {
      const me = snapshot.players.find((p) => p.id === this.localPlayerId);
      if (me) {
        if (me.team !== this.blasterTeam) {
          this.attachBlaster(me.team);
        }
        if (me.operatorId !== this.lastOperatorId || isNewRoundStart || this.lastLocalMatchId !== snapshot.matchId) {
          this.lastOperatorId = me.operatorId;
          this.currentWeapon = me.weapon;
          this.blaster?.setWeapon(this.currentWeapon);
        }
        const nextLobbyStage = snapshot.lobby?.stage ?? 'live';
        const justEnteredLive = this.lastLobbyStage !== 'live' && nextLobbyStage === 'live';
        this.lastLobbyStage = nextLobbyStage;

        if (
          this.lastLocalMatchId !== snapshot.matchId ||
          isNewRoundStart ||
          nextLobbyStage === 'deploy_select' ||
          justEnteredLive
        ) {
          this.lastLocalMatchId = snapshot.matchId;
          this.px = me.x;
          this.py = me.y;
          this.pz = me.z;
          this.yaw = me.yaw;
          this.pitch = me.pitch;
          this.vy = 0;
          this.crouching = false;
          this.prone = false;
          this.targetLean = 0;
          this.leanAmount = 0;
          this.rappelling = false;
          this.rappelAnchorId = null;
        }
        const isDead = me.eliminated || me.deadUntil > Date.now();
        if (this.wasLocalDead && !isDead) {
          this.px = me.x;
          this.py = me.y;
          this.pz = me.z;
          this.yaw = me.yaw;
          this.pitch = 0;
          this.vy = 0;
          this.crouching = false;
          this.prone = false;
          this.targetLean = 0;
          this.leanAmount = 0;
          this.rappelling = false;
          this.rappelAnchorId = null;
        }
        if (isDead) {
          this.targetLean = 0;
          this.rappelling = false;
          this.rappelAnchorId = null;
        } else if (!this.activeTraversal && this.phase === 'playing') {
          const drift = Math.hypot(me.x - this.px, me.z - this.pz);
          if (drift > 2.8 || Math.abs(me.y - this.py) > 2.2) {
            this.px = me.x;
            this.py = me.y;
            this.pz = me.z;
          }
        }
        this.wasLocalDead = isDead;
      }
    }

    const recordNow = Date.now();
    for (const p of snapshot.players) {
      if (!p.eliminated && p.deadUntil <= recordNow) {
        this.replayRecorder.record({
          time: recordNow,
          playerId: p.id,
          x: p.x,
          y: p.y + getEyeHeightForStance(p.crouching, p.prone),
          z: p.z,
          yaw: p.yaw,
          pitch: p.pitch,
        });
      }
    }
    if (isNewRoundStart || prevMatchId !== snapshot.matchId) {
      this.activeReplay = null;
      this.lastRoundElim = null;
    }
    if (
      snapshot.mode === 'tactical' &&
      snapshot.tactical?.roundPhase === 'round_end' &&
      this.lastRoundElim &&
      !this.activeReplay
    ) {
      const ev = this.lastRoundElim;
      this.lastRoundElim = null;
      this.activeReplay = this.replayRecorder.createClip(
        'round_replay',
        ev.killerId,
        ev.killerName,
        ev.victimName,
        ev.weapon,
        false,
        performance.now(),
        5500
      );
    }

    // Reconcile destructible glass panes, re-barricaded windows/doorways, soft walls/floors, hatches, lights & steel reinforcements
    const allowBreakFx = prevMatchId === snapshot.matchId && !isNewRoundStart;
    if (isNewRoundStart || prevMatchId !== snapshot.matchId) {
      this.obsCamMode = 'none';
      this.droneInitialized = false;
      this.activeTraversal = null;
      this.reinforcedIds.clear();
      this.destructibleHoles.clear();
      this.destructibleHoleSig.clear();
      for (const entry of this.arenaBuild.destructibleMeshes.values()) {
        entry.updateHoles?.([]);
      }
    }
    let destructiblesChanged = false;
    for (const d of snapshot.destructibles ?? []) {
      const entry = this.arenaBuild.destructibleMeshes.get(d.id);
      if (d.broken) {
        const newlyBroken = !this.brokenIds.has(d.id);
        if (newlyBroken) destructiblesChanged = true;
        this.brokenIds.add(d.id);
        this.reinforcedIds.delete(d.id);
        this.destructibleHoles.delete(d.id);
        this.destructibleHoleSig.delete(d.id);
        if (entry) {
          entry.group.visible = false;
          if (entry.reinforcedMesh) entry.reinforcedMesh.visible = false;
          if (newlyBroken && allowBreakFx) {
            const cx = (entry.box.minX + entry.box.maxX) / 2;
            const cy = (entry.box.minY + entry.box.maxY) / 2;
            const cz = (entry.box.minZ + entry.box.maxZ) / 2;
            const dist = Math.hypot(cx - this.px, cy - (this.py + 1.4), cz - this.pz);
            if (d.kind === 'glass' || d.kind === 'light_prop') {
              this.emitParticles(cx, cy, cz, d.kind === 'light_prop' ? 14 : 22, d.kind === 'light_prop' ? 0xfef08a : 0x7dd3fc);
              if (dist < 38) {
                soundEngine.playGlassBreak(d.kind === 'light_prop' ? 0.65 : 1.0, this.makeWorldSound(cx, cy, cz, 38));
              }
            } else if (d.kind === 'barricade' || d.kind === 'hatch') {
              this.spawnDebrisAndDust(cx, cy, cz, 0xb48a5a, 24);
              if (dist < 38) {
                soundEngine.playWallChunkBreak(d.kind, this.makeWorldSound(cx, cy, cz, 38));
              }
            } else {
              this.spawnDebrisAndDust(cx, cy, cz, 0xd6c7b2, 30);
            }
          }
        }
      } else {
        if (this.brokenIds.has(d.id)) destructiblesChanged = true;
        this.brokenIds.delete(d.id);
        if (entry) {
          entry.group.visible = true;
          const isReinf = Boolean(d.reinforced);
          const wasReinf = this.reinforcedIds.has(d.id);
          if (isReinf !== wasReinf) {
            destructiblesChanged = true;
            if (isReinf) this.reinforcedIds.add(d.id);
            else this.reinforcedIds.delete(d.id);
          }
          if (entry.reinforcedMesh) {
            entry.reinforcedMesh.visible = isReinf;
          }
          const holes = d.holes ?? [];
          const sig =
            holes.length === 0
              ? '0'
              : `${holes.length}:${holes[holes.length - 1].id}`;
          if (this.destructibleHoleSig.get(d.id) !== sig) {
            this.destructibleHoleSig.set(d.id, sig);
            this.destructibleHoles.set(d.id, holes);
            entry.updateHoles?.(holes);
            destructiblesChanged = true;
          }
        }
      }
    }
    if (destructiblesChanged) {
      this.markShadowsDirty();
    }

    // Reconcile 3D floating Tactical Pings (Yellow Ping / Red Cam Scan)
    const activePingIds = this.activePingIds;
    activePingIds.clear();
    const myTeam = snapshot.players.find((p) => p.id === this.localPlayerId)?.team ?? this.blasterTeam;
    for (const ping of snapshot.tactical?.pings ?? []) {
      if (myTeam && ping.team !== myTeam) continue;
      activePingIds.add(ping.id);
      let entry = this.pingMeshes.get(ping.id);
      if (!entry) {
        const group = new THREE.Group();
        const colorHex = ping.kind === 'red' ? 0xf43f5e : 0xfacc15;
        const mat = new THREE.MeshBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: 0.92,
          depthTest: false,
        });
        const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), mat);
        diamond.position.y = 0.28;
        diamond.renderOrder = 25;
        group.add(diamond);
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.55, 6), mat);
        stem.position.y = -0.12;
        stem.renderOrder = 25;
        group.add(stem);
        this.scene.add(group);
        entry = { group, mat, kind: ping.kind };
        this.pingMeshes.set(ping.id, entry);
      }
      entry.group.position.set(ping.x, ping.y, ping.z);
    }
    for (const [pid, entry] of this.pingMeshes.entries()) {
      if (!activePingIds.has(pid)) {
        this.scene.remove(entry.group);
        disposeObject3D(entry.group);
        this.pingMeshes.delete(pid);
      }
    }

    // Reconcile physical 3D server-simulated Attacker Drones (visible & shootable!)
    const activeDroneIds = this.activeDroneIds;
    activeDroneIds.clear();
    for (const d of snapshot.tactical?.drones ?? []) {
      if (d.destroyed) continue;
      activeDroneIds.add(d.id);
      let entry = this.droneMeshes.get(d.id);
      if (!entry) {
        entry = buildDroneVisual(d.team);
        this.scene.add(entry.group);
        this.droneMeshes.set(d.id, entry);
      }
      entry.group.position.set(d.x, d.y, d.z);
      entry.group.rotation.y = d.yaw;
      entry.lensMat.emissiveIntensity = d.activePilotId ? 2.2 : 0.65;
    }
    for (const [did, entry] of this.droneMeshes.entries()) {
      if (!activeDroneIds.has(did)) {
        this.scene.remove(entry.group);
        disposeObject3D(entry.group);
        this.droneMeshes.delete(did);
      }
    }

    // Reconcile physical 3D Fixed & Placeable Destructible Cameras
    const activeCamIds = this.activeCamIds;
    activeCamIds.clear();
    for (const c of snapshot.tactical?.cameras ?? []) {
      if (c.destroyed) continue;
      activeCamIds.add(c.id);
      let entry = this.cameraMeshes.get(c.id);
      if (!entry) {
        entry = buildCameraVisual(c.kind);
        this.scene.add(entry.group);
        this.cameraMeshes.set(c.id, entry);
      }
      entry.group.position.set(c.x, c.y, c.z);
      entry.group.rotation.y = c.yaw;
    }
    for (const [cid, entry] of this.cameraMeshes.entries()) {
      if (!activeCamIds.has(cid)) {
        this.scene.remove(entry.group);
        disposeObject3D(entry.group);
        this.cameraMeshes.delete(cid);
      }
    }

    // Reconcile tactical world visuals (sites, prep barrier, planted charge)
    const isTactical = !this.previewMapId && !isRangeScene && snapshot.mode === 'tactical';
    this.tacticalWorld.root.visible = isTactical;
    if (isTactical && snapshot.tactical) {
      const isPrep = snapshot.tactical.roundPhase === 'prep';
      const isCompound = snapshot.mapId !== 'labyrinth';
      this.tacticalWorld.prepBarrierWest.visible =
        isPrep && (isCompound || snapshot.tactical.attackingTeam === 'cobalt');
      this.tacticalWorld.prepBarrierEast.visible =
        isPrep && (isCompound || snapshot.tactical.attackingTeam === 'crimson');
      if (snapshot.tactical.plantedSiteId && snapshot.tactical.plantPos) {
        this.tacticalWorld.plantedCharge.visible = true;
        this.tacticalWorld.plantedCharge.position.set(
          snapshot.tactical.plantPos[0],
          snapshot.tactical.plantPos[1],
          snapshot.tactical.plantPos[2]
        );
      } else {
        this.tacticalWorld.plantedCharge.visible = false;
      }

      // Sync hidden/discovered active bomb site pair markers
      const activeSites = snapshot.tactical.activeSites ?? [];
      for (let i = 0; i < this.tacticalWorld.siteRings.length; i++) {
        const sr = this.tacticalWorld.siteRings[i];
        const site = activeSites[i];
        if (site) {
          sr.id = site.id;
          sr.baseY = site.y + 2.6;
          sr.ring.visible = true;
          sr.ring.position.set(site.x, site.y + 0.048, site.z);
          sr.beacon.position.set(site.x, sr.baseY, site.z);
        } else {
          sr.ring.visible = false;
          sr.beacon.visible = false;
        }
      }

      // Sync dropped defuser briefcase visual
      if (snapshot.tactical.droppedDefuserPos) {
        this.tacticalWorld.droppedDefuser.visible = true;
        this.tacticalWorld.droppedDefuser.position.set(
          snapshot.tactical.droppedDefuserPos[0],
          snapshot.tactical.droppedDefuserPos[1],
          snapshot.tactical.droppedDefuserPos[2]
        );
      } else {
        this.tacticalWorld.droppedDefuser.visible = false;
      }
    }

    // Reconcile deployed gadgets (with pop-in spawn timestamp & GPU disposal)
    const activeGadgetIds = this.activeGadgetIds;
    activeGadgetIds.clear();
    const nowPerf = performance.now();
    for (const g of snapshot.gadgets ?? []) {
      activeGadgetIds.add(g.id);
      let entry = this.gadgetMeshes.get(g.id);
      if (!entry || entry.kind !== g.kind || entry.team !== g.team) {
        if (entry) {
          this.scene.remove(entry.group);
          disposeObject3D(entry.group);
        }
        const group = buildGadgetVisual(g.kind, g.team);
        group.scale.setScalar(0.05);
        this.scene.add(group);
        entry = { group, kind: g.kind, team: g.team, spawnAt: nowPerf };
        this.gadgetMeshes.set(g.id, entry);
      }
      entry.group.position.set(g.x, g.y, g.z);
      entry.group.rotation.y = g.yaw;
      entry.group.visible = !isRangeScene;
    }
    for (const [id, entry] of this.gadgetMeshes.entries()) {
      if (!activeGadgetIds.has(id)) {
        this.scene.remove(entry.group);
        disposeObject3D(entry.group);
        this.gadgetMeshes.delete(id);
      }
    }

    const nowEpoch = Date.now();
    const localMe = this.localPlayerId ? this.snapshotPlayerMap.get(this.localPlayerId) : undefined;
    const localTeam = localMe?.team;

    // Reconcile remote combatant visuals
    const activeIds = this.activeRemoteIds;
    activeIds.clear();
    for (const p of snapshot.players) {
      if (p.id === this.localPlayerId && this.phase !== 'title') continue;
      if (p.hidden) {
        const existingVis = this.remoteVisuals.get(p.id);
        if (existingVis) {
          existingVis.rig.root.visible = false;
          existingVis.rappelRope.setVisible(false);
        }
        continue;
      }
      activeIds.add(p.id);
      const isDead = p.eliminated || p.deadUntil > nowEpoch;

      let vis = this.remoteVisuals.get(p.id);
      if (!vis || vis.team !== p.team || vis.archetype !== p.archetype) {
        if (vis) {
          this.scene.remove(vis.rig.root);
          disposeObject3D(vis.rig.root);
          this.scene.remove(vis.rappelRope.group);
          vis.rappelRope.dispose();
        }
        const rig = buildCombatantRig(p.team, p.archetype, p.operatorId);
        rig.root.position.set(p.x, p.y, p.z);
        rig.root.rotation.set(0, p.yaw, 0);
        rig.root.visible = !isRangeScene && !isDead;
        this.scene.add(rig.root);
        vis = {
          id: p.id,
          team: p.team,
          archetype: p.archetype,
          operatorId: p.operatorId,
          rig,
          targetX: p.x,
          targetY: p.y,
          targetZ: p.z,
          targetYaw: p.yaw,
          currX: p.x,
          currY: p.y,
          currZ: p.z,
          currYaw: p.yaw,
          prevY: p.y,
          stridePhase: Math.random() * Math.PI * 2,
          lastStepIndex: 0,
          smoothSpeed: 0,
          smoothStrafe: 0,
          smoothCrouch: p.crouching ? 1 : 0,
          smoothProne: p.prone ? 1 : 0,
          smoothLean: p.lean ?? 0,
          recoilKick: 0,
          hitFlinch: 0,
          muzzleFlashAlpha: 0,
          hitFlashUntil: 0,
          hitFlashDurationMs: 110,
          hitFlashLethal: false,
          wasHitFlashing: false,
          spawnStartAt: nowPerf,
          koStartAt: isDead ? -9999 : 0,
          wasDead: isDead,
          rappelRope: (() => {
            const rope = buildRappelRopeVisual();
            this.scene.add(rope.group);
            return rope;
          })(),
          rappelInvertBlend: p.rappelInverted ? 1 : 0,
        };
        this.remoteVisuals.set(p.id, vis);
      } else if (vis.operatorId !== p.operatorId) {
        vis.operatorId = p.operatorId;
        vis.rig.setOperatorKit(p.operatorId);
      }

      vis.targetX = p.x;
      vis.targetY = p.y;
      vis.targetZ = p.z;
      vis.targetYaw = p.yaw;

      if (isDead && !vis.wasDead) {
        vis.koStartAt = nowPerf;
      } else if (!isDead && vis.wasDead) {
        vis.currX = p.x;
        vis.currY = p.y;
        vis.currZ = p.z;
        vis.prevY = p.y;
        vis.spawnStartAt = nowPerf;
        vis.recoilKick = 0;
        vis.hitFlinch = 0;
        vis.rig.root.rotation.set(0, p.yaw, 0);
        vis.rig.bodyPivot.rotation.set(0, 0, 0);
        vis.rig.bodyPivot.position.set(0, 0, 0);
        vis.rig.root.scale.setScalar(0.25);
        vis.rig.root.visible = !isRangeScene;
      }
      vis.wasDead = isDead;
      if (isRangeScene) {
        vis.rig.root.visible = false;
      }

      vis.rig.shieldRing.visible = p.invulnUntil > nowEpoch && !isDead;
      vis.rig.windupOrb.visible = p.windupUntil > nowEpoch && !isDead;
      vis.rig.frontalShield.visible = !isDead && p.shieldActiveUntil > nowEpoch && p.shieldDurability > 0;
      vis.rig.sonarBeacon.visible =
        !isDead && p.revealedUntil > nowEpoch && Boolean(localTeam && p.team !== localTeam);
    }

    for (const [id, vis] of this.remoteVisuals.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(vis.rig.root);
        disposeObject3D(vis.rig.root);
        this.scene.remove(vis.rappelRope.group);
        vis.rappelRope.dispose();
        this.remoteVisuals.delete(id);
      }
    }

    // Reconcile pickups
    for (const pk of snapshot.pickups) {
      let mesh = this.pickupMeshes.get(pk.id);
      if (!mesh) {
        mesh = buildPickupRig(pk.kind);
        mesh.position.set(pk.x, pk.y, pk.z);
        this.scene.add(mesh);
        this.pickupMeshes.set(pk.id, mesh);
      }
      mesh.visible = !isRangeScene;
      const crystal = mesh.userData.crystal as THREE.Object3D | undefined;
      const ring = mesh.userData.ring as THREE.Object3D | undefined;
      if (crystal) crystal.visible = pk.active;
      if (ring) ring.visible = pk.active;
    }
  }

  public spawnBeam(beam: BeamEvent): void {
    const isRangeScene = this.phase === 'range' || this.phase === 'operators';
    if (isRangeScene && !beam.id.startsWith('range-beam-')) return;
    const nowPerf = performance.now();
    const slot = this.beamPool.find((b) => nowPerf > b.expiresAt) || this.beamPool[0];
    const start = _v1;
    const isLocalShooter = beam.shooterId === this.localPlayerId || beam.shooterId === 'range-local';
    if (
      isLocalShooter &&
      (this.phase === 'playing' || this.phase === 'range') &&
      this.blaster
    ) {
      this.blaster.muzzlePoint.getWorldPosition(start);
      this.blasterMuzzleFlash = 1;
      this.blaster.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
    } else {
      const shooterVis = this.remoteVisuals.get(beam.shooterId);
      if (shooterVis && shooterVis.rig.root.visible) {
        shooterVis.recoilKick = beam.weapon === 'rail' ? 1.0 : beam.weapon === 'scatter' ? 0.9 : 0.65;
        shooterVis.muzzleFlashAlpha = 1;
        shooterVis.rig.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
        shooterVis.rig.muzzleFlash.getWorldPosition(start);
      } else {
        start.set(beam.from[0], beam.from[1], beam.from[2]);
      }
    }
    const end = _v2.set(beam.to[0], beam.to[1], beam.to[2]);
    const dist = start.distanceTo(end);
    if (dist < 0.05) return;

    slot.mesh.position.copy(start).add(end).multiplyScalar(0.5);
    slot.mesh.lookAt(end);
    const radius = beam.weapon === 'rail' ? 2.2 : beam.weapon === 'scatter' ? 0.95 : 1.15;
    slot.baseRadius = radius;
    slot.length = dist;
    slot.mesh.scale.set(radius * 1.35, radius * 1.35, dist);

    const color =
      beam.weapon === 'rail'
        ? beam.team === 'cobalt'
          ? 0x67e8f9
          : 0xfda4af
        : TEAM_COLORS[beam.team].hex;
    slot.mat.color.setHex(color);
    slot.mat.opacity = 1;
    slot.duration = beam.weapon === 'rail' ? 280 : 150;
    slot.expiresAt = nowPerf + slot.duration;
    slot.mesh.visible = true;

    // Impact particle burst at beam endpoint
    const count = beam.hitPlayerId ? 14 : 6;
    this.emitParticles(end.x, end.y, end.z, count, color);

    // 3D HRTF spatial audio with concrete wall occlusion (debounced per trigger for multi-pellet scatter)
    if (isLocalShooter) {
      if (nowPerf - this.lastLaserSoundAt >= 28) {
        this.lastLaserSoundAt = nowPerf;
        soundEngine.playLaser(beam.weapon, 1.0);
      }
    } else {
      const dist = Math.hypot(
        start.x - this.camera.position.x,
        start.y - this.camera.position.y,
        start.z - this.camera.position.z
      );
      if (dist < 46) {
        soundEngine.playLaser(
          beam.weapon,
          0.88,
          this.makeWorldSound(start.x, start.y, start.z, 46)
        );
      }
    }
  }

  public handleHitEvent(
    targetId: string,
    attackerId: string,
    lethal: boolean,
    damage = 18,
    remainingShield = 0,
    shieldBroken = false,
    headshot = false
  ): void {
    if (this.phase === 'range' || this.phase === 'operators') return;
    const now = performance.now();
    if (attackerId === this.localPlayerId) {
      this.hitmarkerStreak = now - this.lastHitAt < 480 ? Math.min(6, this.hitmarkerStreak + 1) : 1;
      this.lastHitAt = now;

      const feedback = computeHitFeedback({
        damage,
        lethal,
        remainingShield,
        shieldBroken,
        streak: this.hitmarkerStreak,
      });

      this.hitmarkerSeq += 1;
      this.hitmarkerAlpha = 1;
      this.hitmarkerLethal = lethal || headshot;
      this.hitmarkerKind = headshot ? 'lethal' : feedback.kind;
      this.hitmarkerIntensity = headshot ? 1.25 : feedback.intensity;
      this.hitPulseAlpha = 1;
      this.trauma = Math.min(1, this.trauma + feedback.traumaImpulse + (headshot ? 0.14 : 0));
      this.shakePhase += 1.73;
      this.hitFovKick = Math.min(2.8, this.hitFovKick + feedback.fovKick);
      const immediateShake = sampleCameraShake(this.trauma, now * 0.001, this.shakePhase);
      this.hudShakeX = immediateShake.hudX;
      this.hudShakeY = immediateShake.hudY;
      this.hudShakeRot = immediateShake.hudRotDeg;

      if (headshot) {
        soundEngine.playHeadshot();
      } else {
        soundEngine.playHitmarker(lethal, feedback.kind);
      }
      triggerHaptic(lethal ? [18, 24, 30] : 12);
      if (lethal) {
        this.hitstopUntil = now + 45;
      }

      const vis = this.remoteVisuals.get(targetId);
      if (vis) {
        vis.hitFlashUntil = now + feedback.enemyFlashMs;
        vis.hitFlashDurationMs = feedback.enemyFlashMs;
        vis.hitFlashLethal = lethal;
        vis.hitFlinch = lethal ? 1.0 : 0.78;
      }

      if (this.phase === 'playing') {
        this.lastHudPushAt = now;
        this.pushHudFrame();
      }
      return;
    }

    if (targetId === this.localPlayerId) {
      this.damagePulseSeq += 1;
      this.damageFlashAlpha = 0.92;
      this.trauma = Math.min(1, this.trauma + (lethal ? 0.72 : 0.42));
      this.shakePhase += 2.31;
      this.hitFovKick = Math.min(2.8, this.hitFovKick + (lethal ? 2.4 : 1.1));
      const immediateShake = sampleCameraShake(this.trauma, now * 0.001, this.shakePhase);
      this.hudShakeX = immediateShake.hudX;
      this.hudShakeY = immediateShake.hudY;
      this.hudShakeRot = immediateShake.hudRotDeg;
      const attacker = this.snapshotPlayerMap.get(attackerId);
      if (attacker && attackerId !== this.localPlayerId) {
        this.damageArcAngleDeg = computeDamageArcAngleDeg(
          this.px,
          this.pz,
          this.yaw,
          attacker.x,
          attacker.z
        );
        this.damageArcAlpha = 1.0;
      }
      const dmgPan = attacker
        ? computeSpatialAudio(this.px, this.pz, this.yaw, attacker.x, attacker.z, 45).pan
        : 0;
      soundEngine.playDamaged(remainingShield > 0 && !shieldBroken, lethal, dmgPan);
      triggerHaptic(lethal ? [40, 20, 40] : 24);
      if (this.phase === 'playing') {
        this.lastHudPushAt = now;
        this.pushHudFrame();
      }
    } else {
      const vis = this.remoteVisuals.get(targetId);
      if (vis) {
        const flashMs = lethal ? 170 : 110;
        vis.hitFlashUntil = now + flashMs;
        vis.hitFlashDurationMs = flashMs;
        vis.hitFlashLethal = lethal;
        vis.hitFlinch = lethal ? 1.0 : 0.65;
      }
    }
  }

  public handlePickupEvent(playerId: string, kind: PickupKind): void {
    if (this.phase === 'range' || this.phase === 'operators') return;
    if (playerId === this.localPlayerId) {
      soundEngine.playPickup(kind);
      this.hitFovKick = Math.min(2.8, this.hitFovKick + (kind === 'overcharge' ? 1.4 : 0.7));
      this.emitParticles(
        this.px,
        this.py + 0.9,
        this.pz,
        12,
        kind === 'overcharge' ? 0xf59e0b : 0x22d3ee
      );
    }
  }

  public handleEliminationEvent(ev: EliminationEvent): void {
    this.lastRoundElim = ev;
    if (
      this.latestSnapshot?.mode === 'tactical' &&
      this.localPlayerId &&
      ev.victimId === this.localPlayerId &&
      ev.killerId !== this.localPlayerId
    ) {
      this.activeReplay = this.replayRecorder.createClip(
        'killcam',
        ev.killerId,
        ev.killerName,
        ev.victimName,
        ev.weapon,
        false,
        performance.now(),
        4500
      );
    }
  }

  public handleExplosionEvent(ev: ExplosionEvent): void {
    if (this.phase === 'range' || this.phase === 'operators') return;
    const slot = this.shockwaves.find((s) => !s.active) || this.shockwaves[0];
    const now = performance.now();
    slot.active = true;
    slot.startedAt = now;
    slot.durationMs = 460;
    slot.maxRadius = Math.max(3.5, ev.radius);
    slot.sphere.position.set(ev.x, ev.y + 0.35, ev.z);
    slot.ring.position.set(ev.x, Math.max(0.06, ev.y + 0.12), ev.z);
    slot.sphere.scale.setScalar(0.35);
    slot.ring.scale.setScalar(0.35);
    slot.sphereMat.color.setHex(ev.kind === 'thermic' ? 0xf97316 : 0xfbbf24);
    slot.ringMat.color.setHex(ev.kind === 'charge' ? 0xf43f5e : 0xf97316);
    slot.sphereMat.opacity = 0.85;
    slot.ringMat.opacity = 0.9;
    slot.sphere.visible = true;
    slot.ring.visible = true;

    this.emitParticles(ev.x, ev.y + 0.45, ev.z, 36, 0xf97316);
    this.emitParticles(ev.x, ev.y + 0.65, ev.z, 20, 0xfef08a);

    const dist = Math.hypot(
      ev.x - this.camera.position.x,
      ev.y + 0.5 - this.camera.position.y,
      ev.z - this.camera.position.z
    );
    if (dist < 54) {
      soundEngine.playExplosion(1.0, this.makeWorldSound(ev.x, ev.y + 0.5, ev.z, 54));
    }
    if (dist < 26) {
      const shakePower = Math.max(0.15, (1 - dist / 26) * 0.88);
      this.trauma = Math.min(1, this.trauma + shakePower);
      this.hitFovKick = Math.min(2.8, this.hitFovKick + shakePower * 2.2);
      this.shakePhase += 2.7;
    }
  }

  public handleTacticalEvent(ev: {
    kind: TacticalEventKind;
    team?: TeamId;
    playerId?: string;
    x?: number;
    y?: number;
    z?: number;
    label?: string;
  }): void {
    if (this.phase === 'range' || this.phase === 'operators') return;
    const isLocalActor = ev.playerId === this.localPlayerId;
    if (ev.kind === 'defuser_dropped') {
      soundEngine.playDefuserDrop();
    } else if (ev.kind === 'defuser_picked_up') {
      soundEngine.playDefuserPickup();
    } else if (ev.kind === 'sites_discovered') {
      soundEngine.playSitesDiscovered();
    } else if (ev.kind === 'operator_banned') {
      soundEngine.playBanLock();
    } else if (ev.kind === 'round_end') {
      const myTeam = this.localPlayerId ? this.snapshotPlayerMap.get(this.localPlayerId)?.team : undefined;
      soundEngine.playRoundSting(Boolean(myTeam && ev.team === myTeam));
    } else if (
      ev.kind === 'round_start' ||
      ev.kind === 'action_start' ||
      ev.kind === 'planted' ||
      ev.kind === 'defused' ||
      ev.kind === 'detonated' ||
      isLocalActor
    ) {
      soundEngine.playTacticalCue(ev.kind, 1.0);
    } else if (ev.x !== undefined && ev.z !== undefined) {
      const ey = (ev.y ?? 1.0) + 0.35;
      const dist = Math.hypot(
        ev.x - this.camera.position.x,
        ey - this.camera.position.y,
        ev.z - this.camera.position.z
      );
      if (dist < 36) {
        soundEngine.playTacticalCue(ev.kind, 0.85, this.makeWorldSound(ev.x, ey, ev.z, 36));
      }
    }

    if (ev.x !== undefined && ev.y !== undefined && ev.z !== undefined) {
      if (
        ev.kind === 'wall_hole' ||
        ev.kind === 'hatch_break' ||
        ev.kind === 'wall_breach' ||
        ev.kind === 'impact_breach' ||
        ev.kind === 'light_break'
      ) {
        const debrisColor =
          ev.kind === 'light_break'
            ? 0xfef08a
            : ev.kind === 'hatch_break'
              ? 0xb48a5a
              : 0xd6c7b2;
        const count =
          ev.kind === 'wall_breach' || ev.kind === 'impact_breach'
            ? 28
            : ev.kind === 'hatch_break'
              ? 22
              : 10;
        this.spawnDebrisAndDust(ev.x, ev.y + 0.15, ev.z, debrisColor, count);
      } else {
        const burstColor =
          ev.kind === 'detonated' || ev.label === 'Thermic Breach'
            ? 0xf97316
            : ev.kind === 'heal' || ev.kind === 'vest_pickup'
              ? 0x10b981
              : ev.kind === 'sonar_ping'
                ? 0xf59e0b
                : ev.team
                  ? TEAM_COLORS[ev.team].hex
                  : 0x38bdf8;
        const count = ev.kind === 'detonated' || ev.label === 'Thermic Breach' ? 28 : 14;
        this.emitParticles(ev.x, ev.y + 0.4, ev.z, count, burstColor);
      }

      // Dynamic expanding 3D sonar ring wave in world space
      if (ev.kind === 'sonar_ping') {
        const slot = this.shockwaves.find((s) => !s.active) || this.shockwaves[0];
        slot.active = true;
        slot.startedAt = performance.now();
        slot.durationMs = 750;
        slot.maxRadius = 15;
        slot.sphere.visible = false;
        slot.ring.position.set(ev.x, Math.max(0.08, ev.y + 0.14), ev.z);
        slot.ring.scale.setScalar(0.5);
        slot.ringMat.color.setHex(0xf59e0b);
        slot.ringMat.opacity = 0.82;
        slot.ring.visible = true;
      }
    }
  }

  private spawnDebrisAndDust(
    x: number,
    y: number,
    z: number,
    debrisHex: number,
    count: number
  ): void {
    // Tumbling plaster/wood debris chunks
    this.emitParticles(x, y, z, Math.max(4, Math.floor(count * 0.65)), debrisHex);
    // Lingering warm volumetric dust puffs
    const dustCount = Math.max(3, Math.floor(count * 0.45));
    _color.setHex(0xcbd5e1);
    for (let i = 0; i < dustCount; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.45;
      p.y = y + (Math.random() - 0.5) * 0.35;
      p.z = z + (Math.random() - 0.5) * 0.45;
      p.vx = (Math.random() - 0.5) * 2.4;
      p.vy = Math.random() * 1.6 + 0.25;
      p.vz = (Math.random() - 0.5) * 2.4;
      p.maxLife = 0.65 + Math.random() * 0.55;
      p.life = p.maxLife;
      p.rot = Math.random() * Math.PI * 2;
      p.spin = (Math.random() - 0.5) * 3.5;
      p.r = _color.r;
      p.g = _color.g;
      p.b = _color.b;
    }
  }

  private emitParticles(x: number, y: number, z: number, count: number, hexColor: number): void {
    _color.setHex(hexColor);
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = (Math.random() - 0.5) * 9.5;
      p.vy = Math.random() * 5.5 + 1.2;
      p.vz = (Math.random() - 0.5) * 9.5;
      p.maxLife = 0.25 + Math.random() * 0.28;
      p.life = p.maxLife;
      p.rot = Math.random() * Math.PI * 2;
      p.spin = (Math.random() - 0.5) * 18;
      p.r = _color.r;
      p.g = _color.g;
      p.b = _color.b;
    }
  }

  private applyCameraRecoilKick(): void {
    const now = performance.now();
    if (now - this.lastBurstShotAt > 340) {
      this.burstShotCount = 0;
    }
    this.lastBurstShotAt = now;
    const me = this.localPlayerId ? this.snapshotPlayerMap.get(this.localPlayerId) : undefined;
    const att = me?.attachments ?? DEFAULT_ATTACHMENTS;
    const stanceScale = this.prone ? 0.62 : this.crouching ? 0.78 : 1.0;
    const adsScale = 1 - this.adsBlend * 0.22;
    const sample = sampleWeaponRecoil(this.currentWeapon, this.burstShotCount++, att);
    const pitchKick = sample.pitchRad * stanceScale * adsScale;
    const yawKick = sample.yawRad * stanceScale * adsScale;
    this.recoilPitchOffset = Math.min(0.12, this.recoilPitchOffset + pitchKick);
    this.recoilYawOffset = Math.max(-0.05, Math.min(0.05, this.recoilYawOffset + yawKick));
  }

  private tryFireWeapon(): void {
    if (this.phase === 'range') {
      const spec = WEAPONS[this.currentWeapon];
      const perfNow = performance.now();
      if (perfNow < this.rangeReloadUntil) return;
      if (perfNow - this.localLastFireAt < spec.fireIntervalMs) return;
      if (this.rangeEnergy < spec.energyCost) {
        this.startRangeReload();
        return;
      }
      this.rangeEnergy = Math.max(0, this.rangeEnergy - spec.energyCost);
      this.localLastFireAt = perfNow;
      this.weaponRecoil =
        this.currentWeapon === 'rail' ? 0.145 : this.currentWeapon === 'scatter' ? 0.115 : 0.058;
      this.trauma = Math.min(1, this.trauma + (this.currentWeapon === 'rail' ? 0.16 : 0.055));
      this.fireLocalRangeShot();
      this.applyCameraRecoilKick();
      if (this.rangeEnergy < spec.energyCost) {
        this.startRangeReload();
      }
      return;
    }

    if (this.phase !== 'playing' || !this.localPlayerId) return;
    const me = this.snapshotPlayerMap.get(this.localPlayerId);
    const nowMs = Date.now();
    if (me && (me.deadUntil > nowMs || me.reloadingUntil > nowMs)) return;

    const spec = WEAPONS[this.currentWeapon];
    const overcharged = me ? me.overchargeUntil > nowMs : false;
    const interval = overcharged ? spec.fireIntervalMs * 0.72 : spec.fireIntervalMs;
    const perfNow = performance.now();
    if (this.latestSnapshot?.mode === 'tactical') {
      const s2f = TACTICAL_WEAPON_PROFILES[this.currentWeapon].sprintToFireMs;
      if (this.wasSprintingLocal || (this.sprintEndedAtLocal > 0 && perfNow - this.sprintEndedAtLocal < s2f)) {
        return;
      }
    }
    if (perfNow - this.localLastFireAt < interval) return;
    if (me && me.energy < spec.energyCost) {
      this.callbacks.onReloadCommand();
      return;
    }

    this.localLastFireAt = perfNow;
    this.weaponRecoil = this.currentWeapon === 'rail' ? 0.14 : this.currentWeapon === 'scatter' ? 0.11 : 0.055;
    this.trauma = Math.min(1, this.trauma + (this.currentWeapon === 'rail' ? 0.16 : 0.055));

    // Compute exact peeked camera ray origin & forward direction (aligned with kicked optic)
    _euler.set(this.pitch + this.recoilPitchOffset, this.yaw + this.recoilYawOffset, 0, 'YXZ');
    _v1.set(0, 0, -1).applyEuler(_euler).normalize();
    const eyeH = getEyeHeightForStance(this.crouching, this.prone);
    const origin = this.getPeekedEyeOrigin(eyeH);

    this.callbacks.onShootCommand(
      origin,
      [_v1.x, _v1.y, _v1.z],
      this.currentWeapon,
      this.adsBlend > 0.45,
      this.estimatedLagMs
    );
    this.applyCameraRecoilKick();
  }

  private fireLocalRangeShot(): void {
    const spec = WEAPONS[this.currentWeapon];
    const now = performance.now();
    const eyeH = getEyeHeightForStance(this.crouching, this.prone);
    const [ox, oy, oz] = this.getPeekedEyeOrigin(eyeH);

    _euler.set(this.pitch + this.recoilPitchOffset, this.yaw + this.recoilYawOffset, 0, 'YXZ');
    const baseDir = _v4.set(0, 0, -1).applyEuler(_euler).normalize();
    const carriageZ = this.firingRange.carriageGroup.position.z;
    const pellets = Math.max(1, spec.pellets);
    const spreadMult = this.adsBlend > 0.45 ? 0.42 : 1.0;

    this.rangeShotsFired += 1;
    let anyHit = false;
    let bestDamage = 0;
    let bestLethal = false;
    let bestShield = 0;
    let bestShieldBroken = false;

    for (let i = 0; i < pellets; i++) {
      const rx = pellets > 1 ? (Math.random() - 0.5) * spec.spreadRad * spreadMult * 2 : 0;
      const ry = pellets > 1 ? (Math.random() - 0.5) * spec.spreadRad * spreadMult * 2 : 0;
      const dx = baseDir.x + rx;
      const dy = baseDir.y + ry;
      const dz = baseDir.z;
      const dLen = Math.hypot(dx, dy, dz) || 1;
      const ndx = dx / dLen;
      const ndy = dy / dLen;
      const ndz = dz / dLen;

      let endDist = 36;
      if (ndz < -1e-4) {
        endDist = Math.min(endDist, (-34.8 - oz) / ndz);
      } else if (ndz > 1e-4) {
        endDist = Math.min(endDist, (4.1 - oz) / ndz);
      }

      let hitTarget = false;

      if (this.rangeTargetMode === 'bullseye') {
        const planeZ = carriageZ - 0.014;
        if (ndz < -1e-4 && oz > planeZ) {
          const t = (planeZ - oz) / ndz;
          if (t > 0 && t <= endDist) {
            const hx = ox + ndx * t;
            const hy = oy + ndy * t;
            const cy = this.firingRange.bullseyeCenterY;
            const r = this.firingRange.bullseyeRadius;
            if (Math.abs(hx) <= 0.94 && Math.abs(hy - cy) <= 0.94) {
              endDist = t;
              const nx = hx / r;
              const ny = (hy - cy) / r;
              const radial = Math.hypot(nx, ny);
              if (radial <= 1.02) {
                hitTarget = true;
                anyHit = true;
                const critical = radial <= 0.22;
                const mult = critical ? 1.5 : radial <= 0.55 ? 1.0 : 0.78;
                const dmg = Math.round(spec.damage * mult);
                bestDamage += dmg;
                if (critical) bestLethal = true;
                this.rangeHits += 1;
                if (critical) this.rangeBullseyeHits += 1;
                this.rangeTotalDamage += dmg;
                this.rangeLastDamage = bestDamage;
                this.rangeDots.push({
                  x: Math.max(-0.98, Math.min(0.98, nx)),
                  y: Math.max(-0.98, Math.min(0.98, ny)),
                  critical,
                });
                if (this.rangeDots.length > 60) {
                  this.rangeDots.splice(0, this.rangeDots.length - 60);
                }
              }
            }
          }
        }
      } else {
        const t = rayIntersectsPlayerHitbox(ox, oy, oz, ndx, ndy, ndz, 0, 0.2, carriageZ, endDist);
        if (t !== null && this.rangeDummyResetAt === 0) {
          endDist = t;
          hitTarget = true;
          anyHit = true;
          const hy = oy + ndy * t;
          const headshot = hy >= 1.62;
          const dmg = Math.round(spec.damage * (headshot ? 1.5 : 1));
          const prevShield = this.rangeDummyShield;
          const bd = computeDamageBreakdown(this.rangeDummyShield, this.rangeDummyHp, dmg);
          this.rangeDummyShield = bd.shield;
          this.rangeDummyHp = bd.hp;
          bestDamage += dmg;
          bestShield = bd.shield;
          bestShieldBroken = prevShield > 0 && bd.shield === 0;
          if (bd.lethal) bestLethal = true;
          this.rangeHits += 1;
          if (headshot) this.rangeBullseyeHits += 1;
          this.rangeTotalDamage += dmg;
          this.rangeLastDamage = bestDamage;
          if (bd.lethal) {
            this.rangeDummyResetAt = now + 900;
          }
        }
      }

      const ex = ox + ndx * endDist;
      const ey = oy + ndy * endDist;
      const ez = oz + ndz * endDist;
      this.spawnBeam({
        id: `range-beam-${now}-${Math.random().toString(36).slice(2, 6)}`,
        shooterId: this.localPlayerId ?? 'range-local',
        team: 'cobalt',
        weapon: this.currentWeapon,
        from: [ox, oy, oz],
        to: [ex, ey, ez],
        hitPlayerId: hitTarget ? 'range-target' : undefined,
        timestamp: Date.now(),
      });
    }

    if (anyHit) {
      this.hitmarkerStreak = now - this.lastHitAt < 480 ? Math.min(6, this.hitmarkerStreak + 1) : 1;
      this.lastHitAt = now;
      const feedback = computeHitFeedback({
        damage: bestDamage,
        lethal: bestLethal,
        remainingShield: bestShield,
        shieldBroken: bestShieldBroken,
        streak: this.hitmarkerStreak,
      });
      this.hitmarkerSeq += 1;
      this.hitmarkerAlpha = 1;
      this.hitmarkerLethal = bestLethal;
      this.hitmarkerKind = feedback.kind;
      this.hitmarkerIntensity = feedback.intensity;
      this.hitPulseAlpha = 1;
      this.trauma = Math.min(1, this.trauma + feedback.traumaImpulse);
      this.shakePhase += 1.73;
      this.hitFovKick = Math.min(2.8, this.hitFovKick + feedback.fovKick);
      const immediateShake = sampleCameraShake(this.trauma, now * 0.001, this.shakePhase);
      this.hudShakeX = immediateShake.hudX;
      this.hudShakeY = immediateShake.hudY;
      this.hudShakeRot = immediateShake.hudRotDeg;
      soundEngine.playHitmarker(bestLethal, feedback.kind);

      if (this.rangeTargetMode === 'dummy') {
        this.rangeDummyHitFlashUntil = now + feedback.enemyFlashMs;
        this.rangeDummyHitFlashMs = feedback.enemyFlashMs;
        this.rangeDummyHitLethal = bestLethal;
        this.rangeDummyFlinch = bestLethal ? 1.0 : 0.82;
      } else {
        this.firingRange.setHitDots(this.rangeDots);
      }
      this.firingRange.updateConsole({
        distanceM: this.rangeDistanceM,
        liveDistanceM: this.rangeLiveDistM,
        targetMode: this.rangeTargetMode,
        dots: this.rangeDots,
      });
    }
    this.pushRangeStats();
    this.pushHudFrame();
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private scheduleNextTick(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => {
        if (!this.disposed) this.tick();
      });
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick(): void {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastFrameMs) / 1000;
    this.lastFrameMs = now;
    const dt = Math.min(rawDt, 0.05);

    const simFrozen = now < this.hitstopUntil || this.phase === 'paused';
    const simDt = simFrozen ? 0 : dt;
    const isRangeScene = this.phase === 'range';

    if (isRangeScene) {
      // Smoothly slide motorized target carriage & animate Combat Dummy
      const targetZ = -this.rangeDistanceM;
      this.firingRange.carriageGroup.position.z = THREE.MathUtils.damp(
        this.firingRange.carriageGroup.position.z,
        targetZ,
        7.5,
        dt
      );
      const nextLiveDist = Math.abs(this.firingRange.carriageGroup.position.z);
      if (Math.abs(nextLiveDist - this.rangeLiveDistM) > 0.2) {
        this.rangeLiveDistM = nextLiveDist;
        this.firingRange.updateConsole({
          distanceM: this.rangeDistanceM,
          liveDistanceM: this.rangeLiveDistM,
          targetMode: this.rangeTargetMode,
          dots: this.rangeDots,
        });
      }

      if (this.rangeReloadUntil > 0 && now >= this.rangeReloadUntil) {
        this.rangeReloadUntil = 0;
        this.rangeReloadStartAt = 0;
        this.rangeEnergy = WEAPONS[this.currentWeapon].maxEnergy;
        this.pushHudFrame();
      }

      if (this.rangeTargetMode === 'dummy') {
        if (this.rangeDummyResetAt > 0 && now >= this.rangeDummyResetAt) {
          this.rangeDummyResetAt = 0;
          this.rangeDummySpawnAt = now;
          this.rangeDummyHp = this.rangeDummyMaxHp;
          this.rangeDummyShield = this.rangeDummyMaxShield;
          this.rangeDummyFlinch = 0;
          this.pushRangeStats();
        }
        this.rangeDummyFlinch = THREE.MathUtils.damp(this.rangeDummyFlinch, 0, 12, dt);
        const dummyDead = this.rangeDummyResetAt > 0;
        const dummyRig = this.firingRange.dummyRig;
        const koElapsed = dummyDead ? Math.max(0, 0.9 - (this.rangeDummyResetAt - now) / 1000) : 0;
        const dummyPose = computeCombatantPose({
          stridePhase: 0,
          horizontalSpeed: 0,
          verticalVelocity: 0,
          spawnElapsedSec: (now - this.rangeDummySpawnAt) / 1000,
          koElapsedSec: koElapsed,
          isDead: dummyDead,
          timeSec: now * 0.001,
          hitFlinch: this.rangeDummyFlinch,
        });
        dummyRig.root.visible = dummyPose.visible;
        dummyRig.root.rotation.set(0, Math.PI, 0);
        if (dummyPose.visible) {
          dummyRig.root.scale.set(dummyPose.scaleX, dummyPose.scaleY, dummyPose.scaleZ);
          dummyRig.bodyPivot.rotation.set(
            dummyDead ? dummyPose.koPitch : dummyPose.bodyPitch,
            0,
            dummyDead ? dummyPose.koRoll : 0
          );
          dummyRig.bodyPivot.position.y = dummyDead
            ? dummyPose.koDropY + dummyPose.bobY
            : dummyPose.bodyOffsetY + dummyPose.bobY;
          dummyRig.legL.rotation.x = dummyPose.legLRotX;
          dummyRig.legR.rotation.x = dummyPose.legRRotX;
          dummyRig.shinL.rotation.x = -dummyPose.kneeLRotX;
          dummyRig.shinR.rotation.x = -dummyPose.kneeRRotX;
          dummyRig.torso.rotation.set(dummyPose.torsoLean, dummyPose.torsoTwist, dummyPose.torsoRoll);
          dummyRig.head.rotation.set(dummyPose.headPitch, dummyPose.headYaw, 0);
          dummyRig.armL.rotation.x = dummyPose.armLRotX;
          dummyRig.armR.rotation.x = dummyPose.armRRotX;
        }
        const flashRem = this.rangeDummyHitFlashUntil - now;
        const flashPct = flashRem > 0 ? Math.max(0, Math.min(1, flashRem / this.rangeDummyHitFlashMs)) : 0;
        const flashHex = this.rangeDummyHitLethal ? 0xfb7185 : 0xfef08a;
        dummyRig.frontalShield.visible = !dummyDead && this.rangeDummyShieldUntil > now;
        applyCombatantHitFlash(dummyRig, flashPct, flashHex);
      }
    } else {
      // Spin central prism spire monument, gimbal rings & pickups via cached userData refs
      const baseCoreY = this.currentMapId === 'labyrinth' ? 5.2 : 10.6;
      this.arenaBuild.prismCore.rotation.y += dt * 0.78;
      this.arenaBuild.prismCore.position.y = baseCoreY + Math.sin(now * 0.0022) * 0.32;
      const prismRing1 = this.arenaBuild.prismCore.userData.ring1 as THREE.Object3D | undefined;
      const prismRing2 = this.arenaBuild.prismCore.userData.ring2 as THREE.Object3D | undefined;
      if (prismRing1) {
        prismRing1.rotation.z += dt * 0.95;
        prismRing1.rotation.x = Math.PI / 3 + Math.sin(now * 0.0014) * 0.22;
      }
      if (prismRing2) {
        prismRing2.rotation.x -= dt * 1.15;
      }
      for (const pk of this.pickupMeshes.values()) {
        const crystal = pk.userData.crystal as THREE.Object3D | undefined;
        const ring = pk.userData.ring as THREE.Object3D | undefined;
        if (crystal && crystal.visible) {
          crystal.rotation.y += dt * 1.9;
          crystal.position.y = 0.85 + Math.sin(now * 0.0038) * 0.14;
          const cPulse = 1 + Math.sin(now * 0.006) * 0.08;
          crystal.scale.setScalar(cPulse);
        }
        if (ring && ring.visible) {
          ring.rotation.z += dt * 2.4;
          ring.rotation.x = Math.PI / 2.4 + Math.sin(now * 0.0028) * 0.25;
        }
      }

      // Animate tactical site beacons, planted charge & gadgets
      if (this.tacticalWorld.root.visible) {
        for (const s of this.tacticalWorld.siteRings) {
          s.beacon.rotation.y += dt * 1.4;
          s.beacon.position.y = s.baseY + Math.sin(now * 0.0025) * 0.25;
        }
        if (this.tacticalWorld.plantedCharge.visible) {
          const pcData = this.tacticalWorld.plantedCharge.userData;
          const core = pcData.chargeCore as THREE.Object3D | undefined;
          const ring = pcData.chargeRing as THREE.Object3D | undefined;
          const spinNode = pcData.spinNode as THREE.Object3D | undefined;
          const pulseCore = pcData.pulseCore as THREE.Object3D | undefined;
          const pulseMats = pcData.pulseMaterials as THREE.MeshStandardMaterial[] | undefined;
          if (core && core.visible) {
            core.rotation.y += dt * 4.5;
            const p = 0.9 + Math.sin(now * 0.015) * 0.25;
            core.scale.setScalar(p);
          }
          if (spinNode) {
            spinNode.rotation.y += dt * 4.2;
          }
          if (pulseCore) {
            const p = 0.92 + Math.sin(now * 0.016) * 0.18;
            pulseCore.scale.setScalar(p);
          }
          if (pulseMats) {
            const glow = 1.35 + Math.sin(now * 0.018) * 0.85;
            for (const m of pulseMats) m.emissiveIntensity = glow;
          }
          if (ring) {
            const r = 1 + ((now * 0.0025) % 1) * 0.9;
            ring.scale.setScalar(r);
          }
          const tac = this.latestSnapshot?.tactical;
          if (this.phase === 'playing' && tac?.plantedSiteId && tac.plantPos) {
            const urgent = tac.detonateRemainingSec <= 10;
            const intervalMs = urgent ? 450 : 1000;
            if (now - this.lastDefuserBeepAt >= intervalMs) {
              this.lastDefuserBeepAt = now;
              soundEngine.playDefuserBeep(
                urgent,
                this.makeWorldSound(tac.plantPos[0], tac.plantPos[1] + 0.4, tac.plantPos[2], 36)
              );
            }
          }
        }
      }

      for (const g of this.gadgetMeshes.values()) {
        // Elastic pop-in bounce on freshly deployed gadget
        const ageSec = (now - g.spawnAt) / 1000;
        if (ageSec < 0.34) {
          const t = Math.max(0, Math.min(1, ageSec / 0.34));
          const easeOut = 1 - Math.pow(1 - t, 3);
          const bounce = easeOut + Math.sin(t * Math.PI) * 0.18;
          g.group.scale.setScalar(Math.max(0.05, bounce));
        } else if (g.group.scale.x !== 1) {
          g.group.scale.setScalar(1);
        }

        const gd = g.group.userData;
        const pulseNode = gd.pulseNode as THREE.Object3D | undefined;
        if (pulseNode && pulseNode.visible) pulseNode.rotation.y += dt * 2.2;

        const spinNode = gd.spinNode as THREE.Object3D | undefined;
        if (spinNode) {
          spinNode.rotation.y += dt * (g.kind === 'smoke_cloud' ? 5.5 : 3.2);
        }

        const turretHead = gd.turretHead as THREE.Object3D | undefined;
        if (turretHead) {
          const phase = g.spawnAt * 0.001;
          turretHead.rotation.y = Math.sin(now * 0.0022 + phase) * 1.25;
          turretHead.rotation.x = Math.sin(now * 0.0038 + phase) * 0.14;
        }

        const pulseFreq =
          g.kind === 'breach_charge' || g.kind === 'thermic_charge' ? 0.016 : 0.007;
        const pulseWave = Math.sin(now * pulseFreq);

        const pulseCore = gd.pulseCore as THREE.Object3D | undefined;
        if (pulseCore) {
          pulseCore.scale.setScalar(1 + pulseWave * 0.14);
        }

        const lidPivot = gd.lidPivot as THREE.Object3D | undefined;
        if (lidPivot) {
          const targetLidRotX = ageSec > 0.22 ? 1.65 : 0;
          lidPivot.rotation.x = THREE.MathUtils.damp(lidPivot.rotation.x, targetLidRotX, 6.5, dt);
        }

        const pulseMats = gd.pulseMaterials as THREE.MeshStandardMaterial[] | undefined;
        if (pulseMats) {
          const glow = 1.15 + pulseWave * 0.65;
          for (const m of pulseMats) m.emissiveIntensity = glow;
        }

        const smokeCore = gd.smokeCore as THREE.Object3D | undefined;
        if (smokeCore) {
          smokeCore.rotation.y += dt * 0.45;
          const s = 1 + Math.sin(now * 0.002) * 0.06;
          smokeCore.scale.setScalar(s);
        }
      }

      // Update remote combatants with smooth velocity/stance damping & full limb articulation
      const interp = 1 - Math.exp(-16 * dt);
      const nowEpoch = Date.now();
      const timeSec = now * 0.001;
      const localMe = this.localPlayerId ? this.snapshotPlayerMap.get(this.localPlayerId) : undefined;
      const localTeam = localMe?.team;

      for (const vis of this.remoteVisuals.values()) {
        const snapPlayer = this.snapshotPlayerMap.get(vis.id);
        const isDead = snapPlayer ? snapPlayer.eliminated || snapPlayer.deadUntil > nowEpoch : false;

        if (isDead) {
          const koElapsed = (now - vis.koStartAt) / 1000;
          const koPose = computeCombatantPose({
            stridePhase: vis.stridePhase,
            horizontalSpeed: 0,
            verticalVelocity: 0,
            spawnElapsedSec: 1,
            koElapsedSec: koElapsed,
            isDead: true,
          });
          vis.rig.root.visible = koPose.visible;
          vis.rig.muzzleFlash.visible = false;
          if (koPose.visible) {
            // Keep root yaw flat on floor so shadow disc never tips; topple bodyPivot!
            vis.rig.root.position.set(vis.currX, vis.currY, vis.currZ);
            vis.rig.root.rotation.set(0, vis.currYaw, 0);
            vis.rig.root.scale.set(koPose.scaleX, koPose.scaleY, koPose.scaleZ);
            vis.rig.bodyPivot.position.y = koPose.koDropY + koPose.bobY;
            vis.rig.bodyPivot.rotation.set(koPose.koPitch, 0, koPose.koRoll);
            vis.rig.legL.rotation.x = koPose.legLRotX;
            vis.rig.legR.rotation.x = koPose.legRRotX;
            vis.rig.shinL.rotation.x = -koPose.kneeLRotX;
            vis.rig.shinR.rotation.x = -koPose.kneeRRotX;
            vis.rig.armL.rotation.x = koPose.armLRotX;
            vis.rig.armR.rotation.x = koPose.armRRotX;
            vis.rig.head.rotation.set(koPose.headPitch, koPose.headYaw, 0);
          }
          continue;
        }

        const dx = vis.targetX - vis.currX;
        const dy = vis.targetY - vis.currY;
        const dz = vis.targetZ - vis.currZ;
        const prevX = vis.currX;
        const prevZ = vis.currZ;
        vis.currX += dx * interp;
        vis.currY += dy * interp;
        vis.currZ += dz * interp;

        // Shortest-angle yaw interpolation
        let dyaw = vis.targetYaw - vis.currYaw;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        vis.currYaw += dyaw * interp;

        const movedDist = Math.hypot(vis.currX - prevX, vis.currZ - prevZ);
        const snapSpeed = snapPlayer ? Math.hypot(snapPlayer.vx, snapPlayer.vz) : 0;
        const rawSpeed = dt > 0.0001 ? Math.max(snapSpeed, movedDist / dt) : snapSpeed;
        vis.smoothSpeed = THREE.MathUtils.damp(vis.smoothSpeed, Math.min(10, rawSpeed), 12, dt);

        // Compute right-axis strafe velocity for athletic torso banking
        const rightX = Math.cos(vis.currYaw);
        const rightZ = -Math.sin(vis.currYaw);
        const rawStrafe = snapPlayer ? snapPlayer.vx * rightX + snapPlayer.vz * rightZ : 0;
        vis.smoothStrafe = THREE.MathUtils.damp(vis.smoothStrafe, rawStrafe, 10, dt);

        // Smooth stance & lean transitions (no abrupt snapping!)
        vis.smoothCrouch = THREE.MathUtils.damp(vis.smoothCrouch, snapPlayer?.crouching ? 1 : 0, 14, dt);
        vis.smoothProne = THREE.MathUtils.damp(vis.smoothProne, snapPlayer?.prone ? 1 : 0, 12, dt);
        vis.smoothLean = THREE.MathUtils.damp(vis.smoothLean, snapPlayer?.lean ?? 0, 14, dt);
        vis.recoilKick = THREE.MathUtils.damp(vis.recoilKick, 0, 16, dt);
        vis.hitFlinch = THREE.MathUtils.damp(vis.hitFlinch, 0, 13, dt);
        vis.muzzleFlashAlpha = Math.max(0, vis.muzzleFlashAlpha - dt * 16);

        const vertVel = dt > 0.0001 ? (vis.currY - vis.prevY) / dt : 0;
        vis.prevY = vis.currY;
        vis.stridePhase += vis.smoothSpeed * dt * 2.55;

        // Derive active 3P action pose from snapshot state
        let actionPose: CombatantActionPose = 'none';
        let actionPhase = (timeSec * 0.8) % 1;
        const ch = this.latestSnapshot?.tactical?.channelState;
        if (snapPlayer?.downed) {
          actionPose = 'dbno_crawl';
        } else if (ch && ch.playerId === vis.id) {
          actionPose =
            ch.action === 'plant'
              ? 'plant'
              : ch.action === 'defuse'
                ? 'defuse'
                : ch.action === 'reinforce'
                  ? 'reinforce'
                  : ch.action === 'barricade'
                    ? 'barricade'
                    : 'revive';
          actionPhase = ch.progress;
        } else if (snapPlayer && snapPlayer.reloadingUntil > nowEpoch) {
          actionPose = 'reload';
        } else if (vis.recoilKick > 0.25) {
          actionPose = 'fire';
        } else if (Math.abs(vertVel) > 1.8 && !snapPlayer?.rappelling) {
          actionPose = 'vault';
        }

        const authHead = computeAuthoritativeHeadPos(
          vis.currX,
          vis.currY,
          vis.currZ,
          vis.currYaw,
          vis.smoothLean,
          snapPlayer?.crouching ?? false,
          snapPlayer?.prone ?? false,
          getMapDefinition(this.currentMapId).boxes,
          this.brokenIds
        );

        const pose = computeCombatantPose({
          stridePhase: vis.stridePhase,
          horizontalSpeed: vis.smoothSpeed,
          verticalVelocity: vertVel,
          spawnElapsedSec: (now - vis.spawnStartAt) / 1000,
          koElapsedSec: 0,
          isDead: false,
          lean: vis.smoothLean,
          crouching: snapPlayer?.crouching ?? false,
          prone: snapPlayer?.prone ?? false,
          crouchBlend: vis.smoothCrouch,
          proneBlend: vis.smoothProne,
          timeSec,
          strafeVel: vis.smoothStrafe,
          aimPitch: snapPlayer?.pitch ?? 0,
          recoilKick: vis.recoilKick,
          hitFlinch: vis.hitFlinch,
          rappelling: Boolean(snapPlayer?.rappelling),
          sprinting: vis.smoothSpeed > 4.6 && !snapPlayer?.crouching && !snapPlayer?.prone,
          downed: Boolean(snapPlayer?.downed),
          actionPose,
          actionBlend: actionPose === 'none' ? 0 : 1,
          actionPhase,
          leanClampFactor: authHead.clampedLeanRatio,
        });

        const distToMe = Math.hypot(vis.currX - this.px, vis.currZ - this.pz);
        const hiddenByCloak =
          Boolean(snapPlayer && snapPlayer.cloakUntil > nowEpoch) &&
          Boolean(localTeam && snapPlayer && snapPlayer.team !== localTeam) &&
          Boolean(snapPlayer && snapPlayer.revealedUntil <= nowEpoch) &&
          distToMe > 5.0;

        // 3D HRTF remote operator footsteps (wall-occluded, distance-attenuated, silent when crouched/prone/cloaked)
        const stepIdx = Math.floor(vis.stridePhase / Math.PI);
        if (
          this.phase === 'playing' &&
          vis.smoothSpeed > 1.75 &&
          !hiddenByCloak &&
          !snapPlayer?.crouching &&
          !snapPlayer?.prone &&
          !snapPlayer?.rappelling &&
          distToMe < 23
        ) {
          if (stepIdx !== vis.lastStepIndex) {
            vis.lastStepIndex = stepIdx;
            soundEngine.playFootstep(
              vis.smoothSpeed > 6.2,
              this.makeWorldSound(vis.currX, vis.currY + 0.12, vis.currZ, 24)
            );
          }
        } else {
          vis.lastStepIndex = stepIdx;
        }

        vis.rig.root.visible = !hiddenByCloak;
        if (!hiddenByCloak) {
          const onGround = !isDead && !snapPlayer?.rappelling && Math.abs(vis.currY - vis.prevY) < 0.08;
          updateCombatantRigLod(vis.rig, distToMe, onGround);
        }
        vis.rig.root.position.set(vis.currX, vis.currY, vis.currZ);
        vis.rig.root.rotation.set(0, vis.currYaw, 0);
        vis.rig.root.scale.set(pose.scaleX, pose.scaleY, pose.scaleZ);

        const targetInv3p = snapPlayer?.rappelling && snapPlayer?.rappelInverted ? 1 : 0;
        const invStepRate = dt / (RAPPEL_INVERT_TRANSITION_MS / 1000);
        if (vis.rappelInvertBlend < targetInv3p) {
          vis.rappelInvertBlend = Math.min(targetInv3p, vis.rappelInvertBlend + invStepRate);
        } else if (vis.rappelInvertBlend > targetInv3p) {
          vis.rappelInvertBlend = Math.max(targetInv3p, vis.rappelInvertBlend - invStepRate);
        }
        const invSmooth3p = smoothstep01(vis.rappelInvertBlend);

        vis.rig.bodyPivot.rotation.set(pose.bodyPitch, 0, invSmooth3p * Math.PI);
        vis.rig.bodyPivot.position.y =
          pose.bodyOffsetY + pose.bobY + pose.pelvisDropY + invSmooth3p * 1.48;

        // 3P taut rappel rope visible to both teammates and defenders
        if (!hiddenByCloak && snapPlayer?.rappelling && snapPlayer.rappelAnchorId) {
          const mapDef3p = getMapDefinition(this.currentMapId);
          const rAnchor = mapDef3p.rappels.find((r) => r.id === snapPlayer.rappelAnchorId);
          if (rAnchor) {
            const rBasis = getRappelWallBasis(rAnchor);
            const rSpan = getRappelFacadeSpan(rAnchor, mapDef3p.buildingBounds);
            const rawLat =
              (vis.currX - rAnchor.x) * rBasis.rightX +
              (vis.currZ - rAnchor.z) * rBasis.rightZ;
            const rLat = Math.max(rSpan.minOffset, Math.min(rSpan.maxOffset, rawLat));
            const ropeTopX = rAnchor.topX + rBasis.rightX * rLat;
            const ropeTopZ = rAnchor.topZ + rBasis.rightZ * rLat;
            vis.rappelRope.setVisible(true);
            vis.rappelRope.update(
              vis.currX,
              vis.currY + 0.95,
              vis.currZ,
              ropeTopX,
              rAnchor.topY + 0.04,
              ropeTopZ
            );
          } else {
            vis.rappelRope.setVisible(false);
          }
        } else {
          vis.rappelRope.setVisible(false);
        }

        // Articulated hip + knee + waist + head + dual-arm + weapon recoil kinematics
        vis.rig.legL.rotation.x = pose.legLRotX;
        vis.rig.legR.rotation.x = pose.legRRotX;
        vis.rig.shinL.rotation.x = -pose.kneeLRotX;
        vis.rig.shinR.rotation.x = -pose.kneeRRotX;
        vis.rig.torso.position.x = pose.torsoOffsetX;
        vis.rig.torso.position.y = 0.86 + pose.torsoOffsetY;
        vis.rig.torso.rotation.set(pose.torsoLean, pose.torsoTwist, pose.torsoRoll);
        vis.rig.head.rotation.set(pose.headPitch, pose.headYaw, 0);
        vis.rig.armL.rotation.set(pose.armLRotX, pose.armLRotY, pose.armLRotZ);
        vis.rig.armR.rotation.set(pose.armRRotX, pose.armRRotY, pose.armRRotZ);
        vis.rig.weaponGroup.visible = !pose.weaponHolstered;
        vis.rig.weaponGroup.position.z = -0.32 + pose.weaponRecoilZ;

        // Remote muzzle flash burst
        if (vis.muzzleFlashAlpha > 0.04) {
          vis.rig.muzzleFlash.visible = true;
          vis.rig.muzzleFlashMat.opacity = vis.muzzleFlashAlpha * 0.95;
          vis.rig.muzzleFlash.scale.setScalar(0.7 + vis.muzzleFlashAlpha * 0.7);
        } else {
          vis.rig.muzzleFlash.visible = false;
        }

        if (vis.rig.sonarBeacon.visible) {
          vis.rig.sonarBeacon.rotation.y += dt * 3.5;
        }

        if (vis.rig.shieldRing.visible) {
          vis.rig.shieldRing.rotation.z += dt * 3.2;
          const ringPulse = 1 + Math.sin(now * 0.012) * 0.09;
          vis.rig.shieldRing.scale.setScalar(ringPulse);
        }
        if (vis.rig.windupOrb.visible) {
          const orbPulse = 0.85 + Math.sin(now * 0.03) * 0.35;
          vis.rig.windupOrb.scale.setScalar(orbPulse);
        }

        const flashRemaining = vis.hitFlashUntil - now;
        const flashPct =
          flashRemaining > 0 && vis.hitFlashDurationMs > 0
            ? Math.max(0, Math.min(1, flashRemaining / vis.hitFlashDurationMs))
            : 0;
        const pulseFactor =
          flashPct > 0 ? flashPct * (0.68 + 0.32 * Math.sin(flashPct * Math.PI * 3)) : 0;
        const isFlashing = pulseFactor > 0.01;
        if (isFlashing || vis.wasHitFlashing) {
          const flashHex = vis.hitFlashLethal ? 0xfb7185 : 0xfef08a;
          applyCombatantHitFlash(vis.rig, pulseFactor, flashHex);
          vis.wasHitFlashing = isFlashing;
        }
      }
    }

    // Animate 3D Explosion & Sonar Shockwaves (shared across combat + range preview)
    for (const sw of this.shockwaves) {
      if (!sw.active) continue;
      const t = (now - sw.startedAt) / sw.durationMs;
      if (t >= 1) {
        sw.active = false;
        sw.sphere.visible = false;
        sw.ring.visible = false;
      } else {
        const ease = 1 - Math.pow(1 - t, 3);
        const r = 0.4 + ease * sw.maxRadius;
        if (sw.sphere.visible) {
          sw.sphere.scale.setScalar(r * 0.65);
          sw.sphereMat.opacity = Math.max(0, (1 - t) * 0.72);
        }
        sw.ring.scale.setScalar(r);
        sw.ringMat.opacity = Math.max(0, (1 - t) * 0.92);
      }
    }

    // Update Local Player Physics & Camera
    if (this.previewMapId) {
      const heroCameras: Record<MapId, { pos: [number, number, number]; look: [number, number, number] }> = {
        annex: { pos: [-29, 10.6, 24], look: [0, 2.8, -1] },
        foundry: { pos: [31, 11.0, 25], look: [0, 3.0, -1] },
        estate: { pos: [-28, 10.6, 23], look: [0, 2.8, -1] },
        labyrinth: { pos: [-25, 10.2, 22], look: [0, 3.0, 0] },
        harbor: { pos: [-30, 11.2, 24], look: [0, 3.0, -1] },
        observatory: { pos: [29, 11.0, 24], look: [0, 3.0, -1] },
      };
      const cam = heroCameras[this.previewMapId];
      this.camera.position.set(cam.pos[0], cam.pos[1], cam.pos[2]);
      this.camera.lookAt(cam.look[0], cam.look[1], cam.look[2]);
      if (this.blaster) this.blaster.root.visible = false;
      for (const vis of this.remoteVisuals.values()) vis.rig.root.visible = false;
    } else if (this.phase === 'title' || this.phase === 'lobby' || this.phase === 'operators') {
      const tSec = now * 0.001;
      this.lobbyBriefing.update(tSec);

      let tx = 0;
      let ty = 1.36;
      let tz = 2.72;
      let lx = 0;
      let ly = 1.24;
      let lz = 0;

      if (this.showcaseLayout === 'right') {
        tx = -0.76 + this.menuPointerX * 0.14;
        ty = 1.36 + this.menuPointerY * 0.07;
        tz = 2.48;
        lx = -0.64;
        ly = 1.24;
        lz = 0;
      } else if (this.showcaseLayout === 'backdrop') {
        tx = Math.sin(tSec * 0.18) * 0.55 + this.menuPointerX * 0.18;
        ty = 1.62 + this.menuPointerY * 0.06;
        tz = 2.95;
        lx = 0;
        ly = 1.35;
        lz = -2.5;
      } else {
        tx = this.menuPointerX * 0.24;
        ty = 1.36 + this.menuPointerY * 0.09;
        tz = 2.72;
        lx = 0;
        ly = 1.24;
        lz = 0;
      }

      this.menuCamPos.x = THREE.MathUtils.damp(this.menuCamPos.x, tx, 6.2, dt);
      this.menuCamPos.y = THREE.MathUtils.damp(this.menuCamPos.y, ty, 6.2, dt);
      this.menuCamPos.z = THREE.MathUtils.damp(this.menuCamPos.z, tz, 6.2, dt);
      this.menuCamLook.x = THREE.MathUtils.damp(this.menuCamLook.x, lx, 6.2, dt);
      this.menuCamLook.y = THREE.MathUtils.damp(this.menuCamLook.y, ly, 6.2, dt);
      this.menuCamLook.z = THREE.MathUtils.damp(this.menuCamLook.z, lz, 6.2, dt);

      this.camera.position.copy(this.menuCamPos);
      this.camera.lookAt(this.menuCamLook);
      if (this.blaster) this.blaster.root.visible = false;
    } else if (
      this.phase === 'range' ||
      this.phase === 'playing' ||
      this.phase === 'paused' ||
      this.phase === 'gameover'
    ) {
      this.updateLocalPlayer(simDt, now);
    }

    // Update Beam Pool with energetic plasma taper
    for (const b of this.beamPool) {
      if (!b.mesh.visible) continue;
      const remaining = b.expiresAt - now;
      if (remaining <= 0) {
        b.mesh.visible = false;
      } else {
        const pct = Math.max(0, remaining / b.duration);
        b.mat.opacity = pct * pct;
        const widthScale = b.baseRadius * (0.45 + 0.9 * pct);
        b.mesh.scale.set(widthScale, widthScale, b.length);
      }
    }

    // Update Pooled Tumbling Spark Particles
    let anyParticles = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyParticles = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, _mat4);
      } else {
        p.vy -= 15 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rot += p.spin * dt;
        const pct = Math.max(0.05, p.life / p.maxLife);
        const s = pct * (0.7 + 0.5 * pct);
        _v2.set(p.x, p.y, p.z);
        _euler.set(p.rot, p.rot * 0.7, 0);
        _quat.setFromEuler(_euler);
        _v3.set(s, s, s);
        _mat4.compose(_v2, _quat, _v3);
        this.particleMesh.setMatrixAt(i, _mat4);
        _color.setRGB(p.r, p.g, p.b);
        this.particleMesh.setColorAt(i, _color);
      }
    }
    if (anyParticles) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }

    // Smoothly damp HUD feedback alphas & impact kinematics
    this.hitmarkerAlpha = Math.max(0, this.hitmarkerAlpha - dt * 3.8);
    this.hitPulseAlpha = Math.max(0, this.hitPulseAlpha - dt * 3.2);
    this.damageFlashAlpha = Math.max(0, this.damageFlashAlpha - dt * 2.9);
    this.damageArcAlpha = Math.max(0, this.damageArcAlpha - dt * 2.85);
    if (this.activeReplay && now >= this.activeReplay.startedAt + this.activeReplay.durationMs) {
      this.activeReplay = null;
    }
    this.trauma = Math.max(0, this.trauma - dt * 2.5);
    this.hitFovKick = THREE.MathUtils.damp(this.hitFovKick, 0, 12, dt);
    this.weaponRecoil = THREE.MathUtils.damp(this.weaponRecoil, 0, 17, dt);
    this.weaponSwapProgress = Math.min(1, this.weaponSwapProgress + dt * 4.2);
    this.blasterMuzzleFlash = Math.max(0, this.blasterMuzzleFlash - dt * 18);
    this.gadgetKick = Math.max(0, this.gadgetKick - dt * 3.8);
    this.lookSwayX = THREE.MathUtils.damp(this.lookSwayX, 0, 14, dt);
    this.lookSwayY = THREE.MathUtils.damp(this.lookSwayY, 0, 14, dt);
    this.landingDip = THREE.MathUtils.damp(this.landingDip, 0, 12, dt);

    // Sync Web Audio 3D HRTF listener with live Three.js camera position & orientation
    this.camera.getWorldDirection(_v1);
    _v2.set(0, 1, 0).applyQuaternion(this.camera.quaternion).normalize();
    soundEngine.updateListener(
      this.camera.position.x,
      this.camera.position.y,
      this.camera.position.z,
      _v1.x,
      _v1.y,
      _v1.z,
      _v2.x,
      _v2.y,
      _v2.z
    );

    this.renderer.render(this.scene, this.camera);

    // Record lightweight frame & renderer stats for read-only window.__PRISM_PERF__
    const rInfo = this.renderer.info.render;
    this.perfLastCalls = rInfo.calls;
    this.perfLastTriangles = rInfo.triangles;
    this.perfLastLines = rInfo.lines;
    this.perfLastPoints = rInfo.points;
    this.perfLastFrame = rInfo.frame;
    if (this.perfLastRenderAt > 0) {
      const frameDelta = now - this.perfLastRenderAt;
      if (frameDelta > 0 && frameDelta < 5000) {
        this.perfFrameDeltas[this.perfFrameCursor] = frameDelta;
        this.perfFrameCursor = (this.perfFrameCursor + 1) % this.perfFrameDeltas.length;
        if (this.perfFrameCount < this.perfFrameDeltas.length) {
          this.perfFrameCount += 1;
        }
      }
    }
    this.perfLastRenderAt = now;

    // Higher-rate HUD sync during active hit/shake/lean/ADS feedback
    const feedbackActive =
      this.hitmarkerAlpha > 0.01 ||
      this.hitPulseAlpha > 0.01 ||
      this.trauma > 0.02 ||
      this.damageFlashAlpha > 0.02 ||
      this.adsBlend > 0.01 ||
      Math.abs(this.leanAmount - this.targetLean) > 0.01;
    const hudInterval = feedbackActive ? 33 : 80;
    if ((this.phase === 'playing' || this.phase === 'range') && now - this.lastHudPushAt >= hudInterval) {
      this.lastHudPushAt = now;
      this.pushHudFrame();
      if (this.phase === 'range' && now - this.lastRangePushAt >= 120) {
        this.lastRangePushAt = now;
        this.pushRangeStats();
      }
    }

    this.scheduleNextTick();
  }

  private updateLocalPlayer(dt: number, now: number): void {
    const isRange = this.phase === 'range';
    const me =
      !isRange && this.localPlayerId ? this.snapshotPlayerMap.get(this.localPlayerId) : undefined;
    const nowEpoch = Date.now();
    const isDead = !isRange && me ? me.eliminated || me.deadUntil > nowEpoch : false;
    const isDowned = !isRange && Boolean(me?.downed) && !isDead;
    const isRoundEnd =
      !isRange &&
      this.latestSnapshot?.mode === 'tactical' &&
      this.latestSnapshot?.tactical?.roundPhase === 'round_end';

    if (isDead || isDowned || isRoundEnd) {
      this.obsCamMode = 'none';
      this.activeTraversal = null;
      this.traversalCandidate = null;
    }

    const mapDef = getMapDefinition(this.currentMapId);
    const activeBoxes = isRange ? [] : mapDef.boxes;

    // Spin floating 3D tactical pings smoothly
    const pingBob = Math.sin(now * 0.006) * 0.08;
    for (const entry of this.pingMeshes.values()) {
      entry.group.rotation.y = now * 0.0028;
      if (entry.group.children[0]) {
        entry.group.children[0].position.y = 0.28 + pingBob;
      }
    }

    this.meleeAnim = THREE.MathUtils.damp(this.meleeAnim, 0, 12, Math.max(0.001, dt || 0.016));
    if (this.meleeAnim < 0.005) this.meleeAnim = 0;

    if ((this.phase === 'playing' || isRange) && !isDead && !isRoundEnd && dt > 0) {
      // Handle Recon Drone driving or CCTV feed mode
      if (this.obsCamMode !== 'none') {
        this.vx = THREE.MathUtils.damp(this.vx, 0, 14, dt);
        this.vz = THREE.MathUtils.damp(this.vz, 0, 14, dt);
        this.adsBlend = THREE.MathUtils.damp(this.adsBlend, 0, 18, dt);

        if (this.obsCamMode === 'drone') {
          let dFwd = 0;
          let dRight = 0;
          if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) dFwd += 1;
          if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) dFwd -= 1;
          if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) dRight += 1;
          if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) dRight -= 1;

          const myTeam = me?.team ?? 'cobalt';
          const srvDrone =
            this.latestSnapshot?.tactical?.drones?.find(
              (d) => !d.destroyed && d.ownerId === this.localPlayerId
            ) ??
            this.latestSnapshot?.tactical?.drones?.find(
              (d) => !d.destroyed && d.team === myTeam
            );

          if (srvDrone) {
            this.droneX = THREE.MathUtils.damp(this.droneX, srvDrone.x, 18, dt);
            this.droneY = THREE.MathUtils.damp(this.droneY, srvDrone.y, 18, dt);
            this.droneZ = THREE.MathUtils.damp(this.droneZ, srvDrone.z, 18, dt);
            if (now - this.lastDroneSyncAt > 50 || this.pendingDroneJump) {
              this.lastDroneSyncAt = now;
              this.callbacks.onDroneInputCommand?.({
                droneId: srvDrone.id,
                moveFwd: dFwd,
                moveRight: dRight,
                yaw: this.droneYaw,
                pitch: this.dronePitch,
                jump: this.pendingDroneJump,
                active: true,
              });
              this.pendingDroneJump = false;
            }
          } else {
            const fx = -Math.sin(this.droneYaw);
            const fz = -Math.cos(this.droneYaw);
            const rx = Math.cos(this.droneYaw);
            const rz = -Math.sin(this.droneYaw);
            const wx = fx * dFwd + rx * dRight;
            const wz = fz * dFwd + rz * dRight;
            const wLen = Math.hypot(wx, wz);
            if (wLen > 0.01) {
              const droneSpeed = 4.8;
              const nx = this.droneX + (wx / wLen) * droneSpeed * dt;
              const nz = this.droneZ + (wz / wLen) * droneSpeed * dt;
              const res = resolveHorizontalCollision(nx, this.droneY, nz, 0.26, mapDef.boxes, this.brokenIds, 0.45, this.destructibleHoles);
              this.droneX = res.x;
              this.droneZ = res.z;
              this.droneY = groundHeightAt(this.droneX, this.droneZ, this.droneY + 0.35, mapDef.boxes, mapDef.ramps, this.brokenIds);
            }
          }
        }
      } else if (this.activeRappelTransition) {
        // Active Siege Rappel Transition: 90° Corner Wrap (1.0s), Roof Crest-Over (0.7s), or Window Breach Entry (0.85s)
        this.crouching = false;
        this.prone = false;
        this.targetLean = 0;
        this.rappelWallSprinting = false;
        this.adsBlend = THREE.MathUtils.damp(this.adsBlend, 0, 22, dt);

        const tr = this.activeRappelTransition;
        const sample = sampleRappelTransition(tr, now);
        this.px = sample.x;
        this.py = sample.y;
        this.pz = sample.z;
        this.yaw = sample.yaw;
        this.vx = 0;
        this.vz = 0;
        this.vy = 0;
        this.grounded = false;
        this.rappelCamPitch = sample.camPitchOffset;
        this.rappelCamRoll = sample.camRollOffset;
        this.rappelCamDip = sample.camDip;
        this.rappelWeaponTuck = sample.weaponTuck;

        if (sample.shouldTriggerImpact && tr.kind === 'window_entry') {
          tr.impactFired = true;
          this.trauma = Math.min(1, this.trauma + 0.42);
          this.hitFovKick = Math.min(6, this.hitFovKick + 3.2);
          soundEngine.playWindowBreachCrash();
          const winBox = tr.windowId ? mapDef.boxes.find((b) => b.id === tr.windowId) : undefined;
          if (tr.windowIntact && (!winBox || winBox.kind === 'glass')) {
            soundEngine.playGlassBreak(0.92);
          }
          const burstX = winBox ? (winBox.minX + winBox.maxX) * 0.5 : (tr.startX + tr.endX) * 0.5;
          const burstY = winBox ? (winBox.minY + winBox.maxY) * 0.5 : tr.endY + 1.1;
          const burstZ = winBox ? (winBox.minZ + winBox.maxZ) * 0.5 : (tr.startZ + tr.endZ) * 0.5;
          this.emitParticles(burstX, burstY, burstZ, 24, 0xd97706);
          this.emitParticles(burstX, burstY, burstZ, 16, 0x38bdf8);
          this.emitParticles(tr.endX, tr.endY + 1.0, tr.endZ, 12, 0xe0f2fe);
          this.callbacks.onRappelActionCommand?.('window_entry', undefined, tr.windowId);
        }

        if (sample.done) {
          this.px = tr.endX;
          this.py = tr.endY;
          this.pz = tr.endZ;
          this.yaw = tr.endYaw;
          if (tr.kind === 'corner_wrap' && tr.targetAnchorId) {
            this.rappelAnchorId = tr.targetAnchorId;
            this.rappelling = true;
            this.callbacks.onRappelActionCommand?.('corner_wrap', tr.targetAnchorId);
            soundEngine.playRappelLatch();
          } else {
            this.rappelling = false;
            this.rappelAnchorId = null;
            this.rappelInverted = false;
            this.rappelInvertTo = 0;
            this.rappelInvertStartAt = now;
            this.rappelInvertFrom = this.rappelInvertBlend;
            this.grounded = true;
            this.landingDip = Math.max(this.landingDip, tr.kind === 'window_entry' ? 0.12 : 0.07);
            soundEngine.playLand(tr.kind === 'window_entry' ? 1.1 : 0.75);
          }
          this.activeRappelTransition = null;
          this.rappelCamPitch = 0;
          this.rappelCamRoll = 0;
          this.rappelCamDip = 0;
          this.rappelWeaponTuck = 0;
        }
      } else if (this.activeTraversal) {
        // Active Siege Cover Vault / Window Vault / Ledge Mantle arc
        this.crouching = false;
        this.prone = false;
        this.targetLean = 0;
        this.adsBlend = THREE.MathUtils.damp(this.adsBlend, 0, 22, dt);

        const elapsed = now - this.activeTraversal.startedAt;
        const progress = Math.min(1, elapsed / Math.max(220, this.activeTraversal.durationMs));
        const pose = sampleTraversalPose(this.activeTraversal, progress);
        this.px = pose.x;
        this.py = pose.y;
        this.pz = pose.z;
        this.vx = 0;
        this.vz = 0;
        this.vy = 0;
        this.grounded = false;
        this.traversalCamPitch = pose.camPitchOffset;
        this.traversalCamRoll = pose.camRollOffset;
        this.traversalCamDip = pose.camDipY;
        this.traversalWeaponTuck = pose.weaponTuck;

        if (progress >= 1) {
          const completedAction = this.activeTraversal.action;
          this.px = this.activeTraversal.endX;
          this.py = this.activeTraversal.endY;
          this.pz = this.activeTraversal.endZ;
          this.grounded = true;
          this.landingDip = Math.max(this.landingDip, completedAction === 'mantle' ? 0.056 : 0.076);
          soundEngine.playLand(completedAction === 'mantle' ? 0.48 : 0.62);
          this.activeTraversal = null;
          this.traversalCamPitch = 0;
          this.traversalCamRoll = 0;
          this.traversalCamDip = 0;
          this.traversalWeaponTuck = 0;
        }
      } else {
        this.traversalCamPitch = THREE.MathUtils.damp(this.traversalCamPitch, 0, 14, dt);
        this.traversalCamRoll = THREE.MathUtils.damp(this.traversalCamRoll, 0, 14, dt);
        this.traversalCamDip = THREE.MathUtils.damp(this.traversalCamDip, 0, 14, dt);
        this.traversalWeaponTuck = THREE.MathUtils.damp(this.traversalWeaponTuck, 0, 14, dt);

        if (isDowned) {
          this.prone = true;
          this.crouching = false;
          this.targetLean = 0;
          this.adsHeld = false;
          this.mouseDown = false;
        }

        // Keyboard yaw turning with ArrowLeft / ArrowRight
        const turnSpeed = 2.15;
        if (this.keys.has('ArrowLeft')) this.yaw += turnSpeed * dt;
        if (this.keys.has('ArrowRight')) this.yaw -= turnSpeed * dt;

        let moveFwd = this.touchMoveForward;
        let moveRight = this.touchMoveRight;
        if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveFwd += 1;
        if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveFwd -= 1;
        if (this.keys.has('KeyD')) moveRight += 1;
        if (this.keys.has('KeyA')) moveRight -= 1;
        moveFwd = Math.max(-1, Math.min(1, moveFwd));
        moveRight = Math.max(-1, Math.min(1, moveRight));

        const slowed = Boolean(me && me.slowedUntil > nowEpoch);
        const isReloadingNow = isRange
          ? now < this.rangeReloadUntil
          : Boolean(me && me.reloadingUntil > nowEpoch);
        const wantAds = !isDowned && !isReloadingNow && this.adsHeld;
        const meAttachments = me?.attachments ?? DEFAULT_ATTACHMENTS;
        const adsMs =
          this.latestSnapshot?.mode === 'tactical'
            ? computeEffectiveAdsMs(this.currentWeapon, meAttachments)
            : 180;
        const adsRate = Math.max(8, 3600 / Math.max(120, adsMs));
        this.adsBlend = THREE.MathUtils.damp(this.adsBlend, wantAds ? 1 : 0, adsRate, dt);
        if (this.adsBlend < 0.002 && !wantAds) this.adsBlend = 0;

        const slowWalking = this.keys.has('AltLeft') || this.keys.has('AltRight');
        const sprinting =
          !isDowned &&
          !wantAds &&
          !slowWalking &&
          !this.crouching &&
          !this.prone &&
          !this.rappelling &&
          !slowed &&
          (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint);

        if (this.wasSprintingLocal && !sprinting) {
          this.sprintEndedAtLocal = now;
        }
        this.wasSprintingLocal = sprinting;

        if ((sprinting && moveFwd > 0.25) || this.rappelling || isDowned) {
          this.targetLean = 0;
        }

        const activeAnchor =
          !isRange && !isDowned && this.rappelling
            ? mapDef.rappels.find((r) => r.id === this.rappelAnchorId) ?? null
            : null;

        if (activeAnchor) {
          // Full Siege-Feel Exterior Rappel: Planar Wall Movement, Shift Wall-Sprint, 90° Corner Wrap, Roof Crest-Over, Window Breach & Gadget Plant
          this.traversalCandidate = null;
          this.rappelCandidate = null;
          this.rappelAttachElapsedMs = 0;
          this.crouching = false;
          this.prone = false;
          this.targetLean = 0;
          this.grounded = false;
          this.vx = 0;
          this.vz = 0;
          this.vy = 0;

          // Complete 1.2s holstered breach charge plant on rappel if active
          const deployingGadget = this.rappelGadgetDeployUntil > 0;
          if (deployingGadget && now >= this.rappelGadgetDeployUntil) {
            this.rappelGadgetDeployStartAt = 0;
            this.rappelGadgetDeployUntil = 0;
            this.gadgetKick = 1;
            _euler.set(this.pitch, this.yaw, 0, 'YXZ');
            _v1.set(0, 0, -1).applyEuler(_euler).normalize();
            const eyeH = getEyeHeightForStance(false, false) - this.rappelInvertBlend * 0.24;
            this.callbacks.onBreachChargeCommand(this.getPeekedEyeOrigin(eyeH), [_v1.x, _v1.y, _v1.z]);
          }

          const wallSprintHeld =
            !deployingGadget &&
            (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint);
          const step = stepRappelPlanarMovement({
            px: this.px,
            py: this.py,
            pz: this.pz,
            anchor: activeAnchor,
            buildingBounds: mapDef.buildingBounds,
            moveFwd: deployingGadget ? 0 : moveFwd,
            moveRight: deployingGadget ? 0 : moveRight,
            sprinting: wallSprintHeld,
            ads: wantAds,
            inverted: this.rappelInverted,
            dt,
          });

          this.px = step.x;
          this.py = step.y;
          this.pz = step.z;
          this.rappelWallSprinting = step.wallSprinting;

          const strafeMapped = mapRappelInputs(moveFwd, moveRight, 0, 0, this.rappelInverted).strafeInput;
          const targetSprintRoll = step.wallSprinting
            ? strafeMapped * -0.075
            : strafeMapped * -0.022 * (1 - this.adsBlend * 0.8);
          this.rappelWallSprintRoll = THREE.MathUtils.damp(
            this.rappelWallSprintRoll,
            targetSprintRoll,
            10,
            dt
          );

          // Hollow exterior wall boot thuds & subtle rope tension feedback
          const stepDistDelta = (step.horizSpeed + step.vertSpeed) * dt;
          this.localWalkDist += stepDistDelta;
          this.rappelWallStepDist += stepDistDelta;
          const stepInterval = step.wallSprinting ? 1.28 : 1.72;
          if (this.rappelWallStepDist >= stepInterval) {
            this.rappelWallStepDist = 0;
            soundEngine.playRappelWallStep(step.wallSprinting);
          }

          // Check aligned exterior window for [SPACE] BREACH IN / ENTER
          this.rappelAlignedWindow = findAlignedRappelWindow(
            this.px,
            this.py,
            this.pz,
            activeAnchor,
            mapDef.boxes,
            this.brokenIds,
            mapDef.ramps
          );

          if (!deployingGadget && step.hitCornerDir !== 0) {
            const wrap = findCornerWrapTarget(
              this.px,
              this.pz,
              activeAnchor,
              step.hitCornerDir,
              mapDef.rappels,
              mapDef.buildingBounds
            );
            if (wrap) {
              this.activeRappelTransition = {
                kind: 'corner_wrap',
                startedAt: now,
                durationMs: computeCornerWrapDurationMs(
                  this.px,
                  this.pz,
                  wrap.cornerX,
                  wrap.cornerZ,
                  wrap.endX,
                  wrap.endZ
                ),
                startX: this.px,
                startY: this.py,
                startZ: this.pz,
                ctrlX: wrap.cornerX,
                ctrlY: this.py,
                ctrlZ: wrap.cornerZ,
                endX: wrap.endX,
                endY: this.py,
                endZ: wrap.endZ,
                startYaw: this.yaw,
                endYaw: wrap.endYaw,
                anchorId: activeAnchor.id,
                targetAnchorId: wrap.targetAnchor.id,
                rollDir: step.hitCornerDir,
              };
              soundEngine.playRappel(true);
            }
          } else if (!deployingGadget && step.atTop) {
            const basis = getRappelWallBasis(activeAnchor);
            const curLat =
              (this.px - activeAnchor.x) * basis.rightX +
              (this.pz - activeAnchor.z) * basis.rightZ;
            const landTopX = activeAnchor.topX + basis.rightX * curLat;
            const landTopZ = activeAnchor.topZ + basis.rightZ * curLat;
            this.activeRappelTransition = {
              kind: 'crest_over',
              startedAt: now,
              durationMs: RAPPEL_CREST_OVER_MS,
              startX: this.px,
              startY: this.py,
              startZ: this.pz,
              ctrlX: (this.px + landTopX) * 0.5,
              ctrlY: activeAnchor.topY + 0.52,
              ctrlZ: (this.pz + landTopZ) * 0.5,
              endX: landTopX,
              endY: activeAnchor.topY,
              endZ: landTopZ,
              startYaw: this.yaw,
              endYaw: this.yaw,
              anchorId: activeAnchor.id,
            };
            this.jumpBufferUntil = 0;
            soundEngine.playRappel(false);
          } else if (!deployingGadget && step.atBottom) {
            this.py = activeAnchor.bottomY;
            this.rappelling = false;
            this.rappelAnchorId = null;
            this.rappelInverted = false;
            this.rappelInvertTo = 0;
            this.rappelInvertStartAt = now;
            this.rappelInvertFrom = this.rappelInvertBlend;
            this.rappelWallSprinting = false;
            this.grounded = true;
            this.landingDip = 0.06;
            soundEngine.playRappel(false);
          } else if (!deployingGadget && now < this.jumpBufferUntil && this.rappelAlignedWindow) {
            const win = this.rappelAlignedWindow;
            const basis = getRappelWallBasis(activeAnchor);
            this.activeRappelTransition = {
              kind: 'window_entry',
              startedAt: now,
              durationMs: RAPPEL_WINDOW_ENTRY_MS,
              startX: this.px,
              startY: this.py,
              startZ: this.pz,
              ctrlX: this.px + basis.nx * 0.55,
              ctrlY: this.py + 0.14,
              ctrlZ: this.pz + basis.nz * 0.55,
              endX: win.landX,
              endY: win.landY,
              endZ: win.landZ,
              startYaw: this.yaw,
              endYaw: basis.wallFacingYaw,
              anchorId: activeAnchor.id,
              windowId: win.box.id,
              windowIntact: win.intact,
              impactFired: false,
            };
            this.jumpBufferUntil = 0;
            this.rappelWallSprinting = false;
            soundEngine.playRappel(false);
          }
        } else {
          this.rappelling = false;
          this.rappelAnchorId = null;
          this.rappelInverted = false;
          this.rappelWallSprinting = false;
          this.rappelAlignedWindow = null;
          this.rappelGadgetDeployStartAt = 0;
          this.rappelGadgetDeployUntil = 0;
          this.rappelWallSprintRoll = THREE.MathUtils.damp(this.rappelWallSprintRoll, 0, 12, dt);

          // Check Siege HOLD [SPACE] TO RAPPEL candidate on climbable exterior walls / roof drop-in edges
          this.rappelCandidate =
            !isRange && !isDowned && !slowed && !this.activeTraversal
              ? findRappelCandidate(
                  this.px,
                  this.py,
                  this.pz,
                  this.yaw,
                  mapDef.rappels,
                  mapDef.buildingBounds
                )
              : null;

          const spaceHeldNow = this.keys.has('Space');
          if (
            this.rappelCandidate &&
            spaceHeldNow &&
            now >= this.rappelCancelRecoveryUntil &&
            !this.traversalCandidate
          ) {
            if (this.rappelAttachElapsedMs === 0) {
              this.rappelAttachAnchorId = this.rappelCandidate.anchor.id;
              this.rappelLatchPlayed = false;
              soundEngine.playRappelLaunch();
            }
            this.rappelAttachElapsedMs += dt * 1000;
            this.jumpBufferUntil = 0;
            if (!this.rappelLatchPlayed && this.rappelAttachElapsedMs >= RAPPEL_ATTACH_CHANNEL_MS * 0.65) {
              this.rappelLatchPlayed = true;
              soundEngine.playRappelLatch();
            }
            if (this.rappelAttachElapsedMs >= RAPPEL_ATTACH_CHANNEL_MS) {
              const cand = this.rappelCandidate;
              this.rappelling = true;
              this.rappelAnchorId = cand.anchor.id;
              this.rappelInverted = false;
              this.rappelInvertBlend = 0;
              this.rappelInvertFrom = 0;
              this.rappelInvertTo = 0;
              this.rappelAttachElapsedMs = 0;
              this.rappelAttachAnchorId = null;
              this.crouching = false;
              this.prone = false;
              this.px = cand.attachX;
              this.py = cand.attachY;
              this.pz = cand.attachZ;
              this.vx = 0;
              this.vy = 0;
              this.vz = 0;
              this.grounded = false;
              const clampedLook = clampRappelLook(this.yaw, this.pitch, cand.anchor);
              this.yaw = clampedLook.yaw;
              this.pitch = clampedLook.pitch;
              soundEngine.playRappel(true);
            }
          } else if (this.rappelAttachElapsedMs > 0) {
            // Early release: 0.25s clean cancel recovery with ZERO upward boost (Phase 0 anti-exploit)
            const cancel = resolveRappelAttachCancel(now, this.vy);
            this.rappelCancelRecoveryUntil = cancel.recoveryUntil;
            this.vy = cancel.clampedVy;
            this.rappelAttachElapsedMs = 0;
            this.rappelAttachAnchorId = null;
            this.rappelLatchPlayed = false;
            this.jumpBufferUntil = 0;
          }

          // Live context-sensitive Siege Vault / Window Vault / Ledge Mantle check
          this.traversalCandidate =
            !isRange && !isDowned && !slowed
              ? detectTraversalCandidate(
                  this.px,
                  this.py,
                  this.pz,
                  this.yaw,
                  activeBoxes,
                  this.brokenIds,
                  mapDef.ramps,
                  this.grounded
                )
              : null;

          const activeOpId = isRange ? this.rangeOperatorId : me?.operatorId ?? this.lastOperatorId;
          const opDef = OPERATORS[activeOpId];
          const opSpeedMult =
            this.latestSnapshot?.mode === 'tactical' && opDef
              ? (sprinting ? getSpeedTierMoveSpeed(opDef.speedRating).sprint / (BASE_MOVE_SPEED * SPRINT_MULTIPLIER) : getSpeedTierMoveSpeed(opDef.speedRating).walk / BASE_MOVE_SPEED)
              : opDef?.speedMultiplier ?? 1;
          const stanceMult = this.prone
            ? PRONE_SPEED_MULTIPLIER
            : this.crouching
              ? CROUCH_SPEED_MULTIPLIER
              : 1;
          const slowMult = slowed ? 0.55 : 1;
          const shieldMult =
            me && me.operatorId === 'bulwark' && me.shieldActiveUntil > nowEpoch ? 0.74 : 1;
          const adsSpeedMult = 1 - this.adsBlend * (1 - ADS_SPEED_MULTIPLIER);
          const walkSpeedMult = slowWalking ? SLOW_WALK_MULTIPLIER : 1;

          const speed = isDowned
            ? 1.15
            : BASE_MOVE_SPEED *
              opSpeedMult *
              stanceMult *
              slowMult *
              shieldMult *
              adsSpeedMult *
              walkSpeedMult *
              (sprinting && moveFwd > 0.25 ? SPRINT_MULTIPLIER : 1);

          const fwdX = -Math.sin(this.yaw);
          const fwdZ = -Math.cos(this.yaw);
          const rightX = Math.cos(this.yaw);
          const rightZ = -Math.sin(this.yaw);

          const wishX = fwdX * moveFwd + rightX * moveRight;
          const wishZ = fwdZ * moveFwd + rightZ * moveRight;
          const wishLen = Math.hypot(wishX, wishZ);
          const analogMag = Math.min(1, Math.hypot(moveFwd, moveRight));

          // Deliberate weighted R6 Siege operator acceleration & crisp stopping inertia
          if (wishLen > 0.01) {
            const targetVx = (wishX / wishLen) * speed * analogMag;
            const targetVz = (wishZ / wishLen) * speed * analogMag;
            const accel = this.grounded ? 11.5 : 5.5;
            this.vx = THREE.MathUtils.damp(this.vx, targetVx, accel, dt);
            this.vz = THREE.MathUtils.damp(this.vz, targetVz, accel, dt);
          } else {
            const decel = this.grounded ? 14.5 : 4.0;
            this.vx = THREE.MathUtils.damp(this.vx, 0, decel, dt);
            this.vz = THREE.MathUtils.damp(this.vz, 0, decel, dt);
          }

          if (this.grounded) {
            this.coyoteUntil = now + 100;
          }

          // Refined Space Action: Priority 1 = Cover/Window Vault or Ledge Mantle (works from ground OR mid-air catch!)
          if (!isDowned && !slowed && now < this.jumpBufferUntil) {
            if (this.traversalCandidate) {
              this.prone = false;
              this.crouching = false;
              this.activeTraversal = {
                ...this.traversalCandidate,
                startedAt: now,
              };
              this.traversalCandidate = null;
              this.jumpBufferUntil = 0;
              this.coyoteUntil = 0;
              this.vy = 0;
              soundEngine.playVault(this.activeTraversal.action === 'mantle');
            } else if (now < this.coyoteUntil) {
              if (this.prone) {
                this.prone = false;
                this.jumpBufferUntil = 0;
                soundEngine.playStanceShift(false);
              } else {
                this.crouching = false;
                const jumpVel =
                  this.latestSnapshot?.mode === 'tactical' ? TACTICAL_JUMP_VELOCITY : CLASSIC_JUMP_VELOCITY;
                this.vy = jumpVel;
                this.grounded = false;
                this.coyoteUntil = 0;
                this.jumpBufferUntil = 0;
                soundEngine.playJump();
              }
            }
          }

          const prevVy = this.vy;
          const wasGrounded = this.grounded;
          this.vy -= GRAVITY * dt;
          const nextX = this.px + this.vx * dt;
          const nextZ = this.pz + this.vz * dt;

          let clampedX = nextX;
          let clampedZ = nextZ;
          if (isRange) {
            clampedX = Math.max(-5.1, Math.min(5.1, nextX));
            clampedZ = Math.max(-1.32, Math.min(3.4, nextZ));
          } else {
            const stanceH = getHitboxHeightForStance(this.crouching, this.prone);
            const resolved = resolveHorizontalCollision(
              nextX,
              this.py,
              nextZ,
              undefined,
              mapDef.boxes,
              this.brokenIds,
              stanceH,
              this.destructibleHoles
            );
            clampedX = resolved.x;
            clampedZ = resolved.z;
            if (
              this.latestSnapshot?.mode === 'tactical' &&
              this.latestSnapshot?.tactical?.roundPhase === 'prep' &&
              me
            ) {
              const staged = clampToPrepStagingPosition(
                clampedX,
                clampedZ,
                me.team,
                this.latestSnapshot.tactical.attackingTeam,
                mapDef
              );
              clampedX = staged.x;
              clampedZ = staged.z;
            }
          }

          const movedDist = Math.hypot(clampedX - this.px, clampedZ - this.pz);
          this.px = clampedX;
          this.pz = clampedZ;

          this.py += this.vy * dt;
          const floorY = isRange
            ? 0
            : groundHeightAt(this.px, this.pz, this.py, mapDef.boxes, mapDef.ramps, this.brokenIds);
          if (this.py <= floorY) {
            if (!wasGrounded && prevVy < -3.5) {
              this.landingDip = Math.min(0.14, Math.abs(prevVy) * 0.011);
              soundEngine.playLand(Math.min(1.25, Math.abs(prevVy) / 9.5));
            }
            this.py = floorY;
            this.vy = 0;
            this.grounded = true;
          } else {
            this.grounded = false;
          }

          const isCloaked = Boolean(me && me.cloakUntil > nowEpoch);
          if (
            !this.crouching &&
            !this.prone &&
            !slowWalking &&
            !isCloaked &&
            this.grounded &&
            movedDist > 0.005
          ) {
            this.localWalkDist += movedDist;
            if (this.localWalkDist - this.lastFootstepDist > 2.25) {
              this.lastFootstepDist = this.localWalkDist;
              const surface = resolveSurfaceMaterial(
                this.currentMapId,
                this.px,
                this.py,
                this.pz,
                mapDef.boxes,
                this.brokenIds,
                mapDef.buildingBounds
              );
              soundEngine.playFootstep(sprinting && moveFwd > 0.25, undefined, surface);
            }
          }
        }

        // Smooth strafe camera tilt (subtler during ADS)
        this.strafeRoll = THREE.MathUtils.damp(
          this.strafeRoll,
          moveRight * -0.02 * (1 - this.adsBlend * 0.6),
          12,
          dt
        );

        // Continuous fire if holding mouse button or touch Fire button (disabled when downed)
        if (!isDowned && (this.mouseDown || this.touchFiring)) {
          this.tryFireWeapon();
        }

        // Dynamic Tactical FOV: saved user FOV + attachment sight zoom multiplier + sprint widen
        const baseFov = sprinting && moveFwd > 0.25 ? Math.min(95, this.userSettings.fov + 5) : this.userSettings.fov;
        const sightFovMult =
          this.phase === 'range'
            ? SIGHT_SPECS[this.rangeAttachments.sight].fovMult
            : this.latestSnapshot?.mode === 'tactical'
              ? SIGHT_SPECS[meAttachments.sight].fovMult
              : this.currentWeapon === 'rail'
                ? 0.56
                : this.currentWeapon === 'scatter'
                  ? 0.78
                  : 0.7;
        const adsTargetFov = Math.max(34, baseFov * sightFovMult);
        const targetFov =
          baseFov + (adsTargetFov - baseFov) * this.adsBlend + this.hitFovKick;
        if (Math.abs(this.camera.fov - targetFov) > 0.08) {
          this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 14, dt);
          this.camera.updateProjectionMatrix();
        }

        // Louder prone-crawl scrape cue when moving while prone
        if (this.prone && !isDowned && Math.hypot(this.vx, this.vz) > 0.25 && now - this.lastProneCrawlAudioAt > 480) {
          this.lastProneCrawlAudioAt = now;
          soundEngine.playProneCrawl();
        }
        // DBNO 1 Hz heartbeat pulse while downed
        if (isDowned && now - this.lastHeartbeatAt > 1000) {
          this.lastHeartbeatAt = now;
          soundEngine.playHeartbeat();
        }
      }

      // 20Hz state sync to WebSocket server (only when in combat match)
      if (!isRange && now - this.lastSyncAt > 50) {
        this.lastSyncAt = now;
        this.callbacks.onStateSync({
          x: this.px,
          y: this.py,
          z: this.pz,
          yaw: this.yaw,
          pitch: this.pitch,
          vx: this.vx,
          vz: this.vz,
          weapon: this.currentWeapon,
          crouching: this.crouching,
          prone: this.prone,
          lean: Number(this.leanAmount.toFixed(3)),
          rappelling: this.rappelling,
          rappelAnchorId: this.rappelAnchorId,
          rappelInverted: this.rappelInverted,
          sprinting: this.wasSprintingLocal,
          slowWalk: this.keys.has('AltLeft') || this.keys.has('AltRight'),
          stanching: isDowned && this.interactDown,
        });
      }
    }

    const stepDt = Math.max(0.001, dt || 0.016);
    if (isDead || isRoundEnd) {
      this.adsBlend = THREE.MathUtils.damp(this.adsBlend, 0, 14, stepDt);
    }
    this.recoilPitchOffset = THREE.MathUtils.damp(this.recoilPitchOffset, 0, 10.5, stepDt);
    this.recoilYawOffset = THREE.MathUtils.damp(this.recoilYawOffset, 0, 11.5, stepDt);
    const activeTargetLean = isDead || isDowned || isRoundEnd || this.rappelling || this.activeTraversal ? 0 : this.targetLean;
    const leanSpamPenaltyMs = computeLeanSpamPenaltyMs(this.leanSwitchTimes, now);
    const leanDampRate = Math.max(5.5, 16 / (1 + leanSpamPenaltyMs / 160));
    this.leanAmount = THREE.MathUtils.damp(this.leanAmount, activeTargetLean, leanDampRate, stepDt);
    if (Math.abs(this.leanAmount) < 0.001 && activeTargetLean === 0) {
      this.leanAmount = 0;
    }
    if (this.rappelInvertStartAt > 0) {
      const invT = Math.max(0, Math.min(1, (now - this.rappelInvertStartAt) / RAPPEL_INVERT_TRANSITION_MS));
      const invS = smoothstep01(invT);
      this.rappelInvertBlend =
        this.rappelInvertFrom + (this.rappelInvertTo - this.rappelInvertFrom) * invS;
      if (invT >= 1) {
        this.rappelInvertStartAt = 0;
      }
    } else if (!this.rappelling) {
      this.rappelInvertBlend = THREE.MathUtils.damp(this.rappelInvertBlend, 0, 12, stepDt);
    }

    // Update 1P local taut 3D rappel rope (visible upper-right in peripheral 1P view)
    const ropeAnchorId =
      this.activeRappelTransition?.anchorId ??
      this.rappelAnchorId ??
      (this.rappelAttachElapsedMs > 180 ? this.rappelAttachAnchorId : null);
    if (
      !isDead &&
      !isRange &&
      this.obsCamMode === 'none' &&
      ropeAnchorId &&
      (this.rappelling || this.activeRappelTransition || this.rappelAttachElapsedMs > 180)
    ) {
      const rAnchor = mapDef.rappels.find((r) => r.id === ropeAnchorId);
      if (rAnchor) {
        const rBasis = getRappelWallBasis(rAnchor);
        const rSpan = getRappelFacadeSpan(rAnchor, mapDef.buildingBounds);
        const rawLat =
          (this.px - rAnchor.x) * rBasis.rightX +
          (this.pz - rAnchor.z) * rBasis.rightZ;
        const rLat = Math.max(rSpan.minOffset, Math.min(rSpan.maxOffset, rawLat));
        const ropeTopX = rAnchor.topX + rBasis.rightX * rLat;
        const ropeTopZ = rAnchor.topZ + rBasis.rightZ * rLat;
        const rightCamX = Math.cos(this.yaw);
        const rightCamZ = -Math.sin(this.yaw);
        const sideOff = 0.22 * Math.cos(this.rappelInvertBlend * Math.PI);
        this.localRappelRope.setVisible(true);
        this.localRappelRope.update(
          this.px + rightCamX * sideOff,
          this.py + this.smoothEyeHeight - 0.18 - this.rappelInvertBlend * 0.18,
          this.pz + rightCamZ * sideOff,
          ropeTopX,
          rAnchor.topY + 0.04,
          ropeTopZ
        );
      } else {
        this.localRappelRope.setVisible(false);
      }
    } else {
      this.localRappelRope.setVisible(false);
    }

    const targetEyeH = getEyeHeightForStance(this.crouching, this.prone);
    this.smoothEyeHeight = THREE.MathUtils.damp(
      this.smoothEyeHeight,
      targetEyeH,
      16,
      stepDt
    );

    // Camera positioning: either Recon Drone / CCTV feed, or First-Person Operator eyes
    const shake = sampleCameraShake(this.trauma, now * 0.001, this.shakePhase);
    this.hudShakeX = shake.hudX;
    this.hudShakeY = shake.hudY;
    this.hudShakeRot = shake.hudRotDeg;

    const replayPose = this.activeReplay ? sampleClipPose(this.activeReplay, now) : null;
    const livingTeammates =
      isDead && this.latestSnapshot?.mode === 'tactical' && me
        ? this.latestSnapshot.players.filter(
            (p) => p.team === me.team && p.id !== me.id && !p.eliminated && p.deadUntil <= nowEpoch
          )
        : [];
    const spectatedAlly =
      livingTeammates.length > 0 && this.obsCamMode === 'none' && !replayPose
        ? livingTeammates[this.spectateIndex % livingTeammates.length]
        : null;

    if (replayPose) {
      this.camera.position.set(replayPose.x, replayPose.y, replayPose.z);
      _euler.set(replayPose.pitch, replayPose.yaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(_euler);
    } else if (spectatedAlly) {
      const allyEye = getEyeHeightForStance(spectatedAlly.crouching, spectatedAlly.prone);
      this.camera.position.set(spectatedAlly.x, spectatedAlly.y + allyEye, spectatedAlly.z);
      _euler.set(spectatedAlly.pitch, spectatedAlly.yaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(_euler);
    } else if (this.obsCamMode === 'drone') {
      if (Math.abs(this.camera.fov - 86) > 0.2) {
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 86, 14, stepDt);
        this.camera.updateProjectionMatrix();
      }
      this.camera.position.set(this.droneX, this.droneY + 0.32, this.droneZ);
      _euler.set(this.dronePitch, this.droneYaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(_euler);
    } else if (this.obsCamMode === 'cctv') {
      const cams = getMapSecurityCameras(this.currentMapId);
      const spec = cams[this.obsCamIndex % Math.max(1, cams.length)];
      if (spec) {
        if (Math.abs(this.camera.fov - 90) > 0.2) {
          this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 90, 14, stepDt);
          this.camera.updateProjectionMatrix();
        }
        this.camera.position.set(spec.x, spec.y, spec.z);
        _euler.set(
          spec.basePitch + this.obsCamPitchOffset,
          spec.baseYaw + this.obsCamYawOffset,
          0,
          'YXZ'
        );
        this.camera.quaternion.setFromEuler(_euler);
      }
    } else {
      const leanOff = computeLeanCameraOffset(
        this.px,
        this.py,
        this.pz,
        this.yaw,
        isDead ? 0 : this.leanAmount,
        this.smoothEyeHeight,
        activeBoxes,
        this.brokenIds
      );
      const bob =
        this.grounded && !this.crouching && !this.prone && !this.activeTraversal
          ? Math.sin(this.localWalkDist * 2.4) * 0.042 * (1 - this.adsBlend * 0.78)
          : 0;

      this.camera.position.set(
        this.px + leanOff.x,
        this.py +
          (isDead
            ? 0.45
            : this.smoothEyeHeight -
              this.rappelInvertBlend * 0.24 +
              leanOff.y +
              bob -
              this.landingDip +
              this.traversalCamDip -
              this.rappelCamDip),
        this.pz + leanOff.z
      );
      _euler.set(
        this.pitch +
          this.recoilPitchOffset +
          shake.pitchOffset -
          this.landingDip * 0.18 +
          this.traversalCamPitch +
          this.rappelCamPitch,
        this.yaw + this.recoilYawOffset + shake.yawOffset,
        (isDead
          ? 0.35
          : this.strafeRoll +
            this.rappelWallSprintRoll +
            this.leanAmount * -LEAN_MAX_ROLL_RAD +
            this.traversalCamRoll +
            this.rappelCamRoll +
            this.rappelInvertBlend * Math.PI) + shake.rollOffset,
        'YXZ'
      );
      this.camera.quaternion.setFromEuler(_euler);
    }

    if (this.blaster) {
      this.blaster.root.visible =
        !isDead &&
        !isDowned &&
        this.obsCamMode === 'none' &&
        (this.phase === 'playing' || this.phase === 'range');
      const spec = WEAPONS[this.currentWeapon];
      const isReloading = isRange
        ? now < this.rangeReloadUntil
        : Boolean(me && me.reloadingUntil > nowEpoch);
      let reloadPhase = 0;
      if (isReloading) {
        if (isRange) {
          const total = Math.max(200, this.rangeReloadUntil - this.rangeReloadStartAt);
          reloadPhase = Math.max(0.01, Math.min(1, (now - this.rangeReloadStartAt) / total));
        } else if (me) {
          const rem = Math.max(0, me.reloadingUntil - nowEpoch);
          reloadPhase = Math.max(0.01, Math.min(1, 1 - rem / Math.max(200, spec.reloadMs)));
        }
      }
      this.reloadAnim = THREE.MathUtils.damp(this.reloadAnim, isReloading ? 1 : 0, 14, stepDt);

      const horizSpeed = Math.hypot(this.vx, this.vz);
      const isSprintingNow =
        !isDead &&
        !this.crouching &&
        !this.prone &&
        !this.activeTraversal &&
        (this.rappelWallSprinting ||
          (!this.rappelling &&
            horizSpeed > BASE_MOVE_SPEED * 1.12 &&
            (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint)));
      this.sprintBlend = THREE.MathUtils.damp(this.sprintBlend, isSprintingNow ? 1 : 0, 11, stepDt);
      this.rappelBlend = THREE.MathUtils.damp(
        this.rappelBlend,
        this.rappelling && this.adsBlend < 0.35 ? 1 : 0,
        10,
        stepDt
      );
      this.moveSpeedBlend = THREE.MathUtils.damp(
        this.moveSpeedBlend,
        this.grounded ? Math.min(1, horizSpeed / BASE_MOVE_SPEED) : 0,
        12,
        stepDt
      );

      const vm = computeViewmodelTransform({
        walkDist: this.localWalkDist,
        recoil: this.weaponRecoil,
        reloadProgress: this.reloadAnim,
        reloadPhase,
        swapProgress: this.weaponSwapProgress,
        lookSwayX: this.lookSwayX,
        lookSwayY: this.lookSwayY,
        landingDip: this.landingDip,
        lean: isDead ? 0 : this.leanAmount,
        crouching: this.crouching,
        prone: this.prone,
        timeSec: now * 0.001,
        sprintFactor: this.sprintBlend,
        moveSpeedFactor: this.moveSpeedBlend,
        gadgetKick: this.gadgetKick,
        rappelFactor: this.rappelBlend,
        adsFactor: this.adsBlend,
        weapon: this.currentWeapon,
      });

      // Layer Siege traversal weapon tuck, utility channel holster & crisp CQB rifle-butt melee lunge swipe!
      const localChannel = this.latestSnapshot?.tactical?.channelState;
      const isChannelingUtility = Boolean(
        (localChannel &&
          localChannel.playerId === this.localPlayerId &&
          (localChannel.action === 'reinforce' || localChannel.action === 'barricade')) ||
          this.rappelGadgetDeployUntil > now ||
          this.rappelAttachElapsedMs > 0
      );
      this.channelHolsterBlend = THREE.MathUtils.damp(
        this.channelHolsterBlend,
        isChannelingUtility ? 1 : 0,
        10,
        stepDt
      );
      const meleeSwing = Math.sin(this.meleeAnim * Math.PI);
      const totalWeaponTuck = Math.max(this.traversalWeaponTuck, this.rappelWeaponTuck);
      const tuckX = -totalWeaponTuck * 0.045;
      const tuckY = -totalWeaponTuck * 0.22 - this.channelHolsterBlend * 0.28;
      const tuckRotX = -totalWeaponTuck * 0.52 - this.channelHolsterBlend * 0.65;
      const tuckRotY = totalWeaponTuck * 0.24;
      const tuckRotZ = totalWeaponTuck * 0.18;
      this.blaster.root.position.set(
        vm.x + tuckX - meleeSwing * 0.16,
        vm.y + tuckY + meleeSwing * 0.04,
        vm.z - meleeSwing * 0.22
      );
      this.blaster.root.rotation.set(
        vm.rotX + tuckRotX + meleeSwing * 0.22,
        vm.rotY + tuckRotY + meleeSwing * 0.72,
        vm.rotZ + tuckRotZ + meleeSwing * 0.46
      );
      this.blaster.boltSlide.position.z = vm.boltOffsetZ;
      this.blaster.magazineCore.position.y = -0.075 + vm.magOffsetY;
      this.blaster.magazineCore.rotation.x = vm.magRotX;
      const ventIntensity = 0.35 + vm.ventGlow * 2.2;
      for (const vmMat of this.blaster.ventMaterials) {
        vmMat.emissiveIntensity = ventIntensity;
      }
      for (const m of this.blaster.coreMaterials) {
        m.emissiveIntensity = vm.coreIntensity;
      }

      if (this.blasterMuzzleFlash > 0.04) {
        this.blaster.muzzleFlash.visible = true;
        this.blaster.muzzleFlashMat.opacity = this.blasterMuzzleFlash;
        const flashScale =
          (this.currentWeapon === 'rail' ? 1.45 : this.currentWeapon === 'scatter' ? 1.25 : 0.9) *
          (0.65 + this.blasterMuzzleFlash * 0.65);
        this.blaster.muzzleFlash.scale.setScalar(flashScale);
      } else {
        this.blaster.muzzleFlash.visible = false;
      }
    }
  }

  private computeNearPrompt(me: PlayerState | undefined, nowEpoch: number): string | null {
    if (!me || me.eliminated || me.downed || me.deadUntil > nowEpoch) return null;
    if (!this.latestSnapshot || this.obsCamMode !== 'none') return null;

    const mapDef = getMapDefinition(this.currentMapId);

    if (this.rappelling) {
      return null;
    }

    // Priority 1: Revive nearby downed teammate
    if (this.latestSnapshot.mode === 'tactical') {
      const downedAlly = this.latestSnapshot.players.find(
        (p) =>
          p.id !== me.id &&
          p.team === me.team &&
          p.downed &&
          !p.eliminated &&
          p.deadUntil <= nowEpoch &&
          Math.hypot(p.x - this.px, p.z - this.pz) <= 2.6 &&
          Math.abs(p.y - this.py) <= 1.4
      );
      if (downedAlly) {
        return `Hold [F] Revive ${downedAlly.name}`;
      }
    }

    // Priority 2: Friendly Ballistic Vest Crate
    if (!me.vestArmor) {
      const crate = this.latestSnapshot.gadgets.find(
        (g) =>
          g.kind === 'vest_crate' &&
          g.team === me.team &&
          g.chargesLeft > 0 &&
          Math.hypot(g.x - this.px, g.z - this.pz) <= g.radius + 0.5 &&
          Math.abs(g.y - this.py) <= 1.6
      );
      if (crate) return '[F] Take Ballistic Vest';
    }

    // Priority 3: Plant / Defuse / Defender Reinforce Steel Wall / Re-Barricade Window
    if (this.latestSnapshot.mode === 'tactical' && this.latestSnapshot.tactical) {
      const tac = this.latestSnapshot.tactical;
      if (tac.roundPhase === 'action') {
        if (tac.droppedDefuserPos && !tac.plantedSiteId && me.team === tac.attackingTeam) {
          const dDrop = Math.hypot(
            this.px - tac.droppedDefuserPos[0],
            this.pz - tac.droppedDefuserPos[2]
          );
          if (dDrop <= 2.3 && Math.abs(this.py - tac.droppedDefuserPos[1]) <= 1.6) {
            return '[F] Pick Up Defuser';
          }
        }
        if (!tac.plantedSiteId && me.team === tac.attackingTeam) {
          const activeSites = tac.activeSites.length > 0 ? tac.activeSites : mapDef.objectiveSites;
          const site = findObjectiveSiteAt(this.px, this.py, this.pz, activeSites);
          if (site) {
            if (me.jammedUntil > nowEpoch) return 'JAMMED — Clear Disruptor Node';
            if (tac.defuserCarrierId === me.id) {
              return `Hold [F] Plant Defuser (${site.label})`;
            }
            return tac.droppedDefuserPos
              ? 'Retrieve Dropped Defuser to Plant'
              : 'Defuser Held by Teammate';
          }
        } else if (tac.plantedSiteId && tac.plantPos && me.team === tac.defendingTeam) {
          const d = Math.hypot(this.px - tac.plantPos[0], this.pz - tac.plantPos[2]);
          if (d <= 3.8 && Math.abs(this.py - tac.plantPos[1]) <= 1.8) {
            return 'Hold [F] Defuse Bomb';
          }
        }
      }

      if ((tac.roundPhase === 'prep' || tac.roundPhase === 'action') && me.team === tac.defendingTeam) {
        const poolCount = tac.defenderReinforcementPool ?? me.reinforcements;
        if (poolCount > 0) {
          for (const box of mapDef.boxes) {
            if (box.kind !== 'soft_wall' && box.kind !== 'hatch') continue;
            if (this.brokenIds.has(box.id) || this.reinforcedIds.has(box.id)) continue;
            if (box.kind === 'hatch') {
              if (Math.abs(this.py - box.maxY) > 1.2) continue;
            } else {
              if (this.py + 1.6 < box.minY || this.py > box.maxY + 0.5) continue;
            }
            const cx = Math.max(box.minX, Math.min(this.px, box.maxX));
            const cz = Math.max(box.minZ, Math.min(this.pz, box.maxZ));
            if (Math.hypot(this.px - cx, this.pz - cz) < 2.35) {
              return box.kind === 'hatch'
                ? `Hold [F] Reinforce Steel Hatch (Pool: ${poolCount}/10)`
                : `Hold [F] Reinforce Steel Wall (Pool: ${poolCount}/10)`;
            }
          }
        }
        for (const box of mapDef.boxes) {
          if ((box.kind !== 'glass' && box.kind !== 'barricade') || !this.brokenIds.has(box.id)) continue;
          if (this.py + 1.8 < box.minY - 1.2 || this.py > box.maxY + 0.5) continue;
          const cx = Math.max(box.minX, Math.min(this.px, box.maxX));
          const cz = Math.max(box.minZ, Math.min(this.pz, box.maxZ));
          if (Math.hypot(this.px - cx, this.pz - cz) < 2.3) {
            return box.kind === 'barricade' ? 'Hold [F] Barricade Doorway' : 'Hold [F] Barricade Window';
          }
        }
        const ownGadget = this.latestSnapshot.gadgets.find(
          (g) =>
            g.ownerId === me.id &&
            isDefenderPickupableGadget(g.kind) &&
            Math.hypot(g.x - this.px, g.z - this.pz) <= 2.4 &&
            Math.abs(g.y - this.py) <= 1.8
        );
        if (ownGadget) {
          return '[F] Pick Up Unused Gadget';
        }
      }
    }

    return null;
  }

  private applyMapAtmosphere(mapId: MapId, isRangeScene: boolean): void {
    const cfg = isRangeScene ? RANGE_ATMOSPHERE : MAP_THEMES[mapId];
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.setHex(cfg.skyHex);
    } else {
      this.scene.background = new THREE.Color(cfg.skyHex);
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setHex(cfg.fogHex);
      this.scene.fog.density = cfg.fogDensity;
    } else {
      this.scene.fog = new THREE.FogExp2(cfg.fogHex, cfg.fogDensity);
    }
    this.scene.environmentIntensity = cfg.environmentIntensity;
    this.renderer.toneMappingExposure = cfg.exposure;

    this.hemiLight.color.setHex(cfg.hemiSkyHex);
    this.hemiLight.groundColor.setHex(cfg.hemiGroundHex);
    this.hemiLight.intensity = cfg.hemiIntensity;

    this.keyLight.color.setHex(cfg.sunHex);
    this.keyLight.intensity = cfg.sunIntensity;
    this.keyLight.position.set(cfg.sunPos[0], cfg.sunPos[1], cfg.sunPos[2]);

    this.centerLight.color.setHex(cfg.interiorLightHex);
    this.centerLight.intensity = cfg.interiorLightIntensity;
  }

  private pushHudFrame(): void {
    const isRange = this.phase === 'range';
    const me =
      !isRange && this.localPlayerId ? this.snapshotPlayerMap.get(this.localPlayerId) : undefined;
    const nowEpoch = Date.now();
    const spec = WEAPONS[this.currentWeapon];
    const opSpec = OPERATORS[isRange ? this.rangeOperatorId : me?.operatorId ?? this.lastOperatorId];
    const deadUntil = me?.deadUntil ?? 0;
    const eliminated = !isRange && Boolean(me?.eliminated);
    const alive = isRange || (!eliminated && deadUntil <= nowEpoch);
    const mapDef = getMapDefinition(this.currentMapId);
    const callout = isRange
      ? { floor: '1F' as const, room: 'FIRING RANGE' }
      : resolveRoomCallout(mapDef, this.px, this.py, this.pz);
    const compass = formatCompassHeading(this.obsCamMode === 'drone' ? this.droneYaw : this.yaw);
    const cams = getMapSecurityCameras(this.currentMapId);
    const activeCamSpec = cams[this.obsCamIndex % Math.max(1, cams.length)];
    const obsCamLabel =
      this.obsCamMode === 'drone'
        ? `RECON DRONE · ${resolveRoomCallout(mapDef, this.droneX, this.droneY, this.droneZ).room}`
        : this.obsCamMode === 'cctv'
          ? activeCamSpec?.label ?? 'SECURITY CAM'
          : null;
    const scanRemMs = Math.max(0, 2500 - (performance.now() - this.lastCamScanAt));

    const myDrone =
      this.latestSnapshot?.tactical?.drones?.find(
        (d) => !d.destroyed && d.ownerId === this.localPlayerId
      ) ??
      this.latestSnapshot?.tactical?.drones?.find(
        (d) => !d.destroyed && d.team === (me?.team ?? 'cobalt')
      );
    const liveCams = this.latestSnapshot?.tactical?.cameras ?? [];
    const activeLiveCam =
      this.obsCamMode === 'cctv' && liveCams.length > 0
        ? liveCams[this.obsCamIndex % liveCams.length]
        : undefined;
    const obsCamKind: 'none' | 'drone' | 'fixed_cam' | 'placeable_cam' =
      this.obsCamMode === 'drone'
        ? 'drone'
        : this.obsCamMode === 'cctv'
          ? activeLiveCam?.kind === 'placeable'
            ? 'placeable_cam'
            : 'fixed_cam'
          : 'none';
    const droneJumpCooldownFrac = myDrone
      ? Math.min(1, Math.max(0, (nowEpoch - myDrone.lastJumpAt) / Math.max(100, myDrone.jumpCooldownMs)))
      : 1;

    this.callbacks.onHudUpdate({
      mapId: this.currentMapId,
      hp: isRange ? opSpec.maxHp : me?.hp ?? 100,
      maxHp: isRange ? opSpec.maxHp : me?.maxHp ?? 100,
      shield: isRange ? opSpec.baseShield : me?.shield ?? 50,
      maxShield: isRange ? opSpec.baseShield : me?.maxShield ?? 50,
      energy: isRange ? this.rangeEnergy : me?.energy ?? spec.maxEnergy,
      maxEnergy: spec.maxEnergy,
      reloading: isRange ? performance.now() < this.rangeReloadUntil : me ? me.reloadingUntil > nowEpoch : false,
      overcharged: isRange ? false : me ? me.overchargeUntil > nowEpoch : false,
      weapon: this.currentWeapon,
      hitmarkerAlpha: this.hitmarkerAlpha,
      hitmarkerLethal: this.hitmarkerLethal,
      hitmarkerSeq: this.hitmarkerSeq,
      hitmarkerKind: this.hitmarkerKind,
      hitmarkerIntensity: this.hitmarkerIntensity,
      hitmarkerStreak: this.hitmarkerStreak,
      hitPulseAlpha: this.hitPulseAlpha,
      shakeX: this.hudShakeX,
      shakeY: this.hudShakeY,
      shakeRot: this.hudShakeRot,
      damageFlashAlpha: this.damageFlashAlpha,
      damagePulseSeq: this.damagePulseSeq,
      damageArcAlpha: Number(this.damageArcAlpha.toFixed(3)),
      damageArcAngleDeg: Math.round(this.damageArcAngleDeg),
      ...(() => {
        if (!eliminated || this.obsCamMode !== 'none' || this.activeReplay || !me || !this.latestSnapshot) {
          return {
            spectatingName: null,
            spectatingOperatorId: null,
            spectatingHp: 0,
            spectatingMaxHp: 100,
            spectatingWeapon: null,
          };
        }
        const mates = this.latestSnapshot.players.filter(
          (p) => p.team === me.team && p.id !== me.id && !p.eliminated && p.deadUntil <= nowEpoch
        );
        const mate = mates.length > 0 ? mates[this.spectateIndex % mates.length] : null;
        return {
          spectatingName: mate ? mate.name : null,
          spectatingOperatorId: mate ? mate.operatorId : null,
          spectatingHp: mate ? mate.hp : 0,
          spectatingMaxHp: mate ? mate.maxHp : 100,
          spectatingWeapon: mate ? mate.weapon : null,
        };
      })(),
      replayOverlay: this.activeReplay
        ? {
            kind: this.activeReplay.kind,
            killerName: this.activeReplay.killerName,
            victimName: this.activeReplay.victimName,
            weapon: this.activeReplay.weapon,
            headshot: this.activeReplay.headshot,
            remainingSec: Math.max(
              0,
              Math.ceil((this.activeReplay.startedAt + this.activeReplay.durationMs - performance.now()) / 1000)
            ),
          }
        : null,
      alive,
      eliminated,
      respawnSec: alive || eliminated ? 0 : Math.ceil((deadUntil - nowEpoch) / 1000),
      localX: this.px,
      localZ: this.pz,
      localYaw: this.yaw,
      kills: me?.kills ?? 0,
      deaths: me?.deaths ?? 0,
      score: me?.score ?? 0,
      team: me?.team ?? 'cobalt',
      operatorId: isRange ? this.rangeOperatorId : me?.operatorId ?? this.lastOperatorId,
      gadgetCharges: isRange ? opSpec.maxCharges : me?.gadgetCharges ?? 0,
      maxGadgetCharges: isRange ? opSpec.maxCharges : me?.maxGadgetCharges ?? 2,
      gadgetCooldownSec:
        !isRange && me && me.gadgetCooldownUntil > nowEpoch
          ? Math.max(0, Number(((me.gadgetCooldownUntil - nowEpoch) / 1000).toFixed(1)))
          : 0,
      breachCharges: isRange ? 2 : me?.breachCharges ?? 2,
      maxBreachCharges: me?.maxBreachCharges ?? 2,
      breachCooldownSec:
        !isRange && me && me.breachCooldownUntil > nowEpoch
          ? Math.max(0, Number(((me.breachCooldownUntil - nowEpoch) / 1000).toFixed(1)))
          : 0,
      crouching: this.crouching,
      prone: this.prone,
      lean: Number(this.leanAmount.toFixed(3)),
      leanTarget: this.targetLean,
      rappelling: this.rappelling,
      rappelInverted: this.rappelInverted,
      rappelPrompt: (() => {
        if (isRange || this.obsCamMode !== 'none' || !alive) return null;
        if (this.rappelGadgetDeployUntil > performance.now()) return 'DEPLOYING BREACH CHARGE';
        if (this.rappelling && this.rappelAlignedWindow) {
          return this.rappelAlignedWindow.intact ? '[SPACE] BREACH IN' : '[SPACE] ENTER';
        }
        if (!this.rappelling && this.rappelCandidate && !this.activeTraversal) {
          return this.rappelCandidate.prompt;
        }
        return null;
      })(),
      rappelChannelProgress:
        this.rappelAttachElapsedMs > 0
          ? Math.max(0, Math.min(1, this.rappelAttachElapsedMs / RAPPEL_ATTACH_CHANNEL_MS))
          : 0,
      rappelGadgetProgress:
        this.rappelGadgetDeployUntil > performance.now()
          ? Math.max(
              0,
              Math.min(
                1,
                (performance.now() - this.rappelGadgetDeployStartAt) / RAPPEL_GADGET_DEPLOY_MS
              )
            )
          : 0,
      rappelWallSprinting: this.rappelWallSprinting,
      reverseFriendlyFire: Boolean(!isRange && me?.reverseFriendlyFire),
      attachments: me?.attachments ?? DEFAULT_ATTACHMENTS,
      sidearmAvailable: this.latestSnapshot?.mode === 'tactical' || isRange,
      stanching: Boolean(!isRange && me?.downed && this.interactDown),
      shieldActive: Boolean(!isRange && me && me.shieldActiveUntil > nowEpoch && me.shieldDurability > 0),
      shieldDurability: me?.shieldDurability ?? 0,
      cloaked: Boolean(!isRange && me && me.cloakUntil > nowEpoch),
      jammed: Boolean(!isRange && me && me.jammedUntil > nowEpoch),
      slowed: Boolean(!isRange && me && me.slowedUntil > nowEpoch),
      revealed: Boolean(!isRange && me && me.revealedUntil > nowEpoch),
      vestArmor: Boolean(!isRange && me?.vestArmor),
      nearPrompt: isRange ? null : this.computeNearPrompt(me, nowEpoch),
      adsBlend: Number(this.adsBlend.toFixed(3)),
      isAds: this.adsBlend > 0.45,
      floorLabel: callout.floor,
      roomCallout: callout.room,
      compassCardinal: compass.cardinal,
      compassDeg: compass.degrees,
      traversalPrompt:
        !isRange && this.obsCamMode === 'none' && !this.activeTraversal && this.traversalCandidate
          ? this.traversalCandidate.label
          : null,
      reinforcements: isRange ? 0 : me?.reinforcements ?? 0,
      downed: Boolean(!isRange && me?.downed && alive),
      downedRemainingSec:
        !isRange && me?.downed && me.downedUntil > nowEpoch
          ? Math.max(0, Math.ceil((me.downedUntil - nowEpoch) / 1000))
          : 0,
      obsCamMode: this.obsCamMode,
      obsCamLabel,
      obsCamIndex: this.obsCamIndex,
      obsCamCount: liveCams.length > 0 ? liveCams.length : cams.length,
      obsScanCooldownSec: Number((scanRemMs / 1000).toFixed(1)),
      obsCamKind,
      obsCamDestroyed: Boolean(
        (this.obsCamMode === 'cctv' && activeLiveCam?.destroyed) ||
          (this.obsCamMode === 'drone' && !myDrone)
      ),
      droneJumpCooldownFrac,
      droneJammed: Boolean(myDrone && myDrone.jammedUntil > nowEpoch),
      droneCharges: isRange ? 0 : me?.droneCharges ?? 0,
      placeableCameras: isRange ? 0 : me?.placeableCameras ?? 0,
      flashedAlpha:
        !isRange && me?.flashedUntil && me.flashedUntil > nowEpoch
          ? Math.min(1, (me.flashedUntil - nowEpoch) / 2600)
          : 0,
      carryingDefuser: Boolean(
        !isRange &&
          this.localPlayerId &&
          this.latestSnapshot?.tactical?.defuserCarrierId === this.localPlayerId
      ),
    });
  }

  public dispose(): void {
    this.disposed = true;
    soundEngine.setAmbienceActive(false);
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.unbindEvents();
    if (this.blaster) {
      this.camera.remove(this.blaster.root);
      disposeObject3D(this.blaster.root);
      this.blaster = null;
    }
    for (const vis of this.remoteVisuals.values()) {
      this.scene.remove(vis.rig.root);
      disposeObject3D(vis.rig.root);
      this.scene.remove(vis.rappelRope.group);
      vis.rappelRope.dispose();
    }
    this.remoteVisuals.clear();
    this.scene.remove(this.localRappelRope.group);
    this.localRappelRope.dispose();
    for (const g of this.gadgetMeshes.values()) {
      this.scene.remove(g.group);
      disposeObject3D(g.group);
    }
    this.gadgetMeshes.clear();
    for (const p of this.pingMeshes.values()) {
      this.scene.remove(p.group);
      disposeObject3D(p.group);
    }
    this.pingMeshes.clear();
    for (const pk of this.pickupMeshes.values()) {
      this.scene.remove(pk);
      disposeObject3D(pk);
    }
    this.pickupMeshes.clear();
    for (const d of this.droneMeshes.values()) {
      this.scene.remove(d.group);
      disposeObject3D(d.group);
    }
    this.droneMeshes.clear();
    for (const c of this.cameraMeshes.values()) {
      this.scene.remove(c.group);
      disposeObject3D(c.group);
    }
    this.cameraMeshes.clear();
    for (const b of this.beamPool) {
      this.scene.remove(b.mesh);
      b.mat.dispose();
    }
    this.beamPool.length = 0;
    this.beamGeo.dispose();
    for (const sw of this.shockwaves) {
      this.scene.remove(sw.sphere);
      this.scene.remove(sw.ring);
      sw.sphereMat.dispose();
      sw.ringMat.dispose();
    }
    this.shockwaves.length = 0;
    this.swSphereGeo.dispose();
    this.swRingGeo.dispose();
    this.scene.remove(this.particleMesh);
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.particleMesh.dispose();
    this.keyLight.shadow.map?.dispose();
    this.keyLight.dispose();
    this.hemiLight.dispose();
    this.centerLight.dispose();
    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
      this.envRenderTarget = null;
    }
    this.scene.environment = null;
    this.lobbyBriefing.dispose();
    this.firingRange.dispose();
    this.tacticalWorld.dispose();
    this.arenaBuild.dispose();
    this.renderer.renderLists.dispose();
    if (typeof window !== 'undefined') {
      delete (window as unknown as { __PRISM_PERF__?: unknown }).__PRISM_PERF__;
    }
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

void _up;
