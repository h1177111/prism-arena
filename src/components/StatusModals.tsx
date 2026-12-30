import React from 'react';
import { OPERATORS } from '../shared/operators.ts';
import type { MatchSnapshot, ReportReason } from '../shared/types.ts';
import { OperatorEmblem } from './OperatorEmblem.tsx';

interface PauseModalProps {
  onResume: () => void;
  onRestart: () => void;
  onOpenSettings?: () => void;
  onVoteSurrender?: () => void;
  canSurrender?: boolean;
  onExitTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  onResume,
  onRestart,
  onOpenSettings,
  onVoteSurrender,
  canSurrender = false,
  onExitTitle,
}) => {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#060911]/88 p-4 anim-modal-backdrop">
      <div className="w-full max-w-sm max-h-[88vh] overflow-y-auto sci-panel sci-chamfer sci-grid-bg sci-corner-brackets p-5 sm:p-6 space-y-5 anim-modal-card">
        <div>
          <div className="text-[10px] font-mono-num uppercase tracking-widest text-cyan-300">
            Session Hold
          </div>
          <h2 className="text-2xl font-display font-bold text-slate-100 mt-0.5">Match Paused</h2>
          <p className="text-sm text-slate-400 mt-1">
            The live arena continues while you adjust your loadout.
          </p>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-2.5 px-4 text-sm font-display font-extrabold uppercase tracking-wider sci-btn-primary sci-chamfer-sm transition-all duration-150 cursor-pointer"
          >
            Resume Match
          </button>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="w-full py-2.5 px-4 text-sm font-semibold text-cyan-200 bg-[#0d1728] hover:border-cyan-400 border border-cyan-500/60 sci-chamfer-sm transition-all duration-150 cursor-pointer"
            >
              Settings & Controls
            </button>
          )}
          {canSurrender && onVoteSurrender && (
            <button
              type="button"
              data-testid="surrender-vote-btn"
              onClick={onVoteSurrender}
              className="w-full py-2.5 px-4 text-sm font-semibold text-rose-200 bg-rose-950/60 hover:border-rose-400 border border-rose-500/60 sci-chamfer-sm transition-all duration-150 cursor-pointer"
            >
              Vote Surrender
            </button>
          )}
          <button
            type="button"
            onClick={onRestart}
            className="w-full py-2.5 px-4 text-sm font-semibold text-slate-100 bg-[#0d1424] hover:border-cyan-400 border border-slate-600 sci-chamfer-sm transition-all duration-150 cursor-pointer"
          >
            Restart Match
          </button>
          <button
            type="button"
            onClick={onExitTitle}
            className="w-full py-2.5 px-4 text-sm font-semibold text-slate-300 hover:text-slate-100 bg-transparent hover:bg-slate-800/60 border border-slate-700 sci-chamfer-sm transition-all duration-150 cursor-pointer"
          >
            Return to Title
          </button>
        </div>
      </div>
    </div>
  );
};

interface ScoreboardOverlayProps {
  snapshot: MatchSnapshot;
  localPlayerId: string | null;
  mutedChatIds?: ReadonlySet<string>;
  mutedVoiceIds?: ReadonlySet<string>;
  onToggleMuteChat?: (playerId: string) => void;
  onToggleMuteVoice?: (playerId: string) => void;
  onReportPlayer?: (playerId: string, reason: ReportReason) => void;
  onClose: () => void;
}

