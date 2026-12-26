import test from 'node:test';
import assert from 'node:assert/strict';
import { ArenaSimulation, TARGET_TEAM_SIZE } from './matchSimulation.ts';
import type { ServerMessage } from './types.ts';

test('ArenaSimulation spawns 16 combatants (8v8), handles shooting, and resets cleanly', () => {
  const sent: ServerMessage[] = [];
  const sim = new ArenaSimulation({
    sendToPlayer: (_id, msg) => sent.push(msg),
    broadcast: (msg) => sent.push(msg),
  });

  const playerId = sim.joinPlayer(null, 'MobileTester', 'cobalt');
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
