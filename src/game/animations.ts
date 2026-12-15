export interface ViewmodelMotionInput {
  walkDist: number;
  recoil: number;
  reloadProgress: number; // 0 = ready, 1 = full dip
  swapProgress: number; // 0 = just swapped, 1 = settled
  lookSwayX: number;
  lookSwayY: number;
  landingDip: number;
  lean?: number; // -1 = peek left, 0 = center, +1 = peek right
  crouching?: boolean;
  prone?: boolean;
}

export interface ViewmodelTransform {
  x: number;
  y: number;
  z: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  coreIntensity: number;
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
  } = input;

  const clampedLean = Math.max(-1, Math.min(1, lean));
  const swapEase = 1 - Math.pow(1 - Math.max(0, Math.min(1, swapProgress)), 3);
  const swapDip = (1 - swapEase) * -0.18;
  const swapRoll = (1 - swapEase) * 0.35;

  const swayAmp = prone ? 0.55 : crouching ? 0.75 : 1;
  const swayX = Math.cos(walkDist * 1.2) * 0.013 * swayAmp + lookSwayX;
  const swayY = Math.abs(Math.sin(walkDist * 2.4)) * -0.014 * swayAmp + lookSwayY - landingDip * 0.35;

  const reloadDip = reloadProgress * -0.15;
  const reloadBack = reloadProgress * 0.06;
  const stanceRoll = prone ? 0.06 : crouching ? 0.025 : 0;
  const stanceDrop = prone ? -0.018 : crouching ? -0.008 : 0;

  return {
    x: 0.28 + swayX + reloadProgress * 0.04 + clampedLean * 0.024,
    y: -0.24 + swayY + reloadDip + swapDip + stanceDrop + Math.abs(clampedLean) * 0.012,
    z: -0.45 + recoil + reloadBack,
    rotX: recoil * 1.45 - reloadProgress * 0.48 - landingDip * 0.65 - (1 - swapEase) * 0.32,
    rotY: lookSwayX * 1.15 - reloadProgress * 0.28 - clampedLean * 0.03,
    rotZ: swapRoll + reloadProgress * 0.24 - lookSwayX * 0.9 - clampedLean * 0.14 + stanceRoll,
    coreIntensity: Math.max(0.45, 1.4 - reloadProgress * 0.85 + recoil * 4.5 + (1 - swapEase) * 0.6),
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
}

export interface CombatantMotionPose {
  legSwing: number;
  torsoTwist: number;
  torsoLean: number;
  torsoRoll: number;
  torsoOffsetX: number;
  bobY: number;
  bodyPitch: number;
  bodyOffsetY: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  koPitch: number;
  koRoll: number;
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
  } = input;

  if (isDead) {
    if (koElapsedSec >= 0.38) {
      return {
        legSwing: 0,
        torsoTwist: 0,
        torsoLean: 0,
        torsoRoll: 0,
        torsoOffsetX: 0,
        bobY: 0,
        bodyPitch: 0,
        bodyOffsetY: 0,
        scaleX: 0.55,
        scaleY: 0.55,
        scaleZ: 0.55,
        koPitch: Math.PI / 2,
        koRoll: 0.28,
        visible: false,
      };
    }
    const t = Math.max(0, Math.min(1, koElapsedSec / 0.38));
    const eased = t * t;
    const shrink = 1 - eased * 0.42;
    return {
      legSwing: 0,
      torsoTwist: 0,
      torsoLean: 0,
      torsoRoll: 0,
      torsoOffsetX: 0,
      bobY: -eased * 0.15,
      bodyPitch: 0,
      bodyOffsetY: 0,
      scaleX: shrink,
      scaleY: shrink,
      scaleZ: shrink,
      koPitch: eased * (Math.PI / 2),
      koRoll: eased * 0.28,
      visible: true,
    };
  }

  const clampedLean = Math.max(-1, Math.min(1, lean));
  const speedFactor = Math.min(1, horizontalSpeed / 7.5);
  const legSwing = Math.sin(stridePhase) * Math.min(0.58, speedFactor * (prone ? 0.26 : 0.56));
  const torsoTwist = Math.sin(stridePhase) * (prone ? 0.05 : 0.085) * speedFactor;
  const torsoLean = prone ? -0.35 : -speedFactor * 0.075;
  const torsoRoll = clampedLean * (prone ? -0.18 : -0.3);
  const torsoOffsetX = clampedLean * (prone ? 0.12 : 0.18);
  const bobY = prone ? 0.02 * Math.abs(Math.sin(stridePhase)) * speedFactor : Math.abs(Math.sin(stridePhase)) * 0.055 * speedFactor;
  const bodyPitch = prone ? Math.PI * 0.46 : 0;
  const bodyOffsetY = prone ? 0.26 : 0;

  // Squash/stretch on vertical movement
  const vClamp = Math.max(-1, Math.min(1, verticalVelocity / 10));
  let stretchY = 1 + vClamp * 0.12;
  let stretchXZ = 1 / Math.sqrt(stretchY);
  if (crouching && !prone) {
    stretchY *= 0.72;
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
    torsoTwist,
    torsoLean,
    torsoRoll,
    torsoOffsetX,
    bobY,
    bodyPitch,
    bodyOffsetY,
    scaleX: stretchXZ,
    scaleY: stretchY,
    scaleZ: stretchXZ,
    koPitch: 0,
    koRoll: 0,
    visible: true,
  };
}
