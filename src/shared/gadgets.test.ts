import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateGadgetPlacement,
  hasGadgetLineOfSight,
  isDefenderPickupableGadget,
} from './gadgets.ts';
import { getArmorTierMaxHp } from './gunplay.ts';
import { getMapDefinition } from './maps.ts';
import { ArenaSimulation, TACTICAL_PREP_MS, TACTICAL_REINFORCE_MS } from './matchSimulation.ts';
import {
  ATTACKER_DEFAULT_POOL,
  DEFENDER_DEFAULT_POOL,
  OPERATOR_LIST,
  OPERATORS,
  getSecondaryGadgetOptions,
} from './operators.ts';
import type { DestructibleState, ServerMessage } from './types.ts';

function createTacticalHarness() {
  const messages: ServerMessage[] = [];
  const sim = new ArenaSimulation(
    {
      broadcast: (msg) => messages.push(msg),
      sendToPlayer: (_pid, msg) => messages.push(msg),
    },
    'tactical',
    'annex'
  );
  return { sim, messages };
}

function walkWaypoints(
  sim: ArenaSimulation,
  playerId: string,
  waypoints: Array<[number, number, number]>,
  startNow: number
): number {
  let t = startNow;
  const snap0 = sim.buildSnapshot(t);
  const p0 = snap0.players.find((p) => p.id === playerId)!;
  let cx = p0.x;
  let cy = p0.y;
  let cz = p0.z;

  for (const [tx, ty, tz] of waypoints) {
    const dist = Math.hypot(tx - cx, tz - cz);
    const steps = Math.max(1, Math.ceil(dist / 1.1));
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      const nx = cx + (tx - cx) * f;
      const ny = cy + (ty - cy) * f;
      const nz = cz + (tz - cz) * f;
      t += 200;
      sim.handleClientMessage(
        playerId,
        {
          type: 'state',
          x: nx,
          y: ny,
          z: nz,
          yaw: 0,
          pitch: 0,
          vx: 0,
          vz: 0,
          weapon: 'pulse',
          crouching: false,
        },
        t
      );
    }
    cx = tx;
    cy = ty;
    cz = tz;
  }
  return t;
}

test('roster has at least 10 original operators per side with speed/armor trade-offs and common gadget kit', () => {
  assert.ok(OPERATOR_LIST.length >= 20, `expected >= 20 operators, got ${OPERATOR_LIST.length}`);
  assert.ok(ATTACKER_DEFAULT_POOL.length >= 10, 'at least 10 attacker operators');
  assert.ok(DEFENDER_DEFAULT_POOL.length >= 10, 'at least 10 defender operators');

  const forbidden = [
    'thermite', 'thatcher', 'sledge', 'ash', 'bandit', 'mute', 'jager', 'kapkan',
    'smoke', 'valkyrie', 'mira', 'doc', 'rook', 'castle', 'buck', 'hibana',
  ];
  for (const op of OPERATOR_LIST) {
    assert.equal(op.speedRating + op.armorRating, 4);
    assert.equal(op.maxHp, getArmorTierMaxHp(op.armorRating));
    assert.ok(op.maxHp + op.baseShield >= 170);
    const hay = `${op.id} ${op.codename} ${op.gadgetName}`.toLowerCase();
    for (const bad of forbidden) {
      assert.ok(!hay.includes(bad), `forbidden third-party name "${bad}" found in ${op.id}`);
    }
  }

  const atkSec = getSecondaryGadgetOptions(true);
  const defSec = getSecondaryGadgetOptions(false);
  for (const req of ['breach_charge', 'hard_breach_charge', 'smoke_canister', 'frag_grenade', 'flash_grenade', 'claymore'] as const) {
    assert.ok(atkSec.includes(req), `attackers should have ${req}`);
  }
  for (const req of ['impact_charge', 'barbed_wire', 'deploy_shield'] as const) {
    assert.ok(defSec.includes(req), `defenders should have ${req}`);
  }
});

