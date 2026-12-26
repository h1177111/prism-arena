import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARENA_HALF_SIZE,
  BASE_MOVE_SPEED,
  COBALT_SPAWNS,
  CRIMSON_SPAWNS,
  PLAYER_CROUCH_EYE_HEIGHT,
  PLAYER_CROUCH_HEIGHT,
  PLAYER_EYE_HEIGHT,
  PLAYER_HEIGHT,
  PLAYER_PRONE_EYE_HEIGHT,
  PLAYER_PRONE_HEIGHT,
  PLAYER_RADIUS,
  PRONE_SPEED_MULTIPLIER,
  computeDamageBreakdown,
  computeLeanCameraOffset,
  computeLeaningHitboxCenter,
  findOpenSteeringDirection,
  getEyeHeightForStance,
  getHitboxHeightForStance,
  getMapNavStep,
  groundHeightAt,
  hasLineOfSight,
  hasWalkableClearance,
  rayIntersectsPlayerHitbox,
  raycastArenaWalls,
  resolveHorizontalCollision,
  yawToForward,
} from './arena.ts';
import { MAP_DEFINITIONS, MAP_LIST } from './maps.ts';

test('spawns are unobstructed and face toward the arena center', () => {
  for (const s of COBALT_SPAWNS) {
    const resolved = resolveHorizontalCollision(s.x, s.y, s.z);
    assert.ok(Math.hypot(resolved.x - s.x, resolved.z - s.z) < 0.01, 'Cobalt spawn overlaps wall');
    const fwd = yawToForward(s.yaw);
    assert.ok(fwd.x > 0.7, 'Cobalt spawn should face East (+X) toward arena center');
    const wallDist = raycastArenaWalls(s.x, 1.6, s.z, fwd.x, 0, fwd.z, 20);
    assert.ok(wallDist > 8, 'Cobalt spawn should not face a nearby wall');
  }

  for (const s of CRIMSON_SPAWNS) {
    const resolved = resolveHorizontalCollision(s.x, s.y, s.z);
    assert.ok(Math.hypot(resolved.x - s.x, resolved.z - s.z) < 0.01, 'Crimson spawn overlaps wall');
    const fwd = yawToForward(s.yaw);
    assert.ok(fwd.x < -0.7, 'Crimson spawn should face West (-X) toward arena center');
    const wallDist = raycastArenaWalls(s.x, 1.6, s.z, fwd.x, 0, fwd.z, 20);
    assert.ok(wallDist > 8, 'Crimson spawn should not face a nearby wall');
  }
});

test('horizontal collision keeps players inside arena bounds and outside pillars', () => {
  const clamped = resolveHorizontalCollision(100, 0, -100);
  assert.ok(clamped.x <= ARENA_HALF_SIZE);
  assert.ok(clamped.z >= -ARENA_HALF_SIZE);

  // Pillar NW is x: [-14.5, -11.5], z: [-14.5, -11.5]
  const pushed = resolveHorizontalCollision(-13, 0, -13);
  const insidePillar =
    pushed.x > -14.5 && pushed.x < -11.5 && pushed.z > -14.5 && pushed.z < -11.5;
  assert.equal(insidePillar, false);
});

test('groundHeightAt smoothly climbs central ramp and platform', () => {
  assert.equal(groundHeightAt(-11, 0, 0), 0);
  const midRamp = groundHeightAt(-8.25, 0, 0.35);
  assert.ok(midRamp > 0.3 && midRamp < 0.4, `Expected ~0.35 on ramp, got ${midRamp}`);
  assert.equal(groundHeightAt(-4, 0, 0.7), 0.7);
});

test('wall occlusion blocks shots behind cover pillars while open lanes hit targets', () => {
  // Shooter at (-18, 1.5, -13) shooting East (+X) through NW pillar (-14.5..-11.5) toward (-8, 0, -13)
  const wallDist = raycastArenaWalls(-18, 1.5, -13, 1, 0, 0, 50);
  assert.ok(wallDist < 4, `Expected wall hit at ~3.5m, got ${wallDist}`);
  assert.equal(hasLineOfSight(-18, 1.5, -13, -8, 1.5, -13), false);

  // Open lane at z = 0 from x = -18 to x = -5
  assert.equal(hasLineOfSight(-18, 1.5, 0, -5, 1.5, 0), true);
  const playerHit = rayIntersectsPlayerHitbox(-18, 1.5, 0, 1, 0, 0, -5, 0, 0, 50);
  assert.ok(playerHit !== null && playerHit > 12 && playerHit < 13);
});

