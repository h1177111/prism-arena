import React from 'react';
import { OPERATORS, type OperatorId } from '../shared/operators.ts';
import { WEAPONS, type GameMode, type TeamId } from '../shared/types.ts';
import { TopNavBar } from './OperatorsRangeView.tsx';

interface TitleOverlayProps {
  callsign: string;
  onCallsignChange: (value: string) => void;
  preferredTeam: TeamId | 'auto';
  onPreferredTeamChange: (team: TeamId | 'auto') => void;
  gameMode: GameMode;
  onGameModeChange: (mode: GameMode) => void;
  operatorId: OperatorId;
  onSelectTab: (tab: 'combat' | 'operators') => void;
  onOpenRange: () => void;
  onOpenSettings?: () => void;
  onOpenTutorial?: () => void;
  onStart: (roomOpts?: { createPrivate?: boolean; roomCode?: string }) => void;
  activeCombatants: number;
  touchEnabled: boolean;
  roomError?: string | null;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  callsign,
  onCallsignChange,
  preferredTeam,
  onPreferredTeamChange,
  gameMode,
  onGameModeChange,
  operatorId,
  onSelectTab,
  onOpenRange,
  onOpenSettings,
  onOpenTutorial,
  onStart,
  activeCombatants,
  touchEnabled,
  roomError,
}) => {
  const [joinCode, setJoinCode] = React.useState('');
  const selectedOp = OPERATORS[operatorId];
  const selectedWeapon = WEAPONS[selectedOp.defaultWeapon];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onStart();
  };

  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between p-3.5 sm:p-6 md:p-8 overflow-y-auto pointer-events-none"
      style={{
        background:
          'linear-gradient(90deg, rgba(6,9,17,0.93) 0%, rgba(6,9,17,0.72) 44%, rgba(6,9,17,0.14) 100%)',
      }}
    >
      <TopNavBar
        activeTab="combat"
        operatorId={operatorId}
        activeCombatants={activeCombatants}
        onSelectTab={onSelectTab}
      />

      {/* Left Deployment Terminal (keeps right 3D arena panorama wide open) */}
      <div className="w-full max-w-md pointer-events-auto my-auto py-3 anim-title-enter">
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
              fill="#0b111e"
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

        <form
          onSubmit={handleSubmit}
          className="sci-panel sci-chamfer sci-grid-bg sci-corner-brackets p-4 sm:p-5 space-y-4"
        >
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-mono-num uppercase tracking-wider text-cyan-300">
                Combat Directive
              </span>
              <span className="text-[10px] font-mono-num uppercase text-slate-400">
                Map Vote → Deploy
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="mode-tactical"
                onClick={() => onGameModeChange('tactical')}
                className={`px-3 py-2.5 text-left sci-chamfer-sm border transition-colors cursor-pointer ${
                  gameMode === 'tactical'
                    ? 'border-amber-400 bg-[#1c1710] text-amber-200'
                    : 'border-slate-700 bg-[#0d1424] text-slate-300 hover:border-cyan-400/60'
                }`}
              >
                <div className="text-xs sm:text-sm font-display font-bold">Tactical Breach</div>
                <div className="text-[10px] text-slate-400 mt-0.5">First to 3 Rds · Plant/Defuse</div>
              </button>
              <button
                type="button"
                data-testid="mode-classic"
                onClick={() => onGameModeChange('classic')}
                className={`px-3 py-2.5 text-left sci-chamfer-sm border transition-colors cursor-pointer ${
                  gameMode === 'classic'
                    ? 'border-cyan-400 bg-[#0d1e2e] text-cyan-200'
                    : 'border-slate-700 bg-[#0d1424] text-slate-300 hover:border-cyan-400/60'
                }`}
              >
                <div className="text-xs sm:text-sm font-display font-bold">Classic Skirmish</div>
                <div className="text-[10px] text-slate-400 mt-0.5">First to 50 Tags · TDM</div>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-6">
              <label
                htmlFor="callsign-input"
                className="block text-[11px] font-mono-num uppercase tracking-wider text-slate-300 mb-1.5"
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
                className="w-full px-3 py-2 text-sm font-medium text-slate-100 bg-[#080d18] border border-slate-700 focus:outline-none focus:border-cyan-400 transition-colors"
              />
            </div>

            <div className="sm:col-span-6">
              <span className="block text-[11px] font-mono-num uppercase tracking-wider text-slate-300 mb-1.5">
                Squad Assignment
              </span>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'auto', label: 'Auto', accent: 'border-amber-400 text-amber-300 bg-[#1c1710]' },
                    { id: 'cobalt', label: 'Cobalt', accent: 'border-cyan-400 text-cyan-300 bg-[#0d1e2e]' },
                    { id: 'crimson', label: 'Crimson', accent: 'border-rose-400 text-rose-300 bg-[#241019]' },
                  ] as const
                ).map((opt) => {
                  const active = preferredTeam === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onPreferredTeamChange(opt.id)}
                      className={`px-1.5 py-2 text-[11px] font-semibold sci-chamfer-sm border transition-colors cursor-pointer ${
                        active
                          ? opt.accent
                          : 'border-slate-700 bg-[#0d1424] text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Active Operator Compact Link Card (Roster moved cleanly to Operators & Range tab) */}
          <div
            data-testid="active-operator-summary"
            className="flex items-center justify-between gap-3 px-3 py-2.5 bg-[#080d18] border border-slate-700/80 sci-chamfer-sm"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-2 h-8 shrink-0"
                style={{ backgroundColor: selectedOp.accentHex }}
              />
              <div className="min-w-0">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-xs font-display font-bold text-slate-100 uppercase truncate">
                    {selectedOp.codename}
                  </span>
                  <span className="text-[10px] font-mono-num text-amber-300 truncate">
                    {selectedOp.specialty}
                  </span>
                </div>
                <div className="text-[10px] font-mono-num text-slate-400 truncate">
                  {selectedOp.gadgetName} · {selectedWeapon.name}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenTutorial && (
                <button
                  type="button"
                  onClick={onOpenTutorial}
                  className="px-2 py-1.5 text-[10px] font-mono-num font-bold uppercase tracking-wider border border-amber-400/60 bg-[#1a150b] text-amber-200 hover:border-amber-300 sci-chamfer-sm cursor-pointer whitespace-nowrap"
                >
                  Tutorial
                </button>
              )}
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="px-2 py-1.5 text-[10px] font-mono-num font-bold uppercase tracking-wider border border-slate-500/70 bg-[#0d1424] text-slate-200 hover:border-cyan-300 sci-chamfer-sm cursor-pointer whitespace-nowrap"
                >
                  Settings
                </button>
              )}
              <button
                type="button"
                data-testid="title-open-range-btn"
                onClick={onOpenRange}
                className="px-2.5 py-1.5 text-[10px] font-mono-num font-bold uppercase tracking-wider border border-cyan-400/60 bg-[#0d1d2e] text-cyan-200 hover:border-cyan-300 sci-chamfer-sm cursor-pointer shrink-0 whitespace-nowrap"
              >
                Test Range
              </button>
            </div>
          </div>

          <button
            type="submit"
            data-start="true"
            className="w-full py-3 px-5 text-sm sm:text-base font-display font-extrabold uppercase tracking-wider sci-btn-primary sci-chamfer-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            Enter Map Vote
          </button>

          {/* Private Lobby Room Controls */}
          <div className="pt-2 border-t border-slate-800/80 space-y-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="create-private-room-btn"
                onClick={() => onStart({ createPrivate: true })}
                className="px-3 py-1.5 text-[11px] font-mono-num font-bold uppercase tracking-wider border border-cyan-500/60 bg-[#0d1c2e] text-cyan-200 hover:border-cyan-300 sci-chamfer-sm cursor-pointer shrink-0"
              >
                Create Private
              </button>
              <input
                type="text"
                maxLength={8}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                placeholder="ROOM CODE"
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono-num uppercase tracking-widest text-slate-100 bg-[#080d18] border border-slate-700 focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                data-testid="join-room-code-btn"
                disabled={joinCode.trim().length < 4}
                onClick={() => onStart({ roomCode: joinCode.trim() })}
                className="px-3 py-1.5 text-[11px] font-mono-num font-bold uppercase tracking-wider border border-amber-400/70 bg-[#1c1710] text-amber-200 hover:border-amber-300 disabled:opacity-40 sci-chamfer-sm cursor-pointer shrink-0"
              >
                Join
              </button>
            </div>
            {roomError && (
              <div className="text-[11px] font-mono-num text-rose-300 bg-rose-950/50 border border-rose-500/50 px-2.5 py-1">
                {roomError}
              </div>
            )}
          </div>
        </form>
      </div>

      {/* Bottom Safe Margin Control Hint */}
      <div className="text-[10px] sm:text-xs font-mono-num text-slate-400 tracking-wide hud-text-shadow">
        {touchEnabled
          ? 'Left Move · Drag Aim · Fire / Jump / Vent · PK-L / PK-R Peek · DUCK / PRN Stance · Tech / Breach / Act'
          : 'WASD Move · Alt Walk · LMB Fire · RMB ADS · Q/E Peek · C Crouch · Z Prone · X Gadget · G Breach · F Rappel / Objective · 1–3 Weapons'}
      </div>
    </div>
  );
};
