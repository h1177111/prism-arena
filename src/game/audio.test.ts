import assert from 'node:assert/strict';
import test from 'node:test';
import { computeAcousticProfile, computeSpatialAudio, soundEngine } from './audio.ts';

test('computeSpatialAudio maps left, right, front, and distant sources accurately', () => {
  // Listener at origin facing -Z (yaw = 0 -> right vector is +X)
  const rightShot = computeSpatialAudio(0, 0, 0, 10, 0, 40);
  assert.ok(rightShot.pan > 0.9, `expected right pan > 0.9, got ${rightShot.pan}`);
  assert.ok(rightShot.distanceGain > 0.5 && rightShot.distanceGain < 0.85);

  const leftShot = computeSpatialAudio(0, 0, 0, -10, 0, 40);
  assert.ok(leftShot.pan < -0.9, `expected left pan < -0.9, got ${leftShot.pan}`);

  const aheadShot = computeSpatialAudio(0, 0, 0, 0, -12, 40);
  assert.ok(Math.abs(aheadShot.pan) < 0.01, `expected centered pan, got ${aheadShot.pan}`);

  // Listener turned 90 degrees left (yaw = +PI/2 -> forward is -X, right is -Z)
  const rotatedRight = computeSpatialAudio(0, 0, Math.PI / 2, 0, -10, 40);
  assert.ok(rotatedRight.pan > 0.9, `expected rotated right pan > 0.9, got ${rotatedRight.pan}`);

  // Out-of-range source returns zero distanceGain
  const farShot = computeSpatialAudio(0, 0, 0, 60, 0, 40);
  assert.equal(farShot.distanceGain, 0);
  assert.equal(farShot.distanceNorm, 1);

  // Co-located source stays centered at full gain
  const selfSound = computeSpatialAudio(5, -3, 0.8, 5, -3, 40);
  assert.equal(selfSound.pan, 0);
  assert.equal(selfSound.distanceGain, 1);
});

test('computeAcousticProfile muffles occluded concrete sources and rolls off distant open air', () => {
  const closeOpen = computeAcousticProfile(0.05, false);
  const farOpen = computeAcousticProfile(0.8, false);
  const closeOccluded = computeAcousticProfile(0.15, true);
  const farOccluded = computeAcousticProfile(0.85, true);

  assert.ok(closeOpen.lowpassHz > 15000, 'close open-air source should preserve full high frequencies');
  assert.equal(closeOpen.gainScale, 1);
  assert.ok(farOpen.lowpassHz < closeOpen.lowpassHz, 'distant air absorption should roll off highs');
  assert.ok(farOpen.reverbBoost > closeOpen.reverbBoost, 'distant sources should sit deeper in reverb');

  assert.ok(closeOccluded.lowpassHz <= 1100, 'wall occlusion should strongly muffle highs');
  assert.ok(closeOccluded.gainScale < 0.7, 'wall occlusion should attenuate direct energy');
  assert.ok(closeOccluded.reverbBoost >= 0.2, 'wall occlusion should boost room reflections');
  assert.ok(farOccluded.lowpassHz < closeOccluded.lowpassHz, 'far occluded sounds should be even darker');
});

test('soundEngine 3D HRTF methods degrade cleanly in headless Node environments and respect mute state', () => {
  soundEngine.setMuted(false);
  assert.equal(soundEngine.isMuted(), false);

  const openOrigin = { x: 8, y: 1.5, z: -6, occluded: false, maxDistance: 46 };
  const occludedOrigin = { x: -12, y: 4.5, z: 10, occluded: true, maxDistance: 36 };

  // Calling all 3D audio cues without window/AudioContext must never throw
  assert.doesNotThrow(() => {
    soundEngine.updateListener(0, 1.65, 0, 0, 0, -1, 0, 1, 0);
    soundEngine.setAmbienceActive(true);
    soundEngine.playLaser('pulse', 1);
    soundEngine.playLaser('scatter', 0.85, openOrigin);
    soundEngine.playLaser('rail', 0.9, occludedOrigin);
    soundEngine.playHitmarker(false, 'shield');
    soundEngine.playHitmarker(false, 'shield-break');
    soundEngine.playHitmarker(false, 'crit');
    soundEngine.playHitmarker(true, 'lethal');
    soundEngine.playDamaged(true, false, -0.4);
    soundEngine.playReload('pulse');
    soundEngine.playReload('scatter');
    soundEngine.playReload('rail');
    soundEngine.playWeaponSwap('scatter');
    soundEngine.playPickup('overcharge');
    soundEngine.playTacticalCue('sonar_ping', 0.9, openOrigin);
    soundEngine.playTacticalCue('detonated', 0.9, occludedOrigin);
    soundEngine.playExplosion(1, occludedOrigin);
    soundEngine.playGlassBreak(1, openOrigin);
    soundEngine.playRappel(true);
    soundEngine.playFootstep(true);
    soundEngine.playFootstep(true, occludedOrigin);
    soundEngine.playJump();
    soundEngine.playLand(0.9);
    soundEngine.playStanceShift(true);
    soundEngine.playLean();
    soundEngine.setAmbienceActive(false);
  });

  soundEngine.setMuted(true);
  assert.equal(soundEngine.isMuted(), true);
  soundEngine.setMuted(false);
});
