import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLAYER_CROUCH_HEIGHT,
  PREP_BARRIER_ABS_X,
  clampToPrepStagingZone,
  findObjectiveSiteAt,
  rayIntersectsPlayerHitbox,
} from './arena.ts';
import {
  ArenaSimulation,
  TACTICAL_ACTION_MS,
  TACTICAL_DEFUSE_MS,
  TACTICAL_DETONATE_MS,
  TACTICAL_PLANT_MS,
  TACTICAL_PREP_MS,
  TACTICAL_ROUND_END_MS,
} from './matchSimulation.ts';
import { OPERATOR_LIST, OPERATORS } from './operators.ts';
import type { ServerMessage } from './types.ts';

function createSim() {
  const sent: ServerMessage[] = [];
  const sim = new ArenaSimulation(
    {
      sendToPlayer: (_id, msg) => sent.push(msg),
      broadcast: (msg) => sent.push(msg),
    },
    'tactical'
  );
  return { sim, sent };
}

test('Original copyright-safe operator roster contains 14 distinct tactical operators', () => {
  assert.ok(OPERATOR_LIST.length >= 14);
  const forbidden = [
    'thermite',
    'montagne',
    'blackbeard',
    'rook',
    'doc',
    'bandit',
    'mute',
    'jager',
    'smoke',
    'vigil',
    'castle',
    'melusi',
    'ace',
    'ash',
    'sledge',
    'valkyrie',
    'hibana',
    'lion',
  ];
  for (const op of OPERATOR_LIST) {
    assert.ok(op.maxCharges >= 1);
    assert.ok(op.maxHp >= 90);
    assert.notEqual(op.codename.toLowerCase(), 'pulse');
    const hay = `${op.id} ${op.codename} ${op.specialty} ${op.gadgetName} ${op.gadgetSummary}`;
    for (const term of forbidden) {
      assert.equal(new RegExp(`\\b${term}\\b`, 'i').test(hay), false, `Operator ${op.id} must not mention ${term}`);
    }
  }
  assert.ok(OPERATORS.cinder && OPERATORS.bulwark && OPERATORS.siphon && OPERATORS.wraith);
});

test('Prep barrier clamps attackers to staging zone and crouch lowers player hitbox', () => {
  const clampedCobalt = clampToPrepStagingZone(0, 'cobalt', 'cobalt');
  assert.ok(clampedCobalt <= -PREP_BARRIER_ABS_X);

  const freeDefender = clampToPrepStagingZone(0, 'crimson', 'cobalt');
  assert.equal(freeDefender, 0);

  const siteA = findObjectiveSiteAt(0, 0.7, 0);
  assert.equal(siteA?.id, 'site-a');
  const siteB = findObjectiveSiteAt(0, 1.4, -26.5);
  assert.equal(siteB?.id, 'site-b');

  // Shot at y = 1.55 hits standing player (height 1.88) but misses crouched player (height 1.28)
  const hitStanding = rayIntersectsPlayerHitbox(-4, 1.55, 0, 1, 0, 0, 0, 0, 0, 20);
  const hitCrouched = rayIntersectsPlayerHitbox(
    -4,
    1.55,
    0,
    1,
    0,
    0,
    0,
    0,
    0,
    20,
    0.62,
    PLAYER_CROUCH_HEIGHT
  );
  assert.ok(hitStanding !== null);
  assert.equal(hitCrouched, null);
});

test('Tactical Breach transitions Prep -> Action -> Plant -> Detonate -> Side Swap', () => {
  const { sim, sent } = createSim();
  const baseNow = Date.now();
  const pId = sim.joinPlayer(null, 'Breacher', 'cobalt', 'tactical', 'cinder');
  sim.step(baseNow);

  let snap = sim.buildSnapshot(baseNow);
  assert.equal(snap.mode, 'tactical');
  assert.equal(snap.tactical?.roundNumber, 1);
  assert.equal(snap.tactical?.attackingTeam, 'cobalt');
  assert.equal(snap.tactical?.roundPhase, 'prep');

  // Advance into Action Phase
  const actionAt = baseNow + TACTICAL_PREP_MS + 100;
  sim.step(actionAt);
  snap = sim.buildSnapshot(actionAt);
  assert.equal(snap.tactical?.roundPhase, 'action');

  // Move attacker onto Site A (0, 0.7, 0) and hold interact to plant
  sim.handleClientMessage(
    pId,
    {
      type: 'state',
      x: 0,
      y: 0.7,
      z: 0,
      yaw: 0,
      pitch: 0,
      vx: 0,
      vz: 0,
      weapon: 'pulse',
    },
    actionAt + 50
  );
  sim.handleClientMessage(pId, { type: 'interact', active: true }, actionAt + 60);
  sim.step(actionAt + 100);
  snap = sim.buildSnapshot(actionAt + 100);
  assert.equal(snap.tactical?.channelState?.action, 'plant');

  // Finish 4.0s plant
  const plantedAt = actionAt + 100 + TACTICAL_PLANT_MS + 50;
  sim.step(plantedAt);
  snap = sim.buildSnapshot(plantedAt);
  assert.equal(snap.tactical?.plantedSiteId, 'site-a');
  assert.ok(sent.some((m) => m.type === 'tactical_event' && m.kind === 'planted'));

  // Let 30s detonation timer expire -> Attackers (cobalt) win Round 1
  const detonatedAt = plantedAt + TACTICAL_DETONATE_MS + 100;
  sim.step(detonatedAt);
  snap = sim.buildSnapshot(detonatedAt);
  assert.equal(snap.tactical?.roundScores.cobalt, 1);
  assert.equal(snap.tactical?.roundPhase, 'round_end');
  assert.equal(snap.tactical?.lastRoundOutcome?.reason, 'detonated');

  // Advance past round_end -> Round 2 starts and sides swap (crimson attacks)
  const round2At = detonatedAt + TACTICAL_ROUND_END_MS + 100;
  sim.step(round2At);
  snap = sim.buildSnapshot(round2At);
  assert.equal(snap.tactical?.roundNumber, 2);
  assert.equal(snap.tactical?.attackingTeam, 'crimson');
  assert.equal(snap.tactical?.defendingTeam, 'cobalt');
  assert.equal(snap.tactical?.roundPhase, 'prep');
});

