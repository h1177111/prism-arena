export type HitmarkerKind = 'hull' | 'shield' | 'shield-break' | 'lethal';

export interface HitFeedbackInput {
  damage: number;
  lethal: boolean;
  remainingShield?: number;
  shieldBroken?: boolean;
  streak: number;
}

export interface HitFeedbackResult {
  kind: HitmarkerKind;
  intensity: number;
  traumaImpulse: number;
  fovKick: number;
  enemyFlashMs: number;
}

export interface CameraShakeSample {
  pitchOffset: number;
  yawOffset: number;
  rollOffset: number;
  hudX: number;
  hudY: number;
  hudRotDeg: number;
}

export function computeHitFeedback(input: HitFeedbackInput): HitFeedbackResult {
  const { damage, lethal, remainingShield = 0, shieldBroken = false, streak } = input;

  let kind: HitmarkerKind = 'hull';
  if (lethal) {
    kind = 'lethal';
  } else if (shieldBroken) {
    kind = 'shield-break';
  } else if (remainingShield > 0) {
    kind = 'shield';
  }

  const dmgNorm = Math.max(0.2, Math.min(1, damage / 56));
  const streakBonus = Math.min(0.24, Math.max(0, streak - 1) * 0.06);
  const intensity = Math.min(1, (lethal ? 0.92 : 0.42 + dmgNorm * 0.42) + streakBonus);

  const traumaImpulse = lethal
    ? 0.44
    : shieldBroken
      ? 0.30
      : 0.14 + dmgNorm * 0.14 + streakBonus * 0.25;

  const fovKick = lethal ? 2.1 : shieldBroken ? 1.15 : 0.35 + dmgNorm * 0.65;
  const enemyFlashMs = lethal ? 170 : shieldBroken ? 135 : 110;

  return {
    kind,
    intensity,
    traumaImpulse,
    fovKick,
    enemyFlashMs,
  };
}

export function sampleCameraShake(
  trauma: number,
  timeSec: number,
  phaseOffset: number
): CameraShakeSample {
  const clamped = Math.max(0, Math.min(1, trauma));
  if (clamped <= 0.001) {
    return {
      pitchOffset: 0,
      yawOffset: 0,
      rollOffset: 0,
      hudX: 0,
      hudY: 0,
      hudRotDeg: 0,
    };
  }

  const sq = clamped * clamped;
  const t = timeSec * 46 + phaseOffset * 3.7;

  // Layered prime-ratio harmonics produce crisp, organic shake without harsh frame-to-frame teleporting
  const waveA = Math.sin(t) * 0.65 + Math.cos(t * 1.73 + 0.9) * 0.35;
  const waveB = Math.cos(t * 1.31 + 1.4) * 0.62 + Math.sin(t * 2.17 + 0.4) * 0.38;
  const waveC = Math.sin(t * 0.89 + 2.1) * 0.7 + Math.cos(t * 1.91) * 0.3;

  return {
    pitchOffset: waveA * 0.026 * sq,
    yawOffset: waveB * 0.024 * sq,
    rollOffset: waveC * 0.032 * sq,
    hudX: waveB * 10.5 * sq,
    hudY: waveA * 9.5 * sq,
    hudRotDeg: waveC * 4.5 * sq,
  };
}
