import React, { useMemo, useState } from 'react';
import { MAP_LIST } from '../shared/maps.ts';
import {
  OPERATOR_LIST,
  OPERATORS,
  type OperatorId,
} from '../shared/operators.ts';
import {
  getDefaultRulesForPlaylist,
  type BotDifficulty,
  type CustomMatchRules,
  type PlayerProfileDto,
  type PlaylistType,
  type TacticalObjectiveMode,
} from '../shared/progression.ts';
import type { GameMode, MapId, TeamId } from '../shared/types.ts';
import { MainTopNav, type MainNavTab } from './MainTopNav.tsx';
import { OperatorEmblem } from './OperatorEmblem.tsx';
import {
  OPERATOR_UI_META,
  loadLocalProfile,
} from './tacticalUiData.ts';
import {
  BellIconSvg,
  PrismLogoMark,
  SquadIconSvg,
} from './TacticalIcons.tsx';

type MenuPlaylistId = PlaylistType;

interface TitleOverlayProps {
  callsign: string;
  onCallsignChange: (value: string) => void;
  preferredTeam: TeamId | 'auto';
  onPreferredTeamChange: (team: TeamId | 'auto') => void;
  gameMode: GameMode;
  onGameModeChange: (mode: GameMode) => void;
  featuredOperatorId: OperatorId;
  onChangeFeaturedOperator: (id: OperatorId) => void;
  profile: PlayerProfileDto | null;
  onSelectTab: (tab: 'combat' | 'operators') => void;
  onOpenCareer: (tab?: 'overview' | 'operators' | 'history' | 'leaderboard') => void;
  onOpenRange: () => void;
  onOpenSettings?: () => void;
  onOpenTutorial?: () => void;
  onStart: (roomOpts?: {
    createPrivate?: boolean;
    roomCode?: string;
    customRules?: Partial<CustomMatchRules>;
  }) => void;
  activeCombatants: number;
  touchEnabled: boolean;
  roomError?: string | null;
}

const PLAYLIST_ITEMS: ReadonlyArray<{
  id: MenuPlaylistId;
  label: string;
  sublabel: string;
  cardTitle: string;
  badge: string;
  cta: string;
  preview: string;
  accent: 'yellow' | 'blue';
}> = [
  {
    id: 'quick_match',
    label: 'Quick Match',
    sublabel: '5v5 · Fast Timers · No Bans',
    cardTitle: 'QUICK MATCH',
    badge: '5v5 · TACTICAL',
    cta: 'PLAY · QUICK MATCH',
    preview: 'previews/map_harbor.png',
    accent: 'yellow',
  },
  {
    id: 'unranked',
    label: 'Unranked',
    sublabel: '5v5 · Full Siege Rules & Bans',
    cardTitle: 'UNRANKED BREACH',
    badge: '5v5 · STANDARD',
    cta: 'PLAY · UNRANKED',
    preview: 'previews/map_foundry.png',
    accent: 'yellow',
  },
  {
    id: 'ranked',
    label: 'Ranked',
    sublabel: '5v5 · MMR & Prism Tiers',
    cardTitle: 'RANKED SEASON 01',
    badge: 'COMPETITIVE · MMR',
    cta: 'QUEUE · RANKED',
    preview: 'previews/map_observatory.png',
    accent: 'yellow',
  },
  {
    id: 'versus_bots',
    label: 'Versus Bots',
    sublabel: '5v5 · Selectable AI Tier',
    cardTitle: 'VERSUS BOTS',
    badge: 'PVE · TACTICAL AI',
    cta: 'DEPLOY · VS BOTS',
    preview: 'previews/map_annex.png',
    accent: 'blue',
  },
  {
    id: 'custom',
    label: 'Custom Match',
    sublabel: 'Rules · Map Pool · Private Code',
    cardTitle: 'CUSTOM MATCH',
    badge: 'HOST RULES',
    cta: 'CREATE CUSTOM LOBBY',
    preview: 'previews/map_estate.png',
    accent: 'blue',
  },
  {
    id: 'arcade',
    label: 'Arcade Blitz',
    sublabel: '5v5 · First to 2 · Fast Action',
    cardTitle: 'ARCADE BLITZ',
    badge: 'SHORT VARIANT',
    cta: 'PLAY · ARCADE BLITZ',
    preview: 'previews/map_harbor.png',
    accent: 'blue',
  },
  {
    id: 'classic',
    label: 'Classic Skirmish',
    sublabel: '8v8 · Team Deathmatch',
    cardTitle: 'CLASSIC SKIRMISH',
    badge: '8v8 · TDM',
    cta: 'PLAY · CLASSIC SKIRMISH',
    preview: 'previews/map_labyrinth.png',
    accent: 'blue',
  },
];

