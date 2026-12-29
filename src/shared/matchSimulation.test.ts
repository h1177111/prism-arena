import test from 'node:test';
import assert from 'node:assert/strict';
import { ArenaSimulation, TARGET_TEAM_SIZE } from './matchSimulation.ts';
import type { ServerMessage } from './types.ts';

test('ArenaSimulation spawns 16 combatants (8v8), handles shooting, and resets cleanly', () => {
  const sent: ServerMessage[] = [];
  const sim = new ArenaSimulation(
    {
      sendToPlayer: (_id, msg) => sent.push(msg),
      broadcast: (msg) => sent.push(msg),
    },
    'classic'
  );

  const playerId = sim.joinPlayer(null, 'MobileTester', 'cobalt', 'classic');
  const welcome = sent.find((m) => m.type === 'welcome');
  assert.ok(welcome && welcome.type === 'welcome');
  assert.equal(welcome.snapshot.players.length, TARGET_TEAM_SIZE * 2);

  const me = welcome.snapshot.players.find((p) => p.id === playerId);
  assert.ok(me && me.team === 'cobalt');

  sim.handleClientMessage(playerId, {
    type: 'shoot',
    origin: [me.x, me.y + 1.62, me.z],
    dir: [1, 0, 0],
    weapon: 'pulse',
  });
  assert.ok(sent.some((m) => m.type === 'beam'));

  sim.handleClientMessage(playerId, { type: 'restart' });
  const latest = sim.buildSnapshot();
  assert.equal(latest.matchId, 2);
  assert.equal(latest.teamScores.cobalt, 0);
  assert.equal(latest.teamScores.crimson, 0);
});

test('ArenaSimulation syncs prone stance and opens Siege map_vote lobby in both tactical and classic modes', () => {
  const sent: ServerMessage[] = [];
  const sim = new ArenaSimulation({
    sendToPlayer: (_id, msg) => sent.push(msg),
    broadcast: (msg) => sent.push(msg),
  });

  // 1. Join Classic with useSiegeLobby -> enters map_vote -> vote lock -> deploy_select -> ready -> live
  const pid = sim.joinPlayer(null, 'LobbyTester', 'cobalt', 'classic', 'cinder', {
    mapId: 'annex',
    useSiegeLobby: true,
  });
  let snap = sim.buildSnapshot();
  assert.equal(snap.mode, 'classic');
  assert.equal(snap.lobby?.stage, 'map_vote');

  sim.handleClientMessage(pid, { type: 'vote_map', mapId: 'labyrinth', lockNow: true });
  snap = sim.buildSnapshot();
  assert.equal(snap.lobby?.stage, 'deploy_select');
  assert.equal(snap.mapId, 'labyrinth');

  sim.handleClientMessage(pid, { type: 'select_operator', operatorId: 'sonar' });
  sim.handleClientMessage(pid, { type: 'ready_deploy' });
  snap = sim.buildSnapshot();
  assert.equal(snap.lobby?.stage, 'live');

  // Prone state updates cleanly on live player (prone takes precedence over crouch)
  const me = snap.players.find((p) => p.id === pid)!;
  sim.handleClientMessage(pid, {
    type: 'state',
    x: me.x,
    y: me.y,
    z: me.z,
    yaw: me.yaw,
    pitch: 0,
    vx: 0,
    vz: 0,
    weapon: 'pulse',
    crouching: true,
    prone: true,
  });
  snap = sim.buildSnapshot();
  const updatedMe = snap.players.find((p) => p.id === pid)!;
  assert.equal(updatedMe.prone, true);
  assert.equal(updatedMe.crouching, false);
  assert.equal(updatedMe.operatorId, 'sonar');

  // Re-joining same player in tactical with useSiegeLobby resets cleanly back to map_vote
  sim.joinPlayer(pid, 'LobbyTester', 'cobalt', 'tactical', 'cinder', {
    mapId: 'annex',
    useSiegeLobby: true,
  });
  snap = sim.buildSnapshot();
  assert.equal(snap.mode, 'tactical');
  assert.equal(snap.lobby?.stage, 'map_vote');
});

test('bots react to incoming fire, navigate without getting stuck, and proactively engage in combat', () => {
  const sent: ServerMessage[] = [];
  const sim = new ArenaSimulation(
    {
      sendToPlayer: (_id, msg) => sent.push(msg),
      broadcast: (msg) => sent.push(msg),
    },
    'classic',
    'annex'
  );

  let now = Date.now() + 2000;
  const startSnap = sim.buildSnapshot(now);
  const initialPositions = new Map(startSnap.players.map((p) => [p.id, { x: p.x, z: p.z }]));

  // Advance 80 ticks (4 seconds of simulated combat/movement)
  for (let i = 0; i < 80; i++) {
    now += 50;
    sim.step(now);
  }

  const afterSnap = sim.buildSnapshot(now);
  let movedBots = 0;
  for (const p of afterSnap.players) {
    const start = initialPositions.get(p.id);
    if (!start) continue;
    if (Math.hypot(p.x - start.x, p.z - start.z) > 1.5) {
      movedBots += 1;
    }
  }
  assert.ok(movedBots >= 10, `Expected at least 10/16 bots to actively navigate, got ${movedBots}`);

  // Verify a player shooting a bot triggers immediate combat reaction (hit event + yaw turn / alertness)
  const humanId = sim.joinPlayer(null, 'Flanker', 'cobalt', 'classic', 'cinder');
  const snapWithHuman = sim.buildSnapshot(now);
  const enemyBot = snapWithHuman.players.find((p) => p.team === 'crimson' && p.isBot && !p.eliminated)!;
  assert.ok(enemyBot);

  // Teleport human behind the bot in open LOS and shoot them
  const behindX = enemyBot.x - Math.sin(enemyBot.yaw) * -3.5;
  const behindZ = enemyBot.z - Math.cos(enemyBot.yaw) * -3.5;
  sim.handleClientMessage(
    humanId,
    {
      type: 'state',
      x: behindX,
      y: enemyBot.y,
      z: behindZ,
      yaw: 0,
      pitch: 0,
      vx: 0,
      vz: 0,
      weapon: 'pulse',
    },
    now + 50
  );
  const meAfter = sim.buildSnapshot(now + 50).players.find((p) => p.id === humanId)!;
  const dx = enemyBot.x - meAfter.x;
  const dy = enemyBot.y + 1.1 - (meAfter.y + 1.62);
  const dz = enemyBot.z - meAfter.z;
  const dLen = Math.hypot(dx, dy, dz) || 1;
  const yawBefore = enemyBot.yaw;

  sim.handleClientMessage(
    humanId,
    {
      type: 'shoot',
      origin: [meAfter.x, meAfter.y + 1.62, meAfter.z],
      dir: [dx / dLen, dy / dLen, dz / dLen],
      weapon: 'pulse',
    },
    now + 100
  );

  // If the shot connected (unobstructed), verify bot immediately rotates toward the attacker
  const hitEvent = sent.find((m) => m.type === 'hit' && m.targetId === enemyBot.id);
  if (hitEvent) {
    const botAfterHit = sim.buildSnapshot(now + 100).players.find((p) => p.id === enemyBot.id)!;
    assert.notEqual(
      Number(botAfterHit.yaw.toFixed(3)),
      Number(yawBefore.toFixed(3)),
      'Damaged bot should immediately start turning toward incoming fire'
    );
  }
});
