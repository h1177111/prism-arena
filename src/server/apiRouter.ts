import express from 'express';
import { isValidMapId } from '../shared/maps.ts';
import { isValidOperatorId } from '../shared/operators.ts';
import {
  isValidObjectiveMode,
  isValidPlaylistType,
  type LeaderboardSort,
} from '../shared/progression.ts';
import {
  SESSION_COOKIE_NAME,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  generateSessionToken,
  hashPassword,
  parseCookies,
  sanitizeDisplayName,
  validatePassword,
  validateUsername,
  verifyPassword,
  verifySignedSessionCookie,
} from './auth.ts';
import type { DatabaseRepository, UserRecord } from './database.ts';

function resolveRequestUser(req: express.Request, db: DatabaseRepository): {
  user: UserRecord | null;
  rawToken: string | null;
} {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = verifySignedSessionCookie(cookies[SESSION_COOKIE_NAME]);
  if (!rawToken) return { user: null, rawToken: null };
  const user = db.findUserBySessionToken(rawToken);
  return { user, rawToken };
}

export function createApiRouter(db: DatabaseRepository): express.Router {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ ok: true, game: 'prism-arena' });
  });

  router.post('/auth/register', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const username = validateUsername(body.username);
    const password = validatePassword(body.password);
    if (!username) {
      res.status(400).json({
        error: 'Username must be 3–20 characters (letters, numbers, underscores, or hyphens).',
      });
      return;
    }
    if (!password) {
      res.status(400).json({
        error: 'Password must be at least 6 characters.',
      });
      return;
    }
    if (db.findUserByUsername(username)) {
      res.status(409).json({ error: 'Username is already registered.' });
      return;
    }

    const displayName = sanitizeDisplayName(body.displayName, username);
    const user = db.createUser({
      username,
      displayName,
      passwordHash: hashPassword(password),
    });
    const rawToken = generateSessionToken();
    db.createSession(user.id, rawToken);
    res.setHeader('Set-Cookie', buildSessionCookieHeader(rawToken));
    const profile = db.getPlayerProfile(user.id);
    res.status(201).json({ authenticated: true, profile });
  });

  router.post('/auth/login', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username || !password) {
      res.status(400).json({ error: 'Username and password are required.' });
      return;
    }
    const user = db.findUserByUsername(username);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }
    const rawToken = generateSessionToken();
    db.createSession(user.id, rawToken);
    res.setHeader('Set-Cookie', buildSessionCookieHeader(rawToken));
    const profile = db.getPlayerProfile(user.id);
    res.json({ authenticated: true, profile });
  });

  router.post('/auth/logout', (req, res) => {
    const { rawToken } = resolveRequestUser(req, db);
    if (rawToken) {
      db.deleteSession(rawToken);
    }
    res.setHeader('Set-Cookie', buildClearSessionCookieHeader());
    res.json({ ok: true, authenticated: false });
  });

  router.get('/auth/me', (req, res) => {
    const { user } = resolveRequestUser(req, db);
    if (!user) {
      res.json({ authenticated: false, profile: null });
      return;
    }
    const profile = db.getPlayerProfile(user.id);
    res.json({ authenticated: Boolean(profile), profile });
  });

  router.get('/profile', (req, res) => {
    const { user } = resolveRequestUser(req, db);
    if (!user) {
      res.status(401).json({ error: 'Sign in to view your persisted career profile.' });
      return;
    }
    const profile = db.getPlayerProfile(user.id);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    res.json({ profile });
  });

  router.patch('/profile/cosmetics', (req, res) => {
    const { user } = resolveRequestUser(req, db);
    if (!user) {
      res.status(401).json({ error: 'Sign in to equip cosmetics.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const equippedTitle = typeof body.equippedTitle === 'string' ? body.equippedTitle : undefined;
    const equippedBadge = typeof body.equippedBadge === 'string' ? body.equippedBadge : undefined;
    const updated = db.updateEquippedCosmetics(user.id, { equippedTitle, equippedBadge });
    if (!updated) {
      res.status(400).json({ error: 'Cosmetic is locked or invalid.' });
      return;
    }
    res.json({ profile: updated });
  });

  router.get('/leaderboard', (req, res) => {
    const rawSort = String(req.query.sort ?? 'mmr');
    const sortBy: LeaderboardSort =
      rawSort === 'win_rate' || rawSort === 'kd' ? rawSort : 'mmr';
    const rawLimit = Number(req.query.limit ?? 25);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.round(rawLimit))) : 25;
    const entries = db.getLeaderboard(sortBy, limit);
    res.json({ sortBy, entries });
  });

  router.post('/matches/report', (req, res) => {
    const { user } = resolveRequestUser(req, db);
    if (!user) {
      res.status(401).json({ error: 'Sign in to record match progression.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!isValidPlaylistType(body.playlist) || !isValidObjectiveMode(body.objectiveMode)) {
      res.status(400).json({ error: 'Invalid playlist or objective mode.' });
      return;
    }
    if (!isValidMapId(body.mapId) || !isValidOperatorId(body.operatorId)) {
      res.status(400).json({ error: 'Invalid map or operator.' });
      return;
    }
    const outcome = db.recordMatchResult({
      userId: user.id,
      matchId: typeof body.matchId === 'number' && Number.isFinite(body.matchId) ? Math.floor(body.matchId) : Date.now(),
      playlist: body.playlist,
      objectiveMode: body.objectiveMode,
      mapId: body.mapId,
      operatorId: body.operatorId,
      won: Boolean(body.won),
      draw: Boolean(body.draw),
      roundsWon: typeof body.roundsWon === 'number' ? body.roundsWon : 0,
      roundsLost: typeof body.roundsLost === 'number' ? body.roundsLost : 0,
      kills: typeof body.kills === 'number' ? body.kills : 0,
      deaths: typeof body.deaths === 'number' ? body.deaths : 0,
      headshots: typeof body.headshots === 'number' ? body.headshots : 0,
      plants: typeof body.plants === 'number' ? body.plants : 0,
      defuses: typeof body.defuses === 'number' ? body.defuses : 0,
      wallsBreached: typeof body.wallsBreached === 'number' ? body.wallsBreached : 0,
    });
    const profile = db.getPlayerProfile(user.id);
    res.json({ outcome, profile });
  });

  return router;
}
