import React, { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_ATTACHMENTS,
  type WeaponAttachments,
} from '../shared/gunplay.ts';
import { ARENA_HALF_SIZE, getTeamSpawnPool } from '../shared/arena.ts';
import {
  MAP_LIST,
  getMapDefinition,
  type MapDefinition,
  type NamedSpawnPoint,
} from '../shared/maps.ts';
import {
  OPERATOR_LIST,
  OPERATORS,
  getOperatorPrimaryOptions,
  getOperatorsForSide,
  getSecondaryGadgetOptions,
  resolveOperatorForSide,
  type OperatorId,
  type OperatorRole,
} from '../shared/operators.ts';
import {
  WEAPONS,
  type MapId,
  type MatchSnapshot,
  type SecondaryGadgetId,
  type TeamId,
  type WeaponId,
} from '../shared/types.ts';
import { OperatorEmblem } from './OperatorEmblem.tsx';
import {
  OperatorEmblemGrid,
  OperatorTacticalInfoPanel,
} from './OperatorEmblemGrid.tsx';
import { SECONDARY_GADGET_META } from './tacticalUiData.ts';
import {
  SettingsGearSvg,
  TeamSideIconSvg,
  WeaponSilhouetteSvg,
} from './TacticalIcons.tsx';
import { VisualLoadoutCustomizer } from './VisualLoadoutCustomizer.tsx';

type DeployStep = 'locations' | 'operators' | 'loadout' | 'ready';

const DEPLOY_STEPS: ReadonlyArray<{ id: DeployStep; label: string }> = [
  { id: 'locations', label: 'LOCATIONS' },
  { id: 'operators', label: 'OPERATORS' },
  { id: 'loadout', label: 'LOADOUT' },
  { id: 'ready', label: 'READY' },
];

interface SiegeLobbyModalProps {
  snapshot: MatchSnapshot;
  localPlayerId: string | null;
  selectedOperatorId: OperatorId;
  onVoteMap: (mapId: MapId, lockNow?: boolean) => void;
  onBanOperator?: (operatorId: OperatorId, lockNow?: boolean) => void;
  onSelectOperator: (operatorId: OperatorId) => void;
  onSelectSite?: (pairId: string) => void;
  onSelectLoadout?: (
    weapon?: WeaponId,
    secondaryGadget?: SecondaryGadgetId,
    attachments?: Partial<WeaponAttachments>
  ) => void;
  onSelectSpawn: (spawnId: string) => void;
  onReadyDeploy: () => void;
  onBackToTitle: () => void;
  onOpenSettings?: () => void;
  onHostControl?: (action: 'lock_room' | 'start_match', locked?: boolean) => void;
  onShowcaseChange?: (
    operatorId: OperatorId,
    team: TeamId,
    layout: 'center' | 'right' | 'backdrop'
  ) => void;
}

