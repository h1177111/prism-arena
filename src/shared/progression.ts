import { MAP_LIST, isValidMapId } from './maps.ts';
import type { OperatorId } from './operators.ts';
import type { MapId } from './types.ts';

export type PlaylistType =
  | 'quick_match'
  | 'unranked'
  | 'ranked'
  | 'custom'
  | 'versus_bots'
  | 'arcade'
  | 'classic';

export type TacticalObjectiveMode = 'bomb' | 'secure_zone' | 'hostage';
export type BotDifficulty = 'recruit' | 'tactical' | 'veteran';
export type LeaderboardSort = 'mmr' | 'win_rate' | 'kd';
export type ReputationStanding = 'exemplary' | 'esteemed' | 'caution' | 'probation';

export interface CustomMatchRules {
  playlist: PlaylistType;
  objectiveMode: TacticalObjectiveMode;
  roundsToWin: number;
  overtimeEnabled: boolean;
  prepSec: number;
  actionSec: number;
  plantSec: number;
  bansEnabled: boolean;
  friendlyFire: boolean;
  mapPool: MapId[];
  botDifficulty: BotDifficulty;
}

export const ALL_MAP_IDS: readonly MapId[] = MAP_LIST.map((m) => m.id);

export function isValidPlaylistType(v: unknown): v is PlaylistType {
  return (
    v === 'quick_match' ||
    v === 'unranked' ||
    v === 'ranked' ||
    v === 'custom' ||
    v === 'versus_bots' ||
    v === 'arcade' ||
    v === 'classic'
  );
}

export function isValidObjectiveMode(v: unknown): v is TacticalObjectiveMode {
  return v === 'bomb' || v === 'secure_zone' || v === 'hostage';
}

export function isValidBotDifficulty(v: unknown): v is BotDifficulty {
  return v === 'recruit' || v === 'tactical' || v === 'veteran';
}

export function getDefaultRulesForPlaylist(playlist: PlaylistType): CustomMatchRules {
  switch (playlist) {
    case 'quick_match':
      return {
        playlist: 'quick_match',
        objectiveMode: 'bomb',
        roundsToWin: 3,
        overtimeEnabled: true,
        prepSec: 30,
        actionSec: 150,
        plantSec: 7,
        bansEnabled: false,
        friendlyFire: false,
        mapPool: [...ALL_MAP_IDS],
        botDifficulty: 'tactical',
      };
    case 'ranked':
      return {
        playlist: 'ranked',
        objectiveMode: 'bomb',
        roundsToWin: 4,
        overtimeEnabled: true,
        prepSec: 45,
        actionSec: 180,
        plantSec: 7,
        bansEnabled: true,
        friendlyFire: true,
        mapPool: [...ALL_MAP_IDS],
        botDifficulty: 'veteran',
      };
    case 'versus_bots':
      return {
        playlist: 'versus_bots',
        objectiveMode: 'bomb',
        roundsToWin: 3,
        overtimeEnabled: false,
        prepSec: 25,
        actionSec: 165,
        plantSec: 6,
        bansEnabled: false,
        friendlyFire: false,
        mapPool: [...ALL_MAP_IDS],
        botDifficulty: 'tactical',
      };
    case 'arcade':
      return {
        playlist: 'arcade',
        objectiveMode: 'secure_zone',
        roundsToWin: 2,
        overtimeEnabled: false,
        prepSec: 15,
        actionSec: 90,
        plantSec: 5,
        bansEnabled: false,
        friendlyFire: false,
        mapPool: [...ALL_MAP_IDS],
        botDifficulty: 'tactical',
      };
    case 'custom':
      return {
        playlist: 'custom',
        objectiveMode: 'bomb',
        roundsToWin: 4,
        overtimeEnabled: true,
        prepSec: 45,
        actionSec: 180,
        plantSec: 7,
        bansEnabled: true,
        friendlyFire: true,
        mapPool: [...ALL_MAP_IDS],
        botDifficulty: 'tactical',
      };
    case 'classic':
      return {
        playlist: 'classic',
        objectiveMode: 'bomb',
        roundsToWin: 4,
        overtimeEnabled: false,
        prepSec: 15,
        actionSec: 180,
        plantSec: 7,
        bansEnabled: false,
        friendlyFire: false,
        mapPool: [...ALL_MAP_IDS],
        botDifficulty: 'tactical',
      };
    case 'unranked':
    default:
      return {
        playlist: 'unranked',
        objectiveMode: 'bomb',
        roundsToWin: 4,
        overtimeEnabled: true,
        prepSec: 45,
        actionSec: 180,
        plantSec: 7,
        bansEnabled: true,
        friendlyFire: true,
        mapPool: [...ALL_MAP_IDS],
        botDifficulty: 'tactical',
      };
  }
}

