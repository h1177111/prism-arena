import React, { useMemo, useState } from 'react';
import {
  BARREL_SPECS,
  GRIP_SPECS,
  SIGHT_SPECS,
  type BarrelId,
  type GripId,
  type SightId,
  type WeaponAttachments,
} from '../shared/gunplay.ts';
import {
  WEAPONS,
  type SecondaryGadgetId,
  type TeamId,
  type WeaponId,
} from '../shared/types.ts';
import {
  SECONDARY_GADGET_META,
  computeWeaponDisplayStats,
} from './tacticalUiData.ts';
import {
  BarrelSilhouetteSvg,
  GripSilhouetteSvg,
  SecondaryGadgetIconSvg,
  SightReticleSvg,
  StatRingSvg,
} from './TacticalIcons.tsx';
import { WeaponPreview3D } from './WeaponPreview3D.tsx';

type AttachmentCategory = 'sight' | 'barrel' | 'grip';

type FocusedAttachment =
  | { category: 'sight'; id: SightId }
  | { category: 'barrel'; id: BarrelId }
  | { category: 'grip'; id: GripId };

const SIGHT_ORDER: SightId[] = ['iron', 'reflex', 'holo', 'chevron', 'optic_2x'];
const BARREL_ORDER: BarrelId[] = ['standard', 'suppressor', 'compensator', 'muzzle_brake'];
const GRIP_ORDER: GripId[] = ['none', 'vertical', 'angled'];

interface VisualLoadoutCustomizerProps {
  weaponId: WeaponId;
  primaryOptions: readonly WeaponId[];
  attachments: WeaponAttachments;
  secondaryGadget?: SecondaryGadgetId;
  secondaryOptions?: readonly SecondaryGadgetId[];
  teamAccent?: TeamId;
  onChangeWeapon: (weaponId: WeaponId) => void;
  onChangeAttachments: (patch: Partial<WeaponAttachments>) => void;
  onChangeSecondaryGadget?: (gadget: SecondaryGadgetId) => void;
  onBack?: () => void;
  backLabel?: string;
}

const RadioDot: React.FC<{ active: boolean; accent: 'blue' | 'yellow' }> = ({
  active,
  accent,
}) => (
  <span
    className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
      active
        ? accent === 'yellow'
          ? 'border-amber-400'
          : 'border-sky-400'
        : 'border-slate-500'
    }`}
  >
    {active && (
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          accent === 'yellow' ? 'bg-amber-400' : 'bg-sky-400'
        }`}
      />
    )}
  </span>
);

