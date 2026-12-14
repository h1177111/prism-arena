import test from 'node:test';
import assert from 'node:assert/strict';
import { computeHitFeedback, sampleCameraShake } from './hitFeedback.ts';

test('computeHitFeedback classifies hit kinds and scales intensity/trauma properly', () => {
  const shieldHit = computeHitFeedback({
    damage: 18,
    lethal: false,
    remainingShield: 32,
    shieldBroken: false,
    streak: 1,
  });
  assert.equal(shieldHit.kind, 'shield');
  assert.ok(shieldHit.traumaImpulse > 0.14 && shieldHit.traumaImpulse < 0.3);

  const shieldBreak = computeHitFeedback({
    damage: 18,
    lethal: false,
    remainingShield: 0,
    shieldBroken: true,
    streak: 2,
  });
  assert.equal(shieldBreak.kind, 'shield-break');
  assert.ok(shieldBreak.traumaImpulse > shieldHit.traumaImpulse);

  const lethalHit = computeHitFeedback({
    damage: 56,
    lethal: true,
    remainingShield: 0,
    shieldBroken: false,
    streak: 3,
  });
  assert.equal(lethalHit.kind, 'lethal');
  assert.ok(lethalHit.intensity >= 0.92);
  assert.ok(lethalHit.traumaImpulse > shieldBreak.traumaImpulse);
});

test('sampleCameraShake returns zero at zero trauma and bounded multi-axis offsets when active', () => {
  const idle = sampleCameraShake(0, 1.5, 0);
  assert.deepEqual(idle, {
    pitchOffset: 0,
    yawOffset: 0,
    rollOffset: 0,
    hudX: 0,
    hudY: 0,
    hudRotDeg: 0,
  });

  const active = sampleCameraShake(0.8, 2.34, 1.7);
  assert.ok(Math.abs(active.pitchOffset) <= 0.026);
  assert.ok(Math.abs(active.yawOffset) <= 0.024);
  assert.ok(Math.abs(active.rollOffset) <= 0.032);
  assert.ok(Math.abs(active.hudX) <= 10.5);
  assert.ok(Math.abs(active.hudY) <= 9.5);
  assert.ok(Math.abs(active.hudRotDeg) <= 4.5);
  assert.ok(
    active.pitchOffset !== 0 || active.yawOffset !== 0 || active.rollOffset !== 0,
    'Active trauma should produce non-zero shake'
  );
});