test('strict LOS audit prevents gadgets from triggering through solid walls', () => {
  const map = getMapDefinition('annex');
  const solidWall = map.boxes.find((b) => b.kind === 'wall' && b.minY === 0 && b.maxY >= 3 && Math.abs(b.minX) < 19)!;
  assert.ok(solidWall, 'annex must have an interior solid wall');

  const cx = (solidWall.minX + solidWall.maxX) / 2;
  const cz = (solidWall.minZ + solidWall.maxZ) / 2;
  const spanX = solidWall.maxX - solidWall.minX;
  const spanZ = solidWall.maxZ - solidWall.minZ;
  const ax = spanX >= spanZ ? cx : solidWall.minX - 0.8;
  const az = spanX >= spanZ ? solidWall.minZ - 0.8 : cz;
  const bx = spanX >= spanZ ? cx : solidWall.maxX + 0.8;
  const bz = spanX >= spanZ ? solidWall.maxZ + 0.8 : cz;

  assert.equal(
    hasGadgetLineOfSight(ax, 0.5, az, bx, 0.9, bz, [solidWall], new Set(), new Map()),
    false,
    'gadget LOS must be blocked by solid wall'
  );
  assert.equal(
    hasGadgetLineOfSight(ax, 0.5, az, ax + 0.5, 0.9, az, [solidWall], new Set(), new Map()),
    true,
    'gadget LOS must pass in open space'
  );
});

test('evaluateGadgetPlacement validates placement reach and shock_clamp reinforced requirement', () => {
  const map = getMapDefinition('annex');
  const softWall = map.boxes.find((b) => b.kind === 'soft_wall')!;
  const cx = (softWall.minX + softWall.maxX) / 2;
  const cy = softWall.minY + 1.2;
  const cz = (softWall.minZ + softWall.maxZ) / 2;
  const spanX = softWall.maxX - softWall.minX;
  const spanZ = softWall.maxZ - softWall.minZ;
  const ox = spanX >= spanZ ? cx : cx - 1.5;
  const oz = spanX >= spanZ ? cz - 1.5 : cz;
  const dir: [number, number, number] = spanX >= spanZ ? [0, 0, 1] : [1, 0, 0];

  const unreinforced = new Map<string, DestructibleState>([
    [softWall.id, { id: softWall.id, kind: 'soft_wall', hp: 160, maxHp: 160, broken: false, reinforced: false }],
  ]);
  const invalidClamp = evaluateGadgetPlacement([ox, cy, oz], dir, 'shock_clamp', [softWall], new Set(), unreinforced);
  assert.equal(invalidClamp.valid, false, 'shock_clamp must reject unreinforced soft wall');

  const reinforced = new Map<string, DestructibleState>([
    [softWall.id, { id: softWall.id, kind: 'soft_wall', hp: 640, maxHp: 160, broken: false, reinforced: true }],
  ]);
  const validClamp = evaluateGadgetPlacement([ox, cy, oz], dir, 'shock_clamp', [softWall], new Set(), reinforced);
  assert.equal(validClamp.valid, true, 'shock_clamp must accept reinforced wall within range');
  assert.equal(validClamp.attachedBoxId, softWall.id);

  // Out of range returns invalid
  const outOfRange = evaluateGadgetPlacement([ox, cy, oz], [0, 1, 0], 'barbed_wire', [softWall], new Set(), unreinforced, 2.0);
  assert.equal(outOfRange.valid, false);
});

