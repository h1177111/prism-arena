import React from 'react';
import { ARENA_BOXES, ARENA_HALF_SIZE } from '../shared/arena.ts';
import {
  WEAPONS,
  type EliminationEvent,
  type MatchSnapshot,
  type WeaponId,
} from '../shared/types.ts';
import type { EngineHudFrame } from '../game/LaserArenaEngine.ts';

interface GameHudProps {
  hud: EngineHudFrame;
  snapshot: MatchSnapshot | null;
  localPlayerId: string | null;
  killFeed: EliminationEvent[];
  muted: boolean;
  onToggleMute: () => void;
  onPause: () => void;
  onToggleScoreboard: () => void;
  onSelectWeapon: (weapon: WeaponId) => void;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  snapshot,
  localPlayerId,
  killFeed,
  muted,
  onToggleMute,
  onPause,
  onToggleScoreboard,
  onSelectWeapon,
}) => {
  const cobaltScore = snapshot?.teamScores.cobalt ?? 0;
  const crimsonScore = snapshot?.teamScores.crimson ?? 0;
  const timeRemaining = snapshot?.timeRemainingSec ?? 240;
  const targetScore = snapshot?.targetScore ?? 50;
  const lowHp = hud.alive && hud.hp <= 30;
  const spec = WEAPONS[hud.weapon];

  const mapSize = 136;
  const toMapCoord = (worldVal: number) =>
    ((worldVal + ARENA_HALF_SIZE) / (ARENA_HALF_SIZE * 2)) * mapSize;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none">
      {/* Subtle Peripheral Damage / Critical Low-HP Vignette */}
      {(hud.damageFlashAlpha > 0.02 || lowHp) && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            boxShadow: `inset 0 0 90px rgba(225, 29, 72, ${
              Math.max(lowHp ? 0.35 : 0, hud.damageFlashAlpha * 0.65)
            })`,
          }}
        />
      )}

      {/* TOP-LEFT: Corner Radar Minimap (projects real ARENA_BOXES geometry) */}
      <div className="fixed top-4 left-4 flex flex-col gap-1.5">
        <div
          className="relative rounded-md border border-slate-700/80 overflow-hidden"
          style={{ width: mapSize, height: mapSize, backgroundColor: 'rgba(10, 15, 24, 0.84)' }}
        >
          <svg
            viewBox={`0 0 ${mapSize} ${mapSize}`}
            width={mapSize}
            height={mapSize}
            aria-label="Arena Radar"
          >
            {/* Arena geometry obstacles */}
            {ARENA_BOXES.filter((b) => b.kind !== 'wall').map((box) => {
              const x = toMapCoord(box.minX);
              const y = toMapCoord(box.minZ);
              const w = Math.max(2, toMapCoord(box.maxX) - x);
              const h = Math.max(2, toMapCoord(box.maxZ) - y);
              return (
                <rect
                  key={box.id}
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  fill={box.kind === 'platform' ? '#1e293b' : '#334155'}
                  opacity={box.kind === 'platform' ? 0.65 : 0.9}
                />
              );
            })}

            {/* Pickups */}
            {snapshot?.pickups
              .filter((p) => p.active)
              .map((pk) => (
                <rect
                  key={pk.id}
                  x={toMapCoord(pk.x) - 2}
                  y={toMapCoord(pk.z) - 2}
                  width={4}
                  height={4}
                  fill={pk.kind === 'overcharge' ? '#f59e0b' : '#38bdf8'}
                />
              ))}

            {/* Players */}
            {snapshot?.players
              .filter((p) => p.deadUntil <= Date.now() && p.id !== localPlayerId)
              .map((p) => (
                <circle
                  key={p.id}
                  cx={toMapCoord(p.x)}
                  cy={toMapCoord(p.z)}
                  r={2.8}
                  fill={p.team === 'cobalt' ? '#22d3ee' : '#fb7185'}
                />
              ))}

            {/* Local Player Arrow */}
            {(() => {
              const lx = toMapCoord(hud.localX);
              const ly = toMapCoord(hud.localZ);
              const deg = (-hud.localYaw * 180) / Math.PI;
              return (
                <g transform={`translate(${lx}, ${ly}) rotate(${deg})`}>
                  <polygon points="0,-5 3.6,4 0,2 -3.6,4" fill="#fbbf24" />
                </g>
              );
            })()}
          </svg>
        </div>
        <div className="flex items-center justify-between text-[11px] font-mono-num text-slate-300 hud-text-shadow px-0.5">
          <span>TAGS {hud.kills}</span>
          <span>SCORE {hud.score}</span>
        </div>
      </div>

      {/* TOP-CENTER: Team Score & Match Timer Cluster */}
      <div className="fixed top-4 left-1/2 -translate-x-1/2 flex items-center gap-3 px-4 py-2 rounded-md border border-slate-700/80 bg-[#0b101b]/90">
        <div className="flex items-center gap-2">
          <span className="text-[11px] uppercase tracking-wider text-cyan-300 font-semibold">
            Cobalt
          </span>
          <span
            data-testid="score-cobalt"
            className="text-2xl font-display font-bold text-cyan-400 tabular-nums leading-none"
          >
            {cobaltScore}
          </span>
        </div>

        <div className="px-3 border-x border-slate-700/80 text-center">
          <div className="text-base font-mono-num font-bold text-slate-100 leading-none">
            {formatClock(timeRemaining)}
          </div>
          <div className="text-[10px] text-slate-400 font-mono-num mt-0.5">
            GOAL {targetScore}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            data-testid="score-crimson"
            className="text-2xl font-display font-bold text-rose-400 tabular-nums leading-none"
          >
            {crimsonScore}
          </span>
          <span className="text-[11px] uppercase tracking-wider text-rose-300 font-semibold">
            Crimson
          </span>
        </div>
      </div>

      {/* TOP-RIGHT: Utility Buttons + Compact Kill Feed */}
      <div className="fixed top-4 right-4 flex flex-col items-end gap-2">
        <div className="flex items-center gap-1.5 pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            aria-label={muted ? 'Unmute Audio [M]' : 'Mute Audio [M]'}
            title="Mute [M]"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="w-9 h-9 flex items-center justify-center rounded-md border border-slate-700/80 bg-[#0b101b]/90 text-slate-200 hover:border-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M11 5L6 9H2v6h4l5 4V5z" />
              {muted ? (
                <path d="M23 9l-6 6M17 9l6 6" />
              ) : (
                <path d="M15.54 8.46a5 5 0 010 7.07M19.07 4.93a10 10 0 010 14.14" />
              )}
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label="Scoreboard [Tab]"
            title="Scoreboard [Tab]"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleScoreboard();
            }}
            className="w-9 h-9 flex items-center justify-center rounded-md border border-slate-700/80 bg-[#0b101b]/90 text-slate-200 hover:border-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label="Pause Game [P]"
            title="Pause [P]"
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="w-9 h-9 flex items-center justify-center rounded-md border border-slate-700/80 bg-[#0b101b]/90 text-slate-200 hover:border-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="6" y="4" width="4" height="16" />
              <rect x="14" y="4" width="4" height="16" />
            </svg>
          </button>
        </div>

        {/* Kill Feed */}
        <div className="flex flex-col items-end gap-1 mt-1">
          {killFeed.slice(0, 3).map((ev) => (
            <div
              key={ev.id}
              className="px-2.5 py-1 rounded bg-[#0b101b]/85 border border-slate-800 text-xs font-medium flex items-center gap-1.5"
            >
              <span className={ev.killerTeam === 'cobalt' ? 'text-cyan-300' : 'text-rose-300'}>
                {ev.killerName}
              </span>
              <span className="text-slate-400">tagged</span>
              <span className={ev.victimTeam === 'cobalt' ? 'text-cyan-300' : 'text-rose-300'}>
                {ev.victimName}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* CENTER CROSSHAIR + HITMARKER */}
      <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
        <svg viewBox="0 0 40 40" width="40" height="40">
          {/* Outer reticle ticks */}
          <line x1="20" y1="7" x2="20" y2="14" stroke="#f8fafc" strokeWidth="1.8" opacity="0.85" />
          <line x1="20" y1="26" x2="20" y2="33" stroke="#f8fafc" strokeWidth="1.8" opacity="0.85" />
          <line x1="7" y1="20" x2="14" y2="20" stroke="#f8fafc" strokeWidth="1.8" opacity="0.85" />
          <line x1="26" y1="20" x2="33" y2="20" stroke="#f8fafc" strokeWidth="1.8" opacity="0.85" />
          <circle cx="20" cy="20" r="1.6" fill="#fbbf24" />

          {/* Hitmarker X */}
          {hud.hitmarkerAlpha > 0.05 && (
            <g
              stroke={hud.hitmarkerLethal ? '#fb7185' : '#fbbf24'}
              strokeWidth="2.4"
              opacity={hud.hitmarkerAlpha}
            >
              <line x1="11" y1="11" x2="16" y2="16" />
              <line x1="29" y1="11" x2="24" y2="16" />
              <line x1="11" y1="29" x2="16" y2="24" />
              <line x1="29" y1="29" x2="24" y2="24" />
            </g>
          )}
        </svg>
        {hud.reloading && (
          <div className="text-[11px] font-mono-num text-amber-300 text-center -mt-1 hud-text-shadow">
            VENTING
          </div>
        )}
      </div>

      {/* RESPAWN STATUS */}
      {!hud.alive && (
        <div className="fixed top-1/3 left-1/2 -translate-x-1/2 px-5 py-2.5 rounded-md border border-rose-500/60 bg-[#0b101b]/90 text-center">
          <div className="text-xs uppercase tracking-wider text-rose-300 font-semibold">
            Armor Depleted
          </div>
          <div className="text-xl font-display font-bold text-slate-100 tabular-nums">
            Respawning in {Math.max(1, hud.respawnSec)}s
          </div>
        </div>
      )}

      {/* BOTTOM-LEFT: Shield & Hull Integrity Cluster */}
      <div className="fixed bottom-4 left-4 w-64 px-3.5 py-3 rounded-md border border-slate-700/80 bg-[#0b101b]/90 space-y-2">
        <div className="flex items-baseline justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
            Shield
          </span>
          <span data-testid="hud-shield" className="text-lg font-display font-bold text-cyan-300 tabular-nums leading-none">
            {Math.round(hud.shield)}
          </span>
        </div>
        <div className="h-2 bg-slate-800 rounded-sm overflow-hidden">
          <div
            className="h-full bg-cyan-400 transition-[width] duration-75"
            style={{ width: `${Math.max(0, Math.min(100, (hud.shield / hud.maxShield) * 100))}%` }}
          />
        </div>

        <div className="flex items-baseline justify-between pt-0.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
            Integrity
          </span>
          <span data-testid="hud-hp" className="text-2xl font-display font-bold text-slate-100 tabular-nums leading-none">
            {Math.round(hud.hp)}
          </span>
        </div>
        <div className="h-2.5 bg-slate-800 rounded-sm overflow-hidden">
          <div
            className={`h-full transition-[width] duration-75 ${lowHp ? 'bg-rose-500' : 'bg-amber-400'}`}
            style={{ width: `${Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100))}%` }}
          />
        </div>

        {hud.overcharged && (
          <div className="text-[11px] font-mono-num text-amber-300 pt-0.5">
            OVERCHARGE ACTIVE · 1.35x RATE
          </div>
        )}
      </div>

      {/* BOTTOM-RIGHT: Weapon Selector & Energy Cell Cluster */}
      <div className="fixed bottom-4 right-4 flex flex-col items-end gap-2">
        <div className="flex items-center gap-1.5 pointer-events-auto">
          {(['pulse', 'scatter', 'rail'] as WeaponId[]).map((wid) => {
            const w = WEAPONS[wid];
            const active = hud.weapon === wid;
            return (
              <button
                key={wid}
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSelectWeapon(wid);
                }}
                className={`px-2.5 py-1.5 rounded-md border text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-amber-400 bg-[#172033] text-slate-100'
                    : 'border-slate-700/80 bg-[#0b101b]/88 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="text-[11px] font-semibold whitespace-nowrap">
                  [{w.keyHint}] {w.name}
                </div>
                <div className="text-[10px] text-slate-400 whitespace-nowrap">{w.role}</div>
              </button>
            );
          })}
        </div>

        <div className="w-60 px-3.5 py-2.5 rounded-md border border-slate-700/80 bg-[#0b101b]/90">
          <div className="flex items-baseline justify-between mb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
              {spec.name} · [R] Vent
            </span>
            <span data-testid="hud-energy" className="text-xl font-display font-bold text-amber-300 tabular-nums leading-none">
              {Math.round(hud.energy)}/{spec.maxEnergy}
            </span>
          </div>
          <div className="h-2 bg-slate-800 rounded-sm overflow-hidden">
            <div
              className="h-full bg-amber-400 transition-[width] duration-75"
              style={{ width: `${Math.max(0, Math.min(100, (hud.energy / spec.maxEnergy) * 100))}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