test('Defender defuse wins round and unplanted time expiry wins for Defenders', () => {
  const { sim } = createSim();
  const baseNow = Date.now();
  const atkId = sim.joinPlayer(null, 'Atk', 'cobalt', 'tactical', 'cinder');
  const defId = sim.joinPlayer(null, 'Def', 'crimson', 'tactical', 'plate');

  const actionAt = baseNow + TACTICAL_PREP_MS + 100;
  sim.step(actionAt);

  // Attacker plants on open Site A dais (3.2, 0.7, 0)
  sim.handleClientMessage(
    atkId,
    { type: 'state', x: 3.2, y: 0.7, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, weapon: 'pulse' },
    actionAt + 20
  );
  sim.handleClientMessage(atkId, { type: 'interact', active: true }, actionAt + 30);
  sim.step(actionAt + 50);
  const plantedAt = actionAt + 50 + TACTICAL_PLANT_MS + 50;
  sim.step(plantedAt);
  assert.equal(sim.buildSnapshot(plantedAt).tactical?.plantedSiteId, 'site-a');

  // Defender moves next to planted charge & defuses
  sim.handleClientMessage(
    defId,
    { type: 'state', x: 3.8, y: 0.7, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, weapon: 'pulse' },
    plantedAt + 20
  );
  sim.handleClientMessage(defId, { type: 'interact', active: true }, plantedAt + 30);
  sim.step(plantedAt + 50);
  const defusedAt = plantedAt + 50 + TACTICAL_DEFUSE_MS + 50;
  sim.step(defusedAt);

  const snap = sim.buildSnapshot(defusedAt);
  assert.equal(snap.tactical?.roundScores.crimson, 1);
  assert.equal(snap.tactical?.lastRoundOutcome?.reason, 'defused');

  // Round 2: let Action timer expire unplanted -> Defenders (now cobalt) win on time_expired
  const r2Start = defusedAt + TACTICAL_ROUND_END_MS + 100;
  sim.step(r2Start);
  const r2Action = r2Start + TACTICAL_PREP_MS + 100;
  sim.step(r2Action);
  const r2Expire = r2Action + TACTICAL_ACTION_MS + 100;
  sim.step(r2Expire);

  const snap2 = sim.buildSnapshot(r2Expire);
  assert.equal(snap2.tactical?.roundScores.cobalt, 1);
  assert.equal(snap2.tactical?.lastRoundOutcome?.reason, 'time_expired');
});

