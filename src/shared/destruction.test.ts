import assert from 'node:assert/strict';
import test from 'node:test';
import {
  groundHeightAt,
  hasLineOfSightWithHoles,
  resolveHorizontalCollision,
} from './arena.ts';
import {
  SOFT_PENETRATION_DAMAGE_MULT,
  addHoleToSurface,
  canPassThroughHoles,
  createHoleSpec,
  raycastWithDestruction,
  worldPointToSurfaceUV,
} from './destruction.ts';
import { getMapDefinition } from './maps.ts';
import {
  ArenaSimulation,
  TACTICAL_BARRICADE_MS,
  TACTICAL_PREP_MS,
  TACTICAL_REINFORCE_MS,
  TACTICAL_REINFORCEMENT_POOL,
} from './matchSimulation.ts';
import type { DestructibleState, ServerMessage, WallHole } from './types.ts';

function createHarness() {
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

function advanceToAction(sim: ArenaSimulation, startNow: number): number {
  sim.step(startNow);
  const t = startNow + TACTICAL_PREP_MS + 150;
  sim.step(t);
  return t;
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

test('distinct hole shapes have monotonically increasing sizes from bullet to hard_breach', () => {
  const bullet = createHoleSpec('bullet');
  const melee = createHoleSpec('melee');
  const shotgun = createHoleSpec('shotgun');
  const impact = createHoleSpec('impact');
  const breach = createHoleSpec('breach');
  const hard = createHoleSpec('hard_breach');

  assert.ok(bullet.radiusU < melee.radiusU, 'bullet hole smaller than melee hole');
  assert.ok(melee.radiusU < shotgun.radiusU, 'melee hole smaller than shotgun hole');
  assert.ok(shotgun.radiusU < impact.radiusU, 'shotgun hole smaller than impact hole');
  assert.ok(breach.radiusV >= 1.1 && hard.radiusV >= 1.1, 'breach/hard_breach open full standing height');
  assert.equal(bullet.breaksStuds, false);
  assert.equal(melee.breaksStuds, false);
  assert.equal(shotgun.breaksStuds, true);
  assert.equal(impact.breaksStuds, true);
});

test('bullet penetration through soft wall applies 0.65x multiplier, punches see-through hole, and subsequent shots pass cleanly', () => {
  const map = getMapDefinition('annex');
  const softWall = map.boxes.find((b) => b.kind === 'soft_wall')!;
  assert.ok(softWall, 'annex must have a soft_wall');

  const cx = (softWall.minX + softWall.maxX) / 2;
  const cy = softWall.minY + 1.4;
  const cz = (softWall.minZ + softWall.maxZ) / 2;
  const spanX = softWall.maxX - softWall.minX;
  const spanZ = softWall.maxZ - softWall.minZ;
  const ox = spanX >= spanZ ? cx : cx - 2.0;
  const oz = spanX >= spanZ ? cz - 2.0 : cz;
  const dx = spanX >= spanZ ? 0 : 1;
  const dz = spanX >= spanZ ? 1 : 0;

  const state: DestructibleState = {
    id: softWall.id,
    kind: 'soft_wall',
    hp: 160,
    maxHp: 160,
    broken: false,
    reinforced: false,
    holes: [],
  };
  const destructibles = new Map<string, DestructibleState>([[softWall.id, state]]);

  // First shot penetrates soft wall
  const first = raycastWithDestruction(
    ox,
    cy,
    oz,
    dx,
    0,
    dz,
    10,
    [softWall],
    new Set(),
    destructibles
  );
  assert.equal(first.hits.length, 1, 'should intersect 1 soft wall layer');
  assert.equal(first.hits[0].box.id, softWall.id);
  assert.equal(first.hits[0].isPenetrable, true);
  assert.equal(first.stopDist, 10, 'penetrable soft wall should allow ray to continue past wall');
  assert.equal(SOFT_PENETRATION_DAMAGE_MULT, 0.65);

  // Punch bullet hole at impact point
  const hit = first.hits[0];
  const uv = worldPointToSurfaceUV(softWall, hit.hitX, hit.hitY, hit.hitZ);
  state.holes = addHoleToSurface(state.holes, uv.u, uv.v, 'bullet', 'h-1');
  assert.equal(state.holes.length, 1);

  // Second shot through the same bullet hole passes cleanly with 0 soft hits (1.0x damage)
  const second = raycastWithDestruction(
    ox,
    cy,
    oz,
    dx,
    0,
    dz,
    10,
    [softWall],
    new Set(),
    destructibles
  );
  assert.equal(second.hits.length, 0, 'shot through existing hole should pass with 0 soft-wall hits');
  assert.equal(second.stopDist, 10);

  // Line of sight passes through the punched hole
  assert.equal(
    hasLineOfSightWithHoles(
      ox,
      cy,
      oz,
      ox + dx * 4,
      cy,
      oz + dz * 4,
      [softWall],
      new Set(),
      destructibles
    ),
    true,
    'LOS should pass through punched bullet hole'
  );
});

test('rotation hole on soft wall allows walk/crouch pass-through via resolveHorizontalCollision', () => {
  const map = getMapDefinition('annex');
  const softWall = map.boxes.find((b) => b.kind === 'soft_wall')!;
  const cx = (softWall.minX + softWall.maxX) / 2;
  const cz = (softWall.minZ + softWall.maxZ) / 2;
  let holes: WallHole[] = [];

  // Intact wall blocks movement across it
  const blocked = resolveHorizontalCollision(cx, softWall.minY, cz, 0.42, [softWall], new Set(), 1.75);
  assert.ok(
    Math.hypot(blocked.x - cx, blocked.z - cz) > 0.1,
    'intact soft wall should push player out'
  );

  // Punch an impact rotation hole at waist height
  const uv = worldPointToSurfaceUV(softWall, cx, softWall.minY + 0.95, cz);
  holes = addHoleToSurface(holes, uv.u, uv.v, 'impact', 'h-rot');
  assert.equal(
    canPassThroughHoles(softWall, cx, softWall.minY, cz, 1.15, holes),
    true,
    'impact hole should be passable while crouched'
  );

  const holesMap = new Map<string, readonly WallHole[]>([[softWall.id, holes]]);
  const passed = resolveHorizontalCollision(
    cx,
    softWall.minY,
    cz,
    0.42,
    [softWall],
    new Set(),
    1.15,
    holesMap
  );
  assert.equal(passed.x, cx, 'crouched player should pass cleanly through impact rotation hole X');
  assert.equal(passed.z, cz, 'crouched player should pass cleanly through impact rotation hole Z');
});

test('vertical play: bullets penetrate soft_floor vertically and breaking a hatch removes floor support', () => {
  const map = getMapDefinition('annex');
  const softFloor = map.boxes.find((b) => b.kind === 'soft_floor')!;
  const hatch = map.boxes.find((b) => b.kind === 'hatch')!;
  assert.ok(softFloor, 'annex must have a soft_floor');
  assert.ok(hatch, 'annex must have a hatch');

  // Bullet shot straight down through soft_floor penetrates cleanly
  const sfx = (softFloor.minX + softFloor.maxX) / 2;
  const sfz = (softFloor.minZ + softFloor.maxZ) / 2;
  const destructibles = new Map<string, DestructibleState>([
    [
      softFloor.id,
      {
        id: softFloor.id,
        kind: 'soft_floor',
        hp: 160,
        maxHp: 160,
        broken: false,
        reinforced: false,
        holes: [],
      },
    ],
  ]);
  const vertRay = raycastWithDestruction(
    sfx,
    softFloor.maxY + 1.2,
    sfz,
    0,
    -1,
    0,
    5.0,
    [softFloor],
    new Set(),
    destructibles
  );
  assert.equal(vertRay.hits.length, 1, 'bullet should intersect soft_floor vertically');
  assert.equal(vertRay.hits[0].isPenetrable, true, 'soft_floor should be penetrable vertically');
  assert.equal(vertRay.stopDist, 5.0, 'vertical ray should continue to 1F');

  // Intact hatch supports a 2F player; broken hatch drops player to 1F (y = 0)
  const hx = (hatch.minX + hatch.maxX) / 2;
  const hz = (hatch.minZ + hatch.maxZ) / 2;
  const intactY = groundHeightAt(hx, hz, hatch.maxY + 0.05, map.boxes, map.ramps, new Set());
  assert.ok(Math.abs(intactY - hatch.maxY) < 0.05, 'intact hatch should support player on 2F');

  const brokenY = groundHeightAt(hx, hz, hatch.maxY + 0.05, map.boxes, map.ramps, new Set([hatch.id]));
  assert.equal(brokenY, 0, 'broken hatch should drop player to 1F ground');
});

test('barricade takes 2 melee hits as peek holes, collapses on 3rd hit, and can be re-barricaded by defender', () => {
  const { sim } = createHarness();
  const defId = sim.joinPlayer(null, 'DefBar', 'crimson', 'tactical', 'plate', { mapId: 'annex' });
  const map = sim.getMap();
  const bar = map.boxes.find((b) => b.kind === 'barricade')!;
  assert.ok(bar, 'annex must have a doorway barricade');

  const bx = (bar.minX + bar.maxX) / 2;
  const bz = (bar.minZ + bar.maxZ) / 2;
  let now = Date.now() + 1000;
  sim.step(now);

  // Walk defender right next to the barricade
  now = walkWaypoints(sim, defId, [[bx - 1.2, 0, bz]], now + 50);

  // Hit 1: punches melee peek hole, not broken yet
  sim.handleClientMessage(
    defId,
    { type: 'melee', origin: [bx - 1.1, 1.4, bz], dir: [1, 0, 0] },
    now + 100
  );
  let snap = sim.buildSnapshot(now + 120);
  let barState = snap.destructibles.find((d) => d.id === bar.id)!;
  assert.equal(barState.broken, false, '1st melee hit should not collapse barricade');
  assert.equal(barState.holes?.length, 1, '1st melee hit should punch 1 peek hole');

  // Hit 2: punches 2nd peek hole, still intact
  now += 900;
  sim.handleClientMessage(
    defId,
    { type: 'melee', origin: [bx - 1.1, 1.5, bz + 0.3], dir: [1, 0, 0] },
    now
  );
  snap = sim.buildSnapshot(now + 20);
  barState = snap.destructibles.find((d) => d.id === bar.id)!;
  assert.equal(barState.broken, false, '2nd melee hit should not collapse barricade');
  assert.equal(barState.holes?.length, 2, '2nd melee hit should punch 2nd peek hole');

  // Hit 3: collapses the barricade completely
  now += 900;
  sim.handleClientMessage(
    defId,
    { type: 'melee', origin: [bx - 1.1, 1.3, bz - 0.2], dir: [1, 0, 0] },
    now
  );
  snap = sim.buildSnapshot(now + 20);
  barState = snap.destructibles.find((d) => d.id === bar.id)!;
  assert.equal(barState.broken, true, '3rd melee hit should collapse barricade');

  // Defender re-barricades the broken doorway
  sim.handleClientMessage(defId, { type: 'interact', active: true }, now + 50);
  sim.step(now + 70);
  sim.step(now + 70 + TACTICAL_BARRICADE_MS + 100);
  sim.handleClientMessage(defId, { type: 'interact', active: false }, now + 70 + TACTICAL_BARRICADE_MS + 120);

  snap = sim.buildSnapshot(now + 70 + TACTICAL_BARRICADE_MS + 140);
  barState = snap.destructibles.find((d) => d.id === bar.id)!;
  assert.equal(barState.broken, false, 'defender should restore broken doorway barricade');
  assert.equal(barState.holes?.length ?? 0, 0, 'restored barricade should start with 0 holes');
});

test('shared reinforcement pool of 10 decrements on channel start, refunds on cancel, and reinforces hatches', () => {
  const { sim } = createHarness();
  const defId = sim.joinPlayer(null, 'DefPool', 'crimson', 'tactical', 'plate', { mapId: 'annex' });
  const map = sim.getMap();
  const hatch = map.boxes.find((b) => b.kind === 'hatch')!;
  assert.ok(hatch, 'annex must have a hatch');

  let now = Date.now() + 1000;
  sim.step(now);

  const initialSnap = sim.buildSnapshot(now + 20);
  assert.equal(
    initialSnap.tactical?.defenderReinforcementPool,
    TACTICAL_REINFORCEMENT_POOL,
    'shared defender reinforcement pool should start at 10'
  );

  // Walk defender legally up West Interior Staircase (anx-stair-w) to 2F and onto the hatch
  const hx = (hatch.minX + hatch.maxX) / 2;
  const hz = (hatch.minZ + hatch.maxZ) / 2;
  now = walkWaypoints(
    sim,
    defId,
    [
      [-17.5, 0, 12.5],
      [-7.5, hatch.maxY, 12.5],
      [hx, hatch.maxY, 12.5],
      [hx, hatch.maxY, hz],
    ],
    now + 50
  );

  // Start reinforcing hatch -> pool immediately decrements 10 -> 9
  sim.handleClientMessage(defId, { type: 'interact', active: true }, now + 20);
  sim.step(now + 60);
  const midSnap = sim.buildSnapshot(now + 80);
  assert.equal(
    midSnap.tactical?.defenderReinforcementPool,
    9,
    'pool should decrement immediately on channel start'
  );

  // Cancel channel -> pool refunds 9 -> 10
  sim.handleClientMessage(defId, { type: 'interact', active: false }, now + 150);
  sim.step(now + 200);
  const cancelSnap = sim.buildSnapshot(now + 220);
  assert.equal(
    cancelSnap.tactical?.defenderReinforcementPool,
    10,
    'canceling reinforcement should refund 1 to shared pool'
  );
  assert.equal(
    cancelSnap.destructibles.find((d) => d.id === hatch.id)?.reinforced,
    false,
    'canceled hatch must remain unreinforced'
  );

  // Complete full 4.5s reinforcement on hatch
  sim.handleClientMessage(defId, { type: 'interact', active: true }, now + 260);
  sim.step(now + 300);
  sim.step(now + 300 + TACTICAL_REINFORCE_MS + 100);
  sim.handleClientMessage(defId, { type: 'interact', active: false }, now + 300 + TACTICAL_REINFORCE_MS + 120);

  const doneSnap = sim.buildSnapshot(now + 300 + TACTICAL_REINFORCE_MS + 140);
  assert.equal(doneSnap.tactical?.defenderReinforcementPool, 9);
  assert.equal(
    doneSnap.destructibles.find((d) => d.id === hatch.id)?.reinforced,
    true,
    'hatch should be steel-reinforced'
  );

  // Soft breach / impact must NOT break reinforced hatch
  sim.triggerExplosion(hx, hatch.maxY + 0.1, hz, 3.0, null, 'impact', now + 6000);
  const afterImpact = sim.buildSnapshot(now + 6050);
  assert.equal(
    afterImpact.destructibles.find((d) => d.id === hatch.id)?.broken,
    false,
    'impact grenade must not break reinforced hatch'
  );

  // Thermic hard breach MUST break reinforced hatch
  sim.triggerExplosion(hx, hatch.maxY + 0.1, hz, 3.0, null, 'thermic', now + 6200);
  const afterThermic = sim.buildSnapshot(now + 6250);
  assert.equal(
    afterThermic.destructibles.find((d) => d.id === hatch.id)?.broken,
    true,
    'thermic hard breach must destroy reinforced hatch'
  );
});

test('destructible light_prop breaks in 1 shot', () => {
  const { sim } = createHarness();
  const atkId = sim.joinPlayer(null, 'LightShooter', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const map = sim.getMap();
  const light = map.boxes.find((b) => b.kind === 'light_prop')!;
  assert.ok(light, 'annex must have a light_prop');

  let now = Date.now() + 1000;
  now = advanceToAction(sim, now);

  const lx = (light.minX + light.maxX) / 2;
  const ly = (light.minY + light.maxY) / 2;
  const lz = (light.minZ + light.maxZ) / 2;

  now = walkWaypoints(sim, atkId, [[lx, 0, lz - 1.5]], now + 50);
  const origin: [number, number, number] = [lx, 1.62, lz - 1.5];
  const dx = lx - origin[0];
  const dy = ly - origin[1];
  const dz = lz - origin[2];
  const len = Math.hypot(dx, dy, dz);

  sim.handleClientMessage(
    atkId,
    { type: 'shoot', origin, dir: [dx / len, dy / len, dz / len], weapon: 'pulse' },
    now + 100
  );

  const snap = sim.buildSnapshot(now + 140);
  const lightState = snap.destructibles.find((d) => d.id === light.id)!;
  assert.equal(lightState.broken, true, 'light_prop should break in 1 shot');
});

test('defender bots reinforce soft walls from the shared pool during Prep', () => {
  const { sim } = createHarness();
  // Join as attacker so all 5 defenders are bots
  sim.joinPlayer(null, 'AttackerObs', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });

  let now = Date.now() + 1000;
  // Simulate 20 seconds of Prep at 200ms ticks so defender bots navigate to soft walls and reinforce
  for (let i = 0; i < 100; i++) {
    now += 200;
    sim.step(now);
  }

  const snap = sim.buildSnapshot(now + 20);
  const reinforcedCount = snap.destructibles.filter((d) => d.reinforced).length;
  assert.ok(
    reinforcedCount >= 1,
    `expected defender bots to reinforce at least 1 panel during Prep, got ${reinforcedCount}`
  );
  assert.equal(
    snap.tactical?.defenderReinforcementPool,
    TACTICAL_REINFORCEMENT_POOL - reinforcedCount,
    'shared defender reinforcement pool should decrease by exact reinforced count'
  );
});
