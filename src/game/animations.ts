import type { WeaponId } from '../shared/types.ts';
import {
  LEAN_DROP_Y,
  LEAN_MAX_LATERAL,
  PLAYER_CROUCH_EYE_HEIGHT,
  PLAYER_EYE_HEIGHT,
  PLAYER_PRONE_EYE_HEIGHT,
} from '../shared/arena.ts';

export const ALL_COMBATANT_POSES = [
  'idle',
  'walk',
  'sprint',
  'crouch',
  'prone',
  'lean',
  'vault',
  'rappel',
  'aim',
  'fire',
  'reload',
  'weapon_swap',
  'melee',
  'throw',
  'deploy',
  'reinforce',
  'barricade',
  'plant',
  'defuse',
  'dbno_crawl',
  'revive',
  'death',
] as const;

export type CombatantPoseId = (typeof ALL_COMBATANT_POSES)[number];

export type CombatantActionPose =
  | 'none'
  | 'vault'
  | 'aim'
  | 'fire'
  | 'reload'
  | 'weapon_swap'
  | 'melee'
  | 'throw'
  | 'deploy'
  | 'reinforce'
  | 'barricade'
  | 'plant'
  | 'defuse'
  | 'dbno_crawl'
  | 'revive';

export interface ViewmodelMotionInput {
  walkDist: number;
  recoil: number;
  reloadProgress: number; // 0 = ready, 1 = full dip (legacy/blended weight)
  swapProgress: number; // 0 = just swapped, 1 = settled
  lookSwayX: number;
  lookSwayY: number;
  landingDip: number;
  lean?: number; // -1 = peek left, 0 = center, +1 = peek right
  crouching?: boolean;
  prone?: boolean;
  timeSec?: number; // elapsed seconds for organic idle breathing
  sprintFactor?: number; // 0 = walk/idle, 1 = full sprint cant
  moveSpeedFactor?: number; // 0..1 normalized ground speed
  reloadPhase?: number; // 0..1 normalized multi-stage reload timeline (0 = inactive)
  gadgetKick?: number; // 0..1 tactical throw/deploy impulse
  rappelFactor?: number; // 0..1 active rappel climb sway
  adsFactor?: number; // 0 = hipfire, 1 = full Aim Down Sights optic alignment
  weapon?: WeaponId;
}