export function sanitizeCustomMatchRules(
  raw?: Partial<CustomMatchRules> | null
): CustomMatchRules {
  const playlist: PlaylistType = isValidPlaylistType(raw?.playlist) ? raw.playlist : 'unranked';
  const base = getDefaultRulesForPlaylist(playlist);
  if (!raw) return base;

  const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
    return Math.max(min, Math.min(max, Math.round(v)));
  };

  let mapPool = base.mapPool;
  if (Array.isArray(raw.mapPool)) {
    const valid = Array.from(new Set(raw.mapPool.filter((m): m is MapId => isValidMapId(m))));
    if (valid.length > 0) mapPool = valid;
  }

  return {
    playlist,
    objectiveMode: isValidObjectiveMode(raw.objectiveMode)
      ? raw.objectiveMode
      : base.objectiveMode,
    roundsToWin: clampInt(raw.roundsToWin, 2, 6, base.roundsToWin),
    overtimeEnabled:
      typeof raw.overtimeEnabled === 'boolean' ? raw.overtimeEnabled : base.overtimeEnabled,
    prepSec: clampInt(raw.prepSec, 15, 60, base.prepSec),
    actionSec: clampInt(raw.actionSec, 60, 300, base.actionSec),
    plantSec: clampInt(raw.plantSec, 4, 10, base.plantSec),
    bansEnabled: typeof raw.bansEnabled === 'boolean' ? raw.bansEnabled : base.bansEnabled,
    friendlyFire: typeof raw.friendlyFire === 'boolean' ? raw.friendlyFire : base.friendlyFire,
    mapPool,
    botDifficulty: isValidBotDifficulty(raw.botDifficulty)
      ? raw.botDifficulty
      : base.botDifficulty,
  };
}

// ============================================================================
// ORIGINAL RANK TIERS & MMR SYSTEM (PRISM BRONZE -> APEX PRISM)
// ============================================================================

export type RankTierId =
  | 'unranked'
  | 'prism_bronze'
  | 'prism_silver'
  | 'prism_gold'
  | 'prism_cobalt'
  | 'prism_amber'
  | 'prism_diamond'
  | 'apex_prism';

export interface RankTierSpec {
  id: RankTierId;
  name: string;
  minMmr: number;
  maxMmr: number;
  accentHex: string;
  hasDivisions: boolean;
}

export const PLACEMENT_MATCHES_REQUIRED = 5;
export const INITIAL_RANKED_MMR = 1350;
export const RANKED_ABANDON_MMR_PENALTY = 30;
export const CURRENT_SEASON_ID = 'S01';
export const CURRENT_SEASON_NAME = 'Season 01 · Prism Breach';

export const RANK_TIERS: readonly RankTierSpec[] = [
  { id: 'prism_bronze', name: 'Prism Bronze', minMmr: 0, maxMmr: 1199, accentHex: '#cd7f32', hasDivisions: true },
  { id: 'prism_silver', name: 'Prism Silver', minMmr: 1200, maxMmr: 1499, accentHex: '#cbd5e1', hasDivisions: true },
  { id: 'prism_gold', name: 'Prism Gold', minMmr: 1500, maxMmr: 1799, accentHex: '#facc15', hasDivisions: true },
  { id: 'prism_cobalt', name: 'Prism Cobalt', minMmr: 1800, maxMmr: 2099, accentHex: '#38bdf8', hasDivisions: true },
  { id: 'prism_amber', name: 'Prism Amber', minMmr: 2100, maxMmr: 2399, accentHex: '#f59e0b', hasDivisions: true },
  { id: 'prism_diamond', name: 'Prism Diamond', minMmr: 2400, maxMmr: 2699, accentHex: '#a78bfa', hasDivisions: true },
  { id: 'apex_prism', name: 'Apex Prism', minMmr: 2700, maxMmr: 9999, accentHex: '#22d3ee', hasDivisions: false },
];

