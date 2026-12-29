export const MAX_LAG_COMP_MS = 250;
export const HISTORY_RETENTION_MS = 450;

export interface PositionSample {
  time: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  lean: number;
  crouching: boolean;
  prone: boolean;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export class LagCompensationHistory {
  private samples = new Map<string, PositionSample[]>();

  public record(playerId: string, sample: PositionSample): void {
    let list = this.samples.get(playerId);
    if (!list) {
      list = [];
      this.samples.set(playerId, list);
    }
    const last = list[list.length - 1];
    if (last && sample.time <= last.time) {
      list[list.length - 1] = sample;
    } else {
      list.push(sample);
    }
    const cutoff = sample.time - HISTORY_RETENTION_MS;
    while (list.length > 2 && list[0].time < cutoff) {
      list.shift();
    }
    if (list.length > 20) {
      list.splice(0, list.length - 20);
    }
  }

  public sampleAt(playerId: string, targetTime: number): PositionSample | null {
    const list = this.samples.get(playerId);
    if (!list || list.length === 0) return null;
    if (targetTime <= list[0].time) return list[0];
    const last = list[list.length - 1];
    if (targetTime >= last.time) return last;

    for (let i = list.length - 1; i > 0; i--) {
      const b = list[i];
      const a = list[i - 1];
      if (targetTime >= a.time && targetTime <= b.time) {
        const span = Math.max(1e-5, b.time - a.time);
        const t = (targetTime - a.time) / span;
        return {
          time: targetTime,
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          z: a.z + (b.z - a.z) * t,
          yaw: lerpAngle(a.yaw, b.yaw, t),
          lean: a.lean + (b.lean - a.lean) * t,
          crouching: t < 0.5 ? a.crouching : b.crouching,
          prone: t < 0.5 ? a.prone : b.prone,
        };
      }
    }
    return last;
  }

  public delete(playerId: string): void {
    this.samples.delete(playerId);
  }

  public clear(): void {
    this.samples.clear();
  }
}
