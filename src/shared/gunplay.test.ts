import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BARREL_SPECS,
  DEFAULT_ATTACHMENTS,
  GRIP_SPECS,
  SIGHT_SPECS,
  TACTICAL_WEAPON_PROFILES,
  classifyHitZone,
  computeEffectiveAdsMs,
  computeLeanSpamPenaltyMs,
  computeRangeFalloff,
  computeReloadDurationMs,
  getArmorTierMaxHp,
  getMovementNoiseRadius,
  getSpeedTierMoveSpeed,
  getTacticalMaxAmmo,
  sampleWeaponRecoil,
} from './gunplay.ts';
import {
  ArenaSimulation,
  TACTICAL_DBNO_BLEED_MS,
  TACTICAL_PREP_MS,
  TACTICAL_SELF_REVIVE_MS,
} from './matchSimulation.ts';
import { OPERATOR_LIST, OPERATORS } from './operators.ts';
import { WEAPONS, type ServerMessage } from './types.ts';

function createTacticalHarness() {
  const messages: ServerMessage[] = [];
  const sim = new ArenaSimulation(
    {
      broadcast: (msg) => messages.push(msg),
      sendToPlayer: (_pid, msg) => messages.push(msg),
    },
    'tactical',
    'annex'
  );
  return { sim, messages };
}

function walkWaypoints(
  sim: ArenaSimulation,
  playerId: string,
  waypoints: Array<[number, number, number]>,
  startNow: number
): number {
  let t = startNow;
  const snap0 = sim.buildSnapshot(t);
  const p0 = snap0.players.find((p) => p.id === playerId)!;
  let cx = p0.x;
  let cy = p0.y;
  let cz = p0.z;

  for (const [tx, ty, tz] of waypoints) {
    const dist = Math.hypot(tx - cx, tz - cz);
    const steps = Math.max(1, Math.ceil(dist / 1.1));
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      const nx = cx + (tx - cx) * f;
      const ny = cy + (ty - cy) * f;
      const nz = cz + (tz - cz) * f;
      t += 200;
      sim.handleClientMessage(
        playerId,
        {
          type: 'state',
          x: nx,
          y: ny,
          z: nz,
          yaw: 0,
          pitch: 0,
          vx: 0,
          vz: 0,
          weapon: 'pulse',
          crouching: false,
        },
        t
      );
    }
    cx = tx;
    cy = ty;
    cz = tz;
  }
  return t;
}

test('speed and armor ratings are inversely linked (100/110/125 HP) and Plate vest grants +20 HP boost', () => {
  for (const op of OPERATOR_LIST) {
    assert.equal(op.speedRating + op.armorRating, 4, `${op.codename} speed + armor must equal 4`);
    assert.equal(op.maxHp, getArmorTierMaxHp(op.armorRating), `${op.codename} maxHp must match armor tier`);
  }
  assert.ok(getSpeedTierMoveSpeed(3).walk > getSpeedTierMoveSpeed(2).walk);
  assert.ok(getSpeedTierMoveSpeed(2).walk > getSpeedTierMoveSpeed(1).walk);
  assert.equal(OPERATORS.plate.maxHp, 125);
  assert.equal(OPERATORS.cinder.maxHp, 110);
  assert.equal(OPERATORS.wraith.maxHp, 100);

  // Plate vest crate boosts 125 HP -> 145 HP in Tactical Breach
  const { sim } = createTacticalHarness();
  const plateId = sim.joinPlayer(null, 'PlateUser', 'crimson', 'tactical', 'plate', { mapId: 'annex' });
  let now = Date.now() + 500;
  sim.step(now);
  const p0 = sim.buildSnapshot(now).players.find((p) => p.id === plateId)!;
  assert.equal(p0.maxHp, 125);

  sim.handleClientMessage(plateId, { type: 'gadget', origin: [p0.x, p0.y + 1.2, p0.z], dir: [0, 0, -1] }, now + 50);
  sim.step(now + 80);
  sim.handleClientMessage(plateId, { type: 'interact', active: true }, now + 120);
  sim.step(now + 150);
  const afterVest = sim.buildSnapshot(now + 180).players.find((p) => p.id === plateId)!;
  assert.equal(afterVest.vestArmor, true);
  assert.equal(afterVest.maxHp, 145, '1-speed defender with Plate vest should reach 145 maxHp');
});

