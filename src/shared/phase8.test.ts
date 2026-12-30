import assert from 'node:assert/strict';
import test from 'node:test';
import { MAP_DEFINITIONS, MAP_LIST } from './maps.ts';
import {
  RAPPEL_CORNER_WRAP_MS,
  findAlignedRappelWindow,
  findCornerWrapTarget,
  getRappelFacadeSpan,
  getRappelWallBasis,
  sampleRappelTransition,
} from './rappel.ts';
import { PLAYER_RADIUS, resolveHorizontalCollision } from './arena.ts';
import {
  ArenaSimulation,
  TACTICAL_PREP_MS,
} from './matchSimulation.ts';
import { resolveRoomCallout } from '../game/siegeAtmosphere.ts';
import type { ServerMessage } from './types.ts';

test('all 6 maps provide multi-floor Siege flow: buildingBounds, 2+ site pairs, 2+ hatches, 3+ drone vents, 4+ rappels, and roomVolumes', () => {
  assert.equal(MAP_LIST.length, 6);
  for (const map of MAP_LIST) {
    assert.ok(map.buildingBounds, `${map.id} must define explicit buildingBounds`);
    assert.ok(map.sitePairs.length >= 2, `${map.id} must have >= 2 site pairs`);
    const hatches = map.boxes.filter((b) => b.kind === 'hatch');
    assert.ok(hatches.length >= 2, `${map.id} must have >= 2 vertical hatches`);
    assert.ok((map.droneVents?.length ?? 0) >= 3, `${map.id} must have >= 3 drone vents`);
    assert.ok(map.rappels.length >= 4, `${map.id} must have >= 4 exterior rappels`);
    assert.ok((map.roomVolumes?.length ?? 0) >= 5, `${map.id} must define explicit roomVolumes`);
    assert.ok(map.cobaltSpawns.length >= 3, `${map.id} must have >= 3 attack entries`);
  }

  // Verify roomVolumes callout accuracy across 1F, 2F, and EXT
  const annex = MAP_DEFINITIONS.annex;
  assert.equal(resolveRoomCallout(annex, 0, 0, -12).room, 'ARCHIVE (A)');
  assert.equal(resolveRoomCallout(annex, 0, 3.8, 0).floor, '2F');
  assert.equal(resolveRoomCallout(annex, -34, 0, 0).floor, 'EXT');

  const foundry = MAP_DEFINITIONS.foundry;
  assert.equal(resolveRoomCallout(foundry, 0, 0, 0).room, 'TURBINE CORE (A)');
  assert.equal(resolveRoomCallout(foundry, 0, 3.8, -11).room, 'OVERLOOK (B)');

  const harbor = MAP_DEFINITIONS.harbor;
  assert.equal(resolveRoomCallout(harbor, -9, 0, -9).room, 'CARGO VAULT (A)');
  assert.equal(resolveRoomCallout(harbor, 0, 3.8, -9).room, 'TELEMETRY BRIDGE');
  assert.equal(resolveRoomCallout(harbor, -34, 0, 0).room, 'WEST PIER');
  const harborWrap = findCornerWrapTarget(-23.1, -16.1, harbor.rappels[0]!, -1, harbor.rappels, harbor.buildingBounds);
  assert.ok(harborWrap, 'Vanguard Harbor should support 90° exterior corner wrap');

  const observatory = MAP_DEFINITIONS.observatory;
  assert.equal(resolveRoomCallout(observatory, 0, 0, -10).room, 'CRYO LAB (A)');
  assert.equal(resolveRoomCallout(observatory, 0, 3.8, -8).room, 'DOME DECK');
  assert.equal(resolveRoomCallout(observatory, -33, 0, 0).room, 'WEST RIDGE');
  const obsWrap = findCornerWrapTarget(-22.1, -16.1, observatory.rappels[0]!, -1, observatory.rappels, observatory.buildingBounds);
  assert.ok(obsWrap, 'Solstice Observatory should support 90° exterior corner wrap');
});

test('tactical attacker bots drone during Prep to discover sites and defender bots reinforce & place gadgets', () => {
  const events: ServerMessage[] = [];
  const sim = new ArenaSimulation(
    {
      broadcast: (m) => events.push(m),
      sendToPlayer: (_id, m) => events.push(m),
    },
    'tactical',
    'annex'
  );

  let now = Date.now();
  // Step through Prep phase at 50ms ticks
  for (let i = 0; i < Math.ceil(TACTICAL_PREP_MS / 50); i++) {
    now += 50;
    sim.step(now);
  }

  const snap = sim.buildSnapshot(now);
  const tac = snap.tactical!;
  assert.equal(tac.objectivesDiscovered, true, 'attacker bots should drone and discover bomb sites during Prep');
  assert.ok(
    tac.defenderReinforcementPool < 10,
    `defender bots should reinforce site walls/hatches during Prep (pool=${tac.defenderReinforcementPool})`
  );
  assert.ok(
    snap.gadgets.length > 0 || events.some((e) => e.type === 'tactical_event' && e.kind === 'camera_placed'),
    'defender bots should deploy LOS gadgets or cameras during Prep'
  );
});

