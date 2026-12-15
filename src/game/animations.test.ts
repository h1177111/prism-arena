import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCombatantPose, computeViewmodelTransform } from './animations.ts';

test('computeViewmodelTransform applies swap dip, reload tilt, and recoil kick cleanly', () => {
  const idle = computeViewmodelTransform({
    walkDist: 0,
    recoil: 0,
    reloadProgress: 0,
    swapProgress: 1,
    lookSwayX: 0,
    lookSwayY: 0,
    landingDip: 0,
  });
  assert.equal(idle.z, -0.45);
  assert.equal(idle.rotX, 0);

  const firing = computeViewmodelTransform({
    walkDist: 0,
    recoil: 0.14,
    reloadProgress: 0,
    swapProgress: 1,
    lookSwayX: 0,
    lookSwayY: 0,
    landingDip: 0,
  });
  assert.ok(firing.z > idle.z, 'Recoil should push viewmodel backward');
  assert.ok(firing.rotX > idle.rotX, 'Recoil should pitch muzzle upward');
  assert.ok(firing.coreIntensity > idle.coreIntensity, 'Firing should flare blaster core');

  const venting = computeViewmodelTransform({
    walkDist: 0,
    recoil: 0,
    reloadProgress: 1,
    swapProgress: 1,
    lookSwayX: 0,
    lookSwayY: 0,
    landingDip: 0,
  });
  assert.ok(venting.y < idle.y, 'Venting should dip blaster');
  assert.ok(venting.coreIntensity < idle.coreIntensity, 'Venting should dim core');
});

test('computeCombatantPose animates stride, spawn pop-in, and eased KO topple', () => {
  const moving = computeCombatantPose({
    stridePhase: Math.PI / 2,
    horizontalSpeed: 7.5,
    verticalVelocity: 0,
    spawnElapsedSec: 1,
    koElapsedSec: 0,
    isDead: false,
  });
  assert.ok(Math.abs(moving.legSwing) > 0.5);
  assert.ok(moving.bobY > 0.04);
  assert.ok(moving.torsoLean < 0);

  const koMid = computeCombatantPose({
    stridePhase: 0,
    horizontalSpeed: 0,
    verticalVelocity: 0,
    spawnElapsedSec: 1,
    koElapsedSec: 0.19,
    isDead: true,
  });
  assert.equal(koMid.visible, true);
  assert.ok(koMid.koPitch > 0 && koMid.koPitch < Math.PI / 2);

  const koDone = computeCombatantPose({
    stridePhase: 0,
    horizontalSpeed: 0,
    verticalVelocity: 0,
    spawnElapsedSec: 1,
    koElapsedSec: 0.5,
    isDead: true,
  });
  assert.equal(koDone.visible, false);
});

test('computeViewmodelTransform and computeCombatantPose react cleanly to Q/E lean', () => {
  const vmCenter = computeViewmodelTransform({
    walkDist: 0,
    recoil: 0,
    reloadProgress: 0,
    swapProgress: 1,
    lookSwayX: 0,
    lookSwayY: 0,
    landingDip: 0,
    lean: 0,
  });
  const vmLeft = computeViewmodelTransform({
    walkDist: 0,
    recoil: 0,
    reloadProgress: 0,
    swapProgress: 1,
    lookSwayX: 0,
    lookSwayY: 0,
    landingDip: 0,
    lean: -1,
  });
  const vmRight = computeViewmodelTransform({
    walkDist: 0,
    recoil: 0,
    reloadProgress: 0,
    swapProgress: 1,
    lookSwayX: 0,
    lookSwayY: 0,
    landingDip: 0,
    lean: 1,
  });
  assert.ok(vmLeft.rotZ > vmCenter.rotZ && vmLeft.x < vmCenter.x);
  assert.ok(vmRight.rotZ < vmCenter.rotZ && vmRight.x > vmCenter.x);

  const poseLeft = computeCombatantPose({
    stridePhase: 0,
    horizontalSpeed: 0,
    verticalVelocity: 0,
    spawnElapsedSec: 1,
    koElapsedSec: 0,
    isDead: false,
    lean: -1,
  });
  const poseRight = computeCombatantPose({
    stridePhase: 0,
    horizontalSpeed: 0,
    verticalVelocity: 0,
    spawnElapsedSec: 1,
    koElapsedSec: 0,
    isDead: false,
    lean: 1,
  });
  assert.ok(poseLeft.torsoRoll > 0.25 && poseLeft.torsoOffsetX < -0.15);
  assert.ok(poseRight.torsoRoll < -0.25 && poseRight.torsoOffsetX > 0.15);
});

test('computeCombatantPose and computeViewmodelTransform support crouch and prone stances cleanly', () => {
  const standPose = computeCombatantPose({
    stridePhase: 0,
    horizontalSpeed: 0,
    verticalVelocity: 0,
    spawnElapsedSec: 1,
    koElapsedSec: 0,
    isDead: false,
  });
  const crouchPose = computeCombatantPose({
    stridePhase: 0,
    horizontalSpeed: 0,
    verticalVelocity: 0,
    spawnElapsedSec: 1,
    koElapsedSec: 0,
    isDead: false,
    crouching: true,
  });
  const pronePose = computeCombatantPose({
    stridePhase: 0,
    horizontalSpeed: 0,
    verticalVelocity: 0,
    spawnElapsedSec: 1,
    koElapsedSec: 0,
    isDead: false,
    crouching: true,
    prone: true,
  });

  assert.ok(crouchPose.scaleY < standPose.scaleY * 0.8);
  assert.ok(pronePose.bodyPitch > 1.2 && pronePose.bodyOffsetY > 0.2);

  const vmStand = computeViewmodelTransform({
    walkDist: 1,
    recoil: 0,
    reloadProgress: 0,
    swapProgress: 1,
    lookSwayX: 0,
    lookSwayY: 0,
    landingDip: 0,
  });
  const vmProne = computeViewmodelTransform({
    walkDist: 1,
    recoil: 0,
    reloadProgress: 0,
    swapProgress: 1,
    lookSwayX: 0,
    lookSwayY: 0,
    landingDip: 0,
    prone: true,
  });
  assert.ok(vmProne.rotZ > vmStand.rotZ && vmProne.y !== vmStand.y);
});