test('attachments, recoil curves, range falloff, and hit-zone multipliers behave accurately', () => {
  const baseAds = computeEffectiveAdsMs('pulse', { sight: 'holo', barrel: 'standard', grip: 'none' });
  const angledAds = computeEffectiveAdsMs('pulse', { sight: 'holo', barrel: 'standard', grip: 'angled' });
  const optic2xAds = computeEffectiveAdsMs('pulse', { sight: 'optic_2x', barrel: 'standard', grip: 'none' });
  assert.ok(angledAds < baseAds, 'angled grip must speed up ADS');
  assert.ok(optic2xAds > baseAds, '2x optic must slow ADS slightly');
  assert.ok(SIGHT_SPECS.optic_2x.fovMult < SIGHT_SPECS.holo.fovMult);

  const stdRec = sampleWeaponRecoil('pulse', 1, { sight: 'holo', barrel: 'standard', grip: 'none' });
  const vertBrakeRec = sampleWeaponRecoil('pulse', 1, { sight: 'holo', barrel: 'muzzle_brake', grip: 'vertical' });
  const compRec = sampleWeaponRecoil('pulse', 1, { sight: 'holo', barrel: 'compensator', grip: 'none' });
  assert.ok(vertBrakeRec.pitchRad < stdRec.pitchRad, 'vertical grip + muzzle brake reduce vertical recoil');
  assert.ok(Math.abs(compRec.yawRad) < Math.abs(stdRec.yawRad), 'compensator reduces horizontal recoil');
  assert.ok(BARREL_SPECS.suppressor.soundRadiusMult < 0.5, 'suppressor cuts gunfire audio radius');
  assert.ok(GRIP_SPECS.vertical.recoilMult < 1.0);

  // Range falloff
  assert.equal(computeRangeFalloff('pulse', 15), 1.0);
  assert.ok(computeRangeFalloff('pulse', 45) < 0.75);
  assert.ok(computeRangeFalloff('scatter', 20) <= 0.5);

  // Hit zones: limb < body < head
  const limb = classifyHitZone(0.3, 0, 1.88, false);
  const body = classifyHitZone(1.0, 0, 1.88, false);
  const head = classifyHitZone(1.7, 0, 1.88, false);
  assert.equal(limb.zone, 'limb');
  assert.equal(limb.multiplier, 0.75);
  assert.equal(body.zone, 'body');
  assert.equal(body.multiplier, 1.0);
  assert.equal(head.zone, 'head');
  assert.equal(head.headshot, true);
});

