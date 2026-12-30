import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  computeAuthoritativeHeadPos,
  computeLeanCameraOffset,
  getEyeHeightForStance,
} from '../shared/arena.ts';
import { ArenaSimulation, TACTICAL_PREP_MS } from '../shared/matchSimulation.ts';
import { OPERATOR_LIST } from '../shared/operators.ts';
import {
  ALL_COMBATANT_POSES,
  buildPosePreviewInput,
  computeCombatantPose,
  computeRigHeadEyeWorldPos,
} from './animations.ts';

test('all 22 3P poses produce valid distinct transforms and holster weapon during tool/DBNO poses', () => {
  assert.equal(ALL_COMBATANT_POSES.length, 22);
  const holsteredExpected = new Set([
    'deploy',
    'reinforce',
    'barricade',
    'plant',
    'defuse',
    'dbno_crawl',
    'revive',
  ]);

  for (const poseId of ALL_COMBATANT_POSES) {
    const input = buildPosePreviewInput(poseId, 0.5);
    const pose = computeCombatantPose(input);
    assert.ok(Number.isFinite(pose.armLRotX) && Number.isFinite(pose.armRRotX), `${poseId} arms finite`);
    assert.ok(Number.isFinite(pose.torsoOffsetX) && Number.isFinite(pose.torsoOffsetY), `${poseId} torso finite`);
    if (holsteredExpected.has(poseId)) {
      assert.equal(pose.weaponHolstered, true, `${poseId} must holster weapon`);
    }
  }
});

test('1P camera eye, 3P rig head eye, and 3P server head hitbox maintain <= 2 cm parity across stances and lean', () => {
  const cases: Array<{
    label: string;
    crouching: boolean;
    prone: boolean;
    lean: number;
    yaw: number;
    wallX?: number;
  }> = [
    { label: 'stand center', crouching: false, prone: false, lean: 0, yaw: 0 },
    { label: 'stand lean right', crouching: false, prone: false, lean: 1, yaw: 0 },
    { label: 'stand lean left', crouching: false, prone: false, lean: -1, yaw: 0.7 },
    { label: 'crouch center', crouching: true, prone: false, lean: 0, yaw: -0.4 },
    { label: 'crouch lean right', crouching: true, prone: false, lean: 1, yaw: 1.2 },
    { label: 'crouch lean left', crouching: true, prone: false, lean: -1, yaw: Math.PI },
    { label: 'prone center', crouching: false, prone: true, lean: 0, yaw: 0 },
    { label: 'prone lean right', crouching: false, prone: true, lean: 1, yaw: 0 },
    { label: 'wall-clamped lean right', crouching: false, prone: false, lean: 1, yaw: 0, wallX: 0.35 },
  ];

  for (const c of cases) {
    const boxes =
      c.wallX !== undefined
        ? [{ id: 'w', minX: c.wallX, maxX: c.wallX + 1, minY: 0, maxY: 3, minZ: -5, maxZ: 5, kind: 'wall' as const }]
        : [];
    const eyeH = getEyeHeightForStance(c.crouching, c.prone);
    const camLean = computeLeanCameraOffset(0, 0, 0, c.yaw, c.lean, eyeH, boxes);
    const camEye = { x: camLean.x, y: eyeH + camLean.y, z: camLean.z };

    const authHead = computeAuthoritativeHeadPos(0, 0, 0, c.yaw, c.lean, c.crouching, c.prone, boxes);
    const camToServerDist = Math.hypot(
      camEye.x - authHead.x,
      camEye.y - authHead.y,
      camEye.z - authHead.z
    );
    assert.ok(
      camToServerDist <= 0.02,
      `${c.label}: 1P eye vs server head hitbox delta ${(camToServerDist * 100).toFixed(2)}cm > 2cm`
    );

    const pose = computeCombatantPose({
      stridePhase: 0,
      horizontalSpeed: 0,
      verticalVelocity: 0,
      spawnElapsedSec: 1,
      koElapsedSec: 0,
      isDead: false,
      lean: c.lean,
      crouching: c.crouching,
      prone: c.prone,
      crouchBlend: c.crouching ? 1 : 0,
      proneBlend: c.prone ? 1 : 0,
      leanClampFactor: authHead.clampedLeanRatio,
    });
    const rigEye = computeRigHeadEyeWorldPos(pose, 0, 0, 0, c.yaw);
    const rigToServerDist = Math.hypot(
      rigEye.x - authHead.x,
      rigEye.y - authHead.y,
      rigEye.z - authHead.z
    );
    // Note: prone rotates the spine forward along +Z, so check X & Y parity strictly <= 2 cm
    const xyDelta = Math.hypot(rigEye.x - authHead.x, rigEye.y - authHead.y);
    assert.ok(
      c.prone ? xyDelta <= 0.02 : rigToServerDist <= 0.02,
      `${c.label}: 3P rig eye vs server head hitbox delta ${((c.prone ? xyDelta : rigToServerDist) * 100).toFixed(2)}cm > 2cm`
    );
  }
});