export interface ViewmodelTransform {
  x: number;
  y: number;
  z: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  coreIntensity: number;
  boltOffsetZ: number;
  magOffsetY: number;
  magRotX: number;
  ventGlow: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-5, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function computeViewmodelTransform(input: ViewmodelMotionInput): ViewmodelTransform {
  const {
    walkDist,
    recoil,
    reloadProgress,
    swapProgress,
    lookSwayX,
    lookSwayY,
    landingDip,
    lean = 0,
    crouching = false,
    prone = false,
    timeSec = 0,
    sprintFactor = 0,
    moveSpeedFactor,
    reloadPhase = 0,
    gadgetKick = 0,
    rappelFactor = 0,
    adsFactor = 0,
    weapon = 'pulse',
  } = input;

  const clampedLean = Math.max(-1, Math.min(1, lean));
  const sprint = clamp01(sprintFactor);
  const rappel = clamp01(rappelFactor);
  const gadget = clamp01(gadgetKick);
  const swapT = clamp01(swapProgress);
  // Effective ADS weight smoothly suppressed during sprint, reload, rappel, or weapon draw
  const rawAds = clamp01(adsFactor) * (1 - sprint) * (1 - clamp01(reloadProgress)) * (1 - rappel) * swapT;
  const ads = rawAds * rawAds * (3 - 2 * rawAds); // smoothstep S-curve for tactile R6 cheek-weld
  const adsCalm = 1 - ads * 0.78;

  // Crisp ease-out-back overshoot on weapon draw so swapping feels tactile & snappy
  const swapInv = 1 - swapT;
  const swapEase = 1 - swapInv * swapInv * swapInv;
  const swapOvershoot = Math.sin(swapT * Math.PI) * (1 - swapT) * 0.04;
  const swapDip = (1 - swapEase) * -0.22 + swapOvershoot;
  const swapRoll = (1 - swapEase) * 0.44;
  const swapPitch = (1 - swapEase) * -0.42;

  // Weapon-specific handling profile (tighter vertical kick & sharper straight-back impulse when ADS)
  const baseRecoilPitch = weapon === 'scatter' ? 2.05 : weapon === 'rail' ? 1.65 : 1.45;
  const recoilPitchScale = baseRecoilPitch * (1 - ads * 0.45);
  const baseRecoilBack = weapon === 'scatter' ? 1.35 : weapon === 'rail' ? 1.15 : 1.0;
  const recoilBackScale = baseRecoilBack * (1 + ads * 0.25);
  const recoilRollJitter =
    recoil > 0.001
      ? Math.sin(walkDist * 9 + timeSec * 42) * recoil * (weapon === 'scatter' ? 0.45 : 0.22) * (1 - ads * 0.65)
      : 0;

  // Organic idle breathing (zero when timeSec === 0 for deterministic baseline)
  const breathAmp = (prone ? 0.45 : crouching ? 0.7 : 1.0) * (1 - sprint * 0.6) * adsCalm;
  const breathX = timeSec > 0 ? Math.sin(timeSec * 1.45) * 0.0028 * breathAmp : 0;
  const breathY = timeSec > 0 ? Math.sin(timeSec * 2.9) * 0.0036 * breathAmp : 0;
  const breathRotX = timeSec > 0 ? Math.cos(timeSec * 1.45) * 0.008 * breathAmp : 0;

  // Figure-8 locomotion bob (amplified during sprint, damped during crouch/prone/ADS)
  const speedWeight = moveSpeedFactor !== undefined ? clamp01(moveSpeedFactor) : 1;
  const stanceBobAmp = prone ? 0.52 : crouching ? 0.74 : 1;
  const bobAmp = stanceBobAmp * (0.4 + speedWeight * 0.6) * (1 + sprint * 0.55) * adsCalm;
  const fig8X = Math.cos(walkDist * 1.2) * 0.014 * bobAmp;
  const fig8Y = Math.abs(Math.sin(walkDist * 2.4)) * -0.015 * bobAmp;
  const fig8Roll = Math.sin(walkDist * 1.2) * 0.038 * bobAmp * (0.5 + sprint * 1.2);

  // Sprint tactical high-ready cant across chest
  const sprintX = sprint * -0.078;
  const sprintY = sprint * -0.048;
  const sprintZ = sprint * 0.035;
  const sprintRotX = sprint * -0.22;
  const sprintRotY = sprint * 0.44;
  const sprintRotZ = sprint * 0.26;

  // Rappel climbing rhythm
  const rappelWave = rappel > 0.01 ? Math.sin(timeSec * 7.5) * rappel : 0;
  const rappelX = rappel * -0.04 + rappelWave * 0.018;
  const rappelY = rappel * -0.06 + Math.abs(rappelWave) * 0.016;
  const rappelRotX = rappel * 0.24;
  const rappelRotZ = rappel * 0.18 + rappelWave * 0.08;

  // Gadget / breach deploy left-hand dip
  const gadgetDip = Math.sin(gadget * Math.PI) * -0.11;
  const gadgetRotX = Math.sin(gadget * Math.PI) * 0.28;
  const gadgetRotZ = Math.sin(gadget * Math.PI) * -0.24;

  // Multi-stage tactical reload choreography (when reloadPhase > 0) OR smooth reloadProgress fallback
  let reloadX = reloadProgress * 0.04;
  let reloadY = reloadProgress * -0.15;
  let reloadZ = reloadProgress * 0.06;
  let reloadRotX = reloadProgress * -0.48;
  let reloadRotY = reloadProgress * -0.28;
  let reloadRotZ = reloadProgress * 0.24;
  let boltReloadZ = reloadProgress * 0.065;
  let magOffsetY = reloadProgress * -0.11;
  let magRotX = reloadProgress * 0.28;
  let ventGlow = reloadProgress * 0.85;

  if (reloadPhase > 0.001) {
    const p = clamp01(reloadPhase);
    // Stage 1 (0..0.22): Cant rifle & unlock bolt
    const liftIn = smoothstep(0.0, 0.22, p);
    // Stage 2 (0.20..0.62): Drop & vent spent energy cell
    const ejectOut = smoothstep(0.18, 0.36, p) * (1 - smoothstep(0.56, 0.72, p));
    // Stage 3 (0.64..0.84): Slam fresh cell in with crisp upward bump
    const slamPulse = Math.exp(-Math.pow((p - 0.74) / 0.065, 2));
    // Stage 4 (0.82..1.0): Bolt slap & settle back on target
    const settleOut = 1 - smoothstep(0.82, 1.0, p);
    const activeEnvelope = liftIn * settleOut;
    const boltLock = smoothstep(0.12, 0.24, p) * (1 - smoothstep(0.84, 0.94, p));

    reloadX = activeEnvelope * 0.045 - slamPulse * 0.012;
    reloadY = activeEnvelope * -0.135 + slamPulse * 0.042;
    reloadZ = activeEnvelope * 0.055 - slamPulse * 0.022;
    reloadRotX = activeEnvelope * -0.36 + slamPulse * 0.16;
    reloadRotY = activeEnvelope * -0.34;
    reloadRotZ = activeEnvelope * 0.42 - slamPulse * 0.08;
    boltReloadZ = boltLock * 0.085;
    magOffsetY = -ejectOut * 0.175;
    magRotX = ejectOut * 0.38;
    ventGlow = ejectOut * 1.0 + activeEnvelope * 0.35;
  }

  // Recoil bolt travel (crisp mechanical slide kickback on every shot)
  const boltOffsetZ = Math.min(0.11, recoil * 0.62 + boltReloadZ);

  const swayX = fig8X + lookSwayX * adsCalm + breathX;
  const swayY = fig8Y + lookSwayY * adsCalm + breathY - landingDip * (0.38 * adsCalm);

  const stanceRoll = (prone ? 0.065 : crouching ? 0.028 : 0) * (1 - ads * 0.85);
  const stanceDrop = (prone ? -0.02 : crouching ? -0.009 : 0) * (1 - ads * 0.85);

  // Hipfire -> ADS optic sightline alignment (pivots around the 3D optic ring at y = +opticY)
  const opticY = weapon === 'rail' ? 0.13 : 0.122;
  const adsTargetZ = weapon === 'rail' ? -0.26 : -0.32;
  const leanRoll = -clampedLean * (0.15 + ads * 0.06);
  // Compensate for optic height above root pivot so leaning while ADS rotates AROUND the sight ring
  const adsPivotX = opticY * Math.sin(leanRoll) * ads;
  const adsPivotY = -opticY * Math.cos(leanRoll);
  const baseX = 0.28 * (1 - ads) + adsPivotX;
  const baseY = -0.24 + (adsPivotY - -0.24) * ads;
  const baseZ = -0.45 + (adsTargetZ - -0.45) * ads;

  return {
    x: baseX + swayX + reloadX + sprintX + rappelX + clampedLean * (0.026 * (1 - ads)),
    y:
      baseY +
      swayY +
      reloadY +
      swapDip +
      sprintY +
      rappelY +
      gadgetDip +
      stanceDrop +
      Math.abs(clampedLean) * (0.012 * (1 - ads)),
    z: baseZ + recoil * recoilBackScale + reloadZ + sprintZ,
    rotX:
      recoil * recoilPitchScale +
      reloadRotX +
      sprintRotX +
      rappelRotX +
      gadgetRotX +
      breathRotX -
      landingDip * (0.72 * adsCalm) +
      swapPitch,
    rotY: lookSwayX * (1.15 * adsCalm) + reloadRotY + sprintRotY - clampedLean * (0.032 * (1 - ads)),
    rotZ:
      swapRoll +
      reloadRotZ +
      sprintRotZ +
      rappelRotZ +
      gadgetRotZ +
      fig8Roll +
      recoilRollJitter -
      lookSwayX * (0.92 * adsCalm) +
      leanRoll +
      stanceRoll,
    coreIntensity: Math.max(
      0.42,
      1.45 - Math.max(reloadProgress, ventGlow * 0.7) * 0.85 + recoil * 5.2 + (1 - swapEase) * 0.65
    ),
    boltOffsetZ,
    magOffsetY,
    magRotX,
    ventGlow: clamp01(ventGlow),
  };
}

export interface CombatantMotionInput {
  stridePhase: number;
  horizontalSpeed: number;
  verticalVelocity: number;
  spawnElapsedSec: number;
  koElapsedSec: number;
  isDead: boolean;
  lean?: number; // -1 = left, 0 = center, +1 = right
  crouching?: boolean;
  prone?: boolean;
  crouchBlend?: number; // 0..1 smooth crouch transition
  proneBlend?: number; // 0..1 smooth prone transition
  timeSec?: number; // elapsed seconds for idle breathing & micro-scan
  strafeVel?: number; // right-axis velocity for athletic banking
  aimPitch?: number; // vertical aim pitch in radians
  recoilKick?: number; // 0..1 weapon recoil pulse
  hitFlinch?: number; // 0..1 incoming damage flinch impulse
  rappelling?: boolean;
  sprinting?: boolean;
  aiming?: boolean;
  downed?: boolean;
  actionPose?: CombatantActionPose;
  actionBlend?: number; // 0..1 smooth blend weight for upper-body/full action pose
  actionPhase?: number; // 0..1 cycle or channel progress
  leanClampFactor?: number; // 0..1 wall-clamped lean ratio from computeAuthoritativeHeadPos
}

export interface CombatantMotionPose {
  legSwing: number;
  legLRotX: number;
  legRRotX: number;
  kneeLRotX: number;
  kneeRRotX: number;
  armLRotX: number;
  armLRotY: number;
  armLRotZ: number;
  armRRotX: number;
  armRRotY: number;
  armRRotZ: number;
  headPitch: number;
  headYaw: number;
  weaponRecoilZ: number;
  weaponHolstered: boolean;
  torsoTwist: number;
  torsoLean: number;
  torsoRoll: number;
  torsoOffsetX: number;
  torsoOffsetY: number;
  pelvisDropY: number;
  bobY: number;
  bodyPitch: number;
  bodyOffsetY: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  koPitch: number;
  koRoll: number;
  koDropY: number;
  headEyeLocalPos: [number, number, number];
  visible: boolean;
}

const TORSO_BASE_Y = 0.86;
const HEAD_NECK_LOCAL_Y = 0.64;
const HEAD_EYE_IN_HEAD_Y = 0.12;
const HEAD_EYE_ABOVE_TORSO = HEAD_NECK_LOCAL_Y + HEAD_EYE_IN_HEAD_Y; // 0.76 m -> 0.86 + 0.76 = 1.62 m

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function computeRigHeadEyeLocalPos(pose: Pick<
  CombatantMotionPose,
  | 'torsoOffsetX'
  | 'torsoOffsetY'
  | 'torsoRoll'
  | 'pelvisDropY'
  | 'bobY'
  | 'bodyPitch'
  | 'bodyOffsetY'
  | 'scaleX'
  | 'scaleY'
>): [number, number, number] {
  // Exact kinematic chain matching LaserArenaEngine.ts:
  // root (scaleX, scaleY, scaleZ) -> bodyPivot (y = bodyOffsetY + bobY + pelvisDropY, rotX = bodyPitch)
  // -> torso (x = torsoOffsetX, y = 0.86 + torsoOffsetY, rotZ = torsoRoll) -> head (y = 0.64) -> eye (y = 0.12)
  const tx = pose.torsoOffsetX - Math.sin(pose.torsoRoll) * HEAD_EYE_ABOVE_TORSO;
  const ty = TORSO_BASE_Y + pose.torsoOffsetY + Math.cos(pose.torsoRoll) * HEAD_EYE_ABOVE_TORSO;
  const cosP = Math.cos(pose.bodyPitch);
  const sinP = Math.sin(pose.bodyPitch);
  const py = pose.bodyOffsetY + pose.bobY + pose.pelvisDropY + ty * cosP;
  const pz = ty * sinP;
  return [tx * pose.scaleX, py * pose.scaleY, pz * pose.scaleX];
}

export function computeRigHeadEyeWorldPos(
  pose: Pick<
    CombatantMotionPose,
    | 'torsoOffsetX'
    | 'torsoOffsetY'
    | 'torsoRoll'
    | 'pelvisDropY'
    | 'bobY'
    | 'bodyPitch'
    | 'bodyOffsetY'
    | 'scaleX'
    | 'scaleY'
  >,
  rootX: number,
  rootY: number,
  rootZ: number,
  yaw: number
): { x: number; y: number; z: number } {
  const [lx, ly, lz] = computeRigHeadEyeLocalPos(pose);
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  // Three.js Y-axis rotation: x' = x*cos(yaw) + z*sin(yaw), z' = -x*sin(yaw) + z*cos(yaw)
  return {
    x: rootX + lx * cosY + lz * sinY,
    y: rootY + ly,
    z: rootZ - lx * sinY + lz * cosY,
  };
}

export function computeCombatantPose(input: CombatantMotionInput): CombatantMotionPose {
  const {
    stridePhase,
    horizontalSpeed,
    verticalVelocity,
    spawnElapsedSec,
    koElapsedSec,
    isDead,
    lean = 0,
    crouching = false,
    prone = false,
    crouchBlend,
    proneBlend,
    timeSec = 0,
    strafeVel = 0,
    aimPitch = 0,
    recoilKick = 0,
    hitFlinch = 0,
    rappelling = false,
    sprinting = false,
    aiming = false,
    downed = false,
    actionPose = 'none',
    actionBlend = actionPose !== 'none' ? 1 : 0,
    actionPhase = 0.5,
    leanClampFactor = 1,
  } = input;

  if (isDead) {
    const koDuration = 0.42;
    if (koElapsedSec >= koDuration) {
      return {
        legSwing: 0,
        legLRotX: -0.22,
        legRRotX: 0.18,
        kneeLRotX: 0.4,
        kneeRRotX: 0.25,
        armLRotX: -0.65,
        armLRotY: 0.18,
        armLRotZ: 0.35,
        armRRotX: -0.45,
        armRRotY: -0.15,
        armRRotZ: -0.32,
        headPitch: 0.3,
        headYaw: 0.25,
        weaponRecoilZ: 0,
        weaponHolstered: false,
        torsoTwist: 0,
        torsoLean: 0,
        torsoRoll: 0,
        torsoOffsetX: 0,
        torsoOffsetY: 0,
        pelvisDropY: 0,
        bobY: 0,
        bodyPitch: 0,
        bodyOffsetY: 0,
        scaleX: 0.58,
        scaleY: 0.58,
        scaleZ: 0.58,
        koPitch: Math.PI / 2,
        koRoll: 0.28,
        koDropY: 0.22,
        headEyeLocalPos: [0, 0.22, 0.8],
        visible: false,
      };
    }
    const t = clamp01(koElapsedSec / koDuration);
    // Gravity-accelerated topple with slight bounce at impact
    const eased = t < 0.8 ? (t / 0.8) * (t / 0.8) : 1 - Math.sin(((t - 0.8) / 0.2) * Math.PI) * 0.04;
    const shrink = 1 - t * t * 0.36;
    return {
      legSwing: 0,
      legLRotX: -eased * 0.24,
      legRRotX: eased * 0.18,
      kneeLRotX: eased * 0.42,
      kneeRRotX: eased * 0.26,
      armLRotX: -eased * 0.72,
      armLRotY: eased * 0.18,
      armLRotZ: eased * 0.35,
      armRRotX: -eased * 0.52,
      armRRotY: -eased * 0.15,
      armRRotZ: -eased * 0.32,
      headPitch: eased * 0.35,
      headYaw: eased * 0.28,
      weaponRecoilZ: 0,
      weaponHolstered: false,
      torsoTwist: eased * 0.18,
      torsoLean: 0,
      torsoRoll: 0,
      torsoOffsetX: 0,
      torsoOffsetY: 0,
      pelvisDropY: 0,
      bobY: -eased * 0.12,
      bodyPitch: 0,
      bodyOffsetY: 0,
      scaleX: shrink,
      scaleY: shrink,
      scaleZ: shrink,
      koPitch: eased * (Math.PI / 2),
      koRoll: eased * 0.28,
      koDropY: eased * 0.22,
      headEyeLocalPos: [0, (1 - eased) * 1.4 + 0.22, eased * 0.8],
      visible: true,
    };
  }

  const clampedLean = Math.max(-1, Math.min(1, lean)) * clamp01(leanClampFactor);
  const act: CombatantActionPose = downed ? 'dbno_crawl' : actionPose;
  const aBlend = act === 'none' ? 0 : clamp01(downed ? 1 : actionBlend);
  const aPhase = clamp01(actionPhase);

  const kneelingAction =
    act === 'plant' || act === 'defuse' || act === 'revive';
  const cBlend = Math.max(
    crouchBlend !== undefined ? clamp01(crouchBlend) : crouching ? 1 : 0,
    kneelingAction ? aBlend : 0
  );
  const pBlend = proneBlend !== undefined ? clamp01(proneBlend) : prone ? 1 : 0;
  const effectiveCrouch = cBlend * (1 - pBlend);
  const speedFactor = clamp01(horizontalSpeed / 7.5);
  const isSprint = sprinting || (horizontalSpeed > 4.6 && !crouching && !prone && !aiming && act === 'none');
  const recoil = clamp01(recoilKick + (act === 'fire' ? aBlend * 0.85 : 0));
  const flinch = clamp01(hitFlinch);
  const airborne = Math.abs(verticalVelocity) > 0.65 && !rappelling && act !== 'vault';

  // Natural athletic hip & knee gait cycle
  const sinStride = Math.sin(stridePhase);
  const cosStride = Math.cos(stridePhase);
  const baseSwingAmp = Math.min(
    0.76,
    speedFactor * (isSprint ? 0.78 : 0.64 - pBlend * 0.36 - effectiveCrouch * 0.14)
  );
  const legSwing = sinStride * baseSwingAmp;

  let legLRotX = legSwing;
  let legRRotX = -legSwing;
  let kneeLRotX = 0.14 * speedFactor + Math.max(0, -cosStride * 0.56 * speedFactor) + effectiveCrouch * 0.82;
  let kneeRRotX = 0.14 * speedFactor + Math.max(0, cosStride * 0.56 * speedFactor) + effectiveCrouch * 0.82;

  legLRotX += effectiveCrouch * 0.48;
  legRRotX += effectiveCrouch * 0.48;

  if (airborne) {
    legLRotX = 0.42;
    legRRotX = -0.22;
    kneeLRotX = 0.68;
    kneeRRotX = 0.45;
  }

  if (rappelling) {
    const climb = Math.sin(timeSec * 8.5);
    legLRotX = 0.48 + climb * 0.32;
    legRRotX = 0.48 - climb * 0.32;
    kneeLRotX = 0.72 + Math.max(0, climb) * 0.35;
    kneeRRotX = 0.72 + Math.max(0, -climb) * 0.35;
  }

  // Idle chest breathing & micro head scan
  const breath = timeSec > 0 ? Math.sin(timeSec * 2.2) : 0;
  const headScan = timeSec > 0 && speedFactor < 0.15 && !aiming && act === 'none' ? Math.sin(timeSec * 0.9) * 0.14 : 0;

  // Two-handed rifle grip baseline
  const clampedAimPitch = Math.max(-0.55, Math.min(0.55, aimPitch));
  let armRRotX = clampedAimPitch + recoil * 0.36 - flinch * 0.22;
  let armRRotY = -0.06;
  let armRRotZ = 0;
  let armLRotX = clampedAimPitch * 0.8 + recoil * 0.22 + sinStride * 0.12 * speedFactor;
  let armLRotY = 0.32; // Support arm angled cleanly inward to cradle handguard
  let armLRotZ = -0.14;
  let weaponHolstered = false;

  if (isSprint && !rappelling) {
    // Diagonal tactical high-ready sprint carry across chest
    armRRotX = -0.35 + sinStride * 0.18;
    armRRotY = 0.52;
    armRRotZ = 0.22;
    armLRotX = -0.24 - sinStride * 0.18;
    armLRotY = 0.62;
    armLRotZ = -0.24;
  }

  if (aiming || act === 'aim') {
    const aimW = act === 'aim' ? aBlend : 1;
    armRRotX = lerp(armRRotX, clampedAimPitch + 0.14 + recoil * 0.25, aimW);
    armRRotY = lerp(armRRotY, -0.16, aimW);
    armLRotX = lerp(armLRotX, clampedAimPitch + 0.18, aimW);
    armLRotY = lerp(armLRotY, 0.44, aimW);
  }

  if (rappelling) {
    const climb = Math.sin(timeSec * 8.5);
    armLRotX = 0.95 + climb * 0.42;
    armLRotY = 0.15;
    armRRotX = 0.95 - climb * 0.42;
    armRRotY = -0.12;
  }

  let headPitch = clampedAimPitch * 0.7 - flinch * 0.34 + breath * 0.015;
  let headYaw = headScan - clampedLean * 0.12 + flinch * 0.18;
  let weaponRecoilZ = recoil * 0.16;

  // Strafe banking + forward sprint lean + hit-flinch knockback
  const strafeBank = Math.max(-0.14, Math.min(0.14, -strafeVel * 0.024));
  let torsoTwist = sinStride * (0.095 - pBlend * 0.045) * speedFactor + flinch * 0.2;
  let torsoLean =
    -speedFactor * (isSprint ? 0.19 : 0.11) -
    effectiveCrouch * 0.18 -
    pBlend * 0.35 +
    flinch * 0.28 +
    recoil * 0.08 +
    breath * 0.012;

  // Squash/stretch on vertical movement + crouch silhouette scaling
  const vClamp = Math.max(-1, Math.min(1, verticalVelocity / 10));
  let stretchY = 1 + vClamp * 0.11;
  let stretchXZ = 1 / Math.sqrt(stretchY);
  if (effectiveCrouch > 0.01) {
    stretchY *= 1 - effectiveCrouch * 0.26;
    stretchXZ *= 1 + effectiveCrouch * 0.05;
  }

  // Crisp 260ms spawn materialize ease-out overshoot
  if (spawnElapsedSec >= 0 && spawnElapsedSec < 0.26) {
    const s = spawnElapsedSec / 0.26;
    const easeOut = 1 - Math.pow(1 - s, 3);
    const pop = 0.25 + easeOut * 0.75 + Math.sin(s * Math.PI) * 0.08;
    stretchXZ *= pop;
    stretchY *= pop;
  }

  // Distinct blended 3P action poses
  let extraBodyPitch = 0;
  let extraBodyOffsetY = 0;
  if (aBlend > 0.01) {
    const wave = Math.sin(aPhase * Math.PI * 2);
    const pulse = Math.sin(aPhase * Math.PI);
    switch (act) {
      case 'vault':
        legLRotX = lerp(legLRotX, 0.92, aBlend);
        legRRotX = lerp(legRRotX, -0.38, aBlend);
        kneeLRotX = lerp(kneeLRotX, 1.15, aBlend);
        kneeRRotX = lerp(kneeRRotX, 0.85, aBlend);
        armLRotX = lerp(armLRotX, -0.65, aBlend);
        armLRotZ = lerp(armLRotZ, 0.42, aBlend);
        armRRotX = lerp(armRRotX, 0.32, aBlend);
        torsoLean = lerp(torsoLean, -0.34, aBlend);
        break;
      case 'reload':
        armRRotX = lerp(armRRotX, -0.25 + pulse * 0.12, aBlend);
        armRRotY = lerp(armRRotY, 0.34, aBlend);
        armRRotZ = lerp(armRRotZ, 0.28, aBlend);
        armLRotX = lerp(armLRotX, -0.58 + pulse * 0.42, aBlend);
        armLRotY = lerp(armLRotY, 0.52, aBlend);
        headPitch = lerp(headPitch, -0.22, aBlend);
        break;
      case 'weapon_swap':
        armRRotX = lerp(armRRotX, -0.82 * pulse, aBlend);
        armRRotZ = lerp(armRRotZ, -0.36 * pulse, aBlend);
        armLRotX = lerp(armLRotX, -0.35 * pulse, aBlend);
        torsoTwist = lerp(torsoTwist, -0.22 * pulse, aBlend);
        break;
      case 'melee':
        armRRotX = lerp(armRRotX, 0.78 * pulse - 0.15, aBlend);
        armRRotY = lerp(armRRotY, -0.65 + aPhase * 1.25, aBlend);
        armRRotZ = lerp(armRRotZ, -0.45 * pulse, aBlend);
        torsoTwist = lerp(torsoTwist, -0.42 + aPhase * 0.84, aBlend);
        torsoLean = lerp(torsoLean, -0.24 * pulse, aBlend);
        break;
      case 'throw':
        armLRotX = lerp(armLRotX, 1.35 - aPhase * 1.65, aBlend);
        armLRotY = lerp(armLRotY, 0.18, aBlend);
        armRRotX = lerp(armRRotX, -0.18, aBlend);
        torsoTwist = lerp(torsoTwist, 0.35 - aPhase * 0.65, aBlend);
        break;
      case 'deploy':
        weaponHolstered = aBlend > 0.35;
        armLRotX = lerp(armLRotX, 0.52 + pulse * 0.18, aBlend);
        armRRotX = lerp(armRRotX, 0.52 + pulse * 0.18, aBlend);
        armLRotY = lerp(armLRotY, 0.24, aBlend);
        armRRotY = lerp(armRRotY, -0.24, aBlend);
        torsoLean = lerp(torsoLean, -0.24, aBlend);
        headPitch = lerp(headPitch, -0.26, aBlend);
        break;
      case 'reinforce': {
        weaponHolstered = aBlend > 0.35;
        // 3-stage lift -> slide upward -> lever lock
        const lift = aPhase < 0.35 ? -0.35 + aPhase * 2.2 : aPhase < 0.72 ? 0.42 + (aPhase - 0.35) * 2.4 : 1.15 - (aPhase - 0.72) * 2.2;
        armLRotX = lerp(armLRotX, lift, aBlend);
        armRRotX = lerp(armRRotX, lift + (aPhase >= 0.72 ? -0.45 : 0), aBlend);
        armLRotY = lerp(armLRotY, 0.12, aBlend);
        armRRotY = lerp(armRRotY, -0.12, aBlend);
        torsoLean = lerp(torsoLean, aPhase < 0.35 ? -0.26 : 0.12, aBlend);
        headPitch = lerp(headPitch, aPhase < 0.35 ? -0.2 : 0.28, aBlend);
        break;
      }
      case 'barricade':
        weaponHolstered = aBlend > 0.35;
        armLRotX = lerp(armLRotX, 0.65, aBlend);
        armRRotX = lerp(armRRotX, 0.55 + Math.abs(wave) * 0.55, aBlend);
        armRRotZ = lerp(armRRotZ, -0.18 * wave, aBlend);
        torsoLean = lerp(torsoLean, -0.12, aBlend);
        break;
      case 'plant':
      case 'defuse':
        weaponHolstered = aBlend > 0.35;
        armLRotX = lerp(armLRotX, -0.42 + Math.sin(aPhase * Math.PI * 6) * 0.12, aBlend);
        armRRotX = lerp(armRRotX, -0.42 - Math.sin(aPhase * Math.PI * 6) * 0.12, aBlend);
        armLRotY = lerp(armLRotY, 0.38, aBlend);
        armRRotY = lerp(armRRotY, -0.38, aBlend);
        torsoLean = lerp(torsoLean, -0.48, aBlend);
        headPitch = lerp(headPitch, -0.52, aBlend);
        break;
      case 'revive':
        weaponHolstered = aBlend > 0.35;
        armLRotX = lerp(armLRotX, -0.52 + pulse * 0.18, aBlend);
        armRRotX = lerp(armRRotX, -0.52 + pulse * 0.18, aBlend);
        armLRotY = lerp(armLRotY, 0.28, aBlend);
        armRRotY = lerp(armRRotY, -0.28, aBlend);
        torsoLean = lerp(torsoLean, -0.44, aBlend);
        headPitch = lerp(headPitch, -0.45, aBlend);
        break;
      case 'dbno_crawl':
        weaponHolstered = true;
        extraBodyPitch = 1.05 * aBlend;
        extraBodyOffsetY = 0.24 * aBlend;
        legLRotX = lerp(legLRotX, 0.32 + wave * 0.16, aBlend);
        legRRotX = lerp(legRRotX, 0.28 - wave * 0.16, aBlend);
        kneeLRotX = lerp(kneeLRotX, 0.55, aBlend);
        kneeRRotX = lerp(kneeRRotX, 0.48, aBlend);
        armLRotX = lerp(armLRotX, -0.62, aBlend); // Clutching torso
        armLRotY = lerp(armLRotY, 0.65, aBlend);
        armRRotX = lerp(armRRotX, 0.45 + wave * 0.35, aBlend); // Dragging forward
        headPitch = lerp(headPitch, -0.28, aBlend);
        break;
      case 'fire':
      case 'aim':
      case 'none':
        break;
    }
  }

  // Exact 1P-to-3P head eye parity calibration (<= 2 cm error across stand, crouch, prone, lean!)
  const torsoRoll = clampedLean * (pBlend > 0.5 ? -0.18 : -0.30) + strafeBank;
  const pelvisDropY = -effectiveCrouch * 0.22;
  const bobY =
    (pBlend > 0.5 ? 0.02 : 0.062) * Math.abs(sinStride) * speedFactor +
    breath * 0.012 * (1 - speedFactor * 0.6);
  const bodyPitch = Math.max(pBlend * (Math.PI * 0.46), extraBodyPitch);
  const bodyOffsetY =
    pBlend > 0.01
      ? pBlend * (0.217 - Math.abs(clampedLean) * LEAN_DROP_Y)
      : extraBodyOffsetY;

  // Solve torsoOffsetX so world head-eye lateral displacement matches clampedLean * LEAN_MAX_LATERAL exactly
  const desiredWorldEyeX = clampedLean * LEAN_MAX_LATERAL;
  const torsoOffsetX =
    desiredWorldEyeX / Math.max(0.5, stretchXZ) + Math.sin(torsoRoll) * HEAD_EYE_ABOVE_TORSO;

  // Solve torsoOffsetY when standing/crouching (unpitched) so world head-eye Y matches 1P eye height + lean drop
  let torsoOffsetY = 0;
  if (pBlend < 0.05 && extraBodyPitch < 0.05 && Math.abs(verticalVelocity) < 0.25 && spawnElapsedSec >= 0.26) {
    const baseEyeH =
      effectiveCrouch > 0.01
        ? lerp(PLAYER_EYE_HEIGHT, PLAYER_CROUCH_EYE_HEIGHT, effectiveCrouch)
        : PLAYER_EYE_HEIGHT;
    const targetWorldEyeY = baseEyeH - Math.abs(clampedLean) * LEAN_DROP_Y;
    const currentUncompensatedWorldY =
      stretchY * (bodyOffsetY + bobY + pelvisDropY + TORSO_BASE_Y + Math.cos(torsoRoll) * HEAD_EYE_ABOVE_TORSO);
    torsoOffsetY = (targetWorldEyeY - currentUncompensatedWorldY) / Math.max(0.5, stretchY);
  } else if (pBlend >= 0.95 && Math.abs(verticalVelocity) < 0.25 && spawnElapsedSec >= 0.26) {
    const targetWorldEyeY = PLAYER_PRONE_EYE_HEIGHT - Math.abs(clampedLean) * LEAN_DROP_Y;
    const cosP = Math.cos(bodyPitch);
    const currentUncompensatedWorldY =
      stretchY * (bodyOffsetY + bobY + pelvisDropY + (TORSO_BASE_Y + Math.cos(torsoRoll) * HEAD_EYE_ABOVE_TORSO) * cosP);
    if (cosP > 0.05) {
      torsoOffsetY = Math.max(
        -0.35,
        Math.min(0.35, (targetWorldEyeY - currentUncompensatedWorldY) / (Math.max(0.5, stretchY) * cosP))
      );
    }
  }

  const headEyeLocalPos = computeRigHeadEyeLocalPos({
    torsoOffsetX,
    torsoOffsetY,
    torsoRoll,
    pelvisDropY,
    bobY,
    bodyPitch,
    bodyOffsetY,
    scaleX: stretchXZ,
    scaleY: stretchY,
  });

  return {
    legSwing,
    legLRotX,
    legRRotX,
    kneeLRotX,
    kneeRRotX,
    armLRotX,
    armLRotY,
    armLRotZ,
    armRRotX,
    armRRotY,
    armRRotZ,
    headPitch,
    headYaw,
    weaponRecoilZ,
    weaponHolstered,
    torsoTwist,
    torsoLean,
    torsoRoll,
    torsoOffsetX,
    torsoOffsetY,
    pelvisDropY,
    bobY,
    bodyPitch,
    bodyOffsetY,
    scaleX: stretchXZ,
    scaleY: stretchY,
    scaleZ: stretchXZ,
    koPitch: 0,
    koRoll: 0,
    koDropY: 0,
    headEyeLocalPos,
    visible: true,
  };
}

/**
 * Helper for the Pose Debug Viewer and Phase 7 unit tests: builds deterministic
 * CombatantMotionInput for any of the 22 required 3P poses.
 */
export function buildPosePreviewInput(
  poseId: CombatantPoseId,
  timeSec = 0.5,
  leanOverride?: number
): CombatantMotionInput {
  const base: CombatantMotionInput = {
    stridePhase: 0,
    horizontalSpeed: 0,
    verticalVelocity: 0,
    spawnElapsedSec: 1,
    koElapsedSec: 0,
    isDead: false,
    lean: leanOverride ?? 0,
    timeSec,
  };
  const phase = (timeSec * 0.65) % 1;
  switch (poseId) {
    case 'idle':
      return base;
    case 'walk':
      return { ...base, stridePhase: timeSec * 6.5, horizontalSpeed: 3.6 };
    case 'sprint':
      return { ...base, stridePhase: timeSec * 10.5, horizontalSpeed: 5.4, sprinting: true };
    case 'crouch':
      return { ...base, crouching: true, crouchBlend: 1 };
    case 'prone':
      return { ...base, prone: true, proneBlend: 1 };
    case 'lean':
      return { ...base, lean: leanOverride !== undefined && Math.abs(leanOverride) > 0.05 ? leanOverride : 1 };
    case 'vault':
      return { ...base, actionPose: 'vault', actionBlend: 1, actionPhase: phase };
    case 'rappel':
      return { ...base, rappelling: true, verticalVelocity: 2.4 };
    case 'aim':
      return { ...base, aiming: true, actionPose: 'aim', actionBlend: 1 };
    case 'fire':
      return { ...base, aiming: true, actionPose: 'fire', actionBlend: 1, recoilKick: 0.75 };
    case 'reload':
      return { ...base, actionPose: 'reload', actionBlend: 1, actionPhase: phase };
    case 'weapon_swap':
      return { ...base, actionPose: 'weapon_swap', actionBlend: 1, actionPhase: phase };
    case 'melee':
      return { ...base, actionPose: 'melee', actionBlend: 1, actionPhase: phase };
    case 'throw':
      return { ...base, actionPose: 'throw', actionBlend: 1, actionPhase: phase };
    case 'deploy':
      return { ...base, actionPose: 'deploy', actionBlend: 1, actionPhase: phase };
    case 'reinforce':
      return { ...base, actionPose: 'reinforce', actionBlend: 1, actionPhase: phase };
    case 'barricade':
      return { ...base, actionPose: 'barricade', actionBlend: 1, actionPhase: phase };
    case 'plant':
      return { ...base, actionPose: 'plant', actionBlend: 1, actionPhase: phase, crouching: true, crouchBlend: 1 };
    case 'defuse':
      return { ...base, actionPose: 'defuse', actionBlend: 1, actionPhase: phase, crouching: true, crouchBlend: 1 };
    case 'dbno_crawl':
      return { ...base, downed: true, actionPose: 'dbno_crawl', actionBlend: 1, actionPhase: phase };
    case 'revive':
      return { ...base, actionPose: 'revive', actionBlend: 1, actionPhase: phase, crouching: true, crouchBlend: 1 };
    case 'death':
      return { ...base, isDead: true, koElapsedSec: 0.28 };
  }
}
