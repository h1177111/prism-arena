export interface JoystickSample {
  moveRight: number;
  moveForward: number;
  knobX: number;
  knobY: number;
  sprinting: boolean;
}

export function computeJoystickVector(
  dx: number,
  dy: number,
  maxRadius: number,
  deadzone = 0.14
): JoystickSample {
  if (maxRadius <= 0) {
    return { moveRight: 0, moveForward: 0, knobX: 0, knobY: 0, sprinting: false };
  }

  const dist = Math.hypot(dx, dy);
  if (dist < 1e-4) {
    return { moveRight: 0, moveForward: 0, knobX: 0, knobY: 0, sprinting: false };
  }

  const clampedDist = Math.min(dist, maxRadius);
  const nx = dx / dist;
  const ny = dy / dist;
  const knobX = nx * clampedDist;
  const knobY = ny * clampedDist;

  const normMag = clampedDist / maxRadius;
  if (normMag <= deadzone) {
    return { moveRight: 0, moveForward: 0, knobX, knobY, sprinting: false };
  }

  const scaled = (normMag - deadzone) / (1 - deadzone);
  const moveRight = nx * scaled;
  // Screen Y increases downward, so upward drag (ny < 0) means positive forward movement
  const moveForward = -ny * scaled;

  return {
    moveRight,
    moveForward,
    knobX,
    knobY,
    sprinting: moveForward > 0.82,
  };
}

export function resolveWebSocketUrl(
  configuredUrl: string | undefined,
  locationLike: { protocol: string; host: string }
): string | null {
  const trimmed = configuredUrl?.trim();
  if (trimmed) return trimmed;
  const hostLower = locationLike.host.toLowerCase();
  // Static GitHub Pages hosts have no WebSocket game server; fall straight into local 8v8 bot mode
  if (hostLower === 'github.io' || hostLower.endsWith('.github.io')) {
    return null;
  }
  if (locationLike.protocol === 'http:' || locationLike.protocol === 'https:') {
    const proto = locationLike.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${locationLike.host}/ws`;
  }
  return null;
}

export function detectTouchEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get('touch') === '1') return true;
  if (params.get('touch') === '0') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const hasTouchPoints = (navigator.maxTouchPoints ?? 0) > 0;
  return coarse || hasTouchPoints;
}

export function isOfflineModeForced(): boolean {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  if (env?.VITE_OFFLINE_ONLY === '1' || env?.VITE_OFFLINE_ONLY === 'true') {
    return true;
  }
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('offline') === '1';
}

export function triggerHaptic(pattern: number | number[]): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Ignore when WebView or browser disallows vibration
  }
}
