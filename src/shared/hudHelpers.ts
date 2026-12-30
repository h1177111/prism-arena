import type { OperatorId } from './operators.ts';
import { TACTICAL_WEAPON_PROFILES } from './gunplay.ts';
import type { PlayerState, TeamId, WeaponId } from './types.ts';

export interface OperatorEmblemMeta {
  label: string;
  primary: string;
  secondary: string;
  badgeShape: 'hex' | 'shield' | 'diamond' | 'octagon' | 'chevron';
}

export const OPERATOR_EMBLEM_META: Record<OperatorId, OperatorEmblemMeta> = {
  cinder: { label: 'Thermal Breacher', primary: '#f97316', secondary: '#fed7aa', badgeShape: 'hex' },
  torrent: { label: 'Hydro-Lance Breacher', primary: '#06b6d4', secondary: '#a5f3fc', badgeShape: 'chevron' },
  bulwark: { label: 'Tower Shield Vanguard', primary: '#3b82f6', secondary: '#bfdbfe', badgeShape: 'shield' },
  visor: { label: 'Front-Plate Striker', primary: '#eab308', secondary: '#fef08a', badgeShape: 'diamond' },
  tether: { label: 'Gravity Trapper', primary: '#ec4899', secondary: '#fbcfe8', badgeShape: 'octagon' },
  veil: { label: 'Optic Concealment', primary: '#94a3b8', secondary: '#e2e8f0', badgeShape: 'diamond' },
  sonar: { label: 'Intel & Motion Recon', primary: '#f59e0b', secondary: '#fde68a', badgeShape: 'octagon' },
  wraith: { label: 'Phase Infiltrator', primary: '#6366f1', secondary: '#c7d2fe', badgeShape: 'chevron' },
  quell: { label: 'Anti-Gadget EMP', primary: '#818cf8', secondary: '#e0e7ff', badgeShape: 'hex' },
  glint: { label: 'Ranged Soft Breacher', primary: '#fb923c', secondary: '#ffedd5', badgeShape: 'chevron' },
  plate: { label: 'Armor Supplier', primary: '#38bdf8', secondary: '#bae6fd', badgeShape: 'shield' },
  mender: { label: 'Combat Medic', primary: '#10b981', secondary: '#a7f3d0', badgeShape: 'hex' },
  static: { label: 'Signal Jammer', primary: '#a855f7', secondary: '#e9d5ff', badgeShape: 'octagon' },
  arc: { label: 'Perimeter Shock', primary: '#0ea5e9', secondary: '#bae6fd', badgeShape: 'diamond' },
  siphon: { label: 'Active Interceptor', primary: '#14b8a6', secondary: '#99f6e4', badgeShape: 'shield' },
  rampart: { label: 'Barrier Architect', primary: '#f43f5e', secondary: '#fecdd3', badgeShape: 'shield' },
  volt: { label: 'Wall Denial Specialist', primary: '#38bdf8', secondary: '#e0f2fe', badgeShape: 'hex' },
  prism: { label: 'Optic Recon Defender', primary: '#22d3ee', secondary: '#cffafe', badgeShape: 'diamond' },
  snare: { label: 'Doorway Trap Specialist', primary: '#f43f5e', secondary: '#fda4af', badgeShape: 'octagon' },
  aegis: { label: 'Cryo Area Anchor', primary: '#67e8f9', secondary: '#ecfeff', badgeShape: 'hex' },
};

export interface MatchBarSlot {
  playerId: string;
  name: string;
  operatorId: OperatorId;
  alive: boolean;
  downed: boolean;
  unknown: boolean;
  isLocal: boolean;
}

export function buildMatchBarSlots(
  players: readonly PlayerState[],
  team: TeamId,
  localTeam: TeamId | null,
  localPlayerId: string | null,
  identifiedEnemyIds: readonly string[],
  nowEpoch: number,
  maxSlots = 5
): MatchBarSlot[] {
  const identifiedSet = new Set(identifiedEnemyIds);
  const teamPlayers = players
    .filter((p) => p.team === team)
    .sort((a, b) => {
      if (a.id === localPlayerId) return -1;
      if (b.id === localPlayerId) return 1;
      return a.id.localeCompare(b.id);
    })
    .slice(0, maxSlots);

  return teamPlayers.map((p) => {
    const alive = !p.eliminated && p.deadUntil <= nowEpoch;
    const isEnemy = localTeam !== null && p.team !== localTeam;
    const isRevealed =
      !isEnemy ||
      !alive ||
      identifiedSet.has(p.id) ||
      p.revealedUntil > nowEpoch;

    return {
      playerId: p.id,
      name: p.name,
      operatorId: p.operatorId,
      alive,
      downed: Boolean(p.downed && alive),
      unknown: isEnemy && !isRevealed,
      isLocal: p.id === localPlayerId,
    };
  });
}

export interface FormattedChamberedAmmo {
  magCount: number;
  chamberedPlusOne: boolean;
  totalDisplay: string;
  magSize: number;
}

export function formatChamberedAmmo(
  energy: number,
  weapon: WeaponId
): FormattedChamberedAmmo {
  const prof = TACTICAL_WEAPON_PROFILES[weapon];
  const rounded = Math.max(0, Math.round(energy));
  const chamberedPlusOne = prof.chamberPlusOne && rounded > prof.magSize;
  const magCount = chamberedPlusOne ? prof.magSize : rounded;
  return {
    magCount,
    chamberedPlusOne,
    totalDisplay: chamberedPlusOne ? `${prof.magSize}+1` : `${rounded}`,
    magSize: prof.magSize,
  };
}

export interface PromptToken {
  kind: 'key' | 'text';
  value: string;
}

/**
 * Splits a tactical HUD prompt like "HOLD [SPACE] TO RAPPEL" or "[SPACE] VAULT WINDOW"
 * into crisp keycap and text tokens for Siege-authentic keycap badge rendering.
 */
export function parsePromptKeycaps(prompt: string): PromptToken[] {
  const tokens: PromptToken[] = [];
  const regex = /\[([^\]]+)\]/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(prompt)) !== null) {
    if (match.index > lastIndex) {
      const text = prompt.slice(lastIndex, match.index);
      if (text.length > 0) tokens.push({ kind: 'text', value: text });
    }
    const keyLabel = match[1].trim();
    if (keyLabel.length > 0) {
      tokens.push({ kind: 'key', value: keyLabel });
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < prompt.length) {
    tokens.push({ kind: 'text', value: prompt.slice(lastIndex) });
  }
  return tokens;
}

export function formatRappelStatusBadge(
  rappelling: boolean,
  inverted: boolean,
  wallSprinting: boolean
): string | null {
  if (!rappelling) return null;
  if (inverted) return 'INVERTED RAPPEL · [C] UPRIGHT';
  if (wallSprinting) return 'RAPPEL WALL-SPRINT';
  return 'RAPPEL · [C] INVERT · [G] BREACH';
}