test('Classic Skirmish 8v8 mode remains unchanged and unaffected by Tactical Breach bot/map upgrades', () => {
  const sim = new ArenaSimulation(
    { broadcast: () => {}, sendToPlayer: () => {} },
    'classic',
    'labyrinth'
  );
  let now = Date.now();
  const snap0 = sim.buildSnapshot(now);
  assert.equal(snap0.mode, 'classic');
  assert.equal(snap0.players.length, 16);
  assert.equal(snap0.tactical, undefined);

  for (let i = 0; i < 40; i++) {
    now += 50;
    sim.step(now);
  }
  const snap1 = sim.buildSnapshot(now);
  assert.equal(snap1.mode, 'classic');
  assert.equal(snap1.players.length, 16);
});

test('rappel detach at topY enforces zero upward boost and bot Prep reinforcements cap at 6', () => {
  const sim = new ArenaSimulation(
    { broadcast: () => {}, sendToPlayer: () => {} },
    'tactical',
    'labyrinth'
  );
  let now = Date.now();
  // Step through Prep phase so action is live and verify defender bot reinforcement cap
  for (let i = 0; i < Math.ceil(TACTICAL_PREP_MS / 50) + 2; i++) {
    now += 50;
    sim.step(now);
  }
  const snapPrepEnd = sim.buildSnapshot(now);
  assert.ok(
    snapPrepEnd.tactical!.defenderReinforcementPool >= 4,
    `bot Prep reinforcements should leave pool >= 4, got ${snapPrepEnd.tactical!.defenderReinforcementPool}`
  );

  // Add a human attacker and test rappel detach at anchor.topY on lab-rap-n
  const playerId = sim.joinPlayer(null, 'RappelTester', 'cobalt', 'tactical', 'cinder', {
    mapId: 'labyrinth',
  });
  const lab = MAP_DEFINITIONS.labyrinth;
  const anchor = lab.rappels.find((r) => r.id === 'lab-rap-n')!;
  assert.ok(anchor);

  const p = sim.buildSnapshot(now).players.find((pl) => pl.id === playerId)!;
  // Walk to anchor base (0, 0, -31.2)
  let cx = p.x;
  let cz = p.z;
  for (let i = 0; i < 120; i++) {
    now += 50;
    const dx = anchor.x - cx;
    const dz = anchor.z - cz;
    const d = Math.hypot(dx, dz);
    if (d > 0.2) {
      const step = Math.min(d, 0.45);
      cx += (dx / d) * step;
      cz += (dz / d) * step;
    }
    sim.handleClientMessage(playerId, {
      type: 'state',
      x: cx,
      y: 0,
      z: cz,
      yaw: 0,
      pitch: 0,
      vx: 0,
      vz: 0,
      weapon: 'pulse',
      crouching: false,
      prone: false,
      rappelling: false,
    }, now);
    sim.step(now);
  }

  // Attach to lab-rap-n and climb to topY
  let cy = 0;
  for (let i = 0; i < 30; i++) {
    now += 50;
    cy = Math.min(anchor.topY, cy + 0.2);
    sim.handleClientMessage(playerId, {
      type: 'state',
      x: anchor.x,
      y: cy,
      z: anchor.z,
      yaw: 0,
      pitch: 0,
      vx: 0,
      vz: 0,
      weapon: 'pulse',
      crouching: false,
      prone: false,
      rappelling: true,
      rappelAnchorId: anchor.id,
    }, now);
    sim.step(now);
  }
  const beforeDetach = sim.buildSnapshot(now).players.find((pl) => pl.id === playerId)!;
  assert.equal(beforeDetach.rappelling, true);
  assert.ok(beforeDetach.y >= anchor.topY - 0.05);

  // Detach with an attempted upward boost (+0.8m) — server must enforce zero upward boost even at topY!
  now += 50;
  sim.handleClientMessage(playerId, {
    type: 'state',
    x: beforeDetach.x,
    y: beforeDetach.y + 0.8,
    z: beforeDetach.z,
    yaw: 0,
    pitch: 0,
    vx: 0,
    vz: 0,
    weapon: 'pulse',
    crouching: false,
    prone: false,
    rappelling: false,
  }, now);
  sim.step(now);
  const afterDetach = sim.buildSnapshot(now).players.find((pl) => pl.id === playerId)!;
  assert.equal(afterDetach.rappelling, false);
  assert.ok(
    afterDetach.y <= beforeDetach.y + 0.001,
    `Expected zero upward boost on rappel detach at topY, before=${beforeDetach.y}, after=${afterDetach.y}`
  );
});

