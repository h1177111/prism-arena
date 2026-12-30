import React, { useMemo, useState } from 'react';
import {
  BARREL_SPECS,
  DEFAULT_ATTACHMENTS,
  GRIP_SPECS,
  SIGHT_SPECS,
  type BarrelId,
  type GripId,
  type SightId,
  type WeaponAttachments,
} from '../shared/gunplay.ts';
import { ARENA_HALF_SIZE, getTeamSpawnPool } from '../shared/arena.ts';
import { MAP_LIST, getMapDefinition, type MapDefinition, type NamedSpawnPoint } from '../shared/maps.ts';
import {
  OPERATOR_LIST,
  OPERATORS,
  getOperatorPrimaryOptions,
  getSecondaryGadgetOptions,
  type OperatorId,
  type OperatorRole,
} from '../shared/operators.ts';
import {
  WEAPONS,
  type MapId,
  type MatchSnapshot,
  type SecondaryGadgetId,
  type WeaponId,
} from '../shared/types.ts';
import { OperatorEmblem } from './OperatorEmblem.tsx';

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
  onHostControl?: (action: 'lock_room' | 'start_match', locked?: boolean) => void;
}

function toBlueprintCoord(val: number, size: number): number {
  return ((val + ARENA_HALF_SIZE) / (ARENA_HALF_SIZE * 2)) * size;
}

