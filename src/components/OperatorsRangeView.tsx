import React, { useMemo, useState } from 'react';
import type { EngineHudFrame, RangeHudStats } from '../game/LaserArenaEngine.ts';
import {
  OPERATOR_LIST,
  OPERATORS,
  type OperatorId,
  type OperatorRole,
} from '../shared/operators.ts';
import { WEAPONS, type WeaponId } from '../shared/types.ts';
import { TouchControls } from './TouchControls.tsx';

interface TopNavBarProps {
  activeTab: 'combat' | 'operators';
  operatorId: OperatorId;
  activeCombatants: number;
  onSelectTab: (tab: 'combat' | 'operators') => void;
}

export const TopNavBar: React.FC<TopNavBarProps> = ({
  activeTab,
  operatorId,
  activeCombatants,
  onSelectTab,
}) => {
  const selectedOp = OPERATORS[operatorId];

  return (
    <header className="w-full flex flex-wrap items-center justify-between gap-2.5 pointer-events-auto">
      <div className="flex items-center gap-2.5 sm:gap-3">
        <div className="flex items-center gap-2 px-3 py-1.5 sci-panel sci-chamfer-sm">
          <svg viewBox="0 0 28 28" className="w-5 h-5 shrink-0" aria-hidden="true">
            <polygon
              points="14,2 25,14 14,26 3,14"
              fill="#0b111e"
              stroke="#22d3ee"
              strokeWidth="2.2"
            />
            <polygon points="14,7 20,14 14,21 8,14" fill="#f59e0b" />
          </svg>
          <span className="text-xs sm:text-sm font-display font-extrabold tracking-wider text-slate-100 whitespace-nowrap">
            PRISM ARENA
          </span>
        </div>

        <nav
          aria-label="Primary sections"
          className="flex items-center gap-1.5"
        >
          <button
            type="button"
            data-testid="nav-combat"
            onClick={() => onSelectTab('combat')}
            className={`px-3.5 py-1.5 text-xs sm:text-sm font-display font-bold uppercase tracking-wider sci-chamfer-sm border transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'combat'
                ? 'sci-btn-primary text-slate-950'
                : 'bg-[#0b111e] border-slate-700 text-slate-300 hover:border-cyan-400/70 hover:text-cyan-200'
            }`}
          >
            Combat
          </button>
          <button
            type="button"
            data-testid="nav-operators"
            onClick={() => onSelectTab('operators')}
            className={`px-3.5 py-1.5 text-xs sm:text-sm font-display font-bold uppercase tracking-wider sci-chamfer-sm border transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'operators'
                ? 'sci-btn-cyan text-slate-950'
                : 'bg-[#0b111e] border-slate-700 text-slate-300 hover:border-cyan-400/70 hover:text-cyan-200'
            }`}
          >
            Operators & Range
          </button>
        </nav>
      </div>

      <div className="flex items-center gap-2 text-[11px] font-mono-num whitespace-nowrap">
        <button
          type="button"
          onClick={() => onSelectTab('operators')}
          className="px-2.5 py-1.5 sci-panel sci-chamfer-sm flex items-center gap-2 hover:border-cyan-400/70 transition-colors cursor-pointer whitespace-nowrap"
        >
          <span
            className="w-2 h-2 shrink-0"
            style={{ backgroundColor: selectedOp.accentHex }}
          />
          <span className="text-slate-400 uppercase hidden sm:inline">Unit</span>
          <span className="text-cyan-300 font-bold uppercase">{selectedOp.codename}</span>
        </button>
        <div className="px-2.5 py-1.5 sci-panel sci-chamfer-sm text-slate-300 tabular-nums whitespace-nowrap">
          8v8 · {activeCombatants} Active
        </div>
      </div>
    </header>
  );
};

interface OperatorsRangeViewProps {
  inRange: boolean;
  operatorId: OperatorId;
  activeCombatants: number;
  hud: EngineHudFrame;
  rangeStats: RangeHudStats;
  muted: boolean;
  touchEnabled: boolean;
  onSelectTab: (tab: 'combat' | 'operators') => void;
  onSelectOperator: (id: OperatorId) => void;
  onEnterRange: () => void;
  onExitRangeToOperators: () => void;
  onExitToCombat: () => void;
  onSetDistance: (m: 5 | 10 | 20 | 30) => void;
  onSetTargetMode: (mode: 'bullseye' | 'dummy') => void;
  onClearHits: () => void;
  onToggleMute: () => void;
  onToggleTouch: () => void;
  onSelectWeapon: (weapon: WeaponId) => void;
  onTriggerGadget: () => void;
  onTriggerBreachCharge: () => void;
  onToggleCrouch: () => void;
  onToggleProne: () => void;
  onLeanChange: (dir: -1 | 0 | 1) => void;
  onTouchMove: (right: number, forward: number, sprinting: boolean) => void;
  onTouchLook: (dx: number, dy: number) => void;
  onTouchFireChange: (firing: boolean) => void;
  onTouchJumpStart: () => void;
  onTouchJumpEnd: () => void;
  onTouchReload: () => void;
}

