import type { SecondaryGadgetId, WeaponId } from './types.ts';

export type OperatorId =
  | 'cinder'
  | 'torrent'
  | 'bulwark'
  | 'visor'
  | 'plate'
  | 'mender'
  | 'static'
  | 'arc'
  | 'siphon'
  | 'sonar'
  | 'veil'
  | 'wraith'
  | 'rampart'
  | 'tether';

export type OperatorRole = 'attacker' | 'defender' | 'flex';

export interface OperatorSpec {
  id: OperatorId;
  codename: string;
  role: OperatorRole;
  specialty: string;
  accentHex: string;
  defaultWeapon: WeaponId;
  archetype: 'striker' | 'marksman' | 'bastion';
  maxHp: number;
  baseShield: number;
  speedRating: 1 | 2 | 3;
  armorRating: 1 | 2 | 3;
  speedMultiplier: number;
  gadgetName: string;
  gadgetSummary: string;
  maxCharges: number;
  cooldownMs: number;
}

export const OPERATORS: Record<OperatorId, OperatorSpec> = {
  cinder: {
    id: 'cinder',
    codename: 'Cinder',
    role: 'attacker',
    specialty: 'Thermal Breacher',
    accentHex: '#f97316',
    defaultWeapon: 'pulse',
    archetype: 'striker',
    maxHp: 110,
    baseShield: 75,
    speedRating: 2,
    armorRating: 2,
    speedMultiplier: 1.0,
    gadgetName: 'Thermic Charge',
    gadgetSummary: 'Deploys a 1.8s-fuse thermal canister that blasts enemies and shatters shields & barriers in 5.5m.',
    maxCharges: 2,
    cooldownMs: 3200,
  },
  torrent: {
    id: 'torrent',
    codename: 'Torrent',
    role: 'attacker',
    specialty: 'Hydro-Lance Breacher',
    accentHex: '#06b6d4',
    defaultWeapon: 'scatter',
    archetype: 'striker',
    maxHp: 100,
    baseShield: 75,
    speedRating: 3,
    armorRating: 1,
    speedMultiplier: 1.06,
    gadgetName: 'Pressurized Lance',
    gadgetSummary: 'Fires a focused hydro-shock pulse piercing 14m forward with heavy burst damage and knockback.',
    maxCharges: 2,
    cooldownMs: 3500,
  },
  bulwark: {
    id: 'bulwark',
    codename: 'Bulwark',
    role: 'attacker',
    specialty: 'Tower Shield Vanguard',
    accentHex: '#3b82f6',
    defaultWeapon: 'pulse',
    archetype: 'bastion',
    maxHp: 125,
    baseShield: 85,
    speedRating: 1,
    armorRating: 3,
    speedMultiplier: 0.92,
    gadgetName: 'Aegis Tower Shield',
    gadgetSummary: 'Projects a wide frontal hardlight shield (180 durability) and shoves close enemies on activation.',
    maxCharges: 2,
    cooldownMs: 4500,
  },
  visor: {
    id: 'visor',
    codename: 'Visor',
    role: 'attacker',
    specialty: 'Front-Plate Striker',
    accentHex: '#eab308',
    defaultWeapon: 'pulse',
    archetype: 'striker',
    maxHp: 100,
    baseShield: 75,
    speedRating: 3,
    armorRating: 1,
    speedMultiplier: 1.06,
    gadgetName: 'Ballistic Faceplate',
    gadgetSummary: 'Engages an agile frontal armor plate absorbing 65 frontal damage for 8s without slowing movement.',
    maxCharges: 2,
    cooldownMs: 5000,
  },
  plate: {
    id: 'plate',
    codename: 'Plate',
    role: 'defender',
    specialty: 'Armor Supplier',
    accentHex: '#38bdf8',
    defaultWeapon: 'pulse',
    archetype: 'bastion',
    maxHp: 125,
    baseShield: 80,
    speedRating: 1,
    armorRating: 3,
    speedMultiplier: 0.92,
    gadgetName: 'Tactical Vest Crate',
    gadgetSummary: 'Drops a team vest crate granting +35 armor shielding and 15% incoming damage mitigation.',
    maxCharges: 1,
    cooldownMs: 4000,
  },
  mender: {
    id: 'mender',
    codename: 'Mender',
    role: 'defender',
    specialty: 'Combat Medic',
    accentHex: '#10b981',
    defaultWeapon: 'pulse',
    archetype: 'striker',
    maxHp: 110,
    baseShield: 75,
    speedRating: 2,
    armorRating: 2,
    speedMultiplier: 1.0,
    gadgetName: 'Restoration Pulse',
    gadgetSummary: 'Fires a restorative nano-dart at allies (or self) restoring +45 vitality and brief resilience.',
    maxCharges: 3,
    cooldownMs: 2600,
  },
  static: {
    id: 'static',
    codename: 'Static',
    role: 'defender',
    specialty: 'Signal Jammer',
    accentHex: '#a855f7',
    defaultWeapon: 'scatter',
    archetype: 'striker',
    maxHp: 110,
    baseShield: 75,
    speedRating: 2,
    armorRating: 2,
    speedMultiplier: 1.0,
    gadgetName: 'Disruptor Node',
    gadgetSummary: 'Places a 7.5m jammer scrambling enemy radar, locking enemy gadgets, and interrupting plant channels.',
    maxCharges: 2,
    cooldownMs: 3000,
  },
  arc: {
    id: 'arc',
    codename: 'Arc',
    role: 'defender',
    specialty: 'Perimeter Shock',
    accentHex: '#0ea5e9',
    defaultWeapon: 'scatter',
    archetype: 'striker',
    maxHp: 110,
    baseShield: 75,
    speedRating: 2,
    armorRating: 2,
    speedMultiplier: 1.0,
    gadgetName: 'Arc Trip-Coil',
    gadgetSummary: 'Places high-voltage coils across lanes that zap intruders for 18 damage and slow movement.',
    maxCharges: 3,
    cooldownMs: 2200,
  },
  siphon: {
    id: 'siphon',
    codename: 'Siphon',
    role: 'defender',
    specialty: 'Active Interceptor',
    accentHex: '#14b8a6',
    defaultWeapon: 'pulse',
    archetype: 'bastion',
    maxHp: 125,
    baseShield: 80,
    speedRating: 1,
    armorRating: 3,
    speedMultiplier: 0.92,
    gadgetName: 'Interceptor Pylon',
    gadgetSummary: 'Deploys an automated turret (2 intercepts) that zaps incoming thermal charges & aerosol canisters.',
    maxCharges: 2,
    cooldownMs: 3000,
  },
  sonar: {
    id: 'sonar',
    codename: 'Sonar',
    role: 'flex',
    specialty: 'Intel & Motion Recon',
    accentHex: '#f59e0b',
    defaultWeapon: 'rail',
    archetype: 'marksman',
    maxHp: 110,
    baseShield: 70,
    speedRating: 2,
    armorRating: 2,
    speedMultiplier: 1.0,
    gadgetName: 'Pulse Sweep',
    gadgetSummary: 'Emits a 28m recon wave revealing enemy positions to your entire squad for 5s.',
    maxCharges: 2,
    cooldownMs: 5500,
  },
  veil: {
    id: 'veil',
    codename: 'Veil',
    role: 'flex',
    specialty: 'Optic Concealment',
    accentHex: '#94a3b8',
    defaultWeapon: 'pulse',
    archetype: 'striker',
    maxHp: 100,
    baseShield: 75,
    speedRating: 3,
    armorRating: 1,
    speedMultiplier: 1.06,
    gadgetName: 'Prism Aerosol Canister',
    gadgetSummary: 'Deploys a dense 5.5m optical cloud for 10s blocking long sightlines and bot targeting.',
    maxCharges: 2,
    cooldownMs: 3200,
  },
  wraith: {
    id: 'wraith',
    codename: 'Wraith',
    role: 'flex',
    specialty: 'Phase Infiltrator',
    accentHex: '#6366f1',
    defaultWeapon: 'scatter',
    archetype: 'striker',
    maxHp: 100,
    baseShield: 70,
    speedRating: 3,
    armorRating: 1,
    speedMultiplier: 1.06,
    gadgetName: 'Phase Shroud',
    gadgetSummary: 'Cloaks your silhouette for 7.5s with silent footsteps; shimmers when firing or taking hits.',
    maxCharges: 2,
    cooldownMs: 5500,
  },
  rampart: {
    id: 'rampart',
    codename: 'Rampart',
    role: 'defender',
    specialty: 'Barrier Architect',
    accentHex: '#f43f5e',
    defaultWeapon: 'pulse',
    archetype: 'bastion',
    maxHp: 125,
    baseShield: 80,
    speedRating: 1,
    armorRating: 3,
    speedMultiplier: 0.92,
    gadgetName: 'Holo-Barricade',
    gadgetSummary: 'Deploys a 2.8m hardlight waist-cover barrier (140 HP) that intercepts enemy laser fire.',
    maxCharges: 2,
    cooldownMs: 3000,
  },
  tether: {
    id: 'tether',
    codename: 'Tether',
    role: 'attacker',
    specialty: 'Gravity Trapper',
    accentHex: '#ec4899',
    defaultWeapon: 'rail',
    archetype: 'marksman',
    maxHp: 110,
    baseShield: 70,
    speedRating: 2,
    armorRating: 2,
    speedMultiplier: 1.0,
    gadgetName: 'Stasis Anchor',
    gadgetSummary: 'Plants a snare trap that slows nearby enemies by 45% and locks sprint/jump for 3.5s.',
    maxCharges: 2,
    cooldownMs: 3000,
  },
};

export const OPERATOR_LIST: OperatorSpec[] = Object.values(OPERATORS);

export const ATTACKER_DEFAULT_POOL: OperatorId[] = [
  'cinder',
  'torrent',
  'bulwark',
  'visor',
  'sonar',
  'veil',
  'tether',
  'wraith',
];

export const DEFENDER_DEFAULT_POOL: OperatorId[] = [
  'plate',
  'mender',
  'static',
  'arc',
  'siphon',
  'rampart',
  'wraith',
  'sonar',
];

export function getOperatorPrimaryOptions(opId: OperatorId): WeaponId[] {
  const def = OPERATORS[opId].defaultWeapon;
  if (def === 'pulse') return ['pulse', 'scatter'];
  if (def === 'scatter') return ['scatter', 'pulse'];
  return ['rail', 'pulse'];
}

export function getSecondaryGadgetOptions(isAttacker: boolean): SecondaryGadgetId[] {
  return isAttacker
    ? ['breach_charge', 'hard_breach_charge', 'smoke_canister']
    : ['impact_charge', 'barbed_wire', 'deploy_shield'];
}

export function isValidOperatorId(value: unknown): value is OperatorId {
  return typeof value === 'string' && value in OPERATORS;
}
