import assert from 'node:assert/strict';
import test from 'node:test';
import { ArenaSimulation } from './matchSimulation.ts';
import {
  ReplayRecorder,
  computeDamageArcAngleDeg,
  sampleClipPose,
} from './replay.ts';
import {
  DEFAULT_SETTINGS,
  getColorBlindPalette,
  sanitizeSettings,
} from './settings.ts';
import {
  OPERATOR_EMBLEM_META,
  buildMatchBarSlots,
  formatChamberedAmmo,
} from './hudHelpers.ts';
import { OPERATOR_LIST } from './operators.ts';
import type { PlayerState, ServerMessage } from './types.ts';
import { validateClientMessage } from './validation.ts';

test('sanitizeSettings clamps FOV, sensitivities, volumes, validates modes and keybinds', () => {
  const clamped = sanitizeSettings({
    hipSensitivity: 99,
    adsSensitivity: -5,
    droneSensitivity: 1.5,
    fov: 140,
    masterVolume: 2.5,
    sfxVolume: -1,
    voiceVolume: 0.5,
    colorBlindMode: 'deuteranopia',
    touchLayout: 'left_handed',
    subtitles: false,
    keybinds: { leanLeft: 'KeyJ', invalidKey: 123 },
  });

  assert.equal(clamped.hipSensitivity, 3.0);
  assert.equal(clamped.adsSensitivity, 0.2);
  assert.equal(clamped.droneSensitivity, 1.5);
  assert.equal(clamped.fov, 90);
  assert.equal(clamped.masterVolume, 1);
  assert.equal(clamped.sfxVolume, 0);
  assert.equal(clamped.voiceVolume, 0.5);
  assert.equal(clamped.colorBlindMode, 'deuteranopia');
  assert.equal(clamped.touchLayout, 'left_handed');
  assert.equal(clamped.subtitles, false);
  assert.equal(clamped.keybinds.leanLeft, 'KeyJ');
  assert.equal(clamped.keybinds.leanRight, DEFAULT_SETTINGS.keybinds.leanRight);

  const palDefault = getColorBlindPalette('none');
  const palProt = getColorBlindPalette('protanopia');
  assert.notEqual(palDefault.enemyHex, palProt.enemyHex);
});

test('ReplayRecorder builds killcam/round_replay clips and interpolates poses smoothly', () => {
  const rec = new ReplayRecorder(6000);
  rec.record({ time: 1000, playerId: 'killer', x: 0, y: 1.6, z: 0, yaw: 0, pitch: 0 });
  rec.record({ time: 1200, playerId: 'killer', x: 4, y: 1.6, z: -4, yaw: 1, pitch: -0.2 });

  const clip = rec.createClip('killcam', 'killer', 'Ace', 'Target', 'pulse', true, 2000, 4000);
  assert.equal(clip.samples.length, 2);
  const mid = sampleClipPose(clip, 4000)!;
  assert.ok(Math.abs(mid.x - 2) < 0.01);
  assert.ok(Math.abs(mid.z - -2) < 0.01);
  assert.ok(Math.abs(mid.yaw - 0.5) < 0.01);
});

test('computeDamageArcAngleDeg computes accurate front, right, left, and behind bearings', () => {
  // Facing North (-Z) at yaw = 0
  assert.ok(Math.abs(computeDamageArcAngleDeg(0, 0, 0, 0, -10) - 0) < 0.5, 'straight ahead = 0 deg');
  assert.ok(Math.abs(computeDamageArcAngleDeg(0, 0, 0, 10, 0) - 90) < 0.5, 'right = +90 deg');
  assert.ok(Math.abs(computeDamageArcAngleDeg(0, 0, 0, -10, 0) - -90) < 0.5, 'left = -90 deg');
  assert.ok(Math.abs(Math.abs(computeDamageArcAngleDeg(0, 0, 0, 0, 10)) - 180) < 0.5, 'behind = +-180 deg');
});

