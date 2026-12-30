import React from 'react';
import type { OperatorId } from '../shared/operators.ts';
import { OPERATOR_EMBLEM_META } from '../shared/hudHelpers.ts';

interface OperatorEmblemProps {
  operatorId: OperatorId;
  size?: number;
  eliminated?: boolean;
  unknown?: boolean;
  className?: string;
}

function renderBadgeFrame(
  shape: 'hex' | 'shield' | 'diamond' | 'octagon' | 'chevron',
  stroke: string,
  fill: string
): React.ReactNode {
  switch (shape) {
    case 'hex':
      return (
        <polygon
          points="32,4 56,18 56,46 32,60 8,46 8,18"
          fill={fill}
          stroke={stroke}
          strokeWidth="3"
        />
      );
    case 'shield':
      return (
        <path
          d="M 10 10 L 54 10 L 54 34 C 54 47 43 55 32 60 C 21 55 10 47 10 34 Z"
          fill={fill}
          stroke={stroke}
          strokeWidth="3"
        />
      );
    case 'diamond':
      return (
        <polygon
          points="32,4 60,32 32,60 4,32"
          fill={fill}
          stroke={stroke}
          strokeWidth="3"
        />
      );
    case 'octagon':
      return (
        <polygon
          points="20,5 44,5 59,20 59,44 44,59 20,59 5,44 5,20"
          fill={fill}
          stroke={stroke}
          strokeWidth="3"
        />
      );
    case 'chevron':
      return (
        <polygon
          points="32,5 56,16 52,48 32,59 12,48 8,16"
          fill={fill}
          stroke={stroke}
          strokeWidth="3"
        />
      );
  }
}