export interface RankTierInfo {
  tierId: RankTierId;
  label: string;
  division: 'III' | 'II' | 'I' | null;
  accentHex: string;
  mmr: number;
  nextTierMmr: number | null;
  progressPct: number;
  isPlacement: boolean;
  placementPlayed: number;
  placementRequired: number;
}

export function getRankTierInfo(mmr: number, placementMatches: number): RankTierInfo {
  const safeMmr = Math.max(0, Math.round(mmr));
  const safePlacements = Math.max(0, Math.round(placementMatches));
  if (safePlacements < PLACEMENT_MATCHES_REQUIRED) {
    return {
      tierId: 'unranked',
      label: `Placement (${safePlacements}/${PLACEMENT_MATCHES_REQUIRED})`,
      division: null,
      accentHex: '#94a3b8',
      mmr: safeMmr,
      nextTierMmr: null,
      progressPct: Math.round((safePlacements / PLACEMENT_MATCHES_REQUIRED) * 100),
      isPlacement: true,
      placementPlayed: safePlacements,
      placementRequired: PLACEMENT_MATCHES_REQUIRED,
    };
  }

  let spec = RANK_TIERS[0]!;
  for (const t of RANK_TIERS) {
    if (safeMmr >= t.minMmr) spec = t;
  }

  if (!spec.hasDivisions) {
    return {
      tierId: spec.id,
      label: spec.name,
      division: null,
      accentHex: spec.accentHex,
      mmr: safeMmr,
      nextTierMmr: null,
      progressPct: 100,
      isPlacement: false,
      placementPlayed: safePlacements,
      placementRequired: PLACEMENT_MATCHES_REQUIRED,
    };
  }

  const span = Math.max(1, spec.maxMmr - spec.minMmr + 1);
  const rel = Math.max(0, Math.min(span - 1, safeMmr - spec.minMmr));
  const divIdx = Math.min(2, Math.floor((rel / span) * 3));
  const division: 'III' | 'II' | 'I' = divIdx === 0 ? 'III' : divIdx === 1 ? 'II' : 'I';
  const progressPct = Math.max(0, Math.min(100, Math.round((rel / span) * 100)));

  return {
    tierId: spec.id,
    label: `${spec.name} ${division}`,
    division,
    accentHex: spec.accentHex,
    mmr: safeMmr,
    nextTierMmr: spec.maxMmr + 1,
    progressPct,
    isPlacement: false,
    placementPlayed: safePlacements,
    placementRequired: PLACEMENT_MATCHES_REQUIRED,
  };
}

export function calculateRankedMmrDelta(input: {
  won: boolean;
  draw?: boolean;
  currentMmr: number;
  opponentAvgMmr?: number;
  placementMatches: number;
  kills: number;
  deaths: number;
  plants: number;
  defuses: number;
}): number {
  if (input.draw) return 0;
  const oppMmr = input.opponentAvgMmr ?? input.currentMmr;
  const expected = 1 / (1 + Math.pow(10, (oppMmr - input.currentMmr) / 400));
  const kFactor = input.placementMatches < PLACEMENT_MATCHES_REQUIRED ? 72 : 44;
  const score = input.won ? 1 : 0;
  const kd = input.kills / Math.max(1, input.deaths);
  const perfBonus = Math.max(
    -6,
    Math.min(10, Math.round((kd - 1.0) * 4 + (input.plants + input.defuses) * 2))
  );
  const raw = Math.round(kFactor * (score - expected)) + perfBonus;
  if (input.won) return Math.max(12, Math.min(54, raw));
  return Math.max(-48, Math.min(-10, raw));
}

