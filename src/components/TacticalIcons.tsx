import React from 'react';
import type { BarrelId, GripId, SightId } from '../shared/gunplay.ts';
import type { SecondaryGadgetId, WeaponId } from '../shared/types.ts';

export const PrismLogoMark: React.FC<{ size?: number; className?: string }> = ({
  size = 32,
  className = '',
}) => (
  <svg
    viewBox="0 0 48 48"
    width={size}
    height={size}
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="prismMarkGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#38bdf8" />
        <stop offset="52%" stopColor="#facc15" />
        <stop offset="100%" stopColor="#f59e0b" />
      </linearGradient>
    </defs>
    <polygon
      points="24,3 44,24 24,45 4,24"
      fill="#080e1a"
      stroke="url(#prismMarkGrad)"
      strokeWidth="2.8"
    />
    <polygon points="24,11 35,24 24,37 13,24" fill="url(#prismMarkGrad)" opacity="0.92" />
    <line x1="6" y1="24" x2="42" y2="24" stroke="#080e1a" strokeWidth="2.2" />
  </svg>
);

export const WeaponSilhouetteSvg: React.FC<{ weapon: WeaponId; className?: string }> = ({
  weapon,
  className = 'w-16 h-5',
}) => {
  switch (weapon) {
    case 'scatter':
      return (
        <svg viewBox="0 0 80 24" className={`shrink-0 ${className}`} fill="currentColor" aria-hidden="true">
          <path d="M 4 12 L 19 9.5 L 52 9.5 L 52 6.5 L 75 6.5 L 75 11 L 56 11 L 56 14 L 38 14 L 36 16.5 L 23 16.5 L 18 22 L 12 22 L 16 15.5 L 4 16.5 Z" />
          <rect x="44" y="13.5" width="16" height="3.2" rx="1" opacity="0.7" />
        </svg>
      );
    case 'rail':
      return (
        <svg viewBox="0 0 84 24" className={`shrink-0 ${className}`} fill="currentColor" aria-hidden="true">
          <path d="M 2 13 L 17 10 L 30 10 L 30 5.5 L 48 5.5 L 48 10 L 82 10 L 82 12.5 L 50 13 L 45 16.5 L 35 16.5 L 33 22 L 27 22 L 28.5 15.5 L 17 15.5 L 6 18.5 L 2 17 Z" />
          <rect x="52" y="13" width="24" height="1.8" opacity="0.6" />
        </svg>
      );
    case 'sidearm':
      return (
        <svg viewBox="0 0 52 24" className={`shrink-0 ${className}`} fill="currentColor" aria-hidden="true">
          <path d="M 10 6 L 42 6 L 42 11.5 L 26 11.5 L 22.5 21.5 L 15 21.5 L 17.5 13 L 10 13 Z" />
        </svg>
      );
    case 'pulse':
    default:
      return (
        <svg viewBox="0 0 80 24" className={`shrink-0 ${className}`} fill="currentColor" aria-hidden="true">
          <path d="M 4 11 L 19 8.5 L 33 8.5 L 33 5 L 43 5 L 43 8.5 L 75 8.5 L 75 12 L 53 13 L 50.5 21 L 45 21 L 46.5 14 L 31 14 L 27.5 21.5 L 22 21.5 L 24 14.5 L 4 15.5 Z" />
        </svg>
      );
  }
};

