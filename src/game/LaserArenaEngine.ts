import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BASE_MOVE_SPEED,
  GRAVITY,
  JUMP_VELOCITY,
  PLAYER_EYE_HEIGHT,
  SPRINT_MULTIPLIER,
  groundHeightAt,
  resolveHorizontalCollision,
} from '../shared/arena.ts';
import {
  WEAPONS,
  type BeamEvent,
  type EliminationEvent,
  type GamePhase,
  type MatchSnapshot,
  type PickupKind,
  type PlayerState,
  type TeamId,
  type WeaponId,
} from '../shared/types.ts';
import { soundEngine } from './audio.ts';
import {
  TEAM_COLORS,
  buildArenaScene,
  buildBlasterViewModel,
  buildCombatantRig,
  buildPickupRig,
  setDetailedModelsEnabled,
  type BlasterViewModel,
  type CombatantRig,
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
  stridePhase: number;
  hitFlashUntil: number;
  koStartAt: number;
  wasDead: boolean;
}

export interface EngineHudFrame {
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
  damageFlashAlpha: number;
  alive: boolean;
  respawnSec: number;
  localX: number;
  localZ: number;
  localYaw: number;
  kills: number;
  deaths: number;
  score: number;
  team: TeamId;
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
  }) => void;
  onReloadCommand: () => void;
  onContextLoss?: (lost: boolean) => void;
}

const MAX_BEAMS = 40;
const MAX_PARTICLES = 160;

