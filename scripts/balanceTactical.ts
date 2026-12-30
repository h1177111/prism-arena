import { MAP_LIST } from '../src/shared/maps.ts';
import {
  ArenaSimulation,
  TACTICAL_ACTION_MS,
  TACTICAL_DETONATE_MS,
  TACTICAL_PREP_MS,
} from '../src/shared/matchSimulation.ts';
import type { MapId, RoundWinReason, ServerMessage } from '../src/shared/types.ts';

interface MapBalanceStats {
  mapId: MapId;
  rounds: number;
  attackerWins: number;
  defenderWins: number;
  reasons: Record<RoundWinReason, number>;
  plants: number;
  totalActionSec: number;
  totalReinforcements: number;
  droneDiscoveries: number;
  wallsBreached: number;
}

function parseRoundsArg(): number {
  for (const arg of process.argv.slice(2)) {
    const m = /^--rounds=(\d+)$/.exec(arg);
    if (m) return Math.max(2, Math.min(200, Number(m[1])));
  }
  return 16;
}

function simulateMap(mapId: MapId, roundsToRun: number): MapBalanceStats {
  const stats: MapBalanceStats = {
    mapId,
    rounds: 0,
    attackerWins: 0,
    defenderWins: 0,
    reasons: {
      elimination: 0,
      detonated: 0,
      defused: 0,
      time_expired: 0,
      zone_secured: 0,
      hostage_extracted: 0,
      surrender: 0,
    },
    plants: 0,
    totalActionSec: 0,
    totalReinforcements: 0,
    droneDiscoveries: 0,
    wallsBreached: 0,
  };

  const dtMs = 50; // 20 Hz simulation tick
  const maxRoundMs = TACTICAL_PREP_MS + TACTICAL_ACTION_MS + TACTICAL_DETONATE_MS + 10_000;

  for (let r = 0; r < roundsToRun; r++) {
    let plantedThisRound = false;
    let wallsBreachedThisRound = 0;
    let reinforcementsThisRound = 0;
    let discoveredThisRound = false;
    let actionStartedAt = 0;

    const onMsg = (msg: ServerMessage) => {
      if (msg.type === 'tactical_event') {
        if (msg.kind === 'planted') plantedThisRound = true;
        if (msg.kind === 'wall_breach' || msg.kind === 'hatch_break') wallsBreachedThisRound += 1;
        if (msg.kind === 'wall_reinforce' || msg.kind === 'hatch_reinforce') reinforcementsThisRound += 1;
        if (msg.kind === 'sites_discovered') discoveredThisRound = true;
      }
    };

    let now = Date.now();
    const sim = new ArenaSimulation(
      { broadcast: onMsg, sendToPlayer: (_id, m) => onMsg(m) },
      'tactical',
      mapId
    );
    const startNow = now;
    let outcomeFound = false;

    while (now - startNow < maxRoundMs) {
      now += dtMs;
      sim.step(now);
      const snap = sim.buildSnapshot(now);
      const tac = snap.tactical;
      if (!tac) break;

      if (actionStartedAt === 0 && tac.roundPhase === 'action') {
        actionStartedAt = now;
      }
      if (tac.objectivesDiscovered) {
        discoveredThisRound = true;
      }
      if (tac.roundPhase === 'round_end' && tac.lastRoundOutcome) {
        const out = tac.lastRoundOutcome;
        stats.rounds += 1;
        if (out.winnerSide === 'attackers') stats.attackerWins += 1;
        else stats.defenderWins += 1;
        stats.reasons[out.reason] += 1;
        if (plantedThisRound) stats.plants += 1;
        if (discoveredThisRound) stats.droneDiscoveries += 1;
        stats.totalReinforcements += reinforcementsThisRound;
        stats.wallsBreached += wallsBreachedThisRound;
        const actionDurSec =
          actionStartedAt > 0 ? Math.max(1, (now - actionStartedAt) / 1000) : 0;
        stats.totalActionSec += actionDurSec;
        outcomeFound = true;
        break;
      }
    }

    if (!outcomeFound) {
      stats.rounds += 1;
      stats.defenderWins += 1;
      stats.reasons.time_expired += 1;
      stats.totalActionSec += TACTICAL_ACTION_MS / 1000;
    }
  }

  return stats;
}

