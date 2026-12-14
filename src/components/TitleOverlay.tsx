import React, { useMemo, useState } from 'react';
import {
  OPERATOR_LIST,
  OPERATORS,
  type OperatorId,
  type OperatorRole,
} from '../shared/operators.ts';
import { WEAPONS, type GameMode, type TeamId } from '../shared/types.ts';

interface TitleOverlayProps {
  callsign: string;
  onCallsignChange: (value: string) => void;
  preferredTeam: TeamId | 'auto';
  onPreferredTeamChange: (team: TeamId | 'auto') => void;
  gameMode: GameMode;
  onGameModeChange: (mode: GameMode) => void;
  operatorId: OperatorId;
  onOperatorChange: (id: OperatorId) => void;
  onStart: () => void;
  activeCombatants: number;
  touchEnabled: boolean;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  callsign,
  onCallsignChange,
  preferredTeam,
  onPreferredTeamChange,
  gameMode,
  onGameModeChange,
  operatorId,
  onOperatorChange,
  onStart,
  activeCombatants,
  touchEnabled,
}) => {
  const [roleFilter, setRoleFilter] = useState<'all' | OperatorRole>('all');

  const filteredOperators = useMemo(() => {
    if (roleFilter === 'all') return OPERATOR_LIST;
    return OPERATOR_LIST.filter((op) => op.role === roleFilter);
  }, [roleFilter]);

  const selectedOp = OPERATORS[operatorId];
  const selectedWeapon = WEAPONS[selectedOp.defaultWeapon];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onStart();
  };

  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between p-3.5 sm:p-6 md:p-10 overflow-y-auto pointer-events-none"
      style={{
        background:
          'linear-gradient(90deg, rgba(9,13,20,0.94) 0%, rgba(9,13,20,0.78) 54%, rgba(9,13,20,0.22) 100%)',
      }}
    >
      {/* Top Safe Margin */}
      <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs text-slate-400 tracking-wide">
        <span className="font-mono-num uppercase truncate">
          16-Player Arena · 8v8 {gameMode === 'tactical' ? 'Tactical Breach' : 'Classic Skirmish'}
        </span>
        <span className="font-mono-num shrink-0">{activeCombatants} Active</span>
      </div>

      {/* Main Content Container (keeps right vista clear on desktop) */}
      <div className="w-full max-w-4xl pointer-events-auto my-auto py-3 anim-title-enter">
        {/* Custom Inline SVG Title Lockup */}
        <div className="mb-4 sm:mb-5">
          <svg
            viewBox="0 0 360 88"
            className="w-full max-w-[290px] sm:max-w-[320px] h-auto"
            role="img"
            aria-label="Prism Arena"
          >
            <defs>
              <linearGradient id="prismSplit" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#22d3ee" />
                <stop offset="52%" stopColor="#f59e0b" />
                <stop offset="100%" stopColor="#fb7185" />
              </linearGradient>
            </defs>
            <polygon
              points="34,10 62,44 34,78 6,44"
              fill="rgba(15,23,42,0.9)"
              stroke="url(#prismSplit)"
              strokeWidth="3"
            />
            <polygon
              points="34,18 50,44 34,70 18,44"
              fill="url(#prismSplit)"
              className="anim-crest-pulse"
            />
            <line x1="6" y1="44" x2="62" y2="44" stroke="#f59e0b" strokeWidth="2" />
            <text
              x="80"
              y="46"
              fill="#f8fafc"
              fontFamily="Oxanium, sans-serif"
              fontWeight="800"
              fontSize="36"
              letterSpacing="2"
            >
              PRISM
            </text>
            <text
              x="82"
              y="74"
              fill="#f59e0b"
              fontFamily="Oxanium, sans-serif"
              fontWeight="700"
              fontSize="22"
              letterSpacing="8"
            >
              ARENA
            </text>
          </svg>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Column: Mode, Callsign, Squad, CTA */}
          <div className="lg:col-span-5 space-y-3.5 bg-[#0c121e]/90 border border-slate-800 rounded-md p-3.5 sm:p-4">
            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Combat Mode
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="mode-tactical"
                  onClick={() => onGameModeChange('tactical')}
                  className={`px-2.5 py-2 text-left rounded-md border transition-colors cursor-pointer ${
                    gameMode === 'tactical'
                      ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                      : 'border-slate-700 bg-[#111827] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <div className="text-xs font-display font-bold">Tactical Breach</div>
                  <div className="text-[10px] text-slate-400">First to 3 Rds · Plant/Defuse</div>
                </button>
                <button
                  type="button"
                  data-testid="mode-classic"
                  onClick={() => onGameModeChange('classic')}
                  className={`px-2.5 py-2 text-left rounded-md border transition-colors cursor-pointer ${
                    gameMode === 'classic'
                      ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
                      : 'border-slate-700 bg-[#111827] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <div className="text-xs font-display font-bold">Classic Skirmish</div>
                  <div className="text-[10px] text-slate-400">First to 50 Tags · TDM</div>
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="callsign-input"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
              >
                Callsign
              </label>
              <input
                id="callsign-input"
                type="text"
                maxLength={16}
                value={callsign}
                onChange={(e) => onCallsignChange(e.target.value)}
                placeholder="Striker"
                className="w-full px-3 py-2 text-sm font-medium text-slate-100 bg-[#111827] border border-slate-700 rounded-md focus:outline-none focus:border-amber-400 transition-colors"
              />
            </div>

            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Squad Assignment
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'auto', label: 'Auto', accent: 'border-amber-400 text-amber-300 bg-amber-500/15' },
                    { id: 'cobalt', label: 'Cobalt', accent: 'border-cyan-400 text-cyan-300 bg-cyan-500/15' },
                    { id: 'crimson', label: 'Crimson', accent: 'border-rose-400 text-rose-300 bg-rose-500/15' },
                  ] as const
                ).map((opt) => {
                  const active = preferredTeam === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onPreferredTeamChange(opt.id)}
                      className={`px-2 py-2 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                        active
                          ? opt.accent
                          : 'border-slate-700 bg-[#111827] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              data-start="true"
              className="w-full py-3 px-5 text-sm sm:text-base font-display font-bold tracking-wide text-slate-950 bg-amber-400 hover:bg-amber-300 active:bg-amber-500 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              {gameMode === 'tactical' ? 'Deploy Operator' : 'Enter Arena'}
            </button>
          </div>

          {/* Right Column: 14-Operator Roster Picker */}
          <div className="lg:col-span-7 bg-[#0c121e]/92 border border-slate-800 rounded-md p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                Operator Roster ({OPERATOR_LIST.length})
              </span>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'attacker', label: 'Attack' },
                    { id: 'defender', label: 'Defend' },
                    { id: 'flex', label: 'Flex' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRoleFilter(tab.id)}
                    className={`px-2 py-1 text-[10px] font-semibold uppercase tracking-wider rounded border cursor-pointer transition-colors ${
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

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5 max-h-[250px] overflow-y-auto pr-0.5">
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
                    onClick={() => onOperatorChange(op.id)}
                    className={`p-2 rounded border text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-amber-400 bg-[#172235]'
                        : 'border-slate-700/80 bg-[#101725] hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-display font-bold text-slate-100 truncate">
                        {op.codename}
                      </span>
                      <span className={`text-[9px] font-mono-num uppercase ${roleColor}`}>
                        {op.role === 'attacker' ? 'ATK' : op.role === 'defender' ? 'DEF' : 'FLX'}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 truncate mt-0.5">
                      {op.gadgetName}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Selected Operator Detail Briefing */}
            <div
              data-testid="selected-operator-card"
              className="rounded border border-slate-700/80 bg-[#111928] p-2.5 sm:p-3 space-y-1.5"
              style={{ borderLeftWidth: 4, borderLeftColor: selectedOp.accentHex }}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-display font-bold text-slate-100">
                    {selectedOp.codename}
                  </span>
                  <span className="text-[11px] font-medium text-amber-300">
                    {selectedOp.specialty}
                  </span>
                </div>
                <span className="text-[10px] font-mono-num text-slate-400">
                  HP {selectedOp.maxHp} · SHD {selectedOp.baseShield} · {selectedWeapon.name}
                </span>
              </div>
              <div className="text-xs text-slate-200">
                <span className="font-semibold text-cyan-300">
                  {selectedOp.gadgetName} ({selectedOp.maxCharges}×):
                </span>{' '}
                {selectedOp.gadgetSummary}
              </div>
            </div>
          </div>
        </form>
      </div>

      {/* Bottom Safe Margin Control Hint */}
      <div className="text-[10px] sm:text-xs text-slate-400 tracking-wide hud-text-shadow">
        {touchEnabled
          ? 'Left Move · Drag Aim · Fire / Jump / Vent · Gadget / Crouch / Act · Tap Weapons'
          : 'WASD Move · Mouse / ← → Aim · Click / F Fire · Q Gadget · E Plant/Defuse · C Crouch · 1–3 Weapons · R Vent · Space Jump · Tab Standings'}
      </div>
    </div>
  );
};
