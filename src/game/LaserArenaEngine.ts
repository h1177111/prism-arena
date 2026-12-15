import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BASE_MOVE_SPEED,
  CROUCH_SPEED_MULTIPLIER,
  GRAVITY,
  JUMP_VELOCITY,
  LEAN_MAX_ROLL_RAD,
  PLAYER_CROUCH_EYE_HEIGHT,
  PLAYER_EYE_HEIGHT,
  RAPPEL_CLIMB_SPEED,
  SPRINT_MULTIPLIER,
  clampToPrepStagingPosition,
  computeLeanCameraOffset,
  findNearbyRappelAnchor,
  findObjectiveSiteAt,
  groundHeightAt,
  resolveHorizontalCollision,
} from '../shared/arena.ts';
import { DEFAULT_MAP_ID, getMapDefinition } from '../shared/maps.ts';
import { OPERATORS, type OperatorId } from '../shared/operators.ts';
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
  type WeaponId,
} from '../shared/types.ts';
import { soundEngine } from './audio.ts';
import { computeCombatantPose, computeViewmodelTransform } from './animations.ts';
import {
  computeHitFeedback,
  sampleCameraShake,
  type HitmarkerKind,
} from './hitFeedback.ts';
import { detectTouchEnvironment, triggerHaptic } from './mobile.ts';
import {
  TEAM_COLORS,
  buildArenaScene,
  buildBlasterViewModel,
  buildCombatantRig,
  buildGadgetVisual,
  buildPickupRig,
  buildTacticalWorldVisuals,
  setDetailedModelsEnabled,
  type BlasterViewModel,
  type CombatantRig,
  type TacticalWorldVisuals,
} from './models.ts';

// Module-scope scratch math helpers (zero GC inside frame loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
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
  hitFlashUntil: number;
  hitFlashDurationMs: number;
  hitFlashLethal: boolean;
  spawnStartAt: number;
  koStartAt: number;
  wasDead: boolean;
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
  lean: number;
  leanTarget: -1 | 0 | 1;
  rappelling: boolean;
  shieldActive: boolean;
  shieldDurability: number;
  cloaked: boolean;
  jammed: boolean;
  slowed: boolean;
  revealed: boolean;
  vestArmor: boolean;
  nearPrompt: string | null;
}

