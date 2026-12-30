import React, { useMemo } from 'react';
import { ARENA_HALF_SIZE } from '../shared/arena.ts';
import { getMapDefinition } from '../shared/maps.ts';
import { OPERATORS, type OperatorId } from '../shared/operators.ts';
import type {
  ChatMessage,
  EliminationEvent,
  MapId,
  MatchSnapshot,
  TeamId,
  WeaponId,
} from '../shared/types.ts';
import type { ColorBlindMode } from '../shared/settings.ts';
import { WEAPONS } from '../shared/types.ts';
import {
  buildMatchBarSlots,
  formatChamberedAmmo,
  formatRappelStatusBadge,
  parsePromptKeycaps,
} from '../shared/hudHelpers.ts';
import type { EngineHudFrame } from '../game/LaserArenaEngine.ts';
import { OperatorEmblem } from './OperatorEmblem.tsx';
import { TouchControls } from './TouchControls.tsx';

type TacticalSnapshot = NonNullable<MatchSnapshot['tactical']>;

const StanceSilhouetteSvg = React.memo(function StanceSilhouetteSvg({
  crouching,
  prone,
  rappelling,
  downed,
}: {
  crouching: boolean;
  prone: boolean;
  rappelling: boolean;
  downed: boolean;
}) {
  if (downed) {
    return (
      <svg viewBox="0 0 28 28" className="w-6 h-6 text-rose-400 shrink-0" fill="currentColor" aria-label="Downed">
        <circle cx="9" cy="14" r="3" />
        <path d="M 11 17 L 19 19 L 24 22 L 22 24 L 16 22 L 9 21 Z" />
      </svg>
    );
  }
  if (rappelling) {
    return (
      <svg viewBox="0 0 28 28" className="w-6 h-6 text-emerald-300 shrink-0" fill="currentColor" aria-label="Rappelling">
        <line x1="14" y1="2" x2="14" y2="26" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2 2" />
        <circle cx="14" cy="8" r="2.8" />
        <path d="M 11 12 L 17 12 L 18 19 L 15 24 L 13 19 L 10 24 L 9 19 Z" />
      </svg>
    );
  }
  if (prone) {
    return (
      <svg viewBox="0 0 28 28" className="w-6 h-6 text-sky-300 shrink-0" fill="currentColor" aria-label="Prone">
        <circle cx="21" cy="17" r="2.6" />
        <path d="M 4 21 L 17 18 L 22 21 L 21 23 L 15 21 L 4 23 Z" />
      </svg>
    );
  }
  if (crouching) {
    return (
      <svg viewBox="0 0 28 28" className="w-6 h-6 text-amber-300 shrink-0" fill="currentColor" aria-label="Crouching">
        <circle cx="14" cy="9" r="2.8" />
        <path d="M 11 13 L 17 13 L 19 19 L 16 24 L 13 24 L 14 20 L 11 20 L 10 24 L 8 23 L 10 17 Z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 28 28" className="w-6 h-6 text-slate-200 shrink-0" fill="currentColor" aria-label="Standing">
      <circle cx="14" cy="5.5" r="2.8" />
      <path d="M 10.5 9.5 L 17.5 9.5 L 18 17 L 16 17 L 16.5 25 L 14.3 25 L 14 18 L 13.7 25 L 11.5 25 L 12 17 L 10 17 Z" />
    </svg>
  );
});

const WeaponSilhouetteSvg = React.memo(function WeaponSilhouetteSvg({
  weapon,
}: {
  weapon: WeaponId;
}) {
  switch (weapon) {
    case 'scatter':
      return (
        <svg viewBox="0 0 72 22" className="w-16 h-5 text-slate-200 shrink-0" fill="currentColor" aria-hidden="true">
          <path d="M 4 11 L 18 9 L 48 9 L 48 6 L 68 6 L 68 10 L 52 10 L 52 13 L 36 13 L 34 15 L 22 15 L 17 20 L 12 20 L 15 14 L 4 15 Z" />
        </svg>
      );
    case 'rail':
      return (
        <svg viewBox="0 0 76 22" className="w-16 h-5 text-sky-200 shrink-0" fill="currentColor" aria-hidden="true">
          <path d="M 2 12 L 16 9 L 28 9 L 28 5 L 44 5 L 44 9 L 74 9 L 74 11.5 L 46 12 L 42 15 L 33 15 L 31 20 L 26 20 L 27 14 L 16 14 L 6 17 L 2 16 Z" />
        </svg>
      );
    case 'sidearm':
      return (
        <svg viewBox="0 0 48 22" className="w-11 h-5 text-amber-200 shrink-0" fill="currentColor" aria-hidden="true">
          <path d="M 10 6 L 38 6 L 38 11 L 24 11 L 21 20 L 14 20 L 16 12 L 10 12 Z" />
        </svg>
      );
    case 'pulse':
    default:
      return (
        <svg viewBox="0 0 72 22" className="w-16 h-5 text-slate-100 shrink-0" fill="currentColor" aria-hidden="true">
          <path d="M 4 10 L 18 8 L 30 8 L 30 5 L 39 5 L 39 8 L 68 8 L 68 11 L 48 12 L 46 19 L 41 19 L 42 13 L 28 13 L 25 20 L 20 20 L 22 13 L 4 14 Z" />
        </svg>
      );
  }
});

const KeycapPromptText = React.memo(function KeycapPromptText({
  text,
  accent = 'slate',
}: {
  text: string;
  accent?: 'slate' | 'sky' | 'amber' | 'emerald';
}) {
  const keyClass =
    accent === 'sky'
      ? 'border-sky-400/80 bg-sky-950/90 text-sky-100'
      : accent === 'amber'
        ? 'border-amber-400/80 bg-amber-950/90 text-amber-100'
        : accent === 'emerald'
          ? 'border-emerald-400/80 bg-emerald-950/90 text-emerald-100'
          : 'border-slate-400/85 bg-slate-800/95 text-white';
  return (
    <span className="inline-flex items-center flex-wrap justify-center gap-1">
      {parsePromptKeycaps(text).map((tok, i) =>
        tok.kind === 'key' ? (
          <kbd
            key={i}
            className={`inline-flex items-center justify-center px-1.5 py-0.5 text-[10px] font-mono-num font-extrabold leading-none border rounded-[2px] shadow-[0_1px_0_rgba(15,23,42,0.9)] tracking-wider ${keyClass}`}
          >
            {tok.value}
          </kbd>
        ) : (
          <span key={i} className="whitespace-pre">
            {tok.value.trim()}
          </span>
        )
      )}
    </span>
  );
});

interface GameHudProps {
  hud: EngineHudFrame;
  snapshot: MatchSnapshot | null;
  localPlayerId: string | null;
  killFeed: EliminationEvent[];
  tacticalBanner: string | null;
  chatMessages?: ChatMessage[];
  mutedChatIds?: ReadonlySet<string>;
  voiceMuted?: boolean;
  colorBlindMode?: ColorBlindMode;
  onToggleVoiceMute?: () => void;
  onSendChat?: (channel: 'team' | 'all', text: string) => void;
  muted: boolean;
  touchEnabled: boolean;
  onToggleMute: () => void;
  onToggleTouch: () => void;
  onPause: () => void;
  onToggleScoreboard: () => void;
  onSelectWeapon: (weapon: WeaponId) => void;
  onTriggerGadget: () => void;
  onTriggerBreachCharge: () => void;
  onToggleCrouch: () => void;
  onToggleProne: () => void;
  onLeanChange: (dir: -1 | 0 | 1) => void;
  onInteractChange: (active: boolean) => void;
  onTouchMove: (right: number, forward: number, sprinting: boolean) => void;
  onTouchLook: (dx: number, dy: number) => void;
  onTouchFireChange: (firing: boolean) => void;
  onTouchJumpStart: () => void;
  onTouchJumpEnd: () => void;
  onTouchReload: () => void;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

const RadarStaticLayer = React.memo(function RadarStaticLayer({
  mapId,
  mapSize,
}: {
  mapId: MapId;
  mapSize: number;
}) {
  const mapDef = getMapDefinition(mapId);
  const toMapCoord = (worldVal: number) =>
    ((worldVal + ARENA_HALF_SIZE) / (ARENA_HALF_SIZE * 2)) * mapSize;

  return (
    <g>
      {mapDef.boxes
        .filter(
          (b) =>
            !b.id.startsWith('wall-') &&
            b.kind !== 'floor_slab' &&
            b.kind !== 'soft_wall' &&
            b.kind !== 'soft_floor' &&
            b.kind !== 'hatch' &&
            b.kind !== 'barricade' &&
            b.kind !== 'light_prop' &&
            b.kind !== 'glass'
        )
        .map((box) => {
          const x = toMapCoord(box.minX);
          const y = toMapCoord(box.minZ);
          const w = Math.max(1.8, toMapCoord(box.maxX) - x);
          const h = Math.max(1.8, toMapCoord(box.maxZ) - y);
          const fill =
            box.kind === 'platform'
              ? '#1e293b'
              : box.kind === 'wall'
                ? '#64748b'
                : '#334155';
          return (
            <rect
              key={box.id}
              x={x}
              y={y}
              width={w}
              height={h}
              fill={fill}
              opacity={box.kind === 'platform' ? 0.55 : 0.88}
            />
          );
        })}
    </g>
  );
});

const HudReticleAndFeedback = React.memo(function HudReticleAndFeedback({
  damageArcAlpha,
  damageArcAngleDeg,
  flashedAlpha,
  hitPulseAlpha,
  hitmarkerKind,
  hitmarkerIntensity,
  hitmarkerSeq,
  hitmarkerAlpha,
  damageFlashAlpha,
  damagePulseSeq,
  lowHp,
  adsBlend,
  isAds,
  weapon,
  obsCamMode,
  downed,
  shakeX,
  shakeY,
  shakeRot,
  reloading,
}: {
  damageArcAlpha: number;
  damageArcAngleDeg: number;
  flashedAlpha: number;
  hitPulseAlpha: number;
  hitmarkerKind: EngineHudFrame['hitmarkerKind'];
  hitmarkerIntensity: number;
  hitmarkerSeq: number;
  hitmarkerAlpha: number;
  damageFlashAlpha: number;
  damagePulseSeq: number;
  lowHp: boolean;
  adsBlend: number;
  isAds: boolean;
  weapon: WeaponId;
  obsCamMode: EngineHudFrame['obsCamMode'];
  downed: boolean;
  shakeX: number;
  shakeY: number;
  shakeRot: number;
  reloading: boolean;
}) {
  const hitColor =
    hitmarkerKind === 'lethal'
      ? '#fb7185'
      : hitmarkerKind === 'shield-break'
        ? '#22d3ee'
        : hitmarkerKind === 'shield'
          ? '#38bdf8'
          : '#fbbf24';

  const hitPulseRgb =
    hitmarkerKind === 'lethal'
      ? '251, 113, 133'
      : hitmarkerKind === 'shield' || hitmarkerKind === 'shield-break'
        ? '56, 189, 248'
        : '251, 191, 36';

  const hitAnimClass =
    hitmarkerKind === 'lethal'
      ? 'anim-hitmarker-lethal'
      : hitmarkerKind === 'shield-break'
        ? 'anim-hitmarker-shield-break'
        : hitmarkerKind === 'shield'
          ? 'anim-hitmarker-shield'
          : 'anim-hitmarker-hull';

  const crosshairPulse = hitPulseAlpha > 0.04;

  return (
    <>
      {/* Directional Damage Arc Indicator around center reticle (350ms fade) */}
      {damageArcAlpha > 0.04 && (
        <div
          className="fixed inset-0 z-15 pointer-events-none flex items-center justify-center"
          style={{ opacity: damageArcAlpha }}
        >
          <svg
            viewBox="0 0 180 180"
            className="w-44 h-44"
            style={{ transform: `rotate(${damageArcAngleDeg}deg)` }}
          >
            <path
              d="M 54 22 A 76 76 0 0 1 126 22"
              fill="none"
              stroke="#f43f5e"
              strokeWidth="6"
              strokeLinecap="round"
            />
          </svg>
        </div>
      )}

      {/* Flashbang Whiteout Overlay */}
      {flashedAlpha > 0.02 && (
        <div
          className="fixed inset-0 z-30 pointer-events-none bg-white"
          style={{ opacity: Math.min(0.95, flashedAlpha) }}
        />
      )}

      {/* Subtle Peripheral Hit Confirmation Color Pulse */}
      {hitPulseAlpha > 0.03 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            boxShadow: `inset 0 0 ${hitmarkerKind === 'lethal' ? 110 : 72}px rgba(${hitPulseRgb}, ${
              hitPulseAlpha * (hitmarkerKind === 'lethal' ? 0.34 : 0.16)
            })`,
          }}
        />
      )}

      {/* Peripheral Damage / Critical Low-HP Vignette */}
      {(damageFlashAlpha > 0.02 || lowHp) && (
        <div
          key={damagePulseSeq}
          className={`fixed inset-0 pointer-events-none ${
            damageFlashAlpha > 0.05
              ? 'anim-damage-pulse'
              : lowHp
                ? 'anim-low-hp-pulse'
                : ''
          }`}
          style={{
            boxShadow: `inset 0 0 ${Math.round(90 + damageFlashAlpha * 38)}px rgba(225, 29, 72, ${
              Math.max(lowHp ? 0.38 : 0, damageFlashAlpha * 0.68)
            })`,
          }}
        />
      )}

      {/* Subtle R6 Siege Optic Peripheral Vignette (strongest on Rail 2.5x ACOG) */}
      {adsBlend > 0.08 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            opacity: adsBlend * (weapon === 'rail' ? 0.85 : 0.42),
            background:
              weapon === 'rail'
                ? 'radial-gradient(circle at center, transparent 34%, rgba(5, 8, 16, 0.52) 56%, rgba(3, 6, 12, 0.88) 78%)'
                : 'radial-gradient(circle at center, transparent 48%, rgba(5, 8, 16, 0.34) 82%)',
          }}
        />
      )}

      {/* CENTER CROSSHAIR + R6 SIEGE ADS OPTIC RETICLE + DYNAMIC SHAKE & HITMARKER PULSE */}
      {obsCamMode === 'none' && !downed && (
        <div
          data-testid="crosshair"
          data-ads={isAds ? 'true' : 'false'}
          className="fixed left-1/2 top-1/2 z-15 pointer-events-none"
          style={{
            transform: `translate3d(calc(-50% + ${shakeX.toFixed(2)}px), calc(-50% + ${shakeY.toFixed(2)}px), 0) rotate(${shakeRot.toFixed(2)}deg)`,
          }}
        >
          <svg viewBox="0 0 56 56" width="56" height="56" className="overflow-visible">
            {(() => {
              const ads = Math.max(0, Math.min(1, adsBlend));
              const hipAlpha = Math.max(0, 1 - ads * 1.35);
              const adsAlpha = Math.max(0, Math.min(1, (ads - 0.12) / 0.88));
              const gapKick = hitPulseAlpha * 2.2 * hitmarkerIntensity - ads * 3.5;
              const tickStroke = crosshairPulse ? hitColor : '#f8fafc';
              const opticColor = crosshairPulse
                ? hitColor
                : weapon === 'rail'
                  ? '#38bdf8'
                  : weapon === 'scatter'
                    ? '#34d399'
                    : '#fbbf24';

              return (
                <>
                  {/* Hipfire 4-Tick Dynamic Reticle (smoothly tightens & fades out during ADS) */}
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

                  {/* R6 Siege Illuminated Optic Reticle (Holo-A / Reflex / 2.5x ACOG) */}
                  {adsAlpha > 0.02 && (
                    <g opacity={adsAlpha} fill="none" strokeLinecap="round" strokeLinejoin="round">
                      {weapon === 'pulse' && (
                        <>
                          {/* Holo-A ring + 4 micro cardinal posts */}
                          <circle cx="28" cy="28" r="14.5" stroke={opticColor} strokeWidth="1.25" opacity="0.88" />
                          <line x1="28" y1="11.5" x2="28" y2="15.5" stroke={opticColor} strokeWidth="1.4" />
                          <line x1="28" y1="40.5" x2="28" y2="44.5" stroke={opticColor} strokeWidth="1.4" />
                          <line x1="11.5" y1="28" x2="15.5" y2="28" stroke={opticColor} strokeWidth="1.4" />
                          <line x1="40.5" y1="28" x2="44.5" y2="28" stroke={opticColor} strokeWidth="1.4" />
                        </>
                      )}
                      {weapon === 'scatter' && (
                        <>
                          {/* Tactical Reflex wide curved brackets */}
                          <path d="M 16 19 A 14 14 0 0 0 16 37" stroke={opticColor} strokeWidth="1.6" opacity="0.9" />
                          <path d="M 40 19 A 14 14 0 0 1 40 37" stroke={opticColor} strokeWidth="1.6" opacity="0.9" />
                          <line x1="28" y1="15" x2="28" y2="19" stroke={opticColor} strokeWidth="1.4" opacity="0.75" />
                        </>
                      )}
                      {weapon === 'rail' && (
                        <>
                          {/* 2.5x ACOG precision chevron + mil-dot stadia */}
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

                  {/* Precision Center Sight Dot (suppressed on ACOG chevron tip so chevron apex stays razor clear) */}
                  {!(weapon === 'rail' && adsAlpha > 0.65) && (
                    <circle
                      cx="28"
                      cy="28"
                      r={(ads > 0.45 ? 1.35 : 1.6) + hitPulseAlpha * 1.1}
                      fill={crosshairPulse ? hitColor : ads > 0.35 ? opticColor : '#fbbf24'}
                    />
                  )}
                </>
              );
            })()}

            {hitmarkerSeq > 0 && hitmarkerAlpha > 0.02 && (
              <g
                key={hitmarkerSeq}
                data-testid="hitmarker"
                data-hit-kind={hitmarkerKind}
                className={hitAnimClass}
                style={{ transformOrigin: '28px 28px' }}
              >
                {(hitmarkerKind === 'lethal' || hitmarkerKind === 'shield-break') && (
                  <circle
                    cx="28"
                    cy="28"
                    r={hitmarkerKind === 'lethal' ? 16 : 13}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={hitmarkerKind === 'lethal' ? 2.2 : 1.7}
                    className="anim-hitmarker-ring"
                    style={{ transformOrigin: '28px 28px' }}
                  />
                )}

                <g
                  stroke="currentColor"
                  strokeWidth={2.3 + hitmarkerIntensity * 0.9}
                  strokeLinecap="round"
                >
                  <line x1="17" y1="17" x2="23.5" y2="23.5" />
                  <line x1="39" y1="17" x2="32.5" y2="23.5" />
                  <line x1="17" y1="39" x2="23.5" y2="32.5" />
                  <line x1="39" y1="39" x2="32.5" y2="32.5" />
                </g>

                {hitmarkerKind === 'lethal' && (
                  <g stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" opacity="0.9">
                    <line x1="12.5" y1="12.5" x2="15.5" y2="15.5" />
                    <line x1="43.5" y1="12.5" x2="40.5" y2="15.5" />
                    <line x1="12.5" y1="43.5" x2="15.5" y2="40.5" />
                    <line x1="43.5" y1="43.5" x2="40.5" y2="40.5" />
                  </g>
                )}
              </g>
            )}
          </svg>
          {reloading && (
            <div className="text-[11px] font-mono-num text-amber-300 text-center -mt-2 hud-text-shadow">
              VENTING
            </div>
          )}
        </div>
      )}
    </>
  );
});

const HudChatPanel = React.memo(function HudChatPanel({
  chatMessages,
  mutedChatIds,
  voiceMuted,
  onToggleVoiceMute,
  onSendChat,
}: {
  chatMessages: ChatMessage[];
  mutedChatIds?: ReadonlySet<string>;
  voiceMuted: boolean;
  onToggleVoiceMute?: () => void;
  onSendChat?: (channel: 'team' | 'all', text: string) => void;
}) {
  const [chatOpen, setChatOpen] = React.useState(false);
  const [chatChannel, setChatChannel] = React.useState<'team' | 'all'>('team');
  const [chatDraft, setChatDraft] = React.useState('');

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' && !chatOpen) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        setChatOpen(true);
      } else if (e.code === 'Escape' && chatOpen) {
        setChatOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chatOpen]);

  const visibleChat = useMemo(
    () => chatMessages.filter((m) => !mutedChatIds?.has(m.senderId)).slice(-5),
    [chatMessages, mutedChatIds]
  );

  return (
    <div className="fixed bottom-28 left-2.5 sm:left-4 z-20 w-64 sm:w-72 flex flex-col gap-1 pointer-events-auto">
      {visibleChat.length > 0 && (
        <div className="space-y-0.5 bg-[#070b14]/75 border border-slate-800/70 px-2 py-1 rounded text-[10px] font-mono-num">
          {visibleChat.map((m) => (
            <div key={m.id} className="truncate">
              <span className={m.channel === 'team' ? 'text-cyan-300' : 'text-amber-300'}>
                [{m.channel.toUpperCase()}] {m.senderName}:
              </span>{' '}
              <span className="text-slate-200">{m.text}</span>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-center gap-1">
        {onToggleVoiceMute && (
          <button
            type="button"
            onClick={onToggleVoiceMute}
            className={`px-2 py-0.5 text-[9px] font-mono-num border sci-chamfer-sm cursor-pointer ${
              voiceMuted
                ? 'border-rose-500/70 bg-rose-950/70 text-rose-200'
                : 'border-emerald-500/70 bg-emerald-950/60 text-emerald-200'
            }`}
          >
            {voiceMuted ? 'VOICE MUTED' : 'TEAM MIC ON'}
          </button>
        )}
        {onSendChat && !chatOpen && (
          <button
            type="button"
            onClick={() => setChatOpen(true)}
            className="px-2 py-0.5 text-[9px] font-mono-num border border-slate-700 bg-[#0b111e]/85 text-slate-300 hover:border-cyan-400 sci-chamfer-sm cursor-pointer"
          >
            [ENTER] CHAT
          </button>
        )}
      </div>
      {chatOpen && onSendChat && (
        <form
          className="flex items-center gap-1 bg-[#090f1d]/95 border border-cyan-500/70 p-1 rounded"
          onSubmit={(e) => {
            e.preventDefault();
            const clean = chatDraft.trim();
            if (clean.length > 0) {
              onSendChat(chatChannel, clean);
            }
            setChatDraft('');
            setChatOpen(false);
          }}
        >
          <button
            type="button"
            onClick={() => setChatChannel((c) => (c === 'team' ? 'all' : 'team'))}
            className="px-1.5 py-0.5 text-[9px] font-mono-num uppercase border border-slate-600 text-cyan-300 cursor-pointer"
          >
            {chatChannel}
          </button>
          <input
            autoFocus
            type="text"
            maxLength={140}
            value={chatDraft}
            onChange={(e) => setChatDraft(e.target.value)}
            placeholder="Message..."
            className="flex-1 bg-transparent text-[11px] text-slate-100 outline-none px-1"
          />
        </form>
      )}
    </div>
  );
});

const HudTopRightFeed = React.memo(function HudTopRightFeed({
  isTactical,
  touchEnabled,
  muted,
  tacticalBanner,
  killFeed,
  onToggleTouch,
  onToggleMute,
  onToggleScoreboard,
  onPause,
}: {
  isTactical: boolean;
  touchEnabled: boolean;
  muted: boolean;
  tacticalBanner: string | null;
  killFeed: EliminationEvent[];
  onToggleTouch: () => void;
  onToggleMute: () => void;
  onToggleScoreboard: () => void;
  onPause: () => void;
}) {
  return (
    <div className="fixed top-2.5 right-2.5 sm:top-4 sm:right-4 z-20 flex flex-col items-end gap-1.5 sm:gap-2">
      <div className="flex items-center gap-1 sm:gap-1.5 pointer-events-auto">
        <button
          type="button"
          tabIndex={-1}
          aria-label={touchEnabled ? 'Disable Touch Controls' : 'Enable Touch Controls'}
          title="Touch Controls"
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleTouch();
          }}
          className={`w-7 h-7 sm:w-9 sm:h-9 flex items-center justify-center rounded-md border transition-colors cursor-pointer ${
            touchEnabled
              ? 'border-amber-400 bg-[#1a160c]/90 text-amber-300'
              : 'border-slate-700/80 bg-[#0b101b]/90 text-slate-200 hover:border-amber-400 hover:text-amber-300'
          }`}
        >
          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 sm:w-4 sm:h-4" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="2" y="6" width="20" height="12" rx="3" />
            <path d="M6 12h4M8 10v4M15.5 11h.01M18 13h.01" />
          </svg>
        </button>

        <button
          type="button"
          tabIndex={-1}
          aria-label={muted ? 'Unmute Audio [M]' : 'Mute Audio [M]'}
          title="Mute [M]"
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          className="w-7 h-7 sm:w-9 sm:h-9 flex items-center justify-center rounded-md border border-slate-700/80 bg-[#0b101b]/90 text-slate-200 hover:border-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
        >
          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 sm:w-4 sm:h-4" fill="none" stroke="currentColor" strokeWidth="2">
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
          className="w-7 h-7 sm:w-9 sm:h-9 flex items-center justify-center rounded-md border border-slate-700/80 bg-[#0b101b]/90 text-slate-200 hover:border-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
        >
          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 sm:w-4 sm:h-4" fill="none" stroke="currentColor" strokeWidth="2">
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
          className="w-7 h-7 sm:w-9 sm:h-9 flex items-center justify-center rounded-md border border-slate-700/80 bg-[#0b101b]/90 text-slate-200 hover:border-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
        >
          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 sm:w-4 sm:h-4" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="6" y="4" width="4" height="16" />
            <rect x="14" y="4" width="4" height="16" />
          </svg>
        </button>
      </div>

      {tacticalBanner && (
        <div className="px-2.5 py-1 rounded bg-[#151d2e]/95 border border-amber-400/70 text-[10px] sm:text-xs font-semibold text-amber-200 anim-feed-in">
          {tacticalBanner}
        </div>
      )}

      {/* Kill Feed */}
      <div className="flex flex-col items-end gap-1 mt-0.5">
        {killFeed.slice(0, 3).map((ev) => (
          <div
            key={ev.id}
            className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded bg-[#070b14]/88 border border-slate-800 text-[10px] sm:text-xs font-medium flex items-center gap-1 sm:gap-1.5 anim-feed-in max-w-[165px] sm:max-w-none"
          >
            <span
              className={`truncate ${
                ev.killerTeam === 'cobalt'
                  ? isTactical ? 'text-sky-300' : 'text-cyan-300'
                  : isTactical ? 'text-amber-300' : 'text-rose-300'
              }`}
            >
              {ev.killerName}
            </span>
            <span className="text-slate-400 shrink-0">→</span>
            {ev.headshot && (
              <span className="px-1 py-px rounded-sm bg-rose-500/25 border border-rose-400/70 text-[9px] font-mono-num font-bold text-amber-200 shrink-0">
                HS
              </span>
            )}
            <span
              className={`truncate ${
                ev.victimTeam === 'cobalt'
                  ? isTactical ? 'text-sky-300' : 'text-cyan-300'
                  : isTactical ? 'text-amber-300' : 'text-rose-300'
              }`}
            >
              {ev.victimName}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
});

const HudMatchBar = React.memo(function HudMatchBar({
  isTactical,
  tac,
  players,
  cobaltScore,
  crimsonScore,
  timeRemaining,
  targetScore,
  localTeam,
  localPlayerId,
  isAttacker,
}: {
  isTactical: boolean;
  tac: TacticalSnapshot | undefined;
  players: MatchSnapshot['players'];
  cobaltScore: number;
  crimsonScore: number;
  timeRemaining: number;
  targetScore: number;
  localTeam: TeamId;
  localPlayerId: string | null;
  isAttacker: boolean;
}) {
  const nowEpoch = Date.now();
  const rosterKey = useMemo(() => {
    if (!isTactical || !tac) return '';
    let key = `${localTeam}|${localPlayerId ?? ''}|${(tac.identifiedEnemyIds ?? []).join(',')}`;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const alive = !p.eliminated && p.deadUntil <= nowEpoch ? 1 : 0;
      key += `;${p.id}:${p.team}:${p.operatorId}:${alive}:${p.downed ? 1 : 0}`;
    }
    return key;
  }, [isTactical, tac, players, localTeam, localPlayerId, nowEpoch]);

  const { blueSlots, yellowSlots } = useMemo(() => {
    if (!isTactical || !tac) {
      return { blueSlots: [], yellowSlots: [] };
    }
    const identified = tac.identifiedEnemyIds ?? [];
    return {
      blueSlots: buildMatchBarSlots(
        players,
        'cobalt',
        localTeam,
        localPlayerId,
        identified,
        nowEpoch,
        5
      ),
      yellowSlots: buildMatchBarSlots(
        players,
        'crimson',
        localTeam,
        localPlayerId,
        identified,
        nowEpoch,
        5
      ),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rosterKey]);

  if (isTactical && tac) {
    return (
      <div
        data-testid="tactical-match-bar"
        className="fixed top-2 sm:top-2.5 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1 max-w-[96vw]"
      >
        <div className="flex items-center gap-1 sm:gap-2 px-2 py-1 bg-[#070b14]/90 border border-slate-700/80 sci-chamfer-sm">
          {/* 5 Blue Operator Emblem Tiles */}
          <div className="hidden sm:flex items-center gap-1 pr-1.5 border-r border-sky-500/35">
            {blueSlots.map((slot) => (
              <div
                key={slot.playerId}
                title={slot.unknown ? 'Unidentified' : `${slot.name} (${OPERATORS[slot.operatorId].codename})`}
                className={`relative rounded-xs p-0.5 ${
                  slot.isLocal
                    ? 'ring-1 ring-sky-300 bg-sky-500/20'
                    : 'bg-sky-950/40'
                }`}
              >
                <OperatorEmblem
                  operatorId={slot.operatorId}
                  size={24}
                  eliminated={!slot.alive}
                  unknown={slot.unknown}
                />
                {slot.downed && (
                  <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                )}
              </div>
            ))}
          </div>

          {/* Blue Score */}
          <div className="flex items-center gap-1 px-1.5 bg-sky-500/15 border border-sky-400/50 rounded-xs">
            <span className="hidden md:inline text-[9px] font-mono-num uppercase text-sky-300">
              {tac.attackingTeam === 'cobalt' ? 'ATK' : 'DEF'}
            </span>
            <span
              key={`cobalt-${cobaltScore}`}
              data-testid="score-cobalt"
              className="text-base sm:text-xl font-display font-bold text-sky-300 tabular-nums leading-tight anim-score-bump"
            >
              {cobaltScore}
            </span>
          </div>

          {/* Center Round Clock / Post-Plant Red Fuse Bar */}
          <div className="px-2 sm:px-3 text-center min-w-[92px] sm:min-w-[128px]">
            {tac.plantedSiteId ? (
              <div className="space-y-0.5">
                <div className="flex items-center justify-between gap-1.5 text-[9px] font-mono-num font-bold uppercase text-rose-300">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                    ARMED
                  </span>
                  <span data-testid="round-clock" className="tabular-nums">
                    {formatClock(tac.detonateRemainingSec)}
                  </span>
                </div>
                <div className="w-full h-2 bg-rose-950/90 border border-rose-500/70 overflow-hidden">
                  <div
                    className="h-full bg-rose-500 transition-[width] duration-200"
                    style={{
                      width: `${Math.max(0, Math.min(100, (tac.detonateRemainingSec / 45) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-center gap-1.5 text-[8px] sm:text-[9px] font-mono-num uppercase leading-none">
                  <span data-testid="round-label" className="text-slate-400">
                    R{tac.roundNumber}
                  </span>
                  <span className={isAttacker ? 'text-amber-300 font-bold' : 'text-sky-300 font-bold'}>
                    {isAttacker ? 'ATK' : 'DEF'}
                  </span>
                  <span className="text-slate-300">
                    {tac.roundPhase === 'prep' ? 'PREP' : tac.roundPhase === 'round_end' ? 'END' : 'ACTION'}
                  </span>
                </div>
                <div
                  data-testid="round-clock"
                  className="text-sm sm:text-base font-mono-num font-bold leading-none mt-0.5 text-slate-100 tabular-nums"
                >
                  {formatClock(tac.phaseTimeRemainingSec)}
                </div>
              </>
            )}
          </div>

          {/* Yellow Score */}
          <div className="flex items-center gap-1 px-1.5 bg-amber-400/15 border border-amber-400/50 rounded-xs">
            <span
              key={`crimson-${crimsonScore}`}
              data-testid="score-crimson"
              className="text-base sm:text-xl font-display font-bold text-amber-300 tabular-nums leading-tight anim-score-bump"
            >
              {crimsonScore}
            </span>
            <span className="hidden md:inline text-[9px] font-mono-num uppercase text-amber-300">
              {tac.attackingTeam === 'crimson' ? 'ATK' : 'DEF'}
            </span>
          </div>

          {/* 5 Yellow Operator Emblem Tiles */}
          <div className="hidden sm:flex items-center gap-1 pl-1.5 border-l border-amber-400/35">
            {yellowSlots.map((slot) => (
              <div
                key={slot.playerId}
                title={slot.unknown ? 'Unidentified' : `${slot.name} (${OPERATORS[slot.operatorId].codename})`}
                className={`relative rounded-xs p-0.5 ${
                  slot.isLocal
                    ? 'ring-1 ring-amber-300 bg-amber-400/20'
                    : 'bg-amber-950/35'
                }`}
              >
                <OperatorEmblem
                  operatorId={slot.operatorId}
                  size={24}
                  eliminated={!slot.alive}
                  unknown={slot.unknown}
                />
                {slot.downed && (
                  <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Active-Only Compact Tactical Alerts (zero clutter when idle) */}
        <div className="flex items-center gap-1.5">
          {tac.overtime && (
            <span className="px-2 py-0.5 bg-amber-950/85 border border-amber-400/70 text-[9px] font-mono-num font-bold text-amber-200 uppercase">
              OVERTIME · FIRST TO 5
            </span>
          )}
          {tac.defenderRunoutIds.length > 0 && (
            <span className="px-2 py-0.5 bg-rose-950/90 border border-rose-400 text-[9px] font-mono-num font-bold text-rose-200 uppercase tracking-wider">
              DEFENDER DETECTED OUTSIDE
            </span>
          )}
          {tac.repickLocked && tac.roundPhase === 'prep' && (
            <span className="px-2 py-0.5 bg-slate-900/90 border border-amber-400/70 text-[9px] font-mono-num font-bold text-amber-300 uppercase">
              OPERATORS LOCKED
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed top-2.5 sm:top-4 left-[164px] sm:left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1">
      <div className="flex items-center gap-1 sm:gap-3 px-2 py-1 sm:px-4 sm:py-1.5 sci-panel sci-chamfer-sm">
        <div className="flex items-center gap-1 sm:gap-2">
          <span className="hidden sm:inline text-[11px] uppercase tracking-wider text-cyan-300 font-semibold">
            Cobalt
          </span>
          <span
            key={`cobalt-${cobaltScore}`}
            data-testid="score-cobalt"
            className="text-base sm:text-2xl font-display font-bold text-cyan-400 tabular-nums leading-none anim-score-bump"
          >
            {cobaltScore}
          </span>
        </div>

        <div className="px-1.5 sm:px-3 border-x border-slate-700/80 text-center min-w-[68px] sm:min-w-[116px]">
          <div className="text-xs sm:text-base font-mono-num font-bold text-slate-100 leading-none">
            {formatClock(timeRemaining)}
          </div>
          <div className="text-[9px] sm:text-[10px] text-slate-400 font-mono-num mt-0.5">
            GOAL {targetScore}
          </div>
        </div>

        <div className="flex items-center gap-1 sm:gap-2">
          <span
            key={`crimson-${crimsonScore}`}
            data-testid="score-crimson"
            className="text-base sm:text-2xl font-display font-bold text-rose-400 tabular-nums leading-none anim-score-bump"
          >
            {crimsonScore}
          </span>
          <span className="hidden sm:inline text-[11px] uppercase tracking-wider text-rose-300 font-semibold">
            Crimson
          </span>
        </div>
      </div>
    </div>
  );
});

const HudRadarMinimap = React.memo(function HudRadarMinimap({
  mapId,
  snapshot,
  localPlayerId,
  hudTeam,
  hudEliminated,
  localX,
  localZ,
  localYaw,
  jammed,
  kills,
  score,
  compassCardinal,
  compassDeg,
  floorLabel,
  roomCallout,
}: {
  mapId: MapId;
  snapshot: MatchSnapshot | null;
  localPlayerId: string | null;
  hudTeam: TeamId;
  hudEliminated: boolean;
  localX: number;
  localZ: number;
  localYaw: number;
  jammed: boolean;
  kills: number;
  score: number;
  compassCardinal: string;
  compassDeg: number;
  floorLabel: string;
  roomCallout: string;
}) {
  const mapDef = getMapDefinition(mapId);
  const mapSize = 136;
  const toMapCoord = (worldVal: number) =>
    ((worldVal + ARENA_HALF_SIZE) / (ARENA_HALF_SIZE * 2)) * mapSize;
  const nowEpoch = Date.now();
  const destructibles = snapshot?.destructibles;

  const { brokenSet, reinforcedSet } = useMemo(() => {
    const broken = new Set<string>();
    const reinforced = new Set<string>();
    if (destructibles) {
      for (let i = 0; i < destructibles.length; i++) {
        const d = destructibles[i];
        if (d.broken) broken.add(d.id);
        else if (d.reinforced) reinforced.add(d.id);
      }
    }
    return { brokenSet: broken, reinforcedSet: reinforced };
  }, [destructibles]);

  const lx = toMapCoord(localX);
  const ly = toMapCoord(localZ);
  const deg = (-localYaw * 180) / Math.PI;

  return (
    <div className="fixed top-2.5 left-2.5 sm:top-4 sm:left-4 z-20 flex flex-col gap-1">
      <div className="relative w-[62px] h-[62px] sm:w-[136px] sm:h-[136px] sci-panel sci-chamfer-sm overflow-hidden">
        <svg
          viewBox={`0 0 ${mapSize} ${mapSize}`}
          className="w-full h-full block"
          aria-label="Arena Radar"
        >
          <RadarStaticLayer mapId={mapDef.id} mapSize={mapSize} />

          {/* Intact Destructibles (Soft Walls, Hatches, Barricades & Tempered Glass) */}
          {mapDef.boxes
            .filter(
              (b) =>
                (b.kind === 'soft_wall' ||
                  b.kind === 'glass' ||
                  b.kind === 'barricade' ||
                  b.kind === 'hatch') &&
                !brokenSet.has(b.id)
            )
            .map((box) => {
              const x = toMapCoord(box.minX);
              const y = toMapCoord(box.minZ);
              const w = Math.max(1.8, toMapCoord(box.maxX) - x);
              const h = Math.max(1.8, toMapCoord(box.maxZ) - y);
              const isReinforced =
                (box.kind === 'soft_wall' || box.kind === 'hatch') &&
                reinforcedSet.has(box.id);
              return (
                <rect
                  key={box.id}
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  fill={
                    isReinforced
                      ? '#60a5fa'
                      : box.kind === 'hatch'
                        ? '#d97706'
                        : box.kind === 'soft_wall' || box.kind === 'barricade'
                          ? '#f59e0b'
                          : '#38bdf8'
                  }
                  stroke={box.kind === 'hatch' ? '#fef3c7' : undefined}
                  strokeWidth={box.kind === 'hatch' ? 0.8 : undefined}
                  opacity={isReinforced ? 0.98 : box.kind === 'hatch' ? 0.78 : 0.9}
                />
              );
            })}

          {/* Deployed Gadgets */}
          {snapshot?.gadgets.map((g) => (
            <rect
              key={g.id}
              x={toMapCoord(g.x) - 2}
              y={toMapCoord(g.z) - 2}
              width={4}
              height={4}
              fill={g.kind === 'smoke_cloud' ? '#94a3b8' : g.team === hudTeam ? '#10b981' : '#f97316'}
            />
          ))}

          {/* Pickups */}
          {snapshot?.pickups
            .filter((p) => p.active)
            .map((pk) => (
              <rect
                key={pk.id}
                x={toMapCoord(pk.x) - 1.5}
                y={toMapCoord(pk.z) - 1.5}
                width={3}
                height={3}
                fill={pk.kind === 'overcharge' ? '#f59e0b' : '#38bdf8'}
              />
            ))}

          {/* Players */}
          {snapshot?.players
            .filter((p) => {
              if (p.hidden || p.eliminated || p.deadUntil > nowEpoch || p.id === localPlayerId) return false;
              if (hudEliminated || p.team === hudTeam) return true;
              return true;
            })
            .map((p) => (
              <g key={p.id}>
                {p.downed && (
                  <circle
                    cx={toMapCoord(p.x)}
                    cy={toMapCoord(p.z)}
                    r={5.2}
                    fill="none"
                    stroke="#fbbf24"
                    strokeWidth="1.2"
                    strokeDasharray="2,1.5"
                  />
                )}
                <circle
                  cx={toMapCoord(p.x)}
                  cy={toMapCoord(p.z)}
                  r={p.revealedUntil > nowEpoch && p.team !== hudTeam ? 3.5 : 2.7}
                  fill={p.team === 'cobalt' ? '#22d3ee' : '#fb7185'}
                  stroke={
                    p.downed
                      ? '#f43f5e'
                      : p.revealedUntil > nowEpoch && p.team !== hudTeam
                        ? '#fbbf24'
                        : 'none'
                  }
                  strokeWidth="1"
                />
              </g>
            ))}

          {/* Local Player Arrow */}
          <g transform={`translate(${lx}, ${ly}) rotate(${deg})`}>
            <polygon points="0,-5 3.6,4 0,2 -3.6,4" fill="#fbbf24" />
          </g>
        </svg>
        {jammed && (
          <div className="absolute inset-0 bg-[#1a0b24]/80 flex items-center justify-center text-[9px] font-mono-num font-bold text-purple-300 text-center px-1">
            RADAR JAMMED
          </div>
        )}
      </div>
      <div className="flex items-center justify-between text-[9px] sm:text-[11px] font-mono-num text-slate-300 hud-text-shadow px-0.5">
        <span>TAGS {kills}</span>
        <span>PTS {score}</span>
      </div>
      {snapshot?.isPrivate && snapshot.roomCode && (
        <div className="hidden sm:flex items-center justify-between px-2 py-0.5 sci-panel sci-chamfer-sm text-[9px] font-mono-num text-cyan-300">
          <span>ROOM {snapshot.roomCode}</span>
          {snapshot.roomLocked && <span className="text-amber-300">LOCKED</span>}
        </div>
      )}

      {/* R6 Siege Compass & Live Room Callout */}
      <div
        data-testid="siege-compass"
        className="hidden sm:flex items-center justify-between gap-2 px-2 py-1 sci-panel sci-chamfer-sm min-w-[174px] max-w-[232px]"
      >
        <span className="text-[10px] font-mono-num font-bold text-amber-300 shrink-0 tabular-nums">
          {compassCardinal} {String(compassDeg).padStart(3, '0')}°
        </span>
        <span
          className={`text-[9px] font-mono-num font-bold px-1 py-0.5 rounded-sm shrink-0 ${
            floorLabel === 'EXT'
              ? 'bg-slate-700/80 text-slate-200'
              : floorLabel === '2F'
                ? 'bg-cyan-950/90 text-cyan-300'
                : 'bg-amber-950/90 text-amber-300'
          }`}
        >
          {floorLabel}
        </span>
        <span
          data-testid="room-callout"
          className="text-[10px] font-display font-semibold tracking-wide text-slate-100 truncate"
          title={`${floorLabel} · ${roomCallout}`}
        >
          {roomCallout}
        </span>
      </div>
    </div>
  );
});

const HudVitalsPanel = React.memo(function HudVitalsPanel({
  isTactical,
  touchEnabled,
  team,
  operatorId,
  hp,
  maxHp,
  shield,
  maxShield,
  lowHp,
  downed,
  crouching,
  prone,
  leanTarget,
  isAds,
  weapon,
  rappelling,
  rappelInverted,
  rappelWallSprinting,
  carryingDefuser,
  vestArmor,
  shieldActive,
  shieldDurability,
  cloaked,
  revealed,
  jammed,
  slowed,
  overcharged,
}: {
  isTactical: boolean;
  touchEnabled: boolean;
  team: TeamId;
  operatorId: OperatorId;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  lowHp: boolean;
  downed: boolean;
  crouching: boolean;
  prone: boolean;
  leanTarget: number;
  isAds: boolean;
  weapon: WeaponId;
  rappelling: boolean;
  rappelInverted: boolean;
  rappelWallSprinting: boolean;
  carryingDefuser: boolean;
  vestArmor: boolean;
  shieldActive: boolean;
  shieldDurability: number;
  cloaked: boolean;
  revealed: boolean;
  jammed: boolean;
  slowed: boolean;
  overcharged: boolean;
}) {
  const opSpec = OPERATORS[operatorId];

  if (isTactical) {
    const hpFrac = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
    const ringCirc = 2 * Math.PI * 19;
    const ringOffset = ringCirc * (1 - hpFrac);
    return (
      <div className="fixed bottom-2.5 left-2.5 sm:bottom-3.5 sm:left-4 z-20 flex flex-col gap-1">
        {/* Active-only compact status pills */}
        <div className="flex flex-wrap items-center gap-1 text-[9px] font-mono-num">
          {carryingDefuser && (
            <span data-testid="hud-defuser-badge" className="px-1.5 py-0.5 sci-chamfer-sm bg-amber-950/90 border border-amber-400 text-amber-200 font-bold">
              DEFUSER · [U] DROP
            </span>
          )}
          {rappelling && (
            <span
              data-testid="hud-rappel"
              className={`px-2 py-0.5 sci-chamfer-sm border font-bold ${
                rappelInverted
                  ? 'bg-amber-950/90 border-amber-400/80 text-amber-200'
                  : 'bg-sky-950/90 border-sky-400/80 text-sky-200'
              }`}
            >
              <KeycapPromptText
                text={formatRappelStatusBadge(rappelling, rappelInverted, rappelWallSprinting) ?? 'RAPPEL'}
                accent={rappelInverted ? 'amber' : 'sky'}
              />
            </span>
          )}
          {leanTarget !== 0 && (
            <span
              data-testid="hud-peek-badge"
              className={`px-1.5 py-0.5 sci-chamfer-sm border ${
                leanTarget < 0
                  ? 'bg-sky-950/90 border-sky-400/80 text-sky-200'
                  : 'bg-amber-950/90 border-amber-400/80 text-amber-200'
              }`}
            >
              {leanTarget < 0 ? 'LEAN L' : 'LEAN R'}
            </span>
          )}
          {shieldActive && (
            <span className="px-1.5 py-0.5 sci-chamfer-sm bg-sky-950/90 border border-sky-400 text-sky-200">
              SHD {shieldDurability}
            </span>
          )}
          {cloaked && (
            <span className="px-1.5 py-0.5 sci-chamfer-sm bg-indigo-950/90 border border-indigo-400 text-indigo-200">
              CLOAK
            </span>
          )}
          {jammed && (
            <span className="px-1.5 py-0.5 sci-chamfer-sm bg-purple-950/90 border border-purple-400 text-purple-200">
              JAMMED
            </span>
          )}
          {slowed && (
            <span className="px-1.5 py-0.5 sci-chamfer-sm bg-rose-950/90 border border-rose-400 text-rose-200">
              SNARED
            </span>
          )}
        </div>

        <div
          className={`flex items-center gap-2.5 px-2.5 py-1.5 bg-[#070b14]/88 border sci-chamfer-sm ${
            lowHp ? 'border-rose-500/80' : team === 'cobalt' ? 'border-sky-500/40' : 'border-amber-400/40'
          }`}
        >
          {/* Circular HP Ring */}
          <div className="relative w-11 h-11 flex items-center justify-center shrink-0">
            <svg viewBox="0 0 46 46" className="w-11 h-11 -rotate-90">
              <circle cx="23" cy="23" r="19" fill="none" stroke="rgba(148,163,184,0.2)" strokeWidth="3.5" />
              <circle
                cx="23"
                cy="23"
                r="19"
                fill="none"
                stroke={lowHp ? '#f43f5e' : vestArmor ? '#38bdf8' : '#f8fafc'}
                strokeWidth="3.5"
                strokeDasharray={ringCirc}
                strokeDashoffset={ringOffset}
                strokeLinecap="round"
              />
            </svg>
            <span
              data-testid="hud-hp"
              className={`absolute text-sm font-display font-extrabold tabular-nums leading-none ${
                lowHp ? 'text-rose-400 anim-low-hp-pulse' : vestArmor ? 'text-sky-300' : 'text-slate-100'
              }`}
            >
              {hp}
            </span>
          </div>

          {/* Stance Silhouette + Operator Emblem + Shield & Armor-Plate Badge */}
          <div className="flex flex-col gap-1 min-w-[92px]">
            <div className="flex items-center gap-1.5">
              <StanceSilhouetteSvg
                crouching={crouching}
                prone={prone}
                rappelling={rappelling}
                downed={downed}
              />
              <OperatorEmblem operatorId={operatorId} size={22} />
              <span
                data-testid="hud-operator"
                className="text-[11px] font-display font-bold uppercase text-slate-100 tracking-wide"
              >
                {opSpec.codename}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="flex-1 h-1.5 bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-sky-400 transition-[width] duration-75"
                  style={{ width: `${Math.max(0, Math.min(100, (shield / Math.max(1, maxShield)) * 100))}%` }}
                />
              </div>
              <span data-testid="hud-shield" className="text-[9px] font-mono-num text-sky-300 tabular-nums">
                {shield}
              </span>
              {vestArmor ? (
                <span
                  data-testid="hud-armor-badge"
                  className="px-1 py-px text-[8px] font-mono-num font-bold bg-emerald-500/20 border border-emerald-400/75 text-emerald-200 uppercase"
                >
                  ARMOR+
                </span>
              ) : (
                <span
                  data-testid="hud-armor-badge"
                  className="inline-flex items-center gap-0.5"
                  title={`Armor Rating ${opSpec.armorRating}/3`}
                >
                  {[1, 2, 3].map((n) => (
                    <span
                      key={n}
                      className={`w-1.5 h-1.5 inline-block ${
                        n <= opSpec.armorRating ? 'bg-amber-400' : 'bg-slate-700'
                      }`}
                    />
                  ))}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed bottom-2 left-2.5 sm:bottom-4 sm:left-4 z-20 flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1 text-[9px] sm:text-[10px] font-mono-num">
        <span
          data-testid="hud-operator"
          className="px-1.5 py-0.5 sci-chamfer-sm bg-[#0b111e] border border-cyan-500/40 text-slate-100 font-bold uppercase"
        >
          {opSpec.codename}
        </span>
        {prone && (
          <span data-testid="hud-prone" className="px-1.5 py-0.5 sci-chamfer-sm bg-[#0d1f2d] border border-cyan-400/80 text-cyan-200">
            PRONE
          </span>
        )}
        {crouching && !prone && (
          <span data-testid="hud-crouch" className="px-1.5 py-0.5 sci-chamfer-sm bg-slate-800 border border-amber-400/70 text-amber-200">
            CROUCH
          </span>
        )}
        {leanTarget !== 0 && (
          <span
            data-testid="hud-peek-badge"
            className={`px-1.5 py-0.5 sci-chamfer-sm border ${
              leanTarget < 0
                ? 'bg-cyan-950 border-cyan-400/80 text-cyan-200'
                : 'bg-amber-950 border-amber-400/80 text-amber-200'
            }`}
          >
            {leanTarget < 0 ? 'PEEK LEFT' : 'PEEK RIGHT'}
          </span>
        )}
        {isAds && (
          <span
            data-testid="hud-ads-badge"
            className="px-1.5 py-0.5 sci-chamfer-sm bg-slate-900 border border-amber-400/80 text-amber-200"
          >
            {weapon === 'rail' ? 'ACOG 2.5×' : weapon === 'scatter' ? 'REFLEX' : 'HOLO ADS'}
          </span>
        )}
        {rappelling && (
          <span data-testid="hud-rappel" className="px-1.5 py-0.5 sci-chamfer-sm bg-[#10202e] border border-sky-400/80 text-sky-200">
            {rappelInverted
              ? 'INVERTED RAPPEL · [C] UPRIGHT'
              : rappelWallSprinting
                ? 'RAPPEL WALL-SPRINT'
                : 'RAPPEL · [C] INVERT · [G] BREACH'}
          </span>
        )}
        {carryingDefuser && (
          <span data-testid="hud-defuser-badge" className="px-1.5 py-0.5 sci-chamfer-sm bg-amber-950 border border-amber-400 text-amber-200 font-bold">
            DEFUSER · [U] DROP
          </span>
        )}
        {vestArmor && (
          <span className="px-1.5 py-0.5 sci-chamfer-sm bg-[#0e2236] border border-cyan-400/70 text-cyan-200">
            VEST
          </span>
        )}
        {shieldActive && (
          <span className="px-1.5 py-0.5 sci-chamfer-sm bg-[#0e2236] border border-sky-400 text-sky-200">
            SHD {shieldDurability}
          </span>
        )}
        {cloaked && (
          <span className="px-1.5 py-0.5 sci-chamfer-sm bg-indigo-950 border border-indigo-400 text-indigo-200">
            CLOAKED
          </span>
        )}
        {revealed && (
          <span className="px-1.5 py-0.5 sci-chamfer-sm bg-amber-950 border border-amber-400 text-amber-200">
            SPOTTED
          </span>
        )}
        {jammed && (
          <span className="px-1.5 py-0.5 sci-chamfer-sm bg-purple-950 border border-purple-400 text-purple-200">
            JAMMED
          </span>
        )}
        {slowed && (
          <span className="px-1.5 py-0.5 sci-chamfer-sm bg-rose-950 border border-rose-400 text-rose-200">
            SNARED
          </span>
        )}
      </div>

      <div
        className={`sci-panel sci-chamfer-sm transition-colors ${
          touchEnabled
            ? 'w-[156px] sm:w-52 px-2.5 py-1.5 space-y-1'
            : 'w-[156px] sm:w-64 px-2.5 py-1.5 sm:px-3.5 sm:py-3 space-y-1 sm:space-y-2'
        } ${
          overcharged
            ? 'border-amber-400/80 anim-overcharge-glow'
            : lowHp
              ? 'border-rose-500/70'
              : ''
        }`}
      >
        <div className="flex items-baseline justify-between">
          <span className={`font-semibold uppercase tracking-wider text-cyan-300 ${touchEnabled ? 'text-[10px]' : 'text-[10px] sm:text-[11px]'}`}>
            Shield
          </span>
          <span data-testid="hud-shield" className={`font-display font-bold text-cyan-300 tabular-nums leading-none ${touchEnabled ? 'text-sm' : 'text-sm sm:text-lg'}`}>
            {shield}
          </span>
        </div>
        <div className={`relative bg-slate-800 overflow-hidden ${touchEnabled ? 'h-1.5' : 'h-1.5 sm:h-2'}`}>
          <div
            className="absolute inset-y-0 left-0 bg-cyan-200/45 transition-[width] duration-350 ease-out"
            style={{ width: `${Math.max(0, Math.min(100, (shield / maxShield) * 100))}%` }}
          />
          <div
            className="relative h-full bg-cyan-400 transition-[width] duration-75"
            style={{ width: `${Math.max(0, Math.min(100, (shield / maxShield) * 100))}%` }}
          />
        </div>

        <div className="flex items-baseline justify-between pt-0.5">
          <span className={`font-semibold uppercase tracking-wider text-slate-300 ${touchEnabled ? 'text-[10px]' : 'text-[10px] sm:text-[11px]'}`}>
            Integrity
          </span>
          <span
            data-testid="hud-hp"
            className={`font-display font-bold tabular-nums leading-none ${touchEnabled ? 'text-base' : 'text-base sm:text-2xl'} ${
              lowHp ? 'text-rose-400 anim-low-hp-pulse' : 'text-slate-100'
            }`}
          >
            {hp}
          </span>
        </div>
        <div className={`relative bg-slate-800 overflow-hidden ${touchEnabled ? 'h-1.5' : 'h-1.5 sm:h-2.5'}`}>
          <div
            className="absolute inset-y-0 left-0 bg-rose-300/55 transition-[width] duration-400 ease-out"
            style={{ width: `${Math.max(0, Math.min(100, (hp / maxHp) * 100))}%` }}
          />
          <div
            className={`relative h-full transition-[width] duration-75 ${
              lowHp ? 'bg-rose-500 anim-low-hp-pulse' : 'bg-amber-400'
            }`}
            style={{ width: `${Math.max(0, Math.min(100, (hp / maxHp) * 100))}%` }}
          />
        </div>

        {overcharged && (
          <div className={`font-mono-num text-amber-300 pt-0.5 truncate ${touchEnabled ? 'text-[9px]' : 'text-[9px] sm:text-[11px]'}`}>
            OVERCHARGE · 1.35x
          </div>
        )}
      </div>
    </div>
  );
});

const HudCompassBar = React.memo(function HudCompassBar({
  isAttacker,
  obsCamMode,
  droneCharges,
  placeableCameras,
  compassCardinal,
  compassDeg,
  floorLabel,
  roomCallout,
  operatorId,
  jammed,
  gadgetCharges,
  maxGadgetCharges,
  gadgetCooldownSec,
  secondaryGadgetLabel,
  breachCharges,
  maxBreachCharges,
  breachCooldownSec,
  onTriggerGadget,
  onTriggerBreachCharge,
}: {
  isAttacker: boolean;
  obsCamMode: EngineHudFrame['obsCamMode'];
  droneCharges: number;
  placeableCameras: number;
  compassCardinal: string;
  compassDeg: number;
  floorLabel: string;
  roomCallout: string;
  operatorId: OperatorId;
  jammed: boolean;
  gadgetCharges: number;
  maxGadgetCharges: number;
  gadgetCooldownSec: number;
  secondaryGadgetLabel: string;
  breachCharges: number;
  maxBreachCharges: number;
  breachCooldownSec: number;
  onTriggerGadget: () => void;
  onTriggerBreachCharge: () => void;
}) {
  const opSpec = OPERATORS[operatorId];

  return (
    <div
      data-testid="tactical-bottom-center"
      className="fixed bottom-2.5 sm:bottom-3.5 left-1/2 -translate-x-1/2 z-20 flex items-end gap-1.5"
    >
      {/* Left Flank: Camera / Drone / Ping compact slots */}
      <div className="hidden md:flex items-center gap-1 pointer-events-auto">
        <div
          className={`flex flex-col items-center justify-center px-2 py-1 min-w-[44px] bg-[#070b14]/88 border sci-chamfer-sm font-mono-num ${
            obsCamMode !== 'none'
              ? 'border-sky-400 text-sky-200'
              : 'border-slate-700/80 text-slate-300'
          }`}
          title={isAttacker ? 'Recon Drone Feed [5]' : 'Defender Cams [5]'}
        >
          <span className="text-[10px] font-bold leading-none">
            {isAttacker ? `DRN ${droneCharges}` : `CAM ${placeableCameras}`}
          </span>
          <span className="text-[8px] text-slate-400 mt-0.5">[5]</span>
        </div>
        <div
          className="flex flex-col items-center justify-center px-2 py-1 min-w-[40px] bg-[#070b14]/88 border border-slate-700/80 sci-chamfer-sm font-mono-num text-slate-300"
          title={isAttacker ? 'Throw Drone [6]' : 'Deploy Cam [6]'}
        >
          <span className="text-[10px] font-bold leading-none">{isAttacker ? 'THW' : 'PLC'}</span>
          <span className="text-[8px] text-slate-400 mt-0.5">[6]</span>
        </div>
        <div
          className="flex flex-col items-center justify-center px-2 py-1 min-w-[38px] bg-[#070b14]/88 border border-slate-700/80 sci-chamfer-sm font-mono-num text-amber-300"
          title="Tactical Ping [B]"
        >
          <span className="text-[10px] font-bold leading-none">PNG</span>
          <span className="text-[8px] text-slate-400 mt-0.5">[B]</span>
        </div>
      </div>

      {/* Center: Rotating Compass Strip + Floor/Room Callout */}
      <div
        data-testid="siege-compass"
        className="flex flex-col items-center px-3 py-1 bg-[#070b14]/90 border border-slate-700/85 sci-chamfer-sm min-w-[188px] sm:min-w-[224px]"
      >
        <div className="flex items-center justify-between w-full gap-2 text-[10px] font-mono-num">
          <span className="text-slate-500">◀</span>
          <span className="font-bold text-amber-300 tabular-nums tracking-wider">
            {compassCardinal} · {String(compassDeg).padStart(3, '0')}°
          </span>
          <span className="text-slate-500">▶</span>
        </div>
        <div className="flex items-center justify-center gap-1.5 mt-0.5 max-w-[210px]">
          <span
            className={`text-[9px] font-mono-num font-bold px-1 py-px rounded-xs shrink-0 ${
              floorLabel === 'EXT'
                ? 'bg-slate-700/80 text-slate-200'
                : floorLabel === '2F'
                  ? 'bg-sky-950/90 text-sky-300'
                  : 'bg-amber-950/90 text-amber-300'
            }`}
          >
            {floorLabel}
          </span>
          <span
            data-testid="room-callout"
            className="text-[10px] font-display font-semibold tracking-wide text-slate-100 truncate"
            title={`${floorLabel} · ${roomCallout}`}
          >
            {roomCallout}
          </span>
        </div>
      </div>

      {/* Right Flank: Primary & Secondary Gadget compact slots */}
      <div className="hidden md:flex items-center gap-1 pointer-events-auto">
        <button
          type="button"
          tabIndex={-1}
          data-testid="hud-gadget"
          onClick={(e) => {
            e.currentTarget.blur();
            onTriggerGadget();
          }}
          title={`${opSpec.gadgetName} [X]`}
          className={`flex flex-col items-center justify-center px-2 py-1 min-w-[48px] bg-[#070b14]/88 border sci-chamfer-sm font-mono-num cursor-pointer ${
            jammed
              ? 'border-purple-500 text-purple-300'
              : gadgetCharges > 0 && gadgetCooldownSec <= 0
                ? 'border-sky-400/75 text-sky-200 hover:border-sky-300'
                : 'border-slate-700/80 text-slate-500'
          }`}
        >
          <span className="text-[10px] font-bold leading-none">
            {jammed ? 'JAM' : gadgetCooldownSec > 0 ? `${gadgetCooldownSec}s` : `${gadgetCharges}/${maxGadgetCharges}`}
          </span>
          <span className="text-[8px] text-slate-400 mt-0.5">[X] OP</span>
        </button>
        <button
          type="button"
          tabIndex={-1}
          data-testid="hud-breach-charge"
          onClick={(e) => {
            e.currentTarget.blur();
            onTriggerBreachCharge();
          }}
          title={`${secondaryGadgetLabel} [G]`}
          className={`flex flex-col items-center justify-center px-2 py-1 min-w-[48px] bg-[#070b14]/88 border sci-chamfer-sm font-mono-num cursor-pointer ${
            breachCharges > 0 && breachCooldownSec <= 0
              ? 'border-amber-400/75 text-amber-200 hover:border-amber-300'
              : 'border-slate-700/80 text-slate-500'
          }`}
        >
          <span className="text-[10px] font-bold leading-none">
            {breachCooldownSec > 0 ? `${breachCooldownSec}s` : `${breachCharges}/${maxBreachCharges}`}
          </span>
          <span className="text-[8px] text-slate-400 mt-0.5">[G] SEC</span>
        </button>
      </div>
    </div>
  );
});

const HudWeaponPanel = React.memo(function HudWeaponPanel({
  isTactical,
  isAttacker,
  touchEnabled,
  weapon,
  energy,
  reloading,
  sidearmAvailable,
  kills,
  score,
  crouching,
  prone,
  leanTarget,
  breachCharges,
  maxBreachCharges,
  breachCooldownSec,
  secondaryGadgetLabel,
  operatorId,
  jammed,
  gadgetCharges,
  maxGadgetCharges,
  gadgetCooldownSec,
  defenderPool,
  obsCamMode,
  droneCharges,
  placeableCameras,
  onSelectWeapon,
  onToggleCrouch,
  onToggleProne,
  onLeanChange,
  onTriggerBreachCharge,
  onTriggerGadget,
}: {
  isTactical: boolean;
  isAttacker: boolean;
  touchEnabled: boolean;
  weapon: WeaponId;
  energy: number;
  reloading: boolean;
  sidearmAvailable: boolean;
  kills: number;
  score: number;
  crouching: boolean;
  prone: boolean;
  leanTarget: number;
  breachCharges: number;
  maxBreachCharges: number;
  breachCooldownSec: number;
  secondaryGadgetLabel: string;
  operatorId: OperatorId;
  jammed: boolean;
  gadgetCharges: number;
  maxGadgetCharges: number;
  gadgetCooldownSec: number;
  defenderPool: number;
  obsCamMode: EngineHudFrame['obsCamMode'];
  droneCharges: number;
  placeableCameras: number;
  onSelectWeapon: (weapon: WeaponId) => void;
  onToggleCrouch: () => void;
  onToggleProne: () => void;
  onLeanChange: (dir: -1 | 0 | 1) => void;
  onTriggerBreachCharge: () => void;
  onTriggerGadget: () => void;
}) {
  const spec = WEAPONS[weapon];
  const opSpec = OPERATORS[operatorId];

  if (isTactical) {
    const chambered = formatChamberedAmmo(energy, weapon);
    const weaponIds = (
      sidearmAvailable
        ? ['pulse', 'scatter', 'rail', 'sidearm']
        : ['pulse', 'scatter', 'rail']
    ) as WeaponId[];
    return (
      <div
        data-testid="tactical-weapon-panel"
        className="fixed bottom-2.5 right-2.5 sm:bottom-3.5 sm:right-4 z-20 flex flex-col items-end gap-1"
      >
        {/* Dark-backed readable TAGS/PTS + compact weapon keycap switcher */}
        <div className="flex items-center gap-1.5 pointer-events-auto">
          <div className="px-2 py-0.5 bg-[#070b14]/85 border border-slate-700/75 sci-chamfer-sm text-[9px] font-mono-num text-slate-300 tabular-nums">
            TAGS <span className="text-sky-300 font-bold">{kills}</span> · PTS{' '}
            <span className="text-amber-300 font-bold">{score}</span>
          </div>
          <div className="flex items-center gap-0.5">
            {weaponIds.map((wid) => {
              const w = WEAPONS[wid];
              const active = weapon === wid;
              return (
                <button
                  key={wid}
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSelectWeapon(wid);
                  }}
                  title={w.name}
                  className={`px-1.5 py-0.5 text-[9px] font-mono-num font-bold border cursor-pointer transition-colors ${
                    active
                      ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                      : 'border-slate-700/80 bg-[#070b14]/85 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {w.keyHint}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sleek Compact Weapon Silhouette + Chambered +1 Counter (never obstructs blaster viewmodel) */}
        <div className="flex items-center gap-3 px-3 py-1.5 bg-[#070b14]/90 border border-slate-700/85 sci-chamfer-sm">
          <div className="flex flex-col items-start">
            <WeaponSilhouetteSvg weapon={weapon} />
            <span className="text-[9px] font-mono-num uppercase tracking-wider text-slate-400 leading-none mt-0.5">
              {spec.name}
            </span>
          </div>
          <div className="border-l border-slate-700/80 pl-3 text-right">
            <div className="flex items-baseline justify-end gap-1 leading-none">
              <span
                data-testid="hud-energy"
                className={`text-xl sm:text-2xl font-display font-extrabold tabular-nums ${
                  reloading
                    ? 'text-sky-300'
                    : chambered.magCount <= Math.ceil(chambered.magSize * 0.25)
                      ? 'text-rose-400'
                      : 'text-slate-100'
                }`}
              >
                {chambered.magCount}
              </span>
              {chambered.chamberedPlusOne && (
                <span className="text-xs font-mono-num font-bold text-amber-300">+1</span>
              )}
              <span className="text-[10px] font-mono-num text-slate-400">/{chambered.magSize}</span>
            </div>
            <div className="text-[8px] font-mono-num uppercase text-slate-500 mt-0.5">
              {reloading ? 'RELOADING' : '[R] RELOAD'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`fixed z-20 flex flex-col items-end ${
        touchEnabled
          ? 'bottom-2 right-2.5 sm:right-4 gap-1'
          : 'bottom-2 right-2.5 sm:bottom-4 sm:right-4 gap-1 sm:gap-1.5'
      }`}
    >
      {!touchEnabled && (
        <div className="flex flex-col gap-1 items-end pointer-events-auto">
          <div className="grid grid-cols-2 gap-1 w-[196px] sm:w-72">
            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-stance-crouch"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleCrouch();
              }}
              className={`px-2 py-0.5 sci-chamfer-sm border text-[10px] sm:text-xs font-mono-num font-bold transition-colors cursor-pointer ${
                crouching && !prone
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-slate-700 bg-[#0b111e] text-slate-300 hover:border-slate-500'
              }`}
            >
              [C] CROUCH
            </button>
            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-stance-prone"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleProne();
              }}
              className={`px-2 py-0.5 sci-chamfer-sm border text-[10px] sm:text-xs font-mono-num font-bold transition-colors cursor-pointer ${
                prone
                  ? 'border-cyan-400 bg-cyan-500/25 text-cyan-200'
                  : 'border-slate-700 bg-[#0b111e] text-slate-300 hover:border-slate-500'
              }`}
            >
              [Z] PRONE
            </button>
          </div>

          <div
            data-testid="hud-peek"
            className="flex items-center justify-between gap-1.5 sci-panel sci-chamfer-sm px-2 py-1 w-[196px] sm:w-72"
          >
            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-peek-left"
              onClick={(e) => {
                e.currentTarget.blur();
                onLeanChange(-1);
              }}
              className={`px-2 py-0.5 border text-[10px] sm:text-xs font-mono-num font-bold transition-colors cursor-pointer ${
                leanTarget < 0
                  ? 'border-cyan-400 bg-cyan-500/25 text-cyan-200'
                  : 'border-slate-700 bg-slate-900/70 text-slate-300 hover:border-slate-500'
              }`}
            >
              [Q] ◀
            </button>
            <span className="text-[10px] sm:text-[11px] font-mono-num uppercase tracking-wider text-slate-300">
              {leanTarget < 0 ? 'PEEK LEFT' : leanTarget > 0 ? 'PEEK RIGHT' : 'PEEK'}
            </span>
            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-peek-right"
              onClick={(e) => {
                e.currentTarget.blur();
                onLeanChange(1);
              }}
              className={`px-2 py-0.5 border text-[10px] sm:text-xs font-mono-num font-bold transition-colors cursor-pointer ${
                leanTarget > 0
                  ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                  : 'border-slate-700 bg-slate-900/70 text-slate-300 hover:border-slate-500'
              }`}
            >
              ▶ [E]
            </button>
          </div>

          <button
            type="button"
            tabIndex={-1}
            data-testid="hud-breach-charge"
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerBreachCharge();
            }}
            className={`flex items-center justify-between gap-2 sci-chamfer-sm border px-2.5 py-1 text-left transition-colors cursor-pointer w-[196px] sm:w-72 ${
              breachCharges > 0 && breachCooldownSec <= 0
                ? 'border-orange-400/75 bg-[#1a130c] text-orange-100 hover:border-orange-300'
                : 'border-slate-700/80 bg-[#0b111e] text-slate-400'
            }`}
          >
            <span className="text-[10px] sm:text-xs font-semibold truncate">
              [G] {secondaryGadgetLabel}
            </span>
            <span className="text-[10px] sm:text-xs font-mono-num shrink-0 text-orange-300">
              {breachCooldownSec > 0
                ? `${breachCooldownSec}s`
                : `${breachCharges}/${maxBreachCharges}`}
            </span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            data-testid="hud-gadget"
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerGadget();
            }}
            className={`flex items-center justify-between gap-2 sci-chamfer-sm border px-2.5 py-1 text-left transition-colors cursor-pointer w-[196px] sm:w-72 ${
              jammed
                ? 'border-purple-500 bg-[#1c0f29] text-purple-200'
                : gadgetCharges > 0 && gadgetCooldownSec <= 0
                  ? 'border-cyan-500/70 bg-[#0d1726] text-slate-100 hover:border-cyan-300'
                  : 'border-slate-700/80 bg-[#0b111e] text-slate-400'
            }`}
          >
            <span className="text-[10px] sm:text-xs font-semibold truncate">
              [X] {opSpec.gadgetName}
            </span>
            <span className="text-[10px] sm:text-xs font-mono-num shrink-0 text-cyan-300">
              {jammed
                ? 'JAM'
                : gadgetCooldownSec > 0
                  ? `${gadgetCooldownSec}s`
                  : `${gadgetCharges}/${maxGadgetCharges}`}
            </span>
          </button>

          <div
            data-testid="hud-siege-utility"
            className="hidden sm:flex items-center justify-between gap-2 w-72 px-2.5 py-1 sci-panel sci-chamfer-sm text-[10px] font-mono-num text-slate-300"
          >
            {isTactical && !isAttacker ? (
              <span className={defenderPool > 0 ? 'text-sky-300 font-bold' : 'text-slate-500'}>
                REINF POOL {defenderPool}/10
              </span>
            ) : (
              <span className="text-slate-400">[SPACE] VAULT</span>
            )}
            <span>[V] BASH</span>
            <span className={obsCamMode !== 'none' ? 'text-cyan-300 font-bold' : ''}>
              [5] {isAttacker ? `DRONE (${droneCharges})` : `CAMS (${placeableCameras})`}
            </span>
            <span>[6] {isAttacker ? 'THROW' : 'CAM'}</span>
            <span>[B] PING</span>
          </div>
        </div>
      )}

      <div className={`flex items-center pointer-events-auto ${touchEnabled ? 'gap-1' : 'gap-1 sm:gap-1.5'}`}>
        {(
          (sidearmAvailable
            ? ['pulse', 'scatter', 'rail', 'sidearm']
            : ['pulse', 'scatter', 'rail']) as WeaponId[]
        ).map((wid) => {
          const w = WEAPONS[wid];
          const active = weapon === wid;
          const shortName = w.name.split(' ')[0];
          return (
            <button
              key={wid}
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onSelectWeapon(wid);
              }}
              className={`sci-chamfer-sm border text-left transition-all duration-150 cursor-pointer active:scale-[0.97] ${
                touchEnabled ? 'px-2 py-1' : 'px-2 py-1 sm:px-2.5 sm:py-1.5'
              } ${
                active
                  ? 'border-amber-400 bg-[#172033] text-slate-100 -translate-y-0.5'
                  : 'border-slate-700/80 bg-[#0b111e] text-slate-400 hover:text-slate-200 hover:border-slate-500'
              }`}
            >
              <div className={`font-semibold whitespace-nowrap ${touchEnabled ? 'text-[10px]' : 'text-[10px] sm:text-[11px]'}`}>
                {touchEnabled ? (
                  <span>{shortName}</span>
                ) : (
                  <>
                    <span className="hidden sm:inline">[{w.keyHint}] {w.name}</span>
                    <span className="sm:hidden">{shortName}</span>
                  </>
                )}
              </div>
              {!touchEnabled && (
                <div className="hidden sm:block text-[10px] text-slate-400 whitespace-nowrap">{w.role}</div>
              )}
            </button>
          );
        })}
      </div>

      <div
        className={`sci-panel sci-chamfer-sm ${
          touchEnabled ? 'w-[196px] sm:w-52 px-2.5 py-1.5' : 'w-[196px] sm:w-72 px-2.5 py-1.5 sm:px-3.5 sm:py-2.5'
        }`}
      >
        <div className={`flex items-baseline justify-between gap-2 ${touchEnabled ? 'mb-1' : 'mb-1 sm:mb-1.5'}`}>
          <span className={`font-semibold uppercase tracking-wider text-slate-300 truncate ${touchEnabled ? 'text-[10px]' : 'text-[10px] sm:text-[11px]'}`}>
            {touchEnabled ? (
              <span>{spec.name.split(' ')[0]}</span>
            ) : (
              <>
                <span className="hidden sm:inline">{spec.name} · [R] Vent</span>
                <span className="sm:hidden">{spec.name.split(' ')[0]}</span>
              </>
            )}
          </span>
          <span data-testid="hud-energy" className={`font-display font-bold text-amber-300 tabular-nums leading-none shrink-0 ${touchEnabled ? 'text-sm' : 'text-sm sm:text-xl'}`}>
            {energy}/{spec.maxEnergy}
          </span>
        </div>
        <div className={`bg-slate-800 overflow-hidden ${touchEnabled ? 'h-1.5' : 'h-1.5 sm:h-2'}`}>
          <div
            className={`h-full transition-[width] duration-75 ${
              reloading ? 'bg-cyan-300' : 'bg-amber-400'
            }`}
            style={{ width: `${Math.max(0, Math.min(100, (energy / spec.maxEnergy) * 100))}%` }}
          />
        </div>
      </div>
    </div>
  );
});

const EMPTY_PLAYERS: MatchSnapshot['players'] = [];

export const GameHud: React.FC<GameHudProps> = React.memo(function GameHud({
  hud,
  snapshot,
  localPlayerId,
  killFeed,
  tacticalBanner,
  chatMessages = [],
  mutedChatIds,
  voiceMuted = false,
  onToggleVoiceMute,
  onSendChat,
  muted,
  touchEnabled,
  onToggleMute,
  onToggleTouch,
  onPause,
  onToggleScoreboard,
  onSelectWeapon,
  onTriggerGadget,
  onTriggerBreachCharge,
  onToggleCrouch,
  onToggleProne,
  onLeanChange,
  onInteractChange,
  onTouchMove,
  onTouchLook,
  onTouchFireChange,
  onTouchJumpStart,
  onTouchJumpEnd,
  onTouchReload,
}) {
  const cobaltScore = snapshot?.teamScores.cobalt ?? 0;
  const crimsonScore = snapshot?.teamScores.crimson ?? 0;
  const timeRemaining = snapshot?.timeRemainingSec ?? 240;
  const targetScore = snapshot?.targetScore ?? 50;
  const lowHp = hud.alive && hud.hp <= 30;
  const isTactical = snapshot?.mode === 'tactical' && Boolean(snapshot.tactical);
  const tac = snapshot?.tactical;

  const isAttacker = isTactical && tac ? hud.team === tac.attackingTeam : false;
  const localPlayer = localPlayerId
    ? snapshot?.players.find((p) => p.id === localPlayerId)
    : undefined;
  const secondaryGadgetLabel =
    localPlayer?.secondaryGadget === 'impact_charge'
      ? 'Impact Charge'
      : localPlayer?.secondaryGadget === 'hard_breach_charge'
        ? 'Hard Breach'
        : localPlayer?.secondaryGadget === 'smoke_canister'
          ? 'Smoke Canister'
          : localPlayer?.secondaryGadget === 'frag_grenade'
            ? 'Frag Grenade'
            : localPlayer?.secondaryGadget === 'flash_grenade'
              ? 'Flash Grenade'
              : localPlayer?.secondaryGadget === 'claymore'
                ? 'Claymore'
                : localPlayer?.secondaryGadget === 'barbed_wire'
                  ? 'Barbed Wire'
                  : localPlayer?.secondaryGadget === 'deploy_shield'
                    ? 'Deploy Shield'
                    : 'Breach Charge';
  const defenderPool = tac?.defenderReinforcementPool ?? hud.reinforcements;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none">
      {/* Isolated High-Frequency Reticle, Vignettes, Hitmarker & Damage Arc Layer */}
      <HudReticleAndFeedback
        damageArcAlpha={hud.damageArcAlpha}
        damageArcAngleDeg={hud.damageArcAngleDeg}
        flashedAlpha={hud.flashedAlpha}
        hitPulseAlpha={hud.hitPulseAlpha}
        hitmarkerKind={hud.hitmarkerKind}
        hitmarkerIntensity={hud.hitmarkerIntensity}
        hitmarkerSeq={hud.hitmarkerSeq}
        hitmarkerAlpha={hud.hitmarkerAlpha}
        damageFlashAlpha={hud.damageFlashAlpha}
        damagePulseSeq={hud.damagePulseSeq}
        lowHp={lowHp}
        adsBlend={hud.adsBlend}
        isAds={hud.isAds}
        weapon={hud.weapon}
        obsCamMode={hud.obsCamMode}
        downed={hud.downed}
        shakeX={hud.shakeX}
        shakeY={hud.shakeY}
        shakeRot={hud.shakeRot}
        reloading={hud.reloading}
      />

      {/* Killcam / End-of-Round Replay Cinema Strip */}
      {hud.replayOverlay && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-25 px-5 py-2 sci-panel sci-chamfer-sm border border-rose-500/80 bg-[#090d18]/92 text-center">
          <div className="text-[10px] font-mono-num uppercase tracking-widest text-rose-300 font-bold">
            {hud.replayOverlay.kind === 'killcam' ? 'KILLCAM REPLAY' : 'END OF ROUND REPLAY'} ·{' '}
            {hud.replayOverlay.remainingSec}s
          </div>
          <div className="text-xs font-display font-semibold text-slate-100 mt-0.5">
            {hud.replayOverlay.killerName} → {hud.replayOverlay.victimName} ({WEAPONS[hud.replayOverlay.weapon].name})
          </div>
          {hud.replayOverlay.kind === 'killcam' && (
            <div className="text-[9px] font-mono-num text-slate-400 mt-0.5">[SPACE] Skip to Spectate</div>
          )}
        </div>
      )}

      {/* Spectating Teammate Card */}
      {hud.spectatingName && !hud.replayOverlay && hud.obsCamMode === 'none' && (
        <div
          data-testid="spectator-card"
          className={`fixed bottom-24 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 px-4 py-2 sci-panel sci-chamfer-sm border ${
            hud.team === 'cobalt' ? 'border-sky-400/80' : 'border-amber-400/80'
          }`}
        >
          {hud.spectatingOperatorId && (
            <OperatorEmblem operatorId={hud.spectatingOperatorId} size={32} />
          )}
          <div className="min-w-[140px]">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-display font-bold text-slate-100 uppercase tracking-wide">
                {hud.spectatingName}
              </span>
              <span className="text-[10px] font-mono-num text-slate-300 tabular-nums">
                {Math.round(hud.spectatingHp)}/{hud.spectatingMaxHp} HP
              </span>
            </div>
            <div className="h-1 bg-slate-800 overflow-hidden mt-1">
              <div
                className={`h-full ${hud.team === 'cobalt' ? 'bg-sky-400' : 'bg-amber-400'}`}
                style={{
                  width: `${Math.max(0, Math.min(100, (hud.spectatingHp / Math.max(1, hud.spectatingMaxHp)) * 100))}%`,
                }}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-[9px] font-mono-num text-slate-400 mt-1">
              <span>
                {hud.spectatingOperatorId ? OPERATORS[hud.spectatingOperatorId].codename.toUpperCase() : ''}{' '}
                {hud.spectatingWeapon ? `· ${WEAPONS[hud.spectatingWeapon].name}` : ''}
              </span>
              <span className="text-sky-300">[Q/E] NEXT · [5] CAMS</span>
            </div>
          </div>
        </div>
      )}

      {/* Compact Text & Team Voice Chat Feed (Bottom-Left above HP, center-safe) */}
      <HudChatPanel
        chatMessages={chatMessages}
        mutedChatIds={mutedChatIds}
        voiceMuted={voiceMuted}
        onToggleVoiceMute={onToggleVoiceMute}
        onSendChat={onSendChat}
      />

      {/* Virtual Dual-Stick & Action Buttons (Mobile / Touch Mode) */}
      {touchEnabled && (
        <TouchControls
          reloading={hud.reloading}
          gadgetCharges={hud.gadgetCharges}
          gadgetCooldownSec={hud.gadgetCooldownSec}
          breachCharges={hud.breachCharges}
          breachCooldownSec={hud.breachCooldownSec}
          crouching={hud.crouching}
          prone={hud.prone}
          lean={hud.leanTarget}
          rappelling={hud.rappelling}
          hasInteractPrompt={Boolean(hud.nearPrompt)}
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
          onInteractChange={onInteractChange}
        />
      )}

      {hud.eliminated && isTactical && hud.obsCamMode === 'none' && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-20 px-4 py-1.5 sci-panel sci-chamfer-sm border border-cyan-500/70 text-[11px] font-mono-num text-cyan-200">
          ELIMINATED · PRESS [5] TO SUPPORT TEAM ON CAMS/DRONES · [B] PING · [F] SCAN
        </div>
      )}

      {/* TOP-LEFT: Tactical Breach compact reinforcement + objective pill | Classic Skirmish radar minimap */}
      {isTactical && tac ? (
        <div className="fixed top-2.5 left-2.5 sm:top-3 sm:left-4 z-20 flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5">
            {!isAttacker && (
              <div
                data-testid="hud-reinforce-pool"
                className="flex items-center gap-1.5 px-2.5 py-1 bg-[#070b14]/88 border border-sky-400/55 sci-chamfer-sm text-[11px] font-mono-num"
              >
                <svg viewBox="0 0 20 20" className="w-3.5 h-3.5 text-sky-300 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <rect x="3" y="3" width="14" height="14" rx="1" />
                  <line x1="7" y1="3" x2="7" y2="17" />
                  <line x1="13" y1="3" x2="13" y2="17" />
                </svg>
                <span className={defenderPool > 0 ? 'text-sky-200 font-bold tabular-nums' : 'text-slate-500 tabular-nums'}>
                  {defenderPool}/10
                </span>
              </div>
            )}
            <div
              data-testid="hud-objective-pill"
              className={`px-2.5 py-1 bg-[#070b14]/88 border sci-chamfer-sm text-[10px] font-mono-num font-bold uppercase tracking-wider ${
                tac.plantedSiteId || tac.secureZone?.contested
                  ? 'border-rose-500/80 text-rose-200'
                  : isAttacker
                    ? 'border-amber-400/60 text-amber-200'
                    : 'border-sky-400/50 text-sky-200'
              }`}
            >
              {tac.objectiveMode === 'secure_zone' && tac.secureZone
                ? tac.secureZone.contested
                  ? `ZONE CONTESTED · ${Math.round(tac.secureZone.progress)}%`
                  : tac.secureZone.securingTeam
                    ? `SECURING ZONE · ${Math.round(tac.secureZone.progress)}%`
                    : isAttacker
                      ? `SECURE ZONE (${Math.round(tac.secureZone.progress)}%)`
                      : 'DEFEND BIO ZONE'
                : tac.objectiveMode === 'hostage' && tac.hostage
                  ? tac.hostage.status === 'escorted'
                    ? isAttacker
                      ? 'ESCORT VIP TO EXTRACTION'
                      : 'INTERCEPT VIP ESCORT'
                    : isAttacker
                      ? 'LOCATE & EXTRACT VIP [F]'
                      : 'PROTECT VIP'
                  : tac.plantedSiteId
                    ? isAttacker
                      ? 'PROTECT DEFUSER'
                      : 'DISABLE DEFUSER'
                    : isAttacker
                      ? tac.objectivesDiscovered
                        ? 'PLANT AT SITE A/B'
                        : 'LOCATE BOMB SITES'
                      : 'DEFEND SITES A/B'}
            </div>
          </div>
          {snapshot?.isPrivate && snapshot.roomCode && (
            <div className="inline-flex items-center gap-2 px-2 py-0.5 bg-[#070b14]/85 border border-slate-700/80 sci-chamfer-sm text-[9px] font-mono-num text-sky-300 w-fit">
              <span>ROOM {snapshot.roomCode}</span>
              {snapshot.roomLocked && <span className="text-amber-300">LOCKED</span>}
            </div>
          )}
        </div>
      ) : (
        <HudRadarMinimap
          mapId={snapshot?.mapId ?? hud.mapId}
          snapshot={snapshot}
          localPlayerId={localPlayerId}
          hudTeam={hud.team}
          hudEliminated={hud.eliminated}
          localX={hud.localX}
          localZ={hud.localZ}
          localYaw={hud.localYaw}
          jammed={hud.jammed}
          kills={hud.kills}
          score={hud.score}
          compassCardinal={hud.compassCardinal}
          compassDeg={hud.compassDeg}
          floorLabel={hud.floorLabel}
          roomCallout={hud.roomCallout}
        />
      )}

      {/* TOP-CENTER: Tactical Breach 5v5 Blue vs Yellow Emblem Bar (<6% height) | Classic Score Bar */}
      <HudMatchBar
        isTactical={isTactical}
        tac={tac}
        players={snapshot?.players ?? EMPTY_PLAYERS}
        cobaltScore={cobaltScore}
        crimsonScore={crimsonScore}
        timeRemaining={timeRemaining}
        targetScore={targetScore}
        localTeam={hud.team}
        localPlayerId={localPlayerId}
        isAttacker={isAttacker}
      />

      {/* TOP-RIGHT: Utility Buttons + Kill Feed + Tactical Event Feed */}
      <HudTopRightFeed
        isTactical={isTactical}
        touchEnabled={touchEnabled}
        muted={muted}
        tacticalBanner={tacticalBanner}
        killFeed={killFeed}
        onToggleTouch={onToggleTouch}
        onToggleMute={onToggleMute}
        onToggleScoreboard={onToggleScoreboard}
        onPause={onPause}
      />

      {/* SIEGE RECON DRONE / COMPOUND CCTV CAMERA FEED OVERLAY */}
      {hud.obsCamMode !== 'none' && (
        <div
          data-testid="obs-cam-overlay"
          className={`fixed inset-0 z-14 pointer-events-none ${
            hud.obsCamKind === 'fixed_cam' ? 'backdrop-grayscale' : ''
          }`}
          style={{
            backgroundImage:
              hud.obsCamKind === 'placeable_cam'
                ? 'repeating-linear-gradient(0deg, rgba(14, 165, 233, 0.14) 0px, rgba(14, 165, 233, 0.14) 1px, transparent 1px, transparent 3px), radial-gradient(circle at center, transparent 54%, rgba(6, 28, 48, 0.68) 100%)'
                : 'repeating-linear-gradient(0deg, rgba(15, 23, 42, 0.22) 0px, rgba(15, 23, 42, 0.22) 1px, transparent 1px, transparent 3px), radial-gradient(circle at center, transparent 58%, rgba(4, 8, 18, 0.62) 100%)',
          }}
        >
          {/* Drone Jump Cooldown Refill Bar directly below reticle */}
          {hud.obsCamMode === 'drone' && !hud.obsCamDestroyed && (
            <div className="absolute top-[55%] left-1/2 -translate-x-1/2 flex flex-col items-center gap-1">
              <div className="w-24 h-1 rounded-full bg-slate-900/80 border border-slate-600/60 overflow-hidden">
                <div
                  className="h-full bg-amber-300 transition-[width] duration-75"
                  style={{ width: `${Math.round(hud.droneJumpCooldownFrac * 100)}%` }}
                />
              </div>
              <span className="text-[9px] font-mono-num uppercase text-slate-300/80">
                [SPACE] JUMP
              </span>
            </div>
          )}

          {/* Jammer Static / Signal Lost Overlays */}
          {(hud.droneJammed || hud.obsCamDestroyed) && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-950/65">
              <div className="px-4 py-2 border border-rose-500/80 bg-rose-950/90 text-xs font-mono-num uppercase tracking-widest text-rose-200">
                {hud.obsCamDestroyed ? 'SIGNAL LOST — FEED DESTROYED' : 'SIGNAL JAMMED — DISRUPTOR NEARBY'}
              </div>
            </div>
          )}
          {/* Corner Camera Reticle Brackets */}
          <div className="absolute top-16 left-6 w-8 h-8 border-t-2 border-l-2 border-cyan-400/75" />
          <div className="absolute top-16 right-6 w-8 h-8 border-t-2 border-r-2 border-cyan-400/75" />
          <div className="absolute bottom-20 left-6 w-8 h-8 border-b-2 border-l-2 border-cyan-400/75" />
          <div className="absolute bottom-20 right-6 w-8 h-8 border-b-2 border-r-2 border-cyan-400/75" />

          {/* Center Camera Optics Crosshair */}
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
            <svg viewBox="0 0 64 64" width="64" height="64" fill="none" stroke="#38bdf8" strokeWidth="1.4" opacity="0.82">
              <circle cx="32" cy="32" r="14" strokeDasharray="4 4" />
              <line x1="32" y1="8" x2="32" y2="18" />
              <line x1="32" y1="46" x2="32" y2="56" />
              <line x1="8" y1="32" x2="18" y2="32" />
              <line x1="46" y1="32" x2="56" y2="32" />
              <circle cx="32" cy="32" r="1.5" fill="#fbbf24" stroke="none" />
            </svg>
          </div>

          {/* Camera Feed Header Badge */}
          <div className="absolute top-[92px] left-1/2 -translate-x-1/2 flex items-center gap-2.5 px-3.5 py-1 sci-panel sci-chamfer-sm border border-cyan-400/70">
            <span className="inline-block w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
            <span className="text-[11px] font-mono-num font-bold tracking-wider text-cyan-200 uppercase">
              {hud.obsCamMode === 'drone'
                ? `RECON DRONE · ${hud.obsCamLabel ?? 'LIVE'}`
                : `CCTV ${String(hud.obsCamIndex + 1).padStart(2, '0')}/${String(hud.obsCamCount).padStart(2, '0')} · ${hud.obsCamLabel ?? 'FEED'}`}
            </span>
          </div>

          {/* Camera Controls Bar */}
          <div className="absolute bottom-24 left-1/2 -translate-x-1/2 flex items-center gap-3 px-4 py-1.5 sci-panel sci-chamfer-sm border border-cyan-500/60 text-[11px] font-mono-num text-slate-200 whitespace-nowrap">
            <span>
              {hud.obsCamMode === 'drone' ? '[WASD] DRIVE DRONE' : '[A/D] CYCLE CAM'}
            </span>
            <span className="text-slate-600">·</span>
            <span className={hud.obsScanCooldownSec > 0 ? 'text-slate-400' : 'text-amber-300 font-bold'}>
              {hud.obsScanCooldownSec > 0
                ? `SCAN ${hud.obsScanCooldownSec}s`
                : '[SPACE / LMB] SCAN HOSTILES'}
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-cyan-300">[5 / T] EXIT FEED</span>
          </div>
        </div>
      )}

      {/* SIEGE CONTEXTUAL RAPPEL PROMPT + THIN HORIZONTAL WHITE PROGRESS BAR */}
      {(hud.rappelPrompt || hud.rappelChannelProgress > 0 || hud.rappelGadgetProgress > 0) &&
        tac?.channelState?.playerId !== localPlayerId &&
        hud.obsCamMode === 'none' &&
        !hud.downed && (
          <div
            data-testid="rappel-prompt"
            className="fixed bottom-[152px] sm:bottom-42 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1.5 pointer-events-none"
          >
            <div className="px-3.5 py-1.5 bg-[#070b14]/92 border border-slate-500/80 sci-chamfer-sm text-[11px] font-mono-num font-bold uppercase tracking-[0.12em] text-slate-100 hud-text-shadow shadow-md">
              <KeycapPromptText
                text={hud.rappelPrompt ?? 'HOLD [SPACE] TO RAPPEL'}
                accent={hud.rappelInverted ? 'amber' : 'slate'}
              />
            </div>
            {(hud.rappelChannelProgress > 0 || hud.rappelGadgetProgress > 0) && (
              <div className="w-44 h-1 bg-slate-900/95 border border-slate-700/70 overflow-hidden">
                <div
                  className="h-full bg-white transition-[width] duration-75"
                  style={{
                    width: `${Math.round(
                      Math.max(hud.rappelChannelProgress, hud.rappelGadgetProgress) * 100
                    )}%`,
                  }}
                />
              </div>
            )}
          </div>
        )}

      {/* TRAVERSAL VAULT / MANTLE CONTEXT PROMPT */}
      {hud.traversalPrompt && !hud.rappelPrompt && tac?.channelState?.playerId !== localPlayerId && hud.obsCamMode === 'none' && !hud.downed && (
        <div
          data-testid="traversal-prompt"
          className="fixed bottom-[148px] sm:bottom-40 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 sci-chamfer-sm border border-sky-400/75 bg-[#070b14]/92 text-[11px] font-mono-num font-bold uppercase tracking-[0.12em] text-sky-100 hud-text-shadow shadow-md"
        >
          <KeycapPromptText text={hud.traversalPrompt} accent="sky" />
        </div>
      )}

      {/* OBJECTIVE CHANNELING PROGRESS & INTERACT PROMPT */}
      {(tac?.channelState?.playerId === localPlayerId || hud.nearPrompt) && hud.obsCamMode === 'none' && (
        <div className="fixed bottom-[106px] sm:bottom-28 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1.5">
          {tac?.channelState?.playerId === localPlayerId && (
            <div
              data-testid="channel-progress"
              className="w-60 rounded border border-amber-400/80 bg-[#0b101b]/95 px-3 py-1.5"
            >
              <div className="flex items-center justify-between text-[10px] font-mono-num uppercase text-amber-200 mb-1">
                <span>
                  {tac.channelState.action === 'plant'
                    ? 'Planting Charge'
                    : tac.channelState.action === 'defuse'
                      ? 'Defusing Charge'
                      : tac.channelState.action === 'reinforce'
                        ? tac.channelState.siteId.includes('hatch')
                          ? 'Reinforcing Steel Hatch'
                          : 'Reinforcing Steel Wall'
                        : tac.channelState.action === 'barricade'
                          ? 'Deploying Barricade'
                          : tac.channelState.action === 'self_revive'
                            ? 'Self-Reviving'
                            : `Reviving ${tac.channelState.siteId}`}
                </span>
                <span>{Math.round(tac.channelState.progress * 100)}%</span>
              </div>
              <div className="h-1.5 bg-slate-800 rounded-sm overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-[width] duration-75"
                  style={{ width: `${Math.round(tac.channelState.progress * 100)}%` }}
                />
              </div>
            </div>
          )}
          {hud.nearPrompt && tac?.channelState?.playerId !== localPlayerId && (
            <div
              data-testid="near-prompt"
              className="px-3 py-1 rounded border border-emerald-400/70 bg-[#0b101b]/92 text-[11px] font-mono-num text-emerald-200"
            >
              {hud.nearPrompt}
            </div>
          )}
        </div>
      )}

      {/* DBNO INJURED BANNER */}
      {hud.downed && hud.alive && (
        <div
          data-testid="dbno-banner"
          className="fixed top-1/3 left-1/2 -translate-x-1/2 z-20 px-5 py-2.5 rounded-md border border-rose-500/85 bg-[#190a10]/95 text-center anim-modal-card"
        >
          <div className="flex items-center justify-center gap-2">
            <svg viewBox="0 0 36 36" className="w-7 h-7 -rotate-90">
              <circle cx="18" cy="18" r="15" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="3" />
              <circle
                cx="18"
                cy="18"
                r="15"
                fill="none"
                stroke="#f43f5e"
                strokeWidth="3"
                strokeDasharray="94.2"
                strokeDashoffset={94.2 * (1 - Math.min(1, hud.downedRemainingSec / 30))}
              />
            </svg>
            <div className="text-left">
              <div className="text-[11px] font-mono-num uppercase tracking-widest text-rose-300 font-bold">
                INJURED (DBNO) · BLEEDOUT {Math.max(1, hud.downedRemainingSec)}s
                {hud.stanching ? ' · STANCHING' : ''}
              </div>
              <div className="text-xs sm:text-sm font-display font-semibold text-amber-200 mt-0.5">
                {hud.vestArmor
                  ? 'Hold [F] Self-Revive (Vest Armor) or crawl to cover'
                  : 'Hold [F] Stanch Bleed · Teammates can hold [F] to revive'}
              </div>
            </div>
          </div>
        </div>
      )}

      {hud.reverseFriendlyFire && hud.alive && (
        <div
          data-testid="rff-badge"
          className="fixed top-20 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded border border-rose-500/80 bg-rose-950/85 text-[10px] font-mono-num uppercase tracking-widest text-rose-200"
        >
          REVERSE FRIENDLY FIRE ACTIVE
        </div>
      )}

      {/* ROUND END / ELIMINATED / RESPAWN BANNER */}
      {isTactical && tac?.roundPhase === 'round_end' && tac.lastRoundOutcome ? (
        <div
          data-testid="round-outcome-banner"
          className="fixed top-1/4 left-1/2 -translate-x-1/2 z-20 px-5 py-3 rounded-md border border-amber-400/80 bg-[#0b101b]/95 text-center anim-modal-card"
        >
          <div className="text-[11px] uppercase tracking-wider text-slate-300 font-mono-num">
            Round {tac.lastRoundOutcome.roundNumber} Complete
          </div>
          <div
            className={`text-xl sm:text-2xl font-display font-extrabold ${
              tac.lastRoundOutcome.winnerTeam === hud.team ? 'text-cyan-300' : 'text-rose-400'
            }`}
          >
            {tac.lastRoundOutcome.winnerTeam === hud.team ? 'ROUND WON' : 'ROUND LOST'}
          </div>
          <div className="text-xs text-slate-300 mt-0.5 capitalize">
            {tac.lastRoundOutcome.reason.replace('_', ' ')}
            {tac.lastRoundOutcome.isOvertimeNext
              ? ' · OVERTIME NEXT'
              : tac.lastRoundOutcome.isSideSwapNext
                ? ' · SIDES SWAPPING'
                : tac.lastRoundOutcome.isMatchPoint
                  ? ' · MATCH POINT'
                  : ''}
          </div>
        </div>
      ) : !hud.alive ? (
        <div className="fixed top-1/3 left-1/2 -translate-x-1/2 z-20 px-4 py-2 sm:px-5 sm:py-2.5 rounded-md border border-rose-500/60 bg-[#0b101b]/92 text-center anim-modal-card">
          <div className="text-[11px] sm:text-xs uppercase tracking-wider text-rose-300 font-semibold">
            {hud.eliminated ? 'Operator Eliminated' : 'Armor Depleted'}
          </div>
          <div className="text-base sm:text-xl font-display font-bold text-slate-100 tabular-nums">
            {hud.eliminated
              ? 'Observing Squad · Next Round Pending'
              : `Respawning in ${Math.max(1, hud.respawnSec)}s`}
          </div>
        </div>
      ) : null}

      {/* BOTTOM-LEFT: Tactical Breach HP Ring + Stance Silhouette + Armor Badge | Classic Vitals */}
      <HudVitalsPanel
        isTactical={isTactical}
        touchEnabled={touchEnabled}
        team={hud.team}
        operatorId={hud.operatorId}
        hp={Math.round(hud.hp)}
        maxHp={hud.maxHp}
        shield={Math.round(hud.shield)}
        maxShield={hud.maxShield}
        lowHp={lowHp}
        downed={hud.downed}
        crouching={hud.crouching}
        prone={hud.prone}
        leanTarget={hud.leanTarget}
        isAds={hud.isAds}
        weapon={hud.weapon}
        rappelling={hud.rappelling}
        rappelInverted={hud.rappelInverted}
        rappelWallSprinting={hud.rappelWallSprinting}
        carryingDefuser={hud.carryingDefuser}
        vestArmor={hud.vestArmor}
        shieldActive={hud.shieldActive}
        shieldDurability={Math.round(hud.shieldDurability)}
        cloaked={hud.cloaked}
        revealed={hud.revealed}
        jammed={hud.jammed}
        slowed={hud.slowed}
        overcharged={hud.overcharged}
      />

      {/* BOTTOM-CENTER (Tactical Breach only): Rotating Compass + Floor/Room Callout flanked by compact utility keycaps */}
      {isTactical && tac && !touchEnabled && (
        <HudCompassBar
          isAttacker={isAttacker}
          obsCamMode={hud.obsCamMode}
          droneCharges={hud.droneCharges}
          placeableCameras={hud.placeableCameras}
          compassCardinal={hud.compassCardinal}
          compassDeg={hud.compassDeg}
          floorLabel={hud.floorLabel}
          roomCallout={hud.roomCallout}
          operatorId={hud.operatorId}
          jammed={hud.jammed}
          gadgetCharges={hud.gadgetCharges}
          maxGadgetCharges={hud.maxGadgetCharges}
          gadgetCooldownSec={hud.gadgetCooldownSec}
          secondaryGadgetLabel={secondaryGadgetLabel}
          breachCharges={hud.breachCharges}
          maxBreachCharges={hud.maxBreachCharges}
          breachCooldownSec={hud.breachCooldownSec}
          onTriggerGadget={onTriggerGadget}
          onTriggerBreachCharge={onTriggerBreachCharge}
        />
      )}

      {/* BOTTOM-RIGHT: Tactical Breach Compact Weapon Silhouette + Chambered +1 Ammo | Classic Full Stack */}
      <HudWeaponPanel
        isTactical={isTactical}
        isAttacker={isAttacker}
        touchEnabled={touchEnabled}
        weapon={hud.weapon}
        energy={Math.round(hud.energy)}
        reloading={hud.reloading}
        sidearmAvailable={hud.sidearmAvailable}
        kills={hud.kills}
        score={hud.score}
        crouching={hud.crouching}
        prone={hud.prone}
        leanTarget={hud.leanTarget}
        breachCharges={hud.breachCharges}
        maxBreachCharges={hud.maxBreachCharges}
        breachCooldownSec={hud.breachCooldownSec}
        secondaryGadgetLabel={secondaryGadgetLabel}
        operatorId={hud.operatorId}
        jammed={hud.jammed}
        gadgetCharges={hud.gadgetCharges}
        maxGadgetCharges={hud.maxGadgetCharges}
        gadgetCooldownSec={hud.gadgetCooldownSec}
        defenderPool={defenderPool}
        obsCamMode={hud.obsCamMode}
        droneCharges={hud.droneCharges}
        placeableCameras={hud.placeableCameras}
        onSelectWeapon={onSelectWeapon}
        onToggleCrouch={onToggleCrouch}
        onToggleProne={onToggleProne}
        onLeanChange={onLeanChange}
        onTriggerBreachCharge={onTriggerBreachCharge}
        onTriggerGadget={onTriggerGadget}
      />
    </div>
  );
});
