import React from 'react';
import type { TeamId } from '../shared/types.ts';

interface TitleOverlayProps {
  callsign: string;
  onCallsignChange: (value: string) => void;
  preferredTeam: TeamId | 'auto';
  onPreferredTeamChange: (team: TeamId | 'auto') => void;
  onStart: () => void;
  activeCombatants: number;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  callsign,
  onCallsignChange,
  preferredTeam,
  onPreferredTeamChange,
  onStart,
  activeCombatants,
}) => {
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onStart();
  };

  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-12 pointer-events-none"
      style={{
        background:
          'linear-gradient(90deg, rgba(9,13,20,0.92) 0%, rgba(9,13,20,0.72) 42%, rgba(9,13,20,0.18) 100%)',
      }}
    >
      {/* Top Safe Margin */}
      <div className="flex items-center justify-between text-xs text-slate-400 tracking-wide">
        <span className="font-mono-num uppercase">16-Player Arena · 8v8 Team Laser Tag</span>
        <span className="font-mono-num">{activeCombatants} Active in Arena</span>
      </div>

      {/* Main Asymmetric Left-Third Composition (leaves right 60% live 3D arena clear) */}
      <div className="max-w-md pointer-events-auto my-auto">
        {/* Custom Inline SVG Title Lockup */}
        <div className="mb-6">
          <svg
            viewBox="0 0 360 92"
            className="w-full max-w-[340px] h-auto"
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
            {/* Geometric Prism Crest */}
            <polygon
              points="34,10 62,46 34,82 6,46"
              fill="rgba(15,23,42,0.9)"
              stroke="url(#prismSplit)"
              strokeWidth="3"
            />
            <polygon points="34,20 50,46 34,72 18,46" fill="url(#prismSplit)" opacity="0.28" />
            <line x1="6" y1="46" x2="62" y2="46" stroke="#f59e0b" strokeWidth="2" />
            {/* Wordmark */}
            <text
              x="80"
              y="48"
              fill="#f8fafc"
              fontFamily="Oxanium, sans-serif"
              fontWeight="800"
              fontSize="38"
              letterSpacing="2"
            >
              PRISM
            </text>
            <text
              x="82"
              y="78"
              fill="#f59e0b"
              fontFamily="Oxanium, sans-serif"
              fontWeight="700"
              fontSize="24"
              letterSpacing="8"
            >
              ARENA
            </text>
          </svg>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label
              htmlFor="callsign-input"
              className="block text-xs font-semibold tracking-wide text-slate-300 mb-2"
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
              className="w-full px-4 py-3 text-base font-medium text-slate-100 bg-[#111827] border border-slate-700 rounded-md focus:outline-none focus:border-amber-400 transition-colors"
            />
          </div>

          <div>
            <span className="block text-xs font-semibold tracking-wide text-slate-300 mb-2">
              Squad Assignment
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'auto', label: 'Auto Balance', accent: 'border-amber-400 text-amber-300 bg-amber-500/15' },
                  { id: 'cobalt', label: 'Cobalt Team', accent: 'border-cyan-400 text-cyan-300 bg-cyan-500/15' },
                  { id: 'crimson', label: 'Crimson Team', accent: 'border-rose-400 text-rose-300 bg-rose-500/15' },
                ] as const
              ).map((opt) => {
                const active = preferredTeam === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onPreferredTeamChange(opt.id)}
                    className={`px-3 py-2.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${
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
            className="w-full py-3.5 px-6 text-base font-display font-bold tracking-wide text-slate-950 bg-amber-400 hover:bg-amber-300 active:bg-amber-500 rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            Enter Arena
          </button>
        </form>
      </div>

      {/* Bottom Safe Margin Control Hint */}
      <div className="text-xs text-slate-400 tracking-wide hud-text-shadow">
        WASD Move · Mouse / Q E Aim · Click / F Fire · 1–3 Weapons · R Vent · Space Jump · Tab Scoreboard · P Pause
      </div>
    </div>
  );
};