function renderOperatorGlyph(
  operatorId: OperatorId,
  primary: string,
  secondary: string
): React.ReactNode {
  switch (operatorId) {
    case 'cinder':
      return (
        <g>
          <path d="M 32 14 C 39 23 44 29 44 37 C 44 44 39 49 32 49 C 25 49 20 44 20 37 C 20 30 25 24 29 20 C 29 25 31 27 33 27 C 34 23 34 18 32 14 Z" fill={primary} />
          <path d="M 32 29 C 35 33 37 36 37 40 C 37 43 35 45 32 45 C 29 45 27 43 27 40 C 27 36 29 33 32 29 Z" fill={secondary} />
          <line x1="16" y1="32" x2="23" y2="32" stroke={secondary} strokeWidth="2.5" strokeLinecap="round" />
          <line x1="41" y1="32" x2="48" y2="32" stroke={secondary} strokeWidth="2.5" strokeLinecap="round" />
        </g>
      );
    case 'torrent':
      return (
        <g>
          <polygon points="32,13 44,29 37,29 37,49 27,49 27,29 20,29" fill={primary} />
          <path d="M 18 42 Q 25 37 32 42 T 46 42" fill="none" stroke={secondary} strokeWidth="2.8" strokeLinecap="round" />
          <path d="M 22 48 Q 27 44 32 48 T 42 48" fill="none" stroke={secondary} strokeWidth="2.2" strokeLinecap="round" />
        </g>
      );
    case 'bulwark':
      return (
        <g>
          <rect x="20" y="16" width="24" height="33" rx="3" fill={primary} stroke={secondary} strokeWidth="2.2" />
          <rect x="25" y="21" width="14" height="5" rx="1" fill="#090f1d" stroke={secondary} strokeWidth="1.5" />
          <line x1="32" y1="29" x2="32" y2="45" stroke={secondary} strokeWidth="2.6" strokeLinecap="round" />
          <line x1="24" y1="37" x2="40" y2="37" stroke={secondary} strokeWidth="2.6" strokeLinecap="round" />
        </g>
      );
    case 'visor':
      return (
        <g>
          <path d="M 16 26 L 32 18 L 48 26 L 44 38 L 32 44 L 20 38 Z" fill={primary} />
          <polygon points="21,29 43,29 39,35 25,35" fill="#090f1d" />
          <line x1="24" y1="32" x2="40" y2="32" stroke={secondary} strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="32" cy="32" r="2.2" fill={secondary} />
        </g>
      );
    case 'tether':
      return (
        <g>
          <circle cx="32" cy="32" r="14" fill="none" stroke={primary} strokeWidth="2.6" strokeDasharray="6 4" />
          <circle cx="32" cy="32" r="6" fill={primary} />
          <path d="M 32 15 L 32 23 M 32 41 L 32 49 M 15 32 L 23 32 M 41 32 L 49 32" stroke={secondary} strokeWidth="2.8" strokeLinecap="round" />
        </g>
      );
    case 'veil':
      return (
        <g>
          <polygon points="32,16 45,32 32,48 19,32" fill="none" stroke={primary} strokeWidth="2.8" />
          <circle cx="26" cy="35" r="7" fill={primary} opacity="0.85" />
          <circle cx="36" cy="33" r="8" fill={secondary} opacity="0.9" />
          <circle cx="31" cy="26" r="6" fill={primary} opacity="0.75" />
        </g>
      );
    case 'sonar':
      return (
        <g>
          <circle cx="32" cy="32" r="16" fill="none" stroke={primary} strokeWidth="2" opacity="0.55" />
          <circle cx="32" cy="32" r="10" fill="none" stroke={primary} strokeWidth="2.4" />
          <path d="M 32 32 L 44 21" stroke={secondary} strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="32" cy="32" r="3.5" fill={secondary} />
          <circle cx="42" cy="23" r="2.5" fill={primary} />
        </g>
      );
    case 'wraith':
      return (
        <g>
          <path d="M 22 47 L 22 26 C 22 19 26 15 32 15 C 38 15 42 19 42 26 L 42 47 L 36 42 L 32 47 L 28 42 Z" fill={primary} />
          <line x1="16" y1="26" x2="29" y2="26" stroke={secondary} strokeWidth="2.4" />
          <line x1="35" y1="33" x2="48" y2="33" stroke={secondary} strokeWidth="2.4" />
          <circle cx="28" cy="25" r="2" fill="#090f1d" />
          <circle cx="36" cy="25" r="2" fill="#090f1d" />
        </g>
      );
    case 'quell':
      return (
        <g>
          <circle cx="32" cy="32" r="15" fill="none" stroke={primary} strokeWidth="2.8" />
          <polygon points="35,16 23,33 31,33 28,48 41,30 33,30" fill={secondary} />
          <line x1="18" y1="18" x2="24" y2="24" stroke={primary} strokeWidth="2.5" strokeLinecap="round" />
          <line x1="40" y1="40" x2="46" y2="46" stroke={primary} strokeWidth="2.5" strokeLinecap="round" />
        </g>
      );
    case 'glint':
      return (
        <g>
          <path d="M 17 44 Q 28 20 46 20" fill="none" stroke={primary} strokeWidth="3.2" strokeLinecap="round" />
          <polygon points="46,15 51,21 44,25" fill={secondary} />
          <path d="M 18 44 L 24 38 M 16 38 L 24 46" stroke={secondary} strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="44" cy="21" r="4" fill={primary} />
        </g>
      );
    case 'plate':
      return (
        <g>
          <path d="M 19 21 L 27 17 L 32 22 L 37 17 L 45 21 L 43 45 L 32 50 L 21 45 Z" fill={primary} />
          <path d="M 24 27 L 40 27 L 39 34 L 25 34 Z" fill={secondary} />
          <path d="M 25 37 L 39 37 L 38 43 L 32 46 L 26 43 Z" fill="#090f1d" stroke={secondary} strokeWidth="1.6" />
        </g>
      );
    case 'mender':
      return (
        <g>
          <rect x="27" y="16" width="10" height="32" rx="2" fill={primary} />
          <rect x="16" y="27" width="32" height="10" rx="2" fill={primary} />
          <circle cx="32" cy="32" r="4.5" fill={secondary} />
        </g>
      );
    case 'static':
      return (
        <g>
          <line x1="32" y1="18" x2="32" y2="48" stroke={secondary} strokeWidth="3.2" strokeLinecap="round" />
          <circle cx="32" cy="18" r="3.5" fill={primary} />
          <path d="M 22 25 A 12 12 0 0 0 22 39 M 42 25 A 12 12 0 0 1 42 39" fill="none" stroke={primary} strokeWidth="2.6" strokeLinecap="round" />
          <line x1="18" y1="45" x2="46" y2="21" stroke={secondary} strokeWidth="2.6" strokeLinecap="round" />
        </g>
      );
    case 'arc':
      return (
        <g>
          <rect x="19" y="34" width="7" height="13" rx="1.5" fill={primary} />
          <rect x="38" y="34" width="7" height="13" rx="1.5" fill={primary} />
          <polyline points="22,33 27,22 32,29 37,19 42,33" fill="none" stroke={secondary} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );
    case 'siphon':
      return (
        <g>
          <path d="M 20 44 A 12 12 0 0 1 44 44 Z" fill={primary} />
          <line x1="32" y1="32" x2="32" y2="18" stroke={secondary} strokeWidth="3" strokeLinecap="round" />
          <path d="M 16 20 Q 32 10 48 20" fill="none" stroke={secondary} strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="32" cy="24" r="3" fill={primary} />
        </g>
      );
    case 'rampart':
      return (
        <g>
          <path d="M 16 46 L 16 24 L 24 24 L 24 29 L 29 29 L 29 24 L 35 24 L 35 29 L 40 29 L 40 24 L 48 24 L 48 46 Z" fill={primary} />
          <line x1="20" y1="36" x2="44" y2="36" stroke={secondary} strokeWidth="2.5" />
          <line x1="26" y1="36" x2="26" y2="46" stroke="#090f1d" strokeWidth="2.2" />
          <line x1="38" y1="36" x2="38" y2="46" stroke="#090f1d" strokeWidth="2.2" />
        </g>
      );
    case 'volt':
      return (
        <g>
          <path d="M 17 22 L 26 30 L 17 44 L 24 44 L 31 32 L 24 22 Z" fill={primary} />
          <path d="M 47 22 L 38 30 L 47 44 L 40 44 L 33 32 L 40 22 Z" fill={primary} />
          <polygon points="34,15 27,31 33,31 30,48 39,28 33,28" fill={secondary} />
        </g>
      );
    case 'prism':
      return (
        <g>
          <path d="M 13 32 Q 32 16 51 32 Q 32 48 13 32 Z" fill="none" stroke={primary} strokeWidth="3" />
          <circle cx="32" cy="32" r="8" fill={primary} />
          <circle cx="32" cy="32" r="3.5" fill="#090f1d" />
          <circle cx="34.5" cy="29.5" r="1.6" fill={secondary} />
        </g>
      );
    case 'snare':
      return (
        <g>
          <rect x="16" y="16" width="6" height="32" rx="1.5" fill={secondary} />
          <rect x="42" y="16" width="6" height="32" rx="1.5" fill={secondary} />
          <line x1="22" y1="23" x2="42" y2="23" stroke={primary} strokeWidth="3" />
          <line x1="22" y1="32" x2="42" y2="32" stroke={primary} strokeWidth="3" />
          <line x1="22" y1="41" x2="42" y2="41" stroke={primary} strokeWidth="3" />
        </g>
      );
    case 'aegis':
      return (
        <g>
          <line x1="32" y1="14" x2="32" y2="50" stroke={primary} strokeWidth="3" strokeLinecap="round" />
          <line x1="16" y1="23" x2="48" y2="41" stroke={primary} strokeWidth="3" strokeLinecap="round" />
          <line x1="48" y1="23" x2="16" y2="41" stroke={primary} strokeWidth="3" strokeLinecap="round" />
          <polygon points="32,24 39,28 39,36 32,40 25,36 25,28" fill={secondary} />
        </g>
      );
  }
}

