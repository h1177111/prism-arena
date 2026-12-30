import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP_LIST, getMapDefinition } from '../shared/maps.ts';
import {
  MAP_THEMES,
  formatCompassHeading,
  isExteriorWindowBox,
  isSiegeCompoundMap,
  resolveRoomCallout,
} from './siegeAtmosphere.ts';

test('MAP_THEMES defines distinct Siege atmospheres for every map', () => {
  for (const mapDef of MAP_LIST) {
    const theme = MAP_THEMES[mapDef.id];
    assert.ok(theme, `Missing MAP_THEMES entry for ${mapDef.id}`);
    assert.ok(theme.sunIntensity > 1.0);
    assert.ok(theme.fogDensity > 0 && theme.fogDensity < 0.02);
  }
  assert.equal(isSiegeCompoundMap('annex'), true);
  assert.equal(isSiegeCompoundMap('foundry'), true);
  assert.equal(isSiegeCompoundMap('estate'), true);
  assert.equal(isSiegeCompoundMap('labyrinth'), false);
  assert.equal(isSiegeCompoundMap('harbor'), true);
  assert.equal(isSiegeCompoundMap('observatory'), true);
  // Each Siege compound should have a distinct sky tone
  assert.notEqual(MAP_THEMES.annex.skyHex, MAP_THEMES.foundry.skyHex);
  assert.notEqual(MAP_THEMES.annex.skyHex, MAP_THEMES.estate.skyHex);
  assert.notEqual(MAP_THEMES.harbor.skyHex, MAP_THEMES.observatory.skyHex);
});

test('isExteriorWindowBox turns exterior compound windows into wooden X barricades while keeping observation glass clear', () => {
  const annex = getMapDefinition('annex');
  const anxWin = annex.boxes.find((b) => b.id === 'anx-glass-w1')!;
  assert.equal(isExteriorWindowBox('annex', anxWin), true);

  const foundry = getMapDefinition('foundry');
  const fndObs = foundry.boxes.find((b) => b.id === 'fnd-glass-2f-obs')!;
  const fndExt = foundry.boxes.find((b) => b.id === 'fnd-glass-n')!;
  assert.equal(isExteriorWindowBox('foundry', fndObs), false);
  assert.equal(isExteriorWindowBox('foundry', fndExt), true);

  const lab = getMapDefinition('labyrinth');
  const labGlass = lab.boxes.find((b) => b.kind === 'glass')!;
  assert.equal(isExteriorWindowBox('labyrinth', labGlass), false);
});

test('formatCompassHeading maps Three.js yaw to accurate 0-359 cardinal bearings', () => {
  assert.deepEqual(formatCompassHeading(0), { cardinal: 'N', degrees: 0 });
  assert.deepEqual(formatCompassHeading(-Math.PI / 2), { cardinal: 'E', degrees: 90 });
  assert.deepEqual(formatCompassHeading(Math.PI), { cardinal: 'S', degrees: 180 });
  assert.deepEqual(formatCompassHeading(Math.PI / 2), { cardinal: 'W', degrees: 270 });
  assert.deepEqual(formatCompassHeading(-Math.PI / 4), { cardinal: 'NE', degrees: 45 });
});

test('resolveRoomCallout distinguishes EXT, 1F, and 2F callouts across Siege compounds', () => {
  const annex = getMapDefinition('annex');
  assert.deepEqual(resolveRoomCallout(annex, -34, 0, 0), { floor: 'EXT', room: 'WEST COURTYARD' });
  assert.deepEqual(resolveRoomCallout(annex, 0, 0, -12), { floor: '1F', room: 'ARCHIVE (A)' });
  assert.deepEqual(resolveRoomCallout(annex, -14, 0, 12.5), { floor: '1F', room: 'RED STAIRS' });
  assert.deepEqual(resolveRoomCallout(annex, 14, 0, 12.5), { floor: '1F', room: 'YELLOW STAIRS' });
  assert.deepEqual(resolveRoomCallout(annex, 0, 3.8, -1), { floor: '2F', room: 'EXECUTIVE (B)' });

  const foundry = getMapDefinition('foundry');
  assert.deepEqual(resolveRoomCallout(foundry, 0, 0, 0), { floor: '1F', room: 'TURBINE CORE (A)' });
  assert.deepEqual(resolveRoomCallout(foundry, 0, 3.8, -11), { floor: '2F', room: 'OVERLOOK (B)' });

  const estate = getMapDefinition('estate');
  assert.deepEqual(resolveRoomCallout(estate, -11, 0, -2), { floor: '1F', room: 'PARLOR (A)' });
  assert.deepEqual(resolveRoomCallout(estate, 8, 3.8, -6), { floor: '2F', room: 'GALLERY (B)' });

  const harbor = getMapDefinition('harbor');
  assert.deepEqual(resolveRoomCallout(harbor, -9, 0, -9), { floor: '1F', room: 'CARGO VAULT (A)' });
  assert.deepEqual(resolveRoomCallout(harbor, 0, 3.8, -9), { floor: '2F', room: 'TELEMETRY BRIDGE' });
  assert.deepEqual(resolveRoomCallout(harbor, -34, 0, 0), { floor: 'EXT', room: 'WEST PIER' });

  const observatory = getMapDefinition('observatory');
  assert.deepEqual(resolveRoomCallout(observatory, 0, 0, -10), { floor: '1F', room: 'CRYO LAB (A)' });
  assert.deepEqual(resolveRoomCallout(observatory, 0, 3.8, -8), { floor: '2F', room: 'DOME DECK' });
  assert.deepEqual(resolveRoomCallout(observatory, -33, 0, 0), { floor: 'EXT', room: 'WEST RIDGE' });
});
