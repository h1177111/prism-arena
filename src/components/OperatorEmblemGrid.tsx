import React from 'react';
import {
  OPERATORS,
  type OperatorId,
  type OperatorSpec,
} from '../shared/operators.ts';
import {
  WEAPONS,
  type SecondaryGadgetId,
  type TeamId,
  type WeaponId,
} from '../shared/types.ts';
import { OperatorEmblem } from './OperatorEmblem.tsx';
import {
  OPERATOR_UI_META,
  SECONDARY_GADGET_META,
} from './tacticalUiData.ts';
import {
  SecondaryGadgetIconSvg,
  WeaponSilhouetteSvg,
} from './TacticalIcons.tsx';

interface OperatorEmblemGridProps {
  operators: readonly OperatorSpec[];
  selectedOperatorId: OperatorId;
  onSelectOperator: (id: OperatorId) => void;
  teamAccent?: TeamId;
  bannedIds?: ReadonlySet<OperatorId>;
  takenIds?: ReadonlySet<OperatorId>;
  featuredOperatorId?: OperatorId;
  voteCounts?: Record<string, number>;
  dataAttrName?: 'operator' | 'ban-operator';
  showFlexBadge?: boolean;
}

export const OperatorEmblemGrid: React.FC<OperatorEmblemGridProps> = ({
  operators,
  selectedOperatorId,
  onSelectOperator,
  teamAccent = 'cobalt',
  bannedIds,
  takenIds,
  featuredOperatorId,
  voteCounts,
  dataAttrName = 'operator',
  showFlexBadge = false,
}) => {
  const activeBorder =
    teamAccent === 'crimson'
      ? 'border-amber-400 bg-[#1a1810]/95 shadow-[0_0_14px_rgba(250,204,21,0.35)]'
      : 'border-sky-400 bg-[#0f1d30]/95 shadow-[0_0_14px_rgba(56,189,248,0.35)]';

  return (
    <div className="grid grid-cols-5 gap-1.5 xl:gap-2 w-fit">
      {operators.map((op) => {
        const selected = op.id === selectedOperatorId;
        const banned = Boolean(bannedIds?.has(op.id));
        const taken = Boolean(takenIds?.has(op.id)) && !selected;
        const isFeatured = featuredOperatorId === op.id;
        const votes = voteCounts?.[op.id];
        const dataProps =
          dataAttrName === 'ban-operator'
            ? { 'data-ban-operator': op.id }
            : { 'data-operator': op.id };

        return (
          <button
            key={op.id}
            type="button"
            disabled={banned}
            {...dataProps}
            onClick={() => onSelectOperator(op.id)}
            title={`${op.codename} — ${op.specialty}`}
            className={`group relative w-[62px] h-[62px] sm:w-[66px] sm:h-[66px] xl:w-[74px] xl:h-[74px] flex items-center justify-center border transition-all duration-150 overflow-hidden ${
              banned
                ? 'border-slate-800 bg-[#080c15]/80 opacity-45 cursor-not-allowed'
                : selected
                  ? `${activeBorder} border-2 cursor-pointer z-10`
                  : taken
                    ? 'border-slate-700/80 bg-[#0b1220]/75 opacity-65 hover:opacity-95 hover:border-slate-500 cursor-pointer'
                    : 'border-slate-700/75 bg-[#0b1220]/88 hover:border-amber-400/80 hover:bg-[#131d31] cursor-pointer'
            }`}
          >
            <OperatorEmblem
              operatorId={op.id}
              size={50}
              eliminated={banned}
              className="transition-transform duration-150 group-hover:scale-105"
            />

            {/* Crisp diagonal ban slash overlay */}
            {banned && (
              <svg
                viewBox="0 0 64 64"
                className="absolute inset-0 w-full h-full pointer-events-none"
                aria-hidden="true"
              >
                <line
                  x1="10"
                  y1="54"
                  x2="54"
                  y2="10"
                  stroke="#ef4444"
                  strokeWidth="3.5"
                />
              </svg>
            )}

            {/* Teammate taken corner indicator */}
            {taken && !banned && (
              <span
                className={`absolute top-1 left-1 w-2 h-2 rounded-full ${
                  teamAccent === 'crimson' ? 'bg-amber-400' : 'bg-sky-400'
                }`}
                title="Picked by teammate"
              />
            )}

            {/* Dual-side Flex operator indicator */}
            {showFlexBadge && op.role === 'flex' && !banned && (
              <span
                className={`absolute top-0.5 ${
                  taken ? 'left-3.5' : 'left-0.5'
                } px-1 bg-[#070d1a]/92 border border-slate-600/80 text-[7px] font-mono-num font-bold uppercase tracking-wider text-amber-200 leading-tight pointer-events-none`}
                title="Flex Operator — Available on Attack & Defense"
              >
                FLX
              </span>
            )}

            {/* Featured on menu indicator */}
            {isFeatured && !banned && (
              <span
                className="absolute top-1 right-1 w-2 h-2 rotate-45 bg-amber-400 shadow-[0_0_6px_rgba(250,204,21,0.9)]"
                title="Featured on Main Menu"
              />
            )}

            {/* Ban vote count badge */}
            {typeof votes === 'number' && votes > 0 && (
              <span className="absolute top-0.5 right-0.5 px-1 py-0.2 bg-amber-400 text-slate-950 text-[9px] font-mono-num font-extrabold leading-tight">
                {votes}
              </span>
            )}

            {/* Tiny centered name tag visible on hover or select */}
            <span
              className={`absolute inset-x-0 bottom-0 py-0.5 bg-[#050912]/92 text-[9px] font-display font-bold uppercase tracking-wider text-center leading-none transition-opacity duration-100 pointer-events-none ${
                selected
                  ? 'opacity-100 text-amber-300'
                  : 'opacity-0 group-hover:opacity-100 text-slate-100'
              }`}
            >
              {op.codename}
            </span>
          </button>
        );
      })}
    </div>
  );
};

