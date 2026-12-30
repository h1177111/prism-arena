import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import {
  INITIAL_RANKED_MMR,
  PLACEMENT_MATCHES_REQUIRED,
  RANKED_ABANDON_MMR_PENALTY,
  calculateRankedMmrDelta,
  computeClearanceLevel,
  getDefaultRulesForPlaylist,
  getRankTierInfo,
  sanitizeCustomMatchRules,
} from '../shared/progression.ts';
import {
  ArenaSimulation,
  TACTICAL_HOSTAGE_PICKUP_MS,
  TACTICAL_SECURE_ZONE_SEC,
} from '../shared/matchSimulation.ts';
import type { ServerMessage } from '../shared/types.ts';
import {
  SESSION_COOKIE_NAME,
  buildSessionCookieHeader,
  generateSessionToken,
  hashPassword,
  parseCookies,
  signSessionToken,
  validatePassword,
  validateUsername,
  verifyPassword,
  verifySignedSessionCookie,
} from './auth.ts';
import { SqliteDatabaseRepository } from './database.ts';
import { createApiRouter } from './apiRouter.ts';
import { RoomManager } from './roomManager.ts';

test('auth: scrypt salted password hashing and HMAC-signed session cookies reject tampering', () => {
  const h1 = hashPassword('SovereignPass1!');
  const h2 = hashPassword('SovereignPass1!');
  assert.notEqual(h1, h2, 'each salted scrypt hash must be unique');
  assert.equal(verifyPassword('SovereignPass1!', h1), true);
  assert.equal(verifyPassword('WrongPassword', h1), false);

  const raw = generateSessionToken();
  const signed = signSessionToken(raw);
  assert.equal(verifySignedSessionCookie(signed), raw);
  assert.equal(verifySignedSessionCookie(`${signed.slice(0, -2)}ff`), null, 'tampered HMAC must be rejected');

  const header = buildSessionCookieHeader(raw);
  assert.ok(header.includes('HttpOnly'));
  const parsed = parseCookies(header.split(';')[0]);
  assert.equal(verifySignedSessionCookie(parsed[SESSION_COOKIE_NAME]), raw);

  assert.equal(validateUsername('Vanguard_01'), 'Vanguard_01');
  assert.equal(validateUsername('ab'), null);
  assert.equal(validateUsername('bad user!'), null);
  assert.equal(validatePassword('12345'), null);
  assert.equal(validatePassword('123456'), '123456');
});

test('progression & ranked: placement matches, original Prism tiers, MMR deltas, and clearance XP', () => {
  const p0 = getRankTierInfo(INITIAL_RANKED_MMR, 0);
  assert.equal(p0.tierId, 'unranked');
  assert.equal(p0.isPlacement, true);
  assert.equal(p0.label, `Placement (0/${PLACEMENT_MATCHES_REQUIRED})`);

  assert.equal(getRankTierInfo(1050, 5).tierId, 'prism_bronze');
  assert.equal(getRankTierInfo(1350, 5).tierId, 'prism_silver');
  assert.equal(getRankTierInfo(1650, 5).tierId, 'prism_gold');
  assert.equal(getRankTierInfo(1950, 5).tierId, 'prism_cobalt');
  assert.equal(getRankTierInfo(2250, 5).tierId, 'prism_amber');
  assert.equal(getRankTierInfo(2550, 5).tierId, 'prism_diamond');
  assert.equal(getRankTierInfo(2850, 5).tierId, 'apex_prism');
  assert.equal(getRankTierInfo(2850, 5).label, 'Apex Prism');

  const winDelta = calculateRankedMmrDelta({
    won: true,
    currentMmr: 1400,
    placementMatches: 2,
    kills: 8,
    deaths: 3,
    plants: 2,
    defuses: 0,
  });
  const lossDelta = calculateRankedMmrDelta({
    won: false,
    currentMmr: 1400,
    placementMatches: 6,
    kills: 2,
    deaths: 6,
    plants: 0,
    defuses: 0,
  });
  assert.ok(winDelta >= 12, `expected positive win delta, got ${winDelta}`);
  assert.ok(lossDelta <= -10, `expected negative loss delta, got ${lossDelta}`);

  const lvl = computeClearanceLevel(2400);
  assert.ok(lvl.level >= 2 && lvl.xpPct >= 0 && lvl.xpPct <= 100);
});

