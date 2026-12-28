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

test('computeViewmodelTransform choreographs 4-stage reload, sprint cant, gadget throw, and weapon profiles', () => {
  const base = {
    walkDist: 0,
    recoil: 0,
    reloadProgress: 0,
    swapProgress: 1,
    lookSwayX: 0,
    lookSwayY: 0,
    landingDip: 0,
    timeSec: 0,
  };

  const idle = computeViewmodelTransform(base);
  const sprint = computeViewmodelTransform({
    ...base,
    walkDist: 1.8,
    sprintFactor: 1,
    moveSpeedFactor: 1,
  });
  assert.ok(sprint.rotY > idle.rotY + 0.15, 'Sprint should cant weapon inward across chest');
  assert.ok(sprint.y < idle.y, 'Sprint should lower weapon posture');

  const magDrop = computeViewmodelTransform({
    ...base,
    reloadProgress: 1,
    reloadPhase: 0.42,
  });
  const magSlam = computeViewmodelTransform({
    ...base,
    reloadProgress: 1,
    reloadPhase: 0.74,
  });
  assert.ok(magDrop.magOffsetY < -0.05, 'Mid-reload should eject energy cell downward');
  assert.ok(magDrop.ventGlow > idle.ventGlow, 'Mid-reload should glow heat vents');
  assert.ok(magDrop.boltOffsetZ > 0.02, 'Mid-reload should hold reciprocating bolt open');
  assert.ok(magSlam.magOffsetY > magDrop.magOffsetY, 'Reload stage 3 should slam cell upward');

  const scatterKick = computeViewmodelTransform({ ...base, recoil: 0.18, weapon: 'scatter' });
  const pulseKick = computeViewmodelTransform({ ...base, recoil: 0.18, weapon: 'pulse' });
  assert.ok(scatterKick.rotX > pulseKick.rotX, 'Scattergun should have heavier muzzle climb than pulse');
  assert.ok(scatterKick.boltOffsetZ > 0.02, 'Firing should reciprocate bolt slide');

  const gadgetDip = computeViewmodelTransform({ ...base, gadgetKick: 0.8 });
  assert.ok(gadgetDip.y < idle.y - 0.05, 'Gadget deployment should dip weapon');

  const rappelPose = computeViewmodelTransform({ ...base, walkDist: 1.5, rappelFactor: 1 });
  assert.ok(rappelPose.rotZ > idle.rotZ + 0.15, 'Rappelling should cant weapon onto sling');
});

test('computeCombatantPose articulates knees, arms, hit flinch, weapon recoil, and rappel climbing', () => {
  const stride = computeCombatantPose({
    stridePhase: Math.PI * 0.75,
    horizontalSpeed: 6.5,
    verticalVelocity: 0,
    spawnElapsedSec: 1,
    koElapsedSec: 0,
    isDead: false,
    timeSec: 1.2,
  });
  assert.ok(
    stride.kneeLRotX > 0.35 || stride.kneeRRotX > 0.35,
    'Active stride should flex trailing knee realistically'
  );
  assert.ok(Math.abs(stride.legLRotX - stride.legRRotX) > 0.4, 'Legs should counter-swing');

  const crouch = computeCombatantPose({
    stridePhase: 0,
    horizontalSpeed: 0,
    verticalVelocity: 0,
    spawnElapsedSec: 1,
    koElapsedSec: 0,
    isDead: false,
    crouching: true,
    crouchBlend: 1,
  });
  assert.ok(crouch.pelvisDropY < -0.15, 'Crouching should lower pelvis drop');
  assert.ok(crouch.kneeLRotX > 0.5 && crouch.kneeRRotX > 0.5, 'Crouching should bend both knees');

  const flinching = computeCombatantPose({
    stridePhase: 0,
    horizontalSpeed: 0,
    verticalVelocity: 0,
    spawnElapsedSec: 1,
    koElapsedSec: 0,
    isDead: false,
    hitFlinch: 0.9,
    recoilKick: 0.8,
  });
  assert.ok(flinching.torsoLean > 0.1, 'Hit flinch should stagger torso backward');
  assert.ok(flinching.weaponRecoilZ > 0.08, 'Remote firing should kick weapon backward');

  const rappelling = computeCombatantPose({
    stridePhase: 1.1,
    horizontalSpeed: 0,
    verticalVelocity: 2.5,
    spawnElapsedSec: 1,
    koElapsedSec: 0,
    isDead: false,
    rappelling: true,
    timeSec: 0,
  });
  assert.ok(rappelling.armLRotX > 0.5, 'Rappelling should reach left arm up to rope');
  assert.ok(rappelling.kneeLRotX > 0.4, 'Rappelling should brace knees against wall');
});

test('computeViewmodelTransform centers weapon onto optic during ADS, dampens bob, and preserves lean cant', () => {
  const base = {
    walkDist: 0,
    recoil: 0,
    reloadProgress: 0,
    swapProgress: 1,
    lookSwayX: 0,
    lookSwayY: 0,
    landingDip: 0,
    timeSec: 0,
  };
  const hip = computeViewmodelTransform({ ...base, weapon: 'pulse', adsFactor: 0 });
  const ads = computeViewmodelTransform({ ...base, weapon: 'pulse', adsFactor: 1 });

  assert.ok(Math.abs(ads.x) < 0.02, `ADS should center optic along X=0 (got ${ads.x})`);
  assert.ok(ads.y > hip.y + 0.05, 'ADS should raise optic toward eye sightline');
  assert.ok(ads.z > hip.z + 0.05, 'ADS should bring optic closer to eye');

  // Walking bob should be heavily damped while ADS
  const walkHip = computeViewmodelTransform({ ...base, walkDist: 1.3, moveSpeedFactor: 1, adsFactor: 0 });
  const walkAds = computeViewmodelTransform({ ...base, walkDist: 1.3, moveSpeedFactor: 1, adsFactor: 1 });
  assert.ok(
    Math.abs(walkAds.y - ads.y) < Math.abs(walkHip.y - hip.y) * 0.4,
    'ADS should dampen vertical walk bob'
  );

  // Q/E lean while ADS should cant rifle around the optic center so sight ring stays at (0, 0)
  const adsLeanLeft = computeViewmodelTransform({ ...base, weapon: 'pulse', adsFactor: 1, lean: -1 });
  assert.ok(adsLeanLeft.rotZ > ads.rotZ + 0.15, 'ADS left lean should cant optic');
  const opticWorldX = adsLeanLeft.x - 0.122 * Math.sin(adsLeanLeft.rotZ);
  const opticWorldY = adsLeanLeft.y + 0.122 * Math.cos(adsLeanLeft.rotZ);
  assert.ok(Math.abs(opticWorldX) < 0.005, `ADS lean optic X should stay centered (got ${opticWorldX})`);
  assert.ok(Math.abs(opticWorldY) < 0.005, `ADS lean optic Y should stay centered (got ${opticWorldY})`);

  // Reloading should drop weapon out of ADS
  const adsReload = computeViewmodelTransform({ ...base, adsFactor: 1, reloadProgress: 1 });
  assert.ok(adsReload.x > 0.2, 'Reload should pull weapon back out of ADS sightline');
});