export const OperatorsRangeView: React.FC<OperatorsRangeViewProps> = ({
  inRange,
  operatorId,
  activeCombatants,
  hud,
  rangeStats,
  muted,
  touchEnabled,
  onSelectTab,
  onSelectOperator,
  onEnterRange,
  onExitRangeToOperators,
  onExitToCombat,
  onSetDistance,
  onSetTargetMode,
  onClearHits,
  onToggleMute,
  onToggleTouch,
  onSelectWeapon,
  onTriggerGadget,
  onTriggerBreachCharge,
  onToggleCrouch,
  onToggleProne,
  onLeanChange,
  onTouchMove,
  onTouchLook,
  onTouchFireChange,
  onTouchJumpStart,
  onTouchJumpEnd,
  onTouchReload,
}) => {
  const [roleFilter, setRoleFilter] = useState<'all' | OperatorRole>('all');

  const filteredOperators = useMemo(() => {
    if (roleFilter === 'all') return OPERATOR_LIST;
    return OPERATOR_LIST.filter((op) => op.role === roleFilter);
  }, [roleFilter]);

  const selectedOp = OPERATORS[inRange ? rangeStats.operatorId : operatorId];
  const defaultWeapon = WEAPONS[selectedOp.defaultWeapon];
  const activeWeapon = WEAPONS[hud.weapon];

  if (!inRange) {
    return (
      <div
        data-testid="operators-hangar"
        className="fixed inset-0 z-20 flex flex-col justify-between p-3.5 sm:p-6 md:p-8 overflow-y-auto pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(6,9,17,0.94) 0%, rgba(6,9,17,0.72) 48%, rgba(6,9,17,0.12) 100%)',
        }}
      >
        <TopNavBar
          activeTab="operators"
          operatorId={operatorId}
          activeCombatants={activeCombatants}
          onSelectTab={onSelectTab}
        />

        <div className="w-full max-w-6xl my-auto py-3 grid grid-cols-1 lg:grid-cols-12 gap-5 items-end pointer-events-none">
          {/* Left Side: Full 14-Operator Roster & Tactical Briefing */}
          <div className="lg:col-span-6 sci-panel sci-chamfer sci-grid-bg sci-corner-brackets p-4 sm:p-5 space-y-3.5 pointer-events-auto anim-title-enter">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cyan-500/20 pb-2.5">
              <div>
                <div className="text-[10px] font-mono-num uppercase tracking-widest text-cyan-300">
                  Robotics Unit Registry · {OPERATOR_LIST.length} Units
                </div>
                <h1 className="text-xl sm:text-2xl font-display font-extrabold text-slate-100">
                  Operators & Weapon Lab
                </h1>
              </div>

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
                    className={`px-2.5 py-1 text-[10px] font-mono-num font-bold uppercase tracking-wider sci-chamfer-sm border cursor-pointer transition-colors ${
                      roleFilter === tab.id
                        ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                        : 'border-slate-700 bg-[#0d1424] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-[250px] overflow-y-auto pr-0.5">
              {filteredOperators.map((op) => {
                const selected = op.id === operatorId;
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
                    data-operator={op.id}
                    onClick={() => onSelectOperator(op.id)}
                    className={`p-2 sci-chamfer-sm border text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-amber-400 bg-[#162136]'
                        : 'border-slate-700/80 bg-[#0d1424] hover:border-cyan-400/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-1.5 h-3 shrink-0"
                          style={{ backgroundColor: op.accentHex }}
                        />
                        <span className="text-xs font-display font-bold text-slate-100 truncate">
                          {op.codename}
                        </span>
                      </span>
                      <span className={`text-[9px] font-mono-num uppercase ${roleColor}`}>
                        {op.role === 'attacker' ? 'ATK' : op.role === 'defender' ? 'DEF' : 'FLX'}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 truncate mt-0.5 pl-3">
                      {op.gadgetName}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Selected Operator Deep Specs */}
            <div
              data-testid="selected-operator-card"
              className="sci-panel-amber sci-chamfer-sm p-3 sm:p-3.5 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="w-2.5 h-6"
                    style={{ backgroundColor: selectedOp.accentHex }}
                  />
                  <div>
                    <div className="text-base font-display font-extrabold text-slate-100 leading-none">
                      {selectedOp.codename}
                    </div>
                    <div className="text-[11px] font-medium text-amber-300 mt-0.5">
                      {selectedOp.specialty}
                    </div>
                  </div>
                </div>
                <span className="text-[11px] font-mono-num uppercase px-2 py-0.5 bg-[#090e19] border border-slate-700 text-cyan-300">
                  {defaultWeapon.name}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-[#090e19] border border-slate-800 py-1.5 px-2">
                  <div className="text-[9px] font-mono-num uppercase text-slate-400">Armor SHD</div>
                  <div className="text-sm font-display font-bold text-cyan-300 tabular-nums">
                    {selectedOp.baseShield}
                  </div>
                </div>
                <div className="bg-[#090e19] border border-slate-800 py-1.5 px-2">
                  <div className="text-[9px] font-mono-num uppercase text-slate-400">Integrity HP</div>
                  <div className="text-sm font-display font-bold text-amber-300 tabular-nums">
                    {selectedOp.maxHp}
                  </div>
                </div>
                <div className="bg-[#090e19] border border-slate-800 py-1.5 px-2">
                  <div className="text-[9px] font-mono-num uppercase text-slate-400">Mobility</div>
                  <div className="text-sm font-display font-bold text-slate-100 tabular-nums">
                    {Math.round(selectedOp.speedMultiplier * 100)}%
                  </div>
                </div>
              </div>

              <div className="text-xs text-slate-200 leading-relaxed">
                <span className="font-semibold text-cyan-300">
                  [X] {selectedOp.gadgetName} ({selectedOp.maxCharges}×):
                </span>{' '}
                {selectedOp.gadgetSummary}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
              <button
                type="button"
                data-testid="enter-firing-range-btn"
                onClick={onEnterRange}
                className="flex-1 py-2.5 px-4 text-sm font-display font-extrabold uppercase tracking-wider sci-btn-cyan sci-chamfer-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                Test in Firing Range
              </button>
              <button
                type="button"
                onClick={onExitToCombat}
                className="py-2.5 px-4 text-xs sm:text-sm font-display font-bold uppercase tracking-wider sci-btn-primary sci-chamfer-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                Combat Lobby
              </button>
            </div>
          </div>

          {/* Right Side: Live 3D Range Bay Preview Calibration Strip */}
          <div className="lg:col-span-6 flex flex-col items-end justify-end pointer-events-auto">
            <div className="w-full max-w-md sci-panel sci-chamfer-sm p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono-num">
                <span className="uppercase tracking-wider text-cyan-300">
                  Live Firing Bay Calibration
                </span>
                <span className="text-amber-300 tabular-nums">{rangeStats.liveDistanceM} M</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  {([5, 10, 20, 30] as const).map((dist) => (
                    <button
                      key={dist}
                      type="button"
                      onClick={() => onSetDistance(dist)}
                      className={`px-2.5 py-1 text-[11px] font-mono-num font-bold border sci-chamfer-sm cursor-pointer transition-colors ${
                        rangeStats.distanceM === dist
                          ? 'border-cyan-400 bg-cyan-500/25 text-cyan-200'
                          : 'border-slate-700 bg-[#0d1424] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {dist}M
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onSetTargetMode('bullseye')}
                    className={`px-2.5 py-1 text-[10px] font-mono-num font-bold uppercase border sci-chamfer-sm cursor-pointer ${
                      rangeStats.targetMode === 'bullseye'
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-[#0d1424] text-slate-300'
                    }`}
                  >
                    Bullseye
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetTargetMode('dummy')}
                    className={`px-2.5 py-1 text-[10px] font-mono-num font-bold uppercase border sci-chamfer-sm cursor-pointer ${
                      rangeStats.targetMode === 'dummy'
                        ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                        : 'border-slate-700 bg-[#0d1424] text-slate-300'
                    }`}
                  >
                    Dummy
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="text-[10px] sm:text-xs text-slate-400 font-mono-num">
          Select an Operator unit and click Test in Firing Range to calibrate weapons, [Q]/[E] peek, [C] crouch & [Z] prone.
        </div>
      </div>
    );
  }

  // Live Interactive 3D Firing Range HUD (Siege Range Inspired)
  const hitColor =
    hud.hitmarkerKind === 'lethal'
      ? '#fb7185'
      : hud.hitmarkerKind === 'shield-break'
        ? '#22d3ee'
        : hud.hitmarkerKind === 'shield'
          ? '#38bdf8'
          : '#fbbf24';
  const hitAnimClass =
    hud.hitmarkerKind === 'lethal'
      ? 'anim-hitmarker-lethal'
      : hud.hitmarkerKind === 'shield-break'
        ? 'anim-hitmarker-shield-break'
        : hud.hitmarkerKind === 'shield'
          ? 'anim-hitmarker-shield'
          : 'anim-hitmarker-hull';
  const crosshairPulse = hud.hitPulseAlpha > 0.04;
  const accuracyPct =
    rangeStats.shotsFired > 0
      ? Math.round((rangeStats.hits / rangeStats.shotsFired) * 100)
      : 0;

  return (
    <div data-testid="firing-range-hud" className="fixed inset-0 z-20 pointer-events-none select-none">
      {/* Subtle R6 Siege Optic Peripheral Vignette */}
      {hud.adsBlend > 0.08 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            opacity: hud.adsBlend * (hud.weapon === 'rail' ? 0.85 : 0.42),
            background:
              hud.weapon === 'rail'
                ? 'radial-gradient(circle at center, transparent 34%, rgba(5, 8, 16, 0.52) 56%, rgba(3, 6, 12, 0.88) 78%)'
                : 'radial-gradient(circle at center, transparent 48%, rgba(5, 8, 16, 0.34) 82%)',
          }}
        />
      )}

      {/* Touch controls when enabled on mobile/tablet */}
      {touchEnabled && (
        <TouchControls
          reloading={hud.reloading}
          gadgetCharges={3}
          gadgetCooldownSec={0}
          breachCharges={2}
          breachCooldownSec={0}
          crouching={hud.crouching}
          prone={hud.prone}
          lean={hud.leanTarget}
          rappelling={false}
          hasInteractPrompt={false}
          onMove={onTouchMove}
          onLook={onTouchLook}
          onFireChange={onTouchFireChange}
          onJumpStart={onTouchJumpStart}
          onJumpEnd={onTouchJumpEnd}
          onReload={onTouchReload}
          onGadget={onTriggerGadget}
          onBreachCharge={onTriggerBreachCharge}
          onToggleCrouch={onToggleCrouch}
          onToggleProne={onToggleProne}
          onLeanChange={onLeanChange}
          onInteractChange={() => {}}
        />
      )}

      {/* TOP-CENTER: Operator Emblem + Infinity Reserve Badge + Live Accuracy Telemetry */}
      <div className="fixed top-2.5 sm:top-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1">
        <div className="flex items-center gap-2.5 px-3 py-1.5 sci-panel sci-chamfer-sm">
          <div
            className="w-6 h-6 flex items-center justify-center border border-slate-600 text-[10px] font-display font-extrabold text-slate-950"
            style={{ backgroundColor: selectedOp.accentHex }}
          >
            {selectedOp.codename.slice(0, 2).toUpperCase()}
          </div>
          <span className="text-xs sm:text-sm font-display font-bold text-slate-100 uppercase tracking-wider whitespace-nowrap">
            {selectedOp.codename}
          </span>
          <span className="text-lg sm:text-xl font-bold text-cyan-300 leading-none" title="Unlimited Energy">
            ∞
          </span>
          <span className="hidden sm:inline text-[10px] font-mono-num uppercase text-amber-300 border-l border-slate-700 pl-2.5 whitespace-nowrap">
            FIRING RANGE · {rangeStats.liveDistanceM}M
          </span>
        </div>

        <div className="flex items-center gap-3 px-2.5 py-0.5 bg-[#090e19] border border-slate-800 text-[10px] font-mono-num text-slate-300 tabular-nums whitespace-nowrap">
          <span>
            HITS <strong className="text-cyan-300">{rangeStats.hits}</strong>/{rangeStats.shotsFired}
          </span>
          <span>
            ACC <strong className="text-amber-300">{accuracyPct}%</strong>
          </span>
          <span>
            CRIT <strong className="text-rose-300">{rangeStats.bullseyeHits}</strong>
          </span>
          <span>
            DMG <strong className="text-slate-100">{rangeStats.totalDamage}</strong>
          </span>
        </div>
      </div>

      {/* TOP-RIGHT: Quick Switch / Clear / Return */}
      <div className="fixed top-2.5 right-2.5 sm:top-4 sm:right-4 z-20 flex items-center gap-1.5 pointer-events-auto">
        <button
          type="button"
          tabIndex={-1}
          data-testid="range-switch-op-btn"
          onClick={(e) => {
            e.currentTarget.blur();
            onExitRangeToOperators();
          }}
          className="px-2.5 py-1.5 text-[10px] sm:text-xs font-display font-bold uppercase tracking-wider sci-panel sci-chamfer-sm text-cyan-200 hover:border-cyan-400 cursor-pointer whitespace-nowrap"
        >
          Operators [Tab]
        </button>
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onExitToCombat();
          }}
          className="px-2.5 py-1.5 text-[10px] sm:text-xs font-display font-bold uppercase tracking-wider sci-panel sci-chamfer-sm text-amber-200 hover:border-amber-400 cursor-pointer whitespace-nowrap"
        >
          Combat [Esc]
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label="Toggle Touch Controls"
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleTouch();
          }}
          className={`w-8 h-8 flex items-center justify-center border sci-chamfer-sm cursor-pointer ${
            touchEnabled
              ? 'border-amber-400 bg-[#1a160c] text-amber-300'
              : 'border-slate-700 bg-[#0b111e] text-slate-300 hover:border-cyan-400'
          }`}
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="2" y="6" width="20" height="12" rx="3" />
            <path d="M6 12h4M8 10v4M15.5 11h.01M18 13h.01" />
          </svg>
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label={muted ? 'Unmute [M]' : 'Mute [M]'}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          className="w-8 h-8 flex items-center justify-center border border-slate-700 bg-[#0b111e] text-slate-300 hover:border-cyan-400 sci-chamfer-sm cursor-pointer"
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
      </div>

      {/* LEFT DIEGETIC RANGE CONSOLE: 5M/10M/20M/30M + Bullseye/Dummy + Scatter Plot + CLEAR */}
      <div
        data-testid="range-console"
        className="fixed left-2.5 sm:left-4 top-16 sm:top-20 z-20 w-[198px] sm:w-[244px] sci-panel sci-chamfer sci-grid-bg p-2.5 sm:p-3 space-y-2 pointer-events-auto"
      >
        <div className="flex items-center justify-between gap-2 border-b border-cyan-500/20 pb-1.5">
          <span className="text-[10px] font-mono-num uppercase tracking-wider text-cyan-300">
            Range Console
          </span>
          <span className="text-xs font-mono-num font-bold text-amber-300 tabular-nums">
            {rangeStats.liveDistanceM} M
          </span>
        </div>

        {/* Distance Stack + Target Mode Side-by-Side */}
        <div className="grid grid-cols-12 gap-2">
          <div className="col-span-4 flex flex-col gap-1">
            {([5, 10, 20, 30] as const).map((d) => {
              const active = rangeStats.distanceM === d;
              return (
                <button
                  key={d}
                  type="button"
                  tabIndex={-1}
                  data-testid={`range-dist-${d}`}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSetDistance(d);
                  }}
                  className={`py-1 px-1 text-[10px] font-mono-num font-bold border sci-chamfer-sm cursor-pointer transition-colors ${
                    active
                      ? 'border-cyan-400 bg-cyan-500/25 text-cyan-100'
                      : 'border-slate-700 bg-[#0d1424] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {d} M
                </button>
              );
            })}
          </div>

          <div className="col-span-8 flex flex-col gap-1.5">
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                tabIndex={-1}
                data-testid="range-mode-bullseye"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSetTargetMode('bullseye');
                }}
                className={`py-1 text-[9px] font-mono-num font-bold uppercase border cursor-pointer ${
                  rangeStats.targetMode === 'bullseye'
                    ? 'border-cyan-400 bg-cyan-500/25 text-cyan-100'
                    : 'border-slate-700 bg-[#0d1424] text-slate-400'
                }`}
              >
                Bullseye
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-testid="range-mode-dummy"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSetTargetMode('dummy');
                }}
                className={`py-1 text-[9px] font-mono-num font-bold uppercase border cursor-pointer ${
                  rangeStats.targetMode === 'dummy'
                    ? 'border-rose-400 bg-rose-500/25 text-rose-100'
                    : 'border-slate-700 bg-[#0d1424] text-slate-400'
                }`}
              >
                Dummy
              </button>
            </div>

            {rangeStats.targetMode === 'bullseye' ? (
              <div className="w-full aspect-square bg-[#080c15] border border-slate-700/80 p-1">
                <svg viewBox="0 0 100 100" className="w-full h-full block" aria-label="Target Hit Map">
                  {[44, 34, 24, 14].map((r, idx) => (
                    <circle
                      key={r}
                      cx={50}
                      cy={50}
                      r={r}
                      fill={idx % 2 === 0 ? '#162033' : '#0f172a'}
                      stroke="#475569"
                      strokeWidth="0.9"
                    />
                  ))}
                  <circle cx={50} cy={50} r={9} fill="#e11d48" opacity={0.85} />
                  <line x1="50" y1="4" x2="50" y2="96" stroke="#334155" strokeWidth="0.6" />
                  <line x1="4" y1="50" x2="96" y2="50" stroke="#334155" strokeWidth="0.6" />
                  {rangeStats.hitPoints.slice(-30).map((dot, idx) => (
                    <circle
                      key={idx}
                      cx={50 + dot.x * 42}
                      cy={50 - dot.y * 42}
                      r={dot.critical ? 2.6 : 2.1}
                      fill={dot.critical ? '#fef08a' : '#fb7185'}
                    />
                  ))}
                </svg>
              </div>
            ) : (
              <div className="flex-1 bg-[#080c15] border border-slate-700/80 p-2 flex flex-col justify-between text-[10px] font-mono-num">
                <div className="text-rose-300 font-bold uppercase">Combat Rig</div>
                <div className="space-y-1">
                  <div className="flex justify-between">
                    <span className="text-cyan-300">SHD</span>
                    <span>{rangeStats.dummyShield}/{rangeStats.dummyMaxShield}</span>
                  </div>
                  <div className="h-1.5 bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-cyan-400 transition-[width] duration-75"
                      style={{
                        width: `${Math.max(0, (rangeStats.dummyShield / Math.max(1, rangeStats.dummyMaxShield)) * 100)}%`,
                      }}
                    />
                  </div>
                  <div className="flex justify-between pt-0.5">
                    <span className="text-amber-300">HP</span>
                    <span>{rangeStats.dummyHp}/{rangeStats.dummyMaxHp}</span>
                  </div>
                  <div className="h-1.5 bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-rose-500 transition-[width] duration-75"
                      style={{
                        width: `${Math.max(0, (rangeStats.dummyHp / Math.max(1, rangeStats.dummyMaxHp)) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-mono-num text-slate-300 tabular-nums">
            LAST: <strong className="text-amber-300">{rangeStats.lastHitDamage}</strong> DMG
          </span>
          <button
            type="button"
            tabIndex={-1}
            data-testid="range-clear-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              onClearHits();
            }}
            className="px-3 py-1 text-[10px] font-display font-bold uppercase tracking-wider border border-slate-600 bg-[#131c30] hover:border-amber-400 text-slate-200 sci-chamfer-sm cursor-pointer"
          >
            CLEAR
          </button>
        </div>
      </div>

      {/* CENTER CROSSHAIR + R6 SIEGE ADS OPTIC RETICLE + DYNAMIC SHAKE & HITMARKER */}
      <div
        data-testid="crosshair"
        data-ads={hud.isAds ? 'true' : 'false'}
        className="fixed left-1/2 top-1/2 z-15 pointer-events-none"
        style={{
          transform: `translate3d(calc(-50% + ${hud.shakeX.toFixed(2)}px), calc(-50% + ${hud.shakeY.toFixed(2)}px), 0) rotate(${hud.shakeRot.toFixed(2)}deg)`,
        }}
      >
        <svg viewBox="0 0 56 56" width="56" height="56" className="overflow-visible">
          {(() => {
            const ads = Math.max(0, Math.min(1, hud.adsBlend));
            const hipAlpha = Math.max(0, 1 - ads * 1.35);
            const adsAlpha = Math.max(0, Math.min(1, (ads - 0.12) / 0.88));
            const gapKick = hud.hitPulseAlpha * 2.2 * hud.hitmarkerIntensity - ads * 3.5;
            const tickStroke = crosshairPulse ? hitColor : '#f8fafc';
            const opticColor = crosshairPulse
              ? hitColor
              : hud.weapon === 'rail'
                ? '#38bdf8'
                : hud.weapon === 'scatter'
                  ? '#34d399'
                  : '#fbbf24';

            return (
              <>
                {hipAlpha > 0.02 && (
                  <g
                    stroke={tickStroke}
                    strokeWidth="1.8"
                    opacity={(crosshairPulse ? 0.95 : 0.85) * hipAlpha}
                    strokeLinecap="round"
                  >
                    <line x1="28" y1={14 - gapKick} x2="28" y2={21 - gapKick * 0.4} />
                    <line x1="28" y1={35 + gapKick * 0.4} x2="28" y2={42 + gapKick} />
                    <line x1={14 - gapKick} y1="28" x2={21 - gapKick * 0.4} y2="28" />
                    <line x1={35 + gapKick * 0.4} y1="28" x2={42 + gapKick} y2="28" />
                  </g>
                )}

                {adsAlpha > 0.02 && (
                  <g opacity={adsAlpha} fill="none" strokeLinecap="round" strokeLinejoin="round">
                    {hud.weapon === 'pulse' && (
                      <>
                        <circle cx="28" cy="28" r="14.5" stroke={opticColor} strokeWidth="1.25" opacity="0.88" />
                        <line x1="28" y1="11.5" x2="28" y2="15.5" stroke={opticColor} strokeWidth="1.4" />
                        <line x1="28" y1="40.5" x2="28" y2="44.5" stroke={opticColor} strokeWidth="1.4" />
                        <line x1="11.5" y1="28" x2="15.5" y2="28" stroke={opticColor} strokeWidth="1.4" />
                        <line x1="40.5" y1="28" x2="44.5" y2="28" stroke={opticColor} strokeWidth="1.4" />
                      </>
                    )}
                    {hud.weapon === 'scatter' && (
                      <>
                        <path d="M 16 19 A 14 14 0 0 0 16 37" stroke={opticColor} strokeWidth="1.6" opacity="0.9" />
                        <path d="M 40 19 A 14 14 0 0 1 40 37" stroke={opticColor} strokeWidth="1.6" opacity="0.9" />
                        <line x1="28" y1="15" x2="28" y2="19" stroke={opticColor} strokeWidth="1.4" opacity="0.75" />
                      </>
                    )}
                    {hud.weapon === 'rail' && (
                      <>
                        <circle cx="28" cy="28" r="24" stroke="#0f172a" strokeWidth="2.4" opacity="0.75" />
                        <circle cx="28" cy="28" r="22.8" stroke={opticColor} strokeWidth="0.9" opacity="0.45" />
                        <path d="M 24.4 31.2 L 28 27.6 L 31.6 31.2" stroke={opticColor} strokeWidth="1.65" />
                        <line x1="28" y1="33" x2="28" y2="49" stroke={opticColor} strokeWidth="1.05" opacity="0.78" />
                        <line x1="25.5" y1="37" x2="30.5" y2="37" stroke={opticColor} strokeWidth="1.0" opacity="0.72" />
                        <line x1="26.2" y1="42" x2="29.8" y2="42" stroke={opticColor} strokeWidth="0.95" opacity="0.65" />
                        <line x1="8" y1="28" x2="20" y2="28" stroke={opticColor} strokeWidth="0.9" opacity="0.6" />
                        <line x1="36" y1="28" x2="48" y2="28" stroke={opticColor} strokeWidth="0.9" opacity="0.6" />
                      </>
                    )}
                  </g>
                )}

                {!(hud.weapon === 'rail' && adsAlpha > 0.65) && (
                  <circle
                    cx="28"
                    cy="28"
                    r={(ads > 0.45 ? 1.35 : 1.6) + hud.hitPulseAlpha * 1.1}
                    fill={crosshairPulse ? hitColor : ads > 0.35 ? opticColor : '#fbbf24'}
                  />
                )}
              </>
            );
          })()}

          {hud.hitmarkerSeq > 0 && hud.hitmarkerAlpha > 0.02 && (
            <g
              key={hud.hitmarkerSeq}
              data-testid="hitmarker"
              data-hit-kind={hud.hitmarkerKind}
              className={hitAnimClass}
              style={{ transformOrigin: '28px 28px' }}
            >
              {(hud.hitmarkerKind === 'lethal' || hud.hitmarkerKind === 'shield-break') && (
                <circle
                  cx="28"
                  cy="28"
                  r={hud.hitmarkerKind === 'lethal' ? 16 : 13}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={hud.hitmarkerKind === 'lethal' ? 2.2 : 1.7}
                  className="anim-hitmarker-ring"
                  style={{ transformOrigin: '28px 28px' }}
                />
              )}
              <g stroke="currentColor" strokeWidth={2.3 + hud.hitmarkerIntensity * 0.9} strokeLinecap="round">
                <line x1="17" y1="17" x2="23.5" y2="23.5" />
                <line x1="39" y1="17" x2="32.5" y2="23.5" />
                <line x1="17" y1="39" x2="23.5" y2="32.5" />
                <line x1="39" y1="39" x2="32.5" y2="32.5" />
              </g>
            </g>
          )}
        </svg>
        {hud.reloading && (
          <div
            data-testid="range-venting-badge"
            className="absolute left-1/2 top-full mt-1 -translate-x-1/2 px-1.5 py-0.5 bg-[#0b111e]/95 border border-amber-400/70 text-[9px] font-mono-num font-bold uppercase tracking-[0.16em] text-amber-300 whitespace-nowrap"
          >
            VENTING
          </div>
        )}
      </div>

      {/* BOTTOM-LEFT: Operator Vitality + Stance Controls (Stand / Crouch / Prone / Peek) */}
      <div className="fixed bottom-2.5 left-2.5 sm:bottom-4 sm:left-4 z-20 flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono-num pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleCrouch();
            }}
            className={`px-2 py-0.5 border sci-chamfer-sm cursor-pointer ${
              hud.crouching
                ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                : 'border-slate-700 bg-[#0b111e] text-slate-300'
            }`}
          >
            [C] CROUCH
          </button>
          <button
            type="button"
            tabIndex={-1}
            data-testid="range-prone-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleProne();
            }}
            className={`px-2 py-0.5 border sci-chamfer-sm cursor-pointer ${
              hud.prone
                ? 'border-cyan-400 bg-cyan-500/25 text-cyan-200'
                : 'border-slate-700 bg-[#0b111e] text-slate-300'
            }`}
          >
            [Z] PRONE
          </button>
          {hud.leanTarget !== 0 && (
            <span
              data-testid="hud-peek-badge"
              className="px-2 py-0.5 border border-cyan-400/70 bg-cyan-950 text-cyan-200"
            >
              {hud.leanTarget < 0 ? 'PEEK L' : 'PEEK R'}
            </span>
          )}
          {hud.isAds && (
            <span
              data-testid="hud-ads-badge"
              className="px-2 py-0.5 border border-amber-400/80 bg-slate-900 text-amber-200"
            >
              {hud.weapon === 'rail' ? 'ACOG 2.5×' : hud.weapon === 'scatter' ? 'REFLEX' : 'HOLO ADS'}
            </span>
          )}
        </div>

        <div className="w-[166px] sm:w-64 sci-panel sci-chamfer-sm px-3 py-2 space-y-1.5">
          <div className="flex items-baseline justify-between">
            <span className="text-[10px] font-mono-num uppercase text-cyan-300">Shield</span>
            <span className="text-base font-display font-bold text-cyan-300 tabular-nums">
              {Math.round(hud.shield)}
            </span>
          </div>
          <div className="h-1.5 bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-cyan-400"
              style={{ width: `${Math.max(0, Math.min(100, (hud.shield / hud.maxShield) * 100))}%` }}
            />
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-[10px] font-mono-num uppercase text-slate-300">Integrity</span>
            <span className="text-xl font-display font-bold text-slate-100 tabular-nums">
              {Math.round(hud.hp)}
            </span>
          </div>
        </div>
      </div>

      {/* BOTTOM-RIGHT: Weapon Slots + Infinite Reserve + Gadget Test */}
      <div className="fixed bottom-2.5 right-2.5 sm:bottom-4 sm:right-4 z-20 flex flex-col items-end gap-1.5">
        {!touchEnabled && (
          <div className="flex flex-col gap-1 items-end pointer-events-auto">
            <div className="flex items-center justify-between gap-1.5 sci-panel sci-chamfer-sm px-2.5 py-1 w-[206px] sm:w-72">
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onLeanChange(-1);
                }}
                className={`px-2 py-0.5 border text-[10px] font-mono-num font-bold cursor-pointer ${
                  hud.leanTarget < 0
                    ? 'border-cyan-400 bg-cyan-500/25 text-cyan-200'
                    : 'border-slate-700 bg-[#0d1424] text-slate-300'
                }`}
              >
                [Q] ◀
              </button>
              <span className="text-[10px] font-mono-num uppercase text-slate-300">PEEK</span>
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onLeanChange(1);
                }}
                className={`px-2 py-0.5 border text-[10px] font-mono-num font-bold cursor-pointer ${
                  hud.leanTarget > 0
                    ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                    : 'border-slate-700 bg-[#0d1424] text-slate-300'
                }`}
              >
                ▶ [E]
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 w-[206px] sm:w-72">
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onTriggerGadget();
                }}
                className="px-2 py-1 sci-panel sci-chamfer-sm text-left text-[10px] font-semibold text-cyan-200 hover:border-cyan-400 cursor-pointer truncate"
              >
                [X] {selectedOp.gadgetName}
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onTriggerBreachCharge();
                }}
                className="px-2 py-1 sci-panel-amber sci-chamfer-sm text-left text-[10px] font-semibold text-amber-200 hover:border-amber-300 cursor-pointer truncate"
              >
                [G] Breach Blast
              </button>
            </div>
          </div>
        )}

        <div className="flex items-center gap-1 pointer-events-auto">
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
                className={`px-2.5 py-1.5 border sci-chamfer-sm text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-amber-400 bg-[#172135] text-slate-100'
                    : 'border-slate-700 bg-[#0b111e] text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="text-[10px] sm:text-[11px] font-semibold whitespace-nowrap">
                  [{w.keyHint}] {w.name.split(' ')[0]}
                </div>
              </button>
            );
          })}
        </div>

        <div className="w-[206px] sm:w-72 sci-panel sci-chamfer-sm px-3.5 py-2 space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[10px] sm:text-xs font-mono-num uppercase text-slate-300 truncate">
              {activeWeapon.name}
            </span>
            <span className="text-lg font-display font-bold text-amber-300 tabular-nums shrink-0">
              {hud.reloading ? 'VENTING' : `${Math.round(hud.energy)} / ∞`}
            </span>
          </div>
          <div className="h-1 bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-[width] duration-75 ${hud.reloading ? 'bg-amber-400' : 'bg-cyan-400'}`}
              style={{
                width: `${Math.max(0, Math.min(100, (hud.energy / Math.max(1, hud.maxEnergy)) * 100))}%`,
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