export const SecondaryGadgetIconSvg: React.FC<{ gadget: SecondaryGadgetId; className?: string }> = ({
  gadget,
  className = 'w-5 h-5',
}) => {
  switch (gadget) {
    case 'breach_charge':
    case 'hard_breach_charge':
      return (
        <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <rect x="4" y="4" width="16" height="16" rx="2" />
          <path d="M8 8l8 8M16 8l-8 8" />
          <circle cx="12" cy="12" r="2.2" fill="currentColor" />
        </svg>
      );
    case 'smoke_canister':
    case 'flash_grenade':
    case 'frag_grenade':
    case 'impact_charge':
      return (
        <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <rect x="7" y="7" width="10" height="13" rx="3" />
          <path d="M10 7V4h4v3M9 12h6M9 16h6" />
        </svg>
      );
    case 'claymore':
      return (
        <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M4 14c4-3 12-3 16 0v5H4v-5z" />
          <path d="M7 11L4 5M12 10V4M17 11l3-6" strokeDasharray="2 2" />
        </svg>
      );
    case 'barbed_wire':
      return (
        <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M3 12c3-5 6 5 9 0s6 5 9 0" />
          <path d="M6 8l2 8M12 7l2 10M18 8l-2 8" />
        </svg>
      );
    case 'deploy_shield':
    default:
      return (
        <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M4 6h16v12H4z" />
          <path d="M8 9h8v3H8z" fill="currentColor" opacity="0.4" />
        </svg>
      );
  }
};

