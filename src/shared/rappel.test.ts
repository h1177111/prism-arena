import assert from 'node:assert/strict';
import test from 'node:test';
import { MAP_DEFINITIONS } from './maps.ts';
import { ArenaSimulation, TACTICAL_PREP_MS } from './matchSimulation.ts';
import {
  RAPPEL_ATTACH_CHANNEL_MS,
  RAPPEL_CANCEL_RECOVERY_MS,
  RAPPEL_CORNER_WRAP_MS,
  RAPPEL_CREST_OVER_MS,
  RAPPEL_INVERT_TRANSITION_MS,
  RAPPEL_PITCH_CONE_RAD,
  RAPPEL_SPRINT_SPEED,
  RAPPEL_WALK_SPEED,
  RAPPEL_WINDOW_ENTRY_MS,
  RAPPEL_YAW_CONE_RAD,
  clampRappelLook,
  computeCornerWrapDurationMs,
  findAlignedRappelWindow,
  findCornerWrapTarget,
  findRappelCandidate,
  getRappelWallBasis,
  mapRappelInputs,
  resolveRappelAttachCancel,
  sampleRappelTransition,
  stepRappelPlanarMovement,
  wrapAngleRad,
} from './rappel.ts';
import type { ServerMessage } from './types.ts';

function createTacticalSim() {
  const messages: ServerMessage[] = [];
  const sim = new ArenaSimulation(
    {
      broadcast: (m) => messages.push(m),
      sendToPlayer: (_pid, m) => messages.push(m),
    },
    'tactical',
    'annex'
  );
  return { sim, messages };
}

function walkTo(
  sim: ArenaSimulation,
  playerId: string,
  tx: number,
  ty: number,
  tz: number,
  startNow: number
): number {
  let t = startNow;
  const snap0 = sim.buildSnapshot(t);
  const p0 = snap0.players.find((p) => p.id === playerId)!;
  const dist = Math.hypot(tx - p0.x, tz - p0.z);
  const steps = Math.max(1, Math.ceil(dist / 1.1));
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    t += 200;
    sim.handleClientMessage(
      playerId,
      {
        type: 'state',
        x: p0.x + (tx - p0.x) * f,
        y: p0.y + (ty - p0.y) * f,
        z: p0.z + (tz - p0.z) * f,
        yaw: 0,
        pitch: 0,
        vx: 0,
        vz: 0,
        weapon: 'pulse',
      },
      t
    );
  }
  return t;
}

test('rappel anchor validation requires proximity and facing exterior wall or rooftop drop-in edge', () => {
  const annex = MAP_DEFINITIONS.annex;
  const westAnchor = annex.rappels[0]!; // anx-rap-w1 at x=-23.1, z=-3.5, normal=(-1,0)
  const basis = getRappelWallBasis(westAnchor);

  // Standing next to West wall facing East (into the wall) -> valid ground_up candidate
  const valid = findRappelCandidate(
    westAnchor.x,
    0,
    westAnchor.z,
    basis.wallFacingYaw,
    annex.rappels,
    annex.buildingBounds
  );
  assert.ok(valid, 'facing exterior climbable wall must detect rappel candidate');
  assert.equal(valid!.mode, 'ground_up');
  assert.equal(valid!.prompt, 'HOLD [SPACE] TO RAPPEL');

  // Facing directly away from the wall -> rejected
  const facingAway = findRappelCandidate(
    westAnchor.x,
    0,
    westAnchor.z,
    wrapAngleRad(basis.wallFacingYaw + Math.PI),
    annex.rappels,
    annex.buildingBounds
  );
  assert.equal(facingAway, null, 'facing away from exterior wall must not trigger rappel');

  // Standing far out in courtyard -> rejected
  const farAway = findRappelCandidate(
    -34,
    0,
    0,
    basis.wallFacingYaw,
    annex.rappels,
    annex.buildingBounds
  );
  assert.equal(farAway, null, 'distant position must not detect rappel candidate');

  // Standing at rooftop edge looking outward -> valid roof_drop candidate
  const roofDrop = findRappelCandidate(
    westAnchor.topX,
    westAnchor.topY,
    westAnchor.topZ,
    wrapAngleRad(basis.wallFacingYaw + Math.PI),
    annex.rappels,
    annex.buildingBounds
  );
  assert.ok(roofDrop, 'facing outward at rooftop drop-in edge must detect roof_drop candidate');
  assert.equal(roofDrop!.mode, 'roof_drop');
});