export function computeReputationStanding(
  abandonCount: number,
  abandonWarnings: number
): ReputationStanding {
  if (abandonCount >= 3 || abandonWarnings >= 4) return 'probation';
  if (abandonCount >= 1 || abandonWarnings >= 2) return 'caution';
  if (abandonWarnings === 1) return 'esteemed';
  return 'exemplary';
}

// ============================================================================
// CLEARANCE LEVEL, XP, SEASON 01 TRACK & ORIGINAL COSMETICS
// ============================================================================

export interface ClearanceLevelInfo {
  level: number;
  totalXp: number;
  currentLevelXp: number;
  nextLevelXp: number;
  xpPct: number;
}

export function xpNeededForLevel(level: number): number {
  return 1000 + Math.max(0, level - 1) * 250;
}

export function computeClearanceLevel(totalXp: number): ClearanceLevelInfo {
  let rem = Math.max(0, Math.floor(totalXp));
  let level = 1;
  while (rem >= xpNeededForLevel(level) && level < 200) {
    rem -= xpNeededForLevel(level);
    level += 1;
  }
  const nextLevelXp = xpNeededForLevel(level);
  return {
    level,
    totalXp: Math.max(0, Math.floor(totalXp)),
    currentLevelXp: rem,
    nextLevelXp,
    xpPct: Math.max(0, Math.min(100, Math.round((rem / nextLevelXp) * 100))),
  };
}

export function calculateMatchXp(input: {
  won: boolean;
  roundsWon: number;
  kills: number;
  headshots: number;
  plants: number;
  defuses: number;
  playlist: PlaylistType;
}): number {
  const base = input.won ? 420 : 210;
  const roundBonus = Math.max(0, input.roundsWon) * 45;
  const combatBonus =
    Math.max(0, input.kills) * 25 +
    Math.max(0, input.headshots) * 15 +
    Math.max(0, input.plants + input.defuses) * 55;
  const mult = input.playlist === 'ranked' ? 1.25 : input.playlist === 'arcade' ? 0.85 : 1.0;
  return Math.max(100, Math.min(2400, Math.round((base + roundBonus + combatBonus) * mult)));
}

export interface CosmeticItem {
  id: string;
  kind: 'title' | 'badge';
  label: string;
  accentHex: string;
  unlockHint: string;
}

export const COSMETIC_CATALOG: readonly CosmeticItem[] = [
  { id: 'badge_prism_recruit', kind: 'badge', label: 'Prism Recruit', accentHex: '#38bdf8', unlockHint: 'Default clearance badge' },
  { id: 'title_field_operator', kind: 'title', label: 'Field Operator', accentHex: '#cbd5e1', unlockHint: 'Default service title' },
  { id: 'badge_cobalt_signal', kind: 'badge', label: 'Cobalt Signal', accentHex: '#0ea5e9', unlockHint: 'Season 01 Tier 1 (500 S01 XP)' },
  { id: 'title_breach_specialist', kind: 'title', label: 'Hard-Breach Specialist', accentHex: '#f59e0b', unlockHint: 'Season 01 Tier 3 (1,800 S01 XP)' },
  { id: 'badge_vault_cracker', kind: 'badge', label: 'Vault Cracker', accentHex: '#eab308', unlockHint: 'Season 01 Tier 5 (3,500 S01 XP)' },
  { id: 'title_alpine_sentinel', kind: 'title', label: 'Alpine Sentinel', accentHex: '#a855f7', unlockHint: 'Season 01 Tier 6 (4,500 S01 XP)' },
  { id: 'badge_solar_flare', kind: 'badge', label: 'Solar Flare', accentHex: '#fbbf24', unlockHint: 'Season 01 Tier 9 (8,000 S01 XP)' },
  { id: 'badge_s01_master', kind: 'badge', label: 'S01 Prism Master', accentHex: '#22d3ee', unlockHint: 'Season 01 Tier 10 (10,000 S01 XP)' },
  { id: 'title_ranked_contender', kind: 'title', label: 'Ranked Contender', accentHex: '#38bdf8', unlockHint: 'Complete 5 Ranked placement matches' },
  { id: 'title_sharp_optic', kind: 'title', label: 'Zero-Drift Marksman', accentHex: '#facc15', unlockHint: 'Land 15 career headshots' },
  { id: 'title_demolition_lead', kind: 'title', label: 'Demolition Lead', accentHex: '#fb923c', unlockHint: 'Complete 5 career plants or defuses' },
];