function pct(n: number, d: number): string {
  return `${((n / Math.max(1, d)) * 100).toFixed(1)}%`;
}

function main() {
  const roundsPerMap = parseRoundsArg();
  const started = Date.now();
  const allStats = MAP_LIST.map((m) => simulateMap(m.id, roundsPerMap));

  console.log(`\n=== PRISM ARENA: TACTICAL BREACH HEADLESS BALANCE REPORT (${roundsPerMap} rounds/map) ===\n`);
  const header = [
    'Map'.padEnd(11),
    'Rnds'.padStart(4),
    'ATK%'.padStart(7),
    'DEF%'.padStart(7),
    'Elim'.padStart(5),
    'Deton'.padStart(6),
    'Defus'.padStart(6),
    'TmOut'.padStart(6),
    'Plant%'.padStart(7),
    'AvgAct'.padStart(7),
    'Reinf'.padStart(6),
    'Drone%'.padStart(7),
    'Breach'.padStart(7),
  ].join(' | ');
  console.log(header);
  console.log('-'.repeat(header.length));

  let totRounds = 0;
  let totAtk = 0;
  let totDef = 0;
  let totElim = 0;
  let totDet = 0;
  let totDefus = 0;
  let totTm = 0;
  let totPlants = 0;
  let totActSec = 0;
  let totReinf = 0;
  let totDrone = 0;
  let totBreach = 0;

  for (const s of allStats) {
    totRounds += s.rounds;
    totAtk += s.attackerWins;
    totDef += s.defenderWins;
    totElim += s.reasons.elimination;
    totDet += s.reasons.detonated;
    totDefus += s.reasons.defused;
    totTm += s.reasons.time_expired;
    totPlants += s.plants;
    totActSec += s.totalActionSec;
    totReinf += s.totalReinforcements;
    totDrone += s.droneDiscoveries;
    totBreach += s.wallsBreached;

    console.log(
      [
        s.mapId.padEnd(11),
        String(s.rounds).padStart(4),
        pct(s.attackerWins, s.rounds).padStart(7),
        pct(s.defenderWins, s.rounds).padStart(7),
        String(s.reasons.elimination).padStart(5),
        String(s.reasons.detonated).padStart(6),
        String(s.reasons.defused).padStart(6),
        String(s.reasons.time_expired).padStart(6),
        pct(s.plants, s.rounds).padStart(7),
        `${(s.totalActionSec / Math.max(1, s.rounds)).toFixed(1)}s`.padStart(7),
        (s.totalReinforcements / Math.max(1, s.rounds)).toFixed(1).padStart(6),
        pct(s.droneDiscoveries, s.rounds).padStart(7),
        (s.wallsBreached / Math.max(1, s.rounds)).toFixed(1).padStart(7),
      ].join(' | ')
    );
  }

  console.log('-'.repeat(header.length));
  console.log(
    [
      'OVERALL'.padEnd(11),
      String(totRounds).padStart(4),
      pct(totAtk, totRounds).padStart(7),
      pct(totDef, totRounds).padStart(7),
      String(totElim).padStart(5),
      String(totDet).padStart(6),
      String(totDefus).padStart(6),
      String(totTm).padStart(6),
      pct(totPlants, totRounds).padStart(7),
      `${(totActSec / Math.max(1, totRounds)).toFixed(1)}s`.padStart(7),
      (totReinf / Math.max(1, totRounds)).toFixed(1).padStart(6),
      pct(totDrone, totRounds).padStart(7),
      (totBreach / Math.max(1, totRounds)).toFixed(1).padStart(7),
    ].join(' | ')
  );
  console.log(`\nSimulated ${totRounds} rounds in ${((Date.now() - started) / 1000).toFixed(2)}s.\n`);
}

main();
