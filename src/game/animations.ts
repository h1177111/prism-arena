import type { WeaponId } from '../shared/types.ts';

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
}

export interface CombatantMotionPose {
  legSwing: number;
  legLRotX: number;
  legRRotX: number;
  kneeLRotX: number;
  kneeRRotX: number;
  armLRotX: number;
  armRRotX: number;
  headPitch: number;
  headYaw: number;
  weaponRecoilZ: number;
  torsoTwist: number;
  torsoLean: number;
  torsoRoll: number;
  torsoOffsetX: number;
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
  visible: boolean;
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
        armRRotX: -0.45,
        headPitch: 0.3,
        headYaw: 0.25,
        weaponRecoilZ: 0,
        torsoTwist: 0,
        torsoLean: 0,
        torsoRoll: 0,
        torsoOffsetX: 0,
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
      armRRotX: -eased * 0.52,
      headPitch: eased * 0.35,
      headYaw: eased * 0.28,
      weaponRecoilZ: 0,
      torsoTwist: eased * 0.18,
      torsoLean: 0,
      torsoRoll: 0,
      torsoOffsetX: 0,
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
      visible: true,
    };
  }

  const clampedLean = Math.max(-1, Math.min(1, lean));
  const cBlend = crouchBlend !== undefined ? clamp01(crouchBlend) : crouching ? 1 : 0;
  const pBlend = proneBlend !== undefined ? clamp01(proneBlend) : prone ? 1 : 0;
  const effectiveCrouch = cBlend * (1 - pBlend);
  const speedFactor = clamp01(horizontalSpeed / 7.5);
  const recoil = clamp01(recoilKick);
  const flinch = clamp01(hitFlinch);
  const airborne = Math.abs(verticalVelocity) > 0.65 && !rappelling;

  // Natural athletic hip & knee gait cycle
  const sinStride = Math.sin(stridePhase);
  const cosStride = Math.cos(stridePhase);
  const baseSwingAmp = Math.min(0.68, speedFactor * (0.64 - pBlend * 0.36 - effectiveCrouch * 0.14));
  const legSwing = sinStride * baseSwingAmp;

  let legLRotX = legSwing;
  let legRRotX = -legSwing;
  // Realistic knee flexion (>= 0 magnitude, applied backward at shin): continuous athletic bend + deep swing recovery + crouch
  let kneeLRotX = 0.14 * speedFactor + Math.max(0, -cosStride * 0.56 * speedFactor) + effectiveCrouch * 0.82;
  let kneeRRotX = 0.14 * speedFactor + Math.max(0, cosStride * 0.56 * speedFactor) + effectiveCrouch * 0.82;

  // Crouch tilts thighs forward (+X rotates hanging thigh toward -Z) while knees bend backward
  legLRotX += effectiveCrouch * 0.48;
  legRRotX += effectiveCrouch * 0.48;

  if (airborne) {
    // Athletic mid-air tuck
    legLRotX = 0.42;
    legRRotX = -0.22;
    kneeLRotX = 0.68;
    kneeRRotX = 0.45;
  }

  if (rappelling) {
    // Rhythmic wall-climbing knee/boot cycle against facade
    const climb = Math.sin(timeSec * 8.5);
    legLRotX = 0.48 + climb * 0.32;
    legRRotX = 0.48 - climb * 0.32;
    kneeLRotX = 0.72 + Math.max(0, climb) * 0.35;
    kneeRRotX = 0.72 + Math.max(0, -climb) * 0.35;
  }

  // Idle chest breathing & micro head scan
  const breath = timeSec > 0 ? Math.sin(timeSec * 2.2) : 0;
  const headScan = timeSec > 0 && speedFactor < 0.15 ? Math.sin(timeSec * 0.9) * 0.14 : 0;

  // Articulated arms: aim pitch + weapon recoil kick + sprint carry + rappel climb
  const clampedAimPitch = Math.max(-0.55, Math.min(0.55, aimPitch));
  let armRRotX = clampedAimPitch + recoil * 0.36 - flinch * 0.22;
  let armLRotX = clampedAimPitch * 0.8 + recoil * 0.22 + sinStride * 0.12 * speedFactor;
  if (rappelling) {
    const climb = Math.sin(timeSec * 8.5);
    armLRotX = 0.95 + climb * 0.42;
    armRRotX = 0.95 - climb * 0.42;
  }

  const headPitch = clampedAimPitch * 0.7 - flinch * 0.34 + breath * 0.015;
  const headYaw = headScan - clampedLean * 0.12 + flinch * 0.18;
  const weaponRecoilZ = recoil * 0.16;

  // Strafe banking + forward sprint lean + hit-flinch knockback
  const strafeBank = Math.max(-0.14, Math.min(0.14, -strafeVel * 0.024));
  const torsoTwist = sinStride * (0.095 - pBlend * 0.045) * speedFactor + flinch * 0.2;
  const torsoLean =
    -speedFactor * 0.11 -
    effectiveCrouch * 0.18 -
    pBlend * 0.35 +
    flinch * 0.28 +
    recoil * 0.08 +
    breath * 0.012;
  const torsoRoll = clampedLean * (pBlend > 0.5 ? -0.18 : -0.32) + strafeBank;
  const torsoOffsetX = clampedLean * (pBlend > 0.5 ? 0.12 : 0.19);
  const pelvisDropY = -effectiveCrouch * 0.22;
  const bobY =
    (pBlend > 0.5 ? 0.02 : 0.062) * Math.abs(sinStride) * speedFactor +
    breath * 0.012 * (1 - speedFactor * 0.6);
  const bodyPitch = pBlend * (Math.PI * 0.46);
  const bodyOffsetY = pBlend * 0.26;

  // Squash/stretch on vertical movement (jump impulse / landing compression) + crouch silhouette scaling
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

  return {
    legSwing,
    legLRotX,
    legRRotX,
    kneeLRotX,
    kneeRRotX,
    armLRotX,
    armRRotX,
    headPitch,
    headYaw,
    weaponRecoilZ,
    torsoTwist,
    torsoLean,
    torsoRoll,
    torsoOffsetX,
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
    visible: true,
  };
}
