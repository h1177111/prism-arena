import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ArenaSimulation,
  TACTICAL_BARRICADE_MS,
  TACTICAL_PREP_MS,
  TACTICAL_REINFORCE_MS,
  TACTICAL_REVIVE_MS,
} from './matchSimulation.ts';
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

test('steel wall reinforcement blocks standard breach charge but Thermic hard-breach destroys it', () => {
  const { sim, messages } = createHarness('tactical');
  const defId = sim.joinPlayer(null, 'Defender1', 'crimson', 'tactical', 'plate', { mapId: 'annex' });
  const map = sim.getMap();
  const softWall = map.boxes.find((b) => b.kind === 'soft_wall')!;
  assert.ok(softWall, 'annex should contain at least one soft_wall');

  // Place defender directly beside the soft wall during Prep Phase
  const wallW = softWall.maxX - softWall.minX;
  const wallD = softWall.maxZ - softWall.minZ;
  const wallCenterX = (softWall.minX + softWall.maxX) / 2;
  const wallCenterZ = (softWall.minZ + softWall.maxZ) / 2;
  const standX = wallW > wallD ? wallCenterX : softWall.maxX + 0.65;
  const standZ = wallW > wallD ? softWall.maxZ + 0.65 : wallCenterZ;

  const baseNow = Date.now() + 50;
  sim.handleClientMessage(defId, {
    type: 'state',
    x: standX,
    y: softWall.minY,
    z: standZ,
    yaw: 0,
    pitch: 0,
    vx: 0,
    vz: 0,
    weapon: 'pulse',
  });
  sim.handleClientMessage(defId, { type: 'interact', active: true });
  sim.step(baseNow);
  sim.step(baseNow + TACTICAL_REINFORCE_MS + 100);
  sim.handleClientMessage(defId, { type: 'interact', active: false });

  const afterReinf = sim.buildSnapshot(baseNow + TACTICAL_REINFORCE_MS + 120);
  const wallState = afterReinf.destructibles.find((d) => d.id === softWall.id)!;
  assert.equal(wallState.reinforced, true, 'soft wall should be steel-reinforced');
  assert.equal(wallState.broken, false);
  const defSnap = afterReinf.players.find((p) => p.id === defId)!;
  assert.equal(defSnap.reinforcements, 1, 'defender should consume 1 of 2 reinforcements');

  // Standard breach charge explosion MUST NOT break a reinforced steel wall
  sim.triggerExplosion(wallCenterX, softWall.minY + 0.5, wallCenterZ, 3.2, null, 'breach', baseNow + 2000);
  const afterSoftBreach = sim.buildSnapshot(baseNow + 2050);
  const wallAfterSoft = afterSoftBreach.destructibles.find((d) => d.id === softWall.id)!;
  assert.equal(wallAfterSoft.broken, false, 'standard breach charge must be blocked by steel reinforcement');
  assert.ok(
    messages.some((m) => m.type === 'tactical_event' && m.kind === 'wall_reinforced_block'),
    'should broadcast wall_reinforced_block event'
  );

  // Thermic hard breach explosion MUST destroy a reinforced steel wall
  sim.triggerExplosion(wallCenterX, softWall.minY + 0.5, wallCenterZ, 3.2, null, 'thermic', baseNow + 2200);
  const afterThermic = sim.buildSnapshot(baseNow + 2250);
  const wallAfterThermic = afterThermic.destructibles.find((d) => d.id === softWall.id)!;
  assert.equal(wallAfterThermic.broken, true, 'thermic hard breach must destroy reinforced wall');
});

test('melee smashes window barricade in 1 hit and defender can re-barricade it', () => {
  const { sim } = createHarness('tactical');
  const defId = sim.joinPlayer(null, 'Barricader', 'crimson', 'tactical', 'rampart', { mapId: 'annex' });
  const map = sim.getMap();
  const win = map.boxes.find((b) => b.kind === 'glass')!;
  assert.ok(win, 'annex should have a glass/barricade window');

  const winW = win.maxX - win.minX;
  const winD = win.maxZ - win.minZ;
  const cx = (win.minX + win.maxX) / 2;
  const cy = (win.minY + win.maxY) / 2;
  const cz = (win.minZ + win.maxZ) / 2;
  const standX = winW >= winD ? cx : win.maxX + 0.85;
  const standZ = winW >= winD ? win.maxZ + 0.85 : cz;
  const dirX = cx - standX;
  const dirZ = cz - standZ;

  // 1-hit melee bash smashes barricade
  sim.handleClientMessage(defId, {
    type: 'melee',
    origin: [standX, cy, standZ],
    dir: [dirX, 0, dirZ],
  });
  const afterSmash = sim.buildSnapshot(Date.now() + 20);
  assert.equal(
    afterSmash.destructibles.find((d) => d.id === win.id)?.broken,
    true,
    'melee bash should smash window barricade in 1 hit'
  );

  // Defender holds F next to broken window to re-barricade it
  const t0 = Date.now() + 100;
  sim.handleClientMessage(defId, {
    type: 'state',
    x: standX,
    y: Math.max(0, win.minY - 0.8),
    z: standZ,
    yaw: 0,
    pitch: 0,
    vx: 0,
    vz: 0,
    weapon: 'pulse',
  });
  sim.handleClientMessage(defId, { type: 'interact', active: true });
  sim.step(t0);
  sim.step(t0 + TACTICAL_BARRICADE_MS + 100);
  sim.handleClientMessage(defId, { type: 'interact', active: false });

  const afterRebarricade = sim.buildSnapshot(t0 + TACTICAL_BARRICADE_MS + 120);
  assert.equal(
    afterRebarricade.destructibles.find((d) => d.id === win.id)?.broken,
    false,
    'defender should be able to re-barricade broken window'
  );
});

