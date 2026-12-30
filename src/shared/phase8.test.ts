import assert from 'node:assert/strict';
import test from 'node:test';
import { MAP_DEFINITIONS, MAP_LIST } from './maps.ts';
import { findCornerWrapTarget } from './rappel.ts';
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