test('rappel early cancel anti-exploit enforces 0.25s recovery and zero upward boost client and server', () => {
  assert.equal(RAPPEL_ATTACH_CHANNEL_MS, 850);
  const cancel = resolveRappelAttachCancel(1000, 4.2);
  assert.equal(cancel.recoveryUntil, 1000 + RAPPEL_CANCEL_RECOVERY_MS);
  assert.equal(cancel.clampedVy, 0, 'early cancel must never retain upward velocity');
  assert.equal(cancel.verticalBoost, 0);

  // Server anti-exploit: mid-wall detach must not grant upward elevation boost
  const { sim } = createTacticalSim();
  const pid = sim.joinPlayer(null, 'RappelAntiExploit', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  let now = Date.now() + 500;
  sim.step(now);
  now += TACTICAL_PREP_MS + 150;
  sim.step(now);

  const anchor = sim.getMap().rappels[0]!;
  now = walkTo(sim, pid, anchor.x, anchor.bottomY, anchor.z, now + 50);

  // Attach and climb to mid-wall (y = 1.6)
  for (const targetY of [0.8, 1.6]) {
    now += 240;
    sim.handleClientMessage(
      pid,
      {
        type: 'state',
        x: anchor.x,
        y: targetY,
        z: anchor.z,
        yaw: 0,
        pitch: 0,
        vx: 0,
        vz: 0,
        weapon: 'pulse',
        rappelling: true,
        rappelAnchorId: anchor.id,
      },
      now
    );
  }
  const midWall = sim.buildSnapshot(now + 10).players.find((p) => p.id === pid)!;
  assert.equal(midWall.rappelling, true);

  // Detach mid-wall while requesting an illegal upward boost (+1.2m) -> clamped to <= midWall.y!
  now += 100;
  sim.handleClientMessage(
    pid,
    {
      type: 'state',
      x: anchor.x,
      y: midWall.y + 1.2,
      z: anchor.z,
      yaw: 0,
      pitch: 0,
      vx: 0,
      vz: 0,
      weapon: 'pulse',
      rappelling: false,
      rappelAnchorId: null,
    },
    now
  );
  const afterCancel = sim.buildSnapshot(now + 10).players.find((p) => p.id === pid)!;
  assert.equal(afterCancel.rappelling, false);
  assert.ok(
    afterCancel.y <= midWall.y + 0.001,
    `mid-wall detach must grant ZERO upward boost (before=${midWall.y}, after=${afterCancel.y})`
  );
});

test('planar wall movement climbs/traverses smoothly without snap-back and clamps look cone to ±85°/±75°', () => {
  const annex = MAP_DEFINITIONS.annex;
  const anchor = annex.rappels[0]!; // West wall

  // Walk right for 0.5s -> moves ~1.4m along wall (+Z), never snaps back when input stops
  const walkStep = stepRappelPlanarMovement({
    px: anchor.x,
    py: 1.5,
    pz: anchor.z,
    anchor,
    buildingBounds: annex.buildingBounds,
    moveFwd: 1,
    moveRight: 1,
    sprinting: false,
    ads: false,
    inverted: false,
    dt: 0.5,
  });
  assert.ok(Math.abs(walkStep.horizSpeed - RAPPEL_WALK_SPEED) < 0.05);
  assert.ok(Math.abs(walkStep.vertSpeed - RAPPEL_WALK_SPEED) < 0.05);
  assert.equal(walkStep.wallSprinting, false);

  // Stop input -> stays in place (NO snap-back to anchor.z!)
  const holdStep = stepRappelPlanarMovement({
    px: walkStep.x,
    py: walkStep.y,
    pz: walkStep.z,
    anchor,
    buildingBounds: annex.buildingBounds,
    moveFwd: 0,
    moveRight: 0,
    sprinting: false,
    ads: false,
    inverted: false,
    dt: 0.25,
  });
  assert.equal(holdStep.z, walkStep.z, 'releasing A/D must not snap back to anchor center');

  // Shift wall-sprint moves at 4.4 m/s
  const sprintStep = stepRappelPlanarMovement({
    px: holdStep.x,
    py: holdStep.y,
    pz: holdStep.z,
    anchor,
    buildingBounds: annex.buildingBounds,
    moveFwd: 0,
    moveRight: 1,
    sprinting: true,
    ads: false,
    inverted: false,
    dt: 0.5,
  });
  assert.equal(sprintStep.wallSprinting, true);
  assert.ok(Math.abs(sprintStep.horizSpeed - RAPPEL_SPRINT_SPEED) < 0.05);

  // Look cone clamped to ±85° yaw and ±75° pitch
  const basis = getRappelWallBasis(anchor);
  const clamped = clampRappelLook(basis.wallFacingYaw + 2.4, 2.0, anchor);
  assert.ok(
    Math.abs(wrapAngleRad(clamped.yaw - basis.wallFacingYaw) - RAPPEL_YAW_CONE_RAD) < 1e-4,
    'yaw must clamp to +85° cone'
  );
  assert.ok(Math.abs(clamped.pitch - RAPPEL_PITCH_CONE_RAD) < 1e-4, 'pitch must clamp to +75°');
});

test('90° exterior corner wrap, 0.7s rooftop crest-over, and 0.60s inverted toggle align smoothly', () => {
  const annex = MAP_DEFINITIONS.annex;
  const westAnchor = annex.rappels[0]!; // West wall, right = +Z (South)

  // Moving South (-Z is left, +Z is right on West wall) to SW corner finds South facade anchor
  const wrap = findCornerWrapTarget(
    westAnchor.x,
    17.15,
    westAnchor,
    1,
    annex.rappels,
    annex.buildingBounds
  );
  assert.ok(wrap, 'reaching SW corner on Annex West wall must find South perpendicular anchor');
  assert.equal(wrap!.targetAnchor.normalZ, 1, 'wrapped anchor must face South (+Z)');

  // Corner wrap transition samples continuous 1.0s arc
  const midWrap = sampleRappelTransition(
    {
      kind: 'corner_wrap',
      startedAt: 1000,
      durationMs: RAPPEL_CORNER_WRAP_MS,
      startX: westAnchor.x,
      startY: 2.0,
      startZ: 17.15,
      ctrlX: wrap!.cornerX,
      ctrlY: 2.0,
      ctrlZ: wrap!.cornerZ,
      endX: wrap!.endX,
      endY: 2.0,
      endZ: wrap!.endZ,
      startYaw: getRappelWallBasis(westAnchor).wallFacingYaw,
      endYaw: wrap!.endYaw,
      anchorId: westAnchor.id,
      targetAnchorId: wrap!.targetAnchor.id,
      rollDir: 1,
    },
    1500
  );
  assert.equal(midWrap.done, false);
  assert.ok(midWrap.weaponTuck > 0.3);

  // Rooftop crest-over arcs cleanly over 0.7s
  const midCrest = sampleRappelTransition(
    {
      kind: 'crest_over',
      startedAt: 2000,
      durationMs: RAPPEL_CREST_OVER_MS,
      startX: westAnchor.x,
      startY: westAnchor.topY,
      startZ: westAnchor.z,
      ctrlX: (westAnchor.x + westAnchor.topX) * 0.5,
      ctrlY: westAnchor.topY + 0.52,
      ctrlZ: westAnchor.z,
      endX: westAnchor.topX,
      endY: westAnchor.topY,
      endZ: westAnchor.topZ,
      startYaw: 0,
      endYaw: 0,
      anchorId: westAnchor.id,
    },
    2350
  );
  assert.ok(midCrest.y > westAnchor.topY, 'crest-over should lift over parapet lip');

  // Inverted screen-space input alignment (0.60s transition constant)
  assert.equal(RAPPEL_INVERT_TRANSITION_MS, 600);
  const invMapped = mapRappelInputs(1, 1, 12, -8, true);
  assert.equal(invMapped.climbInput, 1, 'W still climbs up when inverted');
  assert.equal(invMapped.strafeInput, -1, 'D aligns to screen-right when inverted');
  assert.equal(invMapped.lookDx, -12, 'horizontal mouse look aligns to screen-space when inverted');
  assert.equal(invMapped.lookDy, 8, 'vertical mouse look aligns to screen-space when inverted');
});

test('feet-first window breach entry swings through in 0.95s and triggers planted window hot-breach on server', () => {
  const annex = MAP_DEFINITIONS.annex;
  const westAnchor = annex.rappels[0]!;
  // Align right outside 2F West window anx-glass-2fw (minX=-19.8, minY=3.8, maxY=6.4, minZ=-3, maxZ=3)
  const aligned = findAlignedRappelWindow(
    westAnchor.x,
    3.6,
    0,
    westAnchor,
    annex.boxes,
    new Set(),
    annex.ramps
  );
  assert.ok(aligned, 'operator suspended outside 2F West window must detect aligned window');
  assert.equal(aligned!.box.id, 'anx-glass-2fw');
  assert.equal(aligned!.intact, true);

  // Sample 0.85s push-off -> forward smash -> landing
  const basis = getRappelWallBasis(westAnchor);
  const entryTr = {
    kind: 'window_entry' as const,
    startedAt: 5000,
    durationMs: RAPPEL_WINDOW_ENTRY_MS,
    startX: westAnchor.x,
    startY: 3.6,
    startZ: 0,
    ctrlX: westAnchor.x + basis.nx * 0.85,
    ctrlY: 3.74,
    ctrlZ: 0,
    endX: aligned!.landX,
    endY: aligned!.landY,
    endZ: aligned!.landZ,
    startYaw: basis.wallFacingYaw,
    endYaw: basis.wallFacingYaw,
    anchorId: westAnchor.id,
    windowId: aligned!.box.id,
    impactFired: false,
  };
  const pushOff = sampleRappelTransition(entryTr, 5150);
  assert.ok(pushOff.x < westAnchor.x, 'phase 1 must push backward off the exterior wall');
  assert.equal(pushOff.shouldTriggerImpact, false);

  const smash = sampleRappelTransition(entryTr, 5450);
  assert.equal(smash.shouldTriggerImpact, true, 'phase 2 surge must trigger barricade impact');

  const landed = sampleRappelTransition(
    { ...entryTr, impactFired: true },
    5000 + RAPPEL_WINDOW_ENTRY_MS + 10
  );
  assert.equal(landed.done, true);
  assert.equal(landed.x, aligned!.landX);

  // Server hot-breach test: plant breach charge on window while rappelling, then execute window_entry!
  const { sim, messages } = createTacticalSim();
  const pid = sim.joinPlayer(null, 'HotBreacher', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  let now = Date.now() + 500;
  sim.step(now);
  now += TACTICAL_PREP_MS + 150;
  sim.step(now);

  now = walkTo(sim, pid, westAnchor.x, 0, westAnchor.z, now + 50);
  for (const targetY of [1.2, 2.4, 3.6]) {
    now += 280;
    sim.handleClientMessage(
      pid,
      {
        type: 'state',
        x: westAnchor.x,
        y: targetY,
        z: 0,
        yaw: basis.wallFacingYaw,
        pitch: 0,
        vx: 0,
        vz: 0,
        weapon: 'pulse',
        rappelling: true,
        rappelAnchorId: westAnchor.id,
      },
      now
    );
  }

  // Deploy breach charge onto exterior 2F window while rappelling
  now += 100;
  sim.handleClientMessage(
    pid,
    {
      type: 'breach_charge',
      origin: [westAnchor.x, 3.6 + 1.5, 0],
      dir: [1, 0, 0],
    },
    now
  );
  const snapWithCharge = sim.buildSnapshot(now + 10);
  assert.ok(
    snapWithCharge.gadgets.some((g) => g.ownerId === pid && g.kind === 'breach_charge' && g.y > 3.0),
    'breach charge planted on rappel must stick at elevated 2F window height'
  );

  // Execute window_entry -> triggers hot-breach explosion + shatters window + lands inside safely!
  now += 120;
  sim.handleClientMessage(
    pid,
    { type: 'rappel_action', action: 'window_entry', windowId: 'anx-glass-2fw' },
    now
  );
  const snapAfter = sim.buildSnapshot(now + 20);
  const meAfter = snapAfter.players.find((p) => p.id === pid)!;
  assert.equal(meAfter.rappelling, false);
  assert.equal(meAfter.eliminated, false, 'hot-breach self-blast protection keeps breacher alive');
  assert.equal(snapAfter.destructibles.find((d) => d.id === 'anx-glass-2fw')?.broken, true);
  assert.ok(messages.some((m) => m.type === 'explosion'), 'window hot-breach must trigger planted charge explosion');
});

test('per-50ms continuity audit: corner wrap, rooftop crest-over, and window breach swing-in stay smooth across all 6 maps', () => {
  let wrapsAudited = 0;
  let crestsAudited = 0;
  let winEntriesAudited = 0;

  for (const [mapId, mapDef] of Object.entries(MAP_DEFINITIONS)) {
    for (const anchor of mapDef.rappels) {
      const basis = getRappelWallBasis(anchor);

      // 1. Rooftop crest-over continuity
      const crestTr = {
        kind: 'crest_over' as const,
        startedAt: 1000,
        durationMs: RAPPEL_CREST_OVER_MS,
        startX: anchor.x,
        startY: anchor.topY,
        startZ: anchor.z,
        ctrlX: (anchor.x + anchor.topX) * 0.5,
        ctrlY: anchor.topY + 0.52,
        ctrlZ: (anchor.z + anchor.topZ) * 0.5,
        endX: anchor.topX,
        endY: anchor.topY,
        endZ: anchor.topZ,
        startYaw: basis.wallFacingYaw,
        endYaw: basis.wallFacingYaw,
        anchorId: anchor.id,
      };
      let prevCrest = sampleRappelTransition(crestTr, 1000);
      for (let ms = 50; ms <= crestTr.durationMs + 49; ms += 50) {
        const s = sampleRappelTransition(crestTr, 1000 + Math.min(ms, crestTr.durationMs));
        const dxz = Math.hypot(s.x - prevCrest.x, s.z - prevCrest.z);
        const dy = Math.abs(s.y - prevCrest.y);
        assert.ok(
          dxz <= 0.58,
          `${mapId}/${anchor.id} crest_over dxz spike at ${ms}ms: ${dxz.toFixed(3)}m`
        );
        assert.ok(
          dy <= 0.45,
          `${mapId}/${anchor.id} crest_over dy spike at ${ms}ms: ${dy.toFixed(3)}m`
        );
        prevCrest = s;
        if (s.done) break;
      }
      crestsAudited++;

      // 2. Corner wrap continuity
      for (const dir of [-1, 1] as const) {
        const wrap = findCornerWrapTarget(
          anchor.x,
          anchor.z,
          anchor,
          dir,
          mapDef.rappels,
          mapDef.buildingBounds
        );
        if (!wrap) continue;
        const wrapTr = {
          kind: 'corner_wrap' as const,
          startedAt: 2000,
          durationMs: computeCornerWrapDurationMs(
            anchor.x,
            anchor.z,
            wrap.cornerX,
            wrap.cornerZ,
            wrap.endX,
            wrap.endZ
          ),
          startX: anchor.x,
          startY: 2.0,
          startZ: anchor.z,
          ctrlX: wrap.cornerX,
          ctrlY: 2.0,
          ctrlZ: wrap.cornerZ,
          endX: wrap.endX,
          endY: 2.0,
          endZ: wrap.endZ,
          startYaw: basis.wallFacingYaw,
          endYaw: wrap.endYaw,
          anchorId: anchor.id,
          targetAnchorId: wrap.targetAnchor.id,
          rollDir: dir,
        };
        let prevWrap = sampleRappelTransition(wrapTr, 2000);
        for (let ms = 50; ms <= wrapTr.durationMs + 49; ms += 50) {
          const s = sampleRappelTransition(wrapTr, 2000 + Math.min(ms, wrapTr.durationMs));
          const dxz = Math.hypot(s.x - prevWrap.x, s.z - prevWrap.z);
          const dy = Math.abs(s.y - prevWrap.y);
          assert.ok(
            dxz <= 0.58,
            `${mapId}/${anchor.id} corner_wrap dxz spike at ${ms}ms: ${dxz.toFixed(3)}m`
          );
          assert.ok(
            dy <= 0.45,
            `${mapId}/${anchor.id} corner_wrap dy spike at ${ms}ms: ${dy.toFixed(3)}m`
          );
          prevWrap = s;
          if (s.done) break;
        }
        wrapsAudited++;
      }

      // 3. Window breach entry continuity (check aligned exterior windows along facade)
      for (const box of mapDef.boxes) {
        if (box.kind !== 'glass' && box.kind !== 'barricade') continue;
        const cx = (box.minX + box.maxX) * 0.5;
        const cz = (box.minZ + box.maxZ) * 0.5;
        const lat = (cx - anchor.x) * basis.rightX + (cz - anchor.z) * basis.rightZ;
        const px = anchor.x + basis.rightX * lat;
        const pz = anchor.z + basis.rightZ * lat;
        const py = Math.max(anchor.bottomY, Math.min(anchor.topY, box.minY - 0.1));
        const aligned = findAlignedRappelWindow(px, py, pz, anchor, mapDef.boxes, new Set(), mapDef.ramps);
        if (!aligned || aligned.box.id !== box.id) continue;

        for (const pushOff of [0.55, 0.85]) {
          const winTr = {
            kind: 'window_entry' as const,
            startedAt: 5000,
            durationMs: RAPPEL_WINDOW_ENTRY_MS,
            startX: px,
            startY: py,
            startZ: pz,
            ctrlX: px + basis.nx * pushOff,
            ctrlY: py + 0.14,
            ctrlZ: pz + basis.nz * pushOff,
            endX: aligned.landX,
            endY: aligned.landY,
            endZ: aligned.landZ,
            startYaw: basis.wallFacingYaw,
            endYaw: basis.wallFacingYaw,
            anchorId: anchor.id,
            windowId: aligned.box.id,
            impactFired: false,
          };
          let prevWin = sampleRappelTransition(winTr, 5000);
          let impactCount = 0;
          for (let ms = 50; ms <= winTr.durationMs + 49; ms += 50) {
            const s = sampleRappelTransition(winTr, 5000 + Math.min(ms, winTr.durationMs));
            if (s.shouldTriggerImpact) {
              winTr.impactFired = true;
              impactCount++;
            }
            const dxz = Math.hypot(s.x - prevWin.x, s.z - prevWin.z);
            const dy = Math.abs(s.y - prevWin.y);
            assert.ok(
              dxz <= 0.72,
              `${mapId}/${box.id} window_entry (pushOff=${pushOff}) dxz spike at ${ms}ms: ${dxz.toFixed(3)}m`
            );
            assert.ok(
              dy <= 0.45,
              `${mapId}/${box.id} window_entry (pushOff=${pushOff}) dy spike at ${ms}ms: ${dy.toFixed(3)}m`
            );
            prevWin = s;
            if (s.done) break;
          }
          assert.equal(impactCount, 1, `${mapId}/${box.id} window_entry must trigger impact exactly once`);
          winEntriesAudited++;
        }
      }
    }
  }

  assert.ok(crestsAudited >= 20, `expected >= 20 crest-overs audited, got ${crestsAudited}`);
  assert.ok(wrapsAudited >= 10, `expected >= 10 corner wraps audited, got ${wrapsAudited}`);
  assert.ok(winEntriesAudited >= 6, `expected >= 6 window entries audited, got ${winEntriesAudited}`);
});