test('server text chat scopes team messages to teammates only and report_player returns report_ack', () => {
  assert.equal(validateClientMessage({ type: 'chat', channel: 'team', text: '   ' }), null);
  assert.equal(validateClientMessage({ type: 'report_player', targetPlayerId: 'p2', reason: 'invalid' }), null);

  const broadcasts: ServerMessage[] = [];
  const sentTo = new Map<string, ServerMessage[]>();
  const sim = new ArenaSimulation(
    {
      broadcast: (m) => broadcasts.push(m),
      sendToPlayer: (pid, m) => {
        const list = sentTo.get(pid) ?? [];
        list.push(m);
        sentTo.set(pid, list);
      },
    },
    'tactical',
    'annex'
  );

  const c1 = sim.joinPlayer(null, 'CobaltOne', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const c2 = sim.joinPlayer(null, 'CobaltTwo', 'cobalt', 'tactical', 'visor', { mapId: 'annex' });
  const r1 = sim.joinPlayer(null, 'CrimsonOne', 'crimson', 'tactical', 'plate', { mapId: 'annex' });

  const now = Date.now() + 1000;
  // Team chat from CobaltOne -> delivered to CobaltOne and CobaltTwo, NEVER to CrimsonOne!
  sim.handleClientMessage(c1, { type: 'chat', channel: 'team', text: 'Push West hatch' }, now);
  assert.ok((sentTo.get(c1) ?? []).some((m) => m.type === 'chat' && m.message.text === 'Push West hatch'));
  assert.ok((sentTo.get(c2) ?? []).some((m) => m.type === 'chat' && m.message.text === 'Push West hatch'));
  assert.equal(
    (sentTo.get(r1) ?? []).some((m) => m.type === 'chat' && m.message.text === 'Push West hatch'),
    false,
    'enemy team must not receive team chat'
  );

  // All chat after 800ms cooldown -> broadcast to everyone
  sim.handleClientMessage(c1, { type: 'chat', channel: 'all', text: 'GG' }, now + 900);
  assert.ok(broadcasts.some((m) => m.type === 'chat' && m.message.channel === 'all' && m.message.text === 'GG'));

  // Report player -> returns report_ack to reporter
  sim.handleClientMessage(c1, { type: 'report_player', targetPlayerId: r1, reason: 'toxic_chat' }, now + 1000);
  assert.ok(
    (sentTo.get(c1) ?? []).some(
      (m) => m.type === 'report_ack' && m.targetPlayerId === r1 && m.reason === 'toxic_chat'
    ),
    'reporter should receive report_ack'
  );
});

test('all 20 operators have unique emblem metadata and HUD helpers handle 5v5 slots and +1 ammo', () => {
  assert.equal(OPERATOR_LIST.length, 20);
  for (const op of OPERATOR_LIST) {
    const meta = OPERATOR_EMBLEM_META[op.id];
    assert.ok(meta, `missing emblem metadata for ${op.id}`);
    assert.ok(meta.primary.startsWith('#') && meta.secondary.startsWith('#'));
    assert.ok(meta.label.length > 0);
  }

  const now = 10_000;
  const makePlayer = (id: string, team: 'cobalt' | 'crimson', op: PlayerState['operatorId'], elim = false): PlayerState =>
    ({
      id,
      name: id,
      team,
      isBot: false,
      archetype: 'striker',
      operatorId: op,
      eliminated: elim,
      deadUntil: 0,
      revealedUntil: 0,
      downed: false,
    }) as PlayerState;

  const players = [
    makePlayer('c1', 'cobalt', 'cinder'),
    makePlayer('c2', 'cobalt', 'quell', true),
    makePlayer('r1', 'crimson', 'plate'),
    makePlayer('r2', 'crimson', 'volt'),
    makePlayer('r3', 'crimson', 'aegis', true),
  ];

  const enemySlots = buildMatchBarSlots(players, 'crimson', 'cobalt', 'c1', ['r2'], now, 5);
  assert.equal(enemySlots.length, 3);
  assert.equal(enemySlots.find((s) => s.playerId === 'r1')?.unknown, true, 'unidentified alive enemy should show ?');
  assert.equal(enemySlots.find((s) => s.playerId === 'r2')?.unknown, false, 'identified enemy should reveal emblem');
  assert.equal(enemySlots.find((s) => s.playerId === 'r3')?.unknown, false, 'eliminated enemy should reveal emblem');
  assert.equal(enemySlots.find((s) => s.playerId === 'r3')?.alive, false);

  const pulseFull = formatChamberedAmmo(31, 'pulse');
  assert.equal(pulseFull.magCount, 30);
  assert.equal(pulseFull.chamberedPlusOne, true);
  assert.equal(pulseFull.totalDisplay, '30+1');

  const scatterFull = formatChamberedAmmo(8, 'scatter');
  assert.equal(scatterFull.chamberedPlusOne, false);
  assert.equal(scatterFull.totalDisplay, '8');
});
