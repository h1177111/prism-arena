import type { WeaponId } from './types.ts';

export type SightId = 'iron' | 'reflex' | 'holo' | 'chevron' | 'optic_2x';
export type BarrelId = 'standard' | 'compensator' | 'muzzle_brake' | 'suppressor';
export type GripId = 'none' | 'vertical' | 'angled';
export type HitZone = 'head' | 'body' | 'limb';

export interface WeaponAttachments {
  sight: SightId;
  barrel: BarrelId;
  grip: GripId;
}

export const DEFAULT_ATTACHMENTS: WeaponAttachments = {
  sight: 'holo',
  barrel: 'standard',
  grip: 'vertical',
};

export interface SightSpec {
  id: SightId;
  label: string;
  fovMult: number;
  adsMult: number;
  description: string;
}

export interface BarrelSpec {
  id: BarrelId;
  label: string;
  recoilV: number;
  recoilH: number;
  damageMult: number;
  soundRadiusMult: number;
  suppressed: boolean;
  description: string;
}

export interface GripSpec {
  id: GripId;
  label: string;
  recoilMult: number;
  adsMult: number;
  description: string;
}

export const SIGHT_SPECS: Record<SightId, SightSpec> = {
  iron: {
    id: 'iron',
    label: 'Iron Sights',
    fovMult: 0.9,
    adsMult: 0.96,
    description: 'Unobstructed mechanical sights offering fastest aim-down-sights acquisition.',
  },
  reflex: {
    id: 'reflex',
    label: 'Prism Reflex Dot',
    fovMult: 0.87,
    adsMult: 0.98,
    description: 'Low-profile frame with a crisp 1.0x center dot for rapid close-quarters tracking.',
  },
  holo: {
    id: 'holo',
    label: 'Prism Holo 1x',
    fovMult: 0.85,
    adsMult: 1.0,
    description: 'Wide holographic ring reticle for balanced sight picture and target framing.',
  },
  chevron: {
    id: 'chevron',
    label: 'Vanguard Chevron 1.5x',
    fovMult: 0.72,
    adsMult: 1.05,
    description: 'Illuminated 1.5x precision chevron tuned for tight mid-range sightlines.',
  },
  optic_2x: {
    id: 'optic_2x',
    label: 'Magnifier 2.0x',
    fovMult: 0.48,
    adsMult: 1.12,
    description: 'Provides 2.0x magnified stadia optics for long-distance precision engagements.',
  },
};

export const BARREL_SPECS: Record<BarrelId, BarrelSpec> = {
  standard: {
    id: 'standard',
    label: 'Standard Barrel',
    recoilV: 1.0,
    recoilH: 1.0,
    damageMult: 1.0,
    soundRadiusMult: 1.0,
    suppressed: false,
    description: 'Factory muzzle profile with balanced recoil and full ballistic velocity.',
  },
  compensator: {
    id: 'compensator',
    label: 'Compensator',
    recoilV: 0.94,
    recoilH: 0.72,
    damageMult: 1.0,
    soundRadiusMult: 1.0,
    suppressed: false,
    description: 'Vents lateral gas to cut horizontal recoil drift by 28% during sustained bursts.',
  },
  muzzle_brake: {
    id: 'muzzle_brake',
    label: 'Muzzle Brake',
    recoilV: 0.76,
    recoilH: 0.92,
    damageMult: 1.0,
    soundRadiusMult: 1.0,
    suppressed: false,
    description: 'Dampens first-shot vertical muzzle climb by 24% for crisp tap-fire precision.',
  },
  suppressor: {
    id: 'suppressor',
    label: 'Suppressor',
    recoilV: 0.95,
    recoilH: 0.95,
    damageMult: 0.95,
    soundRadiusMult: 0.45,
    suppressed: true,
    description: 'Reduces gunfire audio radius by 55% and masks flash signature at a slight damage trade-off.',
  },
};

