import React from 'react';
import {
  PrismLogoMark,
  SettingsGearSvg,
  SquadIconSvg,
} from './TacticalIcons.tsx';

export type MainNavTab = 'play' | 'operators' | 'training' | 'career' | 'settings';

interface MainTopNavProps {
  activeTab: MainNavTab;
  squadCount?: number;
  squadMax?: number;
  level: number;
  rankLabel?: string;
  accountName?: string | null;
  onSelectTab: (tab: MainNavTab) => void;
  onClickSquad?: () => void;
  onClickCareer?: () => void;
  onOpenSettings?: () => void;
}

const NAV_TABS: ReadonlyArray<{ id: MainNavTab; label: string; testId?: string }> = [
  { id: 'play', label: 'PLAY', testId: 'nav-combat' },
  { id: 'operators', label: 'OPERATORS', testId: 'nav-operators' },
  { id: 'training', label: 'TRAINING', testId: 'nav-training' },
  { id: 'career', label: 'CAREER', testId: 'nav-career' },
  { id: 'settings', label: 'SETTINGS', testId: 'nav-settings' },
];

export const MainTopNav: React.FC<MainTopNavProps> = React.memo(function MainTopNav({
  activeTab,
  squadCount = 1,
  squadMax = 5,
  level,
  rankLabel,
  accountName,
  onSelectTab,
  onClickSquad,
  onClickCareer,
  onOpenSettings,
}) {
  return (
    <header className="w-full h-11 sm:h-12 px-4 sm:px-7 flex items-center justify-between gap-4 bg-[#060a14]/82 border-b border-slate-800/80 pointer-events-auto shrink-0">
      {/* Left: Prism Mark + Horizontal Tabs with bold Yellow active underline */}
      <div className="flex items-center gap-5 sm:gap-7 h-full min-w-0">
        <button
          type="button"
          onClick={() => onSelectTab('play')}
          className="flex items-center gap-2 cursor-pointer shrink-0 group"
          aria-label="Prism Arena Home"
        >
          <PrismLogoMark size={24} />
          <span className="hidden md:inline text-xs font-display font-extrabold tracking-[0.2em] text-slate-100 group-hover:text-amber-300 transition-colors">
            PRISM
          </span>
        </button>

        <nav aria-label="Primary navigation" className="flex items-center gap-4 sm:gap-6 h-full">
          {NAV_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={tab.testId}
                onClick={() => {
                  if (tab.id === 'settings' && onOpenSettings) {
                    onOpenSettings();
                  } else {
                    onSelectTab(tab.id);
                  }
                }}
                className={`relative h-full px-1 flex items-center text-xs sm:text-[13px] font-display font-bold tracking-[0.14em] uppercase transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {tab.label}
                {active && (
                  <span className="absolute inset-x-0 bottom-0 h-[3px] bg-amber-400 shadow-[0_0_10px_rgba(250,204,21,0.65)]" />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Right: Compact Status Strip (Squad 1/5, Local Level Badge, Settings Gear) */}
      <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
        <button
          type="button"
          onClick={onClickSquad}
          title="Squad & Private Room"
          className="flex items-center gap-1.5 px-2.5 py-1 bg-[#0c1322]/90 border border-slate-700/80 hover:border-sky-400/70 text-[11px] font-mono-num text-slate-200 transition-colors cursor-pointer"
        >
          <SquadIconSvg className="w-3.5 h-3.5 text-sky-400" />
          <span className="tabular-nums font-bold">
            {squadCount}/{squadMax}
          </span>
        </button>

        <button
          type="button"
          onClick={onClickCareer ?? (() => onSelectTab('career'))}
          className="flex items-center gap-1.5 px-2 py-0.5 bg-[#0c1322]/90 border border-amber-400/55 hover:border-amber-300 text-[11px] font-mono-num transition-colors cursor-pointer"
          title={`Clearance Level ${level}${rankLabel ? ` · ${rankLabel}` : ''}`}
        >
          {accountName ? (
            <span className="hidden sm:inline text-[10px] text-sky-300 font-bold uppercase max-w-[84px] truncate">
              {accountName}
            </span>
          ) : (
            <span className="hidden sm:inline text-[9px] text-slate-400 uppercase">GUEST</span>
          )}
          <span className="text-[9px] uppercase tracking-wider text-slate-400">LVL</span>
          <span className="font-display font-extrabold text-amber-300 tabular-nums">{level}</span>
        </button>

        <button
          type="button"
          aria-label="Settings"
          onClick={onOpenSettings}
          className="w-8 h-8 flex items-center justify-center bg-[#0c1322]/90 border border-slate-700/80 hover:border-amber-400/80 text-slate-300 hover:text-amber-300 transition-colors cursor-pointer"
        >
          <SettingsGearSvg className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
});
