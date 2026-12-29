import test from 'node:test';
import assert from 'node:assert/strict';
import { ArenaSimulation, TACTICAL_PREP_MS } from './matchSimulation.ts';
import { validateClientMessage } from './validation.ts';
import { WEAPONS, type ServerMessage } from './types.ts';

function createTacticalSim() {
  const sent: ServerMessage[] = [];
  const perPlayer = new Map<string, ServerMessage[]>();
  const sim = new ArenaSimulation(
    {
      sendToPlayer: (id, msg) => {
        sent.push(msg);
        const list = perPlayer.get(id) ?? [];
        list.push(msg);
        perPlayer.set(id, list);
      },
      broadcast: (msg) => sent.push(msg),
    },
    'tactical',
    'annex'
  );
  return { sim, sent, perPlayer };
}

test('validateClientMessage rejects malformed payloads and bad input never crashes simulation', () => {
  const invalidPayloads: unknown[] = [
    null,
    undefined,
    42,
    'hello',
    [],
    {},
    { type: 'unknown_type' },
    { type: 'state', x: Number.NaN, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, weapon: 'pulse' },
    { type: 'state', x: Infinity, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, weapon: 'pulse' },
    { type: 'state', x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, weapon: '__proto__' },
    { type: 'shoot', origin: [0, 1], dir: [1, 0, 0], weapon: 'pulse' },
    { type: 'shoot', origin: [0, 1, 0], dir: [0, 0, 0], weapon: 'pulse' },
    { type: 'shoot', origin: [0, Number.NaN, 0], dir: [1, 0, 0], weapon: 'pulse' },
    { type: 'cam_scan', targetIds: [123, null] },
    { type: 'ping', x: Number.NaN, y: 0, z: 0 },
    { type: 'vote_map', mapId: 'not_a_map' },
    { type: 'select_operator', operatorId: 'invalid_op' },
    { type: 'interact', active: 'yes' },
  ];

  for (const bad of invalidPayloads) {
    assert.equal(validateClientMessage(bad), null, `Expected rejection for ${JSON.stringify(bad)}`);
  }

  const { sim } = createTacticalSim();
  const pid = sim.joinPlayer(null, 'Tester', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const before = sim.buildSnapshot().players.find((p) => p.id === pid)!;

  for (const bad of invalidPayloads) {
    assert.doesNotThrow(() => {
      sim.handleClientMessage(pid, bad as never);
    });
  }

  const after = sim.buildSnapshot().players.find((p) => p.id === pid)!;
  assert.ok(Number.isFinite(after.x) && Number.isFinite(after.y) && Number.isFinite(after.z));
  assert.equal(after.x, before.x);
  assert.equal(after.y, before.y);
  assert.equal(after.z, before.z);
});

test('server enforces movement speed, fly-hack height cap, and rappel range/cancel', () => {
  const { sim } = createTacticalSim();
  const t0 = Date.now();
  const pid = sim.joinPlayer(null, 'Runner', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const actionAt = t0 + TACTICAL_PREP_MS + 100;
  sim.step(actionAt);

  // Sync baseline timestamp
  const start = sim.buildSnapshot(actionAt).players.find((p) => p.id === pid)!;
  sim.handleClientMessage(
    pid,
    {
      type: 'state',
      x: start.x,
      y: start.y,
      z: start.z,
      yaw: start.yaw,
      pitch: 0,
      vx: 0,
      vz: 0,
      weapon: 'pulse',
    },
    actionAt + 50
  );

  // Speed hack attempt: try to jump 20m in 50ms
  sim.handleClientMessage(
    pid,
    {
      type: 'state',
      x: start.x + 20,
      y: start.y,
      z: start.z,
      yaw: start.yaw,
      pitch: 0,
      vx: 400,
      vz: 0,
      weapon: 'pulse',
    },
    actionAt + 100
  );
  const afterSpeed = sim.buildSnapshot(actionAt + 100).players.find((p) => p.id === pid)!;
  const moved = Math.hypot(afterSpeed.x - start.x, afterSpeed.z - start.z);
  assert.ok(moved < 2.5, `Speed hack must be clamped (moved ${moved.toFixed(2)}m in 50ms)`);

  // Fly hack attempt: try to set y = 8.0 on flat ground
  sim.handleClientMessage(
    pid,
    {
      type: 'state',
      x: afterSpeed.x,
      y: 8.0,
      z: afterSpeed.z,
      yaw: start.yaw,
      pitch: 0,
      vx: 0,
      vz: 0,
      weapon: 'pulse',
    },
    actionAt + 150
  );
  const afterFly = sim.buildSnapshot(actionAt + 150).players.find((p) => p.id === pid)!;
  assert.ok(afterFly.y < 2.6, `Fly hack must be clamped (got y=${afterFly.y})`);

  // Rappel range enforcement: player is at west spawn (~x=-34), anchor anx-rap-w1 is at x=-23.1 (>10m away)
  sim.handleClientMessage(
    pid,
    {
      type: 'state',
      x: afterFly.x,
      y: 2.0,
      z: afterFly.z,
      yaw: 0,
      pitch: 0,
      vx: 0,
      vz: 0,
      weapon: 'pulse',
      rappelling: true,
      rappelAnchorId: 'anx-rap-w1',
    },
    actionAt + 200
  );
  const afterBadRappel = sim.buildSnapshot(actionAt + 200).players.find((p) => p.id === pid)!;
  assert.equal(afterBadRappel.rappelling, false, 'Out-of-range rappel attach must be rejected');
});

test('server enforces fire rate and blocks infinite-ammo weapon-swap exploit', () => {
  const { sim, sent } = createTacticalSim();
  const t0 = Date.now();
  const pid = sim.joinPlayer(null, 'Trigger', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const actionAt = t0 + TACTICAL_PREP_MS + 100;
  sim.step(actionAt);

  const me = sim.buildSnapshot(actionAt).players.find((p) => p.id === pid)!;
  const spec = WEAPONS.pulse;

  // Fire shot 1
  const beamsBefore = sent.filter((m) => m.type === 'beam' && m.beam.shooterId === pid).length;
  sim.handleClientMessage(
    pid,
    { type: 'shoot', origin: [me.x, me.y + 1.62, me.z], dir: [1, 0, 0], weapon: 'pulse' },
    actionAt + 100
  );
  // Rapid fire attempt at 50% of fireIntervalMs -> must be ignored
  sim.handleClientMessage(
    pid,
    { type: 'shoot', origin: [me.x, me.y + 1.62, me.z], dir: [1, 0, 0], weapon: 'pulse' },
    actionAt + 100 + Math.floor(spec.fireIntervalMs * 0.5)
  );
  const beamsAfter = sent.filter((m) => m.type === 'beam' && m.beam.shooterId === pid).length;
  assert.equal(beamsAfter - beamsBefore, 1, 'Fire rate limit must reject rapid shot');

  // Drain remaining pulse magazine completely (Tactical Breach starts with 30+1 chambered rounds)
  let t = actionAt + 100;
  const remainingRounds = sim.buildSnapshot(actionAt + 110).players.find((p) => p.id === pid)!.energy;
  for (let i = 0; i < remainingRounds; i++) {
    t += spec.fireIntervalMs + 10;
    sim.handleClientMessage(
      pid,
      { type: 'shoot', origin: [me.x, me.y + 1.62, me.z], dir: [1, 0, 0], weapon: 'pulse' },
      t
    );
  }
  const emptyMe = sim.buildSnapshot(t).players.find((p) => p.id === pid)!;
  assert.equal(emptyMe.energy, 0, 'Pulse magazine should be empty');

  // Exploit attempt: swap pulse -> scatter -> pulse to get instant free ammo without waiting for reload
  sim.handleClientMessage(
    pid,
    {
      type: 'state',
      x: emptyMe.x,
      y: emptyMe.y,
      z: emptyMe.z,
      yaw: 0,
      pitch: 0,
      vx: 0,
      vz: 0,
      weapon: 'scatter',
    },
    t + 20
  );
  sim.handleClientMessage(
    pid,
    {
      type: 'state',
      x: emptyMe.x,
      y: emptyMe.y,
      z: emptyMe.z,
      yaw: 0,
      pitch: 0,
      vx: 0,
      vz: 0,
      weapon: 'pulse',
    },
    t + 40
  );
  const afterSwap = sim.buildSnapshot(t + 40).players.find((p) => p.id === pid)!;
  assert.equal(afterSwap.energy, 0, 'Weapon swap must NOT restore empty magazine');
});

test('server enforces authoritative shot origin and cam_scan line-of-sight', () => {
  const { sim, sent } = createTacticalSim();
  const t0 = Date.now();
  const atkId = sim.joinPlayer(null, 'WallHacker', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const defId = sim.joinPlayer(null, 'Anchor', 'crimson', 'tactical', 'plate', { mapId: 'annex' });
  const actionAt = t0 + TACTICAL_PREP_MS + 100;
  sim.step(actionAt);

  // Attacker is at west courtyard (~x=-34), defender is inside 1F archive (x=0, z=-14) behind solid concrete walls
  const def = sim.buildSnapshot(actionAt).players.find((p) => p.id === defId)!;
  const hitsBefore = sent.filter((m) => m.type === 'hit' && m.targetId === defId).length;

  // Attempt to spoof shot origin right in front of defender behind walls
  sim.handleClientMessage(
    atkId,
    {
      type: 'shoot',
      origin: [def.x - 1.5, def.y + 1.2, def.z],
      dir: [1, 0, 0],
      weapon: 'rail',
    },
    actionAt + 100
  );
  const hitsAfter = sent.filter((m) => m.type === 'hit' && m.targetId === defId).length;
  assert.equal(hitsAfter, hitsBefore, 'Spoofed shot origin must not hit enemy behind solid walls');

  // Attempt cam_scan from attacker's position without LOS to defender inside building
  sim.handleClientMessage(atkId, { type: 'cam_scan', targetIds: [defId] }, actionAt + 150);
  const defAfterScan = sim.buildSnapshot(actionAt + 150).players.find((p) => p.id === defId)!;
  assert.ok(defAfterScan.revealedUntil <= actionAt + 150, 'cam_scan must reject target without LOS');
});

test('hidden information filtering hides unseen enemies, enemy pings, and enemy traps in Tactical Breach', () => {
  const { sim } = createTacticalSim();
  const t0 = Date.now();
  const atkId = sim.joinPlayer(null, 'Attacker', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const defId = sim.joinPlayer(null, 'Defender', 'crimson', 'tactical', 'arc', { mapId: 'annex' });
  sim.step(t0 + 50);

  // Defender places an Arc Coil trap inside 1F Archive and drops a crimson team ping
  const def = sim.buildSnapshot(t0 + 50).players.find((p) => p.id === defId)!;
  sim.handleClientMessage(
    defId,
    { type: 'gadget', origin: [def.x, def.y + 1.6, def.z], dir: [0, 0, 1] },
    t0 + 80
  );
  sim.handleClientMessage(
    defId,
    { type: 'ping', x: 0, y: 1, z: -12, kind: 'yellow', label: 'DEFEND HERE' },
    t0 + 100
  );

  const atkView = sim.buildSnapshotForPlayer(atkId, t0 + 120);
  const defInAtkView = atkView.players.find((p) => p.id === defId)!;
  assert.equal(defInAtkView.hidden, true, 'Unseen defender behind walls must be hidden from attacker');
  assert.equal(defInAtkView.y, -999, 'Hidden enemy coordinates must be redacted');
  assert.equal(defInAtkView.gadgetCharges, 0, 'Hidden enemy gadget count must be redacted');

  assert.equal(
    atkView.tactical?.pings.some((p) => p.team === 'crimson'),
    false,
    'Enemy team pings must not be sent to attacker'
  );
  assert.equal(
    atkView.gadgets.some((g) => g.team === 'crimson' && g.kind === 'arc_coil'),
    false,
    'Unseen enemy trap gadgets behind walls must not be sent to attacker'
  );

  // Defender's own view sees their own ping and trap
  const defView = sim.buildSnapshotForPlayer(defId, t0 + 120);
  assert.equal(defView.tactical?.pings.some((p) => p.team === 'crimson'), true);
  assert.equal(defView.gadgets.some((g) => g.team === 'crimson' && g.kind === 'arc_coil'), true);
});

test('lag compensation rewinds moving target hitboxes up to 250ms and clamps excessive delay claims', () => {
  const { sim, sent } = createTacticalSim();
  const t0 = Date.now();
  const atkId = sim.joinPlayer(null, 'Sniper', 'cobalt', 'tactical', 'sonar', { mapId: 'annex' });
  const defId = sim.joinPlayer(null, 'StrafeDef', 'crimson', 'tactical', 'plate', { mapId: 'annex' });

  // Place defender at East Courtyard exterior spawn (34, 0, 0) during prep
  sim.handleClientMessage(defId, { type: 'select_spawn', spawnId: 'anx-r-courtyard' }, t0 + 10);

  const actionAt = t0 + TACTICAL_PREP_MS + 100;
  sim.step(actionAt);

  // Walk attacker along unobstructed exterior perimeter (z = 34) to East Courtyard (34, 0, 6) facing defender at (34, 0, 0)
  const walkWaypoints = (id: string, points: Array<[number, number]>, startT: number): number => {
    let curT = startT;
    for (const [tx, tz] of points) {
      for (let step = 0; step < 120; step++) {
        const p = sim.buildSnapshot(curT).players.find((x) => x.id === id)!;
        const dx = tx - p.x;
        const dz = tz - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.25) break;
        const move = Math.min(dist, 1.0);
        curT += 220;
        sim.handleClientMessage(
          id,
          {
            type: 'state',
            x: p.x + (dx / dist) * move,
            y: 0,
            z: p.z + (dz / dist) * move,
            yaw: 0,
            pitch: 0,
            vx: 0,
            vz: 0,
            weapon: p.weapon,
          },
          curT
        );
      }
    }
    return curT;
  };

  let t = walkWaypoints(
    atkId,
    [
      [-34, 34],
      [34, 34],
      [34, 6],
    ],
    actionAt + 50
  );
  // Sync defender at (34, 0, 0) at time t so lag history has a clean sample
  sim.handleClientMessage(
    defId,
    { type: 'state', x: 34, y: 0, z: 0, yaw: Math.PI, pitch: 0, vx: 0, vz: 0, weapon: 'pulse' },
    t
  );

  // Strafe defender +1.25m in +X over 150ms (well outside 0.62m hitbox radius from x=34)
  t += 150;
  sim.handleClientMessage(
    defId,
    { type: 'state', x: 35.25, y: 0, z: 0, yaw: Math.PI, pitch: 0, vx: 5, vz: 0, weapon: 'pulse' },
    t
  );

  const atkNow = sim.buildSnapshot(t).players.find((p) => p.id === atkId)!;
  const hitsBefore = sent.filter((m) => m.type === 'hit' && m.targetId === defId).length;
  sim.handleClientMessage(
    atkId,
    {
      type: 'shoot',
      origin: [atkNow.x, 1.4, atkNow.z],
      dir: [0, 0, -1],
      weapon: 'rail',
      ads: true,
      shotDelayMs: 150,
    },
    t
  );
  const hitsAfter = sent.filter((m) => m.type === 'hit' && m.targetId === defId).length;
  assert.equal(hitsAfter, hitsBefore + 1, '150ms lag-compensated shot should hit target at rewound position');

  // Advance 400ms with defender staying at x=36.5 -> claiming 900ms lag is clamped to 250ms and must MISS x=34!
  t += 200;
  sim.handleClientMessage(
    defId,
    { type: 'state', x: 36.4, y: 0, z: 0, yaw: Math.PI, pitch: 0, vx: 0, vz: 0, weapon: 'pulse' },
    t
  );
  t += 1200; // also clears rail fireIntervalMs (1120ms)
  sim.handleClientMessage(
    defId,
    { type: 'state', x: 36.4, y: 0, z: 0, yaw: Math.PI, pitch: 0, vx: 0, vz: 0, weapon: 'pulse' },
    t
  );
  const hitsBeforeClamp = sent.filter((m) => m.type === 'hit' && m.targetId === defId).length;
  sim.handleClientMessage(
    atkId,
    {
      type: 'shoot',
      origin: [atkNow.x, 1.4, atkNow.z],
      dir: [0, 0, -1],
      weapon: 'rail',
      ads: true,
      shotDelayMs: 900,
    },
    t
  );
  const hitsAfterClamp = sent.filter((m) => m.type === 'hit' && m.targetId === defId).length;
  assert.equal(hitsAfterClamp, hitsBeforeClamp, 'Excessive lag claim (>250ms) must be clamped and miss');
});
