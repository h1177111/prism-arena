import type { WeaponId } from './types.ts';

export interface ReplaySample {
  time: number;
  playerId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export interface KillcamClip {
  kind: 'killcam' | 'round_replay';
  startedAt: number;
  durationMs: number;
  killerId: string;
  killerName: string;
  victimName: string;
  weapon: WeaponId;
  headshot?: boolean;
  samples: ReplaySample[];
}

export class ReplayRecorder {
  private readonly windowMs: number;
  private samplesByPlayer = new Map<string, ReplaySample[]>();

  constructor(windowMs = 7500) {
    this.windowMs = windowMs;
  }

  public record(sample: ReplaySample): void {
    let list = this.samplesByPlayer.get(sample.playerId);
    if (!list) {
      list = [];
      this.samplesByPlayer.set(sample.playerId, list);
    }
    list.push(sample);
    const cutoff = sample.time - this.windowMs;
    while (list.length > 0 && list[0].time < cutoff) {
      list.shift();
    }
  }

  public createClip(
    kind: 'killcam' | 'round_replay',
    killerId: string,
    killerName: string,
    victimName: string,
    weapon: WeaponId,
    headshot: boolean | undefined,
    now: number,
    durationMs = kind === 'killcam' ? 4500 : 5500
  ): KillcamClip {
    const raw = this.samplesByPlayer.get(killerId) ?? [];
    const recent = raw.slice(-60).map((s) => ({ ...s }));
    return {
      kind,
      startedAt: now,
      durationMs,
      killerId,
      killerName,
      victimName,
      weapon,
      headshot,
      samples: recent,
    };
  }

  public clear(): void {
    this.samplesByPlayer.clear();
  }
}

export function sampleClipPose(
  clip: KillcamClip,
  now: number
): { x: number; y: number; z: number; yaw: number; pitch: number } | null {
  const samples = clip.samples;
  if (samples.length === 0) return null;
  if (samples.length === 1) {
    const s = samples[0];
    return { x: s.x, y: s.y, z: s.z, yaw: s.yaw, pitch: s.pitch };
  }
  const frac = Math.max(0, Math.min(1, (now - clip.startedAt) / Math.max(200, clip.durationMs)));
  const scaled = frac * (samples.length - 1);
  const idx = Math.min(samples.length - 2, Math.floor(scaled));
  const t = scaled - idx;
  const a = samples[idx];
  const b = samples[idx + 1];
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    yaw: a.yaw + (b.yaw - a.yaw) * t,
    pitch: a.pitch + (b.pitch - a.pitch) * t,
  };
}

/**
 * Computes relative screen-space bearing in degrees [-180, 180] from listener facing yaw
 * to an incoming damage source: 0 = straight ahead, +90 = right, -90 = left, +-180 = behind.
 */
export function computeDamageArcAngleDeg(
  listenerX: number,
  listenerZ: number,
  listenerYaw: number,
  attackerX: number,
  attackerZ: number
): number {
  const dx = attackerX - listenerX;
  const dz = attackerZ - listenerZ;
  if (Math.hypot(dx, dz) < 1e-4) return 0;

  // Three.js forward vector is (-sin(yaw), -cos(yaw)), right vector is (cos(yaw), -sin(yaw))
  const fwdX = -Math.sin(listenerYaw);
  const fwdZ = -Math.cos(listenerYaw);
  const rightX = Math.cos(listenerYaw);
  const rightZ = -Math.sin(listenerYaw);

  const localFwd = dx * fwdX + dz * fwdZ;
  const localRight = dx * rightX + dz * rightZ;
  return (Math.atan2(localRight, localFwd) * 180) / Math.PI;
}
