import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  COSMETIC_CATALOG,
  CURRENT_SEASON_ID,
  CURRENT_SEASON_NAME,
  INITIAL_RANKED_MMR,
  RANKED_ABANDON_MMR_PENALTY,
  SEASON_01_TRACK,
  calculateMatchXp,
  calculateRankedMmrDelta,
  computeClearanceLevel,
  computeReputationStanding,
  computeUnlockedCosmetics,
  generateDailyChallengesForDate,
  getRankTierInfo,
  getUtcDateKey,
  type DailyChallengeDto,
  type LeaderboardEntryDto,
  type LeaderboardSort,
  type MatchHistoryEntryDto,
  type OperatorCareerStatDto,
  type PlayerProfileDto,
  type PlaylistType,
  type TacticalObjectiveMode,
} from '../shared/progression.ts';
import type { OperatorId } from '../shared/operators.ts';
import type { MapId } from '../shared/types.ts';
import { SESSION_TTL_MS, hashSessionToken } from './auth.ts';

export interface UserRecord {
  id: string;
  username: string;
  displayName: string;
  passwordHash: string;
  createdAt: number;
}

export interface RecordMatchInput {
  userId: string;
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
  opponentAvgMmr?: number;
  playedAt?: number;
}

export interface RecordedMatchOutcome {
  xpGained: number;
  challengeXpBonus: number;
  mmrDelta: number;
  newLevel: number;
  newMmr: number;
  rankLabel: string;
}

export interface DatabaseRepository {
  createUser(input: {
    username: string;
    displayName: string;
    passwordHash: string;
  }): UserRecord;
  findUserByUsername(username: string): UserRecord | null;
  findUserById(userId: string): UserRecord | null;
  createSession(userId: string, rawToken: string, nowMs?: number): void;
  findUserBySessionToken(rawToken: string, nowMs?: number): UserRecord | null;
  deleteSession(rawToken: string): void;
  getPlayerProfile(userId: string, nowMs?: number): PlayerProfileDto | null;
  updateEquippedCosmetics(
    userId: string,
    input: { equippedTitle?: string; equippedBadge?: string }
  ): PlayerProfileDto | null;
  recordMatchResult(input: RecordMatchInput): RecordedMatchOutcome | null;
  recordAbandonPenalty(userId: string, reason: string, nowMs?: number): void;
  recordModerationLog(entry: {
    userId: string | null;
    targetId: string;
    kind: string;
    reason: string;
    nowMs?: number;
  }): void;
  getLeaderboard(sortBy: LeaderboardSort, limit?: number): LeaderboardEntryDto[];
  close(): void;
}

interface RawUserRow {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  created_at: number;
  total_xp: number;
  season_xp: number;
  mmr: number;
  peak_mmr: number;
  placement_matches: number;
  ranked_wins: number;
  ranked_losses: number;
  matches_played: number;
  wins: number;
  losses: number;
  kills: number;
  deaths: number;
  headshots: number;
  plants: number;
  defuses: number;
  abandon_count: number;
  abandon_warnings: number;
  equipped_title: string;
  equipped_badge: string;
}

export class SqliteDatabaseRepository implements DatabaseRepository {
  private db: DatabaseSync;

