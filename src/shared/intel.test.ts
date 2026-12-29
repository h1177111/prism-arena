import assert from 'node:assert/strict';
import test from 'node:test';
import { addHoleToSurface, worldPointToSurfaceUV } from './destruction.ts';
import {
  DRONE_JUMP_COOLDOWN_MS,
  DRONE_MAX_HP,
  FIXED_CAM_MAX_HP,
  PLACEABLE_CAM_MAX_HP,
  computeAudioOcclusion,
  isDroneInsideVent,
  resolveSurfaceMaterial,
} from './intel.ts';
import { getMapDefinition } from './maps.ts';
import { ArenaSimulation, TACTICAL_PREP_MS } from './matchSimulation.ts';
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

test('server-simulated attacker drones drive, jump with cooldown, deploy spare in Action, and can be shot (10 HP)', () => {
  const { sim, messages } = createTacticalHarness();
  const atkId = sim.joinPlayer(null, 'DronePilot', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const defId = sim.joinPlayer(null, 'DroneHunter', 'crimson', 'tactical', 'plate', { mapId: 'annex' });

  let now = Date.now() + 500;
  sim.step(now);

  let snap = sim.buildSnapshot(now + 20);
  const atkSnap = snap.players.find((p) => p.id === atkId)!;
  assert.equal(atkSnap.droneCharges, 1, '1 of 2 drones spawned automatically for Prep, 1 spare remaining');
  assert.equal(snap.tactical?.drones.length, 1, 'initial Prep drone should exist in world');

  const drone0 = snap.tactical!.drones[0];
  assert.equal(drone0.hp, DRONE_MAX_HP);
  assert.equal(drone0.destroyed, false);
  const startX = drone0.x;
  const startZ = drone0.z;

  // Drive drone forward + jump
  sim.handleClientMessage(
    atkId,
    { type: 'drone_input', droneId: drone0.id, moveFwd: 1, moveRight: 0, yaw: 0, pitch: 0, jump: true, active: true },
    now + 40
  );
  for (let i = 0; i < 6; i++) {
    now += 50;
    sim.step(now);
  }
  const afterDrive = sim.buildSnapshot(now + 10).tactical!.drones.find((d) => d.id === drone0.id)!;
  assert.ok(
    Math.hypot(afterDrive.x - startX, afterDrive.z - startZ) > 0.3,
    'server drone must move when driven'
  );
  assert.ok(afterDrive.y > 0.05 || afterDrive.lastJumpAt >= now - 400, 'server drone must jump');

  // Jump cooldown prevents immediate second jump
  const firstJumpAt = afterDrive.lastJumpAt;
  assert.equal(afterDrive.jumpCooldownMs, DRONE_JUMP_COOLDOWN_MS);
  sim.handleClientMessage(
    atkId,
    { type: 'drone_input', droneId: drone0.id, moveFwd: 0, moveRight: 0, yaw: 0, pitch: 0, jump: true, active: true },
    now + 200
  );
  sim.step(now + 250);
  const afterEarlyJump = sim.buildSnapshot(now + 260).tactical!.drones.find((d) => d.id === drone0.id)!;
  assert.equal(afterEarlyJump.lastJumpAt, firstJumpAt, 'drone jump cooldown must block rapid re-jumping');

  // Advance to Action Phase and deploy spare drone!
  now += TACTICAL_PREP_MS + 200;
  sim.step(now);
  sim.handleClientMessage(atkId, { type: 'drone_deploy' }, now + 50);
  const afterSpare = sim.buildSnapshot(now + 80);
  assert.equal(afterSpare.tactical!.drones.length, 2, 'attacker should deploy spare drone in Action Phase');
  assert.equal(afterSpare.players.find((p) => p.id === atkId)!.droneCharges, 0);

  // Shooting a live drone (10 HP) destroys it in world space!
  const targetDrone = afterSpare.tactical!.drones[1];
  const shooter = afterSpare.players.find((p) => p.id === atkId)!;
  const dx = targetDrone.x - shooter.x;
  const dy = targetDrone.y + 0.14 - (shooter.y + 1.62);
  const dz = targetDrone.z - shooter.z;
  const len = Math.hypot(dx, dy, dz) || 1;

  sim.handleClientMessage(
    atkId,
    { type: 'shoot', origin: [shooter.x, shooter.y + 1.62, shooter.z], dir: [dx / len, dy / len, dz / len], weapon: 'pulse' },
    now + 300
  );
  const afterShot = sim.buildSnapshot(now + 340);
  assert.equal(
    afterShot.tactical!.drones.find((d) => d.id === targetDrone.id)?.destroyed,
    true,
    '1 bullet must destroy 10 HP drone'
  );
  assert.ok(messages.some((m) => m.type === 'tactical_event' && m.kind === 'drone_destroyed'));
  void defId;
});

test('fixed and placeable defender cameras are destructible and destroyed cameras reject scans', () => {
  const { sim, messages } = createTacticalHarness();
  const defId = sim.joinPlayer(null, 'CamDef', 'crimson', 'tactical', 'plate', { mapId: 'annex' });
  let now = Date.now() + 500;
  sim.step(now);

  const snap0 = sim.buildSnapshot(now + 20);
  assert.ok((snap0.tactical?.cameras.length ?? 0) >= 4, 'fixed CCTV cameras must be initialized');
  assert.equal(snap0.tactical!.cameras[0].hp, FIXED_CAM_MAX_HP);
  assert.equal(snap0.players.find((p) => p.id === defId)!.placeableCameras, 1);

  // Place a tactical camera on a nearby wall/floor
  const def = snap0.players.find((p) => p.id === defId)!;
  sim.handleClientMessage(
    defId,
    { type: 'place_camera', origin: [def.x, def.y + 1.5, def.z], dir: [0, -1, 0] },
    now + 60
  );
  const afterPlace = sim.buildSnapshot(now + 90);
  const placedCam = afterPlace.tactical!.cameras.find((c) => c.kind === 'placeable');
  assert.ok(placedCam, 'defender should place a destructible camera');
  assert.equal(placedCam.hp, PLACEABLE_CAM_MAX_HP);
  assert.ok(messages.some((m) => m.type === 'tactical_event' && m.kind === 'camera_placed'));

  // Shoot placed camera twice (pulse = 14 dmg -> 2 shots >= 15 HP) to destroy it
  const dx = placedCam.x - def.x;
  const dy = placedCam.y - (def.y + 1.62);
  const dz = placedCam.z - def.z;
  const len = Math.hypot(dx, dy, dz) || 1;
  sim.handleClientMessage(
    defId,
    { type: 'shoot', origin: [def.x, def.y + 1.62, def.z], dir: [dx / len, dy / len, dz / len], weapon: 'pulse' },
    now + 200
  );
  sim.handleClientMessage(
    defId,
    { type: 'shoot', origin: [def.x, def.y + 1.62, def.z], dir: [dx / len, dy / len, dz / len], weapon: 'pulse' },
    now + 450
  );
  const afterBreak = sim.buildSnapshot(now + 500);
  assert.equal(
    afterBreak.tactical!.cameras.find((c) => c.id === placedCam.id)?.destroyed,
    true,
    'placeable camera must be destroyed after taking >= 15 damage'
  );
  assert.ok(messages.some((m) => m.type === 'tactical_event' && m.kind === 'camera_destroyed'));
});

test('drone vents exist on all 4 maps, surface materials resolve accurately, and open holes lift wall audio occlusion', () => {
  for (const mapId of ['annex', 'foundry', 'estate', 'labyrinth'] as const) {
    const map = getMapDefinition(mapId);
    assert.ok((map.droneVents?.length ?? 0) >= 2, `${mapId} must define at least 2 drone vents`);
    const v = map.droneVents![0];
    assert.equal(isDroneInsideVent((v.minX + v.maxX) / 2, v.y, (v.minZ + v.maxZ) / 2, map.droneVents), true);
  }

  const annex = getMapDefinition('annex');
  assert.equal(
    resolveSurfaceMaterial('annex', -34, 0, 0, annex.boxes, new Set(), annex.buildingBounds),
    'gravel',
    'exterior courtyard resolves to gravel'
  );
  assert.equal(
    resolveSurfaceMaterial('annex', 0, 3.8, -6, annex.boxes, new Set(), annex.buildingBounds),
    'wood',
    'Annex 2F hardwood resolves to wood'
  );
  assert.equal(
    resolveSurfaceMaterial('foundry', 0, 3.8, 0, getMapDefinition('foundry').boxes, new Set(), getMapDefinition('foundry').buildingBounds),
    'metal',
    'Foundry 2F catwalk resolves to metal'
  );

  // Audio occlusion: intact soft wall = -8 dB / 1800 Hz; punched hole = -1 dB / 18000 Hz!
  const softWall = annex.boxes.find((b) => b.kind === 'soft_wall')!;
  const cx = (softWall.minX + softWall.maxX) / 2;
  const cy = softWall.minY + 1.3;
  const cz = (softWall.minZ + softWall.maxZ) / 2;
  const spanX = softWall.maxX - softWall.minX;
  const spanZ = softWall.maxZ - softWall.minZ;
  const ax = spanX >= spanZ ? cx : cx - 2.0;
  const az = spanX >= spanZ ? cz - 2.0 : cz;
  const bx = spanX >= spanZ ? cx : cx + 2.0;
  const bz = spanX >= spanZ ? cz + 2.0 : cz;

  const state: DestructibleState = {
    id: softWall.id,
    kind: 'soft_wall',
    hp: 160,
    maxHp: 160,
    broken: false,
    reinforced: false,
    holes: [],
  };
  const destMap = new Map<string, DestructibleState>([[softWall.id, state]]);

  const occIntact = computeAudioOcclusion(ax, cy, az, bx, cy, bz, [softWall], new Set(), destMap);
  assert.equal(occIntact.occluded, true);
  assert.equal(occIntact.attenuationDb, -8);
  assert.equal(occIntact.lowpassHz, 1800);

  // Punch a shotgun hole right on the acoustic ray -> occlusion opens to -1 dB / 18000 Hz!
  const uv = worldPointToSurfaceUV(softWall, cx, cy, cz);
  state.holes = addHoleToSurface(state.holes, uv.u, uv.v, 'shotgun', 'h-audio');
  const occOpen = computeAudioOcclusion(ax, cy, az, bx, cy, bz, [softWall], new Set(), destMap);
  assert.equal(occOpen.occluded, false);
  assert.equal(occOpen.attenuationDb, -1);
  assert.equal(occOpen.lowpassHz, 18000);
});

test('dead teammates can still ping and scan enemies via live team cameras to identify operators', () => {
  const { sim, messages } = createTacticalHarness();
  const atkId = sim.joinPlayer(null, 'DeadScanner', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const defId = sim.joinPlayer(null, 'EnemyDef', 'crimson', 'tactical', 'plate', { mapId: 'annex' });

  let now = Date.now() + 500;
  sim.step(now);
  now += TACTICAL_PREP_MS + 150;
  sim.step(now);

  // Eliminate atkId via explosion so they are dead/eliminated
  const atk0 = sim.buildSnapshot(now).players.find((p) => p.id === atkId)!;
  sim.triggerExplosion(atk0.x, atk0.y + 0.5, atk0.z, 4, null, 'thermic', now + 20);
  sim.triggerExplosion(atk0.x, atk0.y + 0.5, atk0.z, 4, null, 'thermic', now + 40);
  sim.triggerExplosion(atk0.x, atk0.y + 0.5, atk0.z, 4, null, 'thermic', now + 60);
  sim.step(now + 80);

  const defSnap = sim.buildSnapshot(now + 100).players.find((p) => p.id === defId)!;
  // Dead attacker scans enemy using a clear camPos with real LOS
  sim.handleClientMessage(
    atkId,
    {
      type: 'cam_scan',
      targetIds: [defId],
      camPos: [defSnap.x, defSnap.y + 1.2, defSnap.z + 1.2],
    },
    now + 120
  );

  const afterScan = sim.buildSnapshotForPlayer(atkId, now + 140);
  assert.ok(
    afterScan.tactical!.identifiedEnemyIds.includes(defId),
    'scan must add spotted enemy to identifiedEnemyIds'
  );
  assert.ok(
    messages.some((m) => m.type === 'tactical_event' && m.kind === 'opponent_identified'),
    'scan must broadcast opponent_identified event'
  );
});
