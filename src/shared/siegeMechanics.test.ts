import test from 'node:test';
import assert from 'node:assert/strict';
import { findOpenSteeringDirection, getMapNavStep, groundHeightAt } from './arena.ts';
import {
  ArenaSimulation,
  TACTICAL_BARRICADE_MS,
  TACTICAL_PREP_MS,
  TACTICAL_REINFORCE_MS,
  TACTICAL_REVIVE_MS,
} from './matchSimulation.ts';
import { formatRappelStatusBadge, parsePromptKeycaps } from './hudHelpers.ts';
import type { ServerMessage } from './types.ts';

function createHarness(mode: 'tactical' | 'classic' = 'tactical') {
  const messages: ServerMessage[] = [];
  const sim = new ArenaSimulation(
    {
      broadcast: (msg) => messages.push(msg),
      sendToPlayer: (_id, msg) => messages.push(msg),
    },
    mode,
    'annex'
  );
  return { sim, messages };
}

function walkWaypoints(
  sim: ArenaSimulation,
  playerId: string,
  waypoints: Array<[number, number]>,
  startNow: number
): number {
  const map = sim.getMap();
  let t = startNow;
  for (const [tx, tz] of waypoints) {
    for (let i = 0; i < 120; i++) {
      const p = sim.buildSnapshot(t).players.find((pl) => pl.id === playerId);
      if (!p) break;
      const dx = tx - p.x;
      const dz = tz - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.35) break;
      const step = Math.min(d, 0.9);
      const nx = p.x + (dx / d) * step;
      const nz = p.z + (dz / d) * step;
      t += 160;
      sim.handleClientMessage(
        playerId,
        {
          type: 'state',
          x: nx,
          y: groundHeightAt(nx, nz, p.y, map.boxes, map.ramps),
          z: nz,
          yaw: Math.atan2(-dx, -dz),
          pitch: 0,
          vx: 0,
          vz: 0,
          weapon: p.weapon,
        },
        t
      );
    }
  }
  return t;
}

test('steel wall reinforcement blocks standard breach charge but Thermic hard-breach destroys it', () => {
  const { sim, messages } = createHarness('tactical');
  const defId = sim.joinPlayer(null, 'Defender1', 'crimson', 'tactical', 'plate', { mapId: 'annex' });
  const map = sim.getMap();
  // Use interior soft wall anx-soft-int2 (x: 2..6, z: -6.8..-6.2) right beside 1F Archive spawn!
  const softWall = map.boxes.find((b) => b.id === 'anx-soft-int2') ?? map.boxes.find((b) => b.kind === 'soft_wall')!;
  assert.ok(softWall, 'annex should contain at least one soft_wall');

  const wallW = softWall.maxX - softWall.minX;
  const wallD = softWall.maxZ - softWall.minZ;
  const wallCenterX = (softWall.minX + softWall.maxX) / 2;
  const wallCenterZ = (softWall.minZ + softWall.maxZ) / 2;
  const standX = wallW > wallD ? wallCenterX : softWall.maxX + 0.65;
  const standZ = wallW > wallD ? softWall.minZ - 0.65 : wallCenterZ;

  const baseNow = walkWaypoints(
    sim,
    defId,
    [
      [4, -14],
      [standX, standZ],
    ],
    Date.now() + 50
  );
  sim.handleClientMessage(defId, { type: 'interact', active: true }, baseNow + 20);
  sim.step(baseNow + 40);
  sim.step(baseNow + 40 + TACTICAL_REINFORCE_MS + 100);
  sim.handleClientMessage(defId, { type: 'interact', active: false }, baseNow + 40 + TACTICAL_REINFORCE_MS + 110);

  const afterReinf = sim.buildSnapshot(baseNow + 40 + TACTICAL_REINFORCE_MS + 120);
  const wallState = afterReinf.destructibles.find((d) => d.id === softWall.id)!;
  assert.equal(wallState.reinforced, true, 'soft wall should be steel-reinforced');
  assert.equal(wallState.broken, false);
  const defSnap = afterReinf.players.find((p) => p.id === defId)!;
  assert.equal(defSnap.reinforcements, 9, 'defender should consume 1 of 10 shared reinforcements');
  assert.equal(afterReinf.tactical?.defenderReinforcementPool, 9, 'shared defender reinforcement pool should decrement to 9');

  // Standard breach charge explosion MUST NOT break a reinforced steel wall
  sim.triggerExplosion(wallCenterX, softWall.minY + 0.5, wallCenterZ, 3.2, null, 'breach', baseNow + 5000);
  const afterSoftBreach = sim.buildSnapshot(baseNow + 5050);
  const wallAfterSoft = afterSoftBreach.destructibles.find((d) => d.id === softWall.id)!;
  assert.equal(wallAfterSoft.broken, false, 'standard breach charge must be blocked by steel reinforcement');
  assert.ok(
    messages.some((m) => m.type === 'tactical_event' && m.kind === 'wall_reinforced_block'),
    'should broadcast wall_reinforced_block event'
  );

  // Thermic hard breach explosion MUST destroy a reinforced steel wall
  sim.triggerExplosion(wallCenterX, softWall.minY + 0.5, wallCenterZ, 3.2, null, 'thermic', baseNow + 5200);
  const afterThermic = sim.buildSnapshot(baseNow + 5250);
  const wallAfterThermic = afterThermic.destructibles.find((d) => d.id === softWall.id)!;
  assert.equal(wallAfterThermic.broken, true, 'thermic hard breach must destroy reinforced wall');
});

