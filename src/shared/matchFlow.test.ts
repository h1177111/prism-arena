import test from 'node:test';
import assert from 'node:assert/strict';
import { groundHeightAt } from './arena.ts';
import { MAP_DEFINITIONS } from './maps.ts';
import {
  ArenaSimulation,
  TACTICAL_ACTION_MS,
  TACTICAL_DEFUSE_MS,
  TACTICAL_DETONATE_MS,
  TACTICAL_OVERTIME_TARGET_ROUNDS,
  TACTICAL_PLANT_MS,
  TACTICAL_PREP_MS,
  TACTICAL_ROUND_END_MS,
  TACTICAL_TARGET_ROUNDS,
  TACTICAL_TEAM_SIZE,
  TARGET_TEAM_SIZE,
} from './matchSimulation.ts';
import type { ServerMessage } from './types.ts';

function createSim(mode: 'tactical' | 'classic' = 'tactical') {
  const sent: ServerMessage[] = [];
  const sim = new ArenaSimulation(
    {
      sendToPlayer: (_id, msg) => sent.push(msg),
      broadcast: (msg) => sent.push(msg),
    },
    mode,
    'annex'
  );
  return { sim, sent };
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

test('Phase 1 constants: 5v5 Tactical vs 8v8 Classic and 45/180/7/7/45 timers', () => {
  assert.equal(TACTICAL_TEAM_SIZE, 5);
  assert.equal(TARGET_TEAM_SIZE, 8);
  assert.equal(TACTICAL_TARGET_ROUNDS, 4);
  assert.equal(TACTICAL_OVERTIME_TARGET_ROUNDS, 5);
  assert.equal(TACTICAL_PREP_MS, 45000);
  assert.equal(TACTICAL_ACTION_MS, 180000);
  assert.equal(TACTICAL_PLANT_MS, 7000);
  assert.equal(TACTICAL_DEFUSE_MS, 7000);
  assert.equal(TACTICAL_DETONATE_MS, 45000);

  const { sim: tacSim } = createSim('tactical');
  tacSim.joinPlayer(null, 'TacLead', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const tacSnap = tacSim.buildSnapshot();
  assert.equal(tacSnap.players.length, 10, 'Tactical Breach must be 5v5 (10 combatants)');
  assert.equal(tacSnap.players.filter((p) => p.team === 'cobalt').length, 5);
  assert.equal(tacSnap.players.filter((p) => p.team === 'crimson').length, 5);

  const { sim: clsSim } = createSim('classic');
  clsSim.joinPlayer(null, 'ClsLead', 'cobalt', 'classic', 'cinder', { mapId: 'annex' });
  assert.equal(clsSim.buildSnapshot().players.length, 16, 'Classic Skirmish must remain 8v8 (16 combatants)');
});

test('Lobby flows Map Vote -> Operator Ban -> Site/Loadout/Spawn Pick -> Live with mid-prep repick lock', () => {
  const { sim } = createSim('tactical');
  const atkId = sim.joinPlayer(null, 'AtkLead', 'cobalt', 'tactical', 'cinder', {
    mapId: 'annex',
    useSiegeLobby: true,
  });
  const defId = sim.joinPlayer(null, 'DefLead', 'crimson', 'tactical', 'plate', {
    mapId: 'annex',
    useSiegeLobby: true,
  });

  const t0 = Date.now() + 500;
  assert.equal(sim.buildSnapshot(t0).lobby.stage, 'map_vote');

  // Vote map -> transitions to operator_ban
  sim.handleClientMessage(atkId, { type: 'vote_map', mapId: 'annex', lockNow: true }, t0 + 20);
  assert.equal(sim.buildSnapshot(t0 + 30).lobby.stage, 'operator_ban');

  // Cast ban votes & lock -> bans chosen operators and enters deploy_select
  sim.handleClientMessage(atkId, { type: 'ban_operator', operatorId: 'static' }, t0 + 40);
  sim.handleClientMessage(defId, { type: 'ban_operator', operatorId: 'bulwark', lockNow: true }, t0 + 50);

  let snap = sim.buildSnapshot(t0 + 60);
  assert.equal(snap.lobby.stage, 'deploy_select');
  assert.ok(snap.lobby.bannedOperators.includes('static'), 'static should be banned');
  assert.ok(snap.lobby.bannedOperators.includes('bulwark'), 'bulwark should be banned');

  // Picking a banned operator is rejected
  sim.handleClientMessage(atkId, { type: 'select_operator', operatorId: 'bulwark' }, t0 + 70);
  assert.notEqual(
    sim.buildSnapshot(t0 + 75).players.find((p) => p.id === atkId)?.operatorId,
    'bulwark',
    'Banned operator must be rejected'
  );

  // Defender votes for 2F site pair & picks loadout; attacker picks loadout & spawn
  sim.handleClientMessage(defId, { type: 'select_site', pairId: 'anx-pair-2f' }, t0 + 80);
  sim.handleClientMessage(atkId, { type: 'select_loadout', weapon: 'scatter', secondaryGadget: 'hard_breach_charge' }, t0 + 85);
  sim.handleClientMessage(defId, { type: 'select_loadout', weapon: 'scatter', secondaryGadget: 'impact_charge' }, t0 + 85);
  sim.handleClientMessage(atkId, { type: 'ready_deploy' }, t0 + 90);

  snap = sim.buildSnapshot(t0 + 100);
  assert.equal(snap.lobby.stage, 'live');
  assert.equal(snap.tactical?.activeSitePairId, 'anx-pair-2f');
  const atkMe = snap.players.find((p) => p.id === atkId)!;
  assert.equal(atkMe.weapon, 'scatter');
  assert.equal(atkMe.secondaryGadget, 'hard_breach_charge');

  // Mid-prep attacker repick allowed early in prep, locked in final 2s
  sim.handleClientMessage(atkId, { type: 'select_operator', operatorId: 'sonar' }, t0 + 2000);
  assert.equal(sim.buildSnapshot(t0 + 2010).players.find((p) => p.id === atkId)?.operatorId, 'sonar');

  const latePrep = t0 + 90 + TACTICAL_PREP_MS - 1000;
  assert.equal(sim.buildSnapshot(latePrep).tactical?.repickLocked, true);
  sim.handleClientMessage(atkId, { type: 'select_operator', operatorId: 'cinder' }, latePrep);
  assert.equal(
    sim.buildSnapshot(latePrep + 10).players.find((p) => p.id === atkId)?.operatorId,
    'sonar',
    'Attacker operator swap must be locked in final 2s of prep'
  );
});

test('Hidden bomb sites stay hidden from attackers until LOS discovery; defuser carrier drop/pickup & interrupt', () => {
  const { sim, sent } = createSim('tactical');
  const t0 = Date.now();
  const atk1 = sim.joinPlayer(null, 'Carrier', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  const atk2 = sim.joinPlayer(null, 'Escort', 'cobalt', 'tactical', 'sonar', { mapId: 'annex' });
  sim.step(t0 + 20);

  // Before discovery: attackers see activeSites: [], defenders see both sites
  const atkViewBefore = sim.buildSnapshotForPlayer(atk1, t0 + 30);
  assert.equal(atkViewBefore.tactical?.objectivesDiscovered, false);
  assert.equal(atkViewBefore.tactical?.activeSites.length, 0, 'Hidden sites must not be sent to attackers before discovery');

  const defBot = sim.buildSnapshot(t0 + 30).players.find((p) => p.team === 'crimson')!;
  const defView = sim.buildSnapshotForPlayer(defBot.id, t0 + 30);
  assert.equal(defView.tactical?.activeSites.length, 2, 'Defenders always know their bomb site pair');

  // Verify defuser carrier assigned to atk1; atk2 cannot plant without defuser
  assert.equal(atkViewBefore.tactical?.defuserCarrierId, atk1);

  const actionAt = t0 + TACTICAL_PREP_MS + 100;
  sim.step(actionAt);

  // Walk Escort (atk2, non-carrier) onto Site A (0, 0, -14) -> discovers sites, but CANNOT plant without defuser!
  let t = walkWaypoints(
    sim,
    atk2,
    [
      [-34, -24],
      [0, -24],
      [0, -14],
    ],
    actionAt + 20
  );
  sim.step(t + 20);
  const atkViewAfterDiscover = sim.buildSnapshotForPlayer(atk1, t + 20);
  assert.equal(atkViewAfterDiscover.tactical?.objectivesDiscovered, true);
  assert.equal(atkViewAfterDiscover.tactical?.activeSites.length, 2, 'Sites must appear for attackers once discovered');
  assert.ok(sent.some((m) => m.type === 'tactical_event' && m.kind === 'sites_discovered'));

  sim.handleClientMessage(atk2, { type: 'interact', active: true }, t + 30);
  sim.step(t + 60);
  assert.equal(sim.buildSnapshot(t + 60).tactical?.channelState, null, 'Non-carrier must NOT be able to plant');
  sim.handleClientMessage(atk2, { type: 'interact', active: false }, t + 70);

  // Carrier (atk1) drops defuser and steps aside; Escort (atk2) walks over it, picks it up, starts plant, interrupts -> 0% saved!
  const dropPos = sim.buildSnapshot(t + 80).players.find((p) => p.id === atk1)!;
  sim.handleClientMessage(atk1, { type: 'drop_defuser' }, t + 90);
  t = walkWaypoints(sim, atk1, [[dropPos.x - 3.5, dropPos.z]], t + 100);
  const afterDrop = sim.buildSnapshot(t + 10);
  assert.equal(afterDrop.tactical?.defuserCarrierId, null);
  assert.ok(afterDrop.tactical?.droppedDefuserPos !== null);

  t = walkWaypoints(
    sim,
    atk2,
    [
      [0, -24],
      [-34, -24],
      [dropPos.x, dropPos.z],
    ],
    t + 120
  );
  sim.step(t + 20);
  assert.equal(sim.buildSnapshot(t + 20).tactical?.defuserCarrierId, atk2, 'Escort should pick up dropped defuser');

  // Walk atk2 back onto Site A, start plant, release after 3s -> 0% progress saved
  t = walkWaypoints(
    sim,
    atk2,
    [
      [-34, -24],
      [0, -24],
      [0, -15],
      [-3.5, -14],
    ],
    t + 40
  );
  sim.handleClientMessage(atk2, { type: 'interact', active: true }, t + 20);
  sim.step(t + 40);
  assert.ok((sim.buildSnapshot(t + 3040).tactical?.channelState?.progress ?? 0) > 0.35);
  sim.handleClientMessage(atk2, { type: 'interact', active: false }, t + 3060);
  sim.step(t + 3080);
  assert.equal(sim.buildSnapshot(t + 3080).tactical?.channelState, null);

  // Restarting plant starts back at 0% (must take full 7s, not remaining 4s!)
  sim.handleClientMessage(atk2, { type: 'interact', active: true }, t + 3100);
  sim.step(t + 3120);
  assert.equal(sim.buildSnapshot(t + 3120 + 4500).tactical?.plantedSiteId, null, 'Interrupted plant must not save progress');
  sim.step(t + 3120 + TACTICAL_PLANT_MS + 100);
  assert.equal(sim.buildSnapshot(t + 3120 + TACTICAL_PLANT_MS + 100).tactical?.plantedSiteId, 'site-a');
});

test('Side swap occurs after Round 3, 3-3 triggers Overtime (first to 5), and rematch vote restarts match', () => {
  const { sim, sent } = createSim('tactical');
  const pId = sim.joinPlayer(null, 'Capt', 'cobalt', 'tactical', 'cinder', { mapId: 'annex' });
  let t = Date.now();
  sim.step(t);

  // Play 3 rounds where defenders (crimson) win by time_expired -> scores 0-3, sides stay cobalt ATK / crimson DEF
  for (let r = 1; r <= 3; r++) {
    const snapStart = sim.buildSnapshot(t);
    assert.equal(snapStart.tactical?.roundNumber, r);
    assert.equal(snapStart.tactical?.attackingTeam, 'cobalt', `Round ${r} should keep cobalt attacking before halftime`);
    t += TACTICAL_PREP_MS + 100;
    sim.step(t);
    t += TACTICAL_ACTION_MS + 100;
    sim.step(t);
    assert.equal(sim.buildSnapshot(t).tactical?.roundScores.crimson, r);
    t += TACTICAL_ROUND_END_MS + 100;
    sim.step(t);
  }

  // Round 4: Halftime side swap! Now crimson attacks and cobalt defends!
  assert.equal(sim.buildSnapshot(t).tactical?.roundNumber, 4);
  assert.equal(sim.buildSnapshot(t).tactical?.attackingTeam, 'crimson', 'Sides must swap after Round 3');
  assert.ok(sent.some((m) => m.type === 'tactical_event' && m.kind === 'side_swap'));

  // Play 3 rounds where defenders (now cobalt) win by time_expired -> scores reach 3-3 -> OVERTIME!
  for (let r = 4; r <= 6; r++) {
    t += TACTICAL_PREP_MS + 100;
    sim.step(t);
    t += TACTICAL_ACTION_MS + 100;
    sim.step(t);
    t += TACTICAL_ROUND_END_MS + 100;
    sim.step(t);
  }

  const otSnap = sim.buildSnapshot(t);
  assert.equal(otSnap.phase, 'active', 'Match must NOT end at 3-3');
  assert.equal(otSnap.tactical?.overtime, true, '3-3 must trigger overtime');
  assert.equal(otSnap.tactical?.winTargetRounds, 5, 'Overtime target is first to 5');
  assert.equal(otSnap.tactical?.attackingTeam, 'cobalt', 'Overtime swaps sides each round');

  // Win 2 more rounds for defenders/attackers to finish match at 5-3 or 5-4
  // Round 7: crimson defends -> wins by time_expired (3-4)
  t += TACTICAL_PREP_MS + 100;
  sim.step(t);
  t += TACTICAL_ACTION_MS + 100;
  sim.step(t);
  t += TACTICAL_ROUND_END_MS + 100;
  sim.step(t);

  // Round 8: cobalt defends -> wins by time_expired (4-4), swaps again
  t += TACTICAL_PREP_MS + 100;
  sim.step(t);
  t += TACTICAL_ACTION_MS + 100;
  sim.step(t);
  t += TACTICAL_ROUND_END_MS + 100;
  sim.step(t);

  // Round 9: crimson defends -> wins by time_expired (4-5) -> Match Ended!
  t += TACTICAL_PREP_MS + 100;
  sim.step(t);
  t += TACTICAL_ACTION_MS + 100;
  sim.step(t);

  const endSnap = sim.buildSnapshot(t);
  assert.equal(endSnap.phase, 'ended');
  assert.equal(endSnap.winner, 'crimson');
  assert.equal(endSnap.tactical?.roundHistory.length, 9);

  // Rematch vote restarts match cleanly
  sim.handleClientMessage(pId, { type: 'rematch_vote', vote: true }, t + 50);
  const rematchSnap = sim.buildSnapshot(t + 60);
  assert.equal(rematchSnap.phase, 'active');
  assert.equal(rematchSnap.tactical?.roundNumber, 1);
  assert.equal(rematchSnap.tactical?.roundScores.cobalt, 0);
  assert.equal(rematchSnap.tactical?.roundScores.crimson, 0);
});

test('Defender runout is clamped inside during Prep and detected outside after 1s during Action', () => {
  const { sim, sent } = createSim('tactical');
  const t0 = Date.now();
  const defId = sim.joinPlayer(null, 'Roamer', 'crimson', 'tactical', 'wraith', { mapId: 'annex' });
  sim.step(t0 + 20);

  // During Prep, try walking out the North Door (z = -18) into exterior (z = -24) -> clamped inside buildingBounds!
  let t = walkWaypoints(sim, defId, [[0, -24]], t0 + 40);
  const prepDef = sim.buildSnapshot(t).players.find((p) => p.id === defId)!;
  const b = MAP_DEFINITIONS.annex.buildingBounds!;
  assert.ok(prepDef.z >= b.minZ, `Defender must stay inside building during prep (z=${prepDef.z})`);

  // Enter Action phase -> walk outside North Door to z = -22 and stay > 1s -> detected!
  t = t0 + TACTICAL_PREP_MS + 100;
  sim.step(t);
  t = walkWaypoints(sim, defId, [[0, -22]], t + 20);
  sim.step(t + 20);
  sim.step(t + 1200);

  const runoutSnap = sim.buildSnapshot(t + 1200);
  const outDef = runoutSnap.players.find((p) => p.id === defId)!;
  assert.equal(outDef.outsideDetected, true, 'Defender outside > 1s in Action must be detected');
  assert.ok(outDef.revealedUntil > t + 1200, 'Runout defender must be revealed');
  assert.ok(sent.some((m) => m.type === 'tactical_event' && m.kind === 'defender_runout'));
});

test('Tactical Breach enforces Siege side-locked operators (Flex allowed on both) and auto-swaps ops at halftime', async () => {
  const { getOperatorsForSide, isOperatorAllowedForSide } = await import('./operators.ts');

  const atkRoster = getOperatorsForSide(true);
  const defRoster = getOperatorsForSide(false);
  assert.equal(atkRoster.length, 10, 'Attack side should have 7 Attackers + 3 Flex = 10 operators');
  assert.equal(defRoster.length, 13, 'Defense side should have 10 Defenders + 3 Flex = 13 operators');
  assert.ok(atkRoster.every((op) => op.role === 'attacker' || op.role === 'flex'));
  assert.ok(defRoster.every((op) => op.role === 'defender' || op.role === 'flex'));
  assert.ok(atkRoster.some((op) => op.id === 'sonar') && defRoster.some((op) => op.id === 'sonar'), 'Flex must appear in both rosters');
  assert.equal(isOperatorAllowedForSide('plate', true), false);
  assert.equal(isOperatorAllowedForSide('cinder', false), false);
  assert.equal(isOperatorAllowedForSide('wraith', true), true);
  assert.equal(isOperatorAllowedForSide('wraith', false), true);

  const { sim } = createSim('tactical');
  // Joining defense with an attacker op must auto-resolve to a defender op
  const atkId = sim.joinPlayer(null, 'Atk1', 'cobalt', 'tactical', 'cinder', {
    mapId: 'annex',
    useSiegeLobby: true,
  });
  const defId = sim.joinPlayer(null, 'Def1', 'crimson', 'tactical', 'cinder', {
    mapId: 'annex',
    useSiegeLobby: true,
  });

  const t0 = Date.now() + 500;
  let snap = sim.buildSnapshot(t0);
  const defInitial = snap.players.find((p) => p.id === defId)!;
  assert.ok(
    isOperatorAllowedForSide(defInitial.operatorId, false),
    `Defender must not start with attacker-only op (got ${defInitial.operatorId})`
  );

  // Move to deploy_select
  sim.handleClientMessage(atkId, { type: 'vote_map', mapId: 'annex', lockNow: true }, t0 + 10);
  sim.handleClientMessage(atkId, { type: 'ban_operator', operatorId: 'static', lockNow: true }, t0 + 20);

  // Attacker trying to pick Defender-only 'plate' must be rejected; Flex 'sonar' must succeed
  sim.handleClientMessage(atkId, { type: 'select_operator', operatorId: 'plate' }, t0 + 30);
  assert.equal(sim.buildSnapshot(t0 + 35).players.find((p) => p.id === atkId)?.operatorId, 'cinder');
  sim.handleClientMessage(atkId, { type: 'select_operator', operatorId: 'sonar' }, t0 + 40);
  assert.equal(sim.buildSnapshot(t0 + 45).players.find((p) => p.id === atkId)?.operatorId, 'sonar');
  sim.handleClientMessage(atkId, { type: 'select_operator', operatorId: 'cinder' }, t0 + 50);
  assert.equal(sim.buildSnapshot(t0 + 55).players.find((p) => p.id === atkId)?.operatorId, 'cinder');

  // Defender trying to pick Attacker-only 'bulwark' must be rejected; Flex 'veil' must succeed
  sim.handleClientMessage(defId, { type: 'select_operator', operatorId: 'bulwark' }, t0 + 60);
  assert.notEqual(sim.buildSnapshot(t0 + 65).players.find((p) => p.id === defId)?.operatorId, 'bulwark');
  sim.handleClientMessage(defId, { type: 'select_operator', operatorId: 'veil' }, t0 + 70);
  assert.equal(sim.buildSnapshot(t0 + 75).players.find((p) => p.id === defId)?.operatorId, 'veil');

  // Go live and finish 3 rounds to trigger halftime side swap (Round 4: cobalt DEF, crimson ATK)
  sim.handleClientMessage(atkId, { type: 'ready_deploy' }, t0 + 80);
  let t = t0 + 90;
  for (let r = 1; r <= 3; r++) {
    t += TACTICAL_PREP_MS + 100;
    sim.step(t);
    t += TACTICAL_ACTION_MS + 100;
    sim.step(t);
    t += TACTICAL_ROUND_END_MS + 100;
    sim.step(t);
    if (r < 3) {
      sim.handleClientMessage(atkId, { type: 'ready_deploy' }, t + 10);
      t += 20;
    }
  }

  // Now in Round 4 deploy_select: cobalt (atkId) is DEFENDING, crimson (defId) is ATTACKING
  snap = sim.buildSnapshot(t);
  assert.equal(snap.lobby.stage, 'deploy_select');
  assert.equal(snap.tactical?.attackingTeam, 'crimson');
  const cobaltAfterSwap = snap.players.find((p) => p.id === atkId)!;
  const crimsonAfterSwap = snap.players.find((p) => p.id === defId)!;
  assert.ok(
    isOperatorAllowedForSide(cobaltAfterSwap.operatorId, false),
    `After swap to Defense, cinder must auto-swap to a Defense-valid op (got ${cobaltAfterSwap.operatorId})`
  );
  assert.equal(
    crimsonAfterSwap.operatorId,
    'veil',
    'Flex operator veil should stay preserved across halftime side swap'
  );

  // Auto team join in Tactical Breach lobby always yields a valid side + matching operator
  const { sim: autoSim } = createSim('tactical');
  const autoId = autoSim.joinPlayer(null, 'SiegeSolo', 'auto', 'tactical', 'cinder', {
    mapId: 'annex',
    useSiegeLobby: true,
  });
  const autoSnap = autoSim.buildSnapshot();
  const autoPlayer = autoSnap.players.find((p) => p.id === autoId)!;
  const autoIsAttacker = autoPlayer.team === autoSnap.tactical?.attackingTeam;
  assert.ok(
    isOperatorAllowedForSide(autoPlayer.operatorId, autoIsAttacker),
    'Auto-assigned Tactical Breach player must receive a side-valid operator'
  );

  // Classic Skirmish remains unrestricted across all 20 operators
  const { sim: classicSim } = createSim('classic');
  const clsId = classicSim.joinPlayer(null, 'ClassicAny', 'cobalt', 'classic', 'cinder', {
    mapId: 'annex',
  });
  classicSim.handleClientMessage(clsId, { type: 'select_operator', operatorId: 'plate' }, Date.now() + 20);
  assert.equal(classicSim.buildSnapshot().players.find((p) => p.id === clsId)?.operatorId, 'plate');
});