export const SightReticleSvg: React.FC<{ sight: SightId; active?: boolean }> = ({
  sight,
  active = false,
}) => {
  const frameStroke = active ? '#f8fafc' : '#94a3b8';
  const reticleAccent = active ? '#facc15' : '#38bdf8';
  switch (sight) {
    case 'iron':
      return (
        <svg viewBox="0 0 80 56" className="w-16 h-11" fill="none" aria-hidden="true">
          <line x1="22" y1="10" x2="58" y2="46" stroke={frameStroke} strokeWidth="2.4" strokeLinecap="round" />
          <line x1="58" y1="10" x2="22" y2="46" stroke={frameStroke} strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case 'reflex':
      return (
        <svg viewBox="0 0 80 56" className="w-16 h-11" fill="none" aria-hidden="true">
          <circle cx="40" cy="25" r="16" stroke={frameStroke} strokeWidth="3.2" />
          <path d="M 33 41 L 47 41 L 49 48 L 31 48 Z" fill={frameStroke} />
          <circle cx="40" cy="25" r="2.6" fill={reticleAccent} />
        </svg>
      );
    case 'holo':
      return (
        <svg viewBox="0 0 80 56" className="w-16 h-11" fill="none" aria-hidden="true">
          <circle cx="40" cy="25" r="17" stroke={frameStroke} strokeWidth="3" />
          <path d="M 31 42 L 49 42 L 51 48 L 29 48 Z" fill={frameStroke} />
          <circle cx="40" cy="25" r="8.5" stroke={reticleAccent} strokeWidth="1.5" />
          <line x1="40" y1="12" x2="40" y2="16.5" stroke={reticleAccent} strokeWidth="1.6" />
          <line x1="40" y1="33.5" x2="40" y2="38" stroke={reticleAccent} strokeWidth="1.6" />
          <line x1="27" y1="25" x2="31.5" y2="25" stroke={reticleAccent} strokeWidth="1.6" />
          <line x1="48.5" y1="25" x2="53" y2="25" stroke={reticleAccent} strokeWidth="1.6" />
          <circle cx="40" cy="25" r="1.6" fill={reticleAccent} />
        </svg>
      );
    case 'chevron':
      return (
        <svg viewBox="0 0 80 56" className="w-16 h-11" fill="none" aria-hidden="true">
          <circle cx="40" cy="25" r="16.5" stroke={frameStroke} strokeWidth="3.2" />
          <path d="M 33 41 L 47 41 L 49 48 L 31 48 Z" fill={frameStroke} />
          <polygon points="40,19 45.5,29 40,26.8 34.5,29" fill={reticleAccent} />
        </svg>
      );
    case 'optic_2x':
    default:
      return (
        <svg viewBox="0 0 80 56" className="w-16 h-11" fill="none" aria-hidden="true">
          <circle cx="40" cy="25" r="17" stroke={frameStroke} strokeWidth="3" />
          <path d="M 32 42 L 48 42 L 50 48 L 30 48 Z" fill={frameStroke} />
          <path d="M 35.5 23 L 40 18.5 L 44.5 23" stroke={reticleAccent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="40" y1="24" x2="40" y2="39" stroke={reticleAccent} strokeWidth="1.4" />
          <line x1="36.5" y1="28" x2="43.5" y2="28" stroke={reticleAccent} strokeWidth="1.3" />
          <line x1="37.5" y1="32" x2="42.5" y2="32" stroke={reticleAccent} strokeWidth="1.2" />
          <line x1="38.2" y1="36" x2="41.8" y2="36" stroke={reticleAccent} strokeWidth="1.1" />
          <text x="61" y="14" fontSize="8.5" fontWeight="700" fill={reticleAccent} fontFamily="var(--font-mono, monospace)">
            2.0x
          </text>
        </svg>
      );
  }
};

export const BarrelSilhouetteSvg: React.FC<{ barrel: BarrelId; active?: boolean }> = ({
  barrel,
  active = false,
}) => {
  const fill = active ? '#f8fafc' : '#cbd5e1';
  const accent = active ? '#facc15' : '#38bdf8';
  switch (barrel) {
    case 'standard':
      return (
        <svg viewBox="0 0 88 48" className="w-18 h-10" fill="none" aria-hidden="true">
          <line x1="26" y1="8" x2="62" y2="40" stroke={active ? '#f8fafc' : '#94a3b8'} strokeWidth="2.4" strokeLinecap="round" />
          <line x1="62" y1="8" x2="26" y2="40" stroke={active ? '#f8fafc' : '#94a3b8'} strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case 'suppressor':
      return (
        <svg viewBox="0 0 88 48" className="w-18 h-10" fill="none" aria-hidden="true">
          <rect x="8" y="19" width="12" height="10" rx="1.5" fill={accent} opacity="0.9" />
          <rect x="20" y="16" width="58" height="16" rx="2.5" fill={fill} />
          <line x1="30" y1="16" x2="30" y2="32" stroke="#0b111e" strokeWidth="1.6" />
          <line x1="64" y1="16" x2="64" y2="32" stroke="#0b111e" strokeWidth="1.6" />
        </svg>
      );
    case 'compensator':
      return (
        <svg viewBox="0 0 88 48" className="w-18 h-10" fill="none" aria-hidden="true">
          <rect x="16" y="19" width="12" height="10" rx="1.5" fill={accent} opacity="0.9" />
          <rect x="28" y="16.5" width="44" height="15" rx="2" fill={fill} />
          <rect x="35" y="20" width="12" height="3" rx="1" fill="#0b111e" />
          <rect x="35" y="25" width="12" height="3" rx="1" fill="#0b111e" />
          <rect x="52" y="20" width="12" height="3" rx="1" fill="#0b111e" />
          <rect x="52" y="25" width="12" height="3" rx="1" fill="#0b111e" />
        </svg>
      );
    case 'muzzle_brake':
    default:
      return (
        <svg viewBox="0 0 88 48" className="w-18 h-10" fill="none" aria-hidden="true">
          <rect x="18" y="19" width="12" height="10" rx="1.5" fill={accent} opacity="0.9" />
          <path d="M 30 16 L 70 14 L 70 34 L 30 32 Z" fill={fill} />
          <polygon points="40,17 47,17 44,31 37,31" fill="#0b111e" />
          <polygon points="53,16 60,16 57,32 50,32" fill="#0b111e" />
        </svg>
      );
  }
};

export const GripSilhouetteSvg: React.FC<{ grip: GripId; active?: boolean }> = ({
  grip,
  active = false,
}) => {
  const fill = active ? '#f8fafc' : '#cbd5e1';
  const accent = active ? '#facc15' : '#38bdf8';
  switch (grip) {
    case 'none':
      return (
        <svg viewBox="0 0 80 48" className="w-16 h-10" fill="none" aria-hidden="true">
          <line x1="22" y1="8" x2="58" y2="40" stroke={active ? '#f8fafc' : '#94a3b8'} strokeWidth="2.4" strokeLinecap="round" />
          <line x1="58" y1="8" x2="22" y2="40" stroke={active ? '#f8fafc' : '#94a3b8'} strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case 'vertical':
      return (
        <svg viewBox="0 0 80 48" className="w-16 h-10" fill="none" aria-hidden="true">
          <rect x="18" y="9" width="44" height="6" rx="1.5" fill={accent} opacity="0.9" />
          <rect x="33" y="15" width="14" height="27" rx="2.5" fill={fill} />
          <line x1="35" y1="21" x2="45" y2="21" stroke="#0b111e" strokeWidth="1.4" />
          <line x1="35" y1="27" x2="45" y2="27" stroke="#0b111e" strokeWidth="1.4" />
          <line x1="35" y1="33" x2="45" y2="33" stroke="#0b111e" strokeWidth="1.4" />
        </svg>
      );
    case 'angled':
    default:
      return (
        <svg viewBox="0 0 80 48" className="w-16 h-10" fill="none" aria-hidden="true">
          <rect x="12" y="10" width="56" height="6" rx="1.5" fill={accent} opacity="0.9" />
          <path d="M 18 16 L 62 16 L 54 27 L 36 27 L 26 39 L 17 36 L 24 23 Z" fill={fill} />
        </svg>
      );
  }
};

export const TeamSideIconSvg: React.FC<{
  side: 'attack' | 'defense';
  className?: string;
}> = ({ side, className = 'w-4 h-4' }) =>
  side === 'attack' ? (
    <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
      <path d="M5 19L19 5M14 5h5v5M5 5l14 14M5 10V5h5" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="currentColor" aria-hidden="true">
      <path d="M6 4h3v3h2V4h2v3h2V4h3v6l-2 2v8H8v-8l-2-2V4z" />
    </svg>
  );

export const SettingsGearSvg: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

export const SquadIconSvg: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="3.5" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a3.5 3.5 0 0 1 0 6.75" />
  </svg>
);

export const BellIconSvg: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
  </svg>
);

export const StatRingSvg: React.FC<{
  label: string;
  value: number;
  maxValue: number;
  delta?: number;
  suffix?: string;
  size?: number;
}> = ({ label, value, maxValue, delta = 0, suffix = '', size = 76 }) => {
  const strokeWidth = 5.5;
  const r = (size - strokeWidth) / 2 - 2;
  const circumference = 2 * Math.PI * r;
  const baseVal = Math.max(0, value - delta);
  const clampedValue = Math.max(0, Math.min(maxValue, value));
  const clampedBase = Math.max(0, Math.min(maxValue, baseVal));
  const valueFrac = clampedValue / Math.max(1, maxValue);
  const baseFrac = clampedBase / Math.max(1, maxValue);

  const mainFrac = delta > 0 ? baseFrac : valueFrac;
  const mainDash = `${circumference * mainFrac} ${circumference}`;
  const deltaStart = Math.min(baseFrac, valueFrac);
  const deltaSpan = Math.abs(valueFrac - baseFrac);
  const deltaColor = delta > 0 ? '#38bdf8' : '#facc15';

  return (
    <div className="flex flex-col items-center gap-1 select-none">
      <span className="text-[10px] font-mono-num uppercase tracking-wider text-slate-400">
        {label}
      </span>
      <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="rgba(8, 13, 24, 0.72)"
            stroke="#1e293b"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="#e2e8f0"
            strokeWidth={strokeWidth}
            strokeDasharray={mainDash}
            strokeLinecap="butt"
            className="transition-all duration-200"
          />
          {delta !== 0 && deltaSpan > 0.002 && (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={deltaColor}
              strokeWidth={strokeWidth + 0.5}
              strokeDasharray={`${circumference * deltaSpan} ${circumference}`}
              strokeDashoffset={-circumference * deltaStart}
              className="transition-all duration-200"
            />
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          <span className="text-base xl:text-lg font-display font-extrabold text-slate-100 tabular-nums">
            {value}
            {suffix && <span className="text-[10px] text-sky-300 font-mono-num">{suffix}</span>}
          </span>
          {delta !== 0 && (
            <span
              className={`text-[9px] font-mono-num font-bold mt-0.5 ${
                delta > 0 ? 'text-sky-300' : 'text-amber-300'
              }`}
            >
              {delta > 0 ? `+${delta}` : delta}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
