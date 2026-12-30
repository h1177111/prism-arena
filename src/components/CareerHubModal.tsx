import React, { useEffect, useState } from 'react';
import {
  COSMETIC_CATALOG,
  SEASON_01_TRACK,
  type LeaderboardEntryDto,
  type LeaderboardSort,
  type PlayerProfileDto,
} from '../shared/progression.ts';
import { OPERATORS } from '../shared/operators.ts';
import { getMapDefinition } from '../shared/maps.ts';
import {
  equipCosmetics,
  fetchLeaderboard,
  loginAccount,
  logoutAccount,
  registerAccount,
} from '../game/accountApi.ts';
import { OperatorEmblem } from './OperatorEmblem.tsx';

type CareerTab = 'overview' | 'operators' | 'history' | 'leaderboard';

interface CareerHubModalProps {
  profile: PlayerProfileDto | null;
  initialTab?: CareerTab;
  onProfileChange: (profile: PlayerProfileDto | null) => void;
  onClose: () => void;
}

export const CareerHubModal: React.FC<CareerHubModalProps> = ({
  profile,
  initialTab = 'overview',
  onProfileChange,
  onClose,
}) => {
  const [tab, setTab] = useState<CareerTab>(initialTab);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [lbSort, setLbSort] = useState<LeaderboardSort>('mmr');
  const [lbEntries, setLbEntries] = useState<LeaderboardEntryDto[]>([]);
  const [lbLoading, setLbLoading] = useState(false);

  useEffect(() => {
    if (tab !== 'leaderboard') return;
    let active = true;
    setLbLoading(true);
    fetchLeaderboard(lbSort, 25).then((rows) => {
      if (!active) return;
      setLbEntries(rows);
      setLbLoading(false);
    });
    return () => {
      active = false;
    };
  }, [tab, lbSort]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    const res =
      authMode === 'register'
        ? await registerAccount({ username, password, displayName: displayName || undefined })
        : await loginAccount({ username, password });
    setAuthBusy(false);
    if (!res.authenticated || !res.profile) {
      setAuthError(res.error ?? 'Authentication failed.');
      return;
    }
    setPassword('');
    onProfileChange(res.profile);
  };

  const handleLogout = async () => {
    setAuthBusy(true);
    await logoutAccount();
    setAuthBusy(false);
    onProfileChange(null);
  };

  const handleEquip = async (kind: 'title' | 'badge', id: string) => {
    const res = await equipCosmetics(
      kind === 'title' ? { equippedTitle: id } : { equippedBadge: id }
    );
    if (res.profile) onProfileChange(res.profile);
  };

  const unlockedSet = new Set(profile?.cosmetics.unlockedIds ?? []);
  const equippedBadgeLabel =
    COSMETIC_CATALOG.find((c) => c.id === profile?.cosmetics.equippedBadge)?.label ??
    'Prism Recruit';
  const equippedTitleLabel =
    COSMETIC_CATALOG.find((c) => c.id === profile?.cosmetics.equippedTitle)?.label ??
    'Field Operator';

  return (
    <div
      data-testid="career-hub-modal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#060911]/90 p-3 sm:p-5 select-none"
    >
      <div className="w-full max-w-5xl h-[86vh] flex flex-col bg-[#080f1d] border border-slate-700/90 border-t-2 border-t-amber-400 shadow-[0_24px_60px_rgba(0,0,0,0.85)] overflow-hidden">
        {/* Top Bar */}
        <div className="px-5 py-3 bg-[#060b16] border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-4">
            <div>
              <div className="text-[10px] font-mono-num uppercase tracking-[0.2em] text-amber-300">
                PRISM SERVICE RECORD · SEASON 01
              </div>
              <h2 className="text-lg sm:text-xl font-display font-extrabold uppercase tracking-wider text-white leading-tight">
                {profile ? `${profile.displayName} · ${equippedTitleLabel}` : 'Guest Operative · Sign In to Persist'}
              </h2>
            </div>
            {profile && (
              <span className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 bg-sky-500/15 border border-sky-400/50 text-[10px] font-mono-num text-sky-200 uppercase">
                {equippedBadgeLabel}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {profile && (
              <button
                type="button"
                disabled={authBusy}
                onClick={handleLogout}
                className="px-3 py-1.5 text-[11px] font-mono-num uppercase border border-slate-700 bg-[#0c1424] text-slate-300 hover:border-rose-400 hover:text-rose-200 cursor-pointer"
              >
                Sign Out
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-mono-num font-bold uppercase border border-amber-400/70 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25 cursor-pointer"
            >
              Close [ESC]
            </button>
          </div>
        </div>

        {/* Sub-Nav Tabs */}
        <div className="px-5 bg-[#070d1a] border-b border-slate-800 flex items-center gap-5 shrink-0">
          {(
            [
              { id: 'overview', label: 'OVERVIEW & ACCOUNT' },
              { id: 'operators', label: 'OPERATOR STATS' },
              { id: 'history', label: 'MATCH HISTORY' },
              { id: 'leaderboard', label: 'GLOBAL LEADERBOARD' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`career-tab-${t.id}`}
              onClick={() => setTab(t.id)}
              className={`relative py-2.5 text-xs font-display font-bold uppercase tracking-[0.14em] cursor-pointer ${
                tab === t.id ? 'text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.label}
              {tab === t.id && (
                <span className="absolute inset-x-0 bottom-0 h-[3px] bg-amber-400" />
              )}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5">
          {tab === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left: Account / Clearance / Ranked */}
              <div className="lg:col-span-5 space-y-4">
                {!profile ? (
                  <form
                    onSubmit={handleAuthSubmit}
                    className="bg-[#0b1323] border border-sky-500/45 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-display font-bold uppercase tracking-wider text-sky-300">
                        {authMode === 'login' ? 'Sign In to Prism Account' : 'Create Prism Account'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode(authMode === 'login' ? 'register' : 'login');
                          setAuthError(null);
                        }}
                        className="text-[10px] font-mono-num uppercase text-amber-300 hover:underline cursor-pointer"
                      >
                        {authMode === 'login' ? 'Need an account?' : 'Have an account?'}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Guest play is always available. Sign in to persist Clearance XP, Ranked MMR,
                      Season 01 unlocks, and Global Leaderboard standing.
                    </p>
                    <div className="space-y-2">
                      <input
                        type="text"
                        required
                        minLength={3}
                        maxLength={20}
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="Username (3-20 chars)"
                        className="w-full px-3 py-2 text-xs bg-[#060b16] border border-slate-700 text-slate-100 focus:outline-none focus:border-sky-400"
                      />
                      {authMode === 'register' && (
                        <input
                          type="text"
                          maxLength={20}
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="Display Callsign (optional)"
                          className="w-full px-3 py-2 text-xs bg-[#060b16] border border-slate-700 text-slate-100 focus:outline-none focus:border-sky-400"
                        />
                      )}
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Password (min 6 chars)"
                        className="w-full px-3 py-2 text-xs bg-[#060b16] border border-slate-700 text-slate-100 focus:outline-none focus:border-sky-400"
                      />
                    </div>
                    {authError && (
                      <div className="text-[11px] font-mono-num text-rose-300 bg-rose-950/60 border border-rose-500/50 px-2.5 py-1.5">
                        {authError}
                      </div>
                    )}
                    <button
                      type="submit"
                      disabled={authBusy}
                      className="w-full py-2 text-xs font-display font-extrabold uppercase tracking-wider bg-amber-400 hover:bg-amber-300 text-slate-950 cursor-pointer disabled:opacity-50"
                    >
                      {authBusy
                        ? 'Authenticating...'
                        : authMode === 'login'
                          ? 'Sign In'
                          : 'Register & Sign In'}
                    </button>
                  </form>
                ) : (
                  <>
                    {/* Ranked Standing Card */}
                    <div className="bg-[#0b1323] border border-slate-700/80 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-[10px] font-mono-num uppercase tracking-wider text-slate-400">
                            RANKED STANDING · {profile.seasonId}
                          </div>
                          <div
                            className="text-2xl font-display font-extrabold uppercase mt-0.5"
                            style={{ color: profile.ranked.accentHex }}
                          >
                            {profile.ranked.label}
                          </div>
                        </div>
                        <div className="text-right font-mono-num">
                          <div className="text-xl font-extrabold text-white tabular-nums">
                            {profile.ranked.mmr} <span className="text-xs text-slate-400">MMR</span>
                          </div>
                          <div className="text-[10px] text-slate-400">
                            PEAK {profile.ranked.peakMmr} · {profile.ranked.wins}W-{profile.ranked.losses}L
                          </div>
                        </div>
                      </div>
                      <div className="h-1.5 bg-slate-800 overflow-hidden">
                        <div
                          className="h-full"
                          style={{
                            width: `${profile.ranked.progressPct}%`,
                            backgroundColor: profile.ranked.accentHex,
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[10px] font-mono-num text-slate-400">
                        <span>
                          REPUTATION:{' '}
                          <span className="text-emerald-300 uppercase font-bold">
                            {profile.reputation.standing}
                          </span>
                        </span>
                        <span>ABANDONS: {profile.reputation.abandonCount}</span>
                      </div>
                    </div>

                    {/* Clearance & Career Stats */}
                    <div className="bg-[#0b1323] border border-slate-700/80 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-display font-bold uppercase text-amber-300">
                          CLEARANCE LEVEL {profile.clearance.level}
                        </span>
                        <span className="text-[11px] font-mono-num text-slate-300 tabular-nums">
                          {profile.clearance.currentLevelXp} / {profile.clearance.nextLevelXp} XP
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-sky-400 to-amber-400"
                          style={{ width: `${profile.clearance.xpPct}%` }}
                        />
                      </div>
                      <div className="grid grid-cols-4 gap-2 text-center font-mono-num">
                        <div className="bg-[#070d18] border border-slate-800 py-2">
                          <div className="text-[9px] text-slate-400">WIN %</div>
                          <div className="text-sm font-bold text-sky-300">
                            {profile.career.winRatePct}%
                          </div>
                        </div>
                        <div className="bg-[#070d18] border border-slate-800 py-2">
                          <div className="text-[9px] text-slate-400">K / D</div>
                          <div className="text-sm font-bold text-amber-300">
                            {profile.career.kd.toFixed(2)}
                          </div>
                        </div>
                        <div className="bg-[#070d18] border border-slate-800 py-2">
                          <div className="text-[9px] text-slate-400">PLANTS</div>
                          <div className="text-sm font-bold text-white">
                            {profile.career.plants}
                          </div>
                        </div>
                        <div className="bg-[#070d18] border border-slate-800 py-2">
                          <div className="text-[9px] text-slate-400">DEFUSES</div>
                          <div className="text-sm font-bold text-white">
                            {profile.career.defuses}
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Right: Season 01 Track, Daily Drills & Original Cosmetics */}
              <div className="lg:col-span-7 space-y-4">
                <div className="bg-[#0b1323] border border-slate-700/80 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-display font-bold uppercase tracking-wider text-sky-300">
                      SEASON 01 TRACK · TIER {profile?.seasonTier ?? 0} / {SEASON_01_TRACK.length}
                    </span>
                    <span className="text-[11px] font-mono-num text-amber-300">
                      {profile?.seasonXp ?? 0} S01 XP
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {SEASON_01_TRACK.map((t) => {
                      const reached = (profile?.seasonXp ?? 0) >= t.requiredXp;
                      return (
                        <div
                          key={t.tier}
                          title={`${t.rewardLabel} (${t.requiredXp} XP)`}
                          className={`p-2 border text-center ${
                            reached
                              ? 'border-amber-400/75 bg-amber-400/15 text-amber-200'
                              : 'border-slate-800 bg-[#070d18] text-slate-500'
                          }`}
                        >
                          <div className="text-[9px] font-mono-num uppercase">T{t.tier}</div>
                          <div className="text-[10px] font-bold truncate mt-0.5">{t.rewardLabel}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Daily Drills */}
                <div className="bg-[#0b1323] border border-slate-700/80 p-4 space-y-2">
                  <div className="text-xs font-display font-bold uppercase tracking-wider text-amber-300">
                    DAILY CHALLENGES
                  </div>
                  {profile?.dailyChallenges?.length ? (
                    <div className="space-y-2">
                      {profile.dailyChallenges.map((ch) => (
                        <div
                          key={ch.id}
                          className="bg-[#070d18] border border-slate-800 p-2.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-slate-100 truncate">
                              {ch.title}
                            </div>
                            <div className="h-1 bg-slate-800 mt-1.5 overflow-hidden">
                              <div
                                className={`h-full ${ch.completed ? 'bg-emerald-400' : 'bg-amber-400'}`}
                                style={{
                                  width: `${Math.min(100, Math.round((ch.progress / Math.max(1, ch.target)) * 100))}%`,
                                }}
                              />
                            </div>
                          </div>
                          <div className="text-right font-mono-num shrink-0">
                            <div className="text-xs font-bold text-sky-300">
                              {ch.progress}/{ch.target}
                            </div>
                            <div className="text-[10px] text-amber-300">+{ch.xpReward} XP</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-slate-400">
                      Sign in to track daily rotating challenges and earn bonus Clearance XP.
                    </div>
                  )}
                </div>

                {/* Original Unlockable Titles & Badges */}
                <div className="bg-[#0b1323] border border-slate-700/80 p-4 space-y-2">
                  <div className="text-xs font-display font-bold uppercase tracking-wider text-slate-200">
                    ORIGINAL BADGES & SERVICE TITLES
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {COSMETIC_CATALOG.map((item) => {
                      const unlocked = unlockedSet.has(item.id);
                      const equipped =
                        profile?.cosmetics.equippedBadge === item.id ||
                        profile?.cosmetics.equippedTitle === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          disabled={!profile || !unlocked}
                          onClick={() => handleEquip(item.kind, item.id)}
                          title={item.unlockHint}
                          className={`p-2 text-left border transition-colors ${
                            equipped
                              ? 'border-amber-400 bg-amber-400/20 text-amber-100'
                              : unlocked
                                ? 'border-slate-700 bg-[#070d18] text-slate-200 hover:border-sky-400 cursor-pointer'
                                : 'border-slate-800/80 bg-[#060a13] text-slate-500 opacity-60 cursor-not-allowed'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[9px] font-mono-num uppercase">
                            <span style={{ color: item.accentHex }}>{item.kind}</span>
                            <span>{equipped ? 'EQUIPPED' : unlocked ? 'EQUIP' : 'LOCKED'}</span>
                          </div>
                          <div className="text-[11px] font-display font-bold truncate mt-0.5">
                            {item.label}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'operators' && (
            <div className="bg-[#0b1323] border border-slate-700/80 overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-[#070d18] text-slate-400 border-b border-slate-800 text-left font-mono-num uppercase text-[10px]">
                    <th className="py-2.5 px-3">Operator</th>
                    <th className="py-2.5 px-3 text-right">Matches</th>
                    <th className="py-2.5 px-3 text-right">Win %</th>
                    <th className="py-2.5 px-3 text-right">K / D</th>
                    <th className="py-2.5 px-3 text-right">Kills</th>
                    <th className="py-2.5 px-3 text-right">HS</th>
                    <th className="py-2.5 px-3 text-right">Plants</th>
                    <th className="py-2.5 px-3 text-right">Defuses</th>
                  </tr>
                </thead>
                <tbody>
                  {profile?.operatorStats?.length ? (
                    profile.operatorStats.map((st) => (
                      <tr key={st.operatorId} className="border-b border-slate-800/70 text-slate-200">
                        <td className="py-2 px-3">
                          <span className="inline-flex items-center gap-2 font-display font-bold uppercase">
                            <OperatorEmblem operatorId={st.operatorId} size={22} />
                            {OPERATORS[st.operatorId]?.codename ?? st.operatorId}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono-num">{st.matches}</td>
                        <td className="py-2 px-3 text-right font-mono-num text-sky-300">
                          {st.winRatePct}%
                        </td>
                        <td className="py-2 px-3 text-right font-mono-num text-amber-300">
                          {st.kd.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono-num">{st.kills}</td>
                        <td className="py-2 px-3 text-right font-mono-num">{st.headshots}</td>
                        <td className="py-2 px-3 text-right font-mono-num">{st.plants}</td>
                        <td className="py-2 px-3 text-right font-mono-num">{st.defuses}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        Complete matches while signed in to populate per-operator statistics.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'history' && (
            <div className="bg-[#0b1323] border border-slate-700/80 overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-[#070d18] text-slate-400 border-b border-slate-800 text-left font-mono-num uppercase text-[10px]">
                    <th className="py-2.5 px-3">Result</th>
                    <th className="py-2.5 px-3">Sector</th>
                    <th className="py-2.5 px-3">Playlist</th>
                    <th className="py-2.5 px-3">Operator</th>
                    <th className="py-2.5 px-3 text-right">Score</th>
                    <th className="py-2.5 px-3 text-right">K / D</th>
                    <th className="py-2.5 px-3 text-right">MMR Δ</th>
                    <th className="py-2.5 px-3 text-right">XP</th>
                  </tr>
                </thead>
                <tbody>
                  {profile?.matchHistory?.length ? (
                    profile.matchHistory.map((m) => (
                      <tr key={m.id} className="border-b border-slate-800/70 text-slate-200">
                        <td className="py-2 px-3 font-display font-bold uppercase">
                          <span
                            className={
                              m.draw
                                ? 'text-slate-300'
                                : m.won
                                  ? 'text-sky-300'
                                  : 'text-rose-400'
                            }
                          >
                            {m.draw ? 'DRAW' : m.won ? 'VICTORY' : 'DEFEAT'}
                          </span>
                        </td>
                        <td className="py-2 px-3">{getMapDefinition(m.mapId).name}</td>
                        <td className="py-2 px-3 font-mono-num uppercase text-[11px] text-slate-300">
                          {m.playlist.replace('_', ' ')} · {m.objectiveMode.replace('_', ' ')}
                        </td>
                        <td className="py-2 px-3 font-mono-num">
                          {OPERATORS[m.operatorId]?.codename ?? m.operatorId}
                        </td>
                        <td className="py-2 px-3 text-right font-mono-num">
                          {m.roundsWon}–{m.roundsLost}
                        </td>
                        <td className="py-2 px-3 text-right font-mono-num">
                          {m.kills}/{m.deaths}
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-mono-num font-bold ${
                            m.mmrDelta > 0
                              ? 'text-emerald-300'
                              : m.mmrDelta < 0
                                ? 'text-rose-300'
                                : 'text-slate-500'
                          }`}
                        >
                          {m.mmrDelta > 0 ? `+${m.mmrDelta}` : m.mmrDelta === 0 ? '—' : m.mmrDelta}
                        </td>
                        <td className="py-2 px-3 text-right font-mono-num text-amber-300">
                          +{m.xpGained}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        No persisted match history yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'leaderboard' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono-num uppercase tracking-wider text-slate-400">
                  GLOBAL PRISM RANKINGS
                </span>
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: 'mmr', label: 'Top MMR' },
                      { id: 'win_rate', label: 'Win Rate' },
                      { id: 'kd', label: 'Top K/D' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setLbSort(opt.id)}
                      className={`px-2.5 py-1 text-[10px] font-mono-num font-bold uppercase border cursor-pointer ${
                        lbSort === opt.id
                          ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                          : 'border-slate-700 bg-[#0b1323] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-[#0b1323] border border-slate-700/80 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-[#070d18] text-slate-400 border-b border-slate-800 text-left font-mono-num uppercase text-[10px]">
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">Operative</th>
                      <th className="py-2.5 px-3">Tier</th>
                      <th className="py-2.5 px-3 text-right">LVL</th>
                      <th className="py-2.5 px-3 text-right">MMR</th>
                      <th className="py-2.5 px-3 text-right">Win %</th>
                      <th className="py-2.5 px-3 text-right">K / D</th>
                      <th className="py-2.5 px-3 text-right">Matches</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lbLoading ? (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-slate-400 font-mono-num">
                          Loading global rankings...
                        </td>
                      </tr>
                    ) : lbEntries.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-slate-400">
                          No registered operatives on the leaderboard yet. Register and play a match to claim #1!
                        </td>
                      </tr>
                    ) : (
                      lbEntries.map((row) => (
                        <tr
                          key={row.userId}
                          className={`border-b border-slate-800/70 ${
                            row.userId === profile?.userId
                              ? 'bg-amber-400/12 text-amber-100 font-semibold'
                              : 'text-slate-200'
                          }`}
                        >
                          <td className="py-2 px-3 font-mono-num font-bold text-amber-300">
                            #{row.rank}
                          </td>
                          <td className="py-2 px-3 font-display font-bold uppercase">
                            {row.displayName}
                          </td>
                          <td
                            className="py-2 px-3 font-mono-num text-[11px] font-bold"
                            style={{ color: row.rankAccentHex }}
                          >
                            {row.rankLabel}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num">{row.level}</td>
                          <td className="py-2 px-3 text-right font-mono-num font-bold text-sky-300">
                            {row.mmr}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num">{row.winRatePct}%</td>
                          <td className="py-2 px-3 text-right font-mono-num">{row.kd.toFixed(2)}</td>
                          <td className="py-2 px-3 text-right font-mono-num">{row.matchesPlayed}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
