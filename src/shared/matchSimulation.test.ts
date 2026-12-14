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