export const GRIP_SPECS: Record<GripId, GripSpec> = {
  none: {
    id: 'none',
    label: 'No Grip',
    recoilMult: 1.0,
    adsMult: 1.0,
    description: 'Clean underbarrel rail with factory handling and neutral weight balance.',
  },
  vertical: {
    id: 'vertical',
    label: 'Vertical Grip',
    recoilMult: 0.82,
    adsMult: 1.0,
    description: 'Stabilizes both vertical and horizontal recoil kick by 18% during full-auto fire.',
  },
  angled: {
    id: 'angled',
    label: 'Angled Grip',
    recoilMult: 1.0,
    adsMult: 0.8,
    description: 'Ergonomic swept foregrip cutting Aim-Down-Sights transition time by 20%.',
  },
};

export interface TacticalWeaponProfile {
  magSize: number;
  chamberPlusOne: boolean;
  tacticalReloadMs: number;
  emptyReloadMs: number;
  adsTimeMs: number;
  sprintToFireMs: number;
  falloffStartM: number;
  falloffEndM: number;
  minDamageMult: number;
  recoilPatternV: readonly number[];
  recoilPatternH: readonly number[];
}

export const TACTICAL_WEAPON_PROFILES: Record<WeaponId, TacticalWeaponProfile> = {
  pulse: {
    magSize: 30,
    chamberPlusOne: true,
    tacticalReloadMs: 2300,
    emptyReloadMs: 3100,
    adsTimeMs: 300,
    sprintToFireMs: 210,
    falloffStartM: 22,
    falloffEndM: 45,
    minDamageMult: 0.68,
    recoilPatternV: [0.011, 0.013, 0.015, 0.014, 0.016, 0.017, 0.015, 0.018],
    recoilPatternH: [0.001, 0.0025, -0.0015, 0.003, 0.004, -0.003, -0.002, 0.0035],
  },
  scatter: {
    magSize: 8,
    chamberPlusOne: false,
    tacticalReloadMs: 2100,
    emptyReloadMs: 2900,
    adsTimeMs: 280,
    sprintToFireMs: 190,
    falloffStartM: 7,
    falloffEndM: 20,
    minDamageMult: 0.45,
    recoilPatternV: [0.032, 0.035, 0.034, 0.036],
    recoilPatternH: [0.003, -0.004, 0.004, -0.003],
  },
  rail: {
    magSize: 10,
    chamberPlusOne: true,
    tacticalReloadMs: 2400,
    emptyReloadMs: 3200,
    adsTimeMs: 380,
    sprintToFireMs: 260,
    falloffStartM: 35,
    falloffEndM: 70,
    minDamageMult: 0.78,
    recoilPatternV: [0.024, 0.026, 0.028, 0.027],
    recoilPatternH: [0.0012, -0.0015, 0.0018, -0.0012],
  },
  sidearm: {
    magSize: 15,
    chamberPlusOne: true,
    tacticalReloadMs: 1700,
    emptyReloadMs: 2200,
    adsTimeMs: 180,
    sprintToFireMs: 120,
    falloffStartM: 12,
    falloffEndM: 30,
    minDamageMult: 0.58,
    recoilPatternV: [0.012, 0.014, 0.013, 0.015, 0.014],
    recoilPatternH: [0.001, -0.0015, 0.0012, -0.001, 0.0015],
  },
};

export function sanitizeAttachments(
  input?: Partial<WeaponAttachments> | null
): WeaponAttachments {
  const sight: SightId =
    input?.sight && input.sight in SIGHT_SPECS ? input.sight : DEFAULT_ATTACHMENTS.sight;
  const barrel: BarrelId =
    input?.barrel && input.barrel in BARREL_SPECS ? input.barrel : DEFAULT_ATTACHMENTS.barrel;
  const grip: GripId =
    input?.grip && input.grip in GRIP_SPECS ? input.grip : DEFAULT_ATTACHMENTS.grip;
  return { sight, barrel, grip };
}

export function getTacticalMaxAmmo(weaponId: WeaponId, hasChambered = true): number {
  const prof = TACTICAL_WEAPON_PROFILES[weaponId];
  return prof.magSize + (prof.chamberPlusOne && hasChambered ? 1 : 0);
}