test('all 6 maps have >= 1 exterior rappel anchor aligned with a breachable window, smooth corner wrap, and unobstructed sitePair spawns', () => {
  for (const map of MAP_LIST) {
    let alignedCount = 0;
    for (const anchor of map.rappels) {
      const basis = getRappelWallBasis(anchor);
      const span = getRappelFacadeSpan(anchor, map.buildingBounds);
      for (const box of map.boxes) {
        if (box.kind !== 'glass' && box.kind !== 'barricade') continue;
        const bx = (box.minX + box.maxX) / 2;
        const bz = (box.minZ + box.maxZ) / 2;
        const lat = (bx - anchor.x) * basis.rightX + (bz - anchor.z) * basis.rightZ;
        if (lat < span.minOffset - 0.5 || lat > span.maxOffset + 0.5) continue;
        const clampedLat = Math.max(span.minOffset, Math.min(span.maxOffset, lat));
        const ax = anchor.x + basis.rightX * clampedLat;
        const az = anchor.z + basis.rightZ * clampedLat;
        const ay = Math.max(anchor.bottomY + 0.2, Math.min(anchor.topY - 0.2, box.minY - 0.2));
        const aligned = findAlignedRappelWindow(ax, ay, az, anchor, map.boxes, new Set(), map.ramps);
        if (aligned) {
          alignedCount++;
          break;
        }
      }
    }
    assert.ok(
      alignedCount >= 1,
      `${map.id} must have >= 1 exterior rappel anchor aligned with a breachable exterior window`
    );

    // Verify all sitePair defender spawns are unobstructed
    for (const pair of map.sitePairs) {
      for (const sp of pair.defenderSpawns) {
        const res = resolveHorizontalCollision(sp.x, sp.y, sp.z, PLAYER_RADIUS, map.boxes);
        const drift = Math.hypot(res.x - sp.x, res.z - sp.z);
        assert.ok(
          drift < 0.05,
          `${map.id}:${pair.id}:${sp.id} defender spawn overlaps geometry (drift=${drift.toFixed(3)})`
        );
      }
    }
  }

  // Verify Labyrinth 90° corner wrap continuity stays strictly <= 0.65m per 50ms tick
  const lab = MAP_DEFINITIONS.labyrinth;
  const wrapAnchor = lab.rappels.find((r) => r.id === 'lab-rap-w')!;
  const wb = getRappelWallBasis(wrapAnchor);
  const span = getRappelFacadeSpan(wrapAnchor, lab.buildingBounds);
  const ex = wrapAnchor.x + wb.rightX * span.minOffset;
  const ez = wrapAnchor.z + wb.rightZ * span.minOffset;
  const wrapTarget = findCornerWrapTarget(ex, ez, wrapAnchor, -1, lab.rappels, lab.buildingBounds);
  assert.ok(wrapTarget, 'labyrinth lab-rap-w should wrap cleanly around NW corner to lab-rap-nc');
  const tr = {
    kind: 'corner_wrap' as const,
    startedAt: 1000,
    durationMs: RAPPEL_CORNER_WRAP_MS,
    startX: ex,
    startY: 2.0,
    startZ: ez,
    ctrlX: wrapTarget.cornerX,
    ctrlY: 2.0,
    ctrlZ: wrapTarget.cornerZ,
    endX: wrapTarget.endX,
    endY: 2.0,
    endZ: wrapTarget.endZ,
    startYaw: wb.wallFacingYaw,
    endYaw: wrapTarget.endYaw,
    anchorId: wrapAnchor.id,
    targetAnchorId: wrapTarget.targetAnchor.id,
    rollDir: 1 as const,
  };
  let prev = sampleRappelTransition(tr, 1000);
  let maxDxz = 0;
  for (let t = 1050; t <= 1000 + RAPPEL_CORNER_WRAP_MS; t += 50) {
    const cur = sampleRappelTransition(tr, t);
    const dxz = Math.hypot(cur.x - prev.x, cur.z - prev.z);
    if (dxz > maxDxz) maxDxz = dxz;
    prev = cur;
  }
  assert.ok(maxDxz <= 0.65, `Expected labyrinth corner wrap maxDxz <= 0.65, got ${maxDxz.toFixed(3)}`);
});