test('melee smashes window barricade in 1 hit and defender can re-barricade it', () => {
  const { sim } = createHarness('tactical');
  const tStart = Date.now();
  const defId = sim.joinPlayer(null, 'Barricader', 'crimson', 'tactical', 'rampart', { mapId: 'annex' });
  sim.handleClientMessage(defId, { type: 'select_spawn', spawnId: 'anx-r-east' }, tStart + 10);
  const map = sim.getMap();
  const win = map.boxes.find((b) => b.id === 'anx-glass-e1') ?? map.boxes.find((b) => b.kind === 'glass')!;
  assert.ok(win, 'annex should have a glass/barricade window');

  const winW = win.maxX - win.minX;
  const winD = win.maxZ - win.minZ;
  const cx = (win.minX + win.maxX) / 2;
  const cy = (win.minY + win.maxY) / 2;
  const cz = (win.minZ + win.maxZ) / 2;
  const standX = winW >= winD ? cx : win.minX - 0.85;
  const standZ = winW >= winD ? win.maxZ + 0.85 : cz;

  const tPos = walkWaypoints(sim, defId, [[standX, standZ]], tStart + 50);
  const pNow = sim.buildSnapshot(tPos).players.find((p) => p.id === defId)!;
  const dirX = cx - pNow.x;
  const dirZ = cz - pNow.z;

  // 1-hit melee bash smashes barricade
  sim.handleClientMessage(
    defId,
    {
      type: 'melee',
      origin: [pNow.x, pNow.y + 1.62, pNow.z],
      dir: [dirX, cy - (pNow.y + 1.62), dirZ],
    },
    tPos + 20
  );
  const afterSmash = sim.buildSnapshot(tPos + 40);
  assert.equal(
    afterSmash.destructibles.find((d) => d.id === win.id)?.broken,
    true,
    'melee bash should smash window barricade in 1 hit'
  );

  // Defender holds F next to broken window to re-barricade it
  const t0 = tPos + 100;
  sim.handleClientMessage(defId, { type: 'interact', active: true }, t0);
  sim.step(t0 + 20);
  sim.step(t0 + 20 + TACTICAL_BARRICADE_MS + 100);
  sim.handleClientMessage(defId, { type: 'interact', active: false }, t0 + 20 + TACTICAL_BARRICADE_MS + 110);

  const afterRebarricade = sim.buildSnapshot(t0 + 20 + TACTICAL_BARRICADE_MS + 120);
  assert.equal(
    afterRebarricade.destructibles.find((d) => d.id === win.id)?.broken,
    false,
    'defender should be able to re-barricade broken window'
  );
});