export const ScoreboardOverlay: React.FC<ScoreboardOverlayProps> = ({
  snapshot,
  localPlayerId,
  mutedChatIds,
  mutedVoiceIds,
  onToggleMuteChat,
  onToggleMuteVoice,
  onReportPlayer,
  onClose,
}) => {
  const cobalt = snapshot.players
    .filter((p) => p.team === 'cobalt')
    .sort((a, b) => b.score - a.score);
  const crimson = snapshot.players
    .filter((p) => p.team === 'crimson')
    .sort((a, b) => b.score - a.score);

  const isTactical = snapshot.mode === 'tactical' && Boolean(snapshot.tactical);
  const defuserCarrierId = snapshot.tactical?.defuserCarrierId ?? null;

  const renderRoster = (title: string, roleTag: string | null, colorClass: string, borderAccent: string, list: typeof cobalt) => (
    <div className={`flex-1 min-w-0 ${isTactical ? `border-t-2 ${borderAccent} pt-2` : ''}`}>
      <div className="flex items-baseline justify-between mb-2">
        <div className={`text-sm font-display font-bold uppercase tracking-wider ${colorClass}`}>
          {title}
        </div>
        {roleTag && (
          <span className="text-[10px] font-mono-num uppercase text-slate-400">{roleTag}</span>
        )}
      </div>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-slate-400 border-b border-slate-700/80 text-left">
            <th className="py-1.5 font-medium">Player</th>
            <th className="py-1.5 font-medium">Op</th>
            <th className="py-1.5 font-medium text-right">Tags</th>
            <th className="py-1.5 font-medium text-right">Out</th>
            <th className="py-1.5 font-medium text-right">Score</th>
            <th className="py-1.5 font-medium text-right">Comms</th>
          </tr>
        </thead>
        <tbody>
          {list.map((p) => {
            const isMe = p.id === localPlayerId;
            const opName = OPERATORS[p.operatorId]?.codename ?? p.operatorId;
            const hasDefuser = isTactical && defuserCarrierId === p.id;
            return (
              <tr
                key={p.id}
                className={`border-b border-slate-800/70 ${
                  p.eliminated ? 'opacity-50 ' : ''
                }${isMe ? 'bg-amber-400/15 text-amber-200 font-semibold' : 'text-slate-200'}`}
              >
                <td className="py-1.5 truncate max-w-[125px]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="truncate">{p.name}{isMe ? ' · YOU' : ''}</span>
                    {hasDefuser && (
                      <span className="px-1 py-px text-[8px] font-mono-num font-bold bg-amber-400/20 border border-amber-400/70 text-amber-300 uppercase shrink-0">
                        DEF
                      </span>
                    )}
                  </span>
                </td>
                <td className="py-1.5 text-slate-300 font-mono-num text-[11px]">
                  <span className="inline-flex items-center gap-1.5">
                    <OperatorEmblem operatorId={p.operatorId} size={20} eliminated={p.eliminated} />
                    <span>{opName}</span>
                  </span>
                </td>
                <td className="py-1.5 text-right font-mono-num">{p.kills}</td>
                <td className="py-1.5 text-right font-mono-num">
                  {isTactical && p.eliminated ? 'ELIM' : p.deaths}
                </td>
                <td className="py-1.5 text-right font-mono-num">{p.score}</td>
                <td className="py-1.5 text-right font-mono-num">
                  {!isMe && !p.isBot && (
                    <div className="inline-flex items-center gap-1">
                      {onToggleMuteChat && (
                        <button
                          type="button"
                          onClick={() => onToggleMuteChat(p.id)}
                          className={`px-1.5 py-0.5 text-[9px] border cursor-pointer ${
                            mutedChatIds?.has(p.id)
                              ? 'border-rose-500 text-rose-300 bg-rose-950/60'
                              : 'border-slate-700 text-slate-300 bg-slate-900'
                          }`}
                        >
                          {mutedChatIds?.has(p.id) ? 'TXT OFF' : 'TXT'}
                        </button>
                      )}
                      {onToggleMuteVoice && (
                        <button
                          type="button"
                          onClick={() => onToggleMuteVoice(p.id)}
                          className={`px-1.5 py-0.5 text-[9px] border cursor-pointer ${
                            mutedVoiceIds?.has(p.id)
                              ? 'border-rose-500 text-rose-300 bg-rose-950/60'
                              : 'border-slate-700 text-slate-300 bg-slate-900'
                          }`}
                        >
                          {mutedVoiceIds?.has(p.id) ? 'MIC OFF' : 'MIC'}
                        </button>
                      )}
                      {onReportPlayer && (
                        <button
                          type="button"
                          onClick={() => onReportPlayer(p.id, 'toxic_chat')}
                          className="px-1.5 py-0.5 text-[9px] border border-amber-500/60 text-amber-300 bg-amber-950/40 cursor-pointer"
                        >
                          RPT
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#060911]/88 p-4 anim-modal-backdrop">
      <div className="w-full max-w-4xl max-h-[88vh] overflow-y-auto sci-panel sci-chamfer sci-grid-bg sci-corner-brackets p-4 sm:p-6 anim-modal-card">
        <div className="flex items-center justify-between mb-4 border-b border-sky-500/25 pb-3">
          <h2 className="text-xl font-display font-bold text-slate-100">
            {isTactical
              ? `Round ${snapshot.tactical!.roundNumber} · Blue ${snapshot.teamScores.cobalt} – ${snapshot.teamScores.crimson} Yellow`
              : `Arena Standings · ${snapshot.teamScores.cobalt} – ${snapshot.teamScores.crimson}`}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 text-xs font-mono-num font-semibold text-slate-300 border border-slate-600 bg-[#0d1424] hover:border-cyan-400 sci-chamfer-sm cursor-pointer"
          >
            Close [Tab]
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {renderRoster(
            isTactical ? 'Blue Team' : 'Cobalt Team',
            isTactical ? (snapshot.tactical!.attackingTeam === 'cobalt' ? 'ATTACKERS' : 'DEFENDERS') : null,
            isTactical ? 'text-sky-300' : 'text-cyan-300',
            'border-sky-400/75',
            cobalt
          )}
          {renderRoster(
            isTactical ? 'Yellow Team' : 'Crimson Team',
            isTactical ? (snapshot.tactical!.attackingTeam === 'crimson' ? 'ATTACKERS' : 'DEFENDERS') : null,
            isTactical ? 'text-amber-300' : 'text-rose-300',
            'border-amber-400/75',
            crimson
          )}
        </div>
      </div>
    </div>
  );
};

interface GameOverModalProps {
  snapshot: MatchSnapshot;
  localPlayerId: string | null;
  progressionUpdate?: {
    xpGained: number;
    mmrDelta: number;
    newLevel: number;
    newMmr: number;
    rankLabel: string;
  } | null;
  onPlayAgain: () => void;
  onVoteRematch?: () => void;
  onExitTitle: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  snapshot,
  localPlayerId,
  progressionUpdate,
  onPlayAgain,
  onVoteRematch,
  onExitTitle,
}) => {
  const me = snapshot.players.find((p) => p.id === localPlayerId);
  const myTeam = me?.team ?? 'cobalt';
  const won = snapshot.winner === myTeam;
  const draw = snapshot.winner === 'draw';
  const mvp = [...snapshot.players].sort((a, b) => b.score - a.score)[0];
  const isTactical = snapshot.mode === 'tactical';
  const tac = snapshot.tactical;
  const hasVotedRematch = Boolean(localPlayerId && tac?.rematchVotes?.voterIds.includes(localPlayerId));

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#060911]/90 p-4 anim-modal-backdrop">
      <div className="w-full max-w-md max-h-[88vh] overflow-y-auto sci-panel sci-chamfer sci-grid-bg sci-corner-brackets p-5 sm:p-6 space-y-5 anim-modal-card">
        <div>
          <div className="text-xs font-mono-num uppercase tracking-wider text-cyan-300">
            {isTactical ? 'Tactical Breach Complete' : 'Match Complete'} · Cobalt{' '}
            {snapshot.teamScores.cobalt} – {snapshot.teamScores.crimson} Crimson{' '}
            {isTactical ? 'Rounds' : ''}
          </div>
          <h2
            className={`text-3xl font-display font-extrabold mt-1 ${
              draw ? 'text-amber-300' : won ? 'text-cyan-300' : 'text-rose-400'
            }`}
          >
            {draw ? 'Match Draw' : won ? 'Victory' : 'Defeat'}
          </h2>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="p-3 bg-[#090e19] border border-slate-700/80 sci-chamfer-sm">
            <div className="text-[11px] uppercase text-slate-400">Your Tags</div>
            <div className="text-2xl font-display font-bold text-slate-100 tabular-nums mt-0.5">
              {me?.kills ?? 0}
            </div>
          </div>
          <div className="p-3 bg-[#090e19] border border-slate-700/80 sci-chamfer-sm">
            <div className="text-[11px] uppercase text-slate-400">Elims</div>
            <div className="text-2xl font-display font-bold text-slate-100 tabular-nums mt-0.5">
              {me?.deaths ?? 0}
            </div>
          </div>
          <div className="p-3 bg-[#090e19] border border-slate-700/80 sci-chamfer-sm">
            <div className="text-[11px] uppercase text-slate-400">Score</div>
            <div className="text-2xl font-display font-bold text-amber-300 tabular-nums mt-0.5">
              {me?.score ?? 0}
            </div>
          </div>
        </div>

        {progressionUpdate && (
          <div
            data-testid="progression-summary-card"
            className="p-3 bg-[#091224] border border-sky-400/55 sci-chamfer-sm text-xs flex items-center justify-between gap-3"
          >
            <div>
              <div className="text-[10px] font-mono-num uppercase tracking-wider text-sky-300">
                Service Progression · LVL {progressionUpdate.newLevel}
              </div>
              <div className="text-sm font-display font-bold text-white mt-0.5">
                +{progressionUpdate.xpGained} XP · {progressionUpdate.rankLabel}
              </div>
            </div>
            {progressionUpdate.mmrDelta !== 0 && (
              <div
                className={`text-right font-mono-num font-extrabold text-sm ${
                  progressionUpdate.mmrDelta > 0 ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {progressionUpdate.mmrDelta > 0
                  ? `+${progressionUpdate.mmrDelta}`
                  : progressionUpdate.mmrDelta}{' '}
                MMR
              </div>
            )}
          </div>
        )}

        {mvp && (
          <div className="p-3 bg-[#090e19] border border-amber-400/50 sci-chamfer-sm text-xs text-slate-300 space-y-1">
            <div className="text-[10px] font-mono-num uppercase tracking-wider text-amber-300">
              Match MVP Spotlight
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-display font-bold text-sm text-slate-100">
                {mvp.name} · {OPERATORS[mvp.operatorId]?.codename ?? mvp.operatorId}
              </span>
              <span className="font-mono-num text-amber-300 font-bold">{mvp.score} pts</span>
            </div>
            <div className="text-[11px] font-mono-num text-slate-400">
              {mvp.kills} K / {mvp.deaths} D
              {isTactical ? ` · ${mvp.plants ?? 0} Plants · ${mvp.defuses ?? 0} Defuses` : ''}
            </div>
          </div>
        )}

        {isTactical && tac?.roundHistory && tac.roundHistory.length > 0 && (
          <div className="space-y-1">
            <div className="text-[10px] font-mono-num uppercase tracking-wider text-slate-400">
              Round Breakdown
            </div>
            <div className="flex flex-wrap gap-1">
              {tac.roundHistory.map((rh) => (
                <span
                  key={rh.roundNumber}
                  className={`px-1.5 py-0.5 text-[10px] font-mono-num border ${
                    rh.winnerTeam === 'cobalt'
                      ? 'border-cyan-500/60 bg-cyan-950/50 text-cyan-200'
                      : 'border-rose-500/60 bg-rose-950/50 text-rose-200'
                  }`}
                >
                  R{rh.roundNumber} {rh.reason.replace('_', ' ')}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="flex gap-2">
          {isTactical && onVoteRematch && (
            <button
              type="button"
              data-testid="rematch-vote-btn"
              onClick={onVoteRematch}
              className={`flex-1 py-2.5 px-3 text-xs sm:text-sm font-display font-extrabold uppercase tracking-wider sci-chamfer-sm border transition-all duration-150 cursor-pointer ${
                hasVotedRematch
                  ? 'border-emerald-400 bg-emerald-950/60 text-emerald-200'
                  : 'border-amber-400 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
              }`}
            >
              Rematch ({tac?.rematchVotes?.yes ?? 0}/{tac?.rematchVotes?.needed ?? 1})
            </button>
          )}
          <button
            type="button"
            data-start="true"
            onClick={onPlayAgain}
            className="flex-1 py-2.5 px-4 text-sm font-display font-extrabold uppercase tracking-wider sci-btn-primary sci-chamfer-sm transition-all duration-150 cursor-pointer"
          >
            Play Again
          </button>
          <button
            type="button"
            onClick={onExitTitle}
            className="py-2.5 px-4 text-sm font-semibold text-slate-300 border border-slate-600 bg-[#0d1424] hover:border-cyan-400 sci-chamfer-sm transition-all duration-150 cursor-pointer"
          >
            Title
          </button>
        </div>
      </div>
    </div>
  );
};