  constructor(dbPath = path.resolve(process.cwd(), 'data', 'prism-arena.db')) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        username_lower TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        display_name TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        total_xp INTEGER NOT NULL DEFAULT 0,
        season_xp INTEGER NOT NULL DEFAULT 0,
        mmr INTEGER NOT NULL DEFAULT ${INITIAL_RANKED_MMR},
        peak_mmr INTEGER NOT NULL DEFAULT ${INITIAL_RANKED_MMR},
        placement_matches INTEGER NOT NULL DEFAULT 0,
        ranked_wins INTEGER NOT NULL DEFAULT 0,
        ranked_losses INTEGER NOT NULL DEFAULT 0,
        matches_played INTEGER NOT NULL DEFAULT 0,
        wins INTEGER NOT NULL DEFAULT 0,
        losses INTEGER NOT NULL DEFAULT 0,
        kills INTEGER NOT NULL DEFAULT 0,
        deaths INTEGER NOT NULL DEFAULT 0,
        headshots INTEGER NOT NULL DEFAULT 0,
        plants INTEGER NOT NULL DEFAULT 0,
        defuses INTEGER NOT NULL DEFAULT 0,
        abandon_count INTEGER NOT NULL DEFAULT 0,
        abandon_warnings INTEGER NOT NULL DEFAULT 0,
        equipped_title TEXT NOT NULL DEFAULT 'title_field_operator',
        equipped_badge TEXT NOT NULL DEFAULT 'badge_prism_recruit'
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS operator_stats (
        user_id TEXT NOT NULL,
        operator_id TEXT NOT NULL,
        matches INTEGER NOT NULL DEFAULT 0,
        wins INTEGER NOT NULL DEFAULT 0,
        kills INTEGER NOT NULL DEFAULT 0,
        deaths INTEGER NOT NULL DEFAULT 0,
        headshots INTEGER NOT NULL DEFAULT 0,
        plants INTEGER NOT NULL DEFAULT 0,
        defuses INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, operator_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS match_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        match_id INTEGER NOT NULL,
        playlist TEXT NOT NULL,
        objective_mode TEXT NOT NULL,
        map_id TEXT NOT NULL,
        operator_id TEXT NOT NULL,
        won INTEGER NOT NULL,
        draw INTEGER NOT NULL DEFAULT 0,
        rounds_won INTEGER NOT NULL,
        rounds_lost INTEGER NOT NULL,
        kills INTEGER NOT NULL,
        deaths INTEGER NOT NULL,
        headshots INTEGER NOT NULL,
        plants INTEGER NOT NULL,
        defuses INTEGER NOT NULL,
        xp_gained INTEGER NOT NULL,
        mmr_delta INTEGER NOT NULL,
        played_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS daily_challenges (
        user_id TEXT NOT NULL,
        date_key TEXT NOT NULL,
        challenge_id TEXT NOT NULL,
        title TEXT NOT NULL,
        metric TEXT NOT NULL,
        progress INTEGER NOT NULL DEFAULT 0,
        target INTEGER NOT NULL,
        xp_reward INTEGER NOT NULL,
        completed INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, date_key, challenge_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS moderation_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT,
        target_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_users_mmr ON users(mmr DESC);
      CREATE INDEX IF NOT EXISTS idx_match_history_user ON match_history(user_id, played_at DESC);
    `);
  }

  public createUser(input: {
    username: string;
    displayName: string;
    passwordHash: string;
  }): UserRecord {
    const id = randomUUID();
    const createdAt = Date.now();
    this.db
      .prepare(
        `INSERT INTO users (id, username, username_lower, password_hash, display_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.username,
        input.username.toLowerCase(),
        input.passwordHash,
        input.displayName,
        createdAt
      );
    return {
      id,
      username: input.username,
      displayName: input.displayName,
      passwordHash: input.passwordHash,
      createdAt,
    };
  }

  public findUserByUsername(username: string): UserRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, username, display_name, password_hash, created_at
         FROM users WHERE username_lower = ?`
      )
      .get(username.toLowerCase()) as
      | { id: string; username: string; display_name: string; password_hash: string; created_at: number }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      passwordHash: row.password_hash,
      createdAt: row.created_at,
    };
  }

  public findUserById(userId: string): UserRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, username, display_name, password_hash, created_at
         FROM users WHERE id = ?`
      )
      .get(userId) as
      | { id: string; username: string; display_name: string; password_hash: string; created_at: number }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      passwordHash: row.password_hash,
      createdAt: row.created_at,
    };
  }

  public createSession(userId: string, rawToken: string, nowMs = Date.now()): void {
    const tokenHash = hashSessionToken(rawToken);
    this.db
      .prepare(
        `INSERT OR REPLACE INTO sessions (token_hash, user_id, created_at, expires_at)
         VALUES (?, ?, ?, ?)`
      )
      .run(tokenHash, userId, nowMs, nowMs + SESSION_TTL_MS);
  }

  public findUserBySessionToken(rawToken: string, nowMs = Date.now()): UserRecord | null {
    const tokenHash = hashSessionToken(rawToken);
    const row = this.db
      .prepare(
        `SELECT u.id, u.username, u.display_name, u.password_hash, u.created_at, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`
      )
      .get(tokenHash) as
      | {
          id: string;
          username: string;
          display_name: string;
          password_hash: string;
          created_at: number;
          expires_at: number;
        }
      | undefined;
    if (!row) return null;
    if (row.expires_at <= nowMs) {
      this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      passwordHash: row.password_hash,
      createdAt: row.created_at,
    };
  }

  public deleteSession(rawToken: string): void {
    const tokenHash = hashSessionToken(rawToken);
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }

  private ensureDailyChallenges(userId: string, dateKey: string): DailyChallengeDto[] {
    const existing = this.db
      .prepare(
        `SELECT challenge_id, title, metric, progress, target, xp_reward, completed
         FROM daily_challenges WHERE user_id = ? AND date_key = ?`
      )
      .all(userId, dateKey) as Array<{
      challenge_id: string;
      title: string;
      metric: DailyChallengeDto['metric'];
      progress: number;
      target: number;
      xp_reward: number;
      completed: number;
    }>;

    if (existing.length >= 3) {
      return existing.map((r) => ({
        id: r.challenge_id,
        title: r.title,
        metric: r.metric,
        progress: r.progress,
        target: r.target,
        xpReward: r.xp_reward,
        completed: Boolean(r.completed),
      }));
    }

    const templates = generateDailyChallengesForDate(dateKey);
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO daily_challenges
       (user_id, date_key, challenge_id, title, metric, progress, target, xp_reward, completed)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, 0)`
    );
    for (const tpl of templates) {
      insert.run(userId, dateKey, tpl.id, tpl.title, tpl.metric, tpl.target, tpl.xpReward);
    }

    return templates.map((tpl) => ({
      id: tpl.id,
      title: tpl.title,
      metric: tpl.metric,
      progress: 0,
      target: tpl.target,
      xpReward: tpl.xpReward,
      completed: false,
    }));
  }

  public getPlayerProfile(userId: string, nowMs = Date.now()): PlayerProfileDto | null {
    const u = this.db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
      | RawUserRow
      | undefined;
    if (!u) return null;

    const clearance = computeClearanceLevel(u.total_xp);
    const rankInfo = getRankTierInfo(u.mmr, u.placement_matches);
    const unlockedIds = computeUnlockedCosmetics({
      seasonXp: u.season_xp,
      placementMatches: u.placement_matches,
      headshots: u.headshots,
      plants: u.plants,
      defuses: u.defuses,
    });

    let seasonTier = 0;
    for (const t of SEASON_01_TRACK) {
      if (u.season_xp >= t.requiredXp) seasonTier = t.tier;
    }

    const dateKey = getUtcDateKey(nowMs);
    const dailyChallenges = this.ensureDailyChallenges(userId, dateKey);

    const opRows = this.db
      .prepare(
        `SELECT operator_id, matches, wins, kills, deaths, headshots, plants, defuses
         FROM operator_stats WHERE user_id = ? ORDER BY matches DESC, kills DESC`
      )
      .all(userId) as Array<{
      operator_id: OperatorId;
      matches: number;
      wins: number;
      kills: number;
      deaths: number;
      headshots: number;
      plants: number;
      defuses: number;
    }>;

    const operatorStats: OperatorCareerStatDto[] = opRows.map((r) => ({
      operatorId: r.operator_id,
      matches: r.matches,
      wins: r.wins,
      winRatePct: r.matches > 0 ? Math.round((r.wins / r.matches) * 100) : 0,
      kills: r.kills,
      deaths: r.deaths,
      kd: Number((r.kills / Math.max(1, r.deaths)).toFixed(2)),
      headshots: r.headshots,
      plants: r.plants,
      defuses: r.defuses,
    }));

    const histRows = this.db
      .prepare(
        `SELECT id, match_id, playlist, objective_mode, map_id, operator_id, won, draw,
                rounds_won, rounds_lost, kills, deaths, headshots, plants, defuses,
                xp_gained, mmr_delta, played_at
         FROM match_history WHERE user_id = ? ORDER BY played_at DESC, id DESC LIMIT 20`
      )
      .all(userId) as Array<{
      id: number;
      match_id: number;
      playlist: PlaylistType;
      objective_mode: TacticalObjectiveMode;
      map_id: MapId;
      operator_id: OperatorId;
      won: number;
      draw: number;
      rounds_won: number;
      rounds_lost: number;
      kills: number;
      deaths: number;
      headshots: number;
      plants: number;
      defuses: number;
      xp_gained: number;
      mmr_delta: number;
      played_at: number;
    }>;

    const matchHistory: MatchHistoryEntryDto[] = histRows.map((r) => ({
      id: r.id,
      matchId: r.match_id,
      playlist: r.playlist,
      objectiveMode: r.objective_mode,
      mapId: r.map_id,
      operatorId: r.operator_id,
      won: Boolean(r.won),
      draw: Boolean(r.draw),
      roundsWon: r.rounds_won,
      roundsLost: r.rounds_lost,
      kills: r.kills,
      deaths: r.deaths,
      headshots: r.headshots,
      plants: r.plants,
      defuses: r.defuses,
      xpGained: r.xp_gained,
      mmrDelta: r.mmr_delta,
      playedAt: r.played_at,
    }));

    return {
      userId: u.id,
      username: u.username,
      displayName: u.display_name,
      clearance,
      seasonId: CURRENT_SEASON_ID,
      seasonName: CURRENT_SEASON_NAME,
      seasonXp: u.season_xp,
      seasonTier,
      ranked: {
        ...rankInfo,
        peakMmr: u.peak_mmr,
        wins: u.ranked_wins,
        losses: u.ranked_losses,
      },
      career: {
        matchesPlayed: u.matches_played,
        wins: u.wins,
        losses: u.losses,
        winRatePct: u.matches_played > 0 ? Math.round((u.wins / u.matches_played) * 100) : 0,
        kills: u.kills,
        deaths: u.deaths,
        kd: Number((u.kills / Math.max(1, u.deaths)).toFixed(2)),
        headshots: u.headshots,
        plants: u.plants,
        defuses: u.defuses,
      },
      reputation: {
        standing: computeReputationStanding(u.abandon_count, u.abandon_warnings),
        abandonCount: u.abandon_count,
        abandonWarnings: u.abandon_warnings,
      },
      cosmetics: {
        equippedTitle: u.equipped_title,
        equippedBadge: u.equipped_badge,
        unlockedIds,
      },
      dailyChallenges,
      operatorStats,
      matchHistory,
    };
  }

  public updateEquippedCosmetics(
    userId: string,
    input: { equippedTitle?: string; equippedBadge?: string }
  ): PlayerProfileDto | null {
    const profile = this.getPlayerProfile(userId);
    if (!profile) return null;
    const unlocked = new Set(profile.cosmetics.unlockedIds);

    let nextTitle = profile.cosmetics.equippedTitle;
    let nextBadge = profile.cosmetics.equippedBadge;

    if (input.equippedTitle !== undefined) {
      const item = COSMETIC_CATALOG.find((c) => c.id === input.equippedTitle && c.kind === 'title');
      if (!item || !unlocked.has(item.id)) return null;
      nextTitle = item.id;
    }
    if (input.equippedBadge !== undefined) {
      const item = COSMETIC_CATALOG.find((c) => c.id === input.equippedBadge && c.kind === 'badge');
      if (!item || !unlocked.has(item.id)) return null;
      nextBadge = item.id;
    }

    this.db
      .prepare('UPDATE users SET equipped_title = ?, equipped_badge = ? WHERE id = ?')
      .run(nextTitle, nextBadge, userId);

    return this.getPlayerProfile(userId);
  }

  public recordMatchResult(input: RecordMatchInput): RecordedMatchOutcome | null {
    const u = this.db.prepare('SELECT * FROM users WHERE id = ?').get(input.userId) as
      | RawUserRow
      | undefined;
    if (!u) return null;

    const playedAt = input.playedAt ?? Date.now();
    const kills = Math.max(0, Math.min(60, Math.round(input.kills)));
    const deaths = Math.max(0, Math.min(60, Math.round(input.deaths)));
    const headshots = Math.max(0, Math.min(kills, Math.round(input.headshots)));
    const plants = Math.max(0, Math.min(12, Math.round(input.plants)));
    const defuses = Math.max(0, Math.min(12, Math.round(input.defuses)));
    const wallsBreached = Math.max(0, Math.min(30, Math.round(input.wallsBreached ?? 0)));
    const roundsWon = Math.max(0, Math.min(15, Math.round(input.roundsWon)));
    const roundsLost = Math.max(0, Math.min(15, Math.round(input.roundsLost)));
    const draw = Boolean(input.draw);
    const won = !draw && Boolean(input.won);

    const baseXp = calculateMatchXp({
      won,
      roundsWon,
      kills,
      headshots,
      plants,
      defuses,
      playlist: input.playlist,
    });

    const isRanked = input.playlist === 'ranked';
    const mmrDelta = isRanked
      ? calculateRankedMmrDelta({
          won,
          draw,
          currentMmr: u.mmr,
          opponentAvgMmr: input.opponentAvgMmr,
          placementMatches: u.placement_matches,
          kills,
          deaths,
          plants,
          defuses,
        })
      : 0;

    const newMmr = Math.max(0, u.mmr + mmrDelta);
    const newPeakMmr = Math.max(u.peak_mmr, newMmr);
    const newPlacements = isRanked ? u.placement_matches + 1 : u.placement_matches;

    // Advance daily challenges and compute bonus XP
    const dateKey = getUtcDateKey(playedAt);
    const challenges = this.ensureDailyChallenges(input.userId, dateKey);
    let challengeXpBonus = 0;
    const metricIncrements: Record<DailyChallengeDto['metric'], number> = {
      matches_played: 1,
      wins: won ? 1 : 0,
      eliminations: kills,
      headshots,
      objective_actions: plants + defuses,
      walls_breached: wallsBreached,
    };

    const updateChal = this.db.prepare(
      `UPDATE daily_challenges SET progress = ?, completed = ?
       WHERE user_id = ? AND date_key = ? AND challenge_id = ?`
    );
    for (const ch of challenges) {
      if (ch.completed) continue;
      const inc = metricIncrements[ch.metric] ?? 0;
      if (inc <= 0) continue;
      const nextProg = Math.min(ch.target, ch.progress + inc);
      const nowCompleted = nextProg >= ch.target ? 1 : 0;
      if (nowCompleted) challengeXpBonus += ch.xpReward;
      updateChal.run(nextProg, nowCompleted, input.userId, dateKey, ch.id);
    }

    const totalXpGained = baseXp + challengeXpBonus;
    const nextTotalXp = u.total_xp + totalXpGained;
    const nextSeasonXp = u.season_xp + totalXpGained;

    this.db
      .prepare(
        `UPDATE users SET
          total_xp = ?,
          season_xp = ?,
          mmr = ?,
          peak_mmr = ?,
          placement_matches = ?,
          ranked_wins = ranked_wins + ?,
          ranked_losses = ranked_losses + ?,
          matches_played = matches_played + 1,
          wins = wins + ?,
          losses = losses + ?,
          kills = kills + ?,
          deaths = deaths + ?,
          headshots = headshots + ?,
          plants = plants + ?,
          defuses = defuses + ?
         WHERE id = ?`
      )
      .run(
        nextTotalXp,
        nextSeasonXp,
        newMmr,
        newPeakMmr,
        newPlacements,
        isRanked && won ? 1 : 0,
        isRanked && !won && !draw ? 1 : 0,
        won ? 1 : 0,
        !won && !draw ? 1 : 0,
        kills,
        deaths,
        headshots,
        plants,
        defuses,
        input.userId
      );

    this.db
      .prepare(
        `INSERT INTO operator_stats
         (user_id, operator_id, matches, wins, kills, deaths, headshots, plants, defuses)
         VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, operator_id) DO UPDATE SET
           matches = matches + 1,
           wins = wins + excluded.wins,
           kills = kills + excluded.kills,
           deaths = deaths + excluded.deaths,
           headshots = headshots + excluded.headshots,
           plants = plants + excluded.plants,
           defuses = defuses + excluded.defuses`
      )
      .run(input.userId, input.operatorId, won ? 1 : 0, kills, deaths, headshots, plants, defuses);

    this.db
      .prepare(
        `INSERT INTO match_history
         (user_id, match_id, playlist, objective_mode, map_id, operator_id, won, draw,
          rounds_won, rounds_lost, kills, deaths, headshots, plants, defuses,
          xp_gained, mmr_delta, played_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.userId,
        input.matchId,
        input.playlist,
        input.objectiveMode,
        input.mapId,
        input.operatorId,
        won ? 1 : 0,
        draw ? 1 : 0,
        roundsWon,
        roundsLost,
        kills,
        deaths,
        headshots,
        plants,
        defuses,
        totalXpGained,
        mmrDelta,
        playedAt
      );

    const clearance = computeClearanceLevel(nextTotalXp);
    const rankInfo = getRankTierInfo(newMmr, newPlacements);
    return {
      xpGained: totalXpGained,
      challengeXpBonus,
      mmrDelta,
      newLevel: clearance.level,
      newMmr,
      rankLabel: rankInfo.label,
    };
  }

  public recordAbandonPenalty(userId: string, reason: string, nowMs = Date.now()): void {
    this.db
      .prepare(
        `UPDATE users SET
          mmr = MAX(0, mmr - ?),
          abandon_count = abandon_count + 1,
          abandon_warnings = abandon_warnings + 1
         WHERE id = ?`
      )
      .run(RANKED_ABANDON_MMR_PENALTY, userId);

    this.recordModerationLog({
      userId,
      targetId: userId,
      kind: 'ranked_abandon',
      reason,
      nowMs,
    });
  }

  public recordModerationLog(entry: {
    userId: string | null;
    targetId: string;
    kind: string;
    reason: string;
    nowMs?: number;
  }): void {
    this.db
      .prepare(
        `INSERT INTO moderation_logs (user_id, target_id, kind, reason, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        entry.userId,
        entry.targetId,
        entry.kind,
        entry.reason.slice(0, 120),
        entry.nowMs ?? Date.now()
      );
  }

  public getLeaderboard(sortBy: LeaderboardSort = 'mmr', limit = 25): LeaderboardEntryDto[] {
    const safeLimit = Math.max(1, Math.min(100, Math.round(limit)));
    const orderClause =
      sortBy === 'win_rate'
        ? '(CAST(wins AS REAL) / MAX(1, matches_played)) DESC, matches_played DESC, mmr DESC'
        : sortBy === 'kd'
          ? '(CAST(kills AS REAL) / MAX(1, deaths)) DESC, kills DESC, mmr DESC'
          : 'mmr DESC, wins DESC, matches_played DESC';

    const rows = this.db
      .prepare(
        `SELECT id, display_name, equipped_badge, equipped_title, total_xp, mmr,
                placement_matches, matches_played, wins, kills, deaths
         FROM users
         ORDER BY ${orderClause}
         LIMIT ?`
      )
      .all(safeLimit) as Array<{
      id: string;
      display_name: string;
      equipped_badge: string;
      equipped_title: string;
      total_xp: number;
      mmr: number;
      placement_matches: number;
      matches_played: number;
      wins: number;
      kills: number;
      deaths: number;
    }>;

    return rows.map((r, idx) => {
      const clearance = computeClearanceLevel(r.total_xp);
      const rankInfo = getRankTierInfo(r.mmr, r.placement_matches);
      return {
        rank: idx + 1,
        userId: r.id,
        displayName: r.display_name,
        equippedBadge: r.equipped_badge,
        equippedTitle: r.equipped_title,
        level: clearance.level,
        mmr: r.mmr,
        rankLabel: rankInfo.label,
        rankAccentHex: rankInfo.accentHex,
        matchesPlayed: r.matches_played,
        wins: r.wins,
        winRatePct: r.matches_played > 0 ? Math.round((r.wins / r.matches_played) * 100) : 0,
        kills: r.kills,
        deaths: r.deaths,
        kd: Number((r.kills / Math.max(1, r.deaths)).toFixed(2)),
      };
    });
  }

  public close(): void {
    this.db.close();
  }
}
