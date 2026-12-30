import React, { useState } from 'react';
import {
  DEFAULT_KEYBINDS,
  DEFAULT_SETTINGS,
  type ColorBlindMode,
  type KeybindMap,
  type TouchLayoutMode,
  type UserSettings,
} from '../shared/settings.ts';

interface SettingsModalProps {
  settings: UserSettings;
  onChange: (next: UserSettings) => void;
  onOpenPoseDebug?: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onChange,
  onOpenPoseDebug,
  onClose,
}) => {
  const [tab, setTab] = useState<'controls' | 'audio' | 'accessibility' | 'keybinds'>('controls');
  const [listeningKey, setListeningKey] = useState<keyof KeybindMap | null>(null);

  const update = (patch: Partial<UserSettings>) => {
    onChange({ ...settings, ...patch });
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#060911]/90 p-4 anim-modal-backdrop"
      onKeyDown={(e) => {
        if (!listeningKey) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.code !== 'Escape') {
          update({ keybinds: { ...settings.keybinds, [listeningKey]: e.code } });
        }
        setListeningKey(null);
      }}
    >
      <div className="w-full max-w-xl max-h-[88vh] overflow-y-auto sci-panel sci-chamfer sci-grid-bg sci-corner-brackets p-5 space-y-4 anim-modal-card">
        <div className="flex items-center justify-between border-b border-cyan-500/25 pb-3">
          <div>
            <div className="text-[10px] font-mono-num uppercase tracking-widest text-cyan-300">
              Prism Arena Preferences
            </div>
            <h2 className="text-xl font-display font-bold text-slate-100">Settings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 text-xs font-mono-num text-slate-200 border border-slate-600 bg-[#0d1424] hover:border-cyan-400 sci-chamfer-sm cursor-pointer"
          >
            Done
          </button>
        </div>

        <div className="flex gap-1.5 border-b border-slate-800 pb-2">
          {(['controls', 'audio', 'accessibility', 'keybinds'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-3 py-1 text-[11px] font-mono-num uppercase tracking-wider border sci-chamfer-sm cursor-pointer ${
                tab === t
                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                  : 'border-slate-700 bg-[#0b111e] text-slate-400 hover:text-slate-200'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {tab === 'controls' && (
          <div className="space-y-3 text-xs text-slate-200">
            <label className="block">
              <div className="flex justify-between font-mono-num mb-1">
                <span>Hipfire Sensitivity</span>
                <span className="text-cyan-300">{settings.hipSensitivity.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={3.0}
                step={0.05}
                value={settings.hipSensitivity}
                onChange={(e) => update({ hipSensitivity: Number(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </label>
            <label className="block">
              <div className="flex justify-between font-mono-num mb-1">
                <span>ADS Sensitivity</span>
                <span className="text-cyan-300">{settings.adsSensitivity.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={2.5}
                step={0.05}
                value={settings.adsSensitivity}
                onChange={(e) => update({ adsSensitivity: Number(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </label>
            <label className="block">
              <div className="flex justify-between font-mono-num mb-1">
                <span>Drone / Camera Sensitivity</span>
                <span className="text-cyan-300">{settings.droneSensitivity.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={2.5}
                step={0.05}
                value={settings.droneSensitivity}
                onChange={(e) => update({ droneSensitivity: Number(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </label>
            <label className="block">
              <div className="flex justify-between font-mono-num mb-1">
                <span>Field of View (Vertical)</span>
                <span className="text-amber-300">{settings.fov}°</span>
              </div>
              <input
                type="range"
                min={60}
                max={90}
                step={1}
                value={settings.fov}
                onChange={(e) => update({ fov: Number(e.target.value) })}
                className="w-full accent-amber-400"
              />
            </label>
          </div>
        )}

        {tab === 'audio' && (
          <div className="space-y-3 text-xs text-slate-200">
            <label className="block">
              <div className="flex justify-between font-mono-num mb-1">
                <span>Master Volume</span>
                <span className="text-cyan-300">{Math.round(settings.masterVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.masterVolume}
                onChange={(e) => update({ masterVolume: Number(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </label>
            <label className="block">
              <div className="flex justify-between font-mono-num mb-1">
                <span>Effects & Footsteps Volume</span>
                <span className="text-cyan-300">{Math.round(settings.sfxVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.sfxVolume}
                onChange={(e) => update({ sfxVolume: Number(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </label>
            <label className="block">
              <div className="flex justify-between font-mono-num mb-1">
                <span>Team Voice Volume</span>
                <span className="text-cyan-300">{Math.round(settings.voiceVolume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.voiceVolume}
                onChange={(e) => update({ voiceVolume: Number(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </label>
            <label className="flex items-center justify-between pt-2 border-t border-slate-800 cursor-pointer">
              <span className="font-mono-num">Tactical Subtitles & Callout Captions</span>
              <input
                type="checkbox"
                checked={settings.subtitles}
                onChange={(e) => update({ subtitles: e.target.checked })}
                className="accent-cyan-400"
              />
            </label>
          </div>
        )}

        {tab === 'accessibility' && (
          <div className="space-y-4 text-xs text-slate-200">
            <div>
              <div className="text-[10px] font-mono-num uppercase text-slate-400 mb-1.5">
                Colour-Blind Palette
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['none', 'protanopia', 'deuteranopia', 'tritanopia'] as ColorBlindMode[]).map((cb) => (
                  <button
                    key={cb}
                    type="button"
                    onClick={() => update({ colorBlindMode: cb })}
                    className={`px-3 py-1.5 text-left font-mono-num uppercase border sci-chamfer-sm cursor-pointer ${
                      settings.colorBlindMode === cb
                        ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                        : 'border-slate-700 bg-[#0b111e] text-slate-300'
                    }`}
                  >
                    {cb === 'none' ? 'Default' : cb}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-mono-num uppercase text-slate-400 mb-1.5">
                Touch Controls Layout
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(['standard', 'left_handed', 'compact'] as TouchLayoutMode[]).map((tl) => (
                  <button
                    key={tl}
                    type="button"
                    onClick={() => update({ touchLayout: tl })}
                    className={`px-2.5 py-1.5 text-center font-mono-num uppercase border sci-chamfer-sm cursor-pointer ${
                      settings.touchLayout === tl
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-[#0b111e] text-slate-300'
                    }`}
                  >
                    {tl.replace('_', ' ')}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'keybinds' && (
          <div className="space-y-2 text-xs">
            {(Object.keys(DEFAULT_KEYBINDS) as Array<keyof KeybindMap>).map((action) => (
              <div
                key={action}
                className="flex items-center justify-between border-b border-slate-800/80 py-1.5"
              >
                <span className="font-mono-num uppercase text-slate-300">{action}</span>
                <button
                  type="button"
                  onClick={() => setListeningKey(action)}
                  className={`px-2.5 py-0.5 font-mono-num border sci-chamfer-sm cursor-pointer ${
                    listeningKey === action
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-slate-600 bg-[#0d1424] text-cyan-300'
                  }`}
                >
                  {listeningKey === action ? 'Press any key...' : settings.keybinds[action]}
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap justify-between items-center gap-2 pt-2 border-t border-slate-800">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onChange({ ...DEFAULT_SETTINGS, keybinds: { ...DEFAULT_KEYBINDS } })}
              className="px-3 py-1.5 text-[11px] font-mono-num text-slate-400 hover:text-slate-100 border border-slate-700 sci-chamfer-sm cursor-pointer"
            >
              Reset Defaults
            </button>
            {onOpenPoseDebug && (
              <button
                type="button"
                data-testid="open-pose-debug-btn"
                onClick={onOpenPoseDebug}
                className="px-3 py-1.5 text-[11px] font-mono-num text-sky-300 hover:text-sky-100 border border-sky-500/60 bg-sky-950/40 sci-chamfer-sm cursor-pointer"
              >
                Pose Debug Viewer [F8]
              </button>
            )}
          </div>
          <span className="text-[10px] font-mono-num text-slate-500">Saved automatically</span>
        </div>
      </div>
    </div>
  );
};

interface TutorialModalProps {
  onClose: () => void;
  onOpenRange: () => void;
}

const TUTORIAL_STEPS = [
  {
    title: '1. Tactical Movement, Lean & Rappel',
    body: 'Use Q/E to lean around corners, C to crouch, Z to go prone (stay still—crawling is loud!), and Alt to silent-walk. On exterior walls press [F] to attach a rappel cable, Shift to wall-sprint, C to invert upside-down, and Space at a window for feet-first hot-entry.',
  },
  {
    title: '2. Destruction & Shared Reinforcements',
    body: 'Bullets penetrate unreinforced soft walls and floors with 0.65x damage and punch see-through holes. Shotguns and impact charges carve rotation openings; hatches drop you between floors. Defenders share a 10-panel reinforcement pool ([F]) requiring hard-breach tools to open.',
  },
  {
    title: '3. Drones, Cameras & Audio Intel',
    body: 'Attackers pilot shootable 10 HP Recon Drones ([5] / [6] throw) through ground-level drone vents in Prep and Action. Defenders monitor fixed B&W CCTV and placeable cameras ([6]). Eliminated teammates still help on cams/drones with [B] pings and [F] LOS scans.',
  },
  {
    title: '4. 20 Operators, Counters & Objectives',
    body: 'Each side has 10 original operators with inverse Speed/Armor tiers (100/110/125 HP) and direct counters: Volt electricity destroys Cinder charges, Quell EMP disables electronics, Siphon intercepts projectiles. Plant or disable the defuser in 7s—damage interrupts channels with 0% saved.',
  },
];

export const TutorialModal: React.FC<TutorialModalProps> = ({ onClose, onOpenRange }) => {
  const [step, setStep] = useState(0);
  const current = TUTORIAL_STEPS[step];

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#060911]/90 p-4 anim-modal-backdrop">
      <div className="w-full max-w-lg sci-panel sci-chamfer sci-grid-bg sci-corner-brackets p-6 space-y-5 anim-modal-card">
        <div className="flex items-center justify-between border-b border-cyan-500/25 pb-3">
          <div>
            <div className="text-[10px] font-mono-num uppercase tracking-widest text-amber-300">
              Tactical Breach Field Manual · {step + 1}/{TUTORIAL_STEPS.length}
            </div>
            <h2 className="text-xl font-display font-bold text-slate-100 mt-0.5">{current.title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 text-xs font-mono-num text-slate-300 border border-slate-600 sci-chamfer-sm cursor-pointer"
          >
            Close
          </button>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed">{current.body}</p>

        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="px-3 py-1.5 text-xs font-mono-num border border-slate-700 text-slate-300 disabled:opacity-40 sci-chamfer-sm cursor-pointer"
          >
            Previous
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenRange();
              }}
              className="px-3 py-1.5 text-xs font-mono-num border border-cyan-400/70 bg-cyan-500/15 text-cyan-200 sci-chamfer-sm cursor-pointer"
            >
              Practice in Range
            </button>
            {step < TUTORIAL_STEPS.length - 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => s + 1)}
                className="px-4 py-1.5 text-xs font-display font-bold uppercase sci-btn-primary sci-chamfer-sm cursor-pointer"
              >
                Next
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 text-xs font-display font-bold uppercase sci-btn-primary sci-chamfer-sm cursor-pointer"
              >
                Ready
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