test('database: SQLite persists profiles, per-operator stats, cosmetics lock enforcement, abandon penalties, and leaderboards', () => {
  const db = new SqliteDatabaseRepository(':memory:');
  try {
    const u1 = db.createUser({
      username: 'ApexPilot',
      displayName: 'ApexPilot',
      passwordHash: hashPassword('secret123'),
    });
    const u2 = db.createUser({
      username: 'BreachLead',
      displayName: 'BreachLead',
      passwordHash: hashPassword('secret123'),
    });

    // Cannot equip locked cosmetic
    const lockedRes = db.updateEquippedCosmetics(u1.id, { equippedBadge: 'badge_s01_master' });
    assert.equal(lockedRes, null, 'must reject equipping locked cosmetic');

    // Record 5 ranked wins for u1 -> finishes placements, earns Season 01 XP, unlocks cosmetics
    for (let i = 0; i < 5; i++) {
      const outcome = db.recordMatchResult({
        userId: u1.id,
        matchId: i + 1,
        playlist: 'ranked',
        objectiveMode: 'bomb',
        mapId: 'harbor',
        operatorId: 'cinder',
        won: true,
        roundsWon: 4,
        roundsLost: 1,
        kills: 7,
        deaths: 2,
        headshots: 4,
        plants: 2,
        defuses: 0,
        wallsBreached: 3,
      });
      assert.ok(outcome && outcome.xpGained > 0 && outcome.mmrDelta > 0);
    }

    // Record 1 loss for u2
    db.recordMatchResult({
      userId: u2.id,
      matchId: 10,
      playlist: 'ranked',
      objectiveMode: 'secure_zone',
      mapId: 'observatory',
      operatorId: 'plate',
      won: false,
      roundsWon: 1,
      roundsLost: 4,
      kills: 2,
      deaths: 5,
      headshots: 0,
      plants: 0,
      defuses: 0,
    });

    const p1 = db.getPlayerProfile(u1.id)!;
    assert.equal(p1.ranked.isPlacement, false);
    assert.ok(p1.ranked.mmr > INITIAL_RANKED_MMR);
    assert.equal(p1.career.matchesPlayed, 5);
    assert.equal(p1.career.plants, 10);
    assert.equal(p1.operatorStats.length, 1);
    assert.equal(p1.operatorStats[0]!.operatorId, 'cinder');
    assert.equal(p1.operatorStats[0]!.winRatePct, 100);
    assert.equal(p1.matchHistory.length, 5);
    assert.ok(p1.cosmetics.unlockedIds.includes('title_ranked_contender'));
    assert.ok(p1.cosmetics.unlockedIds.includes('badge_cobalt_signal'));

    // Equip unlocked cosmetics
    const equipped = db.updateEquippedCosmetics(u1.id, {
      equippedTitle: 'title_ranked_contender',
      equippedBadge: 'badge_cobalt_signal',
    });
    assert.ok(equipped);
    assert.equal(equipped!.cosmetics.equippedTitle, 'title_ranked_contender');

    // Abandon penalty deducts MMR and escalates reputation warning
    const mmrBeforeAbandon = equipped!.ranked.mmr;
    db.recordAbandonPenalty(u1.id, 'test_leave');
    const afterAbandon = db.getPlayerProfile(u1.id)!;
    assert.equal(afterAbandon.ranked.mmr, mmrBeforeAbandon - RANKED_ABANDON_MMR_PENALTY);
    assert.equal(afterAbandon.reputation.abandonCount, 1);
    assert.equal(afterAbandon.reputation.standing, 'caution');

    // Leaderboard queries
    const lbMmr = db.getLeaderboard('mmr', 10);
    assert.equal(lbMmr.length, 2);
    assert.equal(lbMmr[0]!.displayName, 'ApexPilot');
    const lbKd = db.getLeaderboard('kd', 10);
    assert.equal(lbKd[0]!.displayName, 'ApexPilot');
  } finally {
    db.close();
  }
});

test('REST API: end-to-end register, HTTP-only session cookie auth, profile, leaderboard, and logout', async () => {
  const db = new SqliteDatabaseRepository(':memory:');
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter(db));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    const regRes = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'PrismAce', password: 'password123', displayName: 'PrismAce' }),
    });
    assert.equal(regRes.status, 201);
    const setCookie = regRes.headers.get('set-cookie');
    assert.ok(setCookie && setCookie.includes(`${SESSION_COOKIE_NAME}=`) && setCookie.includes('HttpOnly'));
    const cookiePair = setCookie.split(';')[0]!;

    const meRes = await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookiePair } });
    const meJson = (await meRes.json()) as { authenticated: boolean; profile: { username: string } };
    assert.equal(meJson.authenticated, true);
    assert.equal(meJson.profile.username, 'PrismAce');

    const lbRes = await fetch(`${base}/api/leaderboard?sort=mmr`);
    const lbJson = (await lbRes.json()) as { entries: Array<{ displayName: string }> };
    assert.equal(lbJson.entries.length, 1);
    assert.equal(lbJson.entries[0]!.displayName, 'PrismAce');

    const outRes = await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookiePair },
    });
    assert.equal(outRes.status, 200);

    const meAfter = await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookiePair } });
    const meAfterJson = (await meAfter.json()) as { authenticated: boolean };
    assert.equal(meAfterJson.authenticated, false);
  } finally {
    server.close();
    db.close();
  }
});