export function computeReloadDurationMs(weaponId: WeaponId, currentAmmo: number): number {
  const prof = TACTICAL_WEAPON_PROFILES[weaponId];
  return currentAmmo > 0 ? prof.tacticalReloadMs : prof.emptyReloadMs;
}

export function computeEffectiveAdsMs(
  weaponId: WeaponId,
  attachments: WeaponAttachments = DEFAULT_ATTACHMENTS
): number {
  const prof = TACTICAL_WEAPON_PROFILES[weaponId];
  const sightMult = SIGHT_SPECS[attachments.sight].adsMult;
  const gripMult = GRIP_SPECS[attachments.grip].adsMult;
  return Math.round(prof.adsTimeMs * sightMult * gripMult);
}

export function computeRangeFalloff(weaponId: WeaponId, distM: number): number {
  const prof = TACTICAL_WEAPON_PROFILES[weaponId];
  if (distM <= prof.falloffStartM) return 1.0;
  if (distM >= prof.falloffEndM) return prof.minDamageMult;
  const t = (distM - prof.falloffStartM) / Math.max(0.1, prof.falloffEndM - prof.falloffStartM);
  return 1.0 - t * (1.0 - prof.minDamageMult);
}

export function sampleWeaponRecoil(
  weaponId: WeaponId,
  burstIndex: number,
  attachments: WeaponAttachments = DEFAULT_ATTACHMENTS
): { pitchRad: number; yawRad: number } {
  const prof = TACTICAL_WEAPON_PROFILES[weaponId];
  const idx = Math.max(0, burstIndex) % prof.recoilPatternV.length;
  const barrel = BARREL_SPECS[attachments.barrel];
  const grip = GRIP_SPECS[attachments.grip];
  return {
    pitchRad: prof.recoilPatternV[idx] * barrel.recoilV * grip.recoilMult,
    yawRad: prof.recoilPatternH[idx % prof.recoilPatternH.length] * barrel.recoilH * grip.recoilMult,
  };
}

export function classifyHitZone(
  hitY: number,
  targetFootY: number,
  hitHeight: number,
  downed: boolean
): { zone: HitZone; multiplier: number; headshot: boolean } {
  if (!downed && hitY >= targetFootY + hitHeight * 0.76) {
    return { zone: 'head', multiplier: 1.0, headshot: true };
  }
  if (hitY >= targetFootY + hitHeight * 0.36) {
    return { zone: 'body', multiplier: 1.0, headshot: false };
  }
  return { zone: 'limb', multiplier: 0.75, headshot: false };
}

export function getSpeedTierMoveSpeed(speedRating: 1 | 2 | 3): { walk: number; sprint: number } {
  if (speedRating === 1) return { walk: 3.6, sprint: 4.6 };
  if (speedRating === 3) return { walk: 4.4, sprint: 5.4 };
  return { walk: 4.0, sprint: 5.0 };
}

export function getArmorTierMaxHp(armorRating: 1 | 2 | 3): number {
  if (armorRating === 1) return 100;
  if (armorRating === 3) return 125;
  return 110;
}

export function computeLeanSpamPenaltyMs(
  switchTimestamps: readonly number[],
  now: number
): number {
  let recent = 0;
  for (let i = switchTimestamps.length - 1; i >= 0; i--) {
    if (now - switchTimestamps[i] <= 1200) recent += 1;
    else break;
  }
  if (recent < 3) return 0;
  return Math.min(240, (recent - 2) * 80);
}

export function getMovementNoiseRadius(opts: {
  speedRating: 1 | 2 | 3;
  sprinting: boolean;
  crouching: boolean;
  prone: boolean;
  slowWalk: boolean;
  moving: boolean;
}): number {
  if (!opts.moving) return 0;
  const armorPenalty = (3 - opts.speedRating) * 1.1;
  if (opts.prone) return 9.0 + armorPenalty * 0.5;
  if (opts.slowWalk) return 3.8 + armorPenalty * 0.35;
  if (opts.crouching) return 5.0 + armorPenalty * 0.4;
  if (opts.sprinting) return 16.0 + armorPenalty;
  return 10.5 + armorPenalty;
}
