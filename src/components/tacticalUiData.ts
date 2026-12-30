import {
  BARREL_SPECS,
  DEFAULT_ATTACHMENTS,
  GRIP_SPECS,
  TACTICAL_WEAPON_PROFILES,
  computeEffectiveAdsMs,
  sanitizeAttachments,
  type WeaponAttachments,
} from '../shared/gunplay.ts';
import { isValidOperatorId, type OperatorId } from '../shared/operators.ts';
import {
  WEAPONS,
  type SecondaryGadgetId,
  type WeaponId,
} from '../shared/types.ts';

export interface OperatorUiMeta {
  squad: string;
  difficulty: 1 | 2 | 3;
}

export const OPERATOR_UI_META: Record<OperatorId, OperatorUiMeta> = {
  cinder: { squad: 'VANGUARD', difficulty: 1 },
  torrent: { squad: 'VANGUARD', difficulty: 2 },
  bulwark: { squad: 'AEGIS CORPS', difficulty: 2 },
  visor: { squad: 'VANGUARD', difficulty: 1 },
  plate: { squad: 'AEGIS CORPS', difficulty: 1 },
  mender: { squad: 'AEGIS CORPS', difficulty: 1 },
  static: { squad: 'VOLT DIV', difficulty: 2 },
  arc: { squad: 'VOLT DIV', difficulty: 2 },
  siphon: { squad: 'PRISM LABS', difficulty: 2 },
  sonar: { squad: 'SPECTRUM', difficulty: 2 },
  veil: { squad: 'PHANTOM OPS', difficulty: 2 },
  wraith: { squad: 'PHANTOM OPS', difficulty: 3 },
  rampart: { squad: 'AEGIS CORPS', difficulty: 2 },
  tether: { squad: 'PRISM LABS', difficulty: 3 },
  quell: { squad: 'VOLT DIV', difficulty: 2 },
  glint: { squad: 'VANGUARD', difficulty: 1 },
  volt: { squad: 'VOLT DIV', difficulty: 2 },
  prism: { squad: 'PRISM LABS', difficulty: 3 },
  snare: { squad: 'PHANTOM OPS', difficulty: 2 },
  aegis: { squad: 'PRISM LABS', difficulty: 2 },
};

export const SECONDARY_GADGET_META: Record<
  SecondaryGadgetId,
  { label: string; shortLabel: string; description: string }
> = {
  breach_charge: {
    label: 'Breach Charge',
    shortLabel: 'BREACH',
    description: 'Remote explosive pad for soft walls and barricades.',
  },
  hard_breach_charge: {
    label: 'Hard Breach',
    shortLabel: 'HARD BRCH',
    description: 'Compact thermic cutter for reinforced steel panels.',
  },
  smoke_canister: {
    label: 'Smoke Canister',
    shortLabel: 'SMOKE',
    description: 'Dense optical screen blocking defender sightlines.',
  },
  frag_grenade: {
    label: 'Frag Charge',
    shortLabel: 'FRAG',
    description: 'Timed high-explosive ordnance for clearing anchors.',
  },
  flash_grenade: {
    label: 'Flash Charge',
    shortLabel: 'FLASH',
    description: 'High-lumen strobe device disorienting nearby hostiles.',
  },
  claymore: {
    label: 'Laser Claymore',
    shortLabel: 'CLAYMORE',
    description: 'Directional flank-watch mine guarding rotation lanes.',
  },
  impact_charge: {
    label: 'Impact Charge',
    shortLabel: 'IMPACT',
    description: 'Detonates on contact to open fast rotation holes.',
  },
  barbed_wire: {
    label: 'Shock Wire',
    shortLabel: 'WIRE',
    description: 'Acoustic floor snare slowing and revealing pushes.',
  },
  deploy_shield: {
    label: 'Deploy Shield',
    shortLabel: 'SHIELD',
    description: 'Ballistic waist-high barrier with tactical slit.',
  },
};

export interface WeaponDisplayStats {
  damage: number;
  damageMax: number;
  fireRate: number;
  fireRateMax: number;
  mobility: number;
  mobilityMax: number;
  capacity: number;
  capacityMax: number;
  chamberPlusOne: boolean;
  adsMs: number;
  effectTags: string[];
}