export const TitleOverlay: React.FC<TitleOverlayProps> = React.memo(function TitleOverlay({
  callsign,
  onCallsignChange,
  preferredTeam,
  onPreferredTeamChange,
  gameMode,
  onGameModeChange,
  featuredOperatorId,
  onChangeFeaturedOperator,
  profile,
  onSelectTab,
  onOpenCareer,
  onOpenRange,
  onOpenSettings,
  onOpenTutorial,
  onStart,
  touchEnabled,
  roomError,
}) {
  const [selectedPlaylist, setSelectedPlaylist] = useState<MenuPlaylistId>(
    gameMode === 'classic' ? 'classic' : 'quick_match'
  );
  const [customRules, setCustomRules] = useState<CustomMatchRules>(() =>
    getDefaultRulesForPlaylist('quick_match')
  );
  const [showCustomConfig, setShowCustomConfig] = useState(false);
  const [activeNavDrawer, setActiveNavDrawer] = useState<'none' | 'training' | 'squad'>('none');
  const [joinCode, setJoinCode] = useState('');

  const localFallback = useMemo(() => loadLocalProfile(), []);
  const displayLevel = profile?.clearance.level ?? localFallback.level;
  const featuredOp = OPERATORS[featuredOperatorId];
  const featuredMeta = OPERATOR_UI_META[featuredOperatorId];

  const assetBase = (import.meta.env.BASE_URL || '/').endsWith('/')
    ? import.meta.env.BASE_URL || '/'
    : `${import.meta.env.BASE_URL}/`;

  const currentPlaylist =
    PLAYLIST_ITEMS.find((p) => p.id === selectedPlaylist) ?? PLAYLIST_ITEMS[0];

  const cycleFeaturedOperator = (dir: -1 | 1) => {
    const idx = OPERATOR_LIST.findIndex((o) => o.id === featuredOperatorId);
    const nextIdx = (idx + dir + OPERATOR_LIST.length) % OPERATOR_LIST.length;
    onChangeFeaturedOperator(OPERATOR_LIST[nextIdx]!.id);
  };

  const handleSelectPlaylist = (id: MenuPlaylistId) => {
    setSelectedPlaylist(id);
    setCustomRules(getDefaultRulesForPlaylist(id));
    setShowCustomConfig(id === 'custom');
    if (id === 'classic') onGameModeChange('classic');
    else onGameModeChange('tactical');
  };

  const toggleMapInPool = (mapId: MapId) => {
    setCustomRules((prev) => {
      const has = prev.mapPool.includes(mapId);
      if (has && prev.mapPool.length <= 1) return prev;
      return {
        ...prev,
        mapPool: has ? prev.mapPool.filter((m) => m !== mapId) : [...prev.mapPool, mapId],
      };
    });
  };

  const handleLaunchPrimary = () => {
    if (selectedPlaylist === 'classic') {
      onGameModeChange('classic');
      onStart();
      return;
    }
    onGameModeChange('tactical');
    if (selectedPlaylist === 'custom') {
      if (joinCode.trim().length >= 4) {
        onStart({ roomCode: joinCode.trim(), customRules });
      } else {
        onStart({ createPrivate: true, customRules });
      }
      return;
    }
    onStart({ customRules });
  };

  const handleTopNav = (tab: MainNavTab) => {
    if (tab === 'operators') {
      setActiveNavDrawer('none');
      onSelectTab('operators');
    } else if (tab === 'play') {
      setActiveNavDrawer('none');
    } else if (tab === 'training') {
      setActiveNavDrawer((prev) => (prev === 'training' ? 'none' : 'training'));
    } else if (tab === 'career') {
      setActiveNavDrawer('none');
      onOpenCareer('overview');
    } else if (tab === 'settings') {
      onOpenSettings?.();
    }
  };

  const topActiveTab: MainNavTab = activeNavDrawer === 'training' ? 'training' : 'play';

  const dailyList = profile?.dailyChallenges ?? [
    { id: 'g1', title: 'Breach 2 Soft Walls', metric: 'walls_breached' as const, progress: 0, target: 2, xpReward: 250, completed: false },
    { id: 'g2', title: 'Complete 2 Tactical Matches', metric: 'matches_played' as const, progress: 0, target: 2, xpReward: 250, completed: false },
    { id: 'g3', title: 'Score 6 Eliminations', metric: 'eliminations' as const, progress: 0, target: 6, xpReward: 300, completed: false },
  ];
  const completedDrills = dailyList.filter((d) => d.completed).length;

  return (
    <div
      data-testid="title-overlay"
      className="fixed inset-0 z-20 h-screen w-screen overflow-hidden flex flex-col justify-between pointer-events-none select-none"
      style={{
        background:
          'linear-gradient(90deg, rgba(6,10,20,0.82) 0%, rgba(6,10,20,0.28) 32%, rgba(6,10,20,0.04) 55%, rgba(6,10,20,0.48) 100%)',
      }}
    >
      {/* Slim Top Navigation Bar */}
      <MainTopNav
        activeTab={topActiveTab}
        squadCount={1}
        squadMax={5}
        level={displayLevel}
        rankLabel={profile?.ranked.label}
        accountName={profile?.displayName ?? null}
        onSelectTab={handleTopNav}
        onClickCareer={() => onOpenCareer('overview')}
        onClickSquad={() =>
          setActiveNavDrawer((prev) => (prev === 'squad' ? 'none' : 'squad'))
        }
        onOpenSettings={onOpenSettings}
      />

      {/* Main Content Stage (Center 3D Operator Remains Completely Unobstructed) */}
      <div className="flex-1 min-h-0 px-5 sm:px-8 xl:px-10 py-3 sm:py-4 flex items-stretch justify-between gap-4">
        {/* LEFT COLUMN: Floating Season Title Block + Bottom-Left PLAY Dock */}
        <div className="w-[300px] sm:w-[332px] flex flex-col justify-between min-h-0 pointer-events-auto anim-title-enter">
          {/* Left-Middle Floating Title Block (No heavy box) */}
          <div className="pt-2 sm:pt-4 space-y-2.5">
            <div className="inline-flex items-center gap-2 px-2 py-0.5 bg-[#0a1222]/80 border-l-2 border-sky-400 text-[10px] font-mono-num uppercase tracking-[0.18em] text-sky-300">
              <span>CORE TACTICAL</span>
              <span className="text-slate-600">·</span>
              <span className="text-amber-300">5v5 / 8v8</span>
            </div>

            <div className="flex items-center gap-3">
              <PrismLogoMark size={44} />
              <div className="h-10 w-[2px] bg-gradient-to-b from-sky-400 via-amber-400 to-transparent shrink-0" />
              <div className="min-w-0">
                <div className="text-[10px] font-mono-num uppercase tracking-[0.22em] text-amber-300 leading-none">
                  PRISM ARENA
                </div>
                <h1 className="text-xl sm:text-2xl font-display font-extrabold uppercase tracking-[0.06em] text-white leading-tight hud-text-shadow">
                  SEASON 01 · PRISM BREACH
                </h1>
              </div>
            </div>

            {/* Compact Squad & Switchable Featured Operator Strip */}
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() =>
                  setActiveNavDrawer((prev) => (prev === 'squad' ? 'none' : 'squad'))
                }
                className="flex items-center gap-1.5 px-2.5 py-1 bg-[#080e1b]/75 border border-slate-700/75 hover:border-sky-400 text-[11px] font-mono-num text-slate-200 transition-colors cursor-pointer"
              >
                <SquadIconSvg className="w-3.5 h-3.5 text-sky-400" />
                <span className="truncate max-w-[96px]">{callsign || 'Striker'}</span>
                <span className="text-slate-500">·</span>
                <span className="text-sky-300 font-bold">1/5</span>
              </button>

              <div className="flex items-center bg-[#080e1b]/75 border border-slate-700/75">
                <button
                  type="button"
                  aria-label="Previous Featured Operator"
                  onClick={() => cycleFeaturedOperator(-1)}
                  className="px-1.5 py-1 text-[10px] font-mono-num text-slate-400 hover:text-amber-300 cursor-pointer"
                >
                  ◀
                </button>
                <button
                  type="button"
                  onClick={() => onSelectTab('operators')}
                  title={`Featured: ${featuredOp.codename} (${featuredMeta.squad})`}
                  className="px-1.5 py-0.5 flex items-center gap-1.5 text-[10px] font-display font-bold uppercase tracking-wider text-slate-100 hover:text-amber-300 cursor-pointer"
                >
                  <OperatorEmblem operatorId={featuredOp.id} size={18} />
                  <span>{featuredOp.codename}</span>
                </button>
                <button
                  type="button"
                  aria-label="Next Featured Operator"
                  onClick={() => cycleFeaturedOperator(1)}
                  className="px-1.5 py-1 text-[10px] font-mono-num text-slate-400 hover:text-amber-300 cursor-pointer"
                >
                  ▶
                </button>
              </div>
            </div>

            {/* Optional Compact Left Drawer when TRAINING / CAREER / SQUAD clicked */}
            {activeNavDrawer !== 'none' && (
              <div className="bg-[#080e1c]/92 border border-slate-700/85 border-l-2 border-l-amber-400 p-3 space-y-2.5 shadow-[0_14px_34px_rgba(2,6,14,0.82)]">
                <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                  <span className="text-[10px] font-mono-num font-bold uppercase tracking-[0.16em] text-amber-300">
                    {activeNavDrawer === 'training' ? 'TRAINING GROUNDS' : 'SQUAD & CALLSIGN'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveNavDrawer('none')}
                    className="text-[10px] font-mono-num text-slate-400 hover:text-white cursor-pointer"
                  >
                    ✕
                  </button>
                </div>

                {activeNavDrawer === 'training' && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={onOpenRange}
                      className="p-2.5 text-left bg-[#0c1628] border border-sky-400/55 hover:border-sky-300 cursor-pointer"
                    >
                      <div className="text-xs font-display font-bold uppercase text-sky-200">
                        Firing Range
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Test optics & recoil
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={onOpenTutorial}
                      className="p-2.5 text-left bg-[#17140b] border border-amber-400/55 hover:border-amber-300 cursor-pointer"
                    >
                      <div className="text-xs font-display font-bold uppercase text-amber-200">
                        Field Tutorial
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Breach & drone basics
                      </div>
                    </button>
                  </div>
                )}

                {activeNavDrawer === 'squad' && (
                  <div className="space-y-2">
                    <div>
                      <label
                        htmlFor="callsign-input"
                        className="block text-[9px] font-mono-num uppercase tracking-wider text-slate-400 mb-1"
                      >
                        Operator Callsign
                      </label>
                      <input
                        id="callsign-input"
                        type="text"
                        maxLength={16}
                        value={callsign}
                        onChange={(e) => onCallsignChange(e.target.value)}
                        placeholder="Striker"
                        className="w-full px-2.5 py-1.5 text-xs font-medium text-slate-100 bg-[#070c17] border border-slate-700 focus:outline-none focus:border-sky-400"
                      />
                    </div>
                    <div>
                      <span className="block text-[9px] font-mono-num uppercase tracking-wider text-slate-400 mb-1">
                        Preferred Side
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: 'auto', label: 'Auto' },
                            { id: 'cobalt', label: 'Blue' },
                            { id: 'crimson', label: 'Yellow' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onPreferredTeamChange(opt.id)}
                            className={`py-1 text-[10px] font-mono-num font-bold uppercase border cursor-pointer ${
                              preferredTeam === opt.id
                                ? opt.id === 'crimson'
                                  ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                                  : 'border-sky-400 bg-sky-500/20 text-sky-200'
                                : 'border-slate-700 bg-[#0b111e] text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Bottom-Left PLAY Dock */}
          <div className="space-y-2 pb-1">
            {/* Large Quick-Launch Card */}
            <div className="bg-[#090f1d]/92 border border-slate-700/80 overflow-hidden shadow-[0_18px_40px_rgba(2,6,14,0.82)]">
              <div
                onClick={handleLaunchPrimary}
                className="relative h-[106px] xl:h-[122px] w-full overflow-hidden cursor-pointer group"
              >
                <img
                  src={`${assetBase}${currentPlaylist.preview}`}
                  alt={currentPlaylist.cardTitle}
                  className="w-full h-full object-cover opacity-70 transition-transform duration-500 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#070b14] via-[#070b14]/55 to-transparent" />
                <div className="absolute top-2 left-2.5 px-1.5 py-0.5 bg-[#070c17]/85 border border-slate-700/80 text-[9px] font-mono-num font-bold uppercase tracking-wider text-sky-300">
                  {currentPlaylist.badge}
                </div>
                <div className="absolute bottom-2 left-3 right-3">
                  <div className="text-[10px] font-mono-num uppercase tracking-[0.18em] text-amber-300 leading-none">
                    PLAY
                  </div>
                  <div className="text-xl xl:text-2xl font-display font-extrabold uppercase tracking-wide text-white leading-tight hud-text-shadow">
                    {currentPlaylist.cardTitle}
                  </div>
                </div>
              </div>

              {/* Bold Yellow / Blue CTA Bar */}
              <button
                type="button"
                data-start="true"
                onClick={handleLaunchPrimary}
                className={`w-full py-2.5 px-3.5 flex items-center justify-between text-xs sm:text-sm font-display font-extrabold uppercase tracking-[0.14em] transition-colors cursor-pointer ${
                  currentPlaylist.accent === 'yellow'
                    ? 'bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-400 hover:from-yellow-300 hover:to-amber-300 text-slate-950'
                    : 'bg-gradient-to-r from-sky-500 via-cyan-400 to-sky-400 hover:from-sky-400 hover:to-cyan-300 text-slate-950'
                }`}
              >
                <span>{currentPlaylist.cta}</span>
                <span className="text-base leading-none">→</span>
              </button>
            </div>

            {/* Contextual Objective / Bot Difficulty / Custom Rules Strip */}
            {(selectedPlaylist === 'quick_match' || selectedPlaylist === 'versus_bots') && (
              <div className="bg-[#080e1b]/92 border border-slate-700/80 p-2 space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[9px] font-mono-num uppercase text-slate-400">OBJECTIVE</span>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'bomb', label: 'Bomb' },
                        { id: 'secure_zone', label: 'Secure' },
                        { id: 'hostage', label: 'VIP' },
                      ] as const
                    ).map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() =>
                          setCustomRules((prev) => ({
                            ...prev,
                            objectiveMode: o.id as TacticalObjectiveMode,
                          }))
                        }
                        className={`px-2 py-0.5 text-[9px] font-mono-num font-bold uppercase border cursor-pointer ${
                          customRules.objectiveMode === o.id
                            ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                            : 'border-slate-700 bg-[#0b1222] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                </div>
                {selectedPlaylist === 'versus_bots' && (
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[9px] font-mono-num uppercase text-slate-400">BOT AI</span>
                    <div className="flex items-center gap-1">
                      {(['recruit', 'tactical', 'veteran'] as const).map((diff) => (
                        <button
                          key={diff}
                          type="button"
                          onClick={() =>
                            setCustomRules((prev) => ({
                              ...prev,
                              botDifficulty: diff as BotDifficulty,
                            }))
                          }
                          className={`px-2 py-0.5 text-[9px] font-mono-num font-bold uppercase border cursor-pointer ${
                            customRules.botDifficulty === diff
                              ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                              : 'border-slate-700 bg-[#0b1222] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {diff}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Inline Custom Match Rules & Private Room Controls */}
            {selectedPlaylist === 'custom' && showCustomConfig && (
              <div className="bg-[#080e1b]/95 border border-sky-500/55 p-2 space-y-1.5 text-[10px] font-mono-num">
                <div className="flex items-center justify-between">
                  <span className="text-sky-300 font-bold uppercase">CUSTOM RULES</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setCustomRules((prev) => ({ ...prev, bansEnabled: !prev.bansEnabled }))
                      }
                      className={`px-1.5 py-0.5 border cursor-pointer ${
                        customRules.bansEnabled
                          ? 'border-amber-400 text-amber-200 bg-amber-400/15'
                          : 'border-slate-700 text-slate-400'
                      }`}
                    >
                      BANS {customRules.bansEnabled ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCustomRules((prev) => ({ ...prev, friendlyFire: !prev.friendlyFire }))
                      }
                      className={`px-1.5 py-0.5 border cursor-pointer ${
                        customRules.friendlyFire
                          ? 'border-amber-400 text-amber-200 bg-amber-400/15'
                          : 'border-slate-700 text-slate-400'
                      }`}
                    >
                      FF {customRules.friendlyFire ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  <label className="bg-[#060a14] border border-slate-800 px-1.5 py-1 flex flex-col">
                    <span className="text-[8px] text-slate-400">ROUNDS</span>
                    <input
                      type="number"
                      min={2}
                      max={6}
                      value={customRules.roundsToWin}
                      onChange={(e) =>
                        setCustomRules((p) => ({
                          ...p,
                          roundsToWin: Math.max(2, Math.min(6, Number(e.target.value) || 4)),
                        }))
                      }
                      className="bg-transparent text-amber-300 font-bold focus:outline-none w-full"
                    />
                  </label>
                  <label className="bg-[#060a14] border border-slate-800 px-1.5 py-1 flex flex-col">
                    <span className="text-[8px] text-slate-400">PREP (S)</span>
                    <input
                      type="number"
                      min={15}
                      max={60}
                      value={customRules.prepSec}
                      onChange={(e) =>
                        setCustomRules((p) => ({
                          ...p,
                          prepSec: Math.max(15, Math.min(60, Number(e.target.value) || 45)),
                        }))
                      }
                      className="bg-transparent text-sky-300 font-bold focus:outline-none w-full"
                    />
                  </label>
                  <label className="bg-[#060a14] border border-slate-800 px-1.5 py-1 flex flex-col">
                    <span className="text-[8px] text-slate-400">ACTION (S)</span>
                    <input
                      type="number"
                      min={60}
                      max={300}
                      value={customRules.actionSec}
                      onChange={(e) =>
                        setCustomRules((p) => ({
                          ...p,
                          actionSec: Math.max(60, Math.min(300, Number(e.target.value) || 180)),
                        }))
                      }
                      className="bg-transparent text-sky-300 font-bold focus:outline-none w-full"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap gap-1">
                  {MAP_LIST.map((m) => {
                    const active = customRules.mapPool.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => toggleMapInPool(m.id)}
                        className={`px-1.5 py-0.5 text-[8px] uppercase border cursor-pointer ${
                          active
                            ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                            : 'border-slate-800 text-slate-500'
                        }`}
                      >
                        {m.id}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-1.5 pt-0.5">
                  <button
                    type="button"
                    data-testid="create-private-room-btn"
                    onClick={() => onStart({ createPrivate: true, customRules })}
                    className="px-2 py-1 text-[9px] font-bold uppercase bg-sky-500/20 border border-sky-400/70 text-sky-200 hover:bg-sky-500/30 cursor-pointer shrink-0"
                  >
                    Host
                  </button>
                  <input
                    type="text"
                    maxLength={8}
                    value={joinCode}
                    onChange={(e) =>
                      setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                    }
                    placeholder="ROOM CODE"
                    className="flex-1 min-w-0 px-2 py-1 text-[10px] uppercase tracking-widest text-slate-100 bg-[#060a14] border border-slate-700 focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    data-testid="join-room-code-btn"
                    disabled={joinCode.trim().length < 4}
                    onClick={() => onStart({ roomCode: joinCode.trim(), customRules })}
                    className="px-2 py-1 text-[9px] font-bold uppercase bg-amber-400/20 border border-amber-400/75 text-amber-200 disabled:opacity-40 cursor-pointer shrink-0"
                  >
                    Join
                  </button>
                </div>
              </div>
            )}

            {roomError && (
              <div className="text-[10px] font-mono-num text-rose-300 bg-rose-950/70 border border-rose-500/60 px-2.5 py-1">
                {roomError}
              </div>
            )}

            {/* Compact PLAYLISTS Selector */}
            <div className="bg-[#080e1b]/86 border border-slate-700/75 p-2 space-y-1.5">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-display font-bold uppercase tracking-[0.18em] text-slate-300">
                  PLAYLISTS
                </span>
                <span className="text-[9px] font-mono-num uppercase text-slate-500">
                  {currentPlaylist.sublabel}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1">
                {PLAYLIST_ITEMS.map((item) => {
                  const active = selectedPlaylist === item.id;
                  const testId =
                    item.id === 'quick_match'
                      ? 'mode-tactical'
                      : item.id === 'classic'
                        ? 'mode-classic'
                        : `playlist-${item.id}`;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={testId}
                      onClick={() => handleSelectPlaylist(item.id)}
                      className={`px-2 py-1 text-left text-[10px] font-display font-bold uppercase tracking-wider border transition-colors cursor-pointer truncate ${
                        item.id === 'classic' ? 'col-span-2' : ''
                      } ${
                        active
                          ? item.accent === 'yellow'
                            ? 'border-amber-400 bg-amber-400/18 text-amber-200'
                            : 'border-sky-400 bg-sky-500/18 text-sky-200'
                          : 'border-slate-800 bg-[#0b1222]/85 text-slate-400 hover:text-slate-100 hover:border-slate-600'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Slim Translucent Rail (Never Obstructs Center 3D Operator) */}
        <div className="hidden md:flex flex-col justify-end gap-2 w-[238px] xl:w-[262px] pb-1 pointer-events-auto">
          {/* Card 1: Daily Drills (Wired to Real Persisted Daily Challenges) */}
          <button
            type="button"
            onClick={() => onOpenCareer('overview')}
            className="text-left bg-[#080e1c]/68 border border-slate-700/60 border-r-2 border-r-amber-400/80 hover:border-amber-400/80 p-2.5 space-y-1.5 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-display font-bold uppercase tracking-[0.16em] text-amber-300">
                DAILY DRILLS
              </span>
              <span className="text-[10px] font-mono-num text-slate-300 tabular-nums">
                {completedDrills}/{dailyList.length}
              </span>
            </div>
            <div className="space-y-1 text-[10px] text-slate-300">
              {dailyList.slice(0, 2).map((ch) => (
                <div key={ch.id} className="flex items-center justify-between gap-2">
                  <span className="truncate">{ch.title}</span>
                  <span
                    className={`font-mono-num shrink-0 ${
                      ch.completed ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {ch.completed ? 'DONE' : `${ch.progress}/${ch.target}`}
                  </span>
                </div>
              ))}
            </div>
            <div className="h-1 bg-slate-800/90 overflow-hidden">
              <div
                className="h-full bg-amber-400"
                style={{
                  width: `${Math.round((completedDrills / Math.max(1, dailyList.length)) * 100)}%`,
                }}
              />
            </div>
          </button>

          {/* Card 2: Ranked & Leaderboard Quick Card */}
          <button
            type="button"
            onClick={() => onOpenCareer('leaderboard')}
            className="text-left bg-[#080e1c]/68 border border-slate-700/60 border-r-2 border-r-sky-400/80 hover:border-sky-400/75 p-2.5 space-y-1 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-display font-bold uppercase tracking-[0.16em] text-sky-300">
                {profile ? profile.ranked.label : 'GLOBAL RANKINGS'}
              </span>
              <span className="inline-flex items-center gap-1 text-[9px] font-mono-num text-emerald-300">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                {profile ? `${profile.ranked.mmr} MMR` : 'ONLINE'}
              </span>
            </div>
            <div className="text-[11px] font-mono-num text-slate-200 tabular-nums">
              5v5 Tactical · {MAP_LIST.length} Sectors · {OPERATOR_LIST.length} Ops
            </div>
            <div className="text-[10px] text-slate-400 truncate">
              {profile ? 'Click for Career & Global Leaderboard' : 'Guest Mode · Click to Sign In / Leaderboard'}
            </div>
          </button>

          {/* Card 3: Notifications Strip */}
          <div className="bg-[#080e1c]/68 border border-slate-700/60 px-2.5 py-2 flex items-center justify-between gap-2 text-[10px] font-mono-num text-slate-300">
            <div className="flex items-center gap-2 min-w-0">
              <BellIconSvg className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="uppercase tracking-wider truncate">
                {roomError ? 'ROOM NOTICE' : 'NO NEW NOTIFICATIONS'}
              </span>
            </div>
            <span className="text-[9px] text-slate-500 shrink-0">S01</span>
          </div>
        </div>
      </div>

      {/* Slim Bottom Key Hint */}
      <div className="px-5 sm:px-8 pb-2 flex items-center justify-between text-[10px] font-mono-num text-slate-500">
        <span className="truncate">
          {touchEnabled
            ? 'Touch Controls Ready · Select Playlist & Deploy'
            : 'ENTER Deploy · WASD Move · Q/E Peek · C/Z Stance · X Gadget · G Breach'}
        </span>
        <span className="hidden sm:inline text-slate-500 shrink-0">
          PRISM ARENA v1.1 · SEASON 01
        </span>
      </div>
    </div>
  );
});
