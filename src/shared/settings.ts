export type ColorBlindMode = 'none' | 'protanopia' | 'deuteranopia' | 'tritanopia';
export type TouchLayoutMode = 'standard' | 'left_handed' | 'compact';

export interface KeybindMap {
  leanLeft: string;
  leanRight: string;
  crouch: string;
  prone: string;
  gadget: string;
  secondary: string;
  interact: string;
  obsCam: string;
  ping: string;
  dropDefuser: string;
  chat: string;
}

export interface UserSettings {
  hipSensitivity: number;
  adsSensitivity: number;
  droneSensitivity: number;
  fov: number;
  masterVolume: number;
  sfxVolume: number;
  voiceVolume: number;
  colorBlindMode: ColorBlindMode;
  touchLayout: TouchLayoutMode;
  subtitles: boolean;
  keybinds: KeybindMap;
}

export const SETTINGS_STORAGE_KEY = 'prism_arena_settings_v1';

export const DEFAULT_KEYBINDS: KeybindMap = {
  leanLeft: 'KeyQ',
  leanRight: 'KeyE',
  crouch: 'KeyC',
  prone: 'KeyZ',
  gadget: 'KeyX',
  secondary: 'KeyG',
  interact: 'KeyF',
  obsCam: 'Digit5',
  ping: 'KeyB',
  dropDefuser: 'KeyU',
  chat: 'Enter',
};

export const DEFAULT_SETTINGS: UserSettings = {
  hipSensitivity: 1.0,
  adsSensitivity: 0.75,
  droneSensitivity: 0.95,
  fov: 74,
  masterVolume: 0.85,
  sfxVolume: 0.9,
  voiceVolume: 0.8,
  colorBlindMode: 'none',
  touchLayout: 'standard',
  subtitles: true,
  keybinds: { ...DEFAULT_KEYBINDS },
};

const VALID_CB = new Set<ColorBlindMode>(['none', 'protanopia', 'deuteranopia', 'tritanopia']);
const VALID_TOUCH = new Set<TouchLayoutMode>(['standard', 'left_handed', 'compact']);

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

export function sanitizeSettings(raw: unknown): UserSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_SETTINGS, keybinds: { ...DEFAULT_KEYBINDS } };
  }
  const obj = raw as Record<string, unknown>;
  const rawKeys =
    obj.keybinds && typeof obj.keybinds === 'object' && !Array.isArray(obj.keybinds)
      ? (obj.keybinds as Record<string, unknown>)
      : {};
  const keybinds: KeybindMap = { ...DEFAULT_KEYBINDS };
  for (const k of Object.keys(DEFAULT_KEYBINDS) as Array<keyof KeybindMap>) {
    const val = rawKeys[k];
    if (typeof val === 'string' && val.length >= 1 && val.length <= 24) {
      keybinds[k] = val;
    }
  }

  return {
    hipSensitivity: clampNum(obj.hipSensitivity, 0.2, 3.0, DEFAULT_SETTINGS.hipSensitivity),
    adsSensitivity: clampNum(obj.adsSensitivity, 0.2, 2.5, DEFAULT_SETTINGS.adsSensitivity),
    droneSensitivity: clampNum(obj.droneSensitivity, 0.2, 2.5, DEFAULT_SETTINGS.droneSensitivity),
    fov: Math.round(clampNum(obj.fov, 60, 90, DEFAULT_SETTINGS.fov)),
    masterVolume: clampNum(obj.masterVolume, 0, 1, DEFAULT_SETTINGS.masterVolume),
    sfxVolume: clampNum(obj.sfxVolume, 0, 1, DEFAULT_SETTINGS.sfxVolume),
    voiceVolume: clampNum(obj.voiceVolume, 0, 1, DEFAULT_SETTINGS.voiceVolume),
    colorBlindMode: VALID_CB.has(obj.colorBlindMode as ColorBlindMode)
      ? (obj.colorBlindMode as ColorBlindMode)
      : 'none',
    touchLayout: VALID_TOUCH.has(obj.touchLayout as TouchLayoutMode)
      ? (obj.touchLayout as TouchLayoutMode)
      : 'standard',
    subtitles: typeof obj.subtitles === 'boolean' ? obj.subtitles : DEFAULT_SETTINGS.subtitles,
    keybinds,
  };
}

export function loadSettings(): UserSettings {
  try {
    if (typeof localStorage === 'undefined') {
      return { ...DEFAULT_SETTINGS, keybinds: { ...DEFAULT_KEYBINDS } };
    }
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, keybinds: { ...DEFAULT_KEYBINDS } };
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS, keybinds: { ...DEFAULT_KEYBINDS } };
  }
}

export function saveSettings(settings: UserSettings): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(sanitizeSettings(settings)));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function getColorBlindPalette(mode: ColorBlindMode): {
  allyHex: string;
  enemyHex: string;
  dangerHex: string;
} {
  switch (mode) {
    case 'protanopia':
      return { allyHex: '#38bdf8', enemyHex: '#facc15', dangerHex: '#fb923c' };
    case 'deuteranopia':
      return { allyHex: '#60a5fa', enemyHex: '#fbbf24', dangerHex: '#f97316' };
    case 'tritanopia':
      return { allyHex: '#2dd4bf', enemyHex: '#fb7185', dangerHex: '#f43f5e' };
    default:
      return { allyHex: '#22d3ee', enemyHex: '#fb7185', dangerHex: '#ef4444' };
  }
}