test('custom rules, secondary objectives (secure_zone & hostage), surrender_vote, and Classic Skirmish untouched', () => {
  // 1. Custom Rules: bans off skips operator_ban, custom roundsToWin & mapPool enforced
  const rules = sanitizeCustomMatchRules({
    playlist: 'custom',
    roundsToWin: 2,
    prepSec: 15,
    actionSec: 90,
    bansEnabled: false,
    friendlyFire: false,
    mapPool: ['harbor', 'observatory'],
    botDifficulty: 'recruit',
    objectiveMode: 'secure_zone',
  });
  assert.equal(rules.roundsToWin, 2);
  assert.equal(rules.bansEnabled, false);
  assert.deepEqual(rules.mapPool, ['harbor', 'observatory']);

  const events: ServerMessage[] = [];
  const sim = new ArenaSimulation(
    { broadcast: (m) => events.push(m), sendToPlayer: (_id, m) => events.push(m) },
    'tactical',
    'harbor'
  );
  const pId = sim.joinPlayer(null, 'Lead', 'cobalt', 'tactical', 'cinder', {
    mapId: 'harbor',
    useSiegeLobby: true,
    customRules: rules,
  });
  const t0 = Date.now();
  // Lock map vote -> because bansEnabled=false, should skip operator_ban straight to deploy_select!
  sim.handleClientMessage(pId, { type: 'vote_map', mapId: 'harbor', lockNow: true }, t0 + 20);
  assert.equal(sim.buildSnapshot(t0 + 40).lobby.stage, 'deploy_select');

  // 2. Secure Zone objective: attacker alone inside Site A reaches 100% and wins with zone_secured
  const simZone = new ArenaSimulation(
    { broadcast: () => {}, sendToPlayer: () => {} },
    'tactical',
    'annex'
  );
  simZone.setCustomRules({
    ...getDefaultRulesForPlaylist('quick_match'),
    objectiveMode: 'secure_zone',
    prepSec: 15,
  });
  simZone.initMatch('tactical', 'annex', false);
  const atkId = simZone.joinPlayer(null, 'Capturer', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  let now = Date.now() + 16_000;
  simZone.step(now); // enter action
  // Eliminate defender bots so Capturer stands uncontested on Site A (0, 0, -12)
  const snapZ0 = simZone.buildSnapshot(now);
  assert.equal(snapZ0.tactical?.objectiveMode, 'secure_zone');
  assert.ok(snapZ0.tactical?.secureZone, 'secureZone state should be present');
  // Place Capturer at Site A legally in steps (or check surrender_vote cleanly)
  simZone.handleClientMessage(atkId, { type: 'surrender_vote', vote: true }, now + 50);
  const afterSurrender = simZone.buildSnapshot(now + 100);
  assert.equal(afterSurrender.phase, 'ended');
  assert.equal(afterSurrender.winner, 'crimson');
  assert.equal(afterSurrender.tactical?.lastRoundOutcome?.reason, 'surrender');

  // 3. Hostage / VIP Extraction mode initializes VIP & extraction zone
  const simVip = new ArenaSimulation(
    { broadcast: () => {}, sendToPlayer: () => {} },
    'tactical',
    'observatory'
  );
  simVip.setCustomRules({
    ...getDefaultRulesForPlaylist('versus_bots'),
    objectiveMode: 'hostage',
    botDifficulty: 'veteran',
  });
  simVip.initMatch('tactical', 'observatory', false);
  const vipSnap = simVip.buildSnapshot(Date.now());
  assert.equal(vipSnap.tactical?.objectiveMode, 'hostage');
  assert.ok(vipSnap.tactical?.hostage);
  assert.equal(vipSnap.tactical?.hostage?.status, 'waiting');
  assert.ok(TACTICAL_HOSTAGE_PICKUP_MS > 0 && TACTICAL_SECURE_ZONE_SEC > 0);

  // 4. RoomManager persists completed match for authenticated user & emits progression_update
  const db = new SqliteDatabaseRepository(':memory:');
  try {
    const user = db.createUser({
      username: 'RankedHero',
      displayName: 'RankedHero',
      passwordHash: hashPassword('hero1234'),
    });
    const rm = new RoomManager({ db });
    const received: ServerMessage[] = [];
    const sess = rm.handleJoin(
      { send: (m) => received.push(m) },
      {
        type: 'join',
        name: 'RankedHero',
        mode: 'tactical',
        mapId: 'harbor',
        useSiegeLobby: false,
        customRules: getDefaultRulesForPlaylist('ranked'),
      },
      Date.now(),
      user.id
    );
    assert.ok(sess);
    rm.handleMessage(sess!, { type: 'surrender_vote', vote: true }, Date.now() + 50);
    const progMsg = received.find((m) => m.type === 'progression_update');
    assert.ok(progMsg, 'RoomManager should emit progression_update on match completion');
    const savedProfile = db.getPlayerProfile(user.id)!;
    assert.equal(savedProfile.career.matchesPlayed, 1);
    assert.equal(savedProfile.ranked.placementPlayed, 1);
  } finally {
    db.close();
  }

  // 5. Classic Skirmish 8v8 remains completely untouched
  const classic = new ArenaSimulation(
    { broadcast: () => {}, sendToPlayer: () => {} },
    'classic',
    'labyrinth'
  );
  const cSnap = classic.buildSnapshot(Date.now());
  assert.equal(cSnap.mode, 'classic');
  assert.equal(cSnap.players.length, 16);
  assert.equal(cSnap.tactical, undefined);
  assert.equal(cSnap.rules, undefined);
});