test('1-tap headshot kills immediately while body lethal triggers DBNO and teammate revive', () => {
  const { sim, messages } = createHarness('tactical');
  const tStart = Date.now();
  const attId = sim.joinPlayer(null, 'Shooter', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const defId = sim.joinPlayer(null, 'TargetDef', 'crimson', 'tactical', 'plate', { mapId: 'annex' });
  const medicId = sim.joinPlayer(null, 'MedicDef', 'crimson', 'tactical', 'mender', { mapId: 'annex' });
  // Fill remaining 5v5 slots so AI bots cannot spawn and shoot TargetDef during revive
  for (let i = 0; i < 4; i++) {
    sim.joinPlayer(null, `CobaltFiller${i}`, 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  }
  for (let i = 0; i < 3; i++) {
    sim.joinPlayer(null, `CrimsonFiller${i}`, 'crimson', 'tactical', 'rampart', { mapId: 'annex' });
  }

  // Spawn defenders at East Courtyard (34, 0, 0) and attacker at South Courtyard (-12, 0, 34)
  sim.handleClientMessage(attId, { type: 'select_spawn', spawnId: 'anx-c-balc' }, tStart + 10);
  sim.handleClientMessage(defId, { type: 'select_spawn', spawnId: 'anx-r-courtyard' }, tStart + 10);
  sim.handleClientMessage(medicId, { type: 'select_spawn', spawnId: 'anx-r-courtyard' }, tStart + 10);

  // Advance cleanly into Action Phase
  const actionNow = tStart + TACTICAL_PREP_MS + 250;
  sim.step(actionNow);

  // Walk all 3 players legally into quiet SE exterior corner (34, 0, 34) / (34, 0, 31) / (35.2, 0, 31)
  let t = walkWaypoints(sim, defId, [[34, 31]], actionNow + 20);
  t = walkWaypoints(sim, medicId, [[35.2, 31]], t + 20);
  t = walkWaypoints(sim, attId, [[34, 34]], t + 20);

  const snapBefore = sim.buildSnapshot(t + 10);
  const defBefore = snapBefore.players.find((p) => p.id === defId)!;
  assert.equal(defBefore.downed, false);

  // Fire pulse body shots at chest height until target enters DBNO
  const attPos = snapBefore.players.find((p) => p.id === attId)!;
  const dx = defBefore.x - attPos.x;
  const dz = defBefore.z - attPos.z;
  const dLen = Math.hypot(dx, dz) || 1;
  const dyBody = defBefore.y + 0.9 - (attPos.y + 1.62);
  const bLen = Math.hypot(dx, dyBody, dz) || 1;

  for (let i = 0; i < 24; i++) {
    t += 220;
    sim.handleClientMessage(
      attId,
      {
        type: 'shoot',
        origin: [attPos.x, attPos.y + 1.62, attPos.z],
        dir: [dx / bLen, dyBody / bLen, dz / bLen],
        weapon: 'pulse',
        ads: true,
      },
      t
    );
    const cur = sim.buildSnapshot(t).players.find((p) => p.id === defId)!;
    if (cur.downed) break;
  }

  const afterBodyLethal = sim.buildSnapshot(t + 10).players.find((p) => p.id === defId)!;
  assert.equal(afterBodyLethal.downed, true, 'non-headshot lethal with standing ally should trigger DBNO');
  assert.equal(afterBodyLethal.eliminated, false);

  // Medic teammate revives downed TargetDef via hold F
  sim.handleClientMessage(medicId, { type: 'interact', active: true }, t + 40);
  sim.step(t + 50);
  sim.step(t + 50 + TACTICAL_REVIVE_MS + 100);
  sim.handleClientMessage(medicId, { type: 'interact', active: false }, t + 50 + TACTICAL_REVIVE_MS + 110);

  const afterRevive = sim.buildSnapshot(t + 50 + TACTICAL_REVIVE_MS + 120).players.find((p) => p.id === defId)!;
  assert.equal(afterRevive.downed, false, 'teammate revive should clear DBNO');
  assert.ok(afterRevive.hp >= 25 && afterRevive.hp <= 50, 'revived player should recover HP from DBNO');

  // Now fire a 1-tap Headshot -> instant elimination bypassing DBNO!
  const hsTime = t + 4000;
  sim.step(hsTime);
  const defStand = sim.buildSnapshot(hsTime).players.find((p) => p.id === defId)!;
  sim.handleClientMessage(
    defId,
    {
      type: 'state',
      x: defStand.x,
      y: defStand.y,
      z: defStand.z,
      yaw: Math.PI,
      pitch: 0,
      vx: 0,
      vz: 0,
      weapon: 'pulse',
      crouching: false,
      prone: false,
    },
    hsTime + 20
  );
  const attHs = sim.buildSnapshot(hsTime + 20).players.find((p) => p.id === attId)!;
  const hx = defStand.x - attHs.x;
  const hz = defStand.z - attHs.z;
  const hy = defStand.y + 1.62 - (attHs.y + 1.62);
  const hLen = Math.hypot(hx, hy, hz) || 1;
  void dLen;

  sim.handleClientMessage(
    attId,
    {
      type: 'shoot',
      origin: [attHs.x, attHs.y + 1.62, attHs.z],
      dir: [hx / hLen, hy / hLen, hz / hLen],
      weapon: 'pulse',
      ads: true,
    },
    hsTime + 40
  );

  const afterHs = sim.buildSnapshot(hsTime + 60).players.find((p) => p.id === defId)!;
  assert.equal(afterHs.eliminated, true, '1-tap headshot should instantly eliminate target bypassing DBNO');
  assert.ok(
    messages.some((m) => m.type === 'elimination' && m.event.victimId === defId && m.event.headshot === true),
    'elimination event should record headshot: true'
  );
});

test('tactical yellow ping and security camera red-ping scan reveal enemies in snapshot', () => {
  const { sim } = createHarness('tactical');
  const t0 = Date.now();
  const attId = sim.joinPlayer(null, 'Recon1', 'cobalt', 'tactical', 'sonar', { mapId: 'annex' });
  const defId = sim.joinPlayer(null, 'Anchor1', 'crimson', 'tactical', 'plate', { mapId: 'annex' });

  sim.handleClientMessage(attId, { type: 'ping', x: 3.5, y: 1.2, z: -2.0, kind: 'yellow', label: 'BREACH HERE' }, t0 + 10);
  const snapPing = sim.buildSnapshot(t0 + 20);
  assert.ok(
    snapPing.tactical?.pings.some((p) => p.kind === 'yellow' && p.playerId === attId && p.label === 'BREACH HERE'),
    'yellow ping should appear in tactical snapshot'
  );

  // Scan defender using a real unobstructed security camera / recon drone LOS position inside Archive (above desk height)
  const def = sim.buildSnapshot(t0 + 20).players.find((p) => p.id === defId)!;
  sim.handleClientMessage(
    attId,
    { type: 'cam_scan', targetIds: [defId], camPos: [def.x, def.y + 2.0, def.z + 1.5] },
    t0 + 30
  );
  const snapScan = sim.buildSnapshot(t0 + 40);
  const scannedTarget = snapScan.players.find((p) => p.id === defId)!;
  assert.ok(scannedTarget.revealedUntil > t0 + 40, 'cam_scan with valid LOS should reveal enemy player');
  assert.ok(
    snapScan.tactical?.pings.some((p) => p.kind === 'red' && p.playerId === attId),
    'cam_scan should place a red tactical ping'
  );
});

test('HUD keycap parser and rappel status badge format Siege contextual prompts cleanly', () => {
  assert.deepEqual(parsePromptKeycaps('[SPACE] VAULT WINDOW'), [
    { kind: 'key', value: 'SPACE' },
    { kind: 'text', value: ' VAULT WINDOW' },
  ]);
  assert.deepEqual(parsePromptKeycaps('HOLD [SPACE] TO RAPPEL'), [
    { kind: 'text', value: 'HOLD ' },
    { kind: 'key', value: 'SPACE' },
    { kind: 'text', value: ' TO RAPPEL' },
  ]);
  assert.equal(formatRappelStatusBadge(false, false, false), null);
  assert.equal(formatRappelStatusBadge(true, true, false), 'INVERTED RAPPEL · [C] UPRIGHT');
  assert.equal(formatRappelStatusBadge(true, false, true), 'RAPPEL WALL-SPRINT');
  assert.equal(formatRappelStatusBadge(true, false, false), 'RAPPEL · [C] INVERT · [G] BREACH');
});

test('server-side state sync accepts smooth crouch-to-vault arc without horizontal snap-back', () => {
  const { sim } = createHarness('tactical');
  const t0 = Date.now();
  const atkId = sim.joinPlayer(null, 'Vaulter', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const actionNow = t0 + TACTICAL_PREP_MS + 200;
  sim.step(actionNow);

  const before = sim.buildSnapshot(actionNow).players.find((p) => p.id === atkId)!;
  // Simulate a smooth 100ms vault step initiated while crouching (rising +0.55m, moving +0.62m horizontally)
  const targetX = before.x + 0.62;
  const targetY = before.y + 0.55;
  sim.handleClientMessage(
    atkId,
    {
      type: 'state',
      x: targetX,
      y: targetY,
      z: before.z,
      yaw: before.yaw,
      pitch: 0,
      vx: 6.2,
      vz: 0,
      weapon: before.weapon,
      crouching: true,
      prone: false,
    },
    actionNow + 100
  );
  const after = sim.buildSnapshot(actionNow + 100).players.find((p) => p.id === atkId)!;
  assert.ok(Math.abs(after.x - targetX) < 0.05, `expected zero horizontal snap-back during crouch-vault, got dx=${Math.abs(after.x - targetX)}`);
  assert.ok(Math.abs(after.y - targetY) < 0.05, `expected smooth vertical rise during vault, got dy=${Math.abs(after.y - targetY)}`);
});

test('shooting a wooden doorway barricade deals structural plank damage and collapses it cleanly', () => {
  const { sim } = createHarness('tactical');
  const t0 = Date.now();
  const atkId = sim.joinPlayer(null, 'Breacher', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const actionNow = t0 + TACTICAL_PREP_MS + 200;
  sim.step(actionNow);

  // Move legally near anx-bar-1 (x: 7.4..7.6, z: -2..2) or shoot directly from a valid angle
  const bar = sim.getMap().boxes.find((b) => b.id === 'anx-bar-1')!;
  const bx = (bar.minX + bar.maxX) / 2;
  const bz = (bar.minZ + bar.maxZ) / 2;
  let now = actionNow;
  const p0 = sim.buildSnapshot(now).players.find((p) => p.id === atkId)!;
  const steps = Math.max(1, Math.ceil(Math.hypot(bx - 1.4 - p0.x, bz - p0.z) / 0.8));
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    now += 200;
    sim.handleClientMessage(
      atkId,
      {
        type: 'state',
        x: p0.x + (bx - 1.4 - p0.x) * f,
        y: 0,
        z: p0.z + (bz - p0.z) * f,
        yaw: -Math.PI / 2,
        pitch: 0,
        vx: 0,
        vz: 0,
        weapon: 'pulse',
      },
      now
    );
  }
  for (let shot = 0; shot < 8; shot++) {
    now += 220;
    const dy = -0.24 + shot * 0.08;
    const dLen = Math.hypot(1, dy);
    sim.handleClientMessage(
      atkId,
      {
        type: 'shoot',
        origin: [bx - 1.4, 1.5, bz],
        dir: [1 / dLen, dy / dLen, 0],
        weapon: 'pulse',
      },
      now
    );
  }
  const dest = sim.buildSnapshot(now + 50).destructibles.find((d) => d.id === 'anx-bar-1');
  assert.equal(dest?.broken, true, 'shooting a doorway barricade should collapse it cleanly');
});
