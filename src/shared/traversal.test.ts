import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TACTICAL_JUMP_VELOCITY,
  CLASSIC_JUMP_VELOCITY,
  detectTraversalCandidate,
  sampleTraversalPose,
} from './traversal.ts';
import { findVisibleCameraTargets, getMapSecurityCameras } from './siegeCameras.ts';
import { getMapDefinition, type ArenaBox, type ArenaBoxKind } from './maps.ts';
import type { PlayerState } from './types.ts';

function makeBox(spec: {
  id: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  kind?: ArenaBoxKind;
  maxHp?: number;
}): ArenaBox {
  return {
    id: spec.id,
    minX: spec.x - spec.w / 2,
    maxX: spec.x + spec.w / 2,
    minY: spec.y - spec.h / 2,
    maxY: spec.y + spec.h / 2,
    minZ: spec.z - spec.d / 2,
    maxZ: spec.z + spec.d / 2,
    kind: spec.kind ?? 'cover',
    maxHp: spec.maxHp,
  };
}

function makeDummyPlayer(partial: Partial<PlayerState>): PlayerState {
  return {
    id: 'p1',
    name: 'Hostile',
    team: 'crimson',
    isBot: true,
    archetype: 'striker',
    operatorId: 'visor',
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    vx: 0,
    vz: 0,
    crouching: false,
    prone: false,
    lean: 0,
    rappelling: false,
    rappelAnchorId: null,
    selectedSpawnId: null,
    hp: 100,
    maxHp: 100,
    shield: 0,
    maxShield: 0,
    weapon: 'pulse',
    energy: 26,
    reloadingUntil: 0,
    invulnUntil: 0,
    deadUntil: 0,
    eliminated: false,
    kills: 0,
    deaths: 0,
    score: 0,
    overchargeUntil: 0,
    windupUntil: 0,
    gadgetCharges: 2,
    maxGadgetCharges: 2,
    gadgetCooldownUntil: 0,
    breachCharges: 2,
    maxBreachCharges: 2,
    breachCooldownUntil: 0,
    shieldActiveUntil: 0,
    shieldDurability: 0,
    cloakUntil: 0,
    revealedUntil: 0,
    jammedUntil: 0,
    slowedUntil: 0,
    vestArmor: false,
    resilienceUntil: 0,
    reinforcements: 2,
    downed: false,
    downedUntil: 0,
    ...partial,
  };
}

test('grounded tactical jump is lower than classic jump', () => {
  assert.ok(TACTICAL_JUMP_VELOCITY < CLASSIC_JUMP_VELOCITY);
  assert.ok(TACTICAL_JUMP_VELOCITY >= 5.5 && TACTICAL_JUMP_VELOCITY <= 6.8);
});

test('detectTraversalCandidate detects cover vault over waist-high cover and lands on far side', () => {
  const cover = makeBox({ id: 'cov1', x: 0, y: 0.55, z: -2.0, w: 2.8, h: 1.1, d: 0.85, kind: 'cover' });
  // Player stands at (0, 0, -0.7) facing -Z (yaw = 0)
  const cand = detectTraversalCandidate(0, 0, -0.7, 0, [cover], new Set(), [], true);
  assert.ok(cand, 'expected vault candidate over waist-high cover');
  assert.equal(cand.action, 'vault');
  assert.equal(cand.boxId, 'cov1');
  assert.ok(cand.endZ < -2.4, `expected landing on far side of cover, got endZ=${cand.endZ}`);
  assert.ok(cand.apexY > 1.1, `expected apex above cover top, got apexY=${cand.apexY}`);
});

test('detectTraversalCandidate detects broken window vault and rejects intact glass window', () => {
  const win = makeBox({
    id: 'win1',
    x: 0,
    y: 1.6,
    z: -2.0,
    w: 2.2,
    h: 1.4,
    d: 0.35,
    kind: 'glass',
    maxHp: 50,
  });

  // Intact window cannot be vaulted
  const intactCand = detectTraversalCandidate(0, 0, -0.8, 0, [win], new Set(), [], true);
  assert.equal(intactCand, null);

  // Shattered window becomes vaultable
  const brokenCand = detectTraversalCandidate(0, 0, -0.8, 0, [win], new Set(['win1']), [], true);
  assert.ok(brokenCand, 'expected broken window vault candidate');
  assert.equal(brokenCand.action, 'window_vault');
  assert.ok(brokenCand.endZ < -2.2);
});