function formatTimer(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

function toBlueprintCoord(val: number, size: number): number {
  return ((val + ARENA_HALF_SIZE) / (ARENA_HALF_SIZE * 2)) * size;
}

const MapBlueprintSvg: React.FC<{
  mapDef: MapDefinition;
  size: number;
  team?: TeamId;
  spawns?: NamedSpawnPoint[];
  selectedSpawnId?: string | null;
  onSelectSpawn?: (spawnId: string) => void;
  showLabels?: boolean;
}> = ({
  mapDef,
  size,
  team,
  spawns: explicitSpawns,
  selectedSpawnId,
  onSelectSpawn,
  showLabels = false,
}) => {
  const spawns =
    explicitSpawns ??
    (team ? (team === 'cobalt' ? mapDef.cobaltSpawns : mapDef.crimsonSpawns) : []);
  const activeSpawnId = selectedSpawnId ?? spawns[0]?.id ?? null;

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="w-full h-full block select-none"
      role="img"
      aria-label={`${mapDef.name} Blueprint`}
    >
      <rect x={0} y={0} width={size} height={size} fill="#080d18" />

      {[0.25, 0.5, 0.75].map((f) => (
        <g key={f} stroke="#162033" strokeWidth={0.7}>
          <line x1={f * size} y1={0} x2={f * size} y2={size} />
          <line x1={0} y1={f * size} x2={size} y2={f * size} />
        </g>
      ))}

      {mapDef.boxes
        .filter((b) => b.kind === 'floor_slab' || b.kind === 'platform')
        .map((box) => {
          const x = toBlueprintCoord(box.minX, size);
          const y = toBlueprintCoord(box.minZ, size);
          const w = Math.max(2, toBlueprintCoord(box.maxX, size) - x);
          const h = Math.max(2, toBlueprintCoord(box.maxZ, size) - y);
          return (
            <rect
              key={box.id}
              x={x}
              y={y}
              width={w}
              height={h}
              fill={box.kind === 'floor_slab' ? '#172235' : '#1e293b'}
              stroke="#2a3a54"
              strokeWidth={0.6}
              opacity={0.72}
            />
          );
        })}

      {mapDef.boxes
        .filter(
          (b) =>
            b.kind !== 'floor_slab' &&
            b.kind !== 'platform' &&
            !b.id.startsWith('wall-')
        )
        .map((box) => {
          const x = toBlueprintCoord(box.minX, size);
          const y = toBlueprintCoord(box.minZ, size);
          const w = Math.max(1.5, toBlueprintCoord(box.maxX, size) - x);
          const h = Math.max(1.5, toBlueprintCoord(box.maxZ, size) - y);
          const fill =
            box.kind === 'soft_wall'
              ? '#f59e0b'
              : box.kind === 'glass'
                ? '#38bdf8'
                : box.kind === 'hatch'
                  ? '#34d399'
                  : box.kind === 'soft_floor'
                    ? '#a855f7'
                    : box.kind === 'cover' || box.kind === 'pillar'
                      ? '#475569'
                      : '#94a3b8';
          return (
            <rect
              key={box.id}
              x={x}
              y={y}
              width={w}
              height={h}
              fill={fill}
              opacity={box.kind === 'glass' ? 0.85 : box.kind === 'soft_wall' ? 0.92 : 0.88}
            />
          );
        })}

      {mapDef.rappels.map((r) => {
        const rx = toBlueprintCoord(r.x, size);
        const ry = toBlueprintCoord(r.z, size);
        return (
          <polygon
            key={r.id}
            points={`${rx},${ry - 3.5} ${rx + 3},${ry + 2.5} ${rx - 3},${ry + 2.5}`}
            fill="#facc15"
          />
        );
      })}

      {mapDef.objectiveSites.map((site) => {
        const sx = toBlueprintCoord(site.x, size);
        const sy = toBlueprintCoord(site.z, size);
        const sr = Math.max(6, (site.radius / (ARENA_HALF_SIZE * 2)) * size);
        return (
          <g key={site.id}>
            <circle
              cx={sx}
              cy={sy}
              r={sr}
              fill="rgba(250, 204, 21, 0.16)"
              stroke={site.code === 'A' ? '#facc15' : '#38bdf8'}
              strokeWidth={1.3}
            />
            <text
              x={sx}
              y={sy + 3}
              textAnchor="middle"
              fontSize={showLabels ? 9 : 7}
              fontWeight="700"
              fill="#f8fafc"
            >
              {site.code}
            </text>
          </g>
        );
      })}

      {showLabels &&
        mapDef.rooms.map((rm, idx) => (
          <text
            key={rm.label}
            x={toBlueprintCoord(rm.x, size)}
            y={toBlueprintCoord(rm.z, size) + (idx % 2 === 0 ? -12 : 15)}
            textAnchor="middle"
            fontSize={5.5}
            fontWeight="700"
            fill="#e2e8f0"
            stroke="#080d18"
            strokeWidth={2}
            paintOrder="stroke"
          >
            {rm.label}
          </text>
        ))}

      {spawns.map((sp) => {
        const sx = toBlueprintCoord(sp.x, size);
        const sy = toBlueprintCoord(sp.z, size);
        const active = sp.id === activeSpawnId;
        const pinColor = team === 'cobalt' ? '#38bdf8' : '#facc15';
        return (
          <g
            key={sp.id}
            className={onSelectSpawn ? 'cursor-pointer' : undefined}
            onClick={() => onSelectSpawn?.(sp.id)}
          >
            <circle
              cx={sx}
              cy={sy}
              r={active ? 8.5 : 6}
              fill={active ? pinColor : 'rgba(11, 17, 30, 0.94)'}
              stroke={active ? '#ffffff' : pinColor}
              strokeWidth={active ? 2 : 1.4}
            />
            <text
              x={sx}
              y={sy + 2.5}
              textAnchor="middle"
              fontSize={6}
              fontWeight="800"
              fill={active ? '#060a14' : '#f8fafc'}
            >
              {sp.floorLabel}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

interface TopMatchBarProps {
  snapshot: MatchSnapshot;
  activeMap: MapDefinition;
  myTeam: TeamId;
  localPlayerId: string | null;
  onOpenSettings?: () => void;
  onBackToTitle: () => void;
}

const PersistentTopMatchBar: React.FC<TopMatchBarProps> = ({
  snapshot,
  activeMap,
  myTeam,
  localPlayerId,
  onOpenSettings,
  onBackToTitle,
}) => {
  const isTactical = snapshot.mode === 'tactical';
  const attackingTeam = snapshot.tactical?.attackingTeam ?? 'cobalt';
  const blueScore = snapshot.tactical?.roundScores.cobalt ?? snapshot.teamScores.cobalt;
  const yellowScore = snapshot.tactical?.roundScores.crimson ?? snapshot.teamScores.crimson;
  const roundNum = snapshot.tactical?.roundNumber ?? 1;
  const bannedOps = snapshot.lobby.bannedOperators ?? [];

  const bluePlayers = snapshot.players
    .filter((p) => p.team === 'cobalt')
    .sort((a, b) => (a.id === localPlayerId ? -1 : b.id === localPlayerId ? 1 : a.id.localeCompare(b.id)))
    .slice(0, 5);
  const yellowPlayers = snapshot.players
    .filter((p) => p.team === 'crimson')
    .sort((a, b) => (a.id === localPlayerId ? -1 : b.id === localPlayerId ? 1 : a.id.localeCompare(b.id)))
    .slice(0, 5);

  const renderTeamSlots = (team: TeamId, list: typeof bluePlayers) => {
    const isEnemy = isTactical && team !== myTeam;
    const tileBg =
      team === 'cobalt'
        ? 'bg-[#0d2238]/90 border-sky-400/55'
        : 'bg-[#2a200d]/90 border-amber-400/55';
    return (
      <div className="flex items-center gap-1">
        {Array.from({ length: 5 }).map((_, idx) => {
          const p = list[idx];
          const isMe = p?.id === localPlayerId;
          return (
            <div
              key={`${team}-${idx}`}
              title={p ? (isEnemy ? 'Unidentified Opponent' : `${p.name} (${OPERATORS[p.operatorId].codename})`) : 'Open Slot'}
              className={`w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center border ${
                isMe
                  ? team === 'cobalt'
                    ? 'border-sky-300 bg-sky-500/30 shadow-[0_0_8px_rgba(56,189,248,0.5)]'
                    : 'border-amber-300 bg-amber-400/30 shadow-[0_0_8px_rgba(250,204,21,0.5)]'
                  : tileBg
              }`}
            >
              {p ? (
                <OperatorEmblem
                  operatorId={p.operatorId}
                  size={24}
                  unknown={isEnemy}
                />
              ) : (
                <span className="text-[11px] font-display font-bold text-slate-500">?</span>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <header className="w-full px-4 sm:px-7 pt-3 pb-1.5 flex items-start justify-between gap-3 shrink-0 pointer-events-auto">
      {/* Top-Left: Map Name + Mode */}
      <div className="min-w-[140px]">
        <div className="text-base sm:text-lg font-display font-extrabold uppercase tracking-[0.1em] text-white leading-none hud-text-shadow">
          {activeMap.name}
        </div>
        <div className="flex items-center gap-1.5 mt-1 text-[10px] font-mono-num uppercase tracking-[0.16em]">
          <span className="text-slate-300 font-bold">
            {isTactical ? 'BOMB' : 'SKIRMISH'}
          </span>
          {snapshot.isPrivate && snapshot.roomCode && (
            <>
              <span className="text-slate-600">·</span>
              <span className="text-amber-300">ROOM {snapshot.roomCode}</span>
            </>
          )}
        </div>
      </div>

      {/* Top-Center: 5 Blue | Blue Score | Timer + Round # | Yellow Score | 5 Yellow + Banned Row */}
      <div className="flex flex-col items-center gap-1.5">
        <div className="flex items-center gap-2 sm:gap-2.5">
          {renderTeamSlots('cobalt', bluePlayers)}

          <div className="flex items-center gap-1.5 px-2 py-1 bg-[#0a1a2e]/90 border border-sky-400/50">
            <TeamSideIconSvg
              side={attackingTeam === 'cobalt' ? 'attack' : 'defense'}
              className="w-3.5 h-3.5 text-sky-300"
            />
            <span className="text-base sm:text-lg font-display font-extrabold text-sky-300 tabular-nums leading-none">
              {blueScore}
            </span>
          </div>

          <div className="px-3 py-0.5 bg-[#070c17]/95 border-y border-slate-700/80 text-center min-w-[74px]">
            <div className="text-base sm:text-lg font-mono-num font-extrabold text-white tabular-nums leading-tight">
              {formatTimer(snapshot.lobby.stageTimeRemainingSec)}
            </div>
            <div className="text-[8px] font-mono-num uppercase tracking-[0.2em] text-slate-400 leading-none">
              ROUND {roundNum}
            </div>
          </div>

          <div className="flex items-center gap-1.5 px-2 py-1 bg-[#261d0b]/90 border border-amber-400/50">
            <span className="text-base sm:text-lg font-display font-extrabold text-amber-300 tabular-nums leading-none">
              {yellowScore}
            </span>
            <TeamSideIconSvg
              side={attackingTeam === 'crimson' ? 'attack' : 'defense'}
              className="w-3.5 h-3.5 text-amber-300"
            />
          </div>

          {renderTeamSlots('crimson', yellowPlayers)}
        </div>

        {/* Banned Operator Emblem Tiles directly underneath the timer */}
        {isTactical && (
          <div
            data-testid="banned-operators-strip"
            className="flex items-center gap-1.5"
          >
            {(bannedOps.length > 0 ? bannedOps : [null, null]).map((banId, idx) => (
              <div
                key={banId ?? `ban-slot-${idx}`}
                title={banId ? `Banned: ${OPERATORS[banId].codename}` : 'No Ban'}
                className="relative w-6 h-6 sm:w-7 sm:h-7 flex items-center justify-center bg-[#090e1a]/90 border border-slate-700/80 overflow-hidden"
              >
                {banId ? (
                  <>
                    <OperatorEmblem operatorId={banId} size={22} eliminated />
                    <svg
                      viewBox="0 0 28 28"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                      aria-hidden="true"
                    >
                      <line x1="4" y1="24" x2="24" y2="4" stroke="#ef4444" strokeWidth="2.4" />
                    </svg>
                  </>
                ) : (
                  <span className="text-[9px] font-mono-num text-slate-600">—</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Top-Right: Compact Settings Icon + Leave */}
      <div className="min-w-[140px] flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onBackToTitle}
          className="px-2.5 py-1 text-[10px] font-mono-num font-bold uppercase tracking-wider border border-slate-700/80 bg-[#0b111e]/85 text-slate-300 hover:border-amber-400 hover:text-amber-200 transition-colors cursor-pointer"
        >
          Leave
        </button>
        <button
          type="button"
          aria-label="Settings"
          onClick={onOpenSettings}
          className="w-8 h-8 flex items-center justify-center border border-slate-700/80 bg-[#0b111e]/85 text-slate-300 hover:border-sky-400 hover:text-sky-300 transition-colors cursor-pointer"
        >
          <SettingsGearSvg className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};

export const SiegeLobbyModal: React.FC<SiegeLobbyModalProps> = React.memo(function SiegeLobbyModal({
  snapshot,
  localPlayerId,
  selectedOperatorId,
  onVoteMap,
  onBanOperator,
  onSelectOperator,
  onSelectSite,
  onSelectLoadout,
  onSelectSpawn,
  onReadyDeploy,
  onBackToTitle,
  onOpenSettings,
  onHostControl,
  onShowcaseChange,
}) {
  const isHost = Boolean(localPlayerId && snapshot.hostPlayerId === localPlayerId);
  const [roleFilter, setRoleFilter] = useState<'all' | OperatorRole>('all');
  const [mapPreviewMode, setMapPreviewMode] = useState<'3d' | 'blueprint'>('3d');
  const [deployStep, setDeployStep] = useState<DeployStep>('operators');

  const assetBase = (import.meta.env.BASE_URL || '/').endsWith('/')
    ? import.meta.env.BASE_URL || '/'
    : `${import.meta.env.BASE_URL}/`;

  const lobby = snapshot.lobby;
  const me = snapshot.players.find((p) => p.id === localPlayerId);
  const myTeam: TeamId = me?.team ?? 'cobalt';
  const isTactical = snapshot.mode === 'tactical';
  const isAttacker =
    isTactical && snapshot.tactical
      ? myTeam === snapshot.tactical.attackingTeam
      : false;
  const activeMap = getMapDefinition(lobby.winningMapId || snapshot.mapId);

  const bannedSet = useMemo(
    () => new Set(lobby.bannedOperators ?? []),
    [lobby.bannedOperators]
  );
  const rawCurrentOpId = me?.operatorId ?? selectedOperatorId;
  const currentOpId = isTactical
    ? resolveOperatorForSide(rawCurrentOpId, isAttacker, bannedSet)
    : rawCurrentOpId;
  const selectedOp = OPERATORS[currentOpId];
  const attackingTeam = snapshot.tactical?.attackingTeam ?? 'cobalt';
  const spawnOptions = getTeamSpawnPool(activeMap, snapshot.mode, myTeam, attackingTeam);
  const activeSpawnId = me?.selectedSpawnId ?? spawnOptions[0]?.id ?? '';

  // Reset role micro-filter when switching side (halftime/OT) or stage
  useEffect(() => {
    setRoleFilter('all');
  }, [isAttacker, lobby.stage]);

  // Coordinate live 3D operator backdrop with active lobby stage & step
  useEffect(() => {
    if (!onShowcaseChange) return;
    if (lobby.stage === 'deploy_select' && deployStep === 'operators') {
      onShowcaseChange(currentOpId, myTeam, 'right');
    } else {
      onShowcaseChange(currentOpId, myTeam, 'backdrop');
    }
  }, [onShowcaseChange, lobby.stage, deployStep, currentOpId, myTeam]);

  // Tactical Breach locks operator selection to the team's current side (Attackers + Flex or Defenders + Flex)
  const sideOperators = useMemo(
    () => (isTactical ? getOperatorsForSide(isAttacker) : OPERATOR_LIST),
    [isTactical, isAttacker]
  );

  const filteredOperators = useMemo(() => {
    if (roleFilter === 'all') return sideOperators;
    return sideOperators.filter((op) => op.role === roleFilter);
  }, [sideOperators, roleFilter]);

  const teamPlayers = useMemo(
    () =>
      snapshot.players
        .filter((p) => p.team === myTeam)
        .sort((a, b) =>
          a.id === localPlayerId ? -1 : b.id === localPlayerId ? 1 : a.id.localeCompare(b.id)
        ),
    [snapshot.players, myTeam, localPlayerId]
  );

  const takenByTeammate = useMemo(() => {
    const set = new Set<OperatorId>();
    for (const p of teamPlayers) {
      if (p.id !== localPlayerId) set.add(p.operatorId);
    }
    return set;
  }, [teamPlayers, localPlayerId]);

  // STAGE 1: MAP VOTE
  if (lobby.stage === 'map_vote') {
    const winningMap = getMapDefinition(lobby.winningMapId);
    return (
      <div
        data-testid="siege-map-vote"
        className="fixed inset-0 z-30 h-screen w-screen overflow-hidden flex flex-col justify-between bg-[#060a14]/86 px-5 sm:px-8 py-4 select-none"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 pb-3">
          <div>
            <div className="flex items-center gap-2 text-[10px] font-mono-num uppercase tracking-[0.2em] text-sky-300">
              <span>
                {isTactical ? 'TACTICAL BREACH · SECTOR VOTE' : 'CLASSIC SKIRMISH · SECTOR VOTE'} ·{' '}
                {myTeam === 'cobalt' ? 'BLUE' : 'YELLOW'}
              </span>
              {isTactical && (
                <span
                  data-testid="assigned-side-pill"
                  className={`inline-flex items-center gap-1 px-2 py-0.5 border font-bold ${
                    isAttacker
                      ? 'border-sky-400/70 bg-sky-500/20 text-sky-200'
                      : 'border-amber-400/70 bg-amber-400/20 text-amber-200'
                  }`}
                >
                  <TeamSideIconSvg
                    side={isAttacker ? 'attack' : 'defense'}
                    className="w-3 h-3"
                  />
                  {isAttacker ? 'YOU ARE ATTACKING' : 'YOU ARE DEFENDING'}
                </span>
              )}
              {snapshot.isPrivate && snapshot.roomCode && (
                <span className="text-amber-300">· ROOM {snapshot.roomCode}</span>
              )}
            </div>
            <h2 className="text-xl sm:text-2xl font-display font-extrabold uppercase tracking-wide text-white mt-0.5">
              Vote Deployment Sector
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            {isHost && onHostControl && (
              <button
                type="button"
                onClick={() => onHostControl('lock_room', !snapshot.roomLocked)}
                className={`px-2.5 py-1 text-[10px] font-mono-num font-bold uppercase border cursor-pointer ${
                  snapshot.roomLocked
                    ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                    : 'border-slate-700 bg-[#0b111e] text-slate-300 hover:border-sky-400'
                }`}
              >
                {snapshot.roomLocked ? 'Unlock Room' : 'Lock Room'}
              </button>
            )}
            <div className="flex items-center border border-slate-700 bg-[#090f1d] p-0.5">
              <button
                type="button"
                data-testid="map-preview-3d"
                onClick={() => setMapPreviewMode('3d')}
                className={`px-2.5 py-1 text-[10px] font-mono-num uppercase cursor-pointer ${
                  mapPreviewMode === '3d'
                    ? 'bg-sky-400 text-slate-950 font-bold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                3D View
              </button>
              <button
                type="button"
                data-testid="map-preview-blueprint"
                onClick={() => setMapPreviewMode('blueprint')}
                className={`px-2.5 py-1 text-[10px] font-mono-num uppercase cursor-pointer ${
                  mapPreviewMode === 'blueprint'
                    ? 'bg-amber-400 text-slate-950 font-bold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Blueprint
              </button>
            </div>
            <div className="px-3 py-1 bg-[#0b1220] border border-slate-700 text-right">
              <div className="text-[8px] font-mono-num uppercase text-slate-400">CLOSES IN</div>
              <div className="text-base font-mono-num font-extrabold text-amber-300 tabular-nums leading-none">
                {formatTimer(lobby.stageTimeRemainingSec)}
              </div>
            </div>
            <button
              type="button"
              onClick={onBackToTitle}
              className="px-3 py-1.5 text-xs font-mono-num uppercase border border-slate-700 bg-[#0b111e] text-slate-300 hover:border-amber-400 cursor-pointer"
            >
              Leave
            </button>
          </div>
        </div>

        {/* 6 Sector Cards */}
        <div className="my-auto grid grid-cols-2 lg:grid-cols-3 gap-2.5">
          {MAP_LIST.map((mapDef) => {
            const tally = lobby.votes.find((v) => v.mapId === mapDef.id);
            const voteCount = tally?.votes ?? 0;
            const isMyVote = lobby.humanVoteMapId === mapDef.id;
            const isLeading = lobby.winningMapId === mapDef.id;
            return (
              <button
                key={mapDef.id}
                type="button"
                data-testid={`vote-map-${mapDef.id}`}
                onClick={() => onVoteMap(mapDef.id, false)}
                className={`group flex flex-col text-left border p-2.5 transition-colors cursor-pointer ${
                  isMyVote
                    ? 'border-amber-400 bg-[#171d2c] shadow-[0_0_18px_rgba(250,204,21,0.2)]'
                    : isLeading
                      ? 'border-sky-400/75 bg-[#0f1a2d]'
                      : 'border-slate-700/80 bg-[#0a101d]/90 hover:border-sky-400/60'
                }`}
              >
                <div className="relative w-full aspect-[16/10] border border-slate-800 bg-[#070b14] overflow-hidden mb-2">
                  {mapPreviewMode === '3d' ? (
                    <>
                      <img
                        src={`${assetBase}previews/map_${mapDef.id}.png`}
                        alt={`${mapDef.name} preview`}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#070b14]/90 to-transparent" />
                      <div className="pointer-events-none absolute bottom-1.5 left-2 right-2 flex items-center justify-between text-[9px] font-mono-num uppercase">
                        <span className="text-sky-300 font-bold">
                          {mapDef.rappels.length > 0 ? `${mapDef.rappels.length} Rappels · 2F` : 'Symmetric Spire'}
                        </span>
                        <span className="text-amber-300 font-bold">
                          {mapDef.objectiveSites.length} Sites
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-[#080d18]">
                      <MapBlueprintSvg mapDef={mapDef} size={180} />
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 mb-0.5">
                  <span className="text-[9px] font-mono-num uppercase tracking-wider text-slate-400">
                    {mapDef.environmentTag}
                  </span>
                  <span
                    data-testid={`vote-count-${mapDef.id}`}
                    className={`px-1.5 py-0.5 text-[10px] font-mono-num font-bold ${
                      isMyVote
                        ? 'bg-amber-400 text-slate-950'
                        : isLeading
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                          : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {voteCount} {voteCount === 1 ? 'VOTE' : 'VOTES'}
                  </span>
                </div>

                <div className="text-base font-display font-extrabold uppercase text-white">
                  {mapDef.name}
                </div>
                <div className="text-[11px] text-slate-400 line-clamp-2 mt-0.5 flex-1">
                  {mapDef.subtitle}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/90 pt-3">
          <div className="text-xs font-mono-num text-slate-300">
            LEADING SECTOR:{' '}
            <span className="text-amber-300 font-bold uppercase">{winningMap.name}</span>
          </div>
          <button
            type="button"
            data-testid="lock-map-vote"
            onClick={() => onVoteMap(lobby.humanVoteMapId ?? lobby.winningMapId, true)}
            className="px-6 py-2.5 sci-btn-primary text-xs sm:text-sm font-display font-extrabold uppercase tracking-wider cursor-pointer"
          >
            Confirm Sector & Continue →
          </button>
        </div>
      </div>
    );
  }

  // STAGE 2: OPERATOR BAN PHASE (with Persistent Top Match Bar)
  if (lobby.stage === 'operator_ban') {
    const targetRole = isAttacker ? 'defender' : 'attacker';
    const candidates = OPERATOR_LIST.filter(
      (op) => op.role === targetRole || op.role === 'flex'
    );
    const voteMap =
      targetRole === 'attacker'
        ? lobby.banVotes?.attacker ?? {}
        : lobby.banVotes?.defender ?? {};
    const myBanVote = lobby.humanBanVote ?? candidates[0]!.id;
    const banOp = OPERATORS[myBanVote];

    return (
      <div
        data-testid="siege-operator-ban"
        className="fixed inset-0 z-30 h-screen w-screen overflow-hidden flex flex-col justify-between bg-[#060a14]/86 select-none"
      >
        <PersistentTopMatchBar
          snapshot={snapshot}
          activeMap={activeMap}
          myTeam={myTeam}
          localPlayerId={localPlayerId}
          onOpenSettings={onOpenSettings}
          onBackToTitle={onBackToTitle}
        />

        <div className="flex-1 min-h-0 px-5 sm:px-8 py-4 flex flex-col items-center justify-center gap-5">
          <div className="text-center space-y-1">
            <div className="text-[11px] font-mono-num uppercase tracking-[0.22em] text-amber-300">
              OPERATOR BAN PHASE · {myTeam === 'cobalt' ? 'BLUE' : 'YELLOW'} TEAM
            </div>
            <h2 className="text-2xl sm:text-3xl font-display font-extrabold uppercase tracking-wide text-white">
              Vote to Ban {targetRole === 'defender' ? 'Defender' : 'Attacker'} Unit
            </h2>
          </div>

          <div className="flex flex-col md:flex-row items-center gap-6">
            <OperatorEmblemGrid
              operators={candidates}
              selectedOperatorId={myBanVote}
              onSelectOperator={(id) => onBanOperator?.(id, false)}
              teamAccent="crimson"
              voteCounts={voteMap}
              dataAttrName="ban-operator"
              showFlexBadge
            />

            <div className="w-[260px] bg-[#090f1d]/90 border border-amber-400/45 p-4 space-y-3">
              <div className="flex items-center gap-3">
                <OperatorEmblem operatorId={banOp.id} size={46} />
                <div>
                  <div className="text-lg font-display font-extrabold uppercase text-white leading-none">
                    {banOp.codename}
                  </div>
                  <div className="text-[10px] font-mono-num uppercase text-amber-300 mt-1">
                    {banOp.specialty}
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                {banOp.gadgetName}: {banOp.gadgetSummary}
              </p>
              <button
                type="button"
                data-testid="lock-operator-ban"
                onClick={() => onBanOperator?.(myBanVote, true)}
                className="w-full py-2.5 sci-btn-primary text-xs font-display font-extrabold uppercase tracking-wider cursor-pointer"
              >
                Confirm Ban ({banOp.codename})
              </button>
            </div>
          </div>
        </div>

        <div className="px-6 pb-3 text-center text-[10px] font-mono-num uppercase tracking-wider text-slate-400">
          Banned operators are locked for both squads across this match
        </div>
      </div>
    );
  }

  // STAGE 3: CONNECTED 4-STEP PRE-ROUND FLOW (LOCATIONS — OPERATORS — LOADOUT — READY)
  const primaryOptions = getOperatorPrimaryOptions(currentOpId);
  const secondaryOptions = getSecondaryGadgetOptions(isAttacker);
  const activeWeapon = me?.weapon ?? selectedOp.defaultWeapon;
  const activeSecondary = me?.secondaryGadget ?? secondaryOptions[0];
  const activeAttachments = me?.attachments ?? DEFAULT_ATTACHMENTS;

  const currentStepIdx = DEPLOY_STEPS.findIndex((s) => s.id === deployStep);
  const isOperatorBgMode = deployStep === 'operators';

  const stepNext = () => {
    const next = DEPLOY_STEPS[Math.min(DEPLOY_STEPS.length - 1, currentStepIdx + 1)];
    if (next) setDeployStep(next.id);
  };

  return (
    <div
      data-testid="siege-deploy-select"
      className="fixed inset-0 z-30 h-screen w-screen overflow-hidden flex flex-col justify-between select-none"
      style={{
        background: isOperatorBgMode
          ? 'linear-gradient(90deg, rgba(6,10,20,0.92) 0%, rgba(6,10,20,0.72) 48%, rgba(6,10,20,0.12) 100%)'
          : 'rgba(6, 10, 20, 0.88)',
      }}
    >
      {/* Persistent Top Match Bar */}
      <PersistentTopMatchBar
        snapshot={snapshot}
        activeMap={activeMap}
        myTeam={myTeam}
        localPlayerId={localPlayerId}
        onOpenSettings={onOpenSettings}
        onBackToTitle={onBackToTitle}
      />

      {/* Connected 4-Step Progress Stepper on Upper-Left */}
      <div className="px-4 sm:px-7 pt-1 pb-2 flex items-center justify-between gap-4 shrink-0">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-6 sm:gap-9">
            {DEPLOY_STEPS.map((step, idx) => {
              const active = step.id === deployStep;
              const completed = idx < currentStepIdx;
              return (
                <button
                  key={step.id}
                  type="button"
                  data-testid={`lobby-step-${step.id}`}
                  onClick={() => setDeployStep(step.id)}
                  className={`text-xs sm:text-[13px] font-display font-bold uppercase tracking-[0.14em] transition-colors cursor-pointer ${
                    active
                      ? 'text-white'
                      : completed
                        ? 'text-sky-300 hover:text-white'
                        : 'text-slate-500 hover:text-slate-200'
                  }`}
                >
                  {step.label}
                </button>
              );
            })}
          </div>
          {/* Connected hairline + crisp circular step dots */}
          <div className="relative flex items-center justify-between px-4 h-3">
            <div className="absolute left-4 right-4 top-1/2 -translate-y-1/2 h-[1.5px] bg-slate-700/80" />
            <div
              className="absolute left-4 top-1/2 -translate-y-1/2 h-[2px] bg-amber-400 transition-all duration-200"
              style={{
                width: `calc(${(currentStepIdx / (DEPLOY_STEPS.length - 1)) * 100}% - 16px)`,
              }}
            />
            {DEPLOY_STEPS.map((step, idx) => {
              const active = step.id === deployStep;
              const completed = idx < currentStepIdx;
              return (
                <button
                  key={`dot-${step.id}`}
                  type="button"
                  aria-label={`Go to ${step.label}`}
                  onClick={() => setDeployStep(step.id)}
                  className={`relative z-10 w-3 h-3 rounded-full border-2 transition-all cursor-pointer ${
                    active
                      ? 'border-amber-400 bg-white scale-110 shadow-[0_0_8px_rgba(250,204,21,0.85)]'
                      : completed
                        ? 'border-sky-400 bg-sky-400'
                        : 'border-slate-500 bg-[#070b14]'
                  }`}
                />
              );
            })}
          </div>
        </div>

        {/* Compact Side Status & Quick-Deploy Shortcut */}
        <div className="hidden sm:flex items-center gap-2.5 text-[11px] font-mono-num">
          <span
            className={`px-2 py-0.5 border font-bold uppercase ${
              myTeam === 'cobalt'
                ? 'border-sky-400/60 bg-sky-500/15 text-sky-200'
                : 'border-amber-400/60 bg-amber-400/15 text-amber-200'
            }`}
          >
            {myTeam === 'cobalt' ? 'BLUE' : 'YELLOW'} ·{' '}
            {isTactical ? (isAttacker ? 'ATTACKERS' : 'DEFENDERS') : 'SQUAD'}
          </span>
          {deployStep !== 'ready' && (
            <button
              type="button"
              data-testid="enter-building-btn"
              onClick={onReadyDeploy}
              className="px-3.5 py-1 sci-btn-primary text-[11px] font-display font-extrabold uppercase tracking-wider cursor-pointer"
            >
              Deploy Now →
            </button>
          )}
        </div>
      </div>

      {/* MAIN STEP BODY (Zero Scrolling) */}
      <div className="flex-1 min-h-0 px-4 sm:px-7 py-2 overflow-hidden">
        {/* TAB 1: LOCATIONS (Site / Spawn Vote + Blueprint Map) */}
        {deployStep === 'locations' && (
          <div className="h-full grid grid-cols-12 gap-5 items-center overflow-hidden">
            {/* Left Column: Compact Vote Cards with Live Teammate Vote Pips */}
            <div className="col-span-5 flex flex-col gap-2.5 max-h-full">
              <div className="text-[10px] font-mono-num uppercase tracking-[0.18em] text-sky-300">
                {isTactical && !isAttacker && lobby.siteVotes?.length
                  ? 'DEFENSE · VOTE BOMB SITE PAIR'
                  : 'SELECT INSERTION POINT'}
              </div>

              {isTactical && !isAttacker && lobby.siteVotes && lobby.siteVotes.length > 0 ? (
                <div className="space-y-2">
                  {lobby.siteVotes.map((sv) => {
                    const active = sv.pairId === lobby.selectedSitePairId;
                    return (
                      <button
                        key={sv.pairId}
                        type="button"
                        disabled={sv.locked}
                        data-site-pair={sv.pairId}
                        onClick={() => onSelectSite?.(sv.pairId)}
                        className={`w-full px-3.5 py-2.5 border text-left transition-colors flex items-center justify-between gap-3 ${
                          sv.locked
                            ? 'border-slate-800 bg-slate-900/40 text-slate-500 cursor-not-allowed'
                            : active
                              ? 'border-amber-400 bg-[#1a1a12]/90 text-white cursor-pointer shadow-[0_0_14px_rgba(250,204,21,0.2)]'
                              : 'border-slate-700/80 bg-[#0a101d]/90 text-slate-200 hover:border-sky-400/70 cursor-pointer'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="px-1.5 py-0.5 text-[9px] font-mono-num font-bold bg-slate-800 text-sky-300">
                              {sv.floorLabel}
                            </span>
                            <span className="text-sm font-display font-bold uppercase truncate">
                              {sv.label}
                            </span>
                          </div>
                          {/* Live Teammate Vote Pips */}
                          <div className="flex items-center gap-1.5 mt-1.5">
                            {Array.from({ length: 5 }).map((_, pipIdx) => (
                              <span
                                key={pipIdx}
                                className={`w-2.5 h-2.5 rounded-full border ${
                                  pipIdx < sv.votes
                                    ? myTeam === 'cobalt'
                                      ? 'bg-sky-400 border-sky-300'
                                      : 'bg-amber-400 border-amber-300'
                                    : 'border-slate-600 bg-transparent'
                                }`}
                              />
                            ))}
                            <span className="text-[10px] font-mono-num text-slate-400 ml-1">
                              {sv.locked ? 'WON · LOCKED' : `${sv.votes} VOTES`}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-2">
                  {spawnOptions.map((sp) => {
                    const active = sp.id === activeSpawnId;
                    const voters = teamPlayers.filter(
                      (p) => (p.selectedSpawnId ?? spawnOptions[0]?.id) === sp.id
                    );
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        data-spawn={sp.id}
                        onClick={() => onSelectSpawn(sp.id)}
                        className={`w-full px-3.5 py-2.5 border text-left transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                          active
                            ? 'border-sky-400 bg-[#0e1e33]/92 text-white shadow-[0_0_14px_rgba(56,189,248,0.2)]'
                            : 'border-slate-700/80 bg-[#0a101d]/90 text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="px-1.5 py-0.5 text-[9px] font-mono-num font-bold bg-slate-800 text-amber-300">
                              {sp.floorLabel}
                            </span>
                            <span className="text-sm font-display font-bold uppercase truncate">
                              {sp.label}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 mt-1.5">
                            {Array.from({ length: 5 }).map((_, pipIdx) => (
                              <span
                                key={pipIdx}
                                className={`w-2.5 h-2.5 rounded-full border ${
                                  pipIdx < voters.length
                                    ? myTeam === 'cobalt'
                                      ? 'bg-sky-400 border-sky-300'
                                      : 'bg-amber-400 border-amber-300'
                                    : 'border-slate-600 bg-transparent'
                                }`}
                              />
                            ))}
                            <span className="text-[10px] font-mono-num text-slate-400 ml-1">
                              {voters.length} SQUAD
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                onClick={stepNext}
                className="mt-1 px-4 py-2 sci-btn-primary text-xs font-display font-extrabold uppercase tracking-wider w-fit cursor-pointer"
              >
                Next: Operators →
              </button>
            </div>

            {/* Right Side: Interactive Blueprint Map */}
            <div className="col-span-7 h-full flex flex-col items-center justify-center gap-2 min-h-0">
              <div className="h-[340px] xl:h-[430px] aspect-square border border-slate-700/80 bg-[#080d18] overflow-hidden shadow-[0_14px_34px_rgba(2,6,14,0.75)]">
                <MapBlueprintSvg
                  mapDef={activeMap}
                  size={280}
                  team={myTeam}
                  spawns={spawnOptions}
                  selectedSpawnId={activeSpawnId}
                  onSelectSpawn={onSelectSpawn}
                  showLabels
                />
              </div>
              <div className="flex items-center gap-4 text-[10px] font-mono-num text-slate-400">
                <span>
                  <strong className="text-amber-400">■</strong> Soft Wall
                </span>
                <span>
                  <strong className="text-sky-400">■</strong> Glass
                </span>
                <span>
                  <strong className="text-amber-300">▲</strong> Rappel Anchor
                </span>
                <span>Click Pin to Set Insertion</span>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: OPERATORS (ZERO SCROLLING: 5-Col Square Emblem Grid + Live 3D Operator & Info Panel) */}
        {deployStep === 'operators' && (
          <div className="h-full grid grid-cols-12 gap-4 items-center overflow-hidden">
            {/* Left Half: Siege Side-Locked Header + Role Micro-Filter + Compact Square Emblem Grid */}
            <div className="col-span-5 flex flex-col gap-2.5 pointer-events-auto">
              {isTactical ? (
                <div className="flex flex-wrap items-center justify-between gap-2 max-w-[395px]">
                  <div
                    data-testid="tactical-side-roster-header"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 border text-[11px] font-display font-extrabold uppercase tracking-[0.14em] ${
                      isAttacker
                        ? 'border-sky-400/70 bg-sky-500/15 text-sky-200'
                        : 'border-amber-400/70 bg-amber-400/15 text-amber-200'
                    }`}
                  >
                    <TeamSideIconSvg
                      side={isAttacker ? 'attack' : 'defense'}
                      className="w-3.5 h-3.5"
                    />
                    <span>
                      {isAttacker ? 'ATTACKING · ATTACKERS' : 'DEFENDING · DEFENDERS'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'all', label: `ALL (${sideOperators.length})` },
                        {
                          id: isAttacker ? 'attacker' : 'defender',
                          label: isAttacker
                            ? `ATK (${sideOperators.filter((o) => o.role === 'attacker').length})`
                            : `DEF (${sideOperators.filter((o) => o.role === 'defender').length})`,
                        },
                        {
                          id: 'flex',
                          label: `FLX (${sideOperators.filter((o) => o.role === 'flex').length})`,
                        },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setRoleFilter(tab.id)}
                        className={`px-2 py-0.5 text-[10px] font-mono-num font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                          roleFilter === tab.id
                            ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                            : 'border-slate-700/80 bg-[#0b111e]/90 text-slate-400 hover:text-slate-100'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 'all', label: 'ALL' },
                      { id: 'attacker', label: 'ATK' },
                      { id: 'defender', label: 'DEF' },
                      { id: 'flex', label: 'FLX' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setRoleFilter(tab.id)}
                      className={`px-2.5 py-0.5 text-[10px] font-mono-num font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                        roleFilter === tab.id
                          ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                          : 'border-slate-700/80 bg-[#0b111e]/90 text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}

              <OperatorEmblemGrid
                operators={filteredOperators}
                selectedOperatorId={currentOpId}
                onSelectOperator={onSelectOperator}
                teamAccent={myTeam}
                bannedIds={isTactical ? bannedSet : undefined}
                takenIds={takenByTeammate}
                showFlexBadge={isTactical}
              />
            </div>

            {/* Right Half: Translucent Info Panel floating cleanly beside/over lower-right 3D Operator */}
            <div className="col-span-7 h-full flex items-end xl:items-center justify-start xl:pl-4 pb-2 pointer-events-none">
              <OperatorTacticalInfoPanel
                operatorId={currentOpId}
                activePrimaryWeapon={activeWeapon}
                activeSecondaryGadget={activeSecondary}
                teamAccent={myTeam}
                testId="lobby-operator-card"
                footer={
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setDeployStep('loadout')}
                      className="px-4 py-1.5 sci-btn-cyan text-[11px] font-display font-extrabold uppercase tracking-wider cursor-pointer"
                    >
                      Customize Loadout →
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeployStep('ready')}
                      className="px-4 py-1.5 sci-btn-primary text-[11px] font-display font-extrabold uppercase tracking-wider cursor-pointer"
                    >
                      Confirm Pick
                    </button>
                  </div>
                }
              />
            </div>
          </div>
        )}

        {/* TAB 3: LOADOUT (Shared Visual Weapon & Attachment Customizer) */}
        {deployStep === 'loadout' && (
          <VisualLoadoutCustomizer
            weaponId={activeWeapon}
            primaryOptions={primaryOptions}
            attachments={activeAttachments}
            secondaryGadget={activeSecondary}
            secondaryOptions={secondaryOptions}
            teamAccent={myTeam}
            onChangeWeapon={(wid) => onSelectLoadout?.(wid, undefined, undefined)}
            onChangeAttachments={(patch) => onSelectLoadout?.(undefined, undefined, patch)}
            onChangeSecondaryGadget={(sg) => onSelectLoadout?.(undefined, sg, undefined)}
          />
        )}

        {/* TAB 4: READY (5 Side-by-Side Operator Cards + Lock-In Countdown) */}
        {deployStep === 'ready' && (
          <div className="h-full flex flex-col justify-between gap-3 py-1 overflow-hidden">
            <div className="flex-1 min-h-0 grid grid-cols-5 gap-2.5 xl:gap-3.5 items-stretch">
              {Array.from({ length: 5 }).map((_, idx) => {
                const p = teamPlayers[idx];
                const isMe = p?.id === localPlayerId;
                const op = p ? OPERATORS[p.operatorId] : null;
                const spawnLabel =
                  isTactical && !isAttacker && lobby.siteVotes?.length
                    ? lobby.siteVotes.find((s) => s.pairId === lobby.selectedSitePairId)?.label ?? 'SITE'
                    : spawnOptions.find((s) => s.id === (p?.selectedSpawnId ?? activeSpawnId))?.label ??
                      'INSERTION';
                const pWeapon = p ? WEAPONS[p.weapon] : null;
                const pSec = p?.secondaryGadget
                  ? SECONDARY_GADGET_META[p.secondaryGadget].shortLabel
                  : 'BREACH';

                return (
                  <div
                    key={p?.id ?? `ready-slot-${idx}`}
                    className={`flex flex-col justify-between p-3 border bg-[#090f1d]/90 transition-colors ${
                      isMe
                        ? myTeam === 'cobalt'
                          ? 'border-sky-400 shadow-[0_0_20px_rgba(56,189,248,0.22)]'
                          : 'border-amber-400 shadow-[0_0_20px_rgba(250,204,21,0.22)]'
                        : 'border-slate-700/75'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-mono-num uppercase tracking-wider text-slate-400 truncate">
                          {p?.name ?? 'STANDBY'}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 text-[9px] font-mono-num font-bold uppercase ${
                            isMe
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-sky-500/20 text-sky-300'
                          }`}
                        >
                          {isMe ? 'YOU' : 'READY'}
                        </span>
                      </div>

                      <div className="py-3 flex flex-col items-center justify-center bg-[#060a14]/75 border border-slate-800/80">
                        {op ? (
                          <OperatorEmblem operatorId={op.id} size={60} />
                        ) : (
                          <span className="text-2xl font-display font-bold text-slate-600">?</span>
                        )}
                        <div className="mt-2 text-base font-display font-extrabold uppercase tracking-wide text-white">
                          {op?.codename ?? 'UNASSIGNED'}
                        </div>
                        <div className="text-[9px] font-mono-num uppercase text-amber-300">
                          {op?.specialty ?? 'SLOT OPEN'}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2 pt-2 border-t border-slate-800/80 text-[10px] font-mono-num">
                      {p && pWeapon && (
                        <div className="flex items-center justify-between gap-1 text-slate-200">
                          <WeaponSilhouetteSvg weapon={p.weapon} className="w-12 h-3.5 text-slate-200" />
                          <span className="truncate">{pWeapon.name}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-1 text-slate-400">
                        <span>GADGET</span>
                        <span className="text-sky-300 font-bold">{pSec}</span>
                      </div>
                      <div className="px-2 py-1 bg-[#060a14] border border-slate-800 text-[9px] text-amber-200 uppercase truncate text-center">
                        {spawnLabel}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Bottom Lock-In Countdown & Deploy CTA */}
            <div className="flex items-center justify-between gap-4 border-t border-slate-800/90 pt-2.5 shrink-0">
              <div className="flex items-center gap-3 text-xs font-mono-num text-slate-300">
                <span className="uppercase tracking-wider text-slate-400">AUTO-DEPLOY IN</span>
                <span className="text-lg font-extrabold text-amber-300 tabular-nums">
                  {formatTimer(lobby.stageTimeRemainingSec)}
                </span>
              </div>
              <button
                type="button"
                data-testid="enter-building-btn"
                onClick={onReadyDeploy}
                className="px-7 py-2.5 sci-btn-primary text-sm font-display font-extrabold uppercase tracking-[0.14em] cursor-pointer"
              >
                Ready · Enter Building →
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Slim Bottom Status Hint */}
      <div className="px-4 sm:px-7 pb-2 flex items-center justify-between text-[10px] font-mono-num text-slate-500 shrink-0">
        <span>
          {activeMap.name.toUpperCase()} · {isTactical ? 'TACTICAL BREACH 5v5' : 'CLASSIC SKIRMISH 8v8'}
        </span>
        <span>CLICK STEPPER TO REVIEW LOCATIONS / OPERATORS / LOADOUT / READY</span>
      </div>
    </div>
  );
});