test('shield absorbs damage before health and triggers lethal at 0 hp', () => {
  const partial = computeDamageBreakdown(50, 100, 30);
  assert.deepEqual(partial, { shield: 20, hp: 100, lethal: false });

  const overflow = computeDamageBreakdown(20, 100, 56);
  assert.deepEqual(overflow, { shield: 0, hp: 64, lethal: false });

  const kill = computeDamageBreakdown(10, 40, 56);
  assert.deepEqual(kill, { shield: 0, hp: 0, lethal: true });
});

test('all 4 Siege maps have valid unobstructed spawns and Labyrinth blocks cross-map spawn LOS', () => {
  assert.equal(MAP_LIST.length, 4);
  for (const map of MAP_LIST) {
    assert.ok(map.cobaltSpawns.length >= 3, `${map.id} needs >=3 cobalt spawns`);
    assert.ok(map.crimsonSpawns.length >= 3, `${map.id} needs >=3 crimson spawns`);
    for (const s of [...map.cobaltSpawns, ...map.crimsonSpawns]) {
      assert.ok(Math.abs(s.x) < ARENA_HALF_SIZE - PLAYER_RADIUS, `${map.id}:${s.id} x out of bounds`);
      assert.ok(Math.abs(s.z) < ARENA_HALF_SIZE - PLAYER_RADIUS, `${map.id}:${s.id} z out of bounds`);
      const resolved = resolveHorizontalCollision(s.x, s.y, s.z, PLAYER_RADIUS, map.boxes);
      const drift = Math.hypot(resolved.x - s.x, resolved.z - s.z);
      assert.ok(drift < 0.05, `${map.id}:${s.id} overlaps geometry (drift=${drift.toFixed(3)})`);
    }
  }

  const lab = MAP_DEFINITIONS.labyrinth;
  assert.equal(hasLineOfSight(-34, 1.5, 0, 34, 1.5, 0, lab.boxes), false);
});

test('brokenIds opens horizontal collision and line of sight through soft walls and glass, with deliberate pacing', () => {
  assert.ok(BASE_MOVE_SPEED <= 5.5);
  const annex = MAP_DEFINITIONS.annex;

  // Soft wall anx-soft-w1 is at x: [-20, -19.2], z: [-10, -6]
  assert.equal(hasLineOfSight(-23, 1.5, -8, -16, 1.5, -8, annex.boxes), false);
  const blockedMove = resolveHorizontalCollision(-19.6, 0, -8, PLAYER_RADIUS, annex.boxes);
  assert.ok(Math.abs(blockedMove.x - -19.6) > 0.3);

  const broken = new Set<string>(['anx-soft-w1', 'anx-glass-w1']);
  assert.equal(hasLineOfSight(-23, 1.5, -8, -16, 1.5, -8, annex.boxes, broken), true);
  assert.equal(hasLineOfSight(-23, 1.5, 8.5, -16, 1.5, 8.5, annex.boxes, broken), true);

  const openMove = resolveHorizontalCollision(-19.6, 0, -8, PLAYER_RADIUS, annex.boxes, broken);
  assert.ok(Math.abs(openMove.x - -19.6) < 0.01);
});

test('computeLeanCameraOffset shifts laterally by yaw without clipping adjacent walls', () => {
  // Facing North (yaw = 0 -> fwd = -Z, right = +X) in open space
  const center = computeLeanCameraOffset(0, 0, 0, 0, 0, 1.62, []);
  assert.deepEqual(center, { x: 0, y: 0, z: 0 });

  const peekLeft = computeLeanCameraOffset(0, 0, 0, 0, -1, 1.62, []);
  const peekRight = computeLeanCameraOffset(0, 0, 0, 0, 1, 1.62, []);
  assert.ok(peekLeft.x < -0.4 && peekLeft.y < 0);
  assert.ok(peekRight.x > 0.4 && peekRight.y < 0);

  // Standing 0.25m away from an east wall at x = 5 -> peeking right must clamp near 0 so camera never enters wall
  const rightWall = [{ id: 'w-e', minX: 5, maxX: 6, minY: 0, maxY: 3, minZ: -5, maxZ: 5, kind: 'wall' as const }];
  const clampedRight = computeLeanCameraOffset(4.75, 0, 0, 0, 1, 1.62, rightWall);
  assert.ok(clampedRight.x <= 0.02, `Expected right lean near wall to clamp <=0.02, got ${clampedRight.x}`);

  // Hitbox center shifts slightly toward peek direction
  const hbRight = computeLeaningHitboxCenter(0, 0, 0, 1);
  assert.ok(hbRight.x > 0.2);
});