export interface SeasonTrackTier {
  tier: number;
  requiredXp: number;
  rewardId: string;
  rewardLabel: string;
  rewardKind: 'badge' | 'title';
}

export const SEASON_01_TRACK: readonly SeasonTrackTier[] = [
  { tier: 1, requiredXp: 500, rewardId: 'badge_cobalt_signal', rewardLabel: 'Cobalt Signal Badge', rewardKind: 'badge' },
  { tier: 2, requiredXp: 1100, rewardId: 'badge_cobalt_signal', rewardLabel: 'Sovereign Crest XP Boost', rewardKind: 'badge' },
  { tier: 3, requiredXp: 1800, rewardId: 'title_breach_specialist', rewardLabel: 'Hard-Breach Specialist Title', rewardKind: 'title' },
  { tier: 4, requiredXp: 2600, rewardId: 'title_breach_specialist', rewardLabel: 'Gantry Dusk Calling Strip', rewardKind: 'title' },
  { tier: 5, requiredXp: 3500, rewardId: 'badge_vault_cracker', rewardLabel: 'Vault Cracker Badge', rewardKind: 'badge' },
  { tier: 6, requiredXp: 4500, rewardId: 'title_alpine_sentinel', rewardLabel: 'Alpine Sentinel Title', rewardKind: 'title' },
  { tier: 7, requiredXp: 5600, rewardId: 'title_alpine_sentinel', rewardLabel: 'Prism Vanguard Insignia', rewardKind: 'title' },
  { tier: 8, requiredXp: 6800, rewardId: 'badge_solar_flare', rewardLabel: 'Apex Tactician Milestone', rewardKind: 'badge' },
  { tier: 9, requiredXp: 8000, rewardId: 'badge_solar_flare', rewardLabel: 'Solar Flare Badge', rewardKind: 'badge' },
  { tier: 10, requiredXp: 10000, rewardId: 'badge_s01_master', rewardLabel: 'S01 Prism Master Badge', rewardKind: 'badge' },
];

export function computeUnlockedCosmetics(stats: {
  seasonXp: number;
  placementMatches: number;
  headshots: number;
  plants: number;
  defuses: number;
}): string[] {
  const unlocked = new Set<string>(['badge_prism_recruit', 'title_field_operator']);
  for (const tier of SEASON_01_TRACK) {
    if (stats.seasonXp >= tier.requiredXp) {
      unlocked.add(tier.rewardId);
    }
  }
  if (stats.placementMatches >= PLACEMENT_MATCHES_REQUIRED) {
    unlocked.add('title_ranked_contender');
  }
  if (stats.headshots >= 15) {
    unlocked.add('title_sharp_optic');
  }
  if (stats.plants + stats.defuses >= 5) {
    unlocked.add('title_demolition_lead');
  }
  return Array.from(unlocked);
}

// ============================================================================
// DAILY CHALLENGES / DRILLS (UTC DATE-SEEDED)
// ============================================================================

export type ChallengeMetric =
  | 'matches_played'
  | 'wins'
  | 'eliminations'
  | 'headshots'
  | 'objective_actions'
  | 'walls_breached';

export interface DailyChallengeTemplate {
  id: string;
  title: string;
  metric: ChallengeMetric;
  target: number;
  xpReward: number;
}