export const VisualLoadoutCustomizer: React.FC<VisualLoadoutCustomizerProps> = ({
  weaponId,
  primaryOptions,
  attachments,
  secondaryGadget,
  secondaryOptions,
  teamAccent = 'cobalt',
  onChangeWeapon,
  onChangeAttachments,
  onChangeSecondaryGadget,
  onBack,
  backLabel = 'OPERATORS',
}) => {
  const [focused, setFocused] = useState<FocusedAttachment>({
    category: 'sight',
    id: attachments.sight,
  });
  const [hovered, setHovered] = useState<FocusedAttachment | null>(null);
  const [fullscreenPreview, setFullscreenPreview] = useState(false);

  const activeInspect = hovered ?? focused;
  const accentMode: 'blue' | 'yellow' = teamAccent === 'crimson' ? 'yellow' : 'blue';

  const previewAttachments = useMemo<WeaponAttachments>(() => {
    if (!hovered) return attachments;
    if (hovered.category === 'sight') return { ...attachments, sight: hovered.id };
    if (hovered.category === 'barrel') return { ...attachments, barrel: hovered.id };
    return { ...attachments, grip: hovered.id };
  }, [attachments, hovered]);

  const baseStats = useMemo(
    () => computeWeaponDisplayStats(weaponId, attachments),
    [weaponId, attachments]
  );
  const previewStats = useMemo(
    () => computeWeaponDisplayStats(weaponId, previewAttachments),
    [weaponId, previewAttachments]
  );

  const inspectInfo = useMemo(() => {
    if (activeInspect.category === 'sight') {
      const s = SIGHT_SPECS[activeInspect.id];
      return {
        title: s.label,
        category: 'SIGHTS',
        description: s.description,
        isEquipped: attachments.sight === activeInspect.id,
      };
    }
    if (activeInspect.category === 'barrel') {
      const b = BARREL_SPECS[activeInspect.id];
      return {
        title: b.label,
        category: 'BARRELS',
        description: b.description,
        isEquipped: attachments.barrel === activeInspect.id,
      };
    }
    const g = GRIP_SPECS[activeInspect.id];
    return {
      title: g.label,
      category: 'GRIPS',
      description: g.description,
      isEquipped: attachments.grip === activeInspect.id,
    };
  }, [activeInspect, attachments]);

  const handleEquipFocused = () => {
    if (activeInspect.category === 'sight') {
      onChangeAttachments({ sight: activeInspect.id });
    } else if (activeInspect.category === 'barrel') {
      onChangeAttachments({ barrel: activeInspect.id });
    } else {
      onChangeAttachments({ grip: activeInspect.id });
    }
  };

  const cardEquippedStyle =
    accentMode === 'yellow'
      ? 'border-amber-400 bg-gradient-to-br from-[#231f12] via-[#131926] to-[#0b111e] shadow-[0_0_16px_rgba(250,204,21,0.28)]'
      : 'border-sky-400 bg-gradient-to-br from-[#10243a] via-[#11192a] to-[#0b111e] shadow-[0_0_16px_rgba(56,189,248,0.28)]';

  const cardIdleStyle =
    'border-slate-700/75 bg-[#0a101d]/88 hover:border-slate-400/80 hover:bg-[#111a2d]/95';

  const weaponSpec = WEAPONS[weaponId];

  return (
    <div
      data-testid="visual-loadout-customizer"
      className="w-full h-full flex flex-col gap-2.5 overflow-hidden select-none"
    >
      {/* Top Weapon & Secondary Gadget Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-800/80 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="px-2.5 py-1 text-[11px] font-mono-num font-bold uppercase tracking-wider border border-slate-600 bg-[#0b1220] text-slate-200 hover:border-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
            >
              ← {backLabel}
            </button>
          )}
          <h2 className="text-xl xl:text-2xl font-display font-extrabold uppercase tracking-wide text-white leading-none">
            {weaponSpec.name}
          </h2>
          <div className="flex items-center gap-1">
            {primaryOptions.map((wid) => {
              const active = wid === weaponId;
              return (
                <button
                  key={wid}
                  type="button"
                  onClick={() => onChangeWeapon(wid)}
                  className={`px-2.5 py-1 text-[10px] font-mono-num font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                    active
                      ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                      : 'border-slate-700 bg-[#0b111e] text-slate-400 hover:text-slate-200 hover:border-slate-500'
                  }`}
                >
                  {WEAPONS[wid].name}
                </button>
              );
            })}
          </div>
        </div>

        {secondaryOptions && secondaryOptions.length > 0 && onChangeSecondaryGadget && (
          <div className="flex items-center gap-1.5">
            <span className="text-[9px] font-mono-num uppercase tracking-wider text-slate-400 hidden sm:inline">
              GADGET
            </span>
            {secondaryOptions.map((sg) => {
              const active = secondaryGadget === sg;
              return (
                <button
                  key={sg}
                  type="button"
                  onClick={() => onChangeSecondaryGadget(sg)}
                  title={SECONDARY_GADGET_META[sg].label}
                  className={`px-2 py-1 flex items-center gap-1 text-[10px] font-mono-num uppercase border transition-colors cursor-pointer ${
                    active
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-slate-700/80 bg-[#0b111e] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <SecondaryGadgetIconSvg gadget={sg} className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">{SECONDARY_GADGET_META[sg].shortLabel}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Split: Left Visual SVG Attachment Cards | Right 3D Weapon + 4 Stat Rings */}
      <div className="flex-1 min-h-0 grid grid-cols-12 gap-4 xl:gap-6 items-stretch overflow-hidden">
        {/* LEFT HALF: Categorized Visual SVG Attachment Selector Cards */}
        <div className="col-span-6 flex flex-col justify-between gap-2.5 min-h-0 pr-1">
          {/* SIGHTS (5 cards: 3 top + 2 bottom) */}
          <section className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono-num font-bold uppercase tracking-[0.16em] text-slate-400">
                SIGHTS
              </span>
              <span className="text-[10px] font-mono-num text-sky-300 uppercase">
                {SIGHT_SPECS[attachments.sight].label}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 xl:gap-2">
              {SIGHT_ORDER.map((sid) => {
                const equipped = attachments.sight === sid;
                return (
                  <button
                    key={sid}
                    type="button"
                    data-attachment-sight={sid}
                    onMouseEnter={() => setHovered({ category: 'sight', id: sid })}
                    onMouseLeave={() => setHovered(null)}
                    onClick={() => {
                      setFocused({ category: 'sight', id: sid });
                      onChangeAttachments({ sight: sid });
                    }}
                    title={SIGHT_SPECS[sid].label}
                    className={`relative h-[64px] xl:h-[76px] border flex items-center justify-center transition-all cursor-pointer ${
                      equipped ? cardEquippedStyle : cardIdleStyle
                    }`}
                  >
                    <SightReticleSvg sight={sid} active={equipped} />
                    <span className="absolute bottom-1.5 left-2">
                      <RadioDot active={equipped} accent={accentMode} />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* BARRELS (4 cards) */}
          <section className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono-num font-bold uppercase tracking-[0.16em] text-slate-400">
                BARRELS
              </span>
              <span className="text-[10px] font-mono-num text-amber-300 uppercase">
                {BARREL_SPECS[attachments.barrel].label}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 xl:gap-2">
              {BARREL_ORDER.map((bid) => {
                const equipped = attachments.barrel === bid;
                return (
                  <button
                    key={bid}
                    type="button"
                    data-attachment-barrel={bid}
                    onMouseEnter={() => setHovered({ category: 'barrel', id: bid })}
                    onMouseLeave={() => setHovered(null)}
                    onClick={() => {
                      setFocused({ category: 'barrel', id: bid });
                      onChangeAttachments({ barrel: bid });
                    }}
                    title={BARREL_SPECS[bid].label}
                    className={`relative h-[62px] xl:h-[74px] border flex items-center justify-center transition-all cursor-pointer ${
                      equipped ? cardEquippedStyle : cardIdleStyle
                    }`}
                  >
                    <BarrelSilhouetteSvg barrel={bid} active={equipped} />
                    <span className="absolute bottom-1.5 left-2">
                      <RadioDot active={equipped} accent={accentMode} />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* GRIPS (3 cards) */}
          <section className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono-num font-bold uppercase tracking-[0.16em] text-slate-400">
                GRIPS
              </span>
              <span className="text-[10px] font-mono-num text-sky-300 uppercase">
                {GRIP_SPECS[attachments.grip].label}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 xl:gap-2">
              {GRIP_ORDER.map((gid) => {
                const equipped = attachments.grip === gid;
                return (
                  <button
                    key={gid}
                    type="button"
                    data-attachment-grip={gid}
                    onMouseEnter={() => setHovered({ category: 'grip', id: gid })}
                    onMouseLeave={() => setHovered(null)}
                    onClick={() => {
                      setFocused({ category: 'grip', id: gid });
                      onChangeAttachments({ grip: gid });
                    }}
                    title={GRIP_SPECS[gid].label}
                    className={`relative h-[62px] xl:h-[74px] border flex items-center justify-center transition-all cursor-pointer ${
                      equipped ? cardEquippedStyle : cardIdleStyle
                    }`}
                  >
                    <GripSilhouetteSvg grip={gid} active={equipped} />
                    <span className="absolute bottom-1.5 left-2">
                      <RadioDot active={equipped} accent={accentMode} />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* RIGHT HALF: Attachment Info + Live 3D Weapon Preview + 4 Circular Stat Rings */}
        <div className="col-span-6 flex flex-col justify-between min-h-0 pl-4 xl:pl-6 border-l border-slate-700/60 relative">
          {/* Attachment Header */}
          <div className="space-y-1 shrink-0">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-2xl xl:text-3xl font-display font-extrabold uppercase tracking-wide text-white leading-none truncate">
                {inspectInfo.title}
              </h3>
              <div className="flex items-center gap-1.5 shrink-0">
                {previewStats.effectTags.slice(0, 2).map((tag) => (
                  <span
                    key={tag}
                    className="px-1.5 py-0.5 text-[9px] font-mono-num font-bold uppercase bg-sky-500/15 border border-sky-400/40 text-sky-200"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
            <div className="text-[11px] font-mono-num uppercase tracking-[0.18em] text-amber-300">
              {inspectInfo.category}
            </div>
            <p className="text-xs text-slate-300 leading-snug">{inspectInfo.description}</p>
          </div>

          {/* Live 3D Weapon Preview Canvas */}
          <div className="flex-1 min-h-[155px] my-2 relative bg-gradient-to-b from-[#0b1323]/65 via-[#09101e]/45 to-[#070c17]/75 border border-slate-800/80 overflow-hidden">
            <WeaponPreview3D
              weaponId={weaponId}
              attachments={previewAttachments}
              team={teamAccent}
            />
          </div>

          {/* 4 Circular SVG Stat Rings + EQUIP / PREVIEW Actions */}
          <div className="shrink-0 space-y-2.5">
            <div className="grid grid-cols-4 gap-2 justify-items-center">
              <StatRingSvg
                label="DAMAGE"
                value={previewStats.damage}
                maxValue={previewStats.damageMax}
                delta={previewStats.damage - baseStats.damage}
                size={76}
              />
              <StatRingSvg
                label="FIRE RATE"
                value={previewStats.fireRate}
                maxValue={previewStats.fireRateMax}
                delta={previewStats.fireRate - baseStats.fireRate}
                size={76}
              />
              <StatRingSvg
                label="MOBILITY"
                value={previewStats.mobility}
                maxValue={previewStats.mobilityMax}
                delta={previewStats.mobility - baseStats.mobility}
                size={76}
              />
              <StatRingSvg
                label="CAPACITY"
                value={previewStats.capacity}
                maxValue={previewStats.capacityMax}
                delta={previewStats.capacity - baseStats.capacity}
                suffix={previewStats.chamberPlusOne ? '+1' : ''}
                size={76}
              />
            </div>

            <div className="flex items-center justify-center gap-2.5 pt-0.5">
              <button
                type="button"
                onClick={handleEquipFocused}
                disabled={inspectInfo.isEquipped}
                className={`px-5 py-1.5 text-xs font-display font-extrabold uppercase tracking-wider border transition-colors ${
                  inspectInfo.isEquipped
                    ? 'border-sky-400/50 bg-sky-500/15 text-sky-200 cursor-default'
                    : 'sci-btn-primary cursor-pointer'
                }`}
              >
                {inspectInfo.isEquipped ? 'EQUIPPED' : 'EQUIP'}
              </button>
              <button
                type="button"
                onClick={() => setFullscreenPreview(true)}
                className="px-4 py-1.5 text-xs font-display font-bold uppercase tracking-wider border border-slate-600 bg-[#0b1220] text-slate-200 hover:border-sky-400 hover:text-sky-200 transition-colors cursor-pointer"
              >
                PREVIEW
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Expanded Fullscreen 3D Weapon Studio Inspect Overlay */}
      {fullscreenPreview && (
        <div
          className="fixed inset-0 z-50 bg-[#050912]/94 flex flex-col p-5 sm:p-8"
          onClick={() => setFullscreenPreview(false)}
        >
          <div
            className="w-full max-w-5xl mx-auto flex-1 flex flex-col border border-slate-700/80 bg-[#080e1b] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
              <div>
                <div className="text-[10px] font-mono-num uppercase tracking-[0.18em] text-amber-300">
                  3D ARMORY STUDIO INSPECT
                </div>
                <div className="text-xl font-display font-extrabold uppercase text-white">
                  {weaponSpec.name} · {SIGHT_SPECS[attachments.sight].label} ·{' '}
                  {BARREL_SPECS[attachments.barrel].label} · {GRIP_SPECS[attachments.grip].label}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFullscreenPreview(false)}
                className="px-3.5 py-1.5 text-xs font-mono-num font-bold uppercase border border-slate-600 bg-[#0d1424] text-slate-200 hover:border-amber-400 cursor-pointer"
              >
                Close [Esc]
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <WeaponPreview3D
                weaponId={weaponId}
                attachments={attachments}
                team={teamAccent}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