export class LaserArenaEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private frameId = 0;
  private disposed = false;

  private arenaBuild: ReturnType<typeof buildArenaScene>;
  private blaster: BlasterViewModel | null = null;
  private blasterTeam: TeamId = 'cobalt';
  private remoteVisuals = new Map<string, RemoteVisual>();
  private pickupMeshes = new Map<string, THREE.Group>();
  private beamPool: PooledBeam[] = [];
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
  private grounded = true;
  private coyoteUntil = 0;
  private jumpBufferUntil = 0;
  private localWalkDist = 0;
  private lastFootstepDist = 0;
  private wasLocalDead = false;
  private lastLocalMatchId = 0;

  // Weapon & feedback
  private currentWeapon: WeaponId = 'pulse';
  private localLastFireAt = 0;
  private weaponRecoil = 0;
  private hitstopUntil = 0;
  private trauma = 0;
  private hitmarkerAlpha = 0;
  private hitmarkerLethal = false;
  private damageFlashAlpha = 0;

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
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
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
    this.scene.background = new THREE.Color(0x090d14);
    this.scene.fog = new THREE.FogExp2(0x090d14, 0.0145);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(76, width / height, 0.1, 160);
    this.scene.add(this.camera);

    // Three-point + warm/cool stadium lighting rig
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x111827, 0.92);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffe7c7, 1.35);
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

    // Build Arena
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.arenaBuild = buildArenaScene(this.scene, maxAniso);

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
      this.beamPool.push({ mesh, mat, expiresAt: 0, duration: 0.16 });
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
    } else if (e.code === 'KeyF') {
      this.tryFireWeapon();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'Space' && this.vy > 0) {
      // Variable jump cut
      this.vy *= 0.48;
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
  }

  public selectWeapon(weapon: WeaponId): void {
    this.currentWeapon = weapon;
    this.weaponRecoil = 0.05;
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
    if (this.blaster && phase === 'title') {
      this.blaster.root.visible = false;
    }
  }

  public setLocalPlayerId(id: string): void {
    this.localPlayerId = id;
  }

  public ingestSnapshot(snapshot: MatchSnapshot): void {
    this.latestSnapshot = snapshot;

    // Sync local player on spawn, respawn, or new match
    if (this.localPlayerId) {
      const me = snapshot.players.find((p) => p.id === this.localPlayerId);
      if (me) {
        if (me.team !== this.blasterTeam) {
          this.attachBlaster(me.team);
        }
        if (this.lastLocalMatchId !== snapshot.matchId) {
          this.lastLocalMatchId = snapshot.matchId;
          this.px = me.x;
          this.py = me.y;
          this.pz = me.z;
          this.yaw = me.yaw;
          this.pitch = me.pitch;
          this.vy = 0;
        }
        const isDead = me.deadUntil > Date.now();
        if (this.wasLocalDead && !isDead) {
          // Just respawned! Snap to spawn point facing center
          this.px = me.x;
          this.py = me.y;
          this.pz = me.z;
          this.yaw = me.yaw;
          this.pitch = 0;
          this.vy = 0;
        }
        this.wasLocalDead = isDead;
      }
    }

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
          stridePhase: 0,
          hitFlashUntil: 0,
          koStartAt: 0,
          wasDead: false,
        };
        this.remoteVisuals.set(p.id, vis);
      }

      vis.targetX = p.x;
      vis.targetY = p.y;
      vis.targetZ = p.z;
      vis.targetYaw = p.yaw;

      const isDead = p.deadUntil > Date.now();
      if (isDead && !vis.wasDead) {
        vis.koStartAt = performance.now();
      } else if (!isDead && vis.wasDead) {
        vis.currX = p.x;
        vis.currY = p.y;
        vis.currZ = p.z;
        vis.rig.root.rotation.set(0, p.yaw, 0);
        vis.rig.root.scale.setScalar(1);
        vis.rig.root.visible = true;
      }
      vis.wasDead = isDead;

      vis.rig.shieldRing.visible = p.invulnUntil > Date.now() && !isDead;
      vis.rig.windupOrb.visible = p.windupUntil > Date.now() && !isDead;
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
    slot.mesh.scale.set(radius, radius, dist);

    const color =
      beam.weapon === 'rail'
        ? beam.team === 'cobalt'
          ? 0x67e8f9
          : 0xfda4af
        : TEAM_COLORS[beam.team].hex;
    slot.mat.color.setHex(color);
    slot.mat.opacity = 0.95;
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
    lethal: boolean
  ): void {
    if (attackerId === this.localPlayerId) {
      this.hitmarkerAlpha = 1;
      this.hitmarkerLethal = lethal;
      soundEngine.playHitmarker(lethal);
      if (lethal) {
        this.hitstopUntil = performance.now() + 45;
        this.trauma = Math.min(1, this.trauma + 0.32);
      }
    }
    if (targetId === this.localPlayerId) {
      this.damageFlashAlpha = 0.85;
      this.trauma = Math.min(1, this.trauma + (lethal ? 0.65 : 0.35));
      soundEngine.playDamaged();
    } else {
      const vis = this.remoteVisuals.get(targetId);
      if (vis) {
        vis.hitFlashUntil = performance.now() + 60;
      }
    }
  }

  public handlePickupEvent(playerId: string, kind: PickupKind): void {
    if (playerId === this.localPlayerId) {
      soundEngine.playPickup(kind);
    }
  }

  public handleEliminationEvent(_ev: EliminationEvent): void {
    // Visual particles & audio handled via hit/beam events
  }

  private emitParticles(x: number, y: number, z: number, count: number, hexColor: number): void {
    const col = new THREE.Color(hexColor);
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = (Math.random() - 0.5) * 8;
      p.vy = Math.random() * 5 + 1;
      p.vz = (Math.random() - 0.5) * 8;
      p.maxLife = 0.25 + Math.random() * 0.25;
      p.life = p.maxLife;
      p.r = col.r;
      p.g = col.g;
      p.b = col.b;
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

    // Compute exact camera ray origin & forward direction
    _euler.set(this.pitch, this.yaw, 0, 'YXZ');
    _v1.set(0, 0, -1).applyEuler(_euler).normalize();
    const ox = this.px;
    const oy = this.py + PLAYER_EYE_HEIGHT;
    const oz = this.pz;

    this.callbacks.onShootCommand([ox, oy, oz], [_v1.x, _v1.y, _v1.z], this.currentWeapon);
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

    // Spin central prism spire monument & pickups
    this.arenaBuild.prismCore.rotation.y += dt * 0.75;
    this.arenaBuild.prismCore.position.y = 5.2 + Math.sin(now * 0.002) * 0.28;
    for (const pk of this.pickupMeshes.values()) {
      const crystal = pk.getObjectByName('crystal');
      const ring = pk.getObjectByName('ring');
      if (crystal && crystal.visible) {
        crystal.rotation.y += dt * 1.8;
        crystal.position.y = 0.85 + Math.sin(now * 0.0035) * 0.12;
      }
      if (ring && ring.visible) {
        ring.rotation.z += dt * 2.2;
      }
    }

    // Update remote combatants
    const interp = 1 - Math.exp(-16 * dt);
    const nowEpoch = Date.now();
    for (const vis of this.remoteVisuals.values()) {
      const snapPlayer = this.latestSnapshot?.players.find((p) => p.id === vis.id);
      const isDead = snapPlayer ? snapPlayer.deadUntil > nowEpoch : false;

      if (isDead) {
        const koElapsed = (now - vis.koStartAt) / 1000;
        if (koElapsed < 0.35) {
          const t = koElapsed / 0.35;
          vis.rig.root.rotation.x = t * (Math.PI / 2);
          vis.rig.root.scale.setScalar(1 - t * 0.4);
        } else {
          vis.rig.root.visible = false;
        }
        continue;
      }

      vis.rig.root.visible = true;
      vis.rig.root.rotation.x = 0;
      vis.rig.root.scale.setScalar(1);

      const dx = vis.targetX - vis.currX;
      const dz = vis.targetZ - vis.currZ;
      vis.currX += dx * interp;
      vis.currY += (vis.targetY - vis.currY) * interp;
      vis.currZ += dz * interp;

      // Shortest-angle yaw interpolation
      let dyaw = vis.targetYaw - vis.currYaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      vis.currYaw += dyaw * interp;

      vis.rig.root.position.set(vis.currX, vis.currY, vis.currZ);
      vis.rig.root.rotation.y = vis.currYaw;

      const stepDist = Math.hypot(dx, dz);
      vis.stridePhase += stepDist * 3.8;
      const swing = Math.sin(vis.stridePhase) * Math.min(0.55, stepDist * 4.5);
      vis.rig.legL.rotation.x = swing;
      vis.rig.legR.rotation.x = -swing;

      const flashOn = now < vis.hitFlashUntil;
      for (const m of vis.rig.hitFlashMaterials) {
        const isArmor = m === vis.rig.hitFlashMaterials[0];
        m.emissive.setHex(flashOn ? 0xfef3c7 : isArmor ? 0x000000 : TEAM_COLORS[vis.team].emissive);
        m.emissiveIntensity = flashOn ? (isArmor ? 0.65 : 1.9) : isArmor ? 0 : 1.25;
      }
    }

    // Update Local Player Physics & Camera
    if (this.phase === 'title') {
      this.titleOrbitAngle += dt * 0.18;
      const r = 30;
      this.camera.position.set(
        Math.cos(this.titleOrbitAngle) * r,
        10.5 + Math.sin(this.titleOrbitAngle * 0.7) * 1.5,
        Math.sin(this.titleOrbitAngle) * r
      );
      this.camera.lookAt(0, 3.2, 0);
      if (this.blaster) this.blaster.root.visible = false;
    } else if (this.phase === 'playing' || this.phase === 'paused' || this.phase === 'gameover') {
      this.updateLocalPlayer(simDt, now);
    }

    // Update Beam Pool
    for (const b of this.beamPool) {
      if (!b.mesh.visible) continue;
      const remaining = b.expiresAt - now;
      if (remaining <= 0) {
        b.mesh.visible = false;
      } else {
        b.mat.opacity = Math.max(0, remaining / b.duration);
      }
    }

    // Update Pooled Particles
    let anyParticles = false;
    const zeroScale = _v1.set(0, 0, 0);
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
        p.vy -= 14 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        const s = Math.max(0.05, p.life / p.maxLife);
        _v2.set(p.x, p.y, p.z);
        _v3.set(s, s, s);
        _mat4.compose(_v2, _quat.identity(), _v3);
        this.particleMesh.setMatrixAt(i, _mat4);
        _color.setRGB(p.r, p.g, p.b);
        this.particleMesh.setColorAt(i, _color);
      }
    }
    if (anyParticles) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }

    // Decay HUD feedback alphas
    this.hitmarkerAlpha = Math.max(0, this.hitmarkerAlpha - dt * 5.2);
    this.damageFlashAlpha = Math.max(0, this.damageFlashAlpha - dt * 3.2);
    this.trauma = Math.max(0, this.trauma - dt * 2.4);
    this.weaponRecoil = Math.max(0, this.weaponRecoil - dt * 0.55);

    this.renderer.render(this.scene, this.camera);

    // Throttled HUD sync (~15Hz max)
    if (this.phase === 'playing' && now - this.lastHudPushAt > 66) {
      this.lastHudPushAt = now;
      this.pushHudFrame();
    }

    this.scheduleNextTick();
  }

  private updateLocalPlayer(dt: number, now: number): void {
    const me = this.latestSnapshot?.players.find((p) => p.id === this.localPlayerId);
    const nowEpoch = Date.now();
    const isDead = me ? me.deadUntil > nowEpoch : false;

    if (this.phase === 'playing' && !isDead && dt > 0) {
      // Keyboard yaw turning with Q/E or ArrowLeft/ArrowRight
      const turnSpeed = 2.15;
      if (this.keys.has('KeyQ') || this.keys.has('ArrowLeft')) this.yaw += turnSpeed * dt;
      if (this.keys.has('KeyE') || this.keys.has('ArrowRight')) this.yaw -= turnSpeed * dt;

      let moveFwd = 0;
      let moveRight = 0;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveFwd += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveFwd -= 1;
      if (this.keys.has('KeyD')) moveRight += 1;
      if (this.keys.has('KeyA')) moveRight -= 1;

      const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
      const speed = BASE_MOVE_SPEED * (sprinting && moveFwd > 0 ? SPRINT_MULTIPLIER : 1);

      const fwdX = -Math.sin(this.yaw);
      const fwdZ = -Math.cos(this.yaw);
      const rightX = Math.cos(this.yaw);
      const rightZ = -Math.sin(this.yaw);

      const wishX = fwdX * moveFwd + rightX * moveRight;
      const wishZ = fwdZ * moveFwd + rightZ * moveRight;
      const wishLen = Math.hypot(wishX, wishZ);

      if (wishLen > 0.01) {
        this.vx = (wishX / wishLen) * speed;
        this.vz = (wishZ / wishLen) * speed;
      } else {
        const damp = Math.exp(-14 * dt);
        this.vx *= damp;
        this.vz *= damp;
      }

      // Jump with coyote time & buffering
      if (this.grounded) {
        this.coyoteUntil = now + 100;
      }
      if (now < this.jumpBufferUntil && now < this.coyoteUntil) {
        this.vy = JUMP_VELOCITY;
        this.grounded = false;
        this.coyoteUntil = 0;
        this.jumpBufferUntil = 0;
      }

      this.vy -= GRAVITY * dt;
      const nextX = this.px + this.vx * dt;
      const nextZ = this.pz + this.vz * dt;
      const resolved = resolveHorizontalCollision(nextX, this.py, nextZ);
      const movedDist = Math.hypot(resolved.x - this.px, resolved.z - this.pz);
      this.px = resolved.x;
      this.pz = resolved.z;

      this.py += this.vy * dt;
      const floorY = groundHeightAt(this.px, this.pz, this.py);
      if (this.py <= floorY) {
        this.py = floorY;
        this.vy = 0;
        this.grounded = true;
      } else {
        this.grounded = false;
      }

      if (this.grounded && movedDist > 0.005) {
        this.localWalkDist += movedDist;
        if (this.localWalkDist - this.lastFootstepDist > 2.35) {
          this.lastFootstepDist = this.localWalkDist;
          soundEngine.playFootstep();
        }
      }

      // Continuous fire if holding mouse button or F
      if (this.mouseDown || this.keys.has('KeyF')) {
        this.tryFireWeapon();
      }

      // FOV widening on sprint
      const targetFov = sprinting && moveFwd > 0 ? 82 : 76;
      if (Math.abs(this.camera.fov - targetFov) > 0.1) {
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 10, dt);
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
        });
      }
    }

    // Apply camera position + decaying trauma shake + gait headbob
    const shake = this.trauma * this.trauma;
    const shakeYaw = (Math.random() - 0.5) * 0.045 * shake;
    const shakePitch = (Math.random() - 0.5) * 0.045 * shake;
    const bob = this.grounded ? Math.sin(this.localWalkDist * 2.4) * 0.045 : 0;

    this.camera.position.set(this.px, this.py + (isDead ? 0.45 : PLAYER_EYE_HEIGHT + bob), this.pz);
    _euler.set(this.pitch + shakePitch, this.yaw + shakeYaw, isDead ? 0.35 : 0, 'YXZ');
    this.camera.quaternion.setFromEuler(_euler);

    if (this.blaster) {
      this.blaster.root.visible = !isDead && this.phase === 'playing';
      const swayX = Math.cos(this.localWalkDist * 1.2) * 0.012;
      const swayY = Math.abs(Math.sin(this.localWalkDist * 2.4)) * -0.012;
      const reloadDip = me && me.reloadingUntil > nowEpoch ? -0.14 : 0;
      this.blaster.root.position.set(
        0.28 + swayX,
        -0.24 + swayY + reloadDip,
        -0.45 + this.weaponRecoil
      );
      this.blaster.root.rotation.x = this.weaponRecoil * 1.35 + (reloadDip < 0 ? -0.45 : 0);
    }
  }

  private pushHudFrame(): void {
    const me = this.latestSnapshot?.players.find((p) => p.id === this.localPlayerId);
    const nowEpoch = Date.now();
    const spec = WEAPONS[this.currentWeapon];
    const deadUntil = me?.deadUntil ?? 0;
    const alive = deadUntil <= nowEpoch;

    this.callbacks.onHudUpdate({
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
      damageFlashAlpha: this.damageFlashAlpha,
      alive,
      respawnSec: alive ? 0 : Math.ceil((deadUntil - nowEpoch) / 1000),
      localX: this.px,
      localZ: this.pz,
      localYaw: this.yaw,
      kills: me?.kills ?? 0,
      deaths: me?.deaths ?? 0,
      score: me?.score ?? 0,
      team: me?.team ?? 'cobalt',
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.unbindEvents();
    this.arenaBuild.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

void _up;