const MapBlueprintSvg: React.FC<{
  mapDef: MapDefinition;
  size: number;
  team?: 'cobalt' | 'crimson';
  spawns?: NamedSpawnPoint[];
  selectedSpawnId?: string | null;
  onSelectSpawn?: (spawnId: string) => void;
  showLabels?: boolean;
}> = ({ mapDef, size, team, spawns: explicitSpawns, selectedSpawnId, onSelectSpawn, showLabels = false }) => {
  const spawns = explicitSpawns ?? (team ? (team === 'cobalt' ? mapDef.cobaltSpawns : mapDef.crimsonSpawns) : []);
  const activeSpawnId = selectedSpawnId ?? spawns[0]?.id ?? null;

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="w-full h-full block select-none"
      role="img"
      aria-label={`${mapDef.name} Blueprint`}
    >
      <rect x={0} y={0} width={size} height={size} fill="#0a0f18" />

      {/* Subtle architectural grid */}
      {[0.25, 0.5, 0.75].map((f) => (
        <g key={f} stroke="#162033" strokeWidth={0.7}>
          <line x1={f * size} y1={0} x2={f * size} y2={size} />
          <line x1={0} y1={f * size} x2={size} y2={f * size} />
        </g>
      ))}

      {/* 2F Floor Slabs & Platforms */}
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
              opacity={0.7}
            />
          );
        })}

      {/* Solid Walls, Cover, Soft Breach Walls & Glass */}
      {mapDef.boxes
        .filter((b) => b.kind !== 'floor_slab' && b.kind !== 'platform' && !b.id.startsWith('wall-'))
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

      {/* Rappel Points */}
      {mapDef.rappels.map((r) => {
        const rx = toBlueprintCoord(r.x, size);
        const ry = toBlueprintCoord(r.z, size);
        return (
          <polygon
            key={r.id}
            points={`${rx},${ry - 3.5} ${rx + 3},${ry + 2.5} ${rx - 3},${ry + 2.5}`}
            fill="#fbbf24"
          />
        );
      })}

      {/* Objective Sites A & B */}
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
              fill="rgba(245, 158, 11, 0.16)"
              stroke={site.code === 'A' ? '#f59e0b' : '#38bdf8'}
              strokeWidth={1.2}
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

      {/* Room Callout Labels */}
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
            stroke="#090d14"
            strokeWidth={2}
            paintOrder="stroke"
          >
            {rm.label}
          </text>
        ))}

      {/* Clickable Spawn Pins */}
      {spawns.map((sp) => {
        const sx = toBlueprintCoord(sp.x, size);
        const sy = toBlueprintCoord(sp.z, size);
        const active = sp.id === activeSpawnId;
        const pinColor = team === 'cobalt' ? '#22d3ee' : '#fb7185';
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
              fill={active ? pinColor : 'rgba(15, 23, 42, 0.92)'}
              stroke={active ? '#fef08a' : pinColor}
              strokeWidth={active ? 2 : 1.4}
            />
            <text
              x={sx}
              y={sy + 2.5}
              textAnchor="middle"
              fontSize={6}
              fontWeight="800"
              fill={active ? '#090d14' : '#f8fafc'}
            >
              {sp.floorLabel}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

export const SiegeLobbyModal: React.FC<SiegeLobbyModalProps> = ({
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
  onHostControl,
}) => {
  const isHost = Boolean(localPlayerId && snapshot.hostPlayerId === localPlayerId);
  const [roleFilter, setRoleFilter] = useState<'all' | OperatorRole>('all');
  const [mapPreviewMode, setMapPreviewMode] = useState<'3d' | 'blueprint'>('3d');
  const assetBase = (import.meta.env.BASE_URL || '/').endsWith('/')
    ? import.meta.env.BASE_URL || '/'
    : `${import.meta.env.BASE_URL}/`;
  const lobby = snapshot.lobby;
  const me = snapshot.players.find((p) => p.id === localPlayerId);
  const myTeam = me?.team ?? 'cobalt';
  const isTactical = snapshot.mode === 'tactical';
  const isAttacker = isTactical && snapshot.tactical ? myTeam === snapshot.tactical.attackingTeam : false;
  const activeMap = getMapDefinition(lobby.winningMapId || snapshot.mapId);

  const filteredOperators = useMemo(() => {
    if (roleFilter === 'all') return OPERATOR_LIST;
    return OPERATOR_LIST.filter((op) => op.role === roleFilter);
  }, [roleFilter]);

  const currentOpId = me?.operatorId ?? selectedOperatorId;
  const selectedOp = OPERATORS[currentOpId];
  const selectedWeapon = WEAPONS[selectedOp.defaultWeapon];
  const attackingTeam = snapshot.tactical?.attackingTeam ?? 'cobalt';
  const spawnOptions = getTeamSpawnPool(activeMap, snapshot.mode, myTeam, attackingTeam);
  const activeSpawnId = me?.selectedSpawnId ?? spawnOptions[0]?.id ?? '';

  if (lobby.stage === 'map_vote') {
    const winningMap = getMapDefinition(lobby.winningMapId);
    return (
      <div
        data-testid="siege-map-vote"
        className="fixed inset-0 z-30 flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
        style={{ background: 'rgba(6, 9, 17, 0.9)' }}
      >
        <div className="w-full max-w-5xl sci-panel sci-chamfer sci-grid-bg sci-corner-brackets p-4 sm:p-6 space-y-4 my-auto anim-modal-card">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-cyan-500/20 pb-3">
            <div>
              <div className="text-[11px] font-mono-num uppercase tracking-wider text-cyan-300">
                {isTactical ? 'Tactical Breach · Phase 1/2' : 'Classic Skirmish · Phase 1/2'} ·{' '}
                {myTeam.toUpperCase()} {isTactical ? (isAttacker ? '· ATTACKING' : '· DEFENDING') : ''}
                {snapshot.isPrivate && snapshot.roomCode ? ` · ROOM ${snapshot.roomCode}` : ''}
              </div>
              <h2 className="text-xl sm:text-2xl font-display font-extrabold text-slate-100">
                Vote Deployment Sector
              </h2>
            </div>

            <div className="flex items-center gap-3">
              {isHost && onHostControl && (
                <button
                  type="button"
                  onClick={() => onHostControl('lock_room', !snapshot.roomLocked)}
                  className={`px-2.5 py-1.5 text-[11px] font-mono-num font-bold uppercase sci-chamfer-sm border cursor-pointer ${
                    snapshot.roomLocked
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-slate-700 bg-[#0d1424] text-slate-300 hover:border-cyan-400'
                  }`}
                >
                  {snapshot.roomLocked ? 'Unlock Room' : 'Lock Room'}
                </button>
              )}
              <div
                className="flex items-center border border-slate-700/90 bg-[#0b111e] p-0.5 sci-chamfer-sm"
                role="group"
                aria-label="Map preview mode"
              >
                <button
                  type="button"
                  data-testid="map-preview-3d"
                  onClick={() => setMapPreviewMode('3d')}
                  className={`px-2.5 py-1 text-[11px] font-mono-num uppercase tracking-wider cursor-pointer transition-colors ${
                    mapPreviewMode === '3d'
                      ? 'bg-cyan-500 text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  3D View
                </button>
                <button
                  type="button"
                  data-testid="map-preview-blueprint"
                  onClick={() => setMapPreviewMode('blueprint')}
                  className={`px-2.5 py-1 text-[11px] font-mono-num uppercase tracking-wider cursor-pointer transition-colors ${
                    mapPreviewMode === 'blueprint'
                      ? 'bg-amber-400 text-slate-950 font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Blueprint
                </button>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-mono-num uppercase text-slate-400">Vote Closes</div>
                <div className="text-lg font-mono-num font-bold text-amber-300 tabular-nums">
                  {lobby.stageTimeRemainingSec}s
                </div>
              </div>
              <button
                type="button"
                onClick={onBackToTitle}
                className="px-3 py-1.5 text-xs font-semibold sci-chamfer-sm border border-slate-700 bg-[#0d1424] text-slate-300 hover:border-cyan-400 cursor-pointer"
              >
                Leave
              </button>
            </div>
          </div>

          {/* 4-Map Vote Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {MAP_LIST.map((mapDef) => {
              const tally = lobby.votes.find((v) => v.mapId === mapDef.id);
              const voteCount = tally?.votes ?? 0;
              const isMyVote = lobby.humanVoteMapId === mapDef.id;
              const isLeading = lobby.winningMapId === mapDef.id;
              const votersPreview =
                tally && tally.voterNames.length > 0
                  ? tally.voterNames.slice(0, 3).join(', ') +
                    (tally.voterNames.length > 3 ? ` +${tally.voterNames.length - 3}` : '')
                  : 'No votes yet';

              return (
                <button
                  key={mapDef.id}
                  type="button"
                  data-testid={`vote-map-${mapDef.id}`}
                  onClick={() => onVoteMap(mapDef.id, false)}
                  className={`group flex flex-col text-left sci-chamfer-sm border p-2.5 transition-colors cursor-pointer ${
                    isMyVote
                      ? 'border-amber-400 bg-[#172135]'
                      : isLeading
                        ? 'border-cyan-400/75 bg-[#111b2e]'
                        : 'border-slate-700/80 bg-[#0d1424] hover:border-cyan-400/60'
                  }`}
                >
                  <div className="relative w-full aspect-[16/10] border border-slate-800 bg-[#080d18] overflow-hidden mb-2.5">
                    {mapPreviewMode === '3d' ? (
                      <>
                        <img
                          src={`${assetBase}previews/map_${mapDef.id}.png`}
                          alt={`${mapDef.name} 3D tactical arena preview`}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#080d18]/90 via-[#080d18]/35 to-transparent" />
                        <div className="pointer-events-none absolute bottom-1.5 left-2 right-2 flex items-center justify-between text-[9px] font-mono-num uppercase tracking-wider">
                          <span className="text-cyan-200/95 font-bold">
                            {mapDef.rappels.length > 0
                              ? `${mapDef.rappels.length} Rappels · 2F`
                              : 'Symmetric Spire'}
                          </span>
                          <span className="text-amber-300/95 font-bold">
                            {mapDef.objectiveSites.length} Sites
                          </span>
                        </div>
                      </>
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-[#090f1d]">
                        <MapBlueprintSvg mapDef={mapDef} size={180} />
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[10px] font-mono-num uppercase tracking-wider text-slate-400">
                      {mapDef.environmentTag}
                    </span>
                    <span
                      data-testid={`vote-count-${mapDef.id}`}
                      className={`px-1.5 py-0.5 text-[11px] font-mono-num font-bold ${
                        isMyVote
                          ? 'bg-amber-400 text-slate-950'
                          : isLeading
                            ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                            : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {voteCount} {voteCount === 1 ? 'VOTE' : 'VOTES'}
                    </span>
                  </div>

                  <div className="text-sm font-display font-bold text-slate-100">{mapDef.name}</div>
                  <div className="text-[11px] text-slate-400 line-clamp-2 mt-0.5 flex-1">
                    {mapDef.subtitle}
                  </div>

                  <div className="mt-2 pt-1.5 border-t border-slate-800/80 flex items-center justify-between gap-1 text-[10px] text-slate-400">
                    <span className="truncate">{votersPreview}</span>
                    {isMyVote && <span className="text-amber-300 font-bold shrink-0">YOUR VOTE</span>}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Footer Action */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="text-xs text-slate-300">
              Leading Sector:{' '}
              <span className="font-display font-bold text-amber-300">{winningMap.name}</span> ·{' '}
              <span className="text-slate-400">
                {mapPreviewMode === '3d'
                  ? 'Live 3D PBR compound preview · Toggle Blueprint for breach walls & rappel lines'
                  : 'Amber = Breachable Soft Wall · Blue = Breakable Glass · Triangles = Rappel Lines'}
              </span>
            </div>
            <button
              type="button"
              data-testid="lock-map-vote"
              onClick={() => onVoteMap(lobby.humanVoteMapId ?? lobby.winningMapId, true)}
              className="px-5 py-2.5 sci-chamfer-sm sci-btn-primary text-sm font-display font-extrabold uppercase tracking-wide cursor-pointer whitespace-nowrap"
            >
              Confirm Map & Select Operator
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Stage 2 (Tactical): Operator Ban Phase
  if (lobby.stage === 'operator_ban') {
    const targetRole = isAttacker ? 'defender' : 'attacker';
    const candidates = OPERATOR_LIST.filter((op) => op.role === targetRole || op.role === 'flex');
    const voteMap = targetRole === 'attacker' ? lobby.banVotes?.attacker ?? {} : lobby.banVotes?.defender ?? {};
    const myBanVote = lobby.humanBanVote;

    return (
      <div
        data-testid="siege-operator-ban"
        className="fixed inset-0 z-30 flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
        style={{ background: 'rgba(6, 9, 17, 0.92)' }}
      >
        <div className="w-full max-w-4xl sci-panel sci-chamfer sci-grid-bg sci-corner-brackets p-4 sm:p-6 space-y-4 my-auto anim-modal-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rose-500/25 pb-3">
            <div>
              <div className="text-[11px] font-mono-num uppercase tracking-wider text-rose-300">
                {activeMap.name} · Operator Ban Phase · {myTeam.toUpperCase()} ({isAttacker ? 'ATTACKING' : 'DEFENDING'})
              </div>
              <h2 className="text-xl sm:text-2xl font-display font-extrabold text-slate-100">
                Vote to Ban {targetRole === 'defender' ? 'Defender' : 'Attacker'} Operator
              </h2>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="text-[10px] font-mono-num uppercase text-slate-400">Ban Locks In</div>
                <div className="text-lg font-mono-num font-bold text-rose-300 tabular-nums">
                  {lobby.stageTimeRemainingSec}s
                </div>
              </div>
              <button
                type="button"
                data-testid="lock-operator-ban"
                onClick={() => onBanOperator?.(myBanVote ?? candidates[0].id, true)}
                className="px-4 py-2 sci-chamfer-sm sci-btn-primary text-xs sm:text-sm font-display font-extrabold uppercase tracking-wide cursor-pointer"
              >
                Confirm Ban
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
            {candidates.map((op) => {
              const votes = voteMap[op.id] ?? 0;
              const selected = myBanVote === op.id;
              return (
                <button
                  key={op.id}
                  type="button"
                  data-ban-operator={op.id}
                  onClick={() => onBanOperator?.(op.id, false)}
                  className={`p-2 sci-chamfer-sm border text-left transition-colors cursor-pointer flex items-center gap-2 ${
                    selected
                      ? 'border-amber-400 bg-amber-950/40 text-amber-100'
                      : 'border-slate-700/80 bg-[#0d1424] text-slate-200 hover:border-amber-400/60'
                  }`}
                >
                  <OperatorEmblem operatorId={op.id} size={28} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-display font-bold truncate">{op.codename}</span>
                      <span className="text-[10px] font-mono-num px-1.5 py-0.5 bg-slate-800 text-amber-300">
                        {votes}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 truncate mt-0.5">{op.gadgetName}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // Stage 3: Operator + Loadout + Site/Spawn Selection
  const bannedSet = new Set(lobby.bannedOperators ?? []);
  const primaryOptions = getOperatorPrimaryOptions(currentOpId);
  const secondaryOptions = getSecondaryGadgetOptions(isAttacker);
  const activeWeapon = me?.weapon ?? selectedOp.defaultWeapon;
  const activeSecondary = me?.secondaryGadget ?? secondaryOptions[0];
  return (
    <div
      data-testid="siege-deploy-select"
      className="fixed inset-0 z-30 flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      style={{ background: 'rgba(6, 9, 17, 0.92)' }}
    >
      <div className="w-full max-w-5xl sci-panel sci-chamfer sci-grid-bg sci-corner-brackets p-4 sm:p-5 space-y-4 my-auto anim-modal-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-cyan-500/20 pb-3">
          <div>
            <div className="text-[11px] font-mono-num uppercase tracking-wider text-sky-300">
              {activeMap.name} · Phase 2/2 · {isTactical ? (myTeam === 'cobalt' ? 'BLUE' : 'YELLOW') : myTeam.toUpperCase()}{' '}
              {isTactical ? (isAttacker ? '· ATTACKING' : '· DEFENDING') : ''}
            </div>
            <h2 className="text-xl sm:text-2xl font-display font-extrabold text-slate-100">
              Select Operator & Insertion Point
            </h2>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="text-[10px] font-mono-num uppercase text-slate-400">Auto-Deploy</div>
              <div className="text-lg font-mono-num font-bold text-amber-300 tabular-nums">
                {lobby.stageTimeRemainingSec}s
              </div>
            </div>
            <button
              type="button"
              data-testid="enter-building-btn"
              onClick={onReadyDeploy}
              className="px-5 py-2.5 sci-chamfer-sm sci-btn-primary text-sm font-display font-extrabold uppercase tracking-wide cursor-pointer whitespace-nowrap"
            >
              Enter Building
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left: 14-Operator Roster */}
          <div className="lg:col-span-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                Operator Loadout ({OPERATOR_LIST.length})
              </span>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'attacker', label: 'ATK' },
                    { id: 'defender', label: 'DEF' },
                    { id: 'flex', label: 'FLX' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRoleFilter(tab.id)}
                    className={`px-2 py-1 text-[10px] font-semibold uppercase rounded border cursor-pointer ${
                      roleFilter === tab.id
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-[#111827] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-[320px] overflow-y-auto pr-0.5">
              {filteredOperators.map((op) => {
                const selected = op.id === currentOpId;
                const banned = isTactical && bannedSet.has(op.id);
                const roleColor =
                  op.role === 'attacker'
                    ? 'text-orange-300'
                    : op.role === 'defender'
                      ? 'text-cyan-300'
                      : 'text-amber-300';
                return (
                  <button
                    key={op.id}
                    type="button"
                    disabled={banned}
                    data-operator={op.id}
                    onClick={() => onSelectOperator(op.id)}
                    className={`px-2 py-1.5 rounded border text-left transition-colors flex items-center gap-2 ${
                      banned
                        ? 'border-rose-900/70 bg-rose-950/20 opacity-45 cursor-not-allowed'
                        : selected
                          ? 'border-amber-400 bg-[#172235] cursor-pointer'
                          : 'border-slate-700/80 bg-[#101725] hover:border-sky-400/70 cursor-pointer'
                    }`}
                  >
                    <OperatorEmblem operatorId={op.id} size={26} eliminated={banned} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-display font-bold text-slate-100 truncate">
                          {op.codename}
                        </span>
                        <span className={`text-[9px] font-mono-num uppercase ${banned ? 'text-rose-400 font-bold' : roleColor}`}>
                          {banned ? 'BAN' : op.role === 'attacker' ? 'ATK' : op.role === 'defender' ? 'DEF' : 'FLX'}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 truncate mt-0.5">{op.gadgetName}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Loadout Selector (Primary Weapon & Secondary Gadget) */}
            {onSelectLoadout && (
              <div className="grid grid-cols-2 gap-2 rounded border border-slate-700/80 bg-[#0d1424] p-2">
                <div>
                  <div className="text-[9px] font-mono-num uppercase text-slate-400 mb-1">Primary</div>
                  <div className="flex flex-wrap gap-1">
                    {primaryOptions.map((wid) => (
                      <button
                        key={wid}
                        type="button"
                        onClick={() => onSelectLoadout(wid, undefined)}
                        className={`px-2 py-0.5 text-[10px] font-mono-num border cursor-pointer ${
                          activeWeapon === wid
                            ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                            : 'border-slate-700 bg-slate-900 text-slate-300'
                        }`}
                      >
                        {WEAPONS[wid].name.split(' ')[0]}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] font-mono-num uppercase text-slate-400 mb-1">Secondary Gadget</div>
                  <div className="flex flex-wrap gap-1">
                    {secondaryOptions.map((sg) => (
                      <button
                        key={sg}
                        type="button"
                        onClick={() => onSelectLoadout(undefined, sg)}
                        className={`px-1.5 py-0.5 text-[10px] font-mono-num border cursor-pointer ${
                          activeSecondary === sg
                            ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                            : 'border-slate-700 bg-slate-900 text-slate-300'
                        }`}
                      >
                        {sg.replace(/_/g, ' ').replace('charge', '').trim()}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="col-span-2 grid grid-cols-3 gap-1.5 pt-1.5 border-t border-slate-800">
                  <div>
                    <div className="text-[8px] font-mono-num uppercase text-slate-400 mb-0.5">Sight</div>
                    <div className="flex flex-wrap gap-1">
                      {(['iron', 'holo', 'optic_2x'] as SightId[]).map((sid) => {
                        const activeSight = (me?.attachments ?? DEFAULT_ATTACHMENTS).sight;
                        return (
                          <button
                            key={sid}
                            type="button"
                            onClick={() => onSelectLoadout(undefined, undefined, { sight: sid })}
                            className={`px-1.5 py-0.5 text-[9px] font-mono-num border cursor-pointer ${
                              activeSight === sid
                                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                                : 'border-slate-700 bg-slate-900 text-slate-300'
                            }`}
                          >
                            {SIGHT_SPECS[sid].label.split(' ')[0]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <div className="text-[8px] font-mono-num uppercase text-slate-400 mb-0.5">Barrel</div>
                    <div className="flex flex-wrap gap-1">
                      {(['standard', 'compensator', 'muzzle_brake', 'suppressor'] as BarrelId[]).map((bid) => {
                        const activeBarrel = (me?.attachments ?? DEFAULT_ATTACHMENTS).barrel;
                        return (
                          <button
                            key={bid}
                            type="button"
                            onClick={() => onSelectLoadout(undefined, undefined, { barrel: bid })}
                            className={`px-1.5 py-0.5 text-[9px] font-mono-num border cursor-pointer ${
                              activeBarrel === bid
                                ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                                : 'border-slate-700 bg-slate-900 text-slate-300'
                            }`}
                          >
                            {BARREL_SPECS[bid].label.split(' ')[0]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <div className="text-[8px] font-mono-num uppercase text-slate-400 mb-0.5">Grip</div>
                    <div className="flex flex-wrap gap-1">
                      {(['none', 'vertical', 'angled'] as GripId[]).map((gid) => {
                        const activeGrip = (me?.attachments ?? DEFAULT_ATTACHMENTS).grip;
                        return (
                          <button
                            key={gid}
                            type="button"
                            onClick={() => onSelectLoadout(undefined, undefined, { grip: gid })}
                            className={`px-1.5 py-0.5 text-[9px] font-mono-num border cursor-pointer ${
                              activeGrip === gid
                                ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                                : 'border-slate-700 bg-slate-900 text-slate-300'
                            }`}
                          >
                            {GRIP_SPECS[gid].label.split(' ')[0]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div
              data-testid="lobby-operator-card"
              className="rounded border border-slate-700/80 bg-[#111928] p-3 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <OperatorEmblem operatorId={selectedOp.id} size={34} />
                  <div className="min-w-0">
                    <div className="text-sm font-display font-bold text-slate-100 truncate">
                      {selectedOp.codename} ·{' '}
                      <span className="text-xs font-medium text-amber-300">{selectedOp.specialty}</span>
                    </div>
                    <div className="flex items-center gap-3 text-[10px] font-mono-num text-slate-400 mt-0.5">
                      <span className="inline-flex items-center gap-1">
                        SPD
                        {[1, 2, 3].map((n) => (
                          <span
                            key={n}
                            className={`w-2 h-1.5 inline-block ${n <= selectedOp.speedRating ? 'bg-sky-400' : 'bg-slate-700'}`}
                          />
                        ))}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        ARM
                        {[1, 2, 3].map((n) => (
                          <span
                            key={n}
                            className={`w-2 h-1.5 inline-block ${n <= selectedOp.armorRating ? 'bg-amber-400' : 'bg-slate-700'}`}
                          />
                        ))}
                      </span>
                      <span>HP {selectedOp.maxHp}</span>
                    </div>
                  </div>
                </div>
                <span className="text-[10px] font-mono-num text-sky-300 shrink-0">
                  {selectedWeapon.name}
                </span>
              </div>
              <div className="text-xs text-slate-200">
                <span className="font-semibold text-sky-300">
                  [X] {selectedOp.gadgetName} ({selectedOp.maxCharges}×):
                </span>{' '}
                {selectedOp.gadgetSummary}
              </div>
            </div>
          </div>

          {/* Right: Interactive Floorplan & Spawn Picker */}
          <div className="lg:col-span-6 space-y-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold uppercase tracking-wider text-slate-300">
                Architectural Blueprint & Spawn Pins
              </span>
              <span className="font-mono-num text-slate-400">Click Pin to Set Entry</span>
            </div>

            <div className="w-full max-w-[340px] mx-auto aspect-square rounded border border-slate-700/80 overflow-hidden bg-[#0a0f18]">
              <MapBlueprintSvg
                mapDef={activeMap}
                size={260}
                team={myTeam}
                spawns={spawnOptions}
                selectedSpawnId={activeSpawnId}
                onSelectSpawn={onSelectSpawn}
                showLabels
              />
            </div>

            {isTactical && !isAttacker && lobby.siteVotes && lobby.siteVotes.length > 0 ? (
              <div className="space-y-1.5">
                <div className="text-[10px] font-mono-num uppercase text-cyan-300">
                  Vote Bomb Site Pair (Defence)
                </div>
                <div className="grid grid-cols-1 gap-1.5">
                  {lobby.siteVotes.map((sv) => {
                    const active = sv.pairId === lobby.selectedSitePairId;
                    return (
                      <button
                        key={sv.pairId}
                        type="button"
                        disabled={sv.locked}
                        data-site-pair={sv.pairId}
                        onClick={() => onSelectSite?.(sv.pairId)}
                        className={`px-2.5 py-2 rounded border text-left transition-colors flex items-center justify-between gap-2 ${
                          sv.locked
                            ? 'border-slate-800 bg-slate-900/40 text-slate-500 cursor-not-allowed'
                            : active
                              ? 'border-cyan-400 bg-[#122436] text-cyan-100 cursor-pointer'
                              : 'border-slate-700/80 bg-[#101725] text-slate-300 hover:border-slate-500 cursor-pointer'
                        }`}
                      >
                        <span className="text-xs font-semibold truncate">{sv.label}</span>
                        <span className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 shrink-0">
                          {sv.locked ? 'WON · LOCKED' : `${sv.votes} VOTES`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
            <div className="grid grid-cols-2 gap-1.5">
              {spawnOptions.map((sp) => {
                const active = sp.id === activeSpawnId;
                return (
                  <button
                    key={sp.id}
                    type="button"
                    data-spawn={sp.id}
                    onClick={() => onSelectSpawn(sp.id)}
                    className={`px-2.5 py-1.5 rounded border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      active
                        ? 'border-amber-400 bg-[#182235] text-amber-200'
                        : 'border-slate-700/80 bg-[#101725] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <span className="text-xs font-semibold truncate">{sp.label}</span>
                    <span className="text-[10px] font-mono-num px-1 py-0.5 rounded bg-slate-800 text-slate-200 shrink-0">
                      {sp.floorLabel}
                    </span>
                  </button>
                );
              })}
            </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