export interface EngineCallbacks {
  onHudUpdate: (frame: EngineHudFrame) => void;
  onShootCommand: (
    origin: [number, number, number],
    dir: [number, number, number],
    weapon: WeaponId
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
    lean: number;
    rappelling: boolean;
    rappelAnchorId: string | null;
  }) => void;
  onReloadCommand: () => void;
  onGadgetCommand: (origin: [number, number, number], dir: [number, number, number]) => void;
  onBreachChargeCommand: (origin: [number, number, number], dir: [number, number, number]) => void;
  onInteractChange: (active: boolean) => void;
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
  private isSoftwareGl: boolean;
  private frameId = 0;
  private disposed = false;

  private currentMapId: MapId = DEFAULT_MAP_ID;
  private brokenIds = new Set<string>();
  private arenaBuild: ReturnType<typeof buildArenaScene>;
  private tacticalWorld: TacticalWorldVisuals;
  private blaster: BlasterViewModel | null = null;
  private blasterTeam: TeamId = 'cobalt';
  private remoteVisuals = new Map<string, RemoteVisual>();
  private pickupMeshes = new Map<string, THREE.Group>();
  private gadgetMeshes = new Map<string, { group: THREE.Group; kind: string; team: TeamId }>();
  private beamPool: PooledBeam[] = [];
  private shockwaves: ShockwaveFx[] = [];
  private particleMesh: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private particleCursor = 0;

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
  private targetLean: -1 | 0 | 1 = 0;
  private leanAmount = 0;
  private rappelling = false;
  private rappelAnchorId: string | null = null;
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

  // Weapon & feedback
  private currentWeapon: WeaponId = 'pulse';
  private localLastFireAt = 0;
  private weaponRecoil = 0;
  private weaponSwapProgress = 1;
  private reloadAnim = 0;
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

  // Timing
  private lastFrameMs = performance.now();
  private lastSyncAt = 0;
  private lastHudPushAt = 0;
  private titleOrbitAngle = 0.4;

  // Inputs
  private keys = new Set<string>();
  private mouseDown = false;
  private isDraggingLook = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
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

    // Keep the cheap procedural path on software GL; GLB assets stay unused.
    setDetailedModelsEnabled(!this.isSoftwareGl);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    const maxDpr = detectTouchEnvironment() ? 1.5 : 2;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, maxDpr));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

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
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(76, width / height, 0.1, 160);
    this.scene.add(this.camera);

    // Three-point + warm/cool stadium lighting rig
    const hemi = new THREE.HemisphereLight(0xc7e0ff, 0x1e293b, 1.18);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffe7c7, 1.55);
    keyLight.position.set(24, 38, 18);
    if (!this.isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -45;
      keyLight.shadow.camera.right = 45;
      keyLight.shadow.camera.top = 45;
      keyLight.shadow.camera.bottom = -45;
      keyLight.shadow.camera.near = 5;
      keyLight.shadow.camera.far = 90;
      keyLight.shadow.bias = -0.0005;
    }
    this.scene.add(keyLight);

    // 3 Unshadowed accent PointLights (within 4-6 budget)
    const centerLight = new THREE.PointLight(0xf59e0b, 32, 32, 1.5);
    centerLight.position.set(0, 6.5, 0);
    this.scene.add(centerLight);

    const cobaltLight = new THREE.PointLight(0x0ea5e9, 28, 30, 1.5);
    cobaltLight.position.set(-34, 4.5, 0);
    this.scene.add(cobaltLight);

    const crimsonLight = new THREE.PointLight(0xe11d48, 28, 30, 1.5);
    crimsonLight.position.set(34, 4.5, 0);
    this.scene.add(crimsonLight);

    // Build Arena for default map
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const initialMap = getMapDefinition(this.currentMapId);
    this.arenaBuild = buildArenaScene(this.scene, maxAniso, initialMap);
    this.tacticalWorld = buildTacticalWorldVisuals(this.scene, initialMap);

    // Build FPS Blaster Viewmodel
    this.attachBlaster('cobalt');

    // Initialize Pooled Laser Beams
    const beamGeo = new THREE.CylinderGeometry(0.035, 0.035, 1, 6, 1, true);
    beamGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < MAX_BEAMS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(beamGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.beamPool.push({ mesh, mat, expiresAt: 0, duration: 0.16, baseRadius: 1, length: 1 });
    }

    // Initialize Pooled 3D Explosion Shockwaves
    const swSphereGeo = new THREE.SphereGeometry(1, 16, 12);
    const swRingGeo = new THREE.RingGeometry(0.68, 1, 28);
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const sphereMat = new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sphere = new THREE.Mesh(swSphereGeo, sphereMat);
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
      const ring = new THREE.Mesh(swRingGeo, ringMat);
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
    }
    this.blasterTeam = team;
    this.blaster = buildBlasterViewModel(team);
    this.camera.add(this.blaster.root);
  }

  private bindEvents(): void {
    const canvas = this.renderer.domElement;
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    canvas.addEventListener('mousedown', this.onCanvasMouseDown);
    window.addEventListener('mouseup', this.onWindowMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  private unbindEvents(): void {
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('webglcontextlost', this.onContextLost);
    canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    canvas.removeEventListener('mousedown', this.onCanvasMouseDown);
    window.removeEventListener('mouseup', this.onWindowMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onContextLoss?.(true);
  };

  private onContextRestored = (): void => {
    this.callbacks.onContextLoss?.(false);
  };

  private onCanvasMouseDown = (e: MouseEvent): void => {
    if (this.phase !== 'playing') return;
    if (detectTouchEnvironment()) return;
    if (e.button === 0) {
      this.mouseDown = true;
      this.isDraggingLook = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.renderer.domElement.focus();
      if (document.pointerLockElement !== this.renderer.domElement) {
        try {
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

  private onWindowMouseUp = (): void => {
    this.mouseDown = false;
    this.isDraggingLook = false;
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.phase !== 'playing') return;
    const locked = document.pointerLockElement === this.renderer.domElement;
    if (!locked && !this.isDraggingLook) return;

    const dx = locked ? e.movementX : e.clientX - this.lastPointerX;
    const dy = locked ? e.movementY : e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    const sensitivity = 0.0024;
    this.yaw -= dx * sensitivity;
    this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch - dy * sensitivity));
    this.lookSwayX = Math.max(-0.045, Math.min(0.045, this.lookSwayX - dx * 0.00028));
    this.lookSwayY = Math.max(-0.035, Math.min(0.035, this.lookSwayY + dy * 0.00024));
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.phase !== 'playing') return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    this.keys.add(e.code);

    if (e.code === 'Space') {
      e.preventDefault();
      this.jumpBufferUntil = performance.now() + 120;
    } else if (e.code === 'Digit1') {
      this.selectWeapon('pulse');
    } else if (e.code === 'Digit2') {
      this.selectWeapon('scatter');
    } else if (e.code === 'Digit3') {
      this.selectWeapon('rail');
    } else if (e.code === 'KeyR') {
      soundEngine.playReload();
      this.callbacks.onReloadCommand();
    } else if (e.code === 'KeyQ' && !e.repeat) {
      this.toggleLean(-1);
    } else if (e.code === 'KeyE' && !e.repeat) {
      this.toggleLean(1);
    } else if ((e.code === 'KeyC' || e.code === 'ControlLeft') && !e.repeat) {
      this.toggleCrouch();
    } else if (e.code === 'KeyX' && !e.repeat) {
      this.triggerGadget();
    } else if (e.code === 'KeyG' && !e.repeat) {
      this.triggerBreachCharge();
    } else if (e.code === 'KeyF' && !e.repeat) {
      this.setInteractHeld(true);
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'Space' && this.vy > 0) {
      // Variable jump cut
      this.vy *= 0.48;
    } else if (e.code === 'KeyF') {
      this.setInteractHeld(false);
    }
  };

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
    if (this.phase !== 'playing') return;
    const sensitivity = 0.0042;
    this.yaw -= dx * sensitivity;
    this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch - dy * sensitivity));
    this.lookSwayX = Math.max(-0.045, Math.min(0.045, this.lookSwayX - dx * 0.00038));
    this.lookSwayY = Math.max(-0.035, Math.min(0.035, this.lookSwayY + dy * 0.00032));
  }

  public setTouchFiring(firing: boolean): void {
    this.touchFiring = firing;
    if (firing && this.phase === 'playing') {
      this.tryFireWeapon();
    }
  }

  public triggerJump(): void {
    if (this.phase !== 'playing') return;
    this.crouching = false;
    this.jumpBufferUntil = performance.now() + 120;
  }

  public releaseJump(): void {
    if (this.vy > 0) {
      this.vy *= 0.48;
    }
  }

  public triggerReload(): void {
    if (this.phase !== 'playing') return;
    soundEngine.playReload();
    this.callbacks.onReloadCommand();
  }

  public toggleCrouch(): void {
    if (this.phase !== 'playing') return;
    this.crouching = !this.crouching;
  }

  public toggleLean(dir: -1 | 1): void {
    if (this.phase !== 'playing' || this.rappelling) return;
    this.targetLean = this.targetLean === dir ? 0 : dir;
    this.pushHudFrame();
  }

  public setTouchLean(dir: -1 | 0 | 1): void {
    if (this.phase !== 'playing' || this.rappelling) {
      this.targetLean = 0;
      return;
    }
    this.targetLean = dir === 0 ? 0 : this.targetLean === dir ? 0 : dir;
    this.pushHudFrame();
  }

  private getPeekedEyeOrigin(eyeH: number): [number, number, number] {
    const mapDef = getMapDefinition(this.currentMapId);
    const leanOff = computeLeanCameraOffset(
      this.px,
      this.py,
      this.pz,
      this.yaw,
      this.leanAmount,
      eyeH,
      mapDef.boxes,
      this.brokenIds
    );
    return [this.px + leanOff.x, this.py + eyeH + leanOff.y, this.pz + leanOff.z];
  }

  public triggerGadget(): void {
    if (this.phase !== 'playing' || !this.localPlayerId) return;
    const me = this.latestSnapshot?.players.find((p) => p.id === this.localPlayerId);
    const nowEpoch = Date.now();
    if (me && (me.eliminated || me.deadUntil > nowEpoch)) return;
    _euler.set(this.pitch, this.yaw, 0, 'YXZ');
    _v1.set(0, 0, -1).applyEuler(_euler).normalize();
    const eyeH = this.crouching ? PLAYER_CROUCH_EYE_HEIGHT : PLAYER_EYE_HEIGHT;
    this.callbacks.onGadgetCommand(this.getPeekedEyeOrigin(eyeH), [_v1.x, _v1.y, _v1.z]);
  }

  public triggerBreachCharge(): void {
    if (this.phase !== 'playing' || !this.localPlayerId) return;
    const me = this.latestSnapshot?.players.find((p) => p.id === this.localPlayerId);
    const nowEpoch = Date.now();
    if (me && (me.eliminated || me.deadUntil > nowEpoch)) return;
    _euler.set(this.pitch, this.yaw, 0, 'YXZ');
    _v1.set(0, 0, -1).applyEuler(_euler).normalize();
    const eyeH = this.crouching ? PLAYER_CROUCH_EYE_HEIGHT : PLAYER_EYE_HEIGHT;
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
    this.vy = 0;
    this.px = anchor.x;
    this.pz = anchor.z;
    this.py = Math.max(anchor.bottomY, Math.min(anchor.topY, this.py));
    soundEngine.playRappel(true);
    return true;
  }

  public setInteractHeld(active: boolean): void {
    if (this.phase !== 'playing' && active) return;
    if (active && this.tryToggleRappel()) return;
    if (this.interactDown === active) return;
    this.interactDown = active;
    this.callbacks.onInteractChange(active);
  }

  public selectWeapon(weapon: WeaponId): void {
    if (this.currentWeapon !== weapon) {
      this.weaponSwapProgress = 0;
    }
    this.currentWeapon = weapon;
    this.weaponRecoil = 0.03;
  }

  public setPhase(phase: GamePhase): void {
    this.phase = phase;
    if (phase !== 'playing') {
      this.clearInputs();
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
    } else {
      this.clearInputs();
      this.renderer.domElement.focus();
      if (this.blaster) this.blaster.root.visible = true;
    }
    if (this.blaster && (phase === 'title' || phase === 'lobby')) {
      this.blaster.root.visible = false;
    }
  }

  public setLocalPlayerId(id: string): void {
    this.localPlayerId = id;
  }

  public ingestSnapshot(snapshot: MatchSnapshot): void {
    const prevMatchId = this.lastLocalMatchId;
    this.latestSnapshot = snapshot;

    // Hot-swap 3D map geometry & tactical sites whenever mapId changes
    if (snapshot.mapId && snapshot.mapId !== this.currentMapId) {
      this.currentMapId = snapshot.mapId;
      this.brokenIds.clear();
      this.rappelling = false;
      this.rappelAnchorId = null;

      for (const pkMesh of this.pickupMeshes.values()) {
        this.scene.remove(pkMesh);
      }
      this.pickupMeshes.clear();

      this.tacticalWorld.dispose();
      this.arenaBuild.dispose();
      const mapDef = getMapDefinition(this.currentMapId);
      const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
      this.arenaBuild = buildArenaScene(this.scene, maxAniso, mapDef);
      this.tacticalWorld = buildTacticalWorldVisuals(this.scene, mapDef);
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
          this.targetLean = 0;
          this.leanAmount = 0;
          this.rappelling = false;
          this.rappelAnchorId = null;
        }
        if (isDead) {
          this.targetLean = 0;
          this.rappelling = false;
          this.rappelAnchorId = null;
        }
        this.wasLocalDead = isDead;
      }
    }

    // Reconcile destructible glass panes and soft breachable walls
    const allowBreakFx = prevMatchId === snapshot.matchId && !isNewRoundStart;
    for (const d of snapshot.destructibles ?? []) {
      const entry = this.arenaBuild.destructibleMeshes.get(d.id);
      if (d.broken) {
        const newlyBroken = !this.brokenIds.has(d.id);
        this.brokenIds.add(d.id);
        if (entry) {
          entry.group.visible = false;
          if (newlyBroken && allowBreakFx) {
            const cx = (entry.box.minX + entry.box.maxX) / 2;
            const cy = (entry.box.minY + entry.box.maxY) / 2;
            const cz = (entry.box.minZ + entry.box.maxZ) / 2;
            const dist = Math.hypot(cx - this.px, cz - this.pz);
            if (d.kind === 'glass') {
              this.emitParticles(cx, cy, cz, 22, 0x7dd3fc);
              if (dist < 32) {
                soundEngine.playGlassBreak(Math.max(0.18, 1 - dist / 32));
              }
            } else {
              this.emitParticles(cx, cy, cz, 28, 0xf97316);
            }
          }
        }
      } else {
        this.brokenIds.delete(d.id);
        if (entry) {
          entry.group.visible = true;
        }
      }
    }

    // Reconcile tactical world visuals (sites, prep barrier, planted charge)
    const isTactical = snapshot.mode === 'tactical';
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
    }

    // Reconcile deployed gadgets
    const activeGadgetIds = new Set<string>();
    for (const g of snapshot.gadgets ?? []) {
      activeGadgetIds.add(g.id);
      let entry = this.gadgetMeshes.get(g.id);
      if (!entry || entry.kind !== g.kind || entry.team !== g.team) {
        if (entry) this.scene.remove(entry.group);
        const group = buildGadgetVisual(g.kind, g.team);
        this.scene.add(group);
        entry = { group, kind: g.kind, team: g.team };
        this.gadgetMeshes.set(g.id, entry);
      }
      entry.group.position.set(g.x, g.y, g.z);
      entry.group.rotation.y = g.yaw;
    }
    for (const [id, entry] of this.gadgetMeshes.entries()) {
      if (!activeGadgetIds.has(id)) {
        this.scene.remove(entry.group);
        this.gadgetMeshes.delete(id);
      }
    }

    const nowEpoch = Date.now();
    const localMe = snapshot.players.find((p) => p.id === this.localPlayerId);
    const localTeam = localMe?.team;

    // Reconcile remote combatant visuals
    const activeIds = new Set<string>();
    for (const p of snapshot.players) {
      if (p.id === this.localPlayerId && this.phase !== 'title') continue;
      activeIds.add(p.id);

      let vis = this.remoteVisuals.get(p.id);
      if (!vis || vis.team !== p.team || vis.archetype !== p.archetype) {
        if (vis) {
          this.scene.remove(vis.rig.root);
        }
        const rig = buildCombatantRig(p.team, p.archetype);
        rig.root.position.set(p.x, p.y, p.z);
        this.scene.add(rig.root);
        vis = {
          id: p.id,
          team: p.team,
          archetype: p.archetype,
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
          stridePhase: 0,
          hitFlashUntil: 0,
          hitFlashDurationMs: 110,
          hitFlashLethal: false,
          spawnStartAt: performance.now(),
          koStartAt: 0,
          wasDead: false,
        };
        this.remoteVisuals.set(p.id, vis);
      }

      vis.targetX = p.x;
      vis.targetY = p.y;
      vis.targetZ = p.z;
      vis.targetYaw = p.yaw;

      const isDead = p.eliminated || p.deadUntil > nowEpoch;
      if (isDead && !vis.wasDead) {
        vis.koStartAt = performance.now();
      } else if (!isDead && vis.wasDead) {
        vis.currX = p.x;
        vis.currY = p.y;
        vis.currZ = p.z;
        vis.prevY = p.y;
        vis.spawnStartAt = performance.now();
        vis.rig.root.rotation.set(0, p.yaw, 0);
        vis.rig.root.scale.setScalar(0.25);
        vis.rig.root.visible = true;
      }
      vis.wasDead = isDead;

      vis.rig.shieldRing.visible = p.invulnUntil > nowEpoch && !isDead;
      vis.rig.windupOrb.visible = p.windupUntil > nowEpoch && !isDead;
      vis.rig.frontalShield.visible = !isDead && p.shieldActiveUntil > nowEpoch && p.shieldDurability > 0;
      vis.rig.sonarBeacon.visible =
        !isDead && p.revealedUntil > nowEpoch && Boolean(localTeam && p.team !== localTeam);
    }

    for (const [id, vis] of this.remoteVisuals.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(vis.rig.root);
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
      const crystal = mesh.getObjectByName('crystal');
      const ring = mesh.getObjectByName('ring');
      if (crystal) crystal.visible = pk.active;
      if (ring) ring.visible = pk.active;
    }
  }

  public spawnBeam(beam: BeamEvent): void {
    const slot = this.beamPool.find((b) => performance.now() > b.expiresAt) || this.beamPool[0];
    const start = _v1;
    if (beam.shooterId === this.localPlayerId && this.phase === 'playing' && this.blaster) {
      this.blaster.muzzlePoint.getWorldPosition(start);
    } else {
      start.set(beam.from[0], beam.from[1], beam.from[2]);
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
    slot.expiresAt = performance.now() + slot.duration;
    slot.mesh.visible = true;

    // Impact particle burst at beam endpoint
    const count = beam.hitPlayerId ? 14 : 6;
    this.emitParticles(end.x, end.y, end.z, count, color);

    // Spatial audio
    const dToCam = _v3.set(this.px, this.py + PLAYER_EYE_HEIGHT, this.pz).distanceTo(start);
    if (beam.shooterId === this.localPlayerId) {
      soundEngine.playLaser(beam.weapon, 1.0);
    } else if (dToCam < 35) {
      const vol = Math.max(0.12, 1 - dToCam / 35) * 0.5;
      soundEngine.playLaser(beam.weapon, vol);
    }
  }

  public handleHitEvent(
    targetId: string,
    attackerId: string,
    lethal: boolean,
    damage = 18,
    remainingShield = 0,
    shieldBroken = false
  ): void {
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
      this.hitmarkerLethal = lethal;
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

      soundEngine.playHitmarker(lethal);
      triggerHaptic(lethal ? [18, 24, 30] : 12);
      if (lethal) {
        this.hitstopUntil = now + 45;
      }

      const vis = this.remoteVisuals.get(targetId);
      if (vis) {
        vis.hitFlashUntil = now + feedback.enemyFlashMs;
        vis.hitFlashDurationMs = feedback.enemyFlashMs;
        vis.hitFlashLethal = lethal;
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
      soundEngine.playDamaged();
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
      }
    }
  }

  public handlePickupEvent(playerId: string, kind: PickupKind): void {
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

  public handleEliminationEvent(_ev: EliminationEvent): void {
    // Visual particles & audio handled via hit/beam events
  }

  public handleExplosionEvent(ev: ExplosionEvent): void {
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

    const dist = Math.hypot(ev.x - this.px, ev.z - this.pz);
    if (dist < 40) {
      const vol = Math.max(0.18, 1 - dist / 40);
      soundEngine.playExplosion(vol);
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
    const isLocalActor = ev.playerId === this.localPlayerId;
    if (
      ev.kind === 'round_start' ||
      ev.kind === 'action_start' ||
      ev.kind === 'planted' ||
      ev.kind === 'defused' ||
      ev.kind === 'detonated' ||
      ev.kind === 'round_end' ||
      isLocalActor
    ) {
      soundEngine.playTacticalCue(ev.kind, 1.0);
    } else if (ev.x !== undefined && ev.z !== undefined) {
      const dist = Math.hypot(ev.x - this.px, ev.z - this.pz);
      if (dist < 28) {
        soundEngine.playTacticalCue(ev.kind, Math.max(0.2, 1 - dist / 28) * 0.65);
      }
    }

    if (ev.x !== undefined && ev.y !== undefined && ev.z !== undefined) {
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

  private tryFireWeapon(): void {
    if (this.phase !== 'playing' || !this.localPlayerId) return;
    const me = this.latestSnapshot?.players.find((p) => p.id === this.localPlayerId);
    const nowMs = Date.now();
    if (me && (me.deadUntil > nowMs || me.reloadingUntil > nowMs)) return;

    const spec = WEAPONS[this.currentWeapon];
    const overcharged = me ? me.overchargeUntil > nowMs : false;
    const interval = overcharged ? spec.fireIntervalMs * 0.72 : spec.fireIntervalMs;
    const perfNow = performance.now();
    if (perfNow - this.localLastFireAt < interval) return;
    if (me && me.energy < spec.energyCost) {
      this.callbacks.onReloadCommand();
      return;
    }

    this.localLastFireAt = perfNow;
    this.weaponRecoil = this.currentWeapon === 'rail' ? 0.14 : this.currentWeapon === 'scatter' ? 0.11 : 0.055;
    this.trauma = Math.min(1, this.trauma + (this.currentWeapon === 'rail' ? 0.18 : 0.06));

    // Compute exact peeked camera ray origin & forward direction
    _euler.set(this.pitch, this.yaw, 0, 'YXZ');
    _v1.set(0, 0, -1).applyEuler(_euler).normalize();
    const eyeH = this.crouching ? PLAYER_CROUCH_EYE_HEIGHT : PLAYER_EYE_HEIGHT;
    const origin = this.getPeekedEyeOrigin(eyeH);

    this.callbacks.onShootCommand(origin, [_v1.x, _v1.y, _v1.z], this.currentWeapon);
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

    // Spin central prism spire monument, gimbal rings & pickups
    const baseCoreY = this.currentMapId === 'labyrinth' ? 5.2 : 10.6;
    this.arenaBuild.prismCore.rotation.y += dt * 0.78;
    this.arenaBuild.prismCore.position.y = baseCoreY + Math.sin(now * 0.0022) * 0.32;
    const prismRing1 = this.arenaBuild.prismCore.getObjectByName('prismRing1');
    const prismRing2 = this.arenaBuild.prismCore.getObjectByName('prismRing2');
    if (prismRing1) {
      prismRing1.rotation.z += dt * 0.95;
      prismRing1.rotation.x = Math.PI / 3 + Math.sin(now * 0.0014) * 0.22;
    }
    if (prismRing2) {
      prismRing2.rotation.x -= dt * 1.15;
    }
    for (const pk of this.pickupMeshes.values()) {
      const crystal = pk.getObjectByName('crystal');
      const ring = pk.getObjectByName('ring');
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
        const core = this.tacticalWorld.plantedCharge.getObjectByName('chargeCore');
        const ring = this.tacticalWorld.plantedCharge.getObjectByName('chargeRing');
        if (core) {
          core.rotation.y += dt * 4.5;
          const p = 0.9 + Math.sin(now * 0.015) * 0.25;
          core.scale.setScalar(p);
        }
        if (ring) {
          const r = 1 + ((now * 0.0025) % 1) * 0.9;
          ring.scale.setScalar(r);
        }
      }
    }

    // Animate 3D Explosion Shockwaves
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
        sw.sphere.scale.setScalar(r * 0.65);
        sw.ring.scale.setScalar(r);
        sw.sphereMat.opacity = Math.max(0, (1 - t) * 0.72);
        sw.ringMat.opacity = Math.max(0, (1 - t) * 0.92);
      }
    }
    for (const g of this.gadgetMeshes.values()) {
      const pulseNode = g.group.getObjectByName('pulseNode');
      if (pulseNode) pulseNode.rotation.y += dt * 2.2;
      const smokeCore = g.group.getObjectByName('smokeCore');
      if (smokeCore) {
        smokeCore.rotation.y += dt * 0.45;
        const s = 1 + Math.sin(now * 0.002) * 0.06;
        smokeCore.scale.setScalar(s);
      }
    }

    // Update remote combatants
    const interp = 1 - Math.exp(-16 * dt);
    const nowEpoch = Date.now();
    const localMe = this.latestSnapshot?.players.find((p) => p.id === this.localPlayerId);
    const localTeam = localMe?.team;

    for (const vis of this.remoteVisuals.values()) {
      const snapPlayer = this.latestSnapshot?.players.find((p) => p.id === vis.id);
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
        if (koPose.visible) {
          vis.rig.root.position.y = vis.currY + koPose.bobY;
          vis.rig.root.rotation.x = koPose.koPitch;
          vis.rig.root.rotation.z = koPose.koRoll;
          vis.rig.root.scale.set(koPose.scaleX, koPose.scaleY, koPose.scaleZ);
        }
        continue;
      }

      const dx = vis.targetX - vis.currX;
      const dy = vis.targetY - vis.currY;
      const dz = vis.targetZ - vis.currZ;
      vis.currX += dx * interp;
      vis.currY += dy * interp;
      vis.currZ += dz * interp;

      // Shortest-angle yaw interpolation
      let dyaw = vis.targetYaw - vis.currYaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      vis.currYaw += dyaw * interp;

      const stepDist = Math.hypot(dx, dz);
      const horizSpeed = dt > 0.0001 ? (stepDist * interp) / dt : 0;
      const vertVel = dt > 0.0001 ? (vis.currY - vis.prevY) / dt : 0;
      vis.prevY = vis.currY;
      vis.stridePhase += stepDist * 4.2;

      const pose = computeCombatantPose({
        stridePhase: vis.stridePhase,
        horizontalSpeed: horizSpeed,
        verticalVelocity: vertVel,
        spawnElapsedSec: (now - vis.spawnStartAt) / 1000,
        koElapsedSec: 0,
        isDead: false,
        lean: snapPlayer?.lean ?? 0,
      });

      const distToMe = Math.hypot(vis.currX - this.px, vis.currZ - this.pz);
      const hiddenByCloak =
        Boolean(snapPlayer && snapPlayer.cloakUntil > nowEpoch) &&
        Boolean(localTeam && snapPlayer && snapPlayer.team !== localTeam) &&
        Boolean(snapPlayer && snapPlayer.revealedUntil <= nowEpoch) &&
        distToMe > 5.0;

      const crouchScaleY = snapPlayer?.crouching ? 0.72 : 1;
      vis.rig.root.visible = !hiddenByCloak;
      vis.rig.root.position.set(vis.currX, vis.currY + pose.bobY, vis.currZ);
      vis.rig.root.rotation.set(0, vis.currYaw, 0);
      vis.rig.root.scale.set(pose.scaleX, pose.scaleY * crouchScaleY, pose.scaleZ);

      vis.rig.legL.rotation.x = pose.legSwing;
      vis.rig.legR.rotation.x = -pose.legSwing;
      vis.rig.torso.position.x = pose.torsoOffsetX;
      vis.rig.torso.rotation.y = pose.torsoTwist;
      vis.rig.torso.rotation.x = pose.torsoLean;
      vis.rig.torso.rotation.z = pose.torsoRoll;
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
      const flashHex = vis.hitFlashLethal ? 0xfb7185 : 0xfef08a;
      for (const m of vis.rig.hitFlashMaterials) {
        const isArmor = m === vis.rig.hitFlashMaterials[0];
        if (pulseFactor > 0.01) {
          m.emissive.setHex(flashHex);
          m.emissiveIntensity = isArmor ? 0.95 * pulseFactor : 1.25 + 1.45 * pulseFactor;
        } else {
          m.emissive.setHex(isArmor ? 0x000000 : TEAM_COLORS[vis.team].emissive);
          m.emissiveIntensity = isArmor ? 0 : 1.25;
        }
      }
    }

    // Update Local Player Physics & Camera
    if (this.phase === 'title' || this.phase === 'lobby') {
      this.titleOrbitAngle += dt * 0.19;
      const r = 31 + Math.sin(this.titleOrbitAngle * 0.6) * 2.5;
      this.camera.position.set(
        Math.cos(this.titleOrbitAngle) * r,
        12.5 + Math.sin(this.titleOrbitAngle * 0.8) * 2.0,
        Math.sin(this.titleOrbitAngle) * r
      );
      this.camera.lookAt(Math.sin(this.titleOrbitAngle * 0.5) * 1.5, 3.2, 0);
      if (this.blaster) this.blaster.root.visible = false;
    } else if (this.phase === 'playing' || this.phase === 'paused' || this.phase === 'gameover') {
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
    this.trauma = Math.max(0, this.trauma - dt * 2.5);
    this.hitFovKick = THREE.MathUtils.damp(this.hitFovKick, 0, 12, dt);
    this.weaponRecoil = THREE.MathUtils.damp(this.weaponRecoil, 0, 18, dt);
    this.weaponSwapProgress = Math.min(1, this.weaponSwapProgress + dt * 4.5);
    this.lookSwayX = THREE.MathUtils.damp(this.lookSwayX, 0, 14, dt);
    this.lookSwayY = THREE.MathUtils.damp(this.lookSwayY, 0, 14, dt);
    this.landingDip = THREE.MathUtils.damp(this.landingDip, 0, 12, dt);

    this.renderer.render(this.scene, this.camera);

    // Higher-rate HUD sync during active hit/shake/lean feedback so pulses, shake & lean animate smoothly
    const feedbackActive =
      this.hitmarkerAlpha > 0.01 ||
      this.hitPulseAlpha > 0.01 ||
      this.trauma > 0.02 ||
      this.damageFlashAlpha > 0.02 ||
      Math.abs(this.leanAmount - this.targetLean) > 0.01;
    const hudInterval = feedbackActive ? 28 : 66;
    if (this.phase === 'playing' && now - this.lastHudPushAt >= hudInterval) {
      this.lastHudPushAt = now;
      this.pushHudFrame();
    }

    this.scheduleNextTick();
  }

  private updateLocalPlayer(dt: number, now: number): void {
    const me = this.latestSnapshot?.players.find((p) => p.id === this.localPlayerId);
    const nowEpoch = Date.now();
    const isDead = me ? me.eliminated || me.deadUntil > nowEpoch : false;
    const isRoundEnd =
      this.latestSnapshot?.mode === 'tactical' &&
      this.latestSnapshot?.tactical?.roundPhase === 'round_end';

    const mapDef = getMapDefinition(this.currentMapId);

    if (this.phase === 'playing' && !isDead && !isRoundEnd && dt > 0) {
      // Keyboard yaw turning with ArrowLeft / ArrowRight (Q/E Peek · X Gadget · F Interact · G Breach)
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
      const sprinting =
        !this.crouching &&
        !this.rappelling &&
        !slowed &&
        (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint);

      if ((sprinting && moveFwd > 0.25) || this.rappelling) {
        this.targetLean = 0;
      }

      const activeAnchor = this.rappelling
        ? mapDef.rappels.find((r) => r.id === this.rappelAnchorId) ?? null
        : null;

      if (activeAnchor) {
        // Exterior Rappel Ascend / Descend on Facade Cable
        this.crouching = false;
        this.targetLean = 0;
        this.grounded = false;
        this.vx = 0;
        this.vz = 0;
        const climbDir = moveFwd;
        this.py += climbDir * RAPPEL_CLIMB_SPEED * dt;

        if (this.py >= activeAnchor.topY - 0.06 && (climbDir > 0.3 || now < this.jumpBufferUntil)) {
          // Vault onto 2F Balcony / Terrace Ledge
          this.px = activeAnchor.topX;
          this.py = activeAnchor.topY;
          this.pz = activeAnchor.topZ;
          this.rappelling = false;
          this.rappelAnchorId = null;
          this.vy = 0;
          this.grounded = true;
          this.jumpBufferUntil = 0;
          soundEngine.playRappel(false);
        } else if (this.py <= activeAnchor.bottomY + 0.04 && climbDir < -0.3) {
          this.py = activeAnchor.bottomY;
          this.rappelling = false;
          this.rappelAnchorId = null;
          this.grounded = true;
          soundEngine.playRappel(false);
        } else if (now < this.jumpBufferUntil) {
          // Kick off wall mid-climb
          this.rappelling = false;
          this.rappelAnchorId = null;
          this.vy = JUMP_VELOCITY * 0.72;
          this.jumpBufferUntil = 0;
          soundEngine.playRappel(false);
        } else {
          this.py = Math.max(activeAnchor.bottomY, Math.min(activeAnchor.topY, this.py));
          this.px = activeAnchor.x;
          this.pz = activeAnchor.z;
          this.localWalkDist += Math.abs(climbDir) * RAPPEL_CLIMB_SPEED * dt;
        }
      } else {
        this.rappelling = false;
        this.rappelAnchorId = null;

        const opSpeedMult = me ? OPERATORS[me.operatorId]?.speedMultiplier ?? 1 : 1;
        const crouchMult = this.crouching ? CROUCH_SPEED_MULTIPLIER : 1;
        const slowMult = slowed ? 0.55 : 1;
        const shieldMult =
          me && me.operatorId === 'bulwark' && me.shieldActiveUntil > nowEpoch ? 0.74 : 1;

        const speed =
          BASE_MOVE_SPEED *
          opSpeedMult *
          crouchMult *
          slowMult *
          shieldMult *
          (sprinting && moveFwd > 0.25 ? SPRINT_MULTIPLIER : 1);

        const fwdX = -Math.sin(this.yaw);
        const fwdZ = -Math.cos(this.yaw);
        const rightX = Math.cos(this.yaw);
        const rightZ = -Math.sin(this.yaw);

        const wishX = fwdX * moveFwd + rightX * moveRight;
        const wishZ = fwdZ * moveFwd + rightZ * moveRight;
        const wishLen = Math.hypot(wishX, wishZ);
        const analogMag = Math.min(1, Math.hypot(moveFwd, moveRight));

        if (wishLen > 0.01) {
          this.vx = (wishX / wishLen) * speed * analogMag;
          this.vz = (wishZ / wishLen) * speed * analogMag;
        } else {
          const damp = Math.exp(-14 * dt);
          this.vx *= damp;
          this.vz *= damp;
        }

        if (this.grounded) {
          this.coyoteUntil = now + 100;
        }
        if (!slowed && now < this.jumpBufferUntil && now < this.coyoteUntil) {
          this.crouching = false;
          this.vy = JUMP_VELOCITY;
          this.grounded = false;
          this.coyoteUntil = 0;
          this.jumpBufferUntil = 0;
        }

        const prevVy = this.vy;
        const wasGrounded = this.grounded;
        this.vy -= GRAVITY * dt;
        const nextX = this.px + this.vx * dt;
        const nextZ = this.pz + this.vz * dt;
        const resolved = resolveHorizontalCollision(
          nextX,
          this.py,
          nextZ,
          undefined,
          mapDef.boxes,
          this.brokenIds
        );
        let clampedX = resolved.x;
        let clampedZ = resolved.z;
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

        const movedDist = Math.hypot(clampedX - this.px, clampedZ - this.pz);
        this.px = clampedX;
        this.pz = clampedZ;

        this.py += this.vy * dt;
        const floorY = groundHeightAt(this.px, this.pz, this.py, mapDef.boxes, mapDef.ramps);
        if (this.py <= floorY) {
          if (!wasGrounded && prevVy < -3.5) {
            this.landingDip = Math.min(0.14, Math.abs(prevVy) * 0.011);
          }
          this.py = floorY;
          this.vy = 0;
          this.grounded = true;
        } else {
          this.grounded = false;
        }

        const isCloaked = Boolean(me && me.cloakUntil > nowEpoch);
        if (!this.crouching && !isCloaked && this.grounded && movedDist > 0.005) {
          this.localWalkDist += movedDist;
          if (this.localWalkDist - this.lastFootstepDist > 2.35) {
            this.lastFootstepDist = this.localWalkDist;
            soundEngine.playFootstep();
          }
        }
      }

      // Smooth strafe camera tilt
      this.strafeRoll = THREE.MathUtils.damp(this.strafeRoll, moveRight * -0.022, 12, dt);

      // Continuous fire if holding mouse button or touch Fire button
      if (this.mouseDown || this.touchFiring) {
        this.tryFireWeapon();
      }

      // FOV widening on sprint + impact punch
      const targetFov = (sprinting && moveFwd > 0.25 ? 81 : 76) + this.hitFovKick;
      if (Math.abs(this.camera.fov - targetFov) > 0.08) {
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 14, dt);
        this.camera.updateProjectionMatrix();
      }

      // 20Hz state sync to WebSocket server
      if (now - this.lastSyncAt > 50) {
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
          lean: Number(this.leanAmount.toFixed(3)),
          rappelling: this.rappelling,
          rappelAnchorId: this.rappelAnchorId,
        });
      }
    }

    const stepDt = Math.max(0.001, dt || 0.016);
    const activeTargetLean = isDead || isRoundEnd || this.rappelling ? 0 : this.targetLean;
    this.leanAmount = THREE.MathUtils.damp(this.leanAmount, activeTargetLean, 16, stepDt);
    if (Math.abs(this.leanAmount) < 0.001 && activeTargetLean === 0) {
      this.leanAmount = 0;
    }

    const targetEyeH = this.crouching ? PLAYER_CROUCH_EYE_HEIGHT : PLAYER_EYE_HEIGHT;
    this.smoothEyeHeight = THREE.MathUtils.damp(
      this.smoothEyeHeight,
      targetEyeH,
      16,
      stepDt
    );

    const leanOff = computeLeanCameraOffset(
      this.px,
      this.py,
      this.pz,
      this.yaw,
      isDead ? 0 : this.leanAmount,
      this.smoothEyeHeight,
      mapDef.boxes,
      this.brokenIds
    );

    // Apply camera position + peek lean + harmonic trauma shake + gait headbob + landing dip
    const shake = sampleCameraShake(this.trauma, now * 0.001, this.shakePhase);
    this.hudShakeX = shake.hudX;
    this.hudShakeY = shake.hudY;
    this.hudShakeRot = shake.hudRotDeg;
    const bob = this.grounded && !this.crouching ? Math.sin(this.localWalkDist * 2.4) * 0.045 : 0;

    this.camera.position.set(
      this.px + leanOff.x,
      this.py + (isDead ? 0.45 : this.smoothEyeHeight + leanOff.y + bob - this.landingDip),
      this.pz + leanOff.z
    );
    _euler.set(
      this.pitch + shake.pitchOffset - this.landingDip * 0.18,
      this.yaw + shake.yawOffset,
      (isDead ? 0.35 : this.strafeRoll + this.leanAmount * -LEAN_MAX_ROLL_RAD) + shake.rollOffset,
      'YXZ'
    );
    this.camera.quaternion.setFromEuler(_euler);

    if (this.blaster) {
      this.blaster.root.visible = !isDead && this.phase === 'playing';
      const isReloading = Boolean(me && me.reloadingUntil > nowEpoch);
      this.reloadAnim = THREE.MathUtils.damp(this.reloadAnim, isReloading ? 1 : 0, 14, stepDt);
      const vm = computeViewmodelTransform({
        walkDist: this.localWalkDist,
        recoil: this.weaponRecoil,
        reloadProgress: this.reloadAnim,
        swapProgress: this.weaponSwapProgress,
        lookSwayX: this.lookSwayX,
        lookSwayY: this.lookSwayY,
        landingDip: this.landingDip,
        lean: isDead ? 0 : this.leanAmount,
      });
      this.blaster.root.position.set(vm.x, vm.y, vm.z);
      this.blaster.root.rotation.set(vm.rotX, vm.rotY, vm.rotZ);
      for (const m of this.blaster.coreMaterials) {
        m.emissiveIntensity = vm.coreIntensity;
      }
    }
  }

  private computeNearPrompt(me: PlayerState | undefined, nowEpoch: number): string | null {
    if (!me || me.eliminated || me.deadUntil > nowEpoch) return null;
    if (!this.latestSnapshot) return null;

    const mapDef = getMapDefinition(this.currentMapId);

    if (this.rappelling) {
      return 'RAPPELLING · W/S Climb · Space Vault · [F] Detach';
    }

    // Check friendly tactical vest crate nearby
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

    if (this.latestSnapshot.mode === 'tactical' && this.latestSnapshot.tactical) {
      const tac = this.latestSnapshot.tactical;
      if (tac.roundPhase === 'action') {
        if (!tac.plantedSiteId && me.team === tac.attackingTeam) {
          const site = findObjectiveSiteAt(this.px, this.py, this.pz, mapDef.objectiveSites);
          if (site) {
            return me.jammedUntil > nowEpoch
              ? 'JAMMED — Clear Disruptor Node'
              : `Hold [F] Plant Breach Charge (${site.label})`;
          }
        } else if (tac.plantedSiteId && tac.plantPos && me.team === tac.defendingTeam) {
          const d = Math.hypot(this.px - tac.plantPos[0], this.pz - tac.plantPos[2]);
          if (d <= 3.8 && Math.abs(this.py - tac.plantPos[1]) <= 1.8) {
            return 'Hold [F] Defuse Breach Charge';
          }
        }
      }
    }

    const rappel = findNearbyRappelAnchor(this.px, this.py, this.pz, mapDef.rappels);
    if (rappel) {
      return `[F] Attach Rappel (${rappel.label})`;
    }
    return null;
  }

  private pushHudFrame(): void {
    const me = this.latestSnapshot?.players.find((p) => p.id === this.localPlayerId);
    const nowEpoch = Date.now();
    const spec = WEAPONS[this.currentWeapon];
    const deadUntil = me?.deadUntil ?? 0;
    const eliminated = Boolean(me?.eliminated);
    const alive = !eliminated && deadUntil <= nowEpoch;

    this.callbacks.onHudUpdate({
      mapId: this.currentMapId,
      hp: me?.hp ?? 100,
      maxHp: me?.maxHp ?? 100,
      shield: me?.shield ?? 50,
      maxShield: me?.maxShield ?? 50,
      energy: me?.energy ?? spec.maxEnergy,
      maxEnergy: spec.maxEnergy,
      reloading: me ? me.reloadingUntil > nowEpoch : false,
      overcharged: me ? me.overchargeUntil > nowEpoch : false,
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
      operatorId: me?.operatorId ?? this.lastOperatorId,
      gadgetCharges: me?.gadgetCharges ?? 0,
      maxGadgetCharges: me?.maxGadgetCharges ?? 2,
      gadgetCooldownSec:
        me && me.gadgetCooldownUntil > nowEpoch
          ? Math.max(0, Number(((me.gadgetCooldownUntil - nowEpoch) / 1000).toFixed(1)))
          : 0,
      breachCharges: me?.breachCharges ?? 2,
      maxBreachCharges: me?.maxBreachCharges ?? 2,
      breachCooldownSec:
        me && me.breachCooldownUntil > nowEpoch
          ? Math.max(0, Number(((me.breachCooldownUntil - nowEpoch) / 1000).toFixed(1)))
          : 0,
      crouching: this.crouching,
      lean: Number(this.leanAmount.toFixed(3)),
      leanTarget: this.targetLean,
      rappelling: this.rappelling,
      shieldActive: Boolean(me && me.shieldActiveUntil > nowEpoch && me.shieldDurability > 0),
      shieldDurability: me?.shieldDurability ?? 0,
      cloaked: Boolean(me && me.cloakUntil > nowEpoch),
      jammed: Boolean(me && me.jammedUntil > nowEpoch),
      slowed: Boolean(me && me.slowedUntil > nowEpoch),
      revealed: Boolean(me && me.revealedUntil > nowEpoch),
      vestArmor: Boolean(me?.vestArmor),
      nearPrompt: this.computeNearPrompt(me, nowEpoch),
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.unbindEvents();
    this.tacticalWorld.dispose();
    this.arenaBuild.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

void _up;