test('detectTraversalCandidate detects ledge mantle onto tall platform and rejects unreachable walls', () => {
  const ledge = makeBox({ id: 'plat1', x: 0, y: 0.95, z: -2.8, w: 4.0, h: 1.9, d: 3.4, kind: 'platform' });
  const cand = detectTraversalCandidate(0, 0, -0.4, 0, [ledge], new Set(), [], true);
  assert.ok(cand, 'expected mantle candidate onto 1.9m platform');
  assert.equal(cand.action, 'mantle');
  assert.ok(Math.abs(cand.endY - 1.9) < 0.01);

  // 3.4m wall is too tall to mantle
  const tallWall = makeBox({ id: 'wall_tall', x: 0, y: 1.7, z: -2.8, w: 4.0, h: 3.4, d: 3.4, kind: 'wall' });
  const rejected = detectTraversalCandidate(0, 0, -0.4, 0, [tallWall], new Set(), [], true);
  assert.equal(rejected, null);
});

test('sampleTraversalPose produces continuous endpoints and camera feel', () => {
  const cover = makeBox({ id: 'cov2', x: 0, y: 0.55, z: -2.0, w: 2.4, h: 1.1, d: 0.8, kind: 'cover' });
  const cand = detectTraversalCandidate(0, 0, -0.7, 0, [cover], new Set(), [], true)!;
  const startPose = sampleTraversalPose(cand, 0);
  const midPose = sampleTraversalPose(cand, 0.45);
  const endPose = sampleTraversalPose(cand, 1);

  assert.ok(Math.abs(startPose.z - cand.startZ) < 0.001);
  assert.ok(Math.abs(endPose.z - cand.endZ) < 0.001);
  assert.ok(midPose.y > startPose.y + 0.8);
  assert.ok(midPose.weaponTuck > 0.5);
  assert.ok(Math.abs(endPose.weaponTuck) < 0.001);
});

test('security cameras exist for every map and line-of-sight scanner respects walls', () => {
  for (const mapId of ['annex', 'foundry', 'estate', 'labyrinth', 'harbor', 'observatory'] as const) {
    const cams = getMapSecurityCameras(mapId);
    assert.equal(cams.length, 4, `expected 4 CCTV feeds on ${mapId}`);
    const mapDef = getMapDefinition(mapId);
    assert.ok(mapDef);
    for (const c of cams) {
      const clipped = mapDef.boxes.filter(
        (b) =>
          c.x >= b.minX - 0.35 &&
          c.x <= b.maxX + 0.35 &&
          c.y >= b.minY - 0.35 &&
          c.y <= b.maxY + 0.35 &&
          c.z >= b.minZ - 0.35 &&
          c.z <= b.maxZ + 0.35
      );
      assert.equal(
        clipped.length,
        0,
        `${c.id} on ${mapId} clips into: ${clipped.map((b) => b.id).join(', ')}`
      );
    }
  }

  const wall = makeBox({ id: 'w_block', x: 0, y: 1.5, z: -4, w: 4, h: 3, d: 0.5, kind: 'wall' });
  const enemyVisible = makeDummyPlayer({ id: 'e_vis', team: 'crimson', x: 0, y: 0, z: -2.5 });
  const enemyBlocked = makeDummyPlayer({ id: 'e_blk', team: 'crimson', x: 0, y: 0, z: -6.5 });
  const ally = makeDummyPlayer({ id: 'a1', team: 'cobalt', x: 0, y: 0, z: -2.2 });

  const spotted = findVisibleCameraTargets(
    0,
    2.2,
    0,
    0,
    -0.25,
    'cobalt',
    [enemyVisible, enemyBlocked, ally],
    [wall],
    new Set(),
    1000
  );

  assert.deepEqual(
    spotted.map((p) => p.id),
    ['e_vis']
  );
});