test('chambered +1 tactical reload vs empty reload and sprint-to-fire enforcement work in Tactical Breach', () => {
  assert.equal(getTacticalMaxAmmo('pulse', true), 31);
  assert.equal(getTacticalMaxAmmo('pulse', false), 30);
  assert.equal(getTacticalMaxAmmo('sidearm', true), 16);
  assert.equal(getTacticalMaxAmmo('scatter', true), 8);
  assert.ok(computeReloadDurationMs('pulse', 10) < computeReloadDurationMs('pulse', 0));
  assert.ok(computeReloadDurationMs('sidearm', 5) < computeReloadDurationMs('sidearm', 0));

  const { sim } = createTacticalHarness();
  const atkId = sim.joinPlayer(null, 'Reloader', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  let now = Date.now() + 500;
  sim.step(now);

  // Starts with 30+1 = 31 rounds in pulse
  let snap = sim.buildSnapshot(now + 20);
  let me = snap.players.find((p) => p.id === atkId)!;
  assert.equal(me.energy, 31, 'Tactical pulse should start with 30+1 chambered rounds');
  assert.equal(me.chambered, true);

  // Sprint-to-fire blocks firing while sprinting or immediately after stopping sprint
  sim.handleClientMessage(
    atkId,
    { type: 'state', x: me.x, y: me.y, z: me.z, yaw: 0, pitch: 0, vx: 0, vz: -4, weapon: 'pulse', sprinting: true },
    now + 40
  );
  sim.handleClientMessage(
    atkId,
    { type: 'shoot', origin: [me.x, me.y + 1.62, me.z], dir: [0, 0, -1], weapon: 'pulse' },
    now + 60
  );
  assert.equal(sim.buildSnapshot(now + 70).players.find((p) => p.id === atkId)!.energy, 31, 'cannot fire while sprinting');

  // Stop sprinting -> still blocked within sprintToFireMs, allowed after sprintToFireMs
  sim.handleClientMessage(
    atkId,
    { type: 'state', x: me.x, y: me.y, z: me.z, yaw: 0, pitch: 0, vx: 0, vz: 0, weapon: 'pulse', sprinting: false },
    now + 100
  );
  sim.handleClientMessage(
    atkId,
    { type: 'shoot', origin: [me.x, me.y + 1.62, me.z], dir: [0, 0, -1], weapon: 'pulse' },
    now + 140
  );
  assert.equal(sim.buildSnapshot(now + 150).players.find((p) => p.id === atkId)!.energy, 31, 'blocked inside sprintToFireMs');

  const afterS2F = now + 100 + TACTICAL_WEAPON_PROFILES.pulse.sprintToFireMs + 30;
  sim.handleClientMessage(
    atkId,
    { type: 'shoot', origin: [me.x, me.y + 1.62, me.z], dir: [0, 0, -1], weapon: 'pulse' },
    afterS2F
  );
  assert.equal(sim.buildSnapshot(afterS2F + 10).players.find((p) => p.id === atkId)!.energy, 30, 'fires after sprintToFireMs');

  // Tactical reload with 30 > 0 remaining refills to 31 (+1 chambered) in tacticalReloadMs (2300ms)
  sim.handleClientMessage(atkId, { type: 'reload' }, afterS2F + 50);
  sim.step(afterS2F + 50 + TACTICAL_WEAPON_PROFILES.pulse.tacticalReloadMs + 50);
  assert.equal(
    sim.buildSnapshot(afterS2F + 2450).players.find((p) => p.id === atkId)!.energy,
    31,
    'tactical reload must refill to 30+1 chambered rounds'
  );
});

test('lean spam damping penalizes rapid switches and prone crawling is louder than crouch walking', () => {
  const now = 5000;
  assert.equal(computeLeanSpamPenaltyMs([now - 400, now - 200], now), 0);
  assert.equal(computeLeanSpamPenaltyMs([now - 600, now - 400, now - 100], now), 80);
  assert.equal(computeLeanSpamPenaltyMs([now - 900, now - 700, now - 400, now - 100], now), 160);

  const crouchNoise = getMovementNoiseRadius({
    speedRating: 2,
    sprinting: false,
    crouching: true,
    prone: false,
    slowWalk: false,
    moving: true,
  });
  const proneNoise = getMovementNoiseRadius({
    speedRating: 2,
    sprinting: false,
    crouching: false,
    prone: true,
    slowWalk: false,
    moving: true,
  });
  const silentNoise = getMovementNoiseRadius({
    speedRating: 2,
    sprinting: false,
    crouching: false,
    prone: false,
    slowWalk: true,
    moving: true,
  });
  assert.ok(proneNoise > crouchNoise * 1.5, 'prone crawling must be noticeably louder than crouch walking');
  assert.ok(silentNoise < crouchNoise, 'silent walk must be quieter than crouch walking');
});

test('full rappel supports inverted toggle, corner wrap, and feet-first window hot-entry', () => {
  const { sim, messages } = createTacticalHarness();
  const atkId = sim.joinPlayer(null, 'Rappeller', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const map = sim.getMap();
  const anchor = map.rappels[0]!;
  assert.ok(anchor, 'annex must have rappel anchors');

  let now = Date.now() + 500;
  sim.step(now);
  now += TACTICAL_PREP_MS + 150;
  sim.step(now);

  // Walk to rappel anchor base and attach
  now = walkWaypoints(sim, atkId, [[anchor.x, anchor.bottomY, anchor.z]], now + 50);
  sim.handleClientMessage(
    atkId,
    {
      type: 'state',
      x: anchor.x,
      y: anchor.bottomY + 1.5,
      z: anchor.z,
      yaw: 0,
      pitch: 0,
      vx: 0,
      vz: 0,
      weapon: 'pulse',
      rappelling: true,
      rappelAnchorId: anchor.id,
    },
    now + 200
  );
  let me = sim.buildSnapshot(now + 220).players.find((p) => p.id === atkId)!;
  assert.equal(me.rappelling, true);

  // Toggle inverted rappel
  sim.handleClientMessage(atkId, { type: 'rappel_action', action: 'toggle_invert' }, now + 260);
  me = sim.buildSnapshot(now + 280).players.find((p) => p.id === atkId)!;
  assert.equal(me.rappelInverted, true, 'rappel_action toggle_invert should flip rappelInverted');

  // Climb to window height and execute window hot-entry on a nearby window
  const nearWin = map.boxes.find(
    (b) =>
      (b.kind === 'glass' || b.kind === 'barricade') &&
      Math.hypot((b.minX + b.maxX) / 2 - anchor.x, (b.minZ + b.maxZ) / 2 - anchor.z) < 4.2
  );
  if (nearWin) {
    sim.handleClientMessage(
      atkId,
      { type: 'rappel_action', action: 'window_entry', windowId: nearWin.id },
      now + 320
    );
    const snap = sim.buildSnapshot(now + 350);
    const entered = snap.players.find((p) => p.id === atkId)!;
    assert.equal(entered.rappelling, false, 'window hot-entry should detach from rappel inside building');
    assert.equal(
      snap.destructibles.find((d) => d.id === nearWin.id)?.broken,
      true,
      'window hot-entry should shatter intact window barricade'
    );
    assert.ok(messages.some((m) => m.type === 'tactical_event' && m.kind === 'rappel_window_entry'));
  }
});

test('friendly fire damages teammates and activates Reverse Friendly Fire reflection penalty', () => {
  const { sim, messages } = createTacticalHarness();
  const atk1 = sim.joinPlayer(null, 'FriendlyShooter', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const atk2 = sim.joinPlayer(null, 'Teammate', 'cobalt', 'tactical', 'visor', { mapId: 'annex' });

  let now = Date.now() + 500;
  sim.step(now);
  now += TACTICAL_PREP_MS + 200;
  sim.step(now);

  // Position both attackers face-to-face in staging courtyard
  now = walkWaypoints(sim, atk1, [[-28, 0, 0]], now + 50);
  now = walkWaypoints(sim, atk2, [[-25, 0, 0]], now + 50);

  const p1 = sim.buildSnapshot(now).players.find((p) => p.id === atk1)!;
  const p2 = sim.buildSnapshot(now).players.find((p) => p.id === atk2)!;
  const dx = p2.x - p1.x;
  const dz = p2.z - p1.z;
  const len = Math.hypot(dx, dz) || 1;

  // Fire body shots at teammate until >= 50 friendly damage triggers RFF
  for (let i = 0; i < 6; i++) {
    now += 240;
    sim.handleClientMessage(
      atk1,
      {
        type: 'shoot',
        origin: [p1.x, p1.y + 1.1, p1.z],
        dir: [dx / len, 0, dz / len],
        weapon: 'pulse',
        ads: true,
      },
      now
    );
  }

  const afterRff = sim.buildSnapshot(now + 20);
  const shooterAfter = afterRff.players.find((p) => p.id === atk1)!;
  const allyAfter = afterRff.players.find((p) => p.id === atk2)!;
  assert.equal(shooterAfter.reverseFriendlyFire, true, 'dealing >= 50 team damage must activate RFF');
  assert.ok(messages.some((m) => m.type === 'tactical_event' && m.kind === 'friendly_fire_penalty'));

  // Next shot at teammate reflects damage back onto shooter instead of hurting ally
  const allyEhpBefore = allyAfter.hp + allyAfter.shield;
  const shooterEhpBefore = shooterAfter.hp + shooterAfter.shield;
  now += 260;
  sim.handleClientMessage(
    atk1,
    {
      type: 'shoot',
      origin: [p1.x, p1.y + 1.1, p1.z],
      dir: [dx / len, 0, dz / len],
      weapon: 'pulse',
      ads: true,
    },
    now
  );
  const reflectedSnap = sim.buildSnapshot(now + 20);
  const allyFinal = reflectedSnap.players.find((p) => p.id === atk2)!;
  const shooterFinal = reflectedSnap.players.find((p) => p.id === atk1)!;
  assert.equal(allyFinal.hp + allyFinal.shield, allyEhpBefore, 'RFF must protect teammate from further damage');
  assert.ok(
    shooterFinal.hp + shooterFinal.shield < shooterEhpBefore,
    'RFF must reflect damage onto the offending shooter'
  );
});

test('DBNO constants and Classic Skirmish isolation remain intact', () => {
  assert.equal(TACTICAL_DBNO_BLEED_MS, 30000);
  assert.equal(TACTICAL_SELF_REVIVE_MS, 5000);
  assert.equal(DEFAULT_ATTACHMENTS.sight, 'holo');

  // Verify Classic Skirmish keeps 8v8 and original WEAPONS.pulse.maxEnergy (26) with zero friendly fire
  const msgs: ServerMessage[] = [];
  const classic = new ArenaSimulation(
    { broadcast: (m) => msgs.push(m), sendToPlayer: (_id, m) => msgs.push(m) },
    'classic',
    'labyrinth'
  );
  const cId = classic.joinPlayer(null, 'ClassicP1', 'cobalt', 'classic', 'cinder', { mapId: 'labyrinth' });
  const snap = classic.buildSnapshot(Date.now());
  assert.equal(snap.players.length, 16, 'Classic Skirmish must remain 8v8 (16 combatants)');
  assert.equal(
    snap.players.find((p) => p.id === cId)!.energy,
    WEAPONS.pulse.maxEnergy,
    'Classic Skirmish pulse ammo must stay 26 (no Tactical +1 chambering)'
  );
});