test('stance helpers lower eye height, hitbox height, and movement speed when crouching or prone', () => {
  assert.equal(getEyeHeightForStance(false, false), PLAYER_EYE_HEIGHT);
  assert.equal(getEyeHeightForStance(true, false), PLAYER_CROUCH_EYE_HEIGHT);
  assert.equal(getEyeHeightForStance(false, true), PLAYER_PRONE_EYE_HEIGHT);
  assert.equal(getEyeHeightForStance(true, true), PLAYER_PRONE_EYE_HEIGHT);

  assert.equal(getHitboxHeightForStance(false, false), PLAYER_HEIGHT);
  assert.equal(getHitboxHeightForStance(true, false), PLAYER_CROUCH_HEIGHT);
  assert.equal(getHitboxHeightForStance(false, true), PLAYER_PRONE_HEIGHT);
  assert.ok(PRONE_SPEED_MULTIPLIER > 0 && PRONE_SPEED_MULTIPLIER < 0.5);

  // Standing shot at y = 1.25 hits standing & crouched players, but misses prone player (height 0.58)
  const hitStanding = rayIntersectsPlayerHitbox(-10, 1.25, 0, 1, 0, 0, 0, 0, 0, 20, 0.62, PLAYER_HEIGHT);
  const hitProne = rayIntersectsPlayerHitbox(-10, 1.25, 0, 1, 0, 0, 0, 0, 0, 20, 0.62, PLAYER_PRONE_HEIGHT);
  assert.ok(hitStanding !== null);
  assert.equal(hitProne, null);
});

test('getMapNavStep computes valid multi-floor and obstacle-aware waypoints across all 4 maps', () => {
  for (const map of MAP_LIST) {
    assert.ok(map.navNodes.length >= 10, `${map.id} should have rich nav graph`);
    const spawn = map.cobaltSpawns[0];
    const site = map.objectiveSites[0];
    const step = getMapNavStep(map, spawn.x, spawn.y, spawn.z, site.x, site.y, site.z);
    assert.ok(Number.isFinite(step.x) && Number.isFinite(step.y) && Number.isFinite(step.z));
    // First nav step must be reachable & outside wall interiors
    const resolved = resolveHorizontalCollision(step.x, step.y, step.z, PLAYER_RADIUS, map.boxes);
    assert.ok(Math.hypot(resolved.x - step.x, resolved.z - step.z) < 0.25, `${map.id} nav waypoint clips wall`);
  }
});

test('all 4 maps have zero overlapping floor slabs, zero 1F walls piercing 2F slabs, and zero walls overlapping glass', () => {
  const overlap3D = (a: (typeof MAP_LIST)[0]['boxes'][0], b: (typeof MAP_LIST)[0]['boxes'][0]) => {
    const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
    const oy = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
    const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
    return ox > 0.01 && oy > 0.01 && oz > 0.01;
  };

  for (const map of MAP_LIST) {
    const slabs = map.boxes.filter((b) => b.kind === 'floor_slab' || b.kind === 'platform');
    for (let i = 0; i < slabs.length; i++) {
      for (let j = i + 1; j < slabs.length; j++) {
        assert.equal(
          overlap3D(slabs[i], slabs[j]),
          false,
          `${map.id}: overlapping slabs ${slabs[i].id} and ${slabs[j].id}`
        );
      }
    }

    const walls = map.boxes.filter((b) => b.kind === 'wall');
    const floorSlabs = map.boxes.filter((b) => b.kind === 'floor_slab');
    for (const w of walls) {
      for (const s of floorSlabs) {
        assert.equal(
          overlap3D(w, s),
          false,
          `${map.id}: wall ${w.id} pierces floor_slab ${s.id}`
        );
      }
    }

    const glassPanels = map.boxes.filter((b) => b.kind === 'glass');
    for (const w of walls) {
      for (const g of glassPanels) {
        assert.equal(
          overlap3D(w, g),
          false,
          `${map.id}: wall ${w.id} overlaps glass ${g.id}`
        );
      }
    }
  }
});

test('getMapNavStep avoids picking interior nodes through solid exterior walls and findOpenSteeringDirection routes around walls', () => {
  const annex = MAP_DEFINITIONS.annex;
  // Bot standing directly outside Annex West exterior wall at x = -21.2, z = -12 (solid wall sits at x = -20..-19.2)
  const step = getMapNavStep(annex, -21.2, 0, -12, 0, 0, -12);
  // First step MUST be directly walkable (not behind the solid wall!)
  assert.equal(
    hasWalkableClearance(-21.2, 0, -12, step.x, step.y, step.z, annex.boxes, undefined, 0.3),
    true,
    `Expected wall-reachable waypoint from (-21.2, -12), got (${step.x}, ${step.z})`
  );

  // Steering directly into a wall at x = -20 should steer along the corridor instead of straight into the wall
  const steer = findOpenSteeringDirection(-21.2, 0, -12, 1, 0, annex.boxes);
  assert.ok(Math.abs(steer.z) > 0.4, `Expected open steering to divert laterally along wall, got (${steer.x.toFixed(2)}, ${steer.z.toFixed(2)})`);
});