const PipMeterRow: React.FC<{ label: string; value: 1 | 2 | 3; accentClass: string }> = ({
  label,
  value,
  accentClass,
}) => (
  <div className="flex flex-col items-end gap-1">
    <span className="text-[9px] font-mono-num uppercase tracking-[0.14em] text-slate-400 leading-none">
      {label}
    </span>
    <div className="flex items-center gap-1.5">
      {([1, 2, 3] as const).map((pip) => (
        <span
          key={pip}
          className={`w-2.5 h-2.5 rounded-full border ${
            pip <= value
              ? `${accentClass} border-transparent`
              : 'border-slate-500/80 bg-transparent'
          }`}
        />
      ))}
    </div>
  </div>
);

interface OperatorTacticalInfoPanelProps {
  operatorId: OperatorId;
  activePrimaryWeapon?: WeaponId;
  activeSecondaryGadget?: SecondaryGadgetId;
  teamAccent?: TeamId;
  testId?: string;
  footer?: React.ReactNode;
}

export const OperatorTacticalInfoPanel: React.FC<OperatorTacticalInfoPanelProps> = ({
  operatorId,
  activePrimaryWeapon,
  activeSecondaryGadget,
  teamAccent = 'cobalt',
  testId,
  footer,
}) => {
  const op = OPERATORS[operatorId];
  const meta = OPERATOR_UI_META[operatorId];
  const primaryId = activePrimaryWeapon ?? op.defaultWeapon;
  const primaryWeapon = WEAPONS[primaryId];
  const sidearmWeapon = WEAPONS.sidearm;
  const secGadgetId: SecondaryGadgetId =
    activeSecondaryGadget ?? (op.role === 'defender' ? 'impact_charge' : 'breach_charge');
  const secGadget = SECONDARY_GADGET_META[secGadgetId];

  const accentBorder =
    teamAccent === 'crimson' ? 'border-l-amber-400' : 'border-l-sky-400';

  return (
    <div
      data-testid={testId}
      className="w-full max-w-[490px] space-y-2.5 pointer-events-auto"
    >
      {/* Large Emblem + Bold Name + Squad/Role */}
      <div className="flex items-center gap-3.5">
        <div className="p-1 bg-[#080d18]/85 border border-slate-700/80">
          <OperatorEmblem operatorId={op.id} size={54} />
        </div>
        <div className="min-w-0">
          <h2 className="text-2xl sm:text-3xl font-display font-extrabold uppercase tracking-wide text-white leading-none hud-text-shadow truncate">
            {op.codename}
          </h2>
          <div className="flex items-center gap-2 mt-1 text-[11px] font-mono-num uppercase tracking-[0.14em]">
            <span className="text-amber-300 font-bold">{meta.squad}</span>
            <span className="text-slate-600">·</span>
            <span className="text-sky-300 truncate">{op.specialty}</span>
          </div>
        </div>
      </div>

      {/* Sleek Translucent Tactical Info Panel */}
      <div
        className={`bg-[#070c17]/82 border border-slate-700/65 border-l-2 ${accentBorder} p-3.5 space-y-3 shadow-[0_14px_34px_rgba(2,6,14,0.72)]`}
      >
        <div className="grid grid-cols-12 gap-3 items-start">
          {/* Left: Unique Gadget Icon & Short Description */}
          <div className="col-span-8 space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 flex items-center justify-center bg-sky-500/15 border border-sky-400/40 text-sky-300 text-[11px] font-mono-num font-bold shrink-0">
                X
              </span>
              <span className="text-xs sm:text-sm font-display font-extrabold uppercase tracking-wider text-slate-100 truncate">
                {op.gadgetName}
              </span>
              <span className="text-[10px] font-mono-num text-amber-300 shrink-0">
                ×{op.maxCharges}
              </span>
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed line-clamp-3">
              {op.gadgetSummary}
            </p>
          </div>

          {/* Right: 3-pip DIFFICULTY / SPEED / ARMOR dots */}
          <div className="col-span-4 flex flex-col items-end gap-2 border-l border-slate-800/80 pl-2.5">
            <PipMeterRow label="DIFFICULTY" value={meta.difficulty} accentClass="bg-slate-100" />
            <PipMeterRow label="SPEED" value={op.speedRating} accentClass="bg-sky-400" />
            <PipMeterRow label="ARMOR" value={op.armorRating} accentClass="bg-amber-400" />
          </div>
        </div>

        {/* Bottom Mini-Strip: Primary / Secondary / Gadget Weapon Silhouettes */}
        <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-slate-800/90">
          <div className="bg-[#0a101e]/90 border border-slate-800/90 px-2 py-1.5 flex flex-col justify-between gap-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[8px] font-mono-num uppercase tracking-wider text-slate-400">
                PRIMARY
              </span>
              <WeaponSilhouetteSvg weapon={primaryId} className="w-11 h-3.5 text-slate-200" />
            </div>
            <span className="text-[10px] font-display font-bold uppercase text-slate-100 truncate">
              {primaryWeapon.name}
            </span>
          </div>

          <div className="bg-[#0a101e]/90 border border-slate-800/90 px-2 py-1.5 flex flex-col justify-between gap-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[8px] font-mono-num uppercase tracking-wider text-slate-400">
                SECONDARY
              </span>
              <WeaponSilhouetteSvg weapon="sidearm" className="w-8 h-3.5 text-amber-200" />
            </div>
            <span className="text-[10px] font-display font-bold uppercase text-slate-100 truncate">
              {sidearmWeapon.name}
            </span>
          </div>

          <div className="bg-[#0a101e]/90 border border-slate-800/90 px-2 py-1.5 flex flex-col justify-between gap-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[8px] font-mono-num uppercase tracking-wider text-slate-400">
                GADGET
              </span>
              <SecondaryGadgetIconSvg gadget={secGadgetId} className="w-3.5 h-3.5 text-sky-300" />
            </div>
            <span className="text-[10px] font-display font-bold uppercase text-slate-100 truncate">
              {secGadget.shortLabel}
            </span>
          </div>
        </div>

        {footer && <div className="pt-1">{footer}</div>}
      </div>
    </div>
  );
};