const DAILY_CHALLENGE_POOL: readonly DailyChallengeTemplate[] = [
  { id: 'drill_play_2', title: 'Complete 2 Tactical Matches', metric: 'matches_played', target: 2, xpReward: 250 },
  { id: 'drill_elim_6', title: 'Score 6 Eliminations', metric: 'eliminations', target: 6, xpReward: 300 },
  { id: 'drill_breach_2', title: 'Breach 2 Soft Walls', metric: 'walls_breached', target: 2, xpReward: 250 },
  { id: 'drill_obj_2', title: 'Plant or Defuse 2 Objectives', metric: 'objective_actions', target: 2, xpReward: 350 },
  { id: 'drill_hs_3', title: 'Land 3 Headshot Eliminations', metric: 'headshots', target: 3, xpReward: 300 },
  { id: 'drill_win_1', title: 'Win 1 Match in Any Playlist', metric: 'wins', target: 1, xpReward: 300 },
];

export function getUtcDateKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function generateDailyChallengesForDate(dateKey: string): DailyChallengeTemplate[] {
  let hash = 2166136261;
  for (let i = 0; i < dateKey.length; i++) {
    hash ^= dateKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const start = Math.abs(hash) % DAILY_CHALLENGE_POOL.length;
  const out: DailyChallengeTemplate[] = [];
  for (let i = 0; i < 3; i++) {
    out.push(DAILY_CHALLENGE_POOL[(start + i * 2) % DAILY_CHALLENGE_POOL.length]!);
  }
  return out;
}

// ============================================================================
// SHARED CAREER & LEADERBOARD DTOs
// ============================================================================

export interface DailyChallengeDto {
  id: string;
  title: string;
  metric: ChallengeMetric;
  progress: number;
  target: number;
  xpReward: number;
  completed: boolean;
}

export interface OperatorCareerStatDto {
  operatorId: OperatorId;
  matches: number;
  wins: number;
  winRatePct: number;
  kills: number;
  deaths: number;
  kd: number;
  headshots: number;
  plants: number;
  defuses: number;
}

export interface MatchHistoryEntryDto {
  id: number;
  matchId: number;
  playlist: PlaylistType;
  objectiveMode: TacticalObjectiveMode;
  mapId: MapId;
  operatorId: OperatorId;
  won: boolean;
  draw: boolean;
  roundsWon: number;
  roundsLost: number;
  kills: number;
  deaths: number;
  headshots: number;
  plants: number;
  defuses: number;
  xpGained: number;
  mmrDelta: number;
  playedAt: number;
}

export interface PlayerProfileDto {
  userId: string;
  username: string;
  displayName: string;
  clearance: ClearanceLevelInfo;
  seasonId: string;
  seasonName: string;
  seasonXp: number;
  seasonTier: number;
  ranked: RankTierInfo & {
    peakMmr: number;
    wins: number;
    losses: number;
  };
  career: {
    matchesPlayed: number;
    wins: number;
    losses: number;
    winRatePct: number;
    kills: number;
    deaths: number;
    kd: number;
    headshots: number;
    plants: number;
    defuses: number;
  };
  reputation: {
    standing: ReputationStanding;
    abandonCount: number;
    abandonWarnings: number;
  };
  cosmetics: {
    equippedTitle: string;
    equippedBadge: string;
    unlockedIds: string[];
  };
  dailyChallenges: DailyChallengeDto[];
  operatorStats: OperatorCareerStatDto[];
  matchHistory: MatchHistoryEntryDto[];
}

export interface LeaderboardEntryDto {
  rank: number;
  userId: string;
  displayName: string;
  equippedBadge: string;
  equippedTitle: string;
  level: number;
  mmr: number;
  rankLabel: string;
  rankAccentHex: string;
  matchesPlayed: number;
  wins: number;
  winRatePct: number;
  kills: number;
  deaths: number;
  kd: number;
}

export interface MatchCompletionPlayerSummary {
  playerId: string;
  name: string;
  isBot: boolean;
  team: 'cobalt' | 'crimson';
  operatorId: OperatorId;
  won: boolean;
  draw: boolean;
  roundsWon: number;
  roundsLost: number;
  kills: number;
  deaths: number;
  headshots: number;
  plants: number;
  defuses: number;
  wallsBreached: number;
}

export interface MatchCompletionSummary {
  matchId: number;
  mode: 'tactical' | 'classic';
  playlist: PlaylistType;
  objectiveMode: TacticalObjectiveMode;
  mapId: MapId;
  players: MatchCompletionPlayerSummary[];
}