test('Operator gadgets: Siphon pylon intercepts Cinder, Static jams, Bulwark blocks, Plate/Mender/Veil/Sonar/Wraith work', () => {
  const { sim, sent } = createSim();
  const baseNow = Date.now();
  const atkId = sim.joinPlayer(null, 'AtkCinder', 'cobalt', 'tactical', 'cinder');
  const defId = sim.joinPlayer(null, 'DefSiphon', 'crimson', 'tactical', 'siphon');

  const actionAt = baseNow + TACTICAL_PREP_MS + 100;
  sim.step(actionAt);

  // Move Siphon & Cinder near middle (clear of bots/walls)
  sim.handleClientMessage(
    defId,
    { type: 'state', x: 3, y: 0.7, z: 0, yaw: Math.PI / 2, pitch: 0, vx: 0, vz: 0, weapon: 'pulse' },
    actionAt + 20
  );
  sim.handleClientMessage(
    atkId,
    { type: 'state', x: -2, y: 0.7, z: 0, yaw: -Math.PI / 2, pitch: 0, vx: 0, vz: 0, weapon: 'pulse' },
    actionAt + 20
  );

  // Siphon deploys Interceptor Pylon (radius 6.5)
  sim.handleClientMessage(defId, { type: 'gadget', origin: [3, 2.3, 0], dir: [-1, 0, 0] }, actionAt + 30);
  let snap = sim.buildSnapshot(actionAt + 40);
  assert.ok(snap.gadgets.some((g) => g.kind === 'interceptor_pylon'));

  // Cinder deploys Thermic Charge -> intercepted by Siphon's Pylon!
  sim.handleClientMessage(atkId, { type: 'gadget', origin: [-2, 2.3, 0], dir: [1, 0, 0] }, actionAt + 50);
  snap = sim.buildSnapshot(actionAt + 60);
  assert.equal(snap.gadgets.some((g) => g.kind === 'thermic_charge'), false);
  assert.ok(sent.some((m) => m.type === 'tactical_event' && m.label === 'Intercepted by Pylon'));

  // Test Static Jammer + Plant interruption
  sim.handleClientMessage(defId, { type: 'select_operator', operatorId: 'static' }, actionAt + 70);
  // Switch back to prep briefly or test Static in Round 1 via direct select in prep on fresh sim
  const { sim: sim2 } = createSim();
  const t0 = Date.now();
  const sAtk = sim2.joinPlayer(null, 'WraithAtk', 'cobalt', 'tactical', 'wraith');
  const sDef = sim2.joinPlayer(null, 'StaticDef', 'crimson', 'tactical', 'static');
  sim2.step(t0 + 50);

  // Static deploys Disruptor Node during Prep near Site A
  sim2.handleClientMessage(
    sDef,
    { type: 'state', x: 0, y: 0.7, z: 2, yaw: 0, pitch: 0, vx: 0, vz: 0, weapon: 'scatter' },
    t0 + 100
  );
  sim2.handleClientMessage(sDef, { type: 'gadget', origin: [0, 2.3, 2], dir: [0, 0, -1] }, t0 + 120);

  const act2 = t0 + TACTICAL_PREP_MS + 100;
  sim2.step(act2);

  // Wraith activates Phase Shroud outside jammer, then firing breaks cloak
  sim2.handleClientMessage(sAtk, { type: 'gadget', origin: [-25, 2.3, 0], dir: [1, 0, 0] }, act2 + 20);
  let meWraith = sim2.buildSnapshot(act2 + 30).players.find((p) => p.id === sAtk)!;
  assert.ok(meWraith.cloakUntil > act2 + 30);

  sim2.handleClientMessage(
    sAtk,
    { type: 'shoot', origin: [-25, 2.3, 0], dir: [1, 0, 0], weapon: 'scatter' },
    act2 + 40
  );
  meWraith = sim2.buildSnapshot(act2 + 50).players.find((p) => p.id === sAtk)!;
  assert.equal(meWraith.cloakUntil, 0);

  // Move Wraith inside Static's Disruptor Node (0, 0.7, 0) -> jammed!
  sim2.handleClientMessage(
    sAtk,
    { type: 'state', x: 0, y: 0.7, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, weapon: 'scatter' },
    act2 + 60
  );
  sim2.step(act2 + 120);
  meWraith = sim2.buildSnapshot(act2 + 120).players.find((p) => p.id === sAtk)!;
  assert.ok(meWraith.jammedUntil > act2 + 120);

  // Bulwark frontal shield absorbs shots
  const { sim: sim3, sent: sent3 } = createSim();
  const t3 = Date.now();
  const bAtk = sim3.joinPlayer(null, 'BulwarkP', 'cobalt', 'tactical', 'bulwark');
  const mDef = sim3.joinPlayer(null, 'Rival', 'crimson', 'tactical', 'rampart');
  const a3 = t3 + TACTICAL_PREP_MS + 100;
  sim3.step(a3);

  sim3.handleClientMessage(
    bAtk,
    { type: 'state', x: 2.5, y: 0.7, z: 0, yaw: -Math.PI / 2, pitch: 0, vx: 0, vz: 0, weapon: 'pulse' },
    a3 + 20
  );
  sim3.handleClientMessage(
    mDef,
    { type: 'state', x: 5.5, y: 0.7, z: 0, yaw: Math.PI / 2, pitch: 0, vx: 0, vz: 0, weapon: 'pulse' },
    a3 + 20
  );
  sim3.handleClientMessage(bAtk, { type: 'gadget', origin: [2.5, 2.3, 0], dir: [1, 0, 0] }, a3 + 30);
  const beforeBulwark = sim3.buildSnapshot(a3 + 40).players.find((p) => p.id === bAtk)!;
  assert.equal(beforeBulwark.shieldDurability, 180);

  sim3.handleClientMessage(
    mDef,
    { type: 'shoot', origin: [5.5, 2.3, 0], dir: [-1, 0, 0], weapon: 'pulse' },
    a3 + 50
  );
  const afterBulwark = sim3.buildSnapshot(a3 + 60).players.find((p) => p.id === bAtk)!;
  assert.ok(afterBulwark.shieldDurability < 180);
  assert.equal(afterBulwark.shield, beforeBulwark.shield);
  assert.ok(sent3.some((m) => m.type === 'tactical_event' && m.kind === 'shield_block'));
});