export function computeWeaponDisplayStats(
  weaponId: WeaponId,
  attachments: WeaponAttachments
): WeaponDisplayStats {
  const spec = WEAPONS[weaponId];
  const profile = TACTICAL_WEAPON_PROFILES[weaponId];
  const barrel = BARREL_SPECS[attachments.barrel];
  const grip = GRIP_SPECS[attachments.grip];

  const damage = Math.round(spec.damage * spec.pellets * barrel.damageMult);
  const fireRate = Math.round(60000 / spec.fireIntervalMs);
  const adsMs = computeEffectiveAdsMs(weaponId, attachments);
  const mobility = Math.max(18, Math.min(98, Math.round(100 - (adsMs - 120) * 0.22)));
  const capacity = profile.magSize;

  const effectTags: string[] = [];
  if (barrel.recoilH < 0.9) {
    effectTags.push(`-${Math.round((1 - barrel.recoilH) * 100)}% HORIZ RECOIL`);
  }
  if (barrel.recoilV < 0.9) {
    effectTags.push(`-${Math.round((1 - barrel.recoilV) * 100)}% VERT CLIMB`);
  }
  if (barrel.suppressed) {
    effectTags.push(`-${Math.round((1 - barrel.soundRadiusMult) * 100)}% SOUND`);
  }
  if (grip.recoilMult < 0.95) {
    effectTags.push(`-${Math.round((1 - grip.recoilMult) * 100)}% RECOIL`);
  }
  if (grip.adsMult < 0.95) {
    effectTags.push(`-${Math.round((1 - grip.adsMult) * 100)}% ADS TIME`);
  }
  if (effectTags.length === 0) {
    effectTags.push(`${adsMs}ms ADS`);
  }

  return {
    damage,
    damageMax: 52,
    fireRate,
    fireRateMax: 380,
    mobility,
    mobilityMax: 100,
    capacity,
    capacityMax: 32,
    chamberPlusOne: profile.chamberPlusOne,
    adsMs,
    effectTags,
  };
}

export interface OperatorSavedLoadout {
  weapon: WeaponId;
  secondaryGadget?: SecondaryGadgetId;
  attachments: WeaponAttachments;
}

const FEATURED_KEY = 'prism_featured_operator_v1';
const LOADOUTS_KEY = 'prism_operator_loadouts_v1';
const PROFILE_KEY = 'prism_profile_v1';

export function loadFeaturedOperator(): OperatorId {
  try {
    if (typeof localStorage === 'undefined') return 'cinder';
    const raw = localStorage.getItem(FEATURED_KEY);
    return isValidOperatorId(raw) ? raw : 'cinder';
  } catch {
    return 'cinder';
  }
}

export function saveFeaturedOperator(id: OperatorId): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(FEATURED_KEY, id);
  } catch {
    // ignore storage errors
  }
}

export function loadSavedLoadouts(): Partial<Record<OperatorId, OperatorSavedLoadout>> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(LOADOUTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Partial<Record<OperatorId, OperatorSavedLoadout>> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (!isValidOperatorId(key) || !val || typeof val !== 'object') continue;
      const item = val as Record<string, unknown>;
      const weapon =
        typeof item.weapon === 'string' && item.weapon in WEAPONS
          ? (item.weapon as WeaponId)
          : 'pulse';
      const secondaryGadget =
        typeof item.secondaryGadget === 'string' && item.secondaryGadget in SECONDARY_GADGET_META
          ? (item.secondaryGadget as SecondaryGadgetId)
          : undefined;
      const attachments = sanitizeAttachments(
        item.attachments && typeof item.attachments === 'object'
          ? (item.attachments as Partial<WeaponAttachments>)
          : DEFAULT_ATTACHMENTS
      );
      out[key] = { weapon, secondaryGadget, attachments };
    }
    return out;
  } catch {
    return {};
  }
}

export function saveOperatorLoadout(
  operatorId: OperatorId,
  loadout: OperatorSavedLoadout
): Partial<Record<OperatorId, OperatorSavedLoadout>> {
  const existing = loadSavedLoadouts();
  const next: Partial<Record<OperatorId, OperatorSavedLoadout>> = {
    ...existing,
    [operatorId]: {
      weapon: loadout.weapon,
      secondaryGadget: loadout.secondaryGadget,
      attachments: sanitizeAttachments(loadout.attachments),
    },
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOADOUTS_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage errors
  }
  return next;
}

export interface LocalProfileStats {
  level: number;
  xpPct: number;
  drillsCompleted: number;
  matchesPlayed: number;
}

export function loadLocalProfile(): LocalProfileStats {
  try {
    if (typeof localStorage === 'undefined') {
      return { level: 14, xpPct: 68, drillsCompleted: 2, matchesPlayed: 12 };
    }
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return { level: 14, xpPct: 68, drillsCompleted: 2, matchesPlayed: 12 };
    const p = JSON.parse(raw) as Partial<LocalProfileStats>;
    return {
      level: typeof p.level === 'number' && Number.isFinite(p.level) ? Math.max(1, Math.round(p.level)) : 14,
      xpPct: typeof p.xpPct === 'number' && Number.isFinite(p.xpPct) ? Math.max(0, Math.min(100, Math.round(p.xpPct))) : 68,
      drillsCompleted: typeof p.drillsCompleted === 'number' ? Math.max(0, Math.min(3, Math.round(p.drillsCompleted))) : 2,
      matchesPlayed: typeof p.matchesPlayed === 'number' ? Math.max(0, Math.round(p.matchesPlayed)) : 12,
    };
  } catch {
    return { level: 14, xpPct: 68, drillsCompleted: 2, matchesPlayed: 12 };
  }
}