test('1-tap headshot kills immediately while body lethal triggers DBNO and teammate revive', () => {
  const { sim, messages } = createHarness('tactical');
  const attId = sim.joinPlayer(null, 'Shooter', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const defId = sim.joinPlayer(null, 'TargetDef', 'crimson', 'tactical', 'plate', { mapId: 'annex' });
  const medicId = sim.joinPlayer(null, 'MedicDef', 'crimson', 'tactical', 'mender', { mapId: 'annex' });

  // Advance cleanly into Action Phase
  const actionNow = Date.now() + TACTICAL_PREP_MS + 250;
  sim.step(actionNow);

  // Place players in a quiet far exterior corner away from bot engagement lanes
  sim.handleClientMessage(
    attId,
    {
      type: 'state',
      x: 34,
      y: 0,
      z: 34,
      yaw: 0,
      pitch: 0,
      vx: 0,
      vz: 0,
      weapon: 'pulse',
    },
    actionNow
  );
  sim.handleClientMessage(
    defId,
    {
      type: 'state',
      x: 34,
      y: 0,
      z: 31,
      yaw: Math.PI,
      pitch: 0,
      vx: 0,
      vz: 0,
      weapon: 'pulse',
    },
    actionNow
  );
  sim.handleClientMessage(
    medicId,
    {
      type: 'state',
      x: 35.2,
      y: 0,
      z: 31,
      yaw: Math.PI,
      pitch: 0,
      vx: 0,
      vz: 0,
      weapon: 'pulse',
    },
    actionNow
  );

  // Body shots until lethal -> should trigger DBNO (downed: true) since MedicDef is standing!
  const snapBefore = sim.buildSnapshot(actionNow + 10);
  const defBefore = snapBefore.players.find((p) => p.id === defId)!;
  assert.equal(defBefore.downed, false);

  // Fire pulse body shots at chest height (y = 0.9m) until target enters DBNO
  let t = actionNow + 100;
  for (let i = 0; i < 20; i++) {
    t += 180;
    sim.step(t);
    sim.handleClientMessage(
      attId,
      {
        type: 'shoot',
        origin: [34, 0.9, 34],
        dir: [0, 0, -1],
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
  assert.equal(afterRevive.hp, 50, 'revived player should recover to 50 HP');

  // Now fire a 1-tap Headshot (hitY = 1.62m >= 76% of standing height) -> instant elimination bypassing DBNO!
  const hsTime = t + 4000;
  sim.step(hsTime);
  // Make TargetDef stand up so head is at ~1.62m
  sim.handleClientMessage(
    defId,
    {
      type: 'state',
      x: 34,
      y: 0,
      z: 31,
      yaw: Math.PI,
      pitch: 0,
      vx: 0,
      vz: 0,
      weapon: 'pulse',
      crouching: false,
      prone: false,
    },
    hsTime
  );
  sim.handleClientMessage(
    attId,
    {
      type: 'shoot',
      origin: [34, 1.62, 34],
      dir: [0, 0, -1],
      weapon: 'pulse',
      ads: true,
    },
    hsTime
  );

  const afterHs = sim.buildSnapshot(hsTime + 20).players.find((p) => p.id === defId)!;
  assert.equal(afterHs.eliminated, true, '1-tap headshot should instantly eliminate target bypassing DBNO');
  assert.ok(
    messages.some((m) => m.type === 'elimination' && m.event.victimId === defId && m.event.headshot === true),
    'elimination event should record headshot: true'
  );
});

test('tactical yellow ping and security camera red-ping scan reveal enemies in snapshot', () => {
  const { sim } = createHarness('tactical');
  const attId = sim.joinPlayer(null, 'Recon1', 'cobalt', 'tactical', 'sonar', { mapId: 'annex' });
  const defId = sim.joinPlayer(null, 'Anchor1', 'crimson', 'tactical', 'plate', { mapId: 'annex' });

  sim.handleClientMessage(attId, { type: 'ping', x: 3.5, y: 1.2, z: -2.0, kind: 'yellow', label: 'BREACH HERE' });
  const snapPing = sim.buildSnapshot(Date.now() + 20);
  assert.ok(
    snapPing.tactical?.pings.some((p) => p.kind === 'yellow' && p.playerId === attId && p.label === 'BREACH HERE'),
    'yellow ping should appear in tactical snapshot'
  );

  sim.handleClientMessage(attId, { type: 'cam_scan', targetIds: [defId] });
  const snapScan = sim.buildSnapshot(Date.now() + 40);
  const scannedTarget = snapScan.players.find((p) => p.id === defId)!;
  assert.ok(scannedTarget.revealedUntil > Date.now(), 'cam_scan should reveal enemy player');
  assert.ok(
    snapScan.tactical?.pings.some((p) => p.kind === 'red' && p.playerId === attId),
    'cam_scan should place a red tactical ping'
  );
});