test('gadget counter triangle: Volt electricity destroys Cinder breach, Quell EMP disables Volt/Static, defender can pick up unused gadgets', () => {
  const { sim, messages } = createTacticalHarness();
  const voltId = sim.joinPlayer(null, 'VoltDef', 'crimson', 'tactical', 'volt', { mapId: 'annex' });
  const quellId = sim.joinPlayer(null, 'QuellAtk', 'cobalt', 'tactical', 'quell', { mapId: 'annex' });
  const cinderId = sim.joinPlayer(null, 'CinderAtk', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });

  let now = Date.now() + 500;
  sim.step(now);

  // Volt deploys a Shock Clamp during Prep and can pick it back up unused!
  const v0 = sim.buildSnapshot(now + 20).players.find((p) => p.id === voltId)!;
  assert.equal(v0.gadgetCharges, OPERATORS.volt.maxCharges);
  sim.handleClientMessage(voltId, { type: 'gadget', origin: [v0.x, v0.y + 1.2, v0.z], dir: [0, -0.5, 1] }, now + 50);
  let snap = sim.buildSnapshot(now + 80);
  const clamp = snap.gadgets.find((g) => g.kind === 'shock_clamp' && g.ownerId === voltId);
  assert.ok(clamp, 'Volt should deploy Shock Clamp');
  assert.equal(isDefenderPickupableGadget('shock_clamp'), true);
  assert.equal(snap.players.find((p) => p.id === voltId)!.gadgetCharges, OPERATORS.volt.maxCharges - 1);

  // Pick up unused Shock Clamp -> refunds +1 charge and removes from world!
  sim.handleClientMessage(voltId, { type: 'pickup_gadget', gadgetId: clamp.id }, now + 120);
  snap = sim.buildSnapshot(now + 150);
  assert.equal(snap.gadgets.some((g) => g.id === clamp.id), false, 'picked up gadget should be removed');
  assert.equal(snap.players.find((p) => p.id === voltId)!.gadgetCharges, OPERATORS.volt.maxCharges, 'pickup should refund +1 charge');
  assert.ok(messages.some((m) => m.type === 'tactical_event' && m.kind === 'gadget_pickup'));

  // Advance to Action Phase; Volt re-deploys Shock Clamp in open Atrium (0, 0, 0)
  now += TACTICAL_PREP_MS + 200;
  sim.step(now);
  now = walkWaypoints(sim, voltId, [[4, 0, -14], [0, 0, -14], [0, 0, 0]], now + 50);
  const vAtrium = sim.buildSnapshot(now).players.find((p) => p.id === voltId)!;
  sim.handleClientMessage(voltId, { type: 'gadget', origin: [vAtrium.x, 1.4, vAtrium.z], dir: [0, -0.5, 1] }, now + 50);
  sim.step(now + 80);
  const clampLive = sim.buildSnapshot(now + 90).gadgets.find((g) => g.kind === 'shock_clamp')!;
  assert.ok(clampLive);

  // Cinder places Thermic Charge right next to electrified Shock Clamp -> destroyed by electricity!
  now = walkWaypoints(sim, cinderId, [[-34, 0, 24], [0, 0, 24], [0, 0, 2]], now + 100);
  const cAtrium = sim.buildSnapshot(now).players.find((p) => p.id === cinderId)!;
  sim.handleClientMessage(cinderId, { type: 'gadget', origin: [cAtrium.x, 1.4, cAtrium.z], dir: [0, -0.2, -1] }, now + 40);
  sim.step(now + 100);
  assert.ok(
    messages.some((m) => m.type === 'tactical_event' && m.kind === 'electrified_destroy'),
    'Volt electricity must destroy Cinder thermic charge on contact'
  );

  // Quell throws EMP Disruptor Orb with LOS -> destroys Volt's Shock Clamp!
  now = walkWaypoints(sim, quellId, [[-34, 0, 24], [0, 0, 24], [0, 0, 3]], now + 150);
  const qAtrium = sim.buildSnapshot(now).players.find((p) => p.id === quellId)!;
  sim.handleClientMessage(quellId, { type: 'gadget', origin: [qAtrium.x, 1.4, qAtrium.z], dir: [0, -0.1, -1] }, now + 40);
  sim.step(now + 1100);
  const afterEmp = sim.buildSnapshot(now + 1150);
  assert.equal(
    afterEmp.gadgets.some((g) => g.id === clampLive.id),
    false,
    'Quell EMP orb must destroy enemy Shock Clamp with LOS'
  );
  assert.ok(messages.some((m) => m.type === 'tactical_event' && m.kind === 'emp_disable'));
  void TACTICAL_REINFORCE_MS;
});
