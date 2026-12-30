import type {
  LeaderboardEntryDto,
  LeaderboardSort,
  PlayerProfileDto,
  PlaylistType,
  TacticalObjectiveMode,
} from '../shared/progression.ts';
import type { OperatorId } from '../shared/operators.ts';
import type { MapId } from '../shared/types.ts';
import { isOfflineModeForced } from './mobile.ts';

export interface AuthResponse {
  authenticated: boolean;
  profile: PlayerProfileDto | null;
  error?: string;
}

export interface LocalMatchReportPayload {
  matchId: number;
  playlist: PlaylistType;
  objectiveMode: TacticalObjectiveMode;
  mapId: MapId;
  operatorId: OperatorId;
  won: boolean;
  draw?: boolean;
  roundsWon: number;
  roundsLost: number;
  kills: number;
  deaths: number;
  headshots: number;
  plants: number;
  defuses: number;
  wallsBreached?: number;
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T | null> {
  if (isOfflineModeForced() || typeof fetch === 'undefined') return null;
  try {
    const res = await fetch(url, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      ...init,
    });
    const data = (await res.json().catch(() => null)) as T | null;
    return data;
  } catch {
    return null;
  }
}

export async function fetchCurrentUser(): Promise<AuthResponse> {
  const data = await apiFetch<AuthResponse>('/api/auth/me');
  if (!data) return { authenticated: false, profile: null };
  return data;
}

export async function registerAccount(input: {
  username: string;
  password: string;
  displayName?: string;
}): Promise<AuthResponse> {
  const data = await apiFetch<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (!data) {
    return { authenticated: false, profile: null, error: 'Server unreachable (offline mode).' };
  }
  return data;
}

export async function loginAccount(input: {
  username: string;
  password: string;
}): Promise<AuthResponse> {
  const data = await apiFetch<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (!data) {
    return { authenticated: false, profile: null, error: 'Server unreachable (offline mode).' };
  }
  return data;
}

export async function logoutAccount(): Promise<boolean> {
  const data = await apiFetch<{ ok?: boolean }>('/api/auth/logout', { method: 'POST' });
  return Boolean(data?.ok);
}

export async function equipCosmetics(input: {
  equippedTitle?: string;
  equippedBadge?: string;
}): Promise<{ profile: PlayerProfileDto | null; error?: string }> {
  const data = await apiFetch<{ profile?: PlayerProfileDto; error?: string }>(
    '/api/profile/cosmetics',
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    }
  );
  if (!data) return { profile: null, error: 'Unable to reach server.' };
  return { profile: data.profile ?? null, error: data.error };
}

export async function fetchLeaderboard(
  sort: LeaderboardSort = 'mmr',
  limit = 25
): Promise<LeaderboardEntryDto[]> {
  const data = await apiFetch<{ entries?: LeaderboardEntryDto[] }>(
    `/api/leaderboard?sort=${encodeURIComponent(sort)}&limit=${limit}`
  );
  return data?.entries ?? [];
}

export async function reportLocalMatch(
  payload: LocalMatchReportPayload
): Promise<{
  profile: PlayerProfileDto | null;
  outcome: {
    xpGained: number;
    mmrDelta: number;
    newLevel: number;
    newMmr: number;
    rankLabel: string;
  } | null;
}> {
  const data = await apiFetch<{
    profile?: PlayerProfileDto;
    outcome?: {
      xpGained: number;
      mmrDelta: number;
      newLevel: number;
      newMmr: number;
      rankLabel: string;
    };
  }>('/api/matches/report', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return {
    profile: data?.profile ?? null,
    outcome: data?.outcome ?? null,
  };
}
