import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARENA_HALF_SIZE,
  COBALT_SPAWNS,
  CRIMSON_SPAWNS,
  computeDamageBreakdown,
  groundHeightAt,
  hasLineOfSight,
  rayIntersectsPlayerHitbox,
  raycastArenaWalls,
  resolveHorizontalCollision,
  yawToForward,
} from './arena.ts';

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