export const OperatorEmblem: React.FC<OperatorEmblemProps> = React.memo(function OperatorEmblem({
  operatorId,
  size = 28,
  eliminated = false,
  unknown = false,
  className = '',
}) {
  const meta = OPERATOR_EMBLEM_META[operatorId];

  if (unknown) {
    return (
      <svg
        viewBox="0 0 64 64"
        width={size}
        height={size}
        className={`shrink-0 ${className}`}
        aria-label="Unidentified Operator"
      >
        <polygon
          points="20,5 44,5 59,20 59,44 44,59 20,59 5,44 5,20"
          fill="#0d1424"
          stroke="#475569"
          strokeWidth="3"
        />
        <text
          x="32"
          y="42"
          textAnchor="middle"
          fontSize="30"
          fontWeight="800"
          fill="#94a3b8"
          fontFamily="var(--font-display, sans-serif)"
        >
          ?
        </text>
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={`shrink-0 ${eliminated ? 'grayscale opacity-55' : ''} ${className}`}
      aria-label={`${operatorId} emblem`}
    >
      {renderBadgeFrame(meta.badgeShape, meta.primary, '#0a101d')}
      {renderOperatorGlyph(operatorId, meta.primary, meta.secondary)}
      {eliminated && (
        <g stroke="#ef4444" strokeWidth="4.5" strokeLinecap="round">
          <line x1="12" y1="12" x2="52" y2="52" />
          <line x1="52" y1="12" x2="12" y2="52" />
        </g>
      )}
    </svg>
  );
});