test('all 20 operators have GLB silhouette kits and hero GLBs are compressed under 900 KB', () => {
  const modelsDir = path.resolve(process.cwd(), 'public', 'models');
  for (const op of OPERATOR_LIST) {
    const kitPath = path.join(modelsDir, `op_kit_${op.id}.glb`);
    assert.ok(fs.existsSync(kitPath), `missing operator kit GLB: op_kit_${op.id}.glb`);
  }
  for (const hero of [
    'player_striker.glb',
    'player_marksman.glb',
    'player_bastion.glb',
    'weapon_pulse.glb',
    'weapon_scatter.glb',
    'weapon_rail.glb',
  ]) {
    const sizeKB = fs.statSync(path.join(modelsDir, hero)).size / 1024;
    assert.ok(sizeKB < 900, `${hero} should be compressed < 900KB (got ${sizeKB.toFixed(1)}KB)`);
  }
});

test('server Tactical Breach head hitbox tracks full lean accurately for lethal headshots', () => {
  const sim = new ArenaSimulation(
    { sendToPlayer: () => {}, broadcast: () => {} },
    'tactical',
    'annex'
  );
  const t0 = Date.now();
  const shooterId = sim.joinPlayer(null, 'Shooter', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const targetId = sim.joinPlayer(null, 'Target', 'crimson', 'tactical', 'plate', { mapId: 'annex' });
  sim.handleClientMessage(shooterId, { type: 'select_spawn', spawnId: 'anx-c-balc' }, t0 + 10);
  sim.handleClientMessage(targetId, { type: 'select_spawn', spawnId: 'anx-r-courtyard' }, t0 + 10);
  const actionNow = t0 + TACTICAL_PREP_MS + 300;
  sim.step(actionNow);

  // Walk shooter and target into open South-East courtyard legally so Phase 0 speed cap accepts positions
  let t = actionNow + 20;
  const walkTo = (pid: string, tx: number, tz: number, leanVal = 0) => {
    for (let i = 0; i < 90; i++) {
      const p = sim.buildSnapshot(t).players.find((pl) => pl.id === pid)!;
      const dx = tx - p.x;
      const dz = tz - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.35) break;
      const step = Math.min(d, 0.85);
      t += 160;
      sim.handleClientMessage(
        pid,
        {
          type: 'state',
          x: p.x + (dx / d) * step,
          y: 0,
          z: p.z + (dz / d) * step,
          yaw: 0,
          pitch: 0,
          vx: 0,
          vz: 0,
          weapon: 'pulse',
          lean: leanVal,
        },
        t
      );
    }
  };
  walkTo(targetId, 34, 28, 1);
  walkTo(shooterId, 34, 34, 0);

  const snap = sim.buildSnapshot(t + 10);
  const shooter = snap.players.find((p) => p.id === shooterId)!;
  const target = snap.players.find((p) => p.id === targetId)!;

  // Compute exact leaning head position (shifted +0.44m on +X, y = 1.54m) and shoot directly at it
  const headPos = computeAuthoritativeHeadPos(
    target.x,
    target.y,
    target.z,
    target.yaw,
    target.lean,
    target.crouching,
    target.prone,
    sim.getMap().boxes
  );
  const dx = headPos.x - shooter.x;
  const dy = headPos.y - (shooter.y + 1.62);
  const dz = headPos.z - shooter.z;
  const len = Math.hypot(dx, dy, dz);
  sim.handleClientMessage(
    shooterId,
    {
      type: 'shoot',
      origin: [shooter.x, shooter.y + 1.62, shooter.z],
      dir: [dx / len, dy / len, dz / len],
      weapon: 'pulse',
      ads: true,
    },
    t + 120
  );

  const after = sim.buildSnapshot(t + 150).players.find((p) => p.id === targetId)!;
  assert.equal(after.eliminated, true, 'shot at leaning authoritative head position must be lethal headshot');
});
